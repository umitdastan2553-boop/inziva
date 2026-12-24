import { memo, RefObject, useEffect, useRef } from 'react';
import {
  COL_INZIVASI_BG_URL,
  ensureVenueImages,
  getCachedImage,
  subscribeImageCacheSettled,
} from '../engine/imageCache';
import { getActiveStageRect } from '../engine/sceneStageMath';
import { LiveTimerClock } from '../engine/steppeScene';
import { prefersReducedMotion } from '../engine/natureLifeRenderer';
import { readAudioReactivity } from '../utils/audioReactivity';
import { FocusStyle, SittingVenue } from '../types/menzil';

interface DesertStoneSandCoverProps {
  focusStyle: FocusStyle;
  sittingVenue: SittingVenue;
  timingRef: { current: LiveTimerClock };
  isActivityRunning: boolean;
  isSleeping: boolean;
  stageRef: RefObject<HTMLDivElement | null>;
}

// Locked normalized photo bounding box tightly enclosing the real white limestone rock in public/col-bg.jpg
export const DESERT_ROCK_SAND_BOUNDS = {
  leftPct: 18.6,
  topPct: 76.2,
  widthPct: 14.8,
  heightPct: 13.2,
  zIndex: 6,
} as const;

const SAND_CANVAS_W = 340;
const SAND_CANVAS_H = 220;

interface RockSandModel {
  sourceImg: HTMLImageElement;
  w: number;
  h: number;
  sandRgb: Uint8ClampedArray; // Pure sunlit rippled desert sand RGB sampled 1:1 from col-bg.jpg
  rockLum: Float32Array; // Original rock pixel luminance for physical micro-relief coupling
  localLum: Float32Array; // Local average rock luminance to extract real pits vs raised mineral peaks
  baseDepth: Float32Array; // Physical dry sand thickness resting on upper rock plateau (0 on steep front/right cliff)
  rippleField: Float32Array; // Wind-aligned desert ripple shading field
  sweepOrder: Float32Array; // Normalized [0..1] wind erosion order (windward & ridges clear first; hollows/leeward last)
  grainFine: Float32Array; // High-frequency quartz sand grain micro-texture
  grainMed: Float32Array; // Medium sand-cluster scatter noise
  spawnPoints: Array<{ xNorm: number; yNorm: number; order: number }>;
}

interface SandGrain {
  active: boolean;
  age: number;
  maxAge: number;
  x: number; // 0..1 inside particle canvas
  y: number; // 0..1 inside particle canvas
  vx: number;
  vy: number;
  size: number;
  peakAlpha: number;
  phase: number;
  freq: number;
  bright: number;
}

let cachedRockModel: RockSandModel | null = null;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);
  return a + (b - a) * ux + (c + (d - c) * ux - (a + (b - a) * ux)) * uy;
}

function readProgressFromClock(clock: LiveTimerClock): number {
  if (clock.isRunning && clock.targetEndTimeMs !== null && clock.totalSeconds > 0) {
    const remainingSec = Math.max(0, (clock.targetEndTimeMs - Date.now()) / 1000);
    return clamp01((clock.totalSeconds - remainingSec) / clock.totalSeconds);
  }
  return clamp01(clock.staticProgress);
}

/** Fast separable box blur on a Float32Array field */
function boxBlurField(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  for (let py = 0; py < h; py++) {
    const row = py * w;
    for (let px = 0; px < w; px++) {
      let sum = 0;
      let cnt = 0;
      const x0 = Math.max(0, px - radius);
      const x1 = Math.min(w - 1, px + radius);
      for (let kx = x0; kx <= x1; kx++) {
        sum += src[row + kx];
        cnt++;
      }
      tmp[row + px] = sum / cnt;
    }
  }
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      let sum = 0;
      let cnt = 0;
      const y0 = Math.max(0, py - radius);
      const y1 = Math.min(h - 1, py + radius);
      for (let ky = y0; ky <= y1; ky++) {
        sum += tmp[ky * w + px];
        cnt++;
      }
      dst[py * w + px] = sum / cnt;
    }
  }
  return dst;
}

/**
 * Builds a physically grounded dry-matte desert sand model directly from public/col-bg.jpg:
 * - Pure sunlit rippled desert sand RGB sampled 1:1 from clean open sand in col-bg.jpg (0% shadow blotches)
 * - Exact pixel-locked white limestone silhouette & per-column angle-of-repose slope profile
 *   (sand flows naturally over the upper back rim & plateau, stops cleanly at steep front/right cliffs)
 * - Limestone micro-relief coupling so dry powdery sand physically conforms to real rock pits & ridges
 */
function ensureRockSandModel(bgImg: HTMLImageElement): RockSandModel | null {
  if (cachedRockModel && cachedRockModel.sourceImg === bgImg) {
    return cachedRockModel;
  }

  const natW = bgImg.naturalWidth;
  const natH = bgImg.naturalHeight;
  if (natW < 32 || natH < 32) return null;

  const w = SAND_CANVAS_W;
  const h = SAND_CANVAS_H;
  const len = w * h;

  // 1. Sample 100% pure sunlit open desert sand from col-bg.jpg (x: 84.2%, y: 62.0%, w: 11.5%, h: 7.6%)
  //    Verified zero dark shadow / non-sand pixels; exact camera golden-ochre chroma & crisp lens grain
  const sandRgb = new Uint8ClampedArray(len * 3);
  const sandCanvas = document.createElement('canvas');
  sandCanvas.width = w;
  sandCanvas.height = h;
  const sg = sandCanvas.getContext('2d');
  let sampledSand = false;
  if (sg) {
    sg.drawImage(
      bgImg,
      natW * 0.842,
      natH * 0.62,
      natW * 0.115,
      natH * 0.076,
      0,
      0,
      w,
      h
    );
    try {
      const sd = sg.getImageData(0, 0, w, h).data;
      for (let i = 0; i < len; i++) {
        sandRgb[i * 3] = sd[i * 4];
        sandRgb[i * 3 + 1] = sd[i * 4 + 1];
        sandRgb[i * 3 + 2] = sd[i * 4 + 2];
      }
      sampledSand = true;
    } catch {
      sampledSand = false;
    }
  }

  // 2. Sample exact white limestone rock pixels inside DESERT_ROCK_SAND_BOUNDS
  const rockCanvas = document.createElement('canvas');
  rockCanvas.width = w;
  rockCanvas.height = h;
  const rg = rockCanvas.getContext('2d');
  let rockData: Uint8ClampedArray | null = null;
  if (rg) {
    rg.drawImage(
      bgImg,
      natW * (DESERT_ROCK_SAND_BOUNDS.leftPct / 100),
      natH * (DESERT_ROCK_SAND_BOUNDS.topPct / 100),
      natW * (DESERT_ROCK_SAND_BOUNDS.widthPct / 100),
      natH * (DESERT_ROCK_SAND_BOUNDS.heightPct / 100),
      0,
      0,
      w,
      h
    );
    try {
      rockData = rg.getImageData(0, 0, w, h).data;
    } catch {
      rockData = null;
    }
  }

  const rawRock = new Float32Array(len);
  const rockLum = new Float32Array(len);
  const grainFine = new Float32Array(len);
  const grainMed = new Float32Array(len);
  const colTopY = new Int16Array(w).fill(h);
  const colBotY = new Int16Array(w).fill(-1);

  for (let py = 0; py < h; py++) {
    const fy = py / (h - 1);
    const edgeY = smoothstep(0.01, 0.05, fy) * smoothstep(0.99, 0.94, fy);
    for (let px = 0; px < w; px++) {
      const fx = px / (w - 1);
      const edgeX = smoothstep(0.01, 0.05, fx) * smoothstep(0.99, 0.95, fx);
      const idx = py * w + px;

      const gf = hash2D(px * 1.13 + 3.1, py * 1.17 + 7.4);
      const gm = valueNoise2D(px * 0.38 + 19.2, py * 0.38 + 11.7);
      grainFine[idx] = gf;
      grainMed[idx] = gm;

      if (!sampledSand) {
        const rip = Math.sin(px * 0.05 - py * 0.08 + gm * 2.2) * 0.5 + 0.5;
        sandRgb[idx * 3] = clamp(Math.round(211 + (rip - 0.5) * 20 + (gf - 0.5) * 18), 0, 255);
        sandRgb[idx * 3 + 1] = clamp(Math.round(150 + (rip - 0.5) * 16 + (gf - 0.5) * 14), 0, 255);
        sandRgb[idx * 3 + 2] = clamp(Math.round(78 + (rip - 0.5) * 12 + (gf - 0.5) * 10), 0, 255);
      }

      if (rockData) {
        const o = idx * 4;
        const r = rockData[o];
        const g = rockData[o + 1];
        const b = rockData[o + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const rb = r - b;
        rockLum[idx] = lum;

        // Surrounding golden sand has strong warm chroma (r - b ~ 88..145);
        // the white limestone rock has low chroma (r - b < 78) and sunlit/gray tone (lum > 82)
        const isRock = smoothstep(78, 46, rb) * smoothstep(82, 128, lum) * edgeX * edgeY;
        rawRock[idx] = isRock;

        if (isRock > 0.48) {
          if (py < colTopY[px]) colTopY[px] = py;
          if (py > colBotY[px]) colBotY[px] = py;
        }
      } else {
        const lx = (fx - 0.5) / 0.42;
        const ly = (fy - 0.48) / 0.36;
        const isRock = smoothstep(1.02, 0.84, Math.hypot(lx, ly));
        rawRock[idx] = isRock;
        rockLum[idx] = 205;
        if (isRock > 0.48) {
          if (py < colTopY[px]) colTopY[px] = py;
          if (py > colBotY[px]) colBotY[px] = py;
        }
      }
    }
  }

  const rockMask = boxBlurField(rawRock, w, h, 2);
  const rockLumSm = boxBlurField(rockLum, w, h, 3);
  const localLum = boxBlurField(rockLum, w, h, 14);

  // Smooth per-column rock top/bottom bounds for continuous organic cliff boundaries
  const smoothTopY = new Float32Array(w);
  const smoothBotY = new Float32Array(w);
  for (let px = 0; px < w; px++) {
    let accT = 0;
    let accB = 0;
    let cnt = 0;
    for (let k = Math.max(0, px - 6); k <= Math.min(w - 1, px + 6); k++) {
      if (colBotY[k] > colTopY[k]) {
        accT += colTopY[k];
        accB += colBotY[k];
        cnt++;
      }
    }
    if (cnt > 0) {
      smoothTopY[px] = accT / cnt;
      smoothBotY[px] = accB / cnt;
    } else {
      smoothTopY[px] = h * 0.2;
      smoothBotY[px] = h * 0.8;
    }
  }

  let rockMinX = w;
  let rockMaxX = 0;
  for (let px = 0; px < w; px++) {
    if (colBotY[px] > colTopY[px] + 8) {
      if (px < rockMinX) rockMinX = px;
      if (px > rockMaxX) rockMaxX = px;
    }
  }
  if (rockMaxX <= rockMinX) {
    rockMinX = Math.round(w * 0.1);
    rockMaxX = Math.round(w * 0.9);
  }
  const rockSpanX = Math.max(1, rockMaxX - rockMinX);

  const baseDepth = new Float32Array(len);
  const rippleField = new Float32Array(len);
  const rawOrder = new Float32Array(len);
  let minOrd = 99;
  let maxOrd = -99;

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const idx = py * w + px;
      const rMask = smoothstep(0.14, 0.65, rockMask[idx]);
      if (rMask <= 0.004) continue;

      const uX = clamp01((px - rockMinX) / rockSpanX);
      const colSpan = Math.max(12, smoothBotY[px] - smoothTopY[px]);
      const colT = clamp01((py - smoothTopY[px]) / colSpan);

      const nMacro = valueNoise2D(px * 0.022 + 4.3, py * 0.028 + 1.9);
      const nMed = valueNoise2D(px * 0.062 + 17.1, py * 0.075 + 9.4);
      const nSmall = valueNoise2D(px * 0.17 + 33.8, py * 0.19 + 21.5);
      const ripple = Math.sin(px * 0.045 - py * 0.082 + nMacro * 3.5 + nMed * 1.1) * 0.5 + 0.5;
      rippleField[idx] = ripple;
      const windStreak = valueNoise2D(px * 0.02 + 6.2, py * 0.11 + 14.5);

      // Angle-of-repose physical plateau:
      // - Flows seamlessly onto the back rim (colT ~ 0, zero white gap!)
      // - Stops irregularly at the steep rough front cliff & shaded vertical right cliff
      const cliffEdgeNoise = (nMed - 0.5) * 0.2 + (nSmall - 0.5) * 0.09;
      const frontCliffHold = smoothstep(0.74 + cliffEdgeNoise, 0.4 + cliffEdgeNoise, colT);
      const lumSm = rockLumSm[idx];
      const rightCliffMask = 1 - smoothstep(0.7, 0.89, uX) * smoothstep(182, 138, lumSm);
      const leftRimHold = smoothstep(0.0, 0.06 + (nMed - 0.5) * 0.04, uX);
      const rightRimHold = smoothstep(0.96, 0.83 + (nMed - 0.5) * 0.05, uX);

      // Real limestone depressions hold deeper dry sand; high bright rock peaks thin slightly
      const crevicePool = clamp01(0.55 + (localLum[idx] - rockLum[idx]) / 52);
      const highPeakThin = smoothstep(222, 248, lumSm) * 0.28;

      const driftProfile =
        0.64 +
        0.24 * crevicePool +
        0.16 * (nMacro - 0.36) +
        0.1 * (ripple - 0.5) +
        0.08 * (windStreak - 0.5) -
        highPeakThin;

      const bd = clamp01(
        rMask *
          frontCliffHold *
          rightCliffMask *
          leftRimHold *
          rightRimHold *
          clamp01(driftProfile)
      );
      baseDepth[idx] = bd;

      const ordV =
        uX * 0.72 +
        (1 - colT) * 0.08 +
        crevicePool * 0.16 +
        (windStreak - 0.5) * 0.16 +
        (nMed - 0.5) * 0.1;
      rawOrder[idx] = ordV;

      if (bd > 0.16) {
        if (ordV < minOrd) minOrd = ordV;
        if (ordV > maxOrd) maxOrd = ordV;
      }
    }
  }

  // Normalize sweepOrder cleanly to [0..1] across sandy rock pixels so 0%..100% progress sweeps evenly
  const ordSpan = Math.max(0.05, maxOrd - minOrd);
  const sweepOrder = new Float32Array(len);
  const spawnPoints: Array<{ xNorm: number; yNorm: number; order: number }> = [];

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const idx = py * w + px;
      if (baseDepth[idx] <= 0.004) continue;
      const normOrd = clamp01((rawOrder[idx] - minOrd) / ordSpan);
      sweepOrder[idx] = normOrd;

      if (px % 6 === 0 && py % 6 === 0 && baseDepth[idx] > 0.28) {
        spawnPoints.push({
          xNorm: px / (w - 1),
          yNorm: py / (h - 1),
          order: normOrd,
        });
      }
    }
  }

  cachedRockModel = {
    sourceImg: bgImg,
    w,
    h,
    sandRgb,
    rockLum,
    localLum,
    baseDepth,
    rippleField,
    sweepOrder,
    grainFine,
    grainMed,
    spawnPoints,
  };
  return cachedRockModel;
}

/**
 * Photo-locked dry-matte physical sand-drift cover + wind-swept golden grains over the white stone
 * in public/col-bg.jpg. Mounted inside <SceneStage> at z-index: 6 (strictly above background canvas,
 * zero blur-oval artifacts, zero React re-renders on timer ticks).
 */
export const DesertStoneSandCover = memo(function DesertStoneSandCover({
  focusStyle,
  sittingVenue,
  timingRef,
  isActivityRunning,
  isSleeping,
  stageRef,
}: DesertStoneSandCoverProps) {
  const isDesert = focusStyle === 'sitting' && sittingVenue === 'col_inzivasi';
  const sandCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const particleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const statusRef = useRef({ isActivityRunning, isSleeping });
  statusRef.current = { isActivityRunning, isSleeping };

  useEffect(() => {
    if (!isDesert) return;

    ensureVenueImages('sitting', 'col_inzivasi', 'third_person');

    const reducedMotion = prefersReducedMotion();
    let rafId = 0;
    let lastTs = performance.now();
    let initialized = false;
    let reveal = 0;
    let recovering = false;
    let grainCooldown = 0.08;
    let lastDrawnReveal = -1;
    let model: RockSandModel | null = null;
    let workImgData: ImageData | null = null;
    const heightBuf = new Float32Array(SAND_CANVAS_W * SAND_CANVAS_H);

    // 28 pre-allocated crisp sunlit golden sand grains (#E8C38A, 1–2px, opacity 0.45–0.70)
    const grains: SandGrain[] = Array.from({ length: 28 }, (_, i) => ({
      active: false,
      age: 0,
      maxAge: 0.72,
      x: 0.25,
      y: 0.5,
      vx: 0.35,
      vy: -0.06,
      size: 1.5,
      peakAlpha: 0.56,
      phase: i * 1.17,
      freq: 5.8,
      bright: (i * 0.37) % 1,
    }));

    let seed = 0x51a7c3d9;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const randRange = (lo: number, hi: number) => lo + rand() * (hi - lo);

    const tryInitModel = () => {
      if (model) return true;
      const bgImg = getCachedImage(COL_INZIVASI_BG_URL);
      if (!bgImg) return false;
      model = ensureRockSandModel(bgImg);
      if (model) {
        lastDrawnReveal = -1;
      }
      return Boolean(model);
    };

    const unsubImg = subscribeImageCacheSettled(() => {
      tryInitModel();
    });

    /**
     * Renders dry, matte, powdery desert sand physically coupled to the real limestone rock relief:
     * - 100% pure sunlit desert sand texture sampled 1:1 from col-bg.jpg (no glossy bevels or oval blur)
     * - Underlying limestone micro-relief naturally bleeds through thinner dusty sand
     * - Crisp dry quartz grain scatter along the receding left-to-right wind erosion front
     */
    const renderPhysicalSand = (r: number) => {
      const canvas = sandCanvasRef.current;
      if (!canvas || !model) return;
      if (Math.abs(r - lastDrawnReveal) < 0.0025) return;
      lastDrawnReveal = r;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const {
        w,
        h,
        sandRgb,
        rockLum,
        localLum,
        baseDepth,
        rippleField,
        sweepOrder,
        grainFine,
        grainMed,
      } = model;

      if (r >= 0.996) {
        ctx.clearRect(0, 0, w, h);
        return;
      }

      if (!workImgData || workImgData.width !== w || workImgData.height !== h) {
        workImgData = ctx.createImageData(w, h);
      }
      const dst = workImgData.data;

      // Normalized wind erosion front across [0..1] sweepOrder:
      // - r = 0.00: ~88% of rock upper plateau draped in natural dry golden sand
      // - r = 0.45: ~50% remaining on leeward right half & hollows
      // - r = 0.78: ~20% lingering wind-trapped pockets on right/crevices
      // - r = 1.00: 100% clean bare white limestone
      const front = -0.08 + r * 1.16;
      const featherHalf = 0.16;
      const globalThin = 1 - smoothstep(0.86, 1.0, r);
      const len = w * h;

      for (let i = 0; i < len; i++) {
        const bd = baseDepth[i];
        if (bd <= 0.004 || globalThin <= 0.004) {
          heightBuf[i] = 0;
          continue;
        }
        const order = sweepOrder[i];
        const windRemain = smoothstep(front - featherHalf, front + featherHalf, order);
        // Subtle loose dry sand grains lingering in tiny limestone pores behind the receding front
        const poreDust =
          smoothstep(front - featherHalf * 1.75, front - featherHalf * 0.05, order) *
          (1 - windRemain) *
          0.22;
        heightBuf[i] = bd * (windRemain + poreDust) * globalThin;
      }

      for (let i = 0; i < len; i++) {
        const o = i * 4;
        const hCur = heightBuf[i];
        if (hCur <= 0.005) {
          dst[o + 3] = 0;
          continue;
        }

        const gf = grainFine[i];
        const gm = grainMed[i];
        const gn = gf * 0.6 + gm * 0.4;

        // Dry powdery granular scatter at thin edges (eliminates smooth sticker/puddle edges)
        const hGran = hCur + (gn - 0.5) * 0.22 * smoothstep(0.0, 0.42, hCur);
        if (hGran <= 0.05) {
          dst[o + 3] = 0;
          continue;
        }

        // Physical coupling with real limestone micro-relief underneath
        const rockDetail = clamp((rockLum[i] - localLum[i]) / 135, -0.28, 0.22);
        const reliefBleed = (1 - smoothstep(0.18, 0.72, hCur)) * 0.75 + 0.25;

        // Dry matte wind-ripple modulation + crisp quartz mineral grain (zero glossy highlights!)
        const ripShade = (rippleField[i] - 0.5) * 0.13 * smoothstep(0.12, 0.52, hCur);
        const grainShade = (gf - 0.5) * 0.11 + (gm - 0.5) * 0.07;
        const shade = 1.0 + ripShade + grainShade + rockDetail * reliefBleed;

        const rBase = sandRgb[i * 3];
        const gBase = sandRgb[i * 3 + 1];
        const bBase = sandRgb[i * 3 + 2];

        dst[o] = clamp(Math.round(rBase * shade), 0, 255);
        dst[o + 1] = clamp(Math.round(gBase * shade), 0, 255);
        dst[o + 2] = clamp(Math.round(bBase * (shade - 0.02)), 0, 255);

        const sandAlpha = smoothstep(0.05, 0.46, hGran) * 0.94;
        dst[o + 3] = clamp(Math.round(sandAlpha * 255), 0, 255);
      }

      ctx.putImageData(workImgData, 0, 0);
    };

    const ensureStageVisible = () => {
      const stageEl = stageRef.current;
      if (!stageEl) return;
      if (stageEl.style.width && stageEl.style.height && stageEl.style.visibility === 'visible') {
        return;
      }
      const rect = getActiveStageRect();
      if (rect.renderWidth > 1 && rect.renderHeight > 1) {
        stageEl.dataset.synced = '1';
        stageEl.style.visibility = 'visible';
        stageEl.style.opacity = '1';
        stageEl.style.transform = `translate3d(${rect.offsetX.toFixed(2)}px, ${rect.offsetY.toFixed(2)}px, 0)`;
        stageEl.style.width = `${rect.renderWidth.toFixed(2)}px`;
        stageEl.style.height = `${rect.renderHeight.toFixed(2)}px`;
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      ensureStageVisible();
      tryInitModel();

      const clock = timingRef.current;
      const targetProgress = readProgressFromClock(clock);
      const audioReact = readAudioReactivity();
      const windLevel = clamp01(audioReact.windLevel);
      const relaxF = clamp01(audioReact.relaxFactor);
      const { isActivityRunning: running, isSleeping: sleeping } = statusRef.current;

      if (!initialized) {
        initialized = true;
        reveal = targetProgress;
        recovering = false;
      }

      const isIdleAtStart = !running && !sleeping && targetProgress <= 0.002;
      const isBreakOrPause = sleeping || relaxF >= 0.5 || (!running && targetProgress > 0.002);

      if (isIdleAtStart) {
        reveal += (0 - reveal) * Math.min(1, dt * 6);
        if (reveal < 0.002) reveal = 0;
        recovering = false;
      } else if (!isBreakOrPause) {
        if (targetProgress < reveal - 0.09) {
          recovering = true;
        }
        if (recovering) {
          reveal = Math.max(targetProgress, reveal - dt / 1.5);
          if (reveal <= targetProgress + 0.005) {
            reveal = targetProgress;
            recovering = false;
          }
        } else {
          reveal += (targetProgress - reveal) * Math.min(1, dt * 4.5);
        }
      }

      const clampedReveal = clamp01(reveal);
      renderPhysicalSand(clampedReveal);

      // Step & draw wind-swept golden sand grains (#E8C38A, 1–2px, opacity 0.45–0.70)
      const pCanvas = particleCanvasRef.current;
      if (pCanvas) {
        const ctx = pCanvas.getContext('2d');
        if (ctx) {
          const cw = pCanvas.width;
          const ch = pCanvas.height;
          ctx.clearRect(0, 0, cw, ch);

          const front = clamp01(-0.08 + clampedReveal * 1.16);
          const canEmit =
            !isBreakOrPause &&
            !isIdleAtStart &&
            (recovering || clampedReveal < 0.992);

          const rate =
            (reducedMotion ? 0.14 : 1.0) *
            lerp(0.55, 2.25, windLevel) *
            (recovering ? 1.25 : 1.0);

          if (canEmit && rate > 0.05) {
            grainCooldown -= dt * rate;
            if (grainCooldown <= 0) {
              grainCooldown = reducedMotion ? randRange(0.7, 1.3) : randRange(0.08, 0.22);
              for (let i = 0; i < grains.length; i++) {
                const g = grains[i];
                if (!g.active) {
                  g.active = true;
                  g.age = 0;
                  g.maxAge = randRange(0.42, 0.88);

                  let sx = lerp(0.08, 0.58, front) + randRange(-0.03, 0.03);
                  let sy = lerp(0.56, 0.42, front) + randRange(-0.14, 0.14);
                  if (model && model.spawnPoints.length > 0) {
                    const pts = model.spawnPoints;
                    let best = pts[Math.floor(rand() * pts.length)];
                    let bestDiff = Math.abs(best.order - front);
                    for (let attempt = 0; attempt < 8; attempt++) {
                      const cand = pts[Math.floor(rand() * pts.length)];
                      const diff = Math.abs(cand.order - front);
                      if (diff < bestDiff) {
                        best = cand;
                        bestDiff = diff;
                      }
                    }
                    sx = (best.xNorm * 14.8) / 22.4 + randRange(-0.012, 0.012);
                    sy = ((76.2 - 73.2) + best.yNorm * 13.2) / 17.5 + randRange(-0.012, 0.012);
                  }

                  g.x = clamp01(sx);
                  g.y = clamp01(sy);
                  const spd = lerp(0.65, 1.85, windLevel);
                  g.vx = randRange(0.28, 0.52) * spd;
                  g.vy = randRange(-0.11, 0.02) * spd;
                  g.size = randRange(1.1, 2.0);
                  g.peakAlpha = randRange(0.45, 0.7);
                  g.phase = randRange(0, Math.PI * 2);
                  g.freq = randRange(5.2, 7.6);
                  g.bright = rand();
                  break;
                }
              }
            }
          }

          const tSec = now * 0.001;
          for (let i = 0; i < grains.length; i++) {
            const g = grains[i];
            if (!g.active) continue;

            if (!isBreakOrPause) {
              g.age += dt;
              if (g.age >= g.maxAge) {
                g.active = false;
                continue;
              }
              g.x += g.vx * dt;
              g.y += (g.vy + Math.sin(tSec * g.freq + g.phase) * 0.04) * dt;
            }

            const u = clamp01(g.age / g.maxAge);
            const env = smoothstep(0.0, 0.14, u) * Math.pow(1 - u, 1.55);
            const alpha = clamp01(env * g.peakAlpha * lerp(0.82, 1.0, windLevel));
            if (alpha <= 0.02) continue;

            const px = g.x * cw;
            const py = g.y * ch;
            const r = Math.max(0.8, g.size * (1 - u * 0.25));

            const rr = Math.round(lerp(226, 244, g.bright));
            const gg = Math.round(lerp(182, 212, g.bright));
            const bb = Math.round(lerp(116, 156, g.bright));

            ctx.fillStyle = `rgba(${rr}, ${gg}, ${bb}, ${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = `rgba(${rr}, ${gg}, ${bb}, ${(alpha * 0.42).toFixed(3)})`;
            ctx.lineWidth = r * 0.85;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(px - r * 2.4, py + r * 0.28);
            ctx.lineTo(px, py);
            ctx.stroke();
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    ensureStageVisible();
    tryInitModel();
    rafId = window.requestAnimationFrame(tick);
    return () => {
      unsubImg();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isDesert, stageRef, timingRef]);

  if (!isDesert) return null;

  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 pointer-events-none select-none overflow-hidden"
      style={{ zIndex: DESERT_ROCK_SAND_BOUNDS.zIndex }}
    >
      {/* Photo-locked 1:1 stage synced every frame to (imgX, imgY, drawW, drawH) of public/col-bg.jpg */}
      <div
        ref={stageRef}
        className="absolute top-0 left-0 overflow-visible will-change-transform"
        style={{ opacity: 0, visibility: 'hidden', backfaceVisibility: 'hidden' }}
      >
        {/* Physically coupled, dry-matte photo-sampled desert sand locked pixel-for-pixel to the white rock */}
        <canvas
          ref={sandCanvasRef}
          width={SAND_CANVAS_W}
          height={SAND_CANVAS_H}
          data-layer="desert-rock-sand-cover"
          className="absolute pointer-events-none"
          style={{
            left: `${DESERT_ROCK_SAND_BOUNDS.leftPct}%`,
            top: `${DESERT_ROCK_SAND_BOUNDS.topPct}%`,
            width: `${DESERT_ROCK_SAND_BOUNDS.widthPct}%`,
            height: `${DESERT_ROCK_SAND_BOUNDS.heightPct}%`,
            zIndex: DESERT_ROCK_SAND_BOUNDS.zIndex,
            filter: 'var(--sand-filter, none)',
            backfaceVisibility: 'hidden',
            transform: 'translateZ(0)',
          }}
        />

        {/* Wind-swept golden sand grains (#E8C38A) lifting rightward off the active eroding sand ridge */}
        <canvas
          ref={particleCanvasRef}
          width={300}
          height={160}
          className="absolute pointer-events-none"
          style={{
            left: '18.6%',
            top: '73.2%',
            width: '22.4%',
            height: '17.5%',
            zIndex: DESERT_ROCK_SAND_BOUNDS.zIndex + 1,
            filter: 'var(--sand-particle-filter, none)',
            backfaceVisibility: 'hidden',
            transform: 'translateZ(0)',
          }}
        />
      </div>
    </div>
  );
});
