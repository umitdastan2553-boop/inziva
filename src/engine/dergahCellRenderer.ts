import { AtmospherePalette } from './atmosphere';
import {
  CandleRenderState,
  drawCandleRoomBounceLight,
  drawDergahBeeswaxCandle,
  drawPhotoCandleWallHalo,
  drawPhotoSeatedBeeswaxCandle,
  sampleCandleFlicker,
} from './candleRenderer';
import { DERGAH_3D_BG_URL, getCachedImage } from './imageCache';
import { prefersReducedMotion } from './natureLifeRenderer';
import {
  createRareTimedEventState,
  stepRareTimedEvent,
} from './rareNatureEventBus';
import { computeFireFlicker, drawSanctuaryDervish } from './restSceneRenderer';
import { SanctuaryRenderParams } from './sanctuaryRenderer';
import { computePanoramicCoverStageRect, drawCroppedCoverImage } from './sceneStageMath';
import { readAudioReactivity, stepAudioReactivity } from '../utils/audioReactivity';
import { isMobileOrNativePlatform } from '../utils/nativeBridge';

const dergahCloudShadowEvent = createRareTimedEventState(210, 360);
let lastDergahCloudWindTime = -1;

// ============================================================================
// AUDIO-REACTIVE DERGÂH WINDOW GLASS RAIN (CONDENSATION + 6–14 SLOW DROPLETS)
// - Triggered smoothly by `dergah_window_rain` mixer level (> 0.05)
// - Appears gently over ~2.0s; dries & fades smoothly over ~3.0s when set to 0
// - Strictly clipped inside pixel-locked window glass panes (Plane 1, depth: 1)
//   so wood mullions, stone recess, book, and hands are NEVER touched
// ============================================================================

interface WindowGlassDroplet {
  paneIndex: number;
  u: number; // horizontal 0.14..0.86 inside pane sliver
  v: number; // vertical 0..1 inside pane
  speed: number; // slow downward glide in pane-height / sec
  trailFrac: number; // wet tail length fraction
  radius: number; // droplet bead radius
  pauseTimer: number;
  pauseDur: number;
  meanderPhase: number;
}

const DERGAH_WINDOW_DROPLET_POOL: WindowGlassDroplet[] = (() => {
  const pool: WindowGlassDroplet[] = [];
  let seed = 0x5a7c19e3;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 14; i++) {
    pool.push({
      paneIndex: i,
      u: 0.16 + rnd() * 0.68,
      v: rnd(),
      speed: 0.032 + rnd() * 0.044,
      trailFrac: 0.065 + rnd() * 0.085,
      radius: 0.95 + rnd() * 0.78,
      pauseTimer: 1.2 + rnd() * 3.8,
      pauseDur: 0,
      meanderPhase: rnd() * Math.PI * 2,
    });
  }
  return pool;
})();

let dergahWindowRainVis = 0;
let lastDergahWindowRainMs = -1;

export function stepAndDrawDergahWindowGlassRain(params: {
  ctx: CanvasRenderingContext2D;
  traceWindowGlassPanes: () => void;
  winGlassL: (ny: number) => number;
  winGlassR: (ny: number) => number;
  glassPanes: ReadonlyArray<readonly [number, number]>;
  toScreenX: (nx: number) => number;
  toScreenY: (ny: number) => number;
  imgScale: number;
  nightF: number;
  candleFlick: number;
}): void {
  const {
    ctx,
    traceWindowGlassPanes,
    winGlassL,
    winGlassR,
    glassPanes,
    toScreenX,
    toScreenY,
    imgScale,
    nightF,
    candleFlick,
  } = params;

  const nowMs =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  const rawDt =
    lastDergahWindowRainMs >= 0 ? (nowMs - lastDergahWindowRainMs) / 1000 : 0.016;
  const dt = Math.max(0.001, Math.min(0.05, rawDt > 0 ? rawDt : 0.016));
  lastDergahWindowRainMs = nowMs;

  const react = stepAudioReactivity(dt);
  const rainLvl = react.activeVenue === 'dergah_hucresi' ? react.rainLevel : 0;
  const targetVis = rainLvl > 0.05 ? clamp01((rainLvl - 0.05) / 0.95) : 0;

  // Smooth condensation appearance (~2.0s) and gentle drying (~3.0s)
  if (targetVis > dergahWindowRainVis) {
    dergahWindowRainVis = Math.min(targetVis, dergahWindowRainVis + dt / 2.0);
  } else if (targetVis < dergahWindowRainVis) {
    dergahWindowRainVis = Math.max(targetVis, dergahWindowRainVis - dt / 3.0);
  }

  if (dergahWindowRainVis <= 0.004 || glassPanes.length === 0) return;

  const reduced = react.reducedMotion || prefersReducedMotion();
  const speedMul = (reduced ? 0.18 : 1.0) * (0.65 + rainLvl * 0.65);
  const vis = dergahWindowRainVis;
  const activeCount = Math.max(6, Math.min(14, Math.round(6 + rainLvl * 8)));

  // Step active slow-trailing droplets (zero allocations)
  for (let i = 0; i < activeCount; i++) {
    const d = DERGAH_WINDOW_DROPLET_POOL[i];
    if (d.pauseDur > 0) {
      d.pauseDur -= dt;
      continue;
    }
    d.pauseTimer -= dt;
    if (!reduced && d.pauseTimer <= 0) {
      // Natural brief glass surface-tension hesitation
      d.pauseDur = 0.45 + ((i * 0.37) % 1.15);
      d.pauseTimer = 2.6 + ((i * 0.71) % 3.4);
      continue;
    }
    d.v += d.speed * speedMul * dt;
    if (d.v > 1.12) {
      d.v = -0.06;
      d.u = 0.16 + (((d.u * 1.73 + 0.29) % 0.68) + 0.68) % 0.68;
    }
  }

  // Compute vertical bounds of all glass panes for soft feathered condensation mist
  let minNY = 1;
  let maxNY = 0;
  for (let pIdx = 0; pIdx < glassPanes.length; pIdx++) {
    if (glassPanes[pIdx][0] < minNY) minNY = glassPanes[pIdx][0];
    if (glassPanes[pIdx][1] > maxNY) maxNY = glassPanes[pIdx][1];
  }
  const topY = toScreenY(minNY);
  const botY = toScreenY(maxNY);
  const leftBoundX = toScreenX(Math.min(winGlassL(minNY), winGlassL(maxNY)) - 0.004);
  const rightBoundX = toScreenX(Math.max(winGlassR(minNY), winGlassR(maxNY)) + 0.004);
  const spanW = Math.max(4, rightBoundX - leftBoundX);
  const spanH = Math.max(8, botY - topY);

  ctx.save();
  traceWindowGlassPanes();
  ctx.clip();

  // 1. Subtle glass moisture condensation mist (feathered vertically & horizontally, zero hard patch)
  const mistOp = (reduced ? 0.75 : 1.0) * vis * lerp(0.18, 0.14, nightF);
  const mistGrad = ctx.createLinearGradient(0, topY, 0, botY);
  if (nightF > 0.45) {
    // Night: cool moonlight mist above + faint warm candle interior reflection near lower glass
    const candleTint = clamp01(0.45 + candleFlick * 0.45);
    mistGrad.addColorStop(0.0, `rgba(148, 174, 212, ${(mistOp * 0.55).toFixed(3)})`);
    mistGrad.addColorStop(0.5, `rgba(164, 186, 216, ${(mistOp * 0.88).toFixed(3)})`);
    mistGrad.addColorStop(
      1.0,
      `rgba(242, 204, 152, ${(mistOp * 0.78 * candleTint).toFixed(3)})`
    );
  } else {
    // Day: cool silvery overcast window moisture sheen
    mistGrad.addColorStop(0.0, `rgba(214, 226, 238, ${(mistOp * 0.55).toFixed(3)})`);
    mistGrad.addColorStop(0.45, `rgba(222, 232, 242, ${(mistOp * 0.95).toFixed(3)})`);
    mistGrad.addColorStop(1.0, `rgba(202, 216, 230, ${(mistOp * 0.65).toFixed(3)})`);
  }
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = mistGrad;
  ctx.fillRect(leftBoundX, topY, spanW, spanH);

  // 2. 6–14 slow downward-sliding window raindrops with delicate wet trails (opacity 0.15–0.38)
  const dropBaseOp = (reduced ? 0.72 : 1.0) * vis * lerp(0.35, 0.31, nightF);
  ctx.lineCap = 'round';

  for (let i = 0; i < activeCount; i++) {
    const d = DERGAH_WINDOW_DROPLET_POOL[i];
    const [paneY0, paneY1] = glassPanes[d.paneIndex % glassPanes.length];
    const paneH = Math.max(0.01, paneY1 - paneY0);
    const ny = paneY0 + d.v * paneH;
    const nyHead = Math.max(paneY0, Math.min(paneY1, ny));
    const nyTail = Math.max(paneY0, ny - d.trailFrac * paneH);

    // Smooth entry/exit fade near pane borders so droplets never pop at wooden crossbars
    const edgeEnv =
      clamp01((d.v + 0.04) / 0.14) * clamp01((1.08 - d.v) / 0.16);
    if (edgeEnv <= 0.02) continue;

    const meander = Math.sin(d.v * 11.5 + d.meanderPhase) * 0.06;
    const uClamped = Math.max(0.12, Math.min(0.88, d.u + meander));

    const nxHead = lerp(winGlassL(nyHead), winGlassR(nyHead), uClamped);
    const nxTail = lerp(winGlassL(nyTail), winGlassR(nyTail), d.u);
    const hx = toScreenX(nxHead);
    const hy = toScreenY(nyHead);
    const tx = toScreenX(nxTail);
    const ty = toScreenY(nyTail);

    const a = clamp01(dropBaseOp * edgeEnv);
    if (a <= 0.015) continue;

    // Subtle trailing moisture line
    const trailGrad = ctx.createLinearGradient(tx, ty, hx, hy);
    const rCol = Math.round(lerp(220, 244, nightF * 0.55));
    const gCol = Math.round(lerp(234, 224, nightF * 0.35));
    const bCol = Math.round(lerp(248, 196, nightF * 0.42));
    trailGrad.addColorStop(0.0, `rgba(${rCol}, ${gCol}, ${bCol}, 0)`);
    trailGrad.addColorStop(1.0, `rgba(${rCol}, ${gCol}, ${bCol}, ${(a * 0.56).toFixed(3)})`);

    ctx.strokeStyle = trailGrad;
    ctx.lineWidth = Math.max(0.6, d.radius * 0.58 * imgScale);
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(hx, hy);
    ctx.stroke();

    // Soft glass droplet bead catching outdoor daylight or interior warm candlelight
    const rx = Math.max(0.7, d.radius * 0.68 * imgScale);
    const ry = Math.max(1.05, d.radius * 1.24 * imgScale);
    ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${(a * 0.92).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(hx, hy, rx, ry, 0.04, 0, Math.PI * 2);
    ctx.fill();

    // Tiny specular lower-belly glint (warmed softly by hearth/candle at night)
    if (a > 0.1) {
      const glintR = nightF > 0.45 ? 255 : 244;
      const glintG = nightF > 0.45 ? 228 : 250;
      const glintB = nightF > 0.45 ? 186 : 255;
      ctx.fillStyle = `rgba(${glintR}, ${glintG}, ${glintB}, ${(a * 0.85).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(hx, hy + ry * 0.32, Math.max(0.45, rx * 0.46), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Rare 3.5–6 min daytime-only slow cloud shadow passing outside the Dergâh stone window
 * (strictly disabled in Night Mode so Night Mode lighting stays 100% untouched!).
 *
 * - Duration: 10–16 seconds, softly dimming ambient room daylight by ONLY 6–10% via a wide,
 *   softly feathered diagonal shadow wave sweeping from the left stone window across the room.
 * - Must be drawn BEFORE self-emitting hearth fire & beeswax candle glow so warm firelight
 *   never dims and becomes subtly richer by contrast.
 * - Returns normalized shadow intensity `0..1` so callers can apply a subtle ~7% warm glow lift.
 */
export function stepAndDrawDergahDaytimeCloudShadow(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  windTime: number,
  nightF: number,
  wetColdF: number,
  reducedMotion: boolean
): number {
  let dt = 0.016;
  if (lastDergahCloudWindTime >= 0) {
    const rawDt = windTime - lastDergahCloudWindTime;
    if (rawDt > 0 && rawDt < 0.25) {
      dt = Math.max(0.001, Math.min(0.05, rawDt));
    }
  }
  lastDergahCloudWindTime = windTime;

  // Strictly Daytime Mode only — automatically disabled & zeroed whenever Night Mode is active
  const isDaytime = nightF < 0.12;
  const prog = stepRareTimedEvent({
    scene: 'dergah_hucresi',
    state: dergahCloudShadowEvent,
    dt,
    minIntervalSec: 210,
    maxIntervalSec: 360,
    minDurationSec: 10,
    maxDurationSec: 16,
    canTriggerNaturally: isDaytime && wetColdF < 0.65,
    canTriggerManually: isDaytime,
    cancelIf: !isDaytime,
  });

  if (prog < 0) return 0;

  // Smooth fade-in -> broad serene passage -> smooth warm recovery
  const bell = Math.pow(Math.sin(Math.PI * clamp01(prog)), 1.35);
  const weatherScale = 1 - wetColdF * 0.45;
  const intensity = clamp01(bell * weatherScale * (1 - nightF * 8.0));
  if (intensity <= 0.002) return 0;

  // Wide diagonal cloud shadow sweeping left-window -> right across the room (6–10% ambient dip)
  const sweepT = reducedMotion ? 0.5 : lerp(-0.32, 1.32, clamp01(prog));
  const peakDim = 0.088 * intensity; // ~8.8% peak ambient daylight dimming

  ctx.save();
  ctx.globalCompositeOperation = 'multiply';

  // Broad feathered diagonal gradient band angled cleanly from the upper-left stone window
  const diagX0 = W * (sweepT - 0.68);
  const diagY0 = H * (sweepT * 0.28 - 0.24);
  const diagX1 = W * (sweepT + 0.68);
  const diagY1 = H * (sweepT * 0.28 + 0.72);
  const cloudGrad = ctx.createLinearGradient(diagX0, diagY0, diagX1, diagY1);
  cloudGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1)');
  cloudGrad.addColorStop(0.24, `rgba(${Math.round(lerp(255, 232, peakDim * 5.2))}, ${Math.round(lerp(255, 235, peakDim * 5.2))}, ${Math.round(lerp(255, 240, peakDim * 5.2))}, 1)`);
  cloudGrad.addColorStop(0.50, `rgba(${Math.round(lerp(255, 224, intensity * 0.78))}, ${Math.round(lerp(255, 228, intensity * 0.78))}, ${Math.round(lerp(255, 234, intensity * 0.78))}, 1)`);
  cloudGrad.addColorStop(0.76, `rgba(${Math.round(lerp(255, 232, peakDim * 5.2))}, ${Math.round(lerp(255, 235, peakDim * 5.2))}, ${Math.round(lerp(255, 240, peakDim * 5.2))}, 1)`);
  cloudGrad.addColorStop(1.0, 'rgba(255, 255, 255, 1)');

  ctx.fillStyle = cloudGrad;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  return intensity;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Deterministic PRNG so cut-stone ashlar courses, kilim geometry & fleece tufts stay 100% locked */
function createSeededRand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Point2D {
  x: number;
  y: number;
}

/** Bilinear perspective interpolation inside a 4-corner room quad (tl, tr, br, bl) */
function quadPt(tl: Point2D, tr: Point2D, br: Point2D, bl: Point2D, u: number, v: number): Point2D {
  const topX = lerp(tl.x, tr.x, u);
  const topY = lerp(tl.y, tr.y, u);
  const botX = lerp(bl.x, br.x, u);
  const botY = lerp(bl.y, br.y, u);
  return {
    x: lerp(topX, botX, v),
    y: lerp(topY, botY, v),
  };
}

/** Perspective-foreshortened spacing curve along depth u in [0, 1] */
function perspU(u: number, power: number): number {
  return Math.pow(clamp01(u), power);
}

interface SmallCandlePos {
  x: number;
  y: number;
  scale: number;
  phase: number;
  wallGlowDir?: -1 | 0 | 1;
}

interface DergahCellGeometry {
  cacheW: number;
  H: number;
  roomLeft: number;
  roomW: number;
  cellDervishH: number;
  // Diagonal corner architecture
  cornerX: number;
  cornerCeilY: number;
  cornerFloorY: number;
  leftFloorY: number;
  rightFloorY: number;
  // Recessed tall wooden left-wall window/doorway quad
  winTL: Point2D;
  winTR: Point2D;
  winBR: Point2D;
  winBL: Point2D;
  // Conical stone fireplace with Bursa/kaş arch (back-left corner)
  fpCX: number;
  fpW: number;
  fpMantelY: number;
  fpHearthY: number;
  fpBoxW: number;
  fpBoxTopY: number;
  fpBoxFloorY: number;
  // Live decorative flames (3 mantel + left wall bracket + right ornate sconce)
  mantelCandles: SmallCandlePos[];
  leftWallCandle: SmallCandlePos;
  rightSconceCandle: SmallCandlePos;
  rightSconceCX: number;
  rightSconceTopY: number;
  rightSconceH: number;
  // Hanging dervish cloak on right cut-stone wall
  cloakPegX: number;
  cloakPegY: number;
  cloakH: number;
  // Front-left striped-cloth chest/table & main 1:1 melting beeswax candle anchor
  chestCenterX: number;
  chestTopY: number;
  mainCandleX: number;
  mainCandleY: number;
  // Seated dervish on center-right cream sheepskin facing back-left fireplace
  dervishX: number;
  dervishY: number;
  // Right-wall white cotton floor mattress (sleep target on Duraklat!)
  mattressTL: Point2D;
  mattressTR: Point2D;
  mattressBR: Point2D;
  mattressBL: Point2D;
  bedSleepX: number;
  bedSleepY: number;
  bedDervishH: number;
  bedTiltAngle: number;
  // Leaning dervish staff tucked beside corner
  staffBaseX: number;
  staffBaseY: number;
  staffTopX: number;
  staffTopY: number;
}

interface DergahCellCache {
  canvas: HTMLCanvasElement;
  key: string;
  cacheW: number;
  geom: DergahCellGeometry;
}

let cachedCell: DergahCellCache | null = null;
let cachedFireSprite: HTMLCanvasElement | null = null;
let cachedCandleSprite: HTMLCanvasElement | null = null;
let cachedVignetteSprite: HTMLCanvasElement | null = null;

/** Offscreen-cached 256×256 warm golden-orange firelight halo (ZERO ctx.filter / shadowBlur -> 60 FPS!) */
function getFireLightSprite(): HTMLCanvasElement {
  if (cachedFireSprite) return cachedFireSprite;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 3, h, h, h);
    grad.addColorStop(0.0, 'rgba(255, 212, 118, 0.94)');
    grad.addColorStop(0.22, 'rgba(255, 154, 54, 0.54)');
    grad.addColorStop(0.52, 'rgba(218, 102, 24, 0.22)');
    grad.addColorStop(0.82, 'rgba(148, 56, 12, 0.06)');
    grad.addColorStop(1.0, 'rgba(110, 38, 8, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedFireSprite = c;
  return c;
}

/** Offscreen-cached 192×192 amber candle sconce radial halo (ZERO blur cost!) */
function getSconceLightSprite(): HTMLCanvasElement {
  if (cachedCandleSprite) return cachedCandleSprite;
  const s = 192;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 2, h, h, h);
    grad.addColorStop(0.0, 'rgba(255, 240, 186, 0.92)');
    grad.addColorStop(0.18, 'rgba(255, 184, 78, 0.52)');
    grad.addColorStop(0.48, 'rgba(226, 116, 32, 0.19)');
    grad.addColorStop(0.8, 'rgba(164, 66, 14, 0.05)');
    grad.addColorStop(1.0, 'rgba(120, 42, 8, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedCandleSprite = c;
  return c;
}

/** Offscreen-cached deep chiaroscuro dark umber edge & ceiling vignette */
function getChiaroscuroVignette(): HTMLCanvasElement {
  if (cachedVignetteSprite) return cachedVignetteSprite;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(s * 0.46, s * 0.54, s * 0.22, s * 0.5, s * 0.52, s * 0.72);
    grad.addColorStop(0.0, 'rgba(8, 6, 4, 0)');
    grad.addColorStop(0.55, 'rgba(8, 6, 4, 0.14)');
    grad.addColorStop(0.82, 'rgba(7, 5, 3, 0.48)');
    grad.addColorStop(1.0, 'rgba(5, 4, 3, 0.78)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedVignetteSprite = c;
  return c;
}

/**
 * Traces the authentic Bursa / Kaş Kemeri (stepped-shoulder pointed ogee arch)
 * exactly matching the traditional Ottoman stone hearth in the reference photograph!
 */
function traceBursaFireboxArch(
  ctx: CanvasRenderingContext2D,
  cx: number,
  boxW: number,
  topY: number,
  floorY: number
): void {
  const hw = boxW * 0.5;
  const h = floorY - topY;
  const shoulderY = topY + h * 0.46;
  const innerShoulderHW = hw * 0.84;

  ctx.beginPath();
  ctx.moveTo(cx - hw, floorY);
  // Straight vertical left stone jamb up to carved Bursa shoulder
  ctx.lineTo(cx - hw, shoulderY + h * 0.06);
  // Subtle inward stepped ogee curve into pointed Bursa arch crown
  ctx.bezierCurveTo(
    cx - hw,
    shoulderY - h * 0.06,
    cx - innerShoulderHW * 0.92,
    shoulderY - h * 0.11,
    cx - innerShoulderHW * 0.74,
    topY + h * 0.24
  );
  ctx.bezierCurveTo(
    cx - innerShoulderHW * 0.54,
    topY + h * 0.09,
    cx - hw * 0.16,
    topY + h * 0.03,
    cx,
    topY
  );
  // Symmetric right half of pointed Bursa arch
  ctx.bezierCurveTo(
    cx + hw * 0.16,
    topY + h * 0.03,
    cx + innerShoulderHW * 0.54,
    topY + h * 0.09,
    cx + innerShoulderHW * 0.74,
    topY + h * 0.24
  );
  ctx.bezierCurveTo(
    cx + innerShoulderHW * 0.92,
    shoulderY - h * 0.11,
    cx + hw,
    shoulderY - h * 0.06,
    cx + hw,
    shoulderY + h * 0.06
  );
  ctx.lineTo(cx + hw, floorY);
  ctx.closePath();
}

/**
 * Computes responsive diagonal corner cell geometry for BOTH:
 * - Landscape Desktop (with generous room for sidebar open/closed pan)
 * - Portrait Mobile 360px–430px (balanced framing so fireplace, dervish, mattress, cloak & melting candle all fit cleanly!)
 */
function computeCellGeometry(W: number, H: number, isPortrait: boolean): DergahCellGeometry {
  // Extra overscan width on desktop so smooth sidebar camera shift NEVER reveals an edge seam
  const overscan = isPortrait ? 44 : Math.round(Math.min(340, W * 0.26));
  const cacheW = Math.round(W + overscan * 2);
  const roomW = isPortrait ? W : Math.min(W, Math.max(760, H * 1.56));
  const roomLeft = (cacheW - roomW) * 0.5;

  const cellDervishH = isPortrait
    ? Math.round(Math.max(225, Math.min(H * 0.415, W * 0.65)))
    : Math.round(Math.max(270, Math.min(H * 0.60, roomW * 0.43)));

  // Diagonal corner seam right behind the conical fireplace
  const cornerX = roomLeft + roomW * (isPortrait ? 0.49 : 0.525);
  const cornerCeilY = H * (isPortrait ? 0.03 : 0.01);
  const cornerFloorY = H * (isPortrait ? 0.555 : 0.62);
  const leftFloorY = H * (isPortrait ? 0.76 : 0.89);
  const rightFloorY = H * (isPortrait ? 0.875 : 0.985);

  // Deeply recessed tall wooden left-wall window/doorway quad
  const leftWallTL: Point2D = { x: 0, y: -H * 0.05 };
  const leftWallTR: Point2D = { x: cornerX, y: cornerCeilY };
  const leftWallBR: Point2D = { x: cornerX, y: cornerFloorY };
  const leftWallBL: Point2D = { x: 0, y: leftFloorY };

  const winU0 = isPortrait ? 0.1 : 0.22;
  const winU1 = isPortrait ? 0.22 : 0.34;
  const winTL = quadPt(leftWallTL, leftWallTR, leftWallBR, leftWallBL, winU0, 0.06);
  const winTR = quadPt(leftWallTL, leftWallTR, leftWallBR, leftWallBL, winU1, 0.14);
  const winBR = quadPt(leftWallTL, leftWallTR, leftWallBR, leftWallBL, winU1, 0.72);
  const winBL = quadPt(leftWallTL, leftWallTR, leftWallBR, leftWallBL, winU0, 0.78);

  // Back-left corner conical stone fireplace (Taş Ocak)
  const fpCX = roomLeft + roomW * (isPortrait ? 0.285 : 0.38);
  const fpW = isPortrait ? Math.min(roomW * 0.38, H * 0.22) : Math.min(roomW * 0.205, H * 0.33);
  const fpMantelY = H * (isPortrait ? 0.325 : 0.352);
  const fpHearthY = H * (isPortrait ? 0.585 : 0.642);
  const fpBoxW = fpW * 0.58;
  const fpBoxTopY = fpMantelY + (fpHearthY - fpMantelY) * 0.09;
  const fpBoxFloorY = fpHearthY - 2;

  // 3 small burning candles sitting along the flat stone fireplace mantel shelf
  const mantelCandles: SmallCandlePos[] = [
    { x: fpCX - fpW * 0.41, y: fpMantelY - 1, scale: 0.74, phase: 0.4 },
    { x: fpCX + fpW * 0.01, y: fpMantelY - 2, scale: 0.78, phase: 2.1 },
    { x: fpCX + fpW * 0.42, y: fpMantelY - 1, scale: 0.72, phase: 4.3 },
  ];

  // Left foreground rustic wooden wall bracket candle
  const leftWallCandle: SmallCandlePos = {
    x: roomLeft + roomW * (isPortrait ? 0.055 : 0.055),
    y: H * (isPortrait ? 0.39 : 0.395),
    scale: isPortrait ? 0.92 : 1.18,
    phase: 1.3,
    wallGlowDir: -1,
  };

  // Right wall ornate carved dark-wood candle sconce
  const rightSconceCX = roomLeft + roomW * (isPortrait ? 0.905 : 0.928);
  const rightSconceTopY = H * (isPortrait ? 0.145 : 0.11);
  const rightSconceH = H * (isPortrait ? 0.24 : 0.31);
  const rightSconceCandleTopY =
    rightSconceTopY + rightSconceH * 0.78 - Math.max(15, rightSconceH * 0.14) + 2;
  const rightSconceCandle: SmallCandlePos = {
    x: rightSconceCX - (isPortrait ? 5 : 9),
    y: rightSconceCandleTopY,
    scale: isPortrait ? 0.96 : 1.16,
    phase: 3.6,
    wallGlowDir: 1,
  };

  // Hanging light-earth/beige dervish cloak on wooden peg along the right stone wall
  const cloakPegX = roomLeft + roomW * (isPortrait ? 0.655 : 0.618);
  const cloakPegY = H * (isPortrait ? 0.22 : 0.215);
  const cloakH = H * (isPortrait ? 0.315 : 0.375);

  // Front-left striped-cloth wooden chest/table + main 1:1 melting beeswax candle anchor
  // Carefully kept inside left-foreground on BOTH desktop (clear of sidebar!) & portrait mobile!
  const chestCenterX = roomLeft + roomW * (isPortrait ? 0.165 : 0.235);
  const chestTopY = H * (isPortrait ? 0.735 : 0.655);
  const mainCandleX = roomLeft + roomW * (isPortrait ? 0.185 : 0.258);
  const mainCandleY = chestTopY + (isPortrait ? 2 : 3);

  // Seated dervish on the center-right fluffy cream sheepskin, facing LEFT toward the stone hearth!
  const dervishX = roomLeft + roomW * (isPortrait ? 0.515 : 0.50);
  const dervishY = H * (isPortrait ? 0.755 : 0.805);

  // Right-wall diagonal white cotton floor mattress (exact reference photo layout!)
  const rightWallTL: Point2D = { x: cornerX, y: cornerCeilY };
  const rightWallTR: Point2D = { x: cacheW, y: -H * 0.04 };
  const rightWallBR: Point2D = { x: cacheW, y: rightFloorY };
  const rightWallBL: Point2D = { x: cornerX, y: cornerFloorY };

  // Mattress head sits near upper-left of right wall seam; foot extends diagonally down-right!
  const mHeadWall = quadPt(rightWallTL, rightWallTR, rightWallBR, rightWallBL, isPortrait ? 0.14 : 0.13, 1.0);
  const mFootWall = quadPt(rightWallTL, rightWallTR, rightWallBR, rightWallBL, isPortrait ? 0.88 : 0.76, 1.0);
  const matWidthX = isPortrait ? -roomW * 0.22 : -roomW * 0.145;
  const matWidthY = isPortrait ? H * 0.055 : H * 0.072;

  const mattressTL: Point2D = { x: mHeadWall.x + matWidthX * 0.78, y: mHeadWall.y + matWidthY * 0.72 };
  const mattressTR: Point2D = { x: mHeadWall.x + 2, y: mHeadWall.y + 4 };
  const mattressBR: Point2D = { x: mFootWall.x + 2, y: mFootWall.y + 8 };
  const mattressBL: Point2D = { x: mFootWall.x + matWidthX * 1.12, y: mFootWall.y + matWidthY * 1.15 };

  // Bed sleep anchor: center of the diagonal white cotton mattress & sized directly from mattress length (~79% fill!)
  const bedCenter = quadPt(mattressTL, mattressTR, mattressBR, mattressBL, 0.52, 0.50);
  const matLen = Math.hypot(mattressBR.x - mattressTR.x, mattressBR.y - mattressTR.y);
  const bedAngle = Math.atan2(mattressBR.y - mattressTR.y, mattressBR.x - mattressTR.x) * 0.78;
  const bedDervishH = Math.round(matLen * 1.32);

  // Leaning forked wooden staff tucked modestly against the back-left stone shoulder
  const staffBaseX = fpCX + fpW * 0.53;
  const staffBaseY = fpHearthY - 2;
  const staffTopX = fpCX + fpW * 0.44;
  const staffTopY = fpMantelY - cellDervishH * 0.11;

  return {
    cacheW,
    H,
    roomLeft,
    roomW,
    cellDervishH,
    cornerX,
    cornerCeilY,
    cornerFloorY,
    leftFloorY,
    rightFloorY,
    winTL,
    winTR,
    winBR,
    winBL,
    fpCX,
    fpW,
    fpMantelY,
    fpHearthY,
    fpBoxW,
    fpBoxTopY,
    fpBoxFloorY,
    mantelCandles,
    leftWallCandle,
    rightSconceCandle,
    rightSconceCX,
    rightSconceTopY,
    rightSconceH,
    cloakPegX,
    cloakPegY,
    cloakH,
    chestCenterX,
    chestTopY,
    mainCandleX,
    mainCandleY,
    dervishX,
    dervishY,
    mattressTL,
    mattressTR,
    mattressBR,
    mattressBL,
    bedSleepX: bedCenter.x,
    bedSleepY: bedCenter.y + bedDervishH * 0.035,
    bedDervishH,
    bedTiltAngle: bedAngle,
    staffBaseX,
    staffBaseY,
    staffTopX,
    staffTopY,
  };
}

/**
 * Draws large, heavy, perspective-converging dressed rectangular cut-stone ashlar blocks
 * with unmistakable recessed mortar lines, weathered olive-beige-grey tones, and chiaroscuro falloff!
 */
function drawCutStoneAshlarWall(
  ctx: CanvasRenderingContext2D,
  tl: Point2D,
  tr: Point2D,
  br: Point2D,
  bl: Point2D,
  rows: number,
  cols: number,
  perspPower: number,
  litCenterU: number,
  litCenterV: number,
  baseBright: number,
  rand: () => number
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.clip();

  // Deep recessed mortar bed behind all ashlar stones
  ctx.fillStyle = 'rgb(14, 13, 10)';
  ctx.fill();

  for (let r = 0; r < rows; r++) {
    const v0 = r / rows;
    const v1 = (r + 1) / rows;
    const stagger = r % 2 === 0 ? 0 : 0.48;

    for (let c = -1; c <= cols; c++) {
      const rawU0 = (c + stagger) / cols;
      const rawU1 = (c + 1 + stagger) / cols;
      const u0 = perspU(Math.max(0, rawU0), perspPower);
      const u1 = perspU(Math.min(1, rawU1), perspPower);
      if (u1 - u0 < 0.006) continue;

      const p0 = quadPt(tl, tr, br, bl, u0, v0);
      const p1 = quadPt(tl, tr, br, bl, u1, v0);
      const p2 = quadPt(tl, tr, br, bl, u1, v1);
      const p3 = quadPt(tl, tr, br, bl, u0, v1);

      const cu = (u0 + u1) * 0.5;
      const cv = (v0 + v1) * 0.5;

      // Chiaroscuro light pool: warm olive-beige firelit belly, dark shadowed ceiling & outer corners
      const du = (cu - litCenterU) * 1.45;
      const dv = (cv - litCenterV) * 1.6;
      const dist = Math.hypot(du, dv);
      const pool = Math.max(0.18, 1.0 - dist * 0.92);
      const ceilingShade = clamp01((cv - 0.02) / 0.35);
      const stoneVar = 0.84 + rand() * 0.3;
      const lum = baseBright * (0.28 + 0.72 * pool) * (0.44 + 0.56 * ceilingShade) * stoneVar;

      // Reference photo aged Anatolian limestone / olive-taupe-beige hue
      const warmTint = rand() * 8 - 4;
      const rr = Math.round(clamp01(lum * 1.06 + warmTint * 0.004) * 138);
      const gg = Math.round(clamp01(lum * 1.02) * 130);
      const bb = Math.round(clamp01(lum * 0.84) * 104);

      // Subtle bevelled stone gradient across each individual block
      const blockGrad = ctx.createLinearGradient(p0.x, p0.y, p2.x, p2.y);
      blockGrad.addColorStop(0.0, `rgb(${Math.min(220, rr + 11)}, ${Math.min(215, gg + 10)}, ${Math.min(185, bb + 7)})`);
      blockGrad.addColorStop(0.55, `rgb(${rr}, ${gg}, ${bb})`);
      blockGrad.addColorStop(1.0, `rgb(${Math.max(8, rr - 14)}, ${Math.max(8, gg - 13)}, ${Math.max(6, bb - 10)})`);

      ctx.fillStyle = blockGrad;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.closePath();
      ctx.fill();

      // Subtle weathered chisel pitting & stone patina patches inside the block
      const pits = 2 + Math.floor(rand() * 3);
      for (let k = 0; k < pits; k++) {
        const pu = lerp(u0 + 0.01, u1 - 0.01, rand());
        const pv = lerp(v0 + 0.02, v1 - 0.02, rand());
        const pt = quadPt(tl, tr, br, bl, pu, pv);
        const rx = 2 + rand() * 7;
        const ry = 1.2 + rand() * 3.5;
        ctx.fillStyle = rand() > 0.45 ? 'rgba(12, 11, 8, 0.14)' : 'rgba(182, 174, 146, 0.07)';
        ctx.beginPath();
        ctx.ellipse(pt.x, pt.y, rx, ry, (rand() - 0.5) * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp dark recessed ashlar mortar joints (signature feature of the reference photo!)
      ctx.strokeStyle = 'rgba(14, 12, 9, 0.78)';
      ctx.lineWidth = Math.max(1.15, (p2.x - p3.x) * 0.016);
      ctx.stroke();

      // Subtle warm highlight catching the upper bevel of firelit blocks
      if (pool > 0.48 && cv > 0.14) {
        ctx.strokeStyle = `rgba(196, 184, 148, ${(0.16 * pool).toFixed(3)})`;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(p0.x + 1, p0.y + 1);
        ctx.lineTo(p1.x - 1, p1.y + 1);
        ctx.stroke();
      }
    }
  }

  ctx.restore();
}

/**
 * Draws a rich perspective-mapped traditional Anatolian woven kilim with stepped geometric
 * lozenge medallions, sawtooth borders, and subtle textile yarn texture.
 */
function drawPerspectiveAnatolianKilim(
  ctx: CanvasRenderingContext2D,
  tl: Point2D,
  tr: Point2D,
  br: Point2D,
  bl: Point2D,
  style: 'burgundy_hearth' | 'green_foreground',
  rand: () => number
): void {
  ctx.save();
  // Soft contact shadow along kilim hem
  ctx.fillStyle = 'rgba(6, 4, 3, 0.42)';
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y + 2);
  ctx.lineTo(tr.x + 2, tr.y + 2);
  ctx.lineTo(br.x + 3, br.y + 3);
  ctx.lineTo(bl.x - 2, bl.y + 3);
  ctx.closePath();
  ctx.fill();

  // Clip cleanly inside the perspective kilim quad
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.clip();

  // Base woven field gradient (warmer near hearth, deeper shadow near foreground edges)
  const baseGrad = ctx.createLinearGradient(tl.x, tl.y, br.x, br.y);
  if (style === 'burgundy_hearth') {
    baseGrad.addColorStop(0.0, 'rgb(112, 42, 32)');
    baseGrad.addColorStop(0.55, 'rgb(84, 31, 25)');
    baseGrad.addColorStop(1.0, 'rgb(52, 20, 17)');
  } else {
    baseGrad.addColorStop(0.0, 'rgb(34, 52, 38)');
    baseGrad.addColorStop(0.5, 'rgb(28, 43, 33)');
    baseGrad.addColorStop(1.0, 'rgb(17, 26, 20)');
  }
  ctx.fillStyle = baseGrad;
  ctx.fill();

  const fillQuad = (u0: number, v0: number, u1: number, v1: number, color: string) => {
    const a = quadPt(tl, tr, br, bl, u0, v0);
    const b = quadPt(tl, tr, br, bl, u1, v0);
    const c = quadPt(tl, tr, br, bl, u1, v1);
    const d = quadPt(tl, tr, br, bl, u0, v1);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fill();
  };

  const fillDiamond = (cu: number, cv: number, ru: number, rv: number, color: string) => {
    const top = quadPt(tl, tr, br, bl, cu, cv - rv);
    const right = quadPt(tl, tr, br, bl, cu + ru, cv);
    const bot = quadPt(tl, tr, br, bl, cu, cv + rv);
    const left = quadPt(tl, tr, br, bl, cu - ru, cv);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(right.x, right.y);
    ctx.lineTo(bot.x, bot.y);
    ctx.lineTo(left.x, left.y);
    ctx.closePath();
    ctx.fill();
  };

  // Outer multi-band woven borders (ochre, cream-gold, forest green / burgundy)
  const b1 = 0.08;
  const b2 = 0.14;
  fillQuad(b1, b1, 1 - b1, 1 - b1, style === 'burgundy_hearth' ? 'rgb(36, 56, 40)' : 'rgb(88, 32, 26)');
  fillQuad(b2, b2, 1 - b2, 1 - b2, style === 'burgundy_hearth' ? 'rgb(96, 36, 28)' : 'rgb(28, 46, 34)');

  // Geometric border dots / stepped cream & ochre border stars
  const stepsU = 14;
  for (let i = 0; i <= stepsU; i++) {
    const u = 0.04 + (i / stepsU) * 0.92;
    const col = i % 2 === 0 ? 'rgba(202, 168, 108, 0.72)' : 'rgba(154, 72, 42, 0.78)';
    fillDiamond(u, 0.04, 0.022, 0.024, col);
    fillDiamond(u, 0.96, 0.022, 0.024, col);
  }
  const stepsV = 10;
  for (let i = 1; i < stepsV; i++) {
    const v = 0.08 + (i / stepsV) * 0.84;
    const col = i % 2 === 0 ? 'rgba(202, 168, 108, 0.72)' : 'rgba(154, 72, 42, 0.78)';
    fillDiamond(0.04, v, 0.022, 0.028, col);
    fillDiamond(0.96, v, 0.022, 0.028, col);
  }

  // Concentric traditional Anatolian diamond medallions across the kilim field
  if (style === 'burgundy_hearth') {
    const centers = [
      { u: 0.34, v: 0.42 },
      { u: 0.66, v: 0.56 },
      { u: 0.52, v: 0.28 },
      { u: 0.46, v: 0.72 },
    ];
    for (const m of centers) {
      fillDiamond(m.u, m.v, 0.16, 0.16, 'rgb(32, 54, 38)');
      fillDiamond(m.u, m.v, 0.115, 0.115, 'rgb(166, 114, 52)');
      fillDiamond(m.u, m.v, 0.075, 0.075, 'rgb(108, 36, 28)');
      fillDiamond(m.u, m.v, 0.036, 0.036, 'rgb(212, 186, 134)');
    }
  } else {
    // Large foreground kilim matching reference photo's bold emerald-green & burgundy concentric lozenges
    const centers = [
      { u: 0.28, v: 0.54 },
      { u: 0.56, v: 0.5 },
      { u: 0.82, v: 0.46 },
    ];
    for (const m of centers) {
      fillDiamond(m.u, m.v, 0.165, 0.28, 'rgb(92, 31, 25)');
      fillDiamond(m.u, m.v, 0.115, 0.2, 'rgb(32, 54, 39)');
      fillDiamond(m.u, m.v, 0.074, 0.125, 'rgb(152, 98, 44)');
      fillDiamond(m.u, m.v, 0.042, 0.07, 'rgb(104, 34, 26)');
      fillDiamond(m.u, m.v, 0.018, 0.03, 'rgb(212, 188, 138)');
    }
  }

  // Fine woven wool weft lines & aged floor wear patina
  ctx.strokeStyle = 'rgba(12, 9, 6, 0.18)';
  ctx.lineWidth = 0.85;
  for (let i = 1; i < 24; i++) {
    const v = i / 24;
    const pL = quadPt(tl, tr, br, bl, 0, v);
    const pR = quadPt(tl, tr, br, bl, 1, v);
    ctx.beginPath();
    ctx.moveTo(pL.x, pL.y);
    ctx.lineTo(pR.x, pR.y);
    ctx.stroke();
  }

  // Subtle scattered cream-gold geometric weave flecks
  ctx.fillStyle = 'rgba(218, 192, 140, 0.22)';
  for (let k = 0; k < 44; k++) {
    const p = quadPt(tl, tr, br, bl, 0.06 + rand() * 0.88, 0.06 + rand() * 0.88);
    ctx.fillRect(p.x, p.y, 2.0, 1.2);
  }

  ctx.restore();
}

/**
 * Draws a lush, fluffy, scalloped cream-white sheepskin pelt (koyun postu / posteki)
 * resting organically atop the Anatolian kilims!
 */
function drawFluffySheepskin(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rot: number,
  warmth: number,
  rand: () => number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);

  // Soft contact shadow on kilim
  ctx.fillStyle = 'rgba(10, 6, 4, 0.44)';
  ctx.beginPath();
  ctx.ellipse(2, 4, rx * 1.03, ry * 1.04, 0, 0, Math.PI * 2);
  ctx.fill();

  // Organic multi-lobed sheepskin silhouette (ruffled fleece perimeter)
  const buildPeltPath = (scale: number) => {
    const lobes = 22;
    ctx.beginPath();
    for (let i = 0; i <= lobes; i++) {
      const a = (i / lobes) * Math.PI * 2;
      // Characteristic hourglass-with-legs sheepskin shape + wool tuft ripples
      const limbStretch = 1.0 + 0.14 * Math.cos(a * 4 + 0.45) + 0.06 * Math.sin(a * 11);
      const px = Math.cos(a) * rx * scale * limbStretch;
      const py = Math.sin(a) * ry * scale * (0.94 + 0.1 * Math.sin(a * 3));
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  // Warm cream-ivory fleece base catching amber hearth light
  const peltGrad = ctx.createRadialGradient(-rx * 0.18, -ry * 0.22, rx * 0.1, 0, 0, rx * 1.15);
  peltGrad.addColorStop(
    0.0,
    `rgb(${Math.round(198 + warmth * 26)}, ${Math.round(182 + warmth * 16)}, ${Math.round(148 + warmth * 6)})`
  );
  peltGrad.addColorStop(
    0.58,
    `rgb(${Math.round(166 + warmth * 18)}, ${Math.round(151 + warmth * 10)}, ${Math.round(122)})`
  );
  peltGrad.addColorStop(1.0, `rgb(${Math.round(112 + warmth * 12)}, ${Math.round(101 + warmth * 6)}, 82)`);

  buildPeltPath(1.0);
  ctx.fillStyle = peltGrad;
  ctx.fill();

  // Layered fluffy curly wool tufts across the pelt surface
  for (let i = 0; i < 34; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * 0.84;
    const tx = Math.cos(ang) * rx * dist;
    const ty = Math.sin(ang) * ry * dist;
    const tr = Math.max(2.6, rx * (0.06 + rand() * 0.07));

    ctx.fillStyle =
      rand() > 0.38
        ? `rgba(${Math.round(220 + warmth * 20)}, ${Math.round(206 + warmth * 14)}, 174, 0.34)`
        : 'rgba(84, 72, 54, 0.22)';
    ctx.beginPath();
    ctx.ellipse(tx, ty, tr * 1.25, tr * 0.65, (rand() - 0.5) * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draws the hanging coarse wool light-earth/beige dervish cloak (asılı hırka / aba)
 * draped from a wooden wall peg on the right cut-stone wall!
 */
function drawHangingDervishCloak(
  ctx: CanvasRenderingContext2D,
  pegX: number,
  pegY: number,
  cloakH: number
): void {
  const w = cloakH * 0.24;

  ctx.save();
  // Rustic wooden wall peg driven into the mortar joint
  ctx.fillStyle = 'rgb(64, 46, 30)';
  ctx.beginPath();
  ctx.ellipse(pegX, pegY, Math.max(3, w * 0.09), Math.max(2.5, w * 0.075), 0, 0, Math.PI * 2);
  ctx.fill();

  // Soft cast shadow falling diagonally rightward across the cut-stone blocks
  ctx.fillStyle = 'rgba(10, 9, 7, 0.42)';
  ctx.beginPath();
  ctx.moveTo(pegX + 3, pegY + 4);
  ctx.bezierCurveTo(pegX + w * 0.85, pegY + cloakH * 0.28, pegX + w * 0.95, pegY + cloakH * 0.74, pegX + w * 0.72, pegY + cloakH * 1.02);
  ctx.lineTo(pegX - w * 0.1, pegY + cloakH * 0.96);
  ctx.closePath();
  ctx.fill();

  // Outer draped robe silhouette — vertical gravity folds in warm earth-beige woven wool
  const robeGrad = ctx.createLinearGradient(pegX - w * 0.55, pegY, pegX + w * 0.55, pegY + cloakH * 0.7);
  robeGrad.addColorStop(0.0, 'rgb(164, 150, 120)');
  robeGrad.addColorStop(0.45, 'rgb(126, 114, 90)');
  robeGrad.addColorStop(0.85, 'rgb(88, 78, 62)');
  robeGrad.addColorStop(1.0, 'rgb(62, 55, 44)');

  ctx.fillStyle = robeGrad;
  ctx.beginPath();
  ctx.moveTo(pegX - w * 0.08, pegY + 1);
  // Left shoulder & hanging side sleeve fold
  ctx.bezierCurveTo(
    pegX - w * 0.44,
    pegY + cloakH * 0.14,
    pegX - w * 0.56,
    pegY + cloakH * 0.46,
    pegX - w * 0.62,
    pegY + cloakH * 0.92
  );
  // Draped undulating wool bottom hem
  ctx.quadraticCurveTo(pegX - w * 0.34, pegY + cloakH * 0.98, pegX - w * 0.18, pegY + cloakH * 0.93);
  ctx.quadraticCurveTo(pegX + w * 0.04, pegY + cloakH * 1.03, pegX + w * 0.26, pegY + cloakH * 0.97);
  ctx.quadraticCurveTo(pegX + w * 0.48, pegY + cloakH * 1.0, pegX + w * 0.52, pegY + cloakH * 0.92);
  // Right draped robe & tucked sleeve
  ctx.bezierCurveTo(
    pegX + w * 0.48,
    pegY + cloakH * 0.54,
    pegX + w * 0.56,
    pegY + cloakH * 0.32,
    pegX + w * 0.32,
    pegY + cloakH * 0.15
  );
  ctx.quadraticCurveTo(pegX + w * 0.14, pegY + cloakH * 0.04, pegX + w * 0.07, pegY + 1);
  ctx.closePath();
  ctx.fill();

  // Deep sculpted vertical tubular cloth shadow pleats (exact sculptural look from reference photo!)
  const folds = [
    { topX: -0.05, botX: -0.34, alpha: 0.44, lw: 0.1 },
    { topX: 0.01, botX: -0.08, alpha: 0.52, lw: 0.12 },
    { topX: 0.08, botX: 0.22, alpha: 0.48, lw: 0.11 },
  ];
  ctx.lineCap = 'round';
  for (const f of folds) {
    ctx.strokeStyle = `rgba(34, 29, 22, ${f.alpha})`;
    ctx.lineWidth = Math.max(2.0, w * f.lw);
    ctx.beginPath();
    ctx.moveTo(pegX + w * f.topX, pegY + cloakH * 0.09);
    ctx.quadraticCurveTo(
      pegX + w * (f.topX + f.botX) * 0.52,
      pegY + cloakH * 0.52,
      pegX + w * f.botX,
      pegY + cloakH * 0.94
    );
    ctx.stroke();
  }

  // Hanging side sleeve cuff fold on upper-right
  ctx.fillStyle = 'rgb(108, 96, 75)';
  ctx.beginPath();
  ctx.moveTo(pegX + w * 0.12, pegY + cloakH * 0.12);
  ctx.quadraticCurveTo(pegX + w * 0.62, pegY + cloakH * 0.26, pegX + w * 0.54, pegY + cloakH * 0.52);
  ctx.quadraticCurveTo(pegX + w * 0.36, pegY + cloakH * 0.54, pegX + w * 0.24, pegY + cloakH * 0.34);
  ctx.closePath();
  ctx.fill();

  // Warm left-edge firelight rim catching the beige wool shoulder & hem!
  ctx.strokeStyle = 'rgba(232, 198, 144, 0.38)';
  ctx.lineWidth = Math.max(1.2, w * 0.045);
  ctx.beginPath();
  ctx.moveTo(pegX - w * 0.12, pegY + cloakH * 0.06);
  ctx.bezierCurveTo(
    pegX - w * 0.44,
    pegY + cloakH * 0.22,
    pegX - w * 0.55,
    pegY + cloakH * 0.56,
    pegX - w * 0.6,
    pegY + cloakH * 0.91
  );
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws the right-wall crisp white cotton floor mattress (yer döşeği) & plump white pillow
 * in authentic diagonal perspective along the stone wall!
 */
function drawWhiteFloorMattressBase(
  ctx: CanvasRenderingContext2D,
  tl: Point2D,
  tr: Point2D,
  br: Point2D,
  bl: Point2D
): void {
  const thick = Math.max(12, Math.abs(bl.y - tl.y) * 0.135);

  ctx.save();
  // Grounded contact shadow on kilims beneath floor mattress
  ctx.fillStyle = 'rgba(8, 6, 4, 0.52)';
  ctx.beginPath();
  ctx.moveTo(tl.x - 4, tl.y + thick + 4);
  ctx.lineTo(bl.x - 6, bl.y + thick + 6);
  ctx.lineTo(br.x + 3, br.y + thick + 5);
  ctx.lineTo(tr.x + 2, tr.y + thick + 3);
  ctx.closePath();
  ctx.fill();

  // Front-left vertical mattress side edge (gives crisp padded cotton height!)
  const sideGrad = ctx.createLinearGradient(tl.x, tl.y, bl.x, bl.y + thick);
  sideGrad.addColorStop(0.0, 'rgb(168, 166, 158)');
  sideGrad.addColorStop(0.55, 'rgb(138, 136, 130)');
  sideGrad.addColorStop(1.0, 'rgb(96, 95, 90)');
  ctx.fillStyle = sideGrad;
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.lineTo(bl.x, bl.y + thick);
  ctx.lineTo(tl.x, tl.y + thick);
  ctx.closePath();
  ctx.fill();

  // Bottom foreground short mattress edge
  ctx.fillStyle = 'rgb(112, 110, 104)';
  ctx.beginPath();
  ctx.moveTo(bl.x, bl.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(br.x, br.y + thick);
  ctx.lineTo(bl.x, bl.y + thick);
  ctx.closePath();
  ctx.fill();

  // Crisp white cotton top mattress surface catching soft warm hearth light
  const topGrad = ctx.createLinearGradient(tl.x, tl.y, br.x, br.y);
  topGrad.addColorStop(0.0, 'rgb(218, 214, 204)');
  topGrad.addColorStop(0.45, 'rgb(198, 194, 184)');
  topGrad.addColorStop(1.0, 'rgb(144, 141, 134)');
  ctx.fillStyle = topGrad;
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.fill();

  // Subtle stitched mattress piping seam along front top rim
  ctx.strokeStyle = 'rgba(92, 88, 80, 0.36)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.lineTo(br.x, br.y);
  ctx.stroke();

  // Plump white cotton pillow (beyaz yastık) nestled at the upper-left head end of the mattress
  const pCenter = quadPt(tl, tr, br, bl, 0.48, 0.14);
  const pAngle = Math.atan2(tr.y - tl.y, tr.x - tl.x);
  const pRX = Math.hypot(tr.x - tl.x, tr.y - tl.y) * 0.39;
  const pRY = Math.max(10, pRX * 0.48);

  ctx.save();
  ctx.translate(pCenter.x, pCenter.y - pRY * 0.25);
  ctx.rotate(pAngle);

  ctx.fillStyle = 'rgba(42, 38, 34, 0.28)';
  ctx.beginPath();
  ctx.ellipse(2, pRY * 0.34, pRX * 1.02, pRY * 0.78, 0, 0, Math.PI * 2);
  ctx.fill();

  const pilGrad = ctx.createLinearGradient(-pRX, -pRY, pRX, pRY);
  pilGrad.addColorStop(0.0, 'rgb(232, 228, 218)');
  pilGrad.addColorStop(0.55, 'rgb(206, 202, 194)');
  pilGrad.addColorStop(1.0, 'rgb(156, 152, 146)');
  ctx.fillStyle = pilGrad;
  ctx.beginPath();
  ctx.moveTo(-pRX, -pRY * 0.1);
  ctx.quadraticCurveTo(-pRX * 0.2, -pRY * 0.96, pRX * 0.95, -pRY * 0.25);
  ctx.quadraticCurveTo(pRX * 1.06, pRY * 0.48, pRX * 0.78, pRY * 0.72);
  ctx.quadraticCurveTo(-pRX * 0.12, pRY * 0.88, -pRX * 0.92, pRY * 0.56);
  ctx.quadraticCurveTo(-pRX * 1.05, pRY * 0.2, -pRX, -pRY * 0.1);
  ctx.closePath();
  ctx.fill();

  // Gentle pillow indentation crease
  ctx.strokeStyle = 'rgba(112, 108, 100, 0.28)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-pRX * 0.55, pRY * 0.04);
  ctx.quadraticCurveTo(0, pRY * 0.26, pRX * 0.52, -pRY * 0.02);
  ctx.stroke();

  ctx.restore();
  ctx.restore();
}

/**
 * Draws the unoccupied heavy dark charcoal-olive wool quilt (koyu füme/yeşilimsi yorgan)
 * resting across the lower 2/3 of the white floor mattress (faded smoothly away when dervish sleeps under his own breathing quilt!).
 */
function drawUnoccupiedDarkQuilt(
  ctx: CanvasRenderingContext2D,
  tl: Point2D,
  tr: Point2D,
  br: Point2D,
  bl: Point2D,
  alpha: number,
  fireGlow: number
): void {
  if (alpha <= 0.01) return;
  const qTL = quadPt(tl, tr, br, bl, 0.06, 0.34);
  const qTR = quadPt(tl, tr, br, bl, 0.98, 0.27);
  const qBR = quadPt(tl, tr, br, bl, 1.03, 0.98);
  const qBL = quadPt(tl, tr, br, bl, 0.12, 0.98);

  ctx.save();
  ctx.globalAlpha = alpha;

  const qGrad = ctx.createLinearGradient(qTL.x, qTL.y, qBR.x, qBR.y);
  qGrad.addColorStop(
    0.0,
    `rgb(${Math.round(62 + 16 * fireGlow)}, ${Math.round(65 + 10 * fireGlow)}, ${Math.round(54 + 4 * fireGlow)})`
  );
  qGrad.addColorStop(
    0.45,
    `rgb(${Math.round(42 + 10 * fireGlow)}, ${Math.round(45 + 6 * fireGlow)}, ${Math.round(38 + 2 * fireGlow)})`
  );
  qGrad.addColorStop(1.0, 'rgb(20, 22, 19)');

  ctx.fillStyle = qGrad;
  ctx.beginPath();
  ctx.moveTo(qTL.x, qTL.y);
  ctx.quadraticCurveTo((qTL.x + qTR.x) * 0.5 - 6, (qTL.y + qTR.y) * 0.5 - 10, qTR.x, qTR.y);
  ctx.quadraticCurveTo((qTR.x + qBR.x) * 0.5 + 8, (qTR.y + qBR.y) * 0.5 - 4, qBR.x, qBR.y);
  ctx.quadraticCurveTo((qBR.x + qBL.x) * 0.5, (qBR.y + qBL.y) * 0.5 + 8, qBL.x, qBL.y);
  ctx.quadraticCurveTo((qBL.x + qTL.x) * 0.5 - 6, (qBL.y + qTL.y) * 0.5 + 2, qTL.x, qTL.y);
  ctx.closePath();
  ctx.fill();

  // Heavy wool drapery folds across the charcoal-olive quilt
  ctx.strokeStyle = 'rgba(10, 11, 9, 0.42)';
  ctx.lineWidth = 1.6;
  const f1a = quadPt(qTL, qTR, qBR, qBL, 0.25, 0.14);
  const f1b = quadPt(qTL, qTR, qBR, qBL, 0.68, 0.62);
  const f2a = quadPt(qTL, qTR, qBR, qBL, 0.18, 0.46);
  const f2b = quadPt(qTL, qTR, qBR, qBL, 0.56, 0.88);
  ctx.beginPath();
  ctx.moveTo(f1a.x, f1a.y);
  ctx.quadraticCurveTo((f1a.x + f1b.x) * 0.5, (f1a.y + f1b.y) * 0.5 - 8, f1b.x, f1b.y);
  ctx.moveTo(f2a.x, f2a.y);
  ctx.quadraticCurveTo((f2a.x + f2b.x) * 0.5, (f2a.y + f2b.y) * 0.5 - 6, f2b.x, f2b.y);
  ctx.stroke();

  // Warm amber firelight sheen kissing the upper quilt fold
  if (fireGlow > 0.04) {
    ctx.strokeStyle = `rgba(246, 172, 82, ${(0.24 * fireGlow).toFixed(3)})`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(qTL.x + 2, qTL.y + 1);
    ctx.quadraticCurveTo((qTL.x + qTR.x) * 0.5 - 6, (qTL.y + qTR.y) * 0.5 - 10, qTR.x - 2, qTR.y + 1);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws the front-left antique wooden chest/table draped with the reference photo's
 * dark-green & aged-cream vertical-striped woven cloth (koyu yeşil-krem çizgili örtü),
 * resting leather book & rolled scroll, and lower sheepskin fragment!
 */
function drawStripedClothChest(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  dH: number,
  isPortrait: boolean,
  rand: () => number
): void {
  const cw = dH * (isPortrait ? 0.54 : 0.72);
  const ch = dH * (isPortrait ? 0.48 : 0.64);
  const depthY = ch * 0.24;

  // Fluffy cream sheepskin fragment peeking right below the chest (exact photo foreground!)
  drawFluffySheepskin(
    ctx,
    cx + cw * 0.04,
    topY + ch * 1.12,
    cw * 0.56,
    ch * 0.24,
    -0.08,
    0.25,
    rand
  );

  ctx.save();
  // Grounded shadow beneath chest legs
  ctx.fillStyle = 'rgba(6, 5, 3, 0.65)';
  ctx.beginPath();
  ctx.ellipse(cx + cw * 0.02, topY + ch * 0.98, cw * 0.58, ch * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();

  // Dark aged oak frame legs & front inset panel beneath draped cloth
  const frontTL: Point2D = { x: cx - cw * 0.48, y: topY + depthY * 0.55 };
  const frontTR: Point2D = { x: cx + cw * 0.34, y: topY + depthY * 0.88 };
  const frontBR: Point2D = { x: cx + cw * 0.32, y: topY + ch * 0.98 };
  const frontBL: Point2D = { x: cx - cw * 0.44, y: topY + ch * 0.88 };

  const sideTR: Point2D = { x: cx + cw * 0.54, y: topY - depthY * 0.12 };
  const sideBR: Point2D = { x: cx + cw * 0.52, y: topY + ch * 0.74 };

  // Dark oak front & right side wooden cabinet body
  ctx.fillStyle = 'rgb(28, 22, 18)';
  ctx.beginPath();
  ctx.moveTo(frontTL.x, frontTL.y);
  ctx.lineTo(frontTR.x, frontTR.y);
  ctx.lineTo(frontBR.x, frontBR.y);
  ctx.lineTo(frontBL.x, frontBL.y);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgb(44, 31, 21)';
  ctx.beginPath();
  ctx.moveTo(frontTR.x, frontTR.y);
  ctx.lineTo(sideTR.x, sideTR.y);
  ctx.lineTo(sideBR.x, sideBR.y);
  ctx.lineTo(frontBR.x, frontBR.y);
  ctx.closePath();
  ctx.fill();

  // Wooden vertical corner stiles framing the dark inset front panel
  ctx.strokeStyle = 'rgb(56, 39, 25)';
  ctx.lineWidth = Math.max(4, cw * 0.065);
  ctx.beginPath();
  ctx.moveTo(frontTL.x + 2, frontTL.y);
  ctx.lineTo(frontBL.x + 2, frontBL.y);
  ctx.moveTo(frontTR.x - 2, frontTR.y);
  ctx.lineTo(frontBR.x - 2, frontBR.y);
  ctx.stroke();

  // Draped woven cloth: Top plane + Front valance + Right side valance!
  const topBL = { x: cx - cw * 0.52, y: topY + depthY * 0.56 };
  const topTL = { x: cx - cw * 0.24, y: topY - depthY * 0.62 };
  const topTR = { x: cx + cw * 0.56, y: topY - depthY * 0.16 };
  const topBR = { x: cx + cw * 0.36, y: topY + depthY * 0.92 };

  const drawStripedClothQuad = (
    p0: Point2D,
    p1: Point2D,
    p2: Point2D,
    p3: Point2D,
    stripeCount: number,
    shade: number
  ) => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.clip();

    // Dark pine-green base weave
    ctx.fillStyle = `rgb(${Math.round(30 * shade)}, ${Math.round(46 * shade)}, ${Math.round(30 * shade)})`;
    ctx.fill();

    // Alternating dark olive-green & aged cream-ochre stripes (signature look of the reference photo!)
    for (let i = 0; i < stripeCount; i++) {
      const u0 = i / stripeCount;
      const u1 = (i + 0.42) / stripeCount;
      const a = quadPt(p0, p1, p2, p3, u0, 0);
      const b = quadPt(p0, p1, p2, p3, u1, 0);
      const c = quadPt(p0, p1, p2, p3, u1, 1);
      const d = quadPt(p0, p1, p2, p3, u0, 1);

      ctx.fillStyle =
        i % 2 === 0
          ? `rgb(${Math.round(142 * shade)}, ${Math.round(134 * shade)}, ${Math.round(92 * shade)})`
          : `rgb(${Math.round(58 * shade)}, ${Math.round(68 * shade)}, ${Math.round(42 * shade)})`;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  };

  // Top flat plane of draped striped cloth
  drawStripedClothQuad(topTL, topTR, topBR, topBL, 13, 0.96);

  // Front draped hanging apron of striped cloth
  const frontHangBR = { x: topBR.x - 1, y: topBR.y + ch * 0.34 };
  const frontHangBL = { x: topBL.x + 2, y: topBL.y + ch * 0.32 };
  drawStripedClothQuad(topBL, topBR, frontHangBR, frontHangBL, 13, 0.72);

  // Right-side draped hanging apron of striped cloth
  const sideHangBR = { x: topTR.x - 1, y: topTR.y + ch * 0.42 };
  drawStripedClothQuad(topBR, topTR, sideHangBR, frontHangBR, 7, 0.86);

  // Subtle folded cloth corner shadow
  ctx.strokeStyle = 'rgba(10, 8, 5, 0.48)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(topBL.x, topBL.y);
  ctx.lineTo(topBR.x, topBR.y);
  ctx.lineTo(topTR.x, topTR.y);
  ctx.stroke();

  // Small bound dark-leather risale book + rolled parchment scroll resting on left half of chest top
  const bookX = cx - cw * 0.14;
  const bookY = topY + depthY * 0.16;
  const bw = cw * 0.28;
  const bh = ch * 0.14;

  ctx.fillStyle = 'rgba(10, 7, 5, 0.42)';
  ctx.beginPath();
  ctx.ellipse(bookX + 2, bookY + bh * 0.25, bw * 0.6, bh * 0.44, 0.16, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgb(64, 38, 25)';
  ctx.beginPath();
  ctx.moveTo(bookX - bw * 0.5, bookY);
  ctx.lineTo(bookX + bw * 0.12, bookY - bh * 0.48);
  ctx.lineTo(bookX + bw * 0.56, bookY - bh * 0.06);
  ctx.lineTo(bookX - bw * 0.06, bookY + bh * 0.44);
  ctx.closePath();
  ctx.fill();

  // Rolled cream parchment scroll resting atop leather risale
  ctx.strokeStyle = 'rgb(186, 168, 132)';
  ctx.lineWidth = Math.max(3.2, bw * 0.16);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(bookX - bw * 0.14, bookY - bh * 0.1);
  ctx.lineTo(bookX + bw * 0.24, bookY - bh * 0.22);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws the ornate carved Ottoman wooden candle sconce (duvar şamdanı / mumluk)
 * on the upper-right cut-stone wall, plus its thick cream pillar candle!
 */
function drawRightOrnateWallSconce(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  sconceH: number,
  candleX: number,
  candleY: number
): void {
  const sw = sconceH * 0.42;
  const shelfY = topY + sconceH * 0.78;

  ctx.save();
  // Deep cast shadow behind carved wooden sconce backplate
  ctx.fillStyle = 'rgba(8, 6, 4, 0.56)';
  ctx.beginPath();
  ctx.ellipse(cx + 5, topY + sconceH * 0.48, sw * 0.58, sconceH * 0.48, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ornate ogee-crested carved dark walnut wooden backplate
  const woodGrad = ctx.createLinearGradient(cx - sw * 0.5, topY, cx + sw * 0.5, shelfY);
  woodGrad.addColorStop(0.0, 'rgb(52, 34, 21)');
  woodGrad.addColorStop(0.5, 'rgb(74, 46, 26)');
  woodGrad.addColorStop(1.0, 'rgb(34, 21, 13)');
  ctx.fillStyle = woodGrad;
  ctx.beginPath();
  ctx.moveTo(cx, topY);
  ctx.bezierCurveTo(cx + sw * 0.28, topY + sconceH * 0.08, cx + sw * 0.54, topY + sconceH * 0.22, cx + sw * 0.46, topY + sconceH * 0.4);
  ctx.quadraticCurveTo(cx + sw * 0.58, topY + sconceH * 0.58, cx + sw * 0.44, shelfY);
  ctx.lineTo(cx - sw * 0.44, shelfY);
  ctx.quadraticCurveTo(cx - sw * 0.58, topY + sconceH * 0.58, cx - sw * 0.46, topY + sconceH * 0.4);
  ctx.bezierCurveTo(cx - sw * 0.54, topY + sconceH * 0.22, cx - sw * 0.28, topY + sconceH * 0.08, cx, topY);
  ctx.closePath();
  ctx.fill();

  // Carved inner decorative recess relief
  ctx.strokeStyle = 'rgba(132, 86, 46, 0.28)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Carved projecting wooden shelf ledge + tapered corbel bracket below
  ctx.fillStyle = 'rgb(44, 28, 17)';
  ctx.beginPath();
  ctx.moveTo(cx - sw * 0.58, shelfY);
  ctx.lineTo(cx + sw * 0.52, shelfY);
  ctx.lineTo(cx + sw * 0.36, shelfY + sconceH * 0.07);
  ctx.lineTo(cx - sw * 0.46, shelfY + sconceH * 0.07);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgb(30, 19, 12)';
  ctx.beginPath();
  ctx.moveTo(cx - sw * 0.28, shelfY + sconceH * 0.07);
  ctx.lineTo(cx + sw * 0.26, shelfY + sconceH * 0.07);
  ctx.lineTo(cx, topY + sconceH);
  ctx.closePath();
  ctx.fill();

  // Thick cream wax pillar candle resting on the wooden shelf ledge
  const cw = Math.max(9, sw * 0.24);
  const ch = Math.max(15, sconceH * 0.14);
  const cTopY = shelfY - ch + 2;
  const cGrad = ctx.createLinearGradient(candleX - cw * 0.5, cTopY, candleX + cw * 0.5, shelfY);
  cGrad.addColorStop(0.0, 'rgb(226, 206, 162)');
  cGrad.addColorStop(0.6, 'rgb(184, 152, 104)');
  cGrad.addColorStop(1.0, 'rgb(122, 92, 56)');
  ctx.fillStyle = cGrad;
  ctx.beginPath();
  ctx.roundRect(candleX - cw * 0.5, cTopY, cw, ch, 2);
  ctx.fill();

  // Small amber terracotta/glass cup beside the sconce candle (matching reference photo!)
  ctx.fillStyle = 'rgba(116, 48, 20, 0.88)';
  ctx.beginPath();
  ctx.roundRect(candleX + cw * 0.62, shelfY - ch * 0.85, cw * 0.9, ch * 0.88, 2);
  ctx.fill();

  // Keep candleY anchor synced cleanly with top of sconce wax cylinder
  ctx.fillStyle = 'rgb(28, 20, 14)';
  ctx.fillRect(candleX - 0.7, Math.min(cTopY, candleY) - 3, 1.4, 4);

  ctx.restore();
}

/**
 * Draws the rustic wooden bracket & thick cream pillar candle on the left foreground stone wall!
 */
function drawLeftWallCandleBracket(
  ctx: CanvasRenderingContext2D,
  candleX: number,
  candleY: number,
  scale: number
): void {
  const cw = Math.max(10, 14 * scale);
  const ch = Math.max(18, 24 * scale);
  const shelfY = candleY + ch;

  ctx.save();
  // Rustic cantilevered timber shelf & carved corbel
  ctx.fillStyle = 'rgb(44, 30, 19)';
  ctx.beginPath();
  ctx.moveTo(candleX - cw * 2.2, shelfY);
  ctx.lineTo(candleX + cw * 1.65, shelfY);
  ctx.lineTo(candleX + cw * 1.2, shelfY + 9 * scale);
  ctx.lineTo(candleX - cw * 2.2, shelfY + 11 * scale);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgb(30, 20, 13)';
  ctx.beginPath();
  ctx.moveTo(candleX - cw * 1.2, shelfY + 9 * scale);
  ctx.lineTo(candleX + cw * 0.7, shelfY + 9 * scale);
  ctx.lineTo(candleX - cw * 0.65, shelfY + 38 * scale);
  ctx.lineTo(candleX - cw * 1.4, shelfY + 34 * scale);
  ctx.closePath();
  ctx.fill();

  // Thick hand-dipped cream wax pillar candle
  const cGrad = ctx.createLinearGradient(candleX - cw * 0.55, candleY, candleX + cw * 0.55, shelfY);
  cGrad.addColorStop(0.0, 'rgb(148, 118, 76)');
  cGrad.addColorStop(0.45, 'rgb(218, 190, 136)');
  cGrad.addColorStop(1.0, 'rgb(162, 128, 80)');
  ctx.fillStyle = cGrad;
  ctx.beginPath();
  ctx.roundRect(candleX - cw * 0.55, candleY, cw * 1.1, ch, 2.5);
  ctx.fill();

  // Tiny dark wick
  ctx.fillStyle = 'rgb(24, 18, 14)';
  ctx.fillRect(candleX - 0.8, candleY - 4, 1.6, 4.5);
  ctx.restore();
}

/**
 * Builds the entire static HD diagonal cut-stone Dergâh cell once into an offscreen canvas
 * (rebuilt ONLY on resize or portrait orientation flip -> blazing 60 FPS!).
 */
function ensureCachedDergahCell(
  W: number,
  H: number,
  dpr: number,
  isPortrait: boolean
): DergahCellCache {
  const key = `${Math.round(W)}x${Math.round(H)}@${dpr.toFixed(2)}|${isPortrait ? 'P' : 'L'}|ref_v2`;
  if (cachedCell && cachedCell.key === key) {
    return cachedCell;
  }

  const g = computeCellGeometry(W, H, isPortrait);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(g.cacheW * dpr));
  c.height = Math.max(1, Math.round(H * dpr));

  const ctx = c.getContext('2d');
  if (!ctx) {
    cachedCell = { canvas: c, key, cacheW: g.cacheW, geom: g };
    return cachedCell;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const rand = createSeededRand(1453091);

  // =========================================================================
  // 1. DEEP SHADOWED CEILING & BASE DARKNESS
  // =========================================================================
  ctx.fillStyle = 'rgb(12, 11, 9)';
  ctx.fillRect(0, 0, g.cacheW, H);

  // =========================================================================
  // 2. LEFT & RIGHT CUT-STONE ASHLAR WALLS (Büyük Dikdörtgen Kesme Taşlar)
  // =========================================================================
  const leftTL: Point2D = { x: 0, y: -H * 0.05 };
  const leftTR: Point2D = { x: g.cornerX, y: g.cornerCeilY };
  const leftBR: Point2D = { x: g.cornerX, y: g.cornerFloorY };
  const leftBL: Point2D = { x: 0, y: g.leftFloorY };

  const rightTL: Point2D = { x: g.cornerX, y: g.cornerCeilY };
  const rightTR: Point2D = { x: g.cacheW, y: -H * 0.04 };
  const rightBR: Point2D = { x: g.cacheW, y: g.rightFloorY };
  const rightBL: Point2D = { x: g.cornerX, y: g.cornerFloorY };

  // Left wall (realistic architectural Ottoman cut-stone masonry courses flanking window & hearth)
  drawCutStoneAshlarWall(ctx, leftTL, leftTR, leftBR, leftBL, 12, 7, 0.84, 0.72, 0.62, 0.56, rand);

  // Right expansive cut-stone ashlar wall (authentic human-scale stone courses matching cell proportion!)
  drawCutStoneAshlarWall(
    ctx,
    rightTL,
    rightTR,
    rightBR,
    rightBL,
    14,
    isPortrait ? 8 : 11,
    1.18,
    0.34,
    0.46,
    0.92,
    rand
  );

  // Crisp shadowed vertical corner junction shadow
  const cornerShadow = ctx.createLinearGradient(g.cornerX - 28, 0, g.cornerX + 26, 0);
  cornerShadow.addColorStop(0.0, 'rgba(8, 7, 5, 0)');
  cornerShadow.addColorStop(0.5, 'rgba(6, 5, 4, 0.68)');
  cornerShadow.addColorStop(1.0, 'rgba(8, 7, 5, 0)');
  ctx.fillStyle = cornerShadow;
  ctx.fillRect(g.cornerX - 28, 0, 54, g.cornerFloorY + 6);

  // =========================================================================
  // 3. LAYERED TRADITIONAL ANATOLIAN KILIMS COVERING THE ENTIRE STONE FLOOR
  // =========================================================================
  // Dark stone floor sub-base beneath carpets
  ctx.fillStyle = 'rgb(16, 13, 10)';
  ctx.beginPath();
  ctx.moveTo(0, g.leftFloorY);
  ctx.lineTo(g.cornerX, g.cornerFloorY);
  ctx.lineTo(g.cacheW, g.rightFloorY);
  ctx.lineTo(g.cacheW, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  // Inner hearth-side burgundy Anatolian kilim
  drawPerspectiveAnatolianKilim(
    ctx,
    { x: g.roomLeft + g.roomW * 0.16, y: g.cornerFloorY + H * 0.045 },
    { x: g.cornerX + g.roomW * 0.12, y: g.cornerFloorY - 2 },
    { x: g.cornerX + g.roomW * 0.34, y: H * 0.85 },
    { x: g.roomLeft + g.roomW * 0.06, y: H * 0.88 },
    'burgundy_hearth',
    rand
  );

  // Broad foreground forest-green & burgundy geometric medallion kilim
  drawPerspectiveAnatolianKilim(
    ctx,
    { x: g.roomLeft + g.roomW * 0.02, y: H * 0.785 },
    { x: g.cornerX + g.roomW * 0.25, y: H * 0.71 },
    { x: g.cacheW - 10, y: H * 1.05 },
    { x: g.roomLeft - g.roomW * 0.04, y: H * 1.08 },
    'green_foreground',
    rand
  );

  // Baseboard shadow along both floor-wall seams for strong architectural grounding
  ctx.strokeStyle = 'rgba(8, 6, 4, 0.62)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, g.leftFloorY);
  ctx.lineTo(g.cornerX, g.cornerFloorY);
  ctx.lineTo(g.cacheW, g.rightFloorY);
  ctx.stroke();

  const propScale = isPortrait ? g.cellDervishH * 0.68 : g.cellDervishH * 0.64;

  // =========================================================================
  // 4. BACK-LEFT CORNER: WICKER BASKET, STACKED WOOD & LOW SCROLL/BOOK NICHE
  // =========================================================================
  // Old woven wicker/reed firewood basket tucked between striped chest & fireplace
  {
    const bx = g.fpCX - g.fpW * 0.74;
    const by = g.fpHearthY - propScale * 0.08;
    const bw = g.fpW * 0.56;
    const bh = bw * 0.58;

    ctx.save();
    // Soft cloth/firewood bundle peaking above woven rim
    ctx.fillStyle = 'rgb(138, 124, 96)';
    ctx.beginPath();
    ctx.ellipse(bx, by - bh * 0.42, bw * 0.42, bh * 0.22, -0.08, 0, Math.PI * 2);
    ctx.fill();

    // Woven reed basket body
    const bGrad = ctx.createLinearGradient(bx - bw * 0.5, by - bh * 0.4, bx + bw * 0.5, by + bh * 0.5);
    bGrad.addColorStop(0.0, 'rgb(88, 68, 44)');
    bGrad.addColorStop(0.5, 'rgb(108, 84, 54)');
    bGrad.addColorStop(1.0, 'rgb(54, 40, 26)');
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.moveTo(bx - bw * 0.48, by - bh * 0.38);
    ctx.lineTo(bx + bw * 0.48, by - bh * 0.34);
    ctx.lineTo(bx + bw * 0.38, by + bh * 0.46);
    ctx.lineTo(bx - bw * 0.36, by + bh * 0.46);
    ctx.closePath();
    ctx.fill();

    // Cross-hatched wicker weave ribs
    ctx.strokeStyle = 'rgba(34, 24, 14, 0.48)';
    ctx.lineWidth = 1.0;
    for (let r = -2; r <= 2; r++) {
      const ry = by + r * bh * 0.16;
      ctx.beginPath();
      ctx.moveTo(bx - bw * 0.44, ry);
      ctx.lineTo(bx + bw * 0.44, ry + 1.5);
      ctx.stroke();
    }
    // Twin braided arched basket ear handles
    ctx.strokeStyle = 'rgb(112, 88, 56)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(bx - bw * 0.42, by - bh * 0.42, bh * 0.18, Math.PI * 0.85, Math.PI * 2.1);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx + bw * 0.4, by - bh * 0.38, bh * 0.18, Math.PI * 0.9, Math.PI * 2.15);
    ctx.stroke();
    ctx.restore();
  }

  // Right of fireplace corner: upright firewood logs & low wooden scroll/bookstand niche (rahle/kitaplık)
  {
    const nx = g.fpCX + g.fpW * 0.78;
    const ny = g.cornerFloorY + 2;
    const nw = g.fpW * 0.44;
    const nh = nw * 0.64;

    ctx.save();
    // Upright split firewood billets leaning beside right jamb
    ctx.fillStyle = 'rgb(64, 46, 30)';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.roundRect(g.fpCX + g.fpW * 0.52 + i * 5.5, ny - nh * 1.15 + i * 4, 6, nh * 1.15, 2);
      ctx.fill();
    }

    // Low wooden tabletop scroll/bookstand shelf (exact wooden stand seen behind standing child in photo!)
    ctx.fillStyle = 'rgb(84, 58, 34)';
    ctx.beginPath();
    ctx.roundRect(nx - nw * 0.5, ny - nh, nw, nh, 2);
    ctx.fill();
    ctx.fillStyle = 'rgb(48, 32, 19)';
    ctx.fillRect(nx - nw * 0.42, ny - nh * 0.84, nw * 0.84, nh * 0.64);

    // Rolled parchment scrolls & bound risales standing vertically in the wooden niche
    const scrollColors = ['rgb(188, 170, 134)', 'rgb(168, 152, 118)', 'rgb(122, 68, 42)', 'rgb(194, 178, 144)'];
    for (let s = 0; s < 4; s++) {
      ctx.fillStyle = scrollColors[s];
      const sx = nx - nw * 0.34 + s * (nw * 0.19);
      const sh = nh * (0.48 + (s % 2) * 0.12);
      ctx.beginPath();
      ctx.roundRect(sx, ny - nh * 0.22 - sh, nw * 0.13, sh, 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // =========================================================================
  // 5. BACK-LEFT CORNER STONE FIREPLACE (CONICAL HOOD + BURSA/KAŞ ARCH)
  // =========================================================================
  {
    const fpX = g.fpCX;
    const fpW = g.fpW;
    const mantelY = g.fpMantelY;
    const hearthY = g.fpHearthY;
    const boxW = g.fpBoxW;
    const boxTopY = g.fpBoxTopY;
    const boxFloorY = g.fpBoxFloorY;

    ctx.save();
    // Subtle dark drop shadow behind fireplace mass
    ctx.fillStyle = 'rgba(6, 5, 4, 0.52)';
    ctx.beginPath();
    ctx.moveTo(fpX - fpW * 0.55, mantelY);
    ctx.lineTo(fpX - fpW * 0.27, 0);
    ctx.lineTo(fpX + fpW * 0.27, 0);
    ctx.lineTo(fpX + fpW * 0.57, hearthY + 4);
    ctx.lineTo(fpX - fpW * 0.57, hearthY + 4);
    ctx.closePath();
    ctx.fill();

    // Conical / pyramidal tapered stone chimney breast (davlumbaz) rising smoothly to ceiling!
    const hoodTopLeftX = fpX - fpW * 0.25;
    const hoodTopRightX = fpX + fpW * 0.22;
    const hoodBotLeftX = fpX - fpW * 0.43;
    const hoodBotRightX = fpX + fpW * 0.44;

    const hoodGrad = ctx.createLinearGradient(hoodBotLeftX, 0, hoodBotRightX, mantelY);
    hoodGrad.addColorStop(0.0, 'rgb(52, 48, 39)');
    hoodGrad.addColorStop(0.35, 'rgb(74, 70, 58)');
    hoodGrad.addColorStop(0.7, 'rgb(96, 90, 74)');
    hoodGrad.addColorStop(1.0, 'rgb(62, 58, 48)');

    ctx.fillStyle = hoodGrad;
    ctx.beginPath();
    ctx.moveTo(hoodBotLeftX, mantelY);
    ctx.lineTo(hoodTopLeftX, 0);
    ctx.lineTo(hoodTopRightX, 0);
    ctx.lineTo(hoodBotRightX, mantelY);
    ctx.closePath();
    ctx.fill();

    // Darker left angled bevel plane on the pyramidal stone chimney hood
    ctx.fillStyle = 'rgba(18, 16, 13, 0.32)';
    ctx.beginPath();
    ctx.moveTo(hoodBotLeftX, mantelY);
    ctx.lineTo(hoodTopLeftX, 0);
    ctx.lineTo(lerp(hoodTopLeftX, hoodTopRightX, 0.24), 0);
    ctx.lineTo(lerp(hoodBotLeftX, hoodBotRightX, 0.2), mantelY);
    ctx.closePath();
    ctx.fill();

    // Vertical ceiling shadow gradient dimming the upper chimney crown into chiaroscuro darkness
    const hoodTopShade = ctx.createLinearGradient(0, 0, 0, mantelY);
    hoodTopShade.addColorStop(0.0, 'rgba(10, 9, 7, 0.72)');
    hoodTopShade.addColorStop(0.42, 'rgba(10, 9, 7, 0.28)');
    hoodTopShade.addColorStop(1.0, 'rgba(10, 9, 7, 0)');
    ctx.fillStyle = hoodTopShade;
    ctx.beginPath();
    ctx.moveTo(hoodBotLeftX, mantelY);
    ctx.lineTo(hoodTopLeftX, 0);
    ctx.lineTo(hoodTopRightX, 0);
    ctx.lineTo(hoodBotRightX, mantelY);
    ctx.closePath();
    ctx.fill();

    // Solid dressed cut-stone fireplace body & jambs
    const surroundGrad = ctx.createLinearGradient(fpX - fpW * 0.52, mantelY, fpX + fpW * 0.52, hearthY);
    surroundGrad.addColorStop(0.0, 'rgb(72, 68, 58)');
    surroundGrad.addColorStop(0.45, 'rgb(104, 98, 82)');
    surroundGrad.addColorStop(1.0, 'rgb(64, 60, 50)');

    ctx.fillStyle = surroundGrad;
    ctx.beginPath();
    ctx.moveTo(fpX - fpW * 0.52, mantelY);
    ctx.lineTo(fpX + fpW * 0.52, mantelY - 3);
    ctx.lineTo(fpX + fpW * 0.54, hearthY);
    ctx.lineTo(fpX - fpW * 0.5, hearthY + 6);
    ctx.closePath();
    ctx.fill();

    // Individual ashlar stone block joints carved into fireplace jambs
    ctx.strokeStyle = 'rgba(18, 16, 12, 0.56)';
    ctx.lineWidth = 1.25;
    for (let row = 1; row <= 4; row++) {
      const ry = lerp(mantelY, hearthY, row / 5);
      ctx.beginPath();
      ctx.moveTo(fpX - fpW * 0.51, ry + 2);
      ctx.lineTo(fpX - boxW * 0.5, ry);
      ctx.moveTo(fpX + boxW * 0.5, ry - 1);
      ctx.lineTo(fpX + fpW * 0.53, ry - 2);
      ctx.stroke();
    }

    // Flat cut-stone mantel top rim catching candle warmth
    ctx.fillStyle = 'rgb(96, 90, 76)';
    ctx.beginPath();
    ctx.moveTo(fpX - fpW * 0.54, mantelY);
    ctx.lineTo(fpX + fpW * 0.53, mantelY - 4);
    ctx.lineTo(fpX + fpW * 0.53, mantelY + 5);
    ctx.lineTo(fpX - fpW * 0.54, mantelY + 9);
    ctx.closePath();
    ctx.fill();

    // Recessed soot-darkened Bursa / Kaş Kemerli firebox interior
    traceBursaFireboxArch(ctx, fpX, boxW, boxTopY, boxFloorY);
    const cavityGrad = ctx.createLinearGradient(fpX, boxTopY, fpX, boxFloorY);
    cavityGrad.addColorStop(0.0, 'rgb(14, 10, 8)');
    cavityGrad.addColorStop(0.55, 'rgb(28, 18, 12)');
    cavityGrad.addColorStop(1.0, 'rgb(44, 24, 12)');
    ctx.fillStyle = cavityGrad;
    ctx.fill();

    // Carved inner stone reveal rim along the Bursa arch silhouette
    ctx.strokeStyle = 'rgba(138, 114, 82, 0.34)';
    ctx.lineWidth = 1.4;
    traceBursaFireboxArch(ctx, fpX, boxW, boxTopY, boxFloorY);
    ctx.stroke();

    // Tek Mum Kuralı: Zero static mantel candles (ONLY the 1:1 melting beeswax candle illuminates the cell!)

    // Unglazed terracotta clay water pitcher (toprak testi) at front-left base of fireplace jamb!
    const tx = fpX - fpW * 0.38;
    const ty = hearthY + 5;
    const tH = Math.max(24, (hearthY - mantelY) * 0.25);
    const tW = tH * 0.54;

    ctx.fillStyle = 'rgba(8, 5, 3, 0.56)';
    ctx.beginPath();
    ctx.ellipse(tx, ty + 2, tW * 0.58, tW * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();

    const testiGrad = ctx.createLinearGradient(tx - tW * 0.5, ty - tH, tx + tW * 0.55, ty);
    testiGrad.addColorStop(0.0, 'rgb(88, 52, 34)');
    testiGrad.addColorStop(0.62, 'rgb(142, 84, 52)');
    testiGrad.addColorStop(1.0, 'rgb(198, 122, 68)'); // bright hearth firelit cheek!
    ctx.fillStyle = testiGrad;
    ctx.beginPath();
    ctx.moveTo(tx - tW * 0.2, ty - tH);
    ctx.lineTo(tx + tW * 0.2, ty - tH);
    ctx.quadraticCurveTo(tx + tW * 0.16, ty - tH * 0.72, tx + tW * 0.54, ty - tH * 0.42);
    ctx.quadraticCurveTo(tx + tW * 0.56, ty - tH * 0.08, tx + tW * 0.24, ty);
    ctx.lineTo(tx - tW * 0.24, ty);
    ctx.quadraticCurveTo(tx - tW * 0.56, ty - tH * 0.08, tx - tW * 0.54, ty - tH * 0.42);
    ctx.quadraticCurveTo(tx - tW * 0.16, ty - tH * 0.72, tx - tW * 0.2, ty - tH);
    ctx.closePath();
    ctx.fill();

    // Small terracotta twin handles
    ctx.strokeStyle = 'rgb(144, 86, 52)';
    ctx.lineWidth = Math.max(1.6, tW * 0.12);
    ctx.beginPath();
    ctx.arc(tx - tW * 0.34, ty - tH * 0.62, tW * 0.22, Math.PI * 0.5, Math.PI * 1.65);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(tx + tW * 0.34, ty - tH * 0.62, tW * 0.22, -Math.PI * 0.65, Math.PI * 0.5);
    ctx.stroke();

    ctx.restore();
  }

  // =========================================================================
  // 6. TWO FLUFFY CREAM-WHITE SHEEPSKINS (KOYUN POSTLARI) BEFORE THE HEARTH
  // =========================================================================
  // Left sheepskin laid diagonally right in front of fireplace & terracotta pitcher
  drawFluffySheepskin(
    ctx,
    g.fpCX - g.fpW * 0.08,
    g.fpHearthY + propScale * (isPortrait ? 0.24 : 0.23),
    g.fpW * (isPortrait ? 0.44 : 0.48),
    propScale * (isPortrait ? 0.11 : 0.125),
    -0.22,
    0.72,
    rand
  );

  // Center-right sheepskin (generously cradling our adult-scale seated dervish during focus!)
  drawFluffySheepskin(
    ctx,
    g.dervishX,
    g.dervishY - g.cellDervishH * 0.02,
    Math.max(g.fpW * (isPortrait ? 0.52 : 0.58), g.cellDervishH * 0.30),
    g.cellDervishH * (isPortrait ? 0.092 : 0.096),
    0.1,
    0.58,
    rand
  );

  // =========================================================================
  // 7. RIGHT STONE WALL: HANGING BEIGE DERVISH CLOAK & WHITE FLOOR MATTRESS
  // =========================================================================
  drawHangingDervishCloak(ctx, g.cloakPegX, g.cloakPegY, g.cloakH);
  drawWhiteFloorMattressBase(ctx, g.mattressTL, g.mattressTR, g.mattressBR, g.mattressBL);

  // =========================================================================
  // 8. DEEPLY RECESSED TIMBER LEFT-WALL WINDOW/DOORWAY (Subtle live cutout!)
  // =========================================================================
  {
    const revealW = isPortrait ? 9 : 14;
    ctx.save();
    // Punch clean transparent window opening so muted exterior sky/rain glows softly through
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.moveTo(g.winTL.x, g.winTL.y);
    ctx.lineTo(g.winTR.x, g.winTR.y);
    ctx.lineTo(g.winBR.x, g.winBR.y);
    ctx.lineTo(g.winBL.x, g.winBL.y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(0,0,0,1)';
    ctx.fill();
    ctx.restore();

    // Thick dark aged timber reveal frame around the recessed left wall opening
    ctx.save();
    // Inner splayed warm-lit timber jamb (catches faint outside/candle glow just like photo!)
    ctx.fillStyle = 'rgb(74, 56, 38)';
    ctx.beginPath();
    ctx.moveTo(g.winTL.x, g.winTL.y);
    ctx.lineTo(g.winTL.x + revealW, g.winTL.y + 8);
    ctx.lineTo(g.winBL.x + revealW, g.winBL.y - 6);
    ctx.lineTo(g.winBL.x, g.winBL.y);
    ctx.closePath();
    ctx.fill();

    // Deep timber surround stroke
    ctx.strokeStyle = 'rgb(34, 24, 15)';
    ctx.lineWidth = Math.max(3.5, revealW * 0.42);
    ctx.beginPath();
    ctx.moveTo(g.winTL.x, g.winTL.y);
    ctx.lineTo(g.winTR.x, g.winTR.y);
    ctx.lineTo(g.winBR.x, g.winBR.y);
    ctx.lineTo(g.winBL.x, g.winBL.y);
    ctx.closePath();
    ctx.stroke();

    // Thick wooden sill ledge
    ctx.strokeStyle = 'rgb(88, 66, 44)';
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(g.winBL.x, g.winBL.y);
    ctx.lineTo(g.winBR.x, g.winBR.y);
    ctx.stroke();
    ctx.restore();
  }

  // =========================================================================
  // 9. FRONT-LEFT STRIPED-CLOTH CHEST (holds the single 1:1 melting beeswax candle!)
  // =========================================================================
  drawStripedClothChest(ctx, g.chestCenterX, g.chestTopY, propScale, isPortrait, rand);

  cachedCell = { canvas: c, key, cacheW: g.cacheW, geom: g };
  return cachedCell;
}

/**
 * Renders muted, atmospheric exterior sky & rain strictly behind the deeply recessed
 * left wall opening — never overpowering the dim chiaroscuro soul of the cell!
 */
function drawMutedWindowExterior(
  ctx: CanvasRenderingContext2D,
  tl: Point2D,
  tr: Point2D,
  br: Point2D,
  bl: Point2D,
  rainIntensity: number,
  snowIntensity: number,
  windTime: number,
  palette: AtmospherePalette
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(tl.x - 2, tl.y - 2);
  ctx.lineTo(tr.x + 2, tr.y - 2);
  ctx.lineTo(br.x + 2, br.y + 2);
  ctx.lineTo(bl.x - 2, bl.y + 2);
  ctx.closePath();
  ctx.clip();

  const minX = Math.min(tl.x, bl.x);
  const maxX = Math.max(tr.x, br.x);
  const minY = Math.min(tl.y, tr.y);
  const maxY = Math.max(bl.y, br.y);
  const spanX = Math.max(14, maxX - minX);
  const spanY = Math.max(24, maxY - minY);

  // Gently attenuated exterior sky tone (preserving dim chiaroscuro soul of the cell, with cool moonlit navy at night)
  const dim = palette.nightFactor > 0.35 ? 0.56 : 0.24 + palette.daylightFactor * 0.22;
  const grad = ctx.createLinearGradient(tl.x, tl.y, bl.x, bl.y);
  grad.addColorStop(
    0.0,
    `rgb(${Math.round(palette.skyUpper[0] * dim)}, ${Math.round(palette.skyUpper[1] * dim)}, ${Math.round(palette.skyUpper[2] * dim)})`
  );
  grad.addColorStop(
    0.65,
    `rgb(${Math.round(palette.skyHorizon[0] * dim * 1.1)}, ${Math.round(palette.skyHorizon[1] * dim * 1.05)}, ${Math.round(palette.skyHorizon[2] * dim * 0.96)})`
  );
  grad.addColorStop(1.0, palette.nightFactor > 0.35 ? 'rgb(16, 22, 34)' : 'rgb(28, 22, 16)');
  ctx.fillStyle = grad;
  ctx.fillRect(tl.x - 4, tl.y - 4, tr.x - tl.x + 12, bl.y - tl.y + 12);

  // Faint stars & silver moonlight wash strictly outside the recessed timber window at night
  if (palette.nightFactor > 0.15) {
    const moonWash = ctx.createRadialGradient(
      minX + spanX * 0.4,
      minY + spanY * 0.26,
      2,
      minX + spanX * 0.4,
      minY + spanY * 0.26,
      spanY * 0.55
    );
    moonWash.addColorStop(0, `rgba(196, 222, 255, ${(0.24 * palette.nightFactor * palette.moonAlpha).toFixed(3)})`);
    moonWash.addColorStop(1, 'rgba(130, 164, 218, 0)');
    ctx.fillStyle = moonWash;
    ctx.fillRect(minX - 4, minY - 4, spanX + 8, spanY + 8);

    if (palette.starAlpha > 0.08) {
      for (let i = 0; i < 8; i++) {
        const sx = minX + (((i * 37 + 11) % 88) / 100) * spanX;
        const sy = minY + (((i * 29 + 7) % 58) / 100) * spanY;
        const tw = 0.55 + 0.45 * Math.sin(windTime * (1.3 + (i % 3) * 0.5) + i * 2.1);
        ctx.fillStyle = `rgba(232, 242, 255, ${(palette.starAlpha * tw * 0.65).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, i % 3 === 0 ? 1.15 : 0.75, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Subtle outside angled rain streaks visible through the deep timber window when raining
  if (rainIntensity > 0.04) {
    ctx.strokeStyle = `rgba(196, 206, 212, ${(0.22 * rainIntensity).toFixed(3)})`;
    ctx.lineWidth = 0.85;
    for (let i = 0; i < 14; i++) {
      const rx = minX + ((i * 23 + windTime * 35) % Math.max(12, spanX));
      const ry = minY + ((i * 41 + windTime * 210) % Math.max(20, spanY));
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + 4, ry + 16);
      ctx.stroke();
    }
  }

  // Softly swaying exterior snowflakes strictly outside the recessed window (NEVER inside the room!)
  if (snowIntensity > 0.04) {
    for (let i = 0; i < 20; i++) {
      const speed = 26 + (i % 4) * 10;
      const sway = Math.sin(windTime * (1.1 + (i % 3) * 0.4) + i * 1.9) * 5.5;
      const fx = minX + ((i * 19 + windTime * 9 + sway + spanX * 4) % Math.max(12, spanX));
      const fy = minY + ((i * 31 + windTime * speed) % Math.max(20, spanY));
      const fr = i % 3 === 0 ? 1.85 : 1.15;
      ctx.fillStyle = `rgba(236, 245, 255, ${(0.58 * snowIntensity).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(fx, fy, fr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Draws the live glowing golden-orange wood fire inside the Bursa-arched stone fireplace!
 * Always burns warmly as the room's living heart (like the reference photo), and swells
 * slightly richer & fuller when the user selects "Ateş Başı" (campfire focus mode).
 */
function drawLiveBursaFireplaceFire(
  ctx: CanvasRenderingContext2D,
  fpX: number,
  boxW: number,
  boxTopY: number,
  boxFloorY: number,
  dH: number,
  firePresence: number,
  fireFlameStrength: number,
  campfireBoost: number,
  fireIgniteT: number,
  windTime: number
): number {
  const fp = clamp01(firePresence);
  const fs = clamp01(fireFlameStrength);
  const emberMode = 1 - fs;
  const logY = boxFloorY - dH * 0.014;
  const logThick = Math.max(4.5, boxW * 0.095);

  const drawCharredLog = (x0: number, y0: number, x1: number, y1: number, thick: number, glow: number) => {
    ctx.strokeStyle = 'rgb(34, 22, 15)';
    ctx.lineWidth = thick;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    if (glow > 0.02) {
      ctx.strokeStyle = `rgba(255, ${Math.round(lerp(142, 92, emberMode))}, ${Math.round(lerp(42, 22, emberMode))}, ${(0.58 * glow).toFixed(3)})`;
      ctx.lineWidth = thick * 0.26;
      ctx.beginPath();
      ctx.moveTo(lerp(x0, x1, 0.22), lerp(y0, y1, 0.22) + thick * 0.2);
      ctx.lineTo(lerp(x0, x1, 0.76), lerp(y0, y1, 0.76) + thick * 0.2);
      ctx.stroke();
    }
  };

  ctx.save();
  // Clip strictly inside the carved Bursa firebox arch
  traceBursaFireboxArch(ctx, fpX, boxW, boxTopY, boxFloorY);
  ctx.clip();

  // When hearth toggle is turned OFF, show quiet unlit oak logs resting neatly inside the dark stone hearth
  if (fp <= 0.01) {
    drawCharredLog(fpX - boxW * 0.34, logY + 3, fpX + boxW * 0.28, logY - dH * 0.032, logThick, 0);
    drawCharredLog(fpX + boxW * 0.32, logY + 2, fpX - boxW * 0.24, logY - dH * 0.036, logThick * 0.92, 0);
    ctx.restore();
    return 0;
  }

  const baseFire = fp * (0.76 + campfireBoost * 0.24);
  const ignite = Math.max(0.15, clamp01(fireIgniteT));
  const flicker = computeFireFlicker(baseFire, ignite, windTime, fs);
  const flameLevel = fp * ignite * fs;
  const emberLevel = fp * Math.min(1, ignite * 1.25);
  const emberPulse = 0.86 + 0.14 * Math.sin(windTime * 1.9 + 0.6);
  const flameH = (boxFloorY - boxTopY) * (0.44 + campfireBoost * 0.14) * (0.28 + 0.72 * flameLevel) * (0.88 + 0.22 * flicker);

  // Intense warm hearth back-wall glow (shifts smoothly to calm crimson-amber in Sakin Kor!)
  const innerGlow = ctx.createRadialGradient(
    fpX,
    boxFloorY - dH * 0.035,
    dH * 0.01,
    fpX,
    boxFloorY - dH * 0.06,
    boxW * (0.62 + 0.24 * fs)
  );
  innerGlow.addColorStop(0.0, `rgba(255, ${Math.round(lerp(232, 146, emberMode))}, ${Math.round(lerp(148, 56, emberMode))}, ${(0.88 * flicker).toFixed(3)})`);
  innerGlow.addColorStop(0.35, `rgba(248, ${Math.round(lerp(146, 84, emberMode))}, ${Math.round(lerp(42, 20, emberMode))}, ${(0.64 * flicker).toFixed(3)})`);
  innerGlow.addColorStop(0.72, `rgba(192, ${Math.round(lerp(72, 42, emberMode))}, 14, ${(0.34 * flicker).toFixed(3)})`);
  innerGlow.addColorStop(1.0, 'rgba(92, 24, 8, 0)');
  ctx.fillStyle = innerGlow;
  ctx.fillRect(fpX - boxW * 0.6, boxTopY, boxW * 1.2, boxFloorY - boxTopY);

  // Glowing crimson-orange ember bed + breathing coal fissures beneath crossed firewood logs
  const emberBed = ctx.createRadialGradient(fpX, boxFloorY, 2, fpX, boxFloorY, boxW * 0.44);
  const emberAlpha = Math.max(flicker, 0.72 * emberLevel * emberPulse);
  emberBed.addColorStop(0.0, `rgba(255, ${Math.round(lerp(224, 134, emberMode))}, ${Math.round(lerp(112, 42, emberMode))}, ${(0.95 * emberAlpha).toFixed(3)})`);
  emberBed.addColorStop(0.55, `rgba(232, ${Math.round(lerp(92, 56, emberMode))}, 18, ${(0.84 * emberAlpha).toFixed(3)})`);
  emberBed.addColorStop(1.0, 'rgba(96, 20, 8, 0)');
  ctx.fillStyle = emberBed;
  ctx.beginPath();
  ctx.ellipse(fpX, boxFloorY - 2, boxW * 0.45, dH * 0.032, 0, 0, Math.PI * 2);
  ctx.fill();

  // Back log seated deeper in the ember bed
  drawCharredLog(fpX - boxW * 0.34, logY + 2, fpX + boxW * 0.28, logY - dH * 0.032, logThick, emberAlpha);

  // Layered organic flames rising from BEHIND and BETWEEN the logs
  if (flameLevel > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = clamp01(flameLevel * 1.2);
    const tongues = [
      { offX: -0.17, hMul: 0.74, wMul: 0.15, ph: 0.5, spd: 3.9 },
      { offX: -0.04, hMul: 1.05, wMul: 0.2, ph: 1.8, spd: 4.7 },
      { offX: 0.08, hMul: 0.9, wMul: 0.17, ph: 3.2, spd: 4.3 },
      { offX: 0.18, hMul: 0.66, wMul: 0.13, ph: 4.9, spd: 5.1 },
    ];
    for (const tg of tongues) {
      const fx = fpX + boxW * tg.offX;
      const sway =
        Math.sin(windTime * tg.spd + tg.ph) * boxW * 0.052 +
        Math.cos(windTime * (tg.spd * 1.65) + tg.ph) * boxW * 0.022;
      const fh = flameH * tg.hMul * (0.9 + 0.14 * Math.sin(windTime * (tg.spd * 1.25) + tg.ph));
      const fw = boxW * tg.wMul * (0.55 + 0.45 * flameLevel);

      const fGrad = ctx.createLinearGradient(fx, logY + 3, fx + sway, logY - fh);
      fGrad.addColorStop(0.0, 'rgba(130, 156, 232, 0.22)');
      fGrad.addColorStop(0.14, 'rgba(255, 246, 206, 0.94)');
      fGrad.addColorStop(0.4, 'rgba(255, 186, 66, 0.86)');
      fGrad.addColorStop(0.76, 'rgba(232, 92, 20, 0.52)');
      fGrad.addColorStop(1.0, 'rgba(176, 40, 8, 0)');

      ctx.fillStyle = fGrad;
      ctx.beginPath();
      ctx.moveTo(fx - fw, logY + 3);
      ctx.bezierCurveTo(
        fx - fw * 1.15,
        logY - fh * 0.4,
        fx + sway * 0.45 - fw * 0.34,
        logY - fh * 0.78,
        fx + sway,
        logY - fh
      );
      ctx.bezierCurveTo(
        fx + sway * 0.55 + fw * 0.36,
        logY - fh * 0.72,
        fx + fw * 1.08,
        logY - fh * 0.36,
        fx + fw,
        logY + 3
      );
      ctx.closePath();
      ctx.fill();
    }

    const heartGrad = ctx.createRadialGradient(fpX, logY - dH * 0.022, 1, fpX, logY - dH * 0.022, boxW * 0.26);
    heartGrad.addColorStop(0.0, 'rgba(255, 253, 236, 0.94)');
    heartGrad.addColorStop(0.45, 'rgba(255, 210, 108, 0.64)');
    heartGrad.addColorStop(1.0, 'rgba(255, 134, 34, 0)');
    ctx.fillStyle = heartGrad;
    ctx.beginPath();
    ctx.ellipse(fpX, logY - dH * 0.022, boxW * 0.26, dH * 0.052 * flameLevel, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Foreground charred log partially occluding flame base + warm synchronized fire-facing rim highlight
  drawCharredLog(fpX + boxW * 0.32, logY + 3, fpX - boxW * 0.24, logY - dH * 0.032, logThick * 0.92, emberAlpha);
  if (emberAlpha > 0.05) {
    ctx.save();
    ctx.strokeStyle = `rgba(255, 186, 78, ${(0.52 * emberAlpha).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.1, logThick * 0.16);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(fpX + boxW * 0.24, logY - logThick * 0.34);
    ctx.lineTo(fpX - boxW * 0.16, logY - dH * 0.028 - logThick * 0.34);
    ctx.stroke();
    ctx.restore();
  }

  // Thin serene heat shimmer / smoke wisp curling softly inside upper chimney mouth
  if (emberLevel > 0.1) {
    ctx.save();
    const smokeA = (0.07 + 0.15 * emberMode) * emberLevel;
    ctx.strokeStyle = `rgba(224, 216, 206, ${smokeA.toFixed(3)})`;
    ctx.lineWidth = Math.max(1.8, boxW * 0.048);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(fpX, logY - dH * 0.025);
    ctx.bezierCurveTo(
      fpX + Math.sin(windTime * 1.15) * boxW * 0.11,
      lerp(logY, boxTopY, 0.4),
      fpX - Math.cos(windTime * 0.92) * boxW * 0.12,
      lerp(logY, boxTopY, 0.74),
      fpX + Math.sin(windTime * 0.75) * boxW * 0.07,
      boxTopY + 3
    );
    ctx.stroke();
    ctx.restore();
  }

  // Strictly 3 sparse, fine amber sparks rising inside the stone arch bounds and shrinking before exit
  if (flameLevel > 0.12) {
    for (let i = 0; i < 3; i++) {
      const cycle = (windTime * (0.16 + i * 0.035) + i * 0.37) % 1;
      if (cycle > 0.72) continue;
      const u = cycle / 0.72;
      const sx = fpX + Math.sin(u * 5.2 + i * 2.4) * boxW * 0.18 + (i - 1) * boxW * 0.06;
      const sy = logY - dH * 0.025 - u * (boxFloorY - boxTopY) * 0.72;
      const sa = Math.sin(u * Math.PI) * (1 - u * 0.35) * 0.82 * flicker * flameLevel;
      const sr = Math.max(0.55, dH * 0.0032 * (1 - u * 0.55));
      ctx.fillStyle = `rgba(255, 214, 118, ${sa.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
  return flicker;
}

/**
 * Draws a crisp, warmly flickering decorative candle flame & offscreen-cached radial halo
 * (used for the 3 mantel candles, left foreground wall candle, and right ornate sconce candle!).
 */
function drawSmallDecorativeCandleFlame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  phase: number,
  windTime: number,
  haloRadius: number,
  wallGlowDir: -1 | 0 | 1 = 0
): void {
  const fl = 0.88 + 0.07 * Math.sin(windTime * 5.2 + phase) + 0.05 * Math.cos(windTime * 9.8 + phase * 1.7);
  const sway = Math.sin(windTime * 2.8 + phase) * 1.4 * scale;
  const fH = 11.5 * scale * fl;
  const fW = 3.8 * scale;

  ctx.save();
  // Soft offscreen-cached radial amber glow sprite (zero blur cost!)
  ctx.globalCompositeOperation = 'screen';
  const sprite = getSconceLightSprite();
  const r = haloRadius * (0.94 + 0.06 * fl);
  ctx.globalAlpha = 0.62 * fl;
  ctx.drawImage(sprite, x - r, y - fH * 0.45 - r, r * 2, r * 2);

  // Directional carved backplate / wall stone amber bounce for wall sconces
  if (wallGlowDir !== 0) {
    const wr = haloRadius * 1.35;
    ctx.globalAlpha = 0.34 * fl;
    ctx.drawImage(sprite, x + wallGlowDir * wr * 0.12 - wr, y - wr * 0.95, wr * 2, wr * 1.85);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  // Outer amber teardrop flame
  const outerGrad = ctx.createLinearGradient(x, y, x + sway, y - fH);
  outerGrad.addColorStop(0.0, 'rgba(255, 226, 128, 0.95)');
  outerGrad.addColorStop(0.55, 'rgba(255, 148, 42, 0.9)');
  outerGrad.addColorStop(1.0, 'rgba(220, 74, 16, 0.15)');
  ctx.fillStyle = outerGrad;
  ctx.beginPath();
  ctx.moveTo(x, y + 1);
  ctx.bezierCurveTo(x - fW, y - fH * 0.25, x - fW * 0.72 + sway * 0.4, y - fH * 0.72, x + sway, y - fH);
  ctx.bezierCurveTo(x + fW * 0.72 + sway * 0.4, y - fH * 0.72, x + fW, y - fH * 0.25, x, y + 1);
  ctx.closePath();
  ctx.fill();

  // Bright incandescent white-cream flame core
  ctx.fillStyle = 'rgba(255, 253, 232, 0.96)';
  ctx.beginPath();
  ctx.ellipse(x + sway * 0.22, y - fH * 0.36, fW * 0.42, fH * 0.34, sway * 0.04, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * ============================================================================
 * REFERENCE-FAITHFUL DERGÂH / TEKKE HÜCRESİ (CHİAROSCURO TAŞ HÜCRE)
 * - Diagonal corner perspective with large weathered olive-beige cut-stone blocks
 * - Back-left conical-chimney Bursa-arched stone fireplace + burning logs + 3 mantel candles
 *   + terracotta clay pitcher + wicker firewood basket + low wooden scroll/bookstand niche
 * - Edge-to-edge layered burgundy & forest-green Anatolian kilims + 2 fluffy cream sheepskins
 * - Right-wall white cotton floor mattress + white pillow + dark charcoal-olive quilt
 *   + hanging beige wool dervish cloak + ornate carved dark-wood candle sconce
 * - Front-left dark-green & cream striped-cloth chest + lower sheepskin + recessed timber opening
 *   + left wall candle bracket + main 1:1 continuous-melting beeswax candle in brass candlestick!
 * - Zero TRT logo, zero UI overlays, zero reference photo people — only our anatomical dervish!
 * ============================================================================
 */
// ============================================================================
// 2.5D PHOTO + TRANSPARENT DERVISH 3RD-PERSON DERGÂH HÜCRESİ LIVE RENDERER
// Uses /dergah-3d-bg.jpg + /dervis-oturan.png when present, keeping the full
// procedural Canvas renderer intact below as a guaranteed safe fallback.
// Zero ctx.filter = 'blur', zero per-frame allocations -> locked 60 FPS!
// ============================================================================
interface Dergah3DPhotoAssetState {
  smoothActiveBlend: number;
}

const dergah3DAssets: Dergah3DPhotoAssetState = {
  smoothActiveBlend: 0,
};

let d3dWarmGlow: HTMLCanvasElement | null = null;
let d3dCandleCore: HTMLCanvasElement | null = null;
let d3dCoolDayGlow: HTMLCanvasElement | null = null;
let d3dMoonGlow: HTMLCanvasElement | null = null;
let d3dStormGlow: HTMLCanvasElement | null = null;
let d3dContactShadow: HTMLCanvasElement | null = null;
let d3dGoldMote: HTMLCanvasElement | null = null;
let d3dPauseVignette: HTMLCanvasElement | null = null;

function getD3DWarmGlow(): HTMLCanvasElement {
  if (d3dWarmGlow) return d3dWarmGlow;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 4, h, h, h);
    grad.addColorStop(0.0, 'rgba(255, 218, 132, 0.74)');
    grad.addColorStop(0.28, 'rgba(248, 162, 60, 0.36)');
    grad.addColorStop(0.62, 'rgba(208, 98, 24, 0.13)');
    grad.addColorStop(1.0, 'rgba(150, 56, 10, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  d3dWarmGlow = c;
  return c;
}

function getD3DCandleCore(): HTMLCanvasElement {
  if (d3dCandleCore) return d3dCandleCore;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 2, h, h, h);
    grad.addColorStop(0.0, 'rgba(255, 250, 224, 0.92)');
    grad.addColorStop(0.24, 'rgba(255, 214, 118, 0.58)');
    grad.addColorStop(0.58, 'rgba(242, 146, 44, 0.18)');
    grad.addColorStop(1.0, 'rgba(180, 74, 14, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  d3dCandleCore = c;
  return c;
}

function getD3DCoolDayGlow(): HTMLCanvasElement {
  if (d3dCoolDayGlow) return d3dCoolDayGlow;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 4, h, h, h);
    grad.addColorStop(0.0, 'rgba(232, 242, 255, 0.62)');
    grad.addColorStop(0.38, 'rgba(198, 220, 246, 0.28)');
    grad.addColorStop(0.74, 'rgba(176, 202, 232, 0.08)');
    grad.addColorStop(1.0, 'rgba(150, 180, 215, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  d3dCoolDayGlow = c;
  return c;
}

function getD3DMoonGlow(): HTMLCanvasElement {
  if (d3dMoonGlow) return d3dMoonGlow;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 4, h, h, h);
    grad.addColorStop(0.0, 'rgba(182, 208, 255, 0.65)');
    grad.addColorStop(0.36, 'rgba(112, 148, 224, 0.30)');
    grad.addColorStop(0.72, 'rgba(66, 94, 174, 0.10)');
    grad.addColorStop(1.0, 'rgba(38, 56, 120, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  d3dMoonGlow = c;
  return c;
}

function getD3DStormGlow(): HTMLCanvasElement {
  if (d3dStormGlow) return d3dStormGlow;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 4, h, h, h);
    grad.addColorStop(0.0, 'rgba(168, 186, 204, 0.44)');
    grad.addColorStop(0.45, 'rgba(112, 134, 156, 0.22)');
    grad.addColorStop(0.8, 'rgba(72, 92, 114, 0.08)');
    grad.addColorStop(1.0, 'rgba(48, 66, 86, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  d3dStormGlow = c;
  return c;
}

function getD3DContactShadow(): HTMLCanvasElement {
  if (d3dContactShadow) return d3dContactShadow;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, h * 0.08, h, h, h);
    grad.addColorStop(0.0, 'rgba(8, 5, 3, 0.72)');
    grad.addColorStop(0.42, 'rgba(10, 7, 4, 0.48)');
    grad.addColorStop(0.75, 'rgba(12, 8, 5, 0.16)');
    grad.addColorStop(1.0, 'rgba(12, 8, 5, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  d3dContactShadow = c;
  return c;
}

function getD3DGoldMote(): HTMLCanvasElement {
  if (d3dGoldMote) return d3dGoldMote;
  const s = 32;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 0.5, h, h, h);
    grad.addColorStop(0.0, 'rgba(255, 244, 206, 0.95)');
    grad.addColorStop(0.35, 'rgba(248, 212, 136, 0.52)');
    grad.addColorStop(0.75, 'rgba(232, 174, 88, 0.12)');
    grad.addColorStop(1.0, 'rgba(210, 146, 56, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  d3dGoldMote = c;
  return c;
}

function getD3DPauseVignette(): HTMLCanvasElement {
  if (d3dPauseVignette) return d3dPauseVignette;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(s * 0.5, s * 0.5, s * 0.18, s * 0.5, s * 0.5, s * 0.7);
    grad.addColorStop(0.0, 'rgba(6, 4, 3, 0.04)');
    grad.addColorStop(0.6, 'rgba(6, 4, 3, 0.24)');
    grad.addColorStop(1.0, 'rgba(4, 3, 2, 0.62)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  d3dPauseVignette = c;
  return c;
}

// Photo-seated beeswax candle rendering is unified in `candleRenderer.ts` (`drawPhotoSeatedBeeswaxCandle`).

export interface PhotoHearthRenderOptions {
  ctx: CanvasRenderingContext2D;
  cx: number;
  floorY: number;
  archTopY: number;
  boxW: number;
  windTime: number;
  nightF: number;
  isCalmPaused: boolean;
  isSleeping: boolean;
}

/**
 * Photo-integrated layered hearth fire for Dergâh 3P (/dergah-3d-bg.jpg) & 1P (/rahle-bg.jpg):
 * - Strictly clipped inside the stone Bursa arch opening.
 * - Layered ember & ash bed with breathing glowing coal fissures.
 * - 4 independent-speed organic flame tongues (subtle blue base hint -> warm orange -> honey-white core)
 *   rising from BEHIND and BETWEEN foreground charred logs.
 * - Subtle foreground log occlusion + synchronized orange-gold rim highlights along fire-facing log edges.
 * - Whisper-thin rising heat shimmer / translucent smoke wisp + strictly 3 sparse sparks fading before arch crown.
 * Returns the synchronized live flicker scalar [0.55..1.15] so arch stone, copper vessels & rahle breathe in lockstep.
 */
export function drawPhotoDergahHearthFire(opts: PhotoHearthRenderOptions): number {
  const { ctx, cx, floorY, archTopY, boxW, windTime, nightF, isCalmPaused, isSleeping } = opts;
  const audioReact = readAudioReactivity();
  const relaxF = audioReact.relaxFactor;
  const isDergahAudio = audioReact.activeVenue === 'dergah_hucresi';
  const fireLevel = isDergahAudio ? audioReact.fireLevel : 0.72;
  const fireBurst = isDergahAudio ? audioReact.fireBurst : 0;
  const fireHeightReact = lerp(0.72, 1.12, fireLevel) * (1 + fireBurst * 0.18);
  const boxH = Math.max(24, floorY - archTopY);
  const baseCalm = isSleeping ? 0.56 : isCalmPaused ? 0.78 : 1.0;
  const calmScale = baseCalm * fireHeightReact * (1 - relaxF * 0.16);
  const baseSpeed = isSleeping ? 0.62 : isCalmPaused ? 0.8 : 1.0;
  const speedMul = baseSpeed * (1 - relaxF * 0.24);
  const flickerCalmAmp = 1 - relaxF * 0.32;
  const t = windTime * speedMul;

  // Non-periodic multi-harmonic fire flicker (shared with arch stone & room reflections)
  const flicker =
    (0.86 +
      (0.075 * Math.sin(t * 3.1 + 0.4) +
        0.048 * Math.sin(t * 6.3 + 1.9) +
        0.028 * Math.cos(t * 10.7 + 0.7) +
        0.018 * Math.sin(t * 15.2 + 2.3)) *
        flickerCalmAmp +
      fireBurst * 0.12) *
    (0.82 + 0.18 * calmScale);
  const nightBoost = 1 + nightF * 0.28;

  ctx.save();
  // Clip strictly inside the carved stone hearth arch mouth
  traceBursaFireboxArch(ctx, cx, boxW, archTopY, floorY + boxH * 0.03);
  ctx.clip();

  // LAYER 1: Inner brick back-wall warm amber-crimson firelight dance (soft-light + gentle screen)
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  const backWallGrad = ctx.createRadialGradient(
    cx + Math.sin(t * 2.4) * boxW * 0.04,
    floorY - boxH * 0.34,
    boxW * 0.04,
    cx,
    floorY - boxH * 0.42,
    boxW * 0.66
  );
  backWallGrad.addColorStop(0.0, `rgba(255, 204, 114, ${(0.56 * flicker * nightBoost).toFixed(3)})`);
  backWallGrad.addColorStop(0.45, `rgba(232, 112, 32, ${(0.38 * flicker * nightBoost).toFixed(3)})`);
  backWallGrad.addColorStop(1.0, 'rgba(120, 32, 8, 0)');
  ctx.fillStyle = backWallGrad;
  ctx.fillRect(cx - boxW * 0.56, archTopY, boxW * 1.12, boxH * 1.04);
  ctx.restore();

  // LAYER 2: Ember & Ash Bed — dark ash bed pockets + slowly breathing crimson-amber coal fissures
  const emberY = floorY - boxH * 0.045;
  ctx.save();
  ctx.fillStyle = 'rgba(18, 10, 7, 0.42)';
  ctx.beginPath();
  ctx.ellipse(cx, floorY - boxH * 0.02, boxW * 0.44, boxH * 0.075, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalCompositeOperation = 'screen';
  const bedGrad = ctx.createRadialGradient(cx, emberY, boxW * 0.02, cx, emberY, boxW * 0.42);
  const bedBreath = 0.84 + 0.16 * Math.sin(t * 1.35 + 0.5);
  bedGrad.addColorStop(0.0, `rgba(255, 168, 56, ${(0.58 * bedBreath * nightBoost).toFixed(3)})`);
  bedGrad.addColorStop(0.46, `rgba(222, 68, 16, ${(0.44 * bedBreath * nightBoost).toFixed(3)})`);
  bedGrad.addColorStop(1.0, 'rgba(110, 22, 6, 0)');
  ctx.fillStyle = bedGrad;
  ctx.beginPath();
  ctx.ellipse(cx, emberY, boxW * 0.42, boxH * 0.085, 0, 0, Math.PI * 2);
  ctx.fill();

  // 7 independent glowing coal fissures peeking through dark ash beneath the logs
  const coals = [
    { nx: -0.25, ny: 0.015, rx: 0.075, ry: 0.024, ph: 0.4, spd: 1.15, hot: 0.72 },
    { nx: -0.14, ny: -0.008, rx: 0.085, ry: 0.028, ph: 1.7, spd: 1.48, hot: 0.94 },
    { nx: -0.03, ny: 0.012, rx: 0.095, ry: 0.03, ph: 2.9, spd: 1.26, hot: 1.0 },
    { nx: 0.07, ny: -0.012, rx: 0.082, ry: 0.026, ph: 4.1, spd: 1.62, hot: 0.92 },
    { nx: 0.17, ny: 0.01, rx: 0.078, ry: 0.024, ph: 5.3, spd: 1.34, hot: 0.84 },
    { nx: 0.26, ny: 0.02, rx: 0.062, ry: 0.02, ph: 0.9, spd: 1.08, hot: 0.65 },
    { nx: 0.01, ny: -0.028, rx: 0.07, ry: 0.022, ph: 3.5, spd: 1.75, hot: 0.88 },
  ];
  for (const coal of coals) {
    const pulse = 0.52 + 0.48 * Math.sin(t * coal.spd + coal.ph);
    const gx = cx + coal.nx * boxW;
    const gy = emberY + coal.ny * boxH;
    const cr = Math.max(2, coal.rx * boxW);
    const cGrad = ctx.createRadialGradient(gx, gy, 0.5, gx, gy, cr);
    const a = clamp01((0.36 + 0.42 * pulse) * coal.hot * nightBoost);
    cGrad.addColorStop(0.0, `rgba(255, 224, 124, ${(a * 0.88).toFixed(3)})`);
    cGrad.addColorStop(0.42, `rgba(244, 108, 22, ${(a * 0.72).toFixed(3)})`);
    cGrad.addColorStop(1.0, 'rgba(154, 28, 6, 0)');
    ctx.fillStyle = cGrad;
    ctx.beginPath();
    ctx.ellipse(gx, gy, cr, Math.max(1.2, coal.ry * boxH), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // LAYER 3: Multi-layered organic flame tongues rising BEHIND foreground logs
  const logBaseY = floorY - boxH * 0.095;
  const drawFlameTongue = (
    offX: number,
    baseYOffset: number,
    hFrac: number,
    wFrac: number,
    spd: number,
    ph: number,
    opacityScale: number,
    withBlueBase: boolean
  ) => {
    const fx = cx + boxW * offX;
    const fy = logBaseY + boxH * baseYOffset;
    const sway1 = Math.sin(t * spd + ph) * boxW * 0.052;
    const sway2 = Math.cos(t * (spd * 1.63) + ph * 1.4) * boxW * 0.024;
    const tipSway = sway1 + sway2;
    const midSway = sway1 * 0.45 - sway2 * 0.35;
    const hMod = 0.88 + 0.14 * Math.sin(t * (spd * 1.28) + ph * 0.8);
    const fh = boxH * hFrac * calmScale * hMod;
    const fw = boxW * wFrac * (0.88 + 0.12 * calmScale);
    const alpha = clamp01(opacityScale * flicker * nightBoost);

    // Faint blue combustion whisper at lower cleft
    if (withBlueBase) {
      const bGrad = ctx.createRadialGradient(fx, fy - fh * 0.04, 0.5, fx, fy - fh * 0.04, fw * 0.85);
      bGrad.addColorStop(0.0, `rgba(116, 152, 242, ${(0.22 * alpha).toFixed(3)})`);
      bGrad.addColorStop(0.6, `rgba(88, 118, 210, ${(0.09 * alpha).toFixed(3)})`);
      bGrad.addColorStop(1.0, 'rgba(70, 96, 180, 0)');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.ellipse(fx, fy - fh * 0.03, fw * 0.78, fh * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Outer warm dark-orange flame body with organically curling tapering tip
    const outerGrad = ctx.createLinearGradient(fx, fy + fh * 0.04, fx + tipSway, fy - fh);
    outerGrad.addColorStop(0.0, `rgba(255, 198, 92, ${(0.76 * alpha).toFixed(3)})`);
    outerGrad.addColorStop(0.32, `rgba(246, 128, 28, ${(0.72 * alpha).toFixed(3)})`);
    outerGrad.addColorStop(0.72, `rgba(206, 62, 12, ${(0.42 * alpha).toFixed(3)})`);
    outerGrad.addColorStop(1.0, 'rgba(148, 28, 4, 0)');

    ctx.fillStyle = outerGrad;
    ctx.beginPath();
    ctx.moveTo(fx - fw, fy + 2);
    ctx.bezierCurveTo(
      fx - fw * 1.08 + midSway * 0.3,
      fy - fh * 0.34,
      fx - fw * 0.38 + tipSway * 0.58,
      fy - fh * 0.74,
      fx + tipSway,
      fy - fh
    );
    ctx.bezierCurveTo(
      fx + fw * 0.34 + tipSway * 0.52,
      fy - fh * 0.70,
      fx + fw * 1.04 + midSway * 0.25,
      fy - fh * 0.32,
      fx + fw,
      fy + 2
    );
    ctx.closePath();
    ctx.fill();

    // Bright honey-white luminous core nestled inside the lower-middle body
    const coreH = fh * 0.56;
    const coreW = fw * 0.54;
    const coreGrad = ctx.createLinearGradient(fx, fy, fx + midSway * 0.5, fy - coreH);
    coreGrad.addColorStop(0.0, `rgba(255, 252, 224, ${(0.84 * alpha).toFixed(3)})`);
    coreGrad.addColorStop(0.45, `rgba(255, 214, 114, ${(0.62 * alpha).toFixed(3)})`);
    coreGrad.addColorStop(1.0, 'rgba(255, 152, 42, 0)');

    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.moveTo(fx - coreW, fy + 1);
    ctx.bezierCurveTo(
      fx - coreW * 0.95,
      fy - coreH * 0.42,
      fx - coreW * 0.28 + midSway * 0.45,
      fy - coreH * 0.78,
      fx + midSway * 0.75,
      fy - coreH
    );
    ctx.bezierCurveTo(
      fx + coreW * 0.28 + midSway * 0.42,
      fy - coreH * 0.74,
      fx + coreW * 0.92,
      fy - coreH * 0.38,
      fx + coreW,
      fy + 1
    );
    ctx.closePath();
    ctx.fill();
  };

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  // 4 independent-speed organic flame tongues emerging from behind & between the logs
  drawFlameTongue(-0.145, 0.015, 0.36, 0.115, 3.4, 0.7, 0.62, false);
  drawFlameTongue(-0.025, 0.005, 0.50, 0.145, 4.1, 2.1, 0.74, true);
  drawFlameTongue(0.095, 0.01, 0.42, 0.125, 4.7, 3.8, 0.68, true);
  drawFlameTongue(0.185, 0.025, 0.30, 0.095, 5.2, 5.1, 0.54, false);
  ctx.restore();

  // LAYER 4: Subtle foreground charred log occlusion + glowing ember underside + synchronized warm rim light
  const logThick = Math.max(4, boxH * 0.068);
  const drawForegroundOccludingLog = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    thick: number
  ) => {
    // Dark semi-translucent charred wood silhouette subtly grounding the flames behind the logs
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(24, 14, 9, 0.62)';
    ctx.lineWidth = thick;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    // Glowing ember fissure hugging the hot lower belly of the log
    ctx.globalCompositeOperation = 'screen';
    const charPulse = 0.75 + 0.25 * Math.sin(t * 2.2 + x0 * 0.03);
    ctx.strokeStyle = `rgba(246, 98, 22, ${(0.44 * charPulse * nightBoost).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.0, thick * 0.22);
    ctx.beginPath();
    ctx.moveTo(lerp(x0, x1, 0.18), lerp(y0, y1, 0.18) + thick * 0.24);
    ctx.lineTo(lerp(x0, x1, 0.78), lerp(y0, y1, 0.78) + thick * 0.24);
    ctx.stroke();

    // Synchronized delicate warm orange-gold rim highlight along the fire-facing upper edge & tip
    ctx.strokeStyle = `rgba(255, 198, 96, ${(0.48 * flicker * nightBoost).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.95, thick * 0.16);
    ctx.beginPath();
    ctx.moveTo(lerp(x0, x1, 0.12), lerp(y0, y1, 0.12) - thick * 0.36);
    ctx.lineTo(lerp(x0, x1, 0.86), lerp(y0, y1, 0.86) - thick * 0.36);
    ctx.stroke();
    ctx.restore();
  };

  drawForegroundOccludingLog(
    cx - boxW * 0.31,
    floorY - boxH * 0.045,
    cx + boxW * 0.08,
    floorY - boxH * 0.125,
    logThick
  );
  drawForegroundOccludingLog(
    cx + boxW * 0.31,
    floorY - boxH * 0.05,
    cx - boxW * 0.06,
    floorY - boxH * 0.135,
    logThick * 0.92
  );

  // LAYER 5: Delicate front-cleft flame tongue licking up between the crossed foreground logs
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  drawFlameTongue(0.02, -0.02, 0.27, 0.09, 5.6, 1.35, 0.56, false);
  ctx.restore();

  // LAYER 6: Whisper-thin translucent rising heat shimmer / smoke curl inside upper hearth mouth
  ctx.save();
  const wispA = (0.045 + 0.022 * Math.sin(t * 1.2)) * (isCalmPaused ? 1.25 : 1.0);
  const wispGrad = ctx.createLinearGradient(cx, floorY - boxH * 0.42, cx, archTopY + boxH * 0.05);
  wispGrad.addColorStop(0.0, 'rgba(255, 224, 182, 0)');
  wispGrad.addColorStop(0.35, `rgba(242, 224, 202, ${wispA.toFixed(3)})`);
  wispGrad.addColorStop(0.75, `rgba(220, 212, 204, ${(wispA * 0.72).toFixed(3)})`);
  wispGrad.addColorStop(1.0, 'rgba(204, 198, 194, 0)');
  ctx.strokeStyle = wispGrad;
  ctx.lineWidth = Math.max(2.5, boxW * 0.085);
  ctx.lineCap = 'round';
  ctx.beginPath();
  const wStartY = floorY - boxH * 0.38;
  ctx.moveTo(cx + Math.sin(t * 1.4) * boxW * 0.04, wStartY);
  ctx.bezierCurveTo(
    cx + Math.sin(t * 1.15 + 0.9) * boxW * 0.12,
    lerp(wStartY, archTopY, 0.38),
    cx - Math.cos(t * 0.95 + 1.8) * boxW * 0.11,
    lerp(wStartY, archTopY, 0.72),
    cx + Math.sin(t * 0.8 + 2.4) * boxW * 0.06,
    archTopY + boxH * 0.06
  );
  ctx.stroke();
  ctx.restore();

  // LAYER 7: Strictly 3 sparse, fine amber sparks rising strictly inside the stone arch & fading before exit
  if (!isSleeping) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const sparkSeeds = [
      { period: 6.4, offset: 0.12, baseOffX: -0.09, swayAmp: 0.11, riseFrac: 0.68 },
      { period: 8.1, offset: 0.48, baseOffX: 0.04, swayAmp: -0.10, riseFrac: 0.74 },
      { period: 7.3, offset: 0.79, baseOffX: 0.11, swayAmp: 0.085, riseFrac: 0.62 },
    ];
    for (let i = 0; i < sparkSeeds.length; i++) {
      const sp = sparkSeeds[i];
      const cycle = ((t / sp.period) + sp.offset) % 1;
      // Active for only 46% of each long cycle so sparks stay rare, calm, and never cluttered
      if (cycle > 0.46) continue;
      const u = cycle / 0.46;
      const sx =
        cx +
        boxW * sp.baseOffX +
        Math.sin(u * Math.PI * 2.1 + i * 1.9) * boxW * sp.swayAmp;
      const sy = logBaseY - boxH * 0.08 - u * boxH * sp.riseFrac;
      // Fade in softly, shrink in perspective, vanish smoothly well before reaching arch crown
      const fadeIn = clamp01(u / 0.16);
      const fadeOut = clamp01((1 - u) / 0.36);
      const sa = fadeIn * fadeOut * 0.82 * calmScale * nightBoost;
      const sr = Math.max(0.55, boxW * 0.0115 * (1 - u * 0.56));
      if (sa > 0.01) {
        ctx.fillStyle = `rgba(255, 212, 118, ${sa.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  ctx.restore(); // release hearth arch clip

  // OUTER STONE ARCH CURVE SYNCHRONIZED WARM FIRELIGHT REFLECTION (soft-light + tight screen rim, zero left-wall haze)
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  const archBounceGrad = ctx.createRadialGradient(
    cx,
    floorY - boxH * 0.36,
    boxW * 0.34,
    cx,
    floorY - boxH * 0.40,
    boxW * 0.96
  );
  archBounceGrad.addColorStop(0.0, 'rgba(255, 186, 86, 0)');
  archBounceGrad.addColorStop(0.42, `rgba(255, 174, 72, ${(0.34 * flicker * nightBoost).toFixed(3)})`);
  archBounceGrad.addColorStop(0.75, `rgba(222, 108, 32, ${(0.14 * flicker * nightBoost).toFixed(3)})`);
  archBounceGrad.addColorStop(1.0, 'rgba(140, 48, 12, 0)');
  ctx.fillStyle = archBounceGrad;
  ctx.beginPath();
  ctx.ellipse(cx, floorY - boxH * 0.42, boxW * 0.96, boxH * 0.86, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  return flicker;
}

function renderDergah3DPhotoScene(
  p: SanctuaryRenderParams,
  bgImg: HTMLImageElement
): void {
  const { ctx, W, H, isPortrait, windTime, palette } = p;
  const natW = bgImg.naturalWidth;
  const natH = bgImg.naturalHeight;

  // 1. Full-bleed locked panoramic object-cover (1:1 synced with hearth, window glass rain, candle & dervish)
  const stageRect = computePanoramicCoverStageRect(W, H, natW, natH, 0.5, 0.5, p.cameraPanX ?? 0);
  const drawW = stageRect.renderWidth;
  const drawH = stageRect.renderHeight;
  const imgScale = drawH / 900;

  const imgX = stageRect.offsetX;
  const imgY = stageRect.offsetY;

  const toScreenX = (nx: number) => imgX + nx * drawW;
  const toScreenY = (ny: number) => imgY + ny * drawH;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = isMobileOrNativePlatform() ? 'medium' : 'high';
  drawCroppedCoverImage(ctx, bgImg, imgX, imgY, drawW, drawH, W, H);

  // Climate, time-of-day & session calmness factors (1:1 harmonized with 1st-Person Rahle Başı)
  const isSleeping = Boolean(p.isSleeping);
  const isActivityRunning = p.isActivityRunning ?? !isSleeping;
  const isCalmPaused = !isActivityRunning || isSleeping;
  const targetActive = isCalmPaused ? 0 : 1;
  dergah3DAssets.smoothActiveBlend += (targetActive - dergah3DAssets.smoothActiveBlend) * 0.06;

  const nightF = clamp01(palette.nightFactor);
  const wetColdF = clamp01(Math.max(p.rainIntensity, p.snowIntensity));
  const warmHorizonCue = clamp01((palette.skyHorizon[0] - palette.skyHorizon[2] - 25) / 95);
  const lowSunCue =
    clamp01(1 - Math.abs(palette.sunElevation - 0.18) / 0.24) * clamp01(palette.sunAlpha);
  const goldenHourF = clamp01(
    Math.max(warmHorizonCue * 0.85, lowSunCue) * (1 - nightF * 0.85) * (1 - wetColdF * 0.65)
  );
  p.onPhotoBounds?.(imgX, imgY, drawW, drawH, nightF, goldenHourF);
  const candleState: CandleRenderState = p.candleState ?? {
    remainingRatio: 1,
    flameLit: 1,
    emberGlow: 0,
    smokeAge: -1,
  };
  const candleRem = clamp01(candleState.remainingRatio);
  const sessionCalm = 0.76 + 0.24 * candleRem;
  const pauseDim = isSleeping ? 0.72 : isActivityRunning ? 1.0 : 0.85;

  const candleLitF = clamp01(candleState.flameLit);
  const roomLightFactor = clamp01(candleLitF * 0.42);

  // Subtle overcast room cool tone in rain/snow (never wets the interior!)
  if (wetColdF > 0.04) {
    ctx.fillStyle = `rgba(14, 22, 34, ${(wetColdF * 0.18).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  }

  // 2. LEFT STONE WINDOW — STRICTLY CLIPPED TO EXACT TILTED GLASS PANE SLIVER (NEVER OVER WOOD FRAME OR STONE RECESS!)
  // Measured pixel-accurately on /dergah-3d-bg.jpg: glass panes run y: 0.122..0.408, tilting x: [0.2802..0.2852] -> [0.2872..0.2914]
  const winGlassL = (ny: number) => 0.2802 + ((ny - 0.120) / 0.288) * 0.0070;
  const winGlassR = (ny: number) => 0.2854 + ((ny - 0.120) / 0.288) * 0.0060;
  const glassPanes: Array<[number, number]> = [
    [0.122, 0.292],
    [0.308, 0.360],
    [0.374, 0.408],
  ];
  const traceWindowGlassPanes = () => {
    ctx.beginPath();
    for (const [y0, y1] of glassPanes) {
      ctx.moveTo(toScreenX(winGlassL(y0)), toScreenY(y0));
      ctx.lineTo(toScreenX(winGlassR(y0)), toScreenY(y0));
      ctx.lineTo(toScreenX(winGlassR(y1)), toScreenY(y1));
      ctx.lineTo(toScreenX(winGlassL(y1)), toScreenY(y1));
      ctx.closePath();
    }
  };
  {

    const winCX = toScreenX(0.294);
    const winCY = toScreenY(0.255);
    const dayClear = clamp01(
      palette.daylightFactor * (1 - wetColdF * 0.72) * (1 - goldenHourF * 0.45)
    );

    // 2a. Strictly clipped exterior sky & weather INSIDE the tilted glass panes ONLY
    if (nightF > 0.03 || wetColdF > 0.03) {
      ctx.save();
      traceWindowGlassPanes();
      ctx.clip();

      // Deep dark midnight sky outside the glass at night (replaces bright daytime window glow!)
      if (nightF > 0.03) {
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = `rgba(10, 18, 44, ${(nightF * 0.94).toFixed(3)})`;
        ctx.fillRect(toScreenX(0.278), toScreenY(0.118), drawW * 0.018, drawH * 0.298);
        ctx.restore();

        const skyGrad = ctx.createLinearGradient(0, toScreenY(0.122), 0, toScreenY(0.408));
        skyGrad.addColorStop(0.0, `rgba(5, 10, 26, ${(nightF * 0.90).toFixed(3)})`);
        skyGrad.addColorStop(0.6, `rgba(10, 18, 40, ${(nightF * 0.84).toFixed(3)})`);
        skyGrad.addColorStop(1.0, `rgba(16, 28, 56, ${(nightF * 0.78).toFixed(3)})`);
        ctx.fillStyle = skyGrad;
        ctx.fillRect(toScreenX(0.278), toScreenY(0.118), drawW * 0.018, drawH * 0.298);

        // 2 faint night stars visible through the narrow glass on clear nights
        if (nightF > 0.45 && wetColdF < 0.22) {
          const starA = clamp01((nightF - 0.45) / 0.55) * (1 - wetColdF * 4);
          ctx.fillStyle = `rgba(218, 232, 255, ${(starA * 0.65).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(toScreenX(0.2836), toScreenY(0.168), Math.max(0.7, 0.95 * imgScale), 0, Math.PI * 2);
          ctx.arc(toScreenX(0.2850), toScreenY(0.236), Math.max(0.6, 0.8 * imgScale), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Cool overcast window sky tone + exterior rain streaks & glass droplets when raining
      if (wetColdF > 0.03) {
        ctx.fillStyle = `rgba(38, 52, 68, ${(wetColdF * (0.42 - nightF * 0.14)).toFixed(3)})`;
        ctx.fillRect(toScreenX(0.278), toScreenY(0.118), drawW * 0.018, drawH * 0.298);
      }
      if (p.rainIntensity > 0.04) {
        const rainF = clamp01(p.rainIntensity);
        const winL = toScreenX(0.278);
        const winT = toScreenY(0.118);
        const winW = drawW * 0.018;
        const winH = drawH * 0.298;

        ctx.strokeStyle = `rgba(210, 224, 240, ${(rainF * (0.42 - nightF * 0.14)).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.75, 0.9 * imgScale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const u = ((i * 0.29 + windTime * (0.16 + (i % 3) * 0.04)) % 1 + 1) % 1;
          const v = ((i * 0.41 + windTime * (1.55 + (i % 4) * 0.22)) % 1 + 1) % 1;
          const rx = winL + u * winW;
          const ry = winT + v * winH;
          const len = (10 + (i % 3) * 5) * imgScale;
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - len * 0.18, ry + len);
        }
        ctx.stroke();

        // Subtle trickling raindrop beads clinging to the arched window glass
        ctx.fillStyle = `rgba(226, 238, 250, ${(rainF * (0.36 - nightF * 0.1)).toFixed(3)})`;
        for (let i = 0; i < 6; i++) {
          const bx = winL + (0.18 + ((i * 0.37) % 0.68)) * winW;
          const by = winT + (((i * 0.23 + windTime * (0.04 + (i % 2) * 0.025)) % 0.9) + 0.05) * winH;
          const br = Math.max(0.8, (1.1 + (i % 2) * 0.45) * imgScale);
          ctx.beginPath();
          ctx.ellipse(bx, by, br * 0.72, br * 1.35, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // 2b. Crisp, haze-free window daylight shaft (replaces pale left-wall wash so stone masonry stays deep & rich!)
    ctx.save();
    const beamBreath = 0.91 + 0.09 * Math.sin(windTime * 0.42);
    if (dayClear > 0.05) {
      const daySprite = getD3DCoolDayGlow();
      ctx.globalCompositeOperation = 'screen';
      const r = 160 * imgScale;
      ctx.globalAlpha = clamp01(dayClear * 0.13 * beamBreath);
      ctx.drawImage(daySprite, winCX - r * 0.6, winCY - r * 0.6, r * 1.45, r * 1.45);

      // Delicate angled sunbeam shaft slicing cleanly from the tilted stone window panes into the dim room
      const shaftGrad = ctx.createLinearGradient(
        toScreenX(0.283),
        toScreenY(0.16),
        toScreenX(0.41),
        toScreenY(0.56)
      );
      shaftGrad.addColorStop(0.0, `rgba(240, 246, 255, ${(dayClear * 0.11 * beamBreath).toFixed(3)})`);
      shaftGrad.addColorStop(0.45, `rgba(226, 236, 248, ${(dayClear * 0.055 * beamBreath).toFixed(3)})`);
      shaftGrad.addColorStop(1.0, 'rgba(210, 224, 240, 0)');
      ctx.fillStyle = shaftGrad;
      ctx.beginPath();
      ctx.moveTo(toScreenX(0.281), toScreenY(0.125));
      ctx.lineTo(toScreenX(0.292), toScreenY(0.128));
      ctx.lineTo(toScreenX(0.425), toScreenY(0.545));
      ctx.lineTo(toScreenX(0.352), toScreenY(0.575));
      ctx.lineTo(toScreenX(0.288), toScreenY(0.408));
      ctx.closePath();
      ctx.fill();
    }
    if (goldenHourF > 0.05) {
      const warmSprite = getD3DWarmGlow();
      ctx.globalCompositeOperation = 'screen';
      const sillR = 175 * imgScale;
      ctx.globalAlpha = clamp01(goldenHourF * 0.2 * beamBreath);
      ctx.drawImage(warmSprite, winCX - sillR * 0.55, winCY - sillR * 0.55, sillR * 1.5, sillR * 1.5);

      // Warm golden-hour slanted light beam through window panes
      const goldShaft = ctx.createLinearGradient(
        toScreenX(0.284),
        toScreenY(0.17),
        toScreenX(0.42),
        toScreenY(0.58)
      );
      goldShaft.addColorStop(0.0, `rgba(255, 220, 152, ${(goldenHourF * 0.13 * beamBreath).toFixed(3)})`);
      goldShaft.addColorStop(0.5, `rgba(248, 186, 102, ${(goldenHourF * 0.06 * beamBreath).toFixed(3)})`);
      goldShaft.addColorStop(1.0, 'rgba(232, 148, 62, 0)');
      ctx.fillStyle = goldShaft;
      ctx.beginPath();
      ctx.moveTo(toScreenX(0.281), toScreenY(0.125));
      ctx.lineTo(toScreenX(0.292), toScreenY(0.128));
      ctx.lineTo(toScreenX(0.43), toScreenY(0.555));
      ctx.lineTo(toScreenX(0.355), toScreenY(0.585));
      ctx.lineTo(toScreenX(0.288), toScreenY(0.408));
      ctx.closePath();
      ctx.fill();

      const wallR = 320 * imgScale;
      ctx.globalAlpha = clamp01(goldenHourF * 0.22);
      ctx.drawImage(
        warmSprite,
        toScreenX(0.84) - wallR * 0.9,
        toScreenY(0.32) - wallR * 0.85,
        wallR * 1.85,
        wallR * 1.7
      );
    }
    // Subtle swaying exterior tree-leaf shadows drifting lazily across the window light shaft
    const reducedMotion = prefersReducedMotion();
    const leafShadowVis = clamp01(Math.max(dayClear, goldenHourF * 1.15) * (1 - nightF) * (1 - wetColdF * 0.65));
    if (leafShadowVis > 0.06) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(toScreenX(0.281), toScreenY(0.125));
      ctx.lineTo(toScreenX(0.292), toScreenY(0.128));
      ctx.lineTo(toScreenX(0.428), toScreenY(0.552));
      ctx.lineTo(toScreenX(0.352), toScreenY(0.582));
      ctx.lineTo(toScreenX(0.288), toScreenY(0.408));
      ctx.closePath();
      ctx.clip();

      ctx.globalCompositeOperation = 'multiply';
      const leafPatches = [
        { nx: 0.322, ny: 0.255, rx: 28, ry: 11, rot: -0.52, spd: 0.34, ph: 0.4, a: 0.075 },
        { nx: 0.348, ny: 0.365, rx: 34, ry: 13, rot: -0.44, spd: 0.27, ph: 2.1, a: 0.068 },
        { nx: 0.376, ny: 0.472, rx: 38, ry: 14, rot: -0.38, spd: 0.23, ph: 3.9, a: 0.058 },
      ];
      for (let i = 0; i < leafPatches.length; i++) {
        const lp = leafPatches[i];
        const swayX = reducedMotion
          ? 0
          : (Math.sin(windTime * lp.spd + lp.ph) * 8.5 + Math.cos(windTime * lp.spd * 1.65 + lp.ph) * 3.2) * imgScale;
        const swayY = reducedMotion ? 0 : Math.cos(windTime * lp.spd * 0.8 + lp.ph) * 4.0 * imgScale;
        const px = toScreenX(lp.nx) + swayX;
        const py = toScreenY(lp.ny) + swayY;
        const rad = lp.rx * imgScale;
        const sg = ctx.createRadialGradient(px, py, rad * 0.08, px, py, rad);
        const alpha = clamp01(lp.a * leafShadowVis);
        sg.addColorStop(0, `rgba(28, 24, 20, ${alpha.toFixed(3)})`);
        sg.addColorStop(0.6, `rgba(38, 32, 26, ${(alpha * 0.45).toFixed(3)})`);
        sg.addColorStop(1, 'rgba(38, 32, 26, 0)');
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(lp.rot + (reducedMotion ? 0 : Math.sin(windTime * lp.spd * 0.9 + lp.ph) * 0.06));
        ctx.scale(1, lp.ry / lp.rx);
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    if (wetColdF > 0.04 && nightF < 0.65) {
      const stormSprite = getD3DStormGlow();
      ctx.globalCompositeOperation = 'screen';
      const r = 130 * imgScale;
      ctx.globalAlpha = clamp01(wetColdF * 0.09 * (1 - nightF));
      ctx.drawImage(stormSprite, winCX - r * 0.7, winCY - r * 0.7, r * 1.5, r * 1.5);
    }
    ctx.restore();
  }

  // 3. DEEP NIGHT ROOM ARCHITECTURAL DARKENING PASS 1 (pulls bright daytime stone walls, window sill, ceiling & floor into cold charcoal-indigo night!)
  if (nightF > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgba(18, 28, 52, ${(nightF * lerp(0.76, 0.64, roomLightFactor)).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // Extra cooling shadow on the bright daytime right-wall daylight patch & upper stone vault
    ctx.save();
    const topDark = ctx.createLinearGradient(0, 0, 0, H);
    topDark.addColorStop(0.0, `rgba(4, 7, 16, ${(nightF * lerp(0.64, 0.44, roomLightFactor)).toFixed(3)})`);
    topDark.addColorStop(0.36, `rgba(6, 10, 22, ${(nightF * lerp(0.36, 0.20, roomLightFactor)).toFixed(3)})`);
    topDark.addColorStop(0.74, `rgba(5, 9, 20, ${(nightF * lerp(0.32, 0.16, roomLightFactor)).toFixed(3)})`);
    topDark.addColorStop(1.0, `rgba(3, 6, 14, ${(nightF * lerp(0.52, 0.32, roomLightFactor)).toFixed(3)})`);
    ctx.fillStyle = topDark;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // 3b. RARE NATURE MOMENT (every 3.5–6 min, Daytime ONLY): Slow window cloud shadow dimming
  //     ambient daylight by 6–10% strictly BEFORE hearth fire & beeswax candle glow!
  const cloudShadowIntensity = stepAndDrawDergahDaytimeCloudShadow(
    ctx,
    W,
    H,
    windTime,
    nightF,
    wetColdF,
    prefersReducedMotion()
  );

  // 4. PHOTOREALISTIC 1:1 MELTING BEESWAX CANDLE SEATED IN BRASS HOLDER (pixel-verified /dergah-3d-bg.jpg)
  const candleSample = sampleCandleFlicker(
    {
      remainingRatio: candleRem,
      flameLit: candleLitF,
      emberGlow: candleState.emberGlow,
      smokeAge: candleState.smokeAge,
    },
    windTime
  );
  const candleFlick =
    (0.89 +
      0.055 * Math.sin(windTime * (isCalmPaused ? 3.1 : 4.7) + 0.5) +
      0.04 * Math.sin(windTime * (isCalmPaused ? 5.8 : 9.1) + 1.9) +
      0.02 * Math.sin(windTime * 14.8)) *
    sessionCalm *
    pauseDim *
    candleLitF;

  const socketX = toScreenX(0.5631);
  const socketY = toScreenY(0.5962);
  const candleW = drawW * 0.0108;
  const maxCandleH = drawH * 0.112;
  const tiltRad = 0.006;
  const estCandleH = lerp(Math.max(candleW * 0.52, maxCandleH * 0.15), maxCandleH, candleRem);
  const estFlameY = socketY - (estCandleH + candleW * 1.05);
  const estFlameX = socketX + (estCandleH + candleW * 1.05) * Math.sin(tiltRad);

  // 4a. Breathing warm stone-wall/hearth halo BEHIND the candle, descending smoothly with flame height
  //     Subtle +8% perceptual warmth lift when a daytime cloud softens ambient daylight
  drawPhotoCandleWallHalo({
    ctx,
    flameX: estFlameX,
    flameY: estFlameY,
    radius: drawH * 0.16,
    candleFlick: Math.max(0.01, candleFlick * (1 + cloudShadowIntensity * 0.08)),
    flameLit: candleLitF,
    nightF,
    stubFactor: clamp01(0.4 + candleRem * 0.6),
    windTime,
  });

  // 4b. Unified seated beeswax candle + melted collar + volumetric drips + 3-layer flame + brass rim glints
  const { flameX, flameY } = drawPhotoSeatedBeeswaxCandle({
    ctx,
    socketX,
    socketY,
    candleW,
    socketRX: drawW * 0.0054,
    socketRY: drawH * 0.0026,
    flangeRX: drawW * 0.0104,
    flangeRY: drawH * 0.0046,
    tiltRad,
    maxCandleH,
    minHeightFrac: 0.15,
    remainingRatio: candleRem,
    flameLit: candleLitF,
    emberGlow: candleState.emberGlow,
    smokeAge: candleState.smokeAge,
    isCalmPaused,
    candleFlick: Math.max(0.01, candleFlick),
    swayNorm: candleSample.sway,
    windTime,
    nightF,
    brassRim: {
      flangeX: toScreenX(0.5627),
      flangeY: toScreenY(0.5952),
      flangeRX: drawW * 0.0104,
      flangeRY: drawH * 0.0046,
      neckX: toScreenX(0.5629),
      neckY: toScreenY(0.6144),
      bulgeX: toScreenX(0.5629),
      bulgeY: toScreenY(0.6422),
      saucerX: toScreenX(0.5629),
      saucerY: toScreenY(0.6845),
      saucerRX: drawW * 0.0185,
      saucerRY: drawH * 0.0082,
    },
  });

  // 5. LAYERED PHOTO-INTEGRATED DERGÂH HEARTH FIRE (Ember bed, 4 organic flames, log rim light, heat shimmer, 3 arch-confined sparks)
  const hearthFlicker = drawPhotoDergahHearthFire({
    ctx,
    cx: toScreenX(0.515),
    floorY: toScreenY(0.582),
    archTopY: toScreenY(0.456),
    boxW: drawW * 0.094,
    windTime,
    nightF,
    isCalmPaused,
    isSleeping,
  });

  // 6. SEATED DERVISH AT THE RAHLE (/dervis-oturan.png) — 100% GROUNDED & PLANTED (ZERO FLOATING/SWAY)
  const dervishImg = getCachedImage('/dervis-oturan.png');
  const dervishX = toScreenX(0.470);
  const anchorY = toScreenY(1.03);
  const visualH = drawH * 0.50;
  if (dervishImg) {
    const pngSize = visualH / 0.84;

    // Soft dark grounded contact shadow beneath the seated robe & floor cushion
    const shadowSprite = getD3DContactShadow();
    ctx.save();
    ctx.globalAlpha = 0.78;
    const shW = pngSize * 0.94;
    const shH = pngSize * 0.24;
    ctx.drawImage(
      shadowSprite,
      dervishX - shW * 0.5,
      anchorY - shH * 0.58,
      shW,
      shH
    );
    ctx.restore();

    // Planted firmly on the cushion/kilim — zero vertical breathing, scaleY, or tilt sway
    ctx.save();
    ctx.translate(dervishX, anchorY);
    ctx.drawImage(
      dervishImg,
      -0.50 * pngSize,
      -0.938 * pngSize,
      pngSize,
      pngSize
    );
    ctx.restore();
  }

  // 7. UNIFIED NIGHT ATMOSPHERE PASS 2 (integrates dervish, floor, walls, ceiling & far corners into deep charcoal-indigo night!)
  if (nightF > 0.02) {
    // 7a. Cold indigo-charcoal multiply pass over full scene (dervish & room sit naturally in the same darkness)
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgba(22, 34, 62, ${(nightF * lerp(0.66, 0.44, roomLightFactor)).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // 7b. Deep charcoal-navy ambient gloom veil (darkens strongly when fire/candle are off!)
    ctx.save();
    ctx.fillStyle = `rgba(4, 7, 16, ${(nightF * lerp(0.48, 0.20, roomLightFactor)).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);

    // 7c. Deep outer-corner & high-vault darkness radial vignette (sinks ceiling, far left/right walls & corners into shadow)
    const vigCX = toScreenX(0.51);
    const vigCY = toScreenY(0.58);
    const vigR = Math.max(W, H) * 0.78;
    const cornerGrad = ctx.createRadialGradient(vigCX, vigCY, vigR * 0.16, vigCX, vigCY, vigR);
    cornerGrad.addColorStop(0.0, 'rgba(3, 5, 12, 0)');
    cornerGrad.addColorStop(0.48, `rgba(4, 7, 16, ${(nightF * lerp(0.36, 0.22, roomLightFactor)).toFixed(3)})`);
    cornerGrad.addColorStop(1.0, `rgba(2, 4, 11, ${(nightF * lerp(0.84, 0.68, roomLightFactor)).toFixed(3)})`);
    ctx.fillStyle = cornerGrad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // 8. LUMINOUS LIGHT POOLS ON TOP OF NIGHT DARKNESS (Subtle moonlight shaft + Hearth stone/copper/rahle glints + Candle pools!)
  // 8a. Very subtle cool moonlight shaft sifting gently from left stone window at night (zero pale wall haze)
  if (nightF > 0.05) {
    const moonSprite = getD3DMoonGlow();
    const moonBreath = 0.93 + 0.07 * Math.sin(windTime * 0.38);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const r = 120 * imgScale;
    ctx.globalAlpha = clamp01(nightF * 0.1 * (1 - wetColdF * 0.62) * moonBreath);
    ctx.drawImage(
      moonSprite,
      toScreenX(0.292) - r * 0.55,
      toScreenY(0.275) - r * 0.55,
      r * 1.35,
      r * 1.45
    );
    const moonShaft = ctx.createLinearGradient(
      toScreenX(0.283),
      toScreenY(0.15),
      toScreenX(0.405),
      toScreenY(0.55)
    );
    const mA = nightF * (1 - wetColdF * 0.65) * moonBreath;
    moonShaft.addColorStop(0.0, `rgba(176, 204, 250, ${(mA * 0.09).toFixed(3)})`);
    moonShaft.addColorStop(0.52, `rgba(140, 174, 232, ${(mA * 0.04).toFixed(3)})`);
    moonShaft.addColorStop(1.0, 'rgba(98, 132, 200, 0)');
    ctx.fillStyle = moonShaft;
    ctx.beginPath();
    ctx.moveTo(toScreenX(0.281), toScreenY(0.125));
    ctx.lineTo(toScreenX(0.292), toScreenY(0.128));
    ctx.lineTo(toScreenX(0.415), toScreenY(0.54));
    ctx.lineTo(toScreenX(0.348), toScreenY(0.568));
    ctx.lineTo(toScreenX(0.288), toScreenY(0.408));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 8a-i. Audio-reactive Dergâh window glass rain condensation & 6–14 slow droplets
  //       Drawn strictly inside pixel-locked glass panes ABOVE night darkening so droplets
  //       softly catch daylight in Day Mode and candle/moonlight in Night Mode!
  stepAndDrawDergahWindowGlassRain({
    ctx,
    traceWindowGlassPanes,
    winGlassL,
    winGlassR,
    glassPanes,
    toScreenX,
    toScreenY,
    imgScale,
    nightF,
    candleFlick,
  });

  // 8a-ii. Synchronized warm hearth firelight glints on stone arch rim, copper vessels & rahle/book edge
  //        Audio-reactive: fireLevel sets serene baseline, live crackle peaks add +6..18% warm spread/glow!
  {
    const audioReact = stepAudioReactivity();
    const fireReactMul = audioReact.activeVenue === 'dergah_hucresi' ? audioReact.fireLightMul : 1;
    const fireSpreadMul =
      1 + (audioReact.activeVenue === 'dergah_hucresi' ? audioReact.fireSurge * 0.45 : 0);
    const warmSprite = getD3DWarmGlow();
    const fireGlowBoost = (0.82 + 0.36 * nightF) * hearthFlicker * fireReactMul;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // Tight warm hearth mouth reflection & arch highlight
    const archR = 115 * imgScale * fireSpreadMul;
    ctx.globalAlpha = clamp01(0.18 * fireGlowBoost);
    ctx.drawImage(
      warmSprite,
      toScreenX(0.515) - archR,
      toScreenY(0.518) - archR * 0.9,
      archR * 2,
      archR * 1.85
    );

    // Unified Night Mode luminous amber flame heart & feathered wall/room firelight splash
    // Drawn ABOVE Night Pass 2 so cleaned ember-only /dergah-3d-bg.jpg glows naturally in Night Mode
    if (nightF > 0.02) {
      const coreSprite = getD3DCandleCore();
      const hearthCoreR = 54 * imgScale * fireSpreadMul;
      ctx.globalAlpha = clamp01(nightF * 0.42 * hearthFlicker * fireReactMul);
      ctx.drawImage(
        coreSprite,
        toScreenX(0.515) - hearthCoreR,
        toScreenY(0.552) - hearthCoreR * 0.88,
        hearthCoreR * 2,
        hearthCoreR * 1.72
      );

      // Soft feathered amber wall & stone-room splash radiating outward from the hearth mouth
      const roomSplashR = 265 * imgScale * fireSpreadMul;
      ctx.globalAlpha = clamp01(nightF * 0.22 * hearthFlicker * fireReactMul);
      ctx.drawImage(
        warmSprite,
        toScreenX(0.515) - roomSplashR,
        toScreenY(0.545) - roomSplashR * 0.82,
        roomSplashR * 2,
        roomSplashR * 1.64
      );
    }

    // Subtle warm specular pulse on lower-left copper pitcher & hearth brassware
    const copperR = 62 * imgScale * fireSpreadMul;
    ctx.globalAlpha = clamp01(0.11 * fireGlowBoost);
    ctx.drawImage(
      warmSprite,
      toScreenX(0.412) - copperR,
      toScreenY(0.618) - copperR * 0.85,
      copperR * 2,
      copperR * 1.7
    );

    // Gentle warm fire/candle breath along rahle & open manuscript edge
    const rahleR = 110 * imgScale * fireSpreadMul;
    ctx.globalAlpha = clamp01((0.075 * fireGlowBoost) + (0.045 * candleFlick));
    ctx.drawImage(
      warmSprite,
      toScreenX(0.505) - rahleR,
      toScreenY(0.755) - rahleR * 0.62,
      rahleR * 2,
      rahleR * 1.24
    );

    // Broad feathered room warmth surge strictly driven by live hearth crackles (never flashes white)
    if (audioReact.activeVenue === 'dergah_hucresi' && audioReact.fireSurge > 0.008) {
      const surgeR = 230 * imgScale * fireSpreadMul;
      ctx.globalAlpha = clamp01(audioReact.fireSurge * (0.28 + nightF * 0.24));
      ctx.drawImage(
        warmSprite,
        toScreenX(0.51) - surgeR,
        toScreenY(0.55) - surgeR * 0.82,
        surgeR * 2,
        surgeR * 1.65
      );
    }
    ctx.restore();
  }

  // 8b. Warm Melting Candle Light Pools bathing rahle, book, brass stem & nearby stone
  if (candleLitF > 0.02) {
    const coreSprite = getD3DCandleCore();
    const warmSprite = getD3DWarmGlow();
    const flameBoost = (isCalmPaused ? 0.78 : 1.0) * candleLitF;
    const stubFade = clamp01(0.35 + candleRem * 0.65);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const innerR = (30 + 4 * Math.sin(windTime * 5.6)) * imgScale * flameBoost * (0.88 + 0.12 * stubFade);
    ctx.globalAlpha = clamp01(0.54 * candleFlick * (1 + nightF * 0.28));
    ctx.drawImage(coreSprite, flameX - innerR, flameY - innerR * 1.08, innerR * 2, innerR * 2.15);

    ctx.globalCompositeOperation = 'screen';
    const midR = (135 + 12 * Math.sin(windTime * 4.2 + 0.4)) * imgScale * (0.84 + 0.16 * stubFade);
    ctx.globalAlpha = clamp01(0.46 * candleFlick * (1 + nightF * 0.46));
    ctx.drawImage(warmSprite, flameX - midR, flameY - midR, midR * 2, midR * 2);

    const wideR = 250 * imgScale * (0.84 + 0.16 * stubFade);
    ctx.globalAlpha = clamp01(0.20 * candleFlick * (1 + nightF * 0.42));
    ctx.drawImage(warmSprite, flameX - wideR, flameY + 18 * imgScale - wideR, wideR * 2, wideR * 2);
    ctx.restore();
  }

  // 8c. Subtle warm candlelight rim glow kissing the dervish's right shoulder & cap edge
  if (dervishImg) {
    const warmSprite = getD3DWarmGlow();
    const combinedWarm = clamp01(candleFlick * 0.68);
    if (combinedWarm > 0.04) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const shR = visualH * 0.34;
      const shoulderX = dervishX + visualH * 0.22;
      const shoulderY = anchorY - visualH * 0.60;
      ctx.globalAlpha = clamp01(
        (0.08 + 0.16 * combinedWarm) * (1 + nightF * 0.38) * pauseDim
      );
      ctx.drawImage(warmSprite, shoulderX - shR, shoulderY - shR, shR * 2, shR * 2);

      const capR = visualH * 0.18;
      ctx.globalAlpha = clamp01((0.06 + 0.12 * combinedWarm) * (1 + nightF * 0.34) * pauseDim);
      ctx.drawImage(
        warmSprite,
        dervishX + visualH * 0.09 - capR,
        anchorY - visualH * 0.84 - capR,
        capR * 2,
        capR * 2
      );
      ctx.restore();
    }
  }

  // 9. Soft-blurred floating dust motes & warm vignette are handled by the GPU atmospheric overlay


  // 10. Subtle serenity vignette when paused/resting
  if (isCalmPaused) {
    const vig = getD3DPauseVignette();
    ctx.save();
    ctx.globalAlpha = isSleeping ? 0.38 : 0.14;
    ctx.drawImage(vig, 0, 0, W, H);
    ctx.restore();
  }

  ctx.restore();
}

export function renderDergahCellSanctuary(
  p: SanctuaryRenderParams,
  _drawLeaningStaff: (
    ctx: CanvasRenderingContext2D,
    baseX: number,
    baseY: number,
    topX: number,
    topY: number,
    dH: number,
    fireGlow: number,
    palette: AtmospherePalette
  ) => void
): void {
  const dergahBgImg = getCachedImage(DERGAH_3D_BG_URL);
  if (dergahBgImg) {
    renderDergah3DPhotoScene(p, dergahBgImg);
  }
}
