import { COL_INZIVASI_BG_URL, getCachedImage } from './imageCache';
import {
  DesertPerchingBirdController,
  DesertSandLizardController,
  DesertSkyBirdsController,
  DuneSandPlumeController,
} from './desertNatureEvents';
import {
  setDesertCaravanAudioState,
  setDesertEventWindBoost,
  stepDesertWindBus,
} from './desertWindBus';
import {
  prefersReducedMotion,
  sampleCalmBreathingEnvelope,
} from './natureLifeRenderer';
import {
  createRareTimedEventState,
  stepRareTimedEvent,
} from './rareNatureEventBus';
import { SanctuaryRenderParams } from './sanctuaryRenderer';
import { readAudioReactivity, stepAudioReactivity } from '../utils/audioReactivity';
import {
  computeCoverStageRect,
  computePanoramicCoverStageRect,
  drawCroppedCoverImage,
  publishDesertDebugState,
  resolveDesertFocalPoint,
  VisibleBounds,
} from './sceneStageMath';
import { isMobileOrNativePlatform } from '../utils/nativeBridge';

const desertHeatMirageEvent = createRareTimedEventState(150, 270);
let cachedMirageOffscreen: HTMLCanvasElement | null = null;
let cachedMirageFeatherMask: HTMLCanvasElement | null = null;

function ensureMirageOffscreenCanvases(): {
  work: HTMLCanvasElement;
  mask: HTMLCanvasElement;
} | null {
  if (typeof document === 'undefined') return null;
  const W = 280;
  const H = 56;
  if (!cachedMirageOffscreen) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    cachedMirageOffscreen = c;
  }
  if (!cachedMirageFeatherMask) {
    const m = document.createElement('canvas');
    m.width = W;
    m.height = H;
    const g = m.getContext('2d');
    if (g) {
      // Wide smooth 4-edge elliptical feather fading cleanly to alpha=0 everywhere at border
      g.save();
      g.translate(W * 0.5, H * 0.52);
      g.scale(1, H / W);
      const rg = g.createRadialGradient(0, 0, W * 0.14, 0, 0, W * 0.49);
      rg.addColorStop(0.0, 'rgba(255, 255, 255, 1)');
      rg.addColorStop(0.45, 'rgba(255, 255, 255, 0.85)');
      rg.addColorStop(0.76, 'rgba(255, 255, 255, 0.28)');
      rg.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
      g.fillStyle = rg;
      g.beginPath();
      g.arc(0, 0, W * 0.5, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    cachedMirageFeatherMask = m;
  }
  return { work: cachedMirageOffscreen, mask: cachedMirageFeatherMask };
}

/**
 * Rare 2.5–4.5 min subtle sunlit desert heat-shimmer mirage strictly along the thin
 * horizontal strip just above the middle & right sunlit sand-dune horizon.
 * - Drawn BEFORE the camel caravan, dark left tent, dervish & campfire so foreground
 *   elements and caravan silhouettes stay 100% razor-sharp!
 * - Wide feathered alpha=0 boundary on all 4 edges (zero sharp rectangular box).
 */
function drawSunlitHorizonHeatMirage(
  ctx: CanvasRenderingContext2D,
  bgImg: HTMLImageElement,
  natW: number,
  natH: number,
  toScreenX: (nx: number) => number,
  toScreenY: (ny: number) => number,
  drawW: number,
  drawH: number,
  visibleBounds: VisibleBounds,
  dt: number,
  windTime: number,
  nightF: number,
  sunsetF: number,
  reducedMotion: boolean
): void {
  const prog = stepRareTimedEvent({
    scene: 'col_inzivasi',
    state: desertHeatMirageEvent,
    dt,
    minIntervalSec: 150,
    maxIntervalSec: 270,
    minDurationSec: 12,
    maxDurationSec: 18,
    canTriggerNaturally: nightF < 0.32,
    canTriggerManually: nightF < 0.72,
    cancelIf: nightF > 0.75,
  });

  if (prog < 0) return;

  // Smooth fade-in (0..22%), organic breathing hold, smooth fade-out (72..100%)
  const fadeIn = smoothstep(0.0, 0.22, prog);
  const fadeOut = 1 - smoothstep(0.72, 1.0, prog);
  const shimmerBreath = 0.84 + 0.16 * Math.sin(windTime * 1.15 + desertHeatMirageEvent.seed);
  const dayFactor = clamp01(1 - nightF * 1.35);
  const env = fadeIn * fadeOut * shimmerBreath * Math.max(desertHeatMirageEvent.wasManual ? 0.35 : 0, dayFactor);
  if (env <= 0.01) return;

  // Strictly right of dark left tent (nx >= 0.37) & clamped cleanly inside visibleBounds
  const leftNX = Math.max(0.37, visibleBounds.visibleMinX + 0.02);
  const rightNX = Math.min(0.975, visibleBounds.visibleMaxX - 0.01);
  const spanNX = rightNX - leftNX;
  if (spanNX < 0.12) return;

  const midNX = (leftNX + rightNX) * 0.5;
  const horizonNY = sampleDesertHorizonNY(midNX);
  const topNY = horizonNY - 0.032;
  const bandNH = 0.044;

  const destX = toScreenX(leftNX);
  const destY = toScreenY(topNY);
  const destW = spanNX * drawW;
  const destH = bandNH * drawH;

  // 1. Subtle photo-sampled horizontal thermal refraction waves on feathered offscreen buffer
  const off = ensureMirageOffscreenCanvases();
  if (off && !reducedMotion) {
    const wctx = off.work.getContext('2d');
    if (wctx) {
      const ow = off.work.width;
      const oh = off.work.height;
      wctx.clearRect(0, 0, ow, oh);
      wctx.globalCompositeOperation = 'source-over';
      wctx.imageSmoothingEnabled = true;

      const srcX = leftNX * natW;
      const srcY = topNY * natH;
      const srcW = spanNX * natW;
      const srcH = bandNH * natH;

      const stripCount = 14;
      const stripDestH = oh / stripCount;
      const stripSrcH = srcH / stripCount;
      const seed = desertHeatMirageEvent.seed;

      for (let i = 0; i < stripCount; i++) {
        const v = (i + 0.5) / stripCount;
        // Peak thermal convection wave hugs right above the sand-dune ridge (v ~ 0.65)
        const ridgeWeight = Math.exp(-Math.pow((v - 0.64) / 0.34, 2));
        const waveX =
          (Math.sin(windTime * 3.1 + i * 0.92 + seed) * 0.62 +
            Math.cos(windTime * 4.7 - i * 1.35 + seed * 0.5) * 0.38) *
          1.75 *
          ridgeWeight;
        const waveY = Math.sin(windTime * 2.4 + i * 1.18 + seed * 1.3) * 0.55 * ridgeWeight;

        wctx.drawImage(
          bgImg,
          srcX,
          Math.max(0, srcY + i * stripSrcH),
          srcW,
          stripSrcH + 1.2,
          waveX,
          i * stripDestH + waveY,
          ow,
          stripDestH + 1.2
        );
      }

      // Apply wide 4-edge elliptical feather so ALL borders smoothly dissolve to alpha=0
      wctx.globalCompositeOperation = 'destination-in';
      wctx.drawImage(off.mask, 0, 0, ow, oh);
      wctx.globalCompositeOperation = 'source-over';

      ctx.save();
      ctx.globalAlpha = clamp01(0.32 * env);
      ctx.drawImage(off.work, destX, destY, destW, destH);
      ctx.restore();
    }
  }

  // 2. Whisper-soft sunlit air-layer mirage sheen hugging the distant dune crest
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const rC = Math.round(lerp(255, 255, sunsetF));
  const gC = Math.round(lerp(244, 218, sunsetF));
  const bC = Math.round(lerp(216, 168, sunsetF));
  const driftPhase = reducedMotion ? 0 : Math.sin(windTime * 1.8 + desertHeatMirageEvent.seed) * destW * 0.04;
  const mirageCx = destX + destW * 0.52 + driftPhase;
  const mirageCy = toScreenY(horizonNY - 0.005);
  const mRx = destW * 0.46;
  const mRy = Math.max(4, destH * 0.36);

  ctx.translate(mirageCx, mirageCy);
  ctx.scale(1, mRy / Math.max(1, mRx));
  const mg = ctx.createRadialGradient(0, 0, mRx * 0.06, 0, 0, mRx);
  const sheenA = (reducedMotion ? 0.055 : 0.078) * env;
  mg.addColorStop(0.0, `rgba(${rC}, ${gC}, ${bC}, ${sheenA.toFixed(3)})`);
  mg.addColorStop(0.52, `rgba(${rC}, ${gC}, ${bC}, ${(sheenA * 0.42).toFixed(3)})`);
  mg.addColorStop(1.0, `rgba(${rC}, ${gC}, ${bC}, 0)`);
  ctx.fillStyle = mg;
  ctx.beginPath();
  ctx.arc(0, 0, mRx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// ============================================================================
// ÇÖL İNZİVASI — LIVING PHOTOREALISTIC 2.5D DESERT RETREAT RENDERER
// - Background: `${import.meta.env.BASE_URL}scenes/col-inzivasi.webp` (2688×1512)
//   drawn inside a single locked `(imgX, imgY, drawW, drawH)` coordinate system
//   so every animated layer aligns pixel-perfectly on desktop & mobile portrait.
// - Live 22-particle daylight campfire (warm amber/orange/gold flames, pulsing
//   stone/tent flicker light, sparks every 0.5–1.5s, visible gray-white daytime
//   smoke bending left, and localized rising heat shimmer above the flames).
// - Shared desert wind engine (`baseWind = 0.25`, 8–14s gusts `0.25 -> 1.0 -> 0.25`):
//   * Ground-skimming right-to-left golden-beige sand ribbons & sunlit sand glints
//   * Soft-masked photo burlap tent fabric wave (poles & stones 100% fixed!)
//   * Wind-synced open book top page flutter & subtle turban sash tail breeze
// - Grounded 100% stationary floor/tent/rug/lower body + subtle 6s soft-masked
//   upper-back/shoulder breathing on the seated dervish.
// - Zero-slip Horizon Camel Caravan (Walk -> Kneel/Rest -> Stand Up & Walk,
//   progress 0 -> 1, 93–100% perspective fade-out, instant pause freeze).
// - Timer-independent Desert Nature Events: dune-crest sand plumes (20–40s),
//   soaring hawk / distant birds (30–60s, cloudless sky), perching sand bird
//   (50–90s), and camouflaged sand lizard (70–130s, stop/freeze/dart).
// - Subtle horizon mirage + afternoon (ikindi) light maturation (progress 0 -> 1).
// - Single rAF loop, zero ctx.filter = 'blur', honors prefers-reduced-motion.
// ============================================================================

interface FlameParticle {
  age: number;
  maxAge: number;
  baseOx: number; // normalized X offset buried inside the charred wood cavity
  baseOy: number; // normalized Y offset buried inside the charred wood cavity
  riseHeight: number; // total tongue height relative to drawH
  widthFrac: number; // slender flame width relative to drawH (NEVER drawW!)
  curlFreq: number;
  curlAmp: number;
  phase: number;
  pinchPhase: number;
  forkBias: number;
  tempBias: number;
  leanMul: number;
  tier: 'core' | 'mid' | 'tip';
}

interface SparkParticle {
  active: boolean;
  age: number;
  maxAge: number;
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
}

interface SmokePuff {
  age: number;
  maxAge: number;
  baseOx: number;
  riseSpeed: number;
  startSize: number;
  endSize: number;
  curlPhase: number;
  leanMul: number;
  alphaMul: number;
}

interface SandVeilWisp {
  startNX: number;
  travelNX: number;
  ny: number;
  wFrac: number;
  hFrac: number;
  delayFrac: number; // staggered entry within the 3–5s wave
  spanFrac: number;
  peakAlpha: number; // strictly 0.08–0.18
  phase: number;
  archAmp: number;
}


interface DesertState {
  initialized: boolean;
  lastWindTime: number;
  rngSeed: number;
  // Caravan state
  walkBlend: number;
  caravanGaitPhase: number;
  lastLeadScreenX: number;
  lastSessionProgress: number;
  camelKneels: number[];
  guideKneel: number;
  dustAlpha: number;
  // Live campfire particle pools (pre-allocated, zero GC!)
  flames: FlameParticle[];
  sparks: SparkParticle[];
  sparkCooldown: number;
  smokePuffs: SmokePuff[];
  fireEnergy: number;
  // Intermittent natural desert breeze catching the open book page
  bookGustActive: boolean;
  bookGustCooldown: number;
  bookGustAge: number;
  bookGustDuration: number;
  bookGustStrength: number;
  bookGustMode: number;
  bookGustPhase: number;
  // Rare, calm 12–18s ground-level diffuse sand-veil whisper (strictly open sunlit sand)
  sandWaveActive: boolean;
  sandWaveCooldown: number;
  sandWaveAge: number;
  sandWaveDuration: number;
  sandVeils: SandVeilWisp[];
}

const desertState: DesertState = {
  initialized: false,
  lastWindTime: -1,
  rngSeed: 0x4d92a6f1,
  walkBlend: 0,
  caravanGaitPhase: 0,
  lastLeadScreenX: -1,
  lastSessionProgress: -1,
  camelKneels: [0, 0, 0, 0, 0],
  guideKneel: 0,
  dustAlpha: 0,
  flames: [],
  sparks: [],
  sparkCooldown: 0.45,
  smokePuffs: [],
  fireEnergy: 1.0,
  bookGustActive: false,
  bookGustCooldown: 2.2, // First natural wind-catch arrives gently ~2.2s in, then every 5.5–12s
  bookGustAge: 0,
  bookGustDuration: 3.1,
  bookGustStrength: 0.92,
  bookGustMode: 1,
  bookGustPhase: 0,
  sandWaveActive: false,
  sandWaveCooldown: 6.5, // First gentle whisper arrives calmly after ~6.5s, then every 12–18s
  sandWaveAge: 0,
  sandWaveDuration: 4.0,
  sandVeils: [],
};

// Timer-independent desert nature event controllers
const dunePlumeCtrl = new DuneSandPlumeController();
const skyBirdsCtrl = new DesertSkyBirdsController();
const perchBirdCtrl = new DesertPerchingBirdController();
const sandLizardCtrl = new DesertSandLizardController();

function nextRand(): number {
  desertState.rngSeed = (desertState.rngSeed * 1664525 + 1013904223) >>> 0;
  return desertState.rngSeed / 4294967296;
}

function randRange(lo: number, hi: number): number {
  return lo + nextRand() * (hi - lo);
}

// Cached offscreen radial sprites (ZERO ctx.filter = 'blur')
let cachedEmberGlow: HTMLCanvasElement | null = null;
let cachedFireGlow: HTMLCanvasElement | null = null;
let cachedSparkSprite: HTMLCanvasElement | null = null;
let cachedMirageBand: HTMLCanvasElement | null = null;
let cachedHoofDustSprite: HTMLCanvasElement | null = null;
let cachedSmokeBodySprite: HTMLCanvasElement | null = null;
let cachedSmokeRimSprite: HTMLCanvasElement | null = null;
let cachedSandVeilSprite: HTMLCanvasElement | null = null;
let cachedPauseVig: HTMLCanvasElement | null = null;

// Cached photo-derived foreground & soft-masked fabric patches from col-inzivasi.webp
let cachedSourceImg: HTMLImageElement | null = null;
let cachedDervishHorizonMask: HTMLCanvasElement | null = null;
let cachedUpperBackBreathPatch: HTMLCanvasElement | null = null;
let cachedTentSideWallPatch: HTMLCanvasElement | null = null;
let cachedTentLeftCurtainPatch: HTMLCanvasElement | null = null;
let cachedTurbanTailPatch: HTMLCanvasElement | null = null;
let cachedRobeHemPatch: HTMLCanvasElement | null = null;
let cachedBookLeftPageTex: HTMLCanvasElement | null = null;
let cachedFireFrontLogsPatch: HTMLCanvasElement | null = null;
let cachedFireVolCanvas: HTMLCanvasElement | null = null;
let cachedFireVolCtx: CanvasRenderingContext2D | null = null;

// Pixel-verified normalized coordinates on 2688×1512 col-bg.jpg
// Campfire root sits deeply embedded inside the dark charred logs & stone ring hollow
const CAMPFIRE_CX = 0.3112;
const CAMPFIRE_BASE_Y = 0.635;
const CAMPFIRE_FLAME_CY = 0.604;
const FIRE_LOGS_BOX = { x: 0.280, y: 0.604, w: 0.064, h: 0.044 };

// Locked photo patch boxes (strictly anchored in photo normalized space)
const OCCLUDE_BOX = { x: 0.630, y: 0.246, w: 0.178, h: 0.278 };

// Pixel-verified seated dervish contour in public/col-bg.jpg (cap, turban, brow/beard,
// neck, hanging white turban sash & wool shoulders) for 100% opaque caravan occlusion.
const DERVISH_HORIZON_SILHOUETTE: ReadonlyArray<readonly [number, number]> = [
  [0.635, 0.520],
  [0.642, 0.495],
  [0.652, 0.472],
  [0.664, 0.456],
  [0.675, 0.445],
  [0.676, 0.430],
  [0.674, 0.415],
  [0.673, 0.400],
  [0.672, 0.386],
  [0.669, 0.374],
  [0.664, 0.360],
  [0.660, 0.345],
  [0.660, 0.326],
  [0.663, 0.308],
  [0.668, 0.292],
  [0.676, 0.281],
  [0.683, 0.268],
  [0.692, 0.257],
  [0.704, 0.252],
  [0.715, 0.257],
  [0.724, 0.268],
  [0.730, 0.282],
  [0.734, 0.298],
  [0.740, 0.314],
  [0.743, 0.330],
  [0.744, 0.348],
  [0.742, 0.362],
  [0.736, 0.374],
  [0.738, 0.388],
  [0.742, 0.402],
  [0.747, 0.416],
  [0.752, 0.428],
  [0.762, 0.436],
  [0.775, 0.448],
  [0.785, 0.465],
  [0.794, 0.488],
  [0.803, 0.520],
];
const BREATH_BOX = { x: 0.634, y: 0.448, w: 0.172, h: 0.236 };
const TENT_SIDE_BOX = { x: 0.168, y: 0.376, w: 0.098, h: 0.214 };
const TENT_LEFT_BOX = { x: 0.000, y: 0.388, w: 0.088, h: 0.262 };
const TURBAN_TAIL_BOX = { x: 0.716, y: 0.378, w: 0.068, h: 0.180 };
const ROBE_HEM_BOX = { x: 0.768, y: 0.562, w: 0.056, h: 0.198 };

// 22 tranquil desert night stars across the upper sky (only when Night climate is chosen)
const DESERT_NIGHT_STARS: ReadonlyArray<{ x: number; y: number; r: number; ph: number }> = [
  { x: 0.07, y: 0.07, r: 1.05, ph: 0.4 },
  { x: 0.14, y: 0.13, r: 0.9, ph: 1.8 },
  { x: 0.19, y: 0.06, r: 1.2, ph: 2.7 },
  { x: 0.25, y: 0.16, r: 0.85, ph: 0.9 },
  { x: 0.31, y: 0.09, r: 1.1, ph: 3.4 },
  { x: 0.37, y: 0.19, r: 0.95, ph: 1.2 },
  { x: 0.42, y: 0.05, r: 1.3, ph: 4.1 },
  { x: 0.47, y: 0.14, r: 0.85, ph: 2.2 },
  { x: 0.53, y: 0.08, r: 1.15, ph: 5.0 },
  { x: 0.58, y: 0.18, r: 0.9, ph: 0.7 },
  { x: 0.63, y: 0.06, r: 1.1, ph: 3.1 },
  { x: 0.74, y: 0.09, r: 1.25, ph: 1.9 },
  { x: 0.79, y: 0.16, r: 0.9, ph: 4.5 },
  { x: 0.84, y: 0.07, r: 1.15, ph: 2.6 },
  { x: 0.90, y: 0.13, r: 1.0, ph: 5.3 },
  { x: 0.95, y: 0.08, r: 0.9, ph: 1.1 },
  { x: 0.11, y: 0.22, r: 0.8, ph: 3.8 },
  { x: 0.28, y: 0.26, r: 0.85, ph: 2.4 },
  { x: 0.45, y: 0.24, r: 0.8, ph: 4.9 },
  { x: 0.55, y: 0.28, r: 0.85, ph: 1.5 },
  { x: 0.81, y: 0.24, r: 0.9, ph: 3.6 },
  { x: 0.92, y: 0.21, r: 0.85, ph: 0.3 },
];

// 5 camels behind the leading guide, staggered ~0.5s apart in gait & neck phase
const CARAVAN_CAMELS: ReadonlyArray<{
  trailUnits: number;
  sizeMult: number;
  hasPack: boolean;
  phaseOffset: number;
  idleSeed: number;
  kneelLag: number;
}> = [
  { trailUnits: 1.18, sizeMult: 1.02, hasPack: true, phaseOffset: 0.0, idleSeed: 1.1, kneelLag: 0.0 },
  { trailUnits: 2.46, sizeMult: 0.96, hasPack: true, phaseOffset: 1.58, idleSeed: 2.7, kneelLag: 0.22 },
  { trailUnits: 3.72, sizeMult: 1.0, hasPack: false, phaseOffset: 3.16, idleSeed: 4.3, kneelLag: 0.44 },
  { trailUnits: 5.02, sizeMult: 0.94, hasPack: true, phaseOffset: 4.74, idleSeed: 5.9, kneelLag: 0.66 },
  { trailUnits: 6.28, sizeMult: 0.98, hasPack: false, phaseOffset: 0.78, idleSeed: 7.4, kneelLag: 0.88 },
];

const CAMEL_STRIDE_AMP = 0.26;

function resetFlameParticle(fp: FlameParticle, randomizeAge: boolean): void {
  const r = nextRand();
  const tier: 'core' | 'mid' | 'tip' = r < 0.28 ? 'core' : r < 0.74 ? 'mid' : 'tip';
  fp.tier = tier;
  fp.maxAge =
    tier === 'core'
      ? randRange(0.28, 0.52)
      : tier === 'mid'
        ? randRange(0.42, 0.78)
        : randRange(0.30, 0.56);
  fp.age = randomizeAge ? nextRand() * fp.maxAge : 0;

  // Roots stay buried strictly inside the real dark crossed-log ember hollow (x ≈ 0.294..0.328)
  fp.baseOx =
    tier === 'core'
      ? randRange(-0.0085, 0.0085)
      : tier === 'mid'
        ? randRange(-0.0155, 0.0155)
        : randRange(-0.0115, 0.0115);
  fp.baseOy =
    tier === 'core'
      ? randRange(-0.004, 0.003)
      : tier === 'mid'
        ? randRange(-0.006, 0.004)
        : randRange(-0.022, -0.008);

  // Tapered organic woodfire ribbons (height & width in drawH units for true aspect fidelity)
  fp.riseHeight =
    tier === 'core'
      ? randRange(0.030, 0.052)
      : tier === 'mid'
        ? randRange(0.048, 0.082)
        : randRange(0.026, 0.050);
  fp.widthFrac =
    tier === 'core'
      ? randRange(0.010, 0.016)
      : tier === 'mid'
        ? randRange(0.0085, 0.0155)
        : randRange(0.0048, 0.0092);

  fp.curlFreq = randRange(7.2, 13.8);
  fp.curlAmp = randRange(0.0028, 0.0068);
  fp.phase = randRange(0, Math.PI * 2);
  fp.pinchPhase = randRange(0, Math.PI * 2);
  fp.forkBias = randRange(-0.006, 0.006);
  fp.tempBias = randRange(0, 1);
  fp.leanMul = randRange(0.75, 1.42);
}

function resetSmokePuff(sp: SmokePuff, randomizeAge: boolean): void {
  sp.maxAge = randRange(3.0, 5.0);
  sp.age = randomizeAge ? nextRand() * sp.maxAge : 0;
  sp.baseOx = randRange(-0.0055, 0.0055);
  sp.riseSpeed = randRange(0.024, 0.038);
  // Thin, wispy daylight smoke filaments (NEVER round white fog blobs over the tent)
  sp.startSize = randRange(0.006, 0.0105);
  sp.endSize = randRange(0.020, 0.034);
  sp.curlPhase = randRange(0, Math.PI * 2);
  sp.leanMul = randRange(0.76, 1.22);
  sp.alphaMul = randRange(0.64, 1.04);
}

function populateSandVeilWave(): void {
  // 5–6 staggered, diffuse golden-beige sand-veil puffs strictly over sunny open center/right sand
  // (NEVER over sky y<0.44, NEVER over left dark tent x<0.33, NEVER bright straight lines!)
  const zones: ReadonlyArray<{ startNX: number; ny: number; wFrac: number; hFrac: number }> = [
    // Right sunlit open sand plain (right of dervish)
    { startNX: 0.96, ny: 0.50, wFrac: 0.14, hFrac: 0.042 },
    { startNX: 0.93, ny: 0.58, wFrac: 0.16, hFrac: 0.048 },
    { startNX: 0.91, ny: 0.66, wFrac: 0.15, hFrac: 0.052 },
    // Center sunlit open sand corridor (between dervish & campfire, fading out long before tent!)
    { startNX: 0.62, ny: 0.49, wFrac: 0.15, hFrac: 0.038 },
    { startNX: 0.58, ny: 0.55, wFrac: 0.16, hFrac: 0.044 },
    { startNX: 0.54, ny: 0.61, wFrac: 0.14, hFrac: 0.046 },
  ];

  desertState.sandVeils = zones.map((z, idx) => ({
    startNX: z.startNX + randRange(-0.025, 0.025),
    travelNX: randRange(0.11, 0.17),
    ny: z.ny + randRange(-0.015, 0.015),
    wFrac: z.wFrac * randRange(0.86, 1.16),
    hFrac: z.hFrac * randRange(0.85, 1.18),
    delayFrac: idx * 0.055 + randRange(0, 0.04),
    spanFrac: randRange(0.58, 0.72),
    peakAlpha: randRange(0.09, 0.16), // Strictly within 0.08–0.18
    phase: randRange(0, Math.PI * 2),
    archAmp: randRange(0.004, 0.009),
  }));
}

function ensureParticlePools(): void {
  if (desertState.initialized) return;
  desertState.initialized = true;

  // 36 turbulent multi-scale flame ribbons rooted inside the charred wood cavity
  desertState.flames = [];
  for (let i = 0; i < 36; i++) {
    const fp: FlameParticle = {
      age: 0,
      maxAge: 0.55,
      baseOx: 0,
      baseOy: 0,
      riseHeight: 0.055,
      widthFrac: 0.011,
      curlFreq: 9,
      curlAmp: 0.004,
      phase: 0,
      pinchPhase: 0,
      forkBias: 0,
      tempBias: 0.5,
      leanMul: 1,
      tier: 'mid',
    };
    resetFlameParticle(fp, true);
    desertState.flames.push(fp);
  }

  // 18 pooled live campfire sparks with velocity-streaked tails
  desertState.sparks = [];
  for (let i = 0; i < 18; i++) {
    desertState.sparks.push({
      active: false,
      age: 0,
      maxAge: 1.8,
      nx: CAMPFIRE_CX,
      ny: CAMPFIRE_FLAME_CY,
      vx: -0.01,
      vy: -0.05,
      size: 1.9,
      phase: i * 1.3,
    });
  }

  // 12 slender, translucent daytime smoke wisps (zero blocky fog blobs)
  desertState.smokePuffs = [];
  for (let i = 0; i < 12; i++) {
    const sp: SmokePuff = {
      age: 0,
      maxAge: 4.0,
      baseOx: 0,
      riseSpeed: 0.03,
      startSize: 0.008,
      endSize: 0.026,
      curlPhase: 0,
      leanMul: 1,
      alphaMul: 0.9,
    };
    resetSmokePuff(sp, true);
    desertState.smokePuffs.push(sp);
  }


  populateSandVeilWave();
}

function makeRadialSprite(size: number, stops: Array<[number, string]>): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const h = size * 0.5;
    const grad = g.createRadialGradient(h, h, 1, h, h, h);
    for (const [offset, color] of stops) {
      grad.addColorStop(offset, color);
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  return c;
}

function getEmberGlowSprite(): HTMLCanvasElement {
  if (!cachedEmberGlow) {
    cachedEmberGlow = makeRadialSprite(160, [
      [0.0, 'rgba(255, 224, 134, 0.96)'],
      [0.32, 'rgba(252, 138, 32, 0.68)'],
      [0.68, 'rgba(210, 64, 10, 0.22)'],
      [1.0, 'rgba(140, 28, 4, 0)'],
    ]);
  }
  return cachedEmberGlow;
}

function getFireGlowSprite(): HTMLCanvasElement {
  if (!cachedFireGlow) {
    cachedFireGlow = makeRadialSprite(240, [
      [0.0, 'rgba(255, 188, 78, 0.78)'],
      [0.34, 'rgba(242, 118, 28, 0.38)'],
      [0.68, 'rgba(186, 62, 12, 0.12)'],
      [1.0, 'rgba(116, 32, 4, 0)'],
    ]);
  }
  return cachedFireGlow;
}

function getSparkSprite(): HTMLCanvasElement {
  if (!cachedSparkSprite) {
    cachedSparkSprite = makeRadialSprite(48, [
      [0.0, 'rgba(255, 248, 210, 1.0)'],
      [0.32, 'rgba(255, 174, 52, 0.86)'],
      [0.68, 'rgba(226, 78, 12, 0.28)'],
      [1.0, 'rgba(170, 38, 4, 0)'],
    ]);
  }
  return cachedSparkSprite;
}

function getMirageBandSprite(): HTMLCanvasElement {
  if (!cachedMirageBand) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 48;
    const g = c.getContext('2d');
    if (g) {
      const grad = g.createRadialGradient(128, 24, 2, 128, 24, 126);
      grad.addColorStop(0.0, 'rgba(255, 246, 218, 0.62)');
      grad.addColorStop(0.40, 'rgba(246, 226, 186, 0.30)');
      grad.addColorStop(0.76, 'rgba(232, 206, 160, 0.09)');
      grad.addColorStop(1.0, 'rgba(232, 206, 160, 0)');
      g.save();
      g.scale(1, 0.22);
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 220);
      g.restore();
    }
    cachedMirageBand = c;
  }
  return cachedMirageBand;
}

function getHoofDustSprite(): HTMLCanvasElement {
  if (!cachedHoofDustSprite) {
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 36;
    const g = c.getContext('2d');
    if (g) {
      g.save();
      g.translate(48, 18);
      g.scale(1, 36 / 96);
      const grad = g.createRadialGradient(0, 0, 2, 0, 0, 46);
      grad.addColorStop(0.0, 'rgba(242, 206, 142, 0.62)');
      grad.addColorStop(0.48, 'rgba(226, 186, 122, 0.30)');
      grad.addColorStop(1.0, 'rgba(212, 172, 112, 0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, 46, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    cachedHoofDustSprite = c;
  }
  return cachedHoofDustSprite;
}

// Dual daytime smoke sprites: subtle shadow body + bright sunlit gray-white rim
// so rising smoke is unmistakably readable over BOTH bright desert sand AND vivid blue sky!
function getSmokeBodySprite(): HTMLCanvasElement {
  if (!cachedSmokeBodySprite) {
    cachedSmokeBodySprite = makeRadialSprite(112, [
      [0.0, 'rgba(132, 138, 146, 0.38)'],
      [0.42, 'rgba(148, 154, 162, 0.22)'],
      [0.76, 'rgba(164, 170, 178, 0.07)'],
      [1.0, 'rgba(164, 170, 178, 0)'],
    ]);
  }
  return cachedSmokeBodySprite;
}

function getSmokeRimSprite(): HTMLCanvasElement {
  if (!cachedSmokeRimSprite) {
    cachedSmokeRimSprite = makeRadialSprite(112, [
      [0.0, 'rgba(232, 236, 240, 0.44)'],
      [0.44, 'rgba(216, 222, 228, 0.24)'],
      [0.78, 'rgba(202, 210, 218, 0.06)'],
      [1.0, 'rgba(196, 206, 216, 0)'],
    ]);
  }
  return cachedSmokeRimSprite;
}

// Soft, multi-lobed diffuse golden-beige sand dust veil sprite (ZERO sharp straight lines!)
function getDiffuseSandVeilSprite(): HTMLCanvasElement {
  if (!cachedSandVeilSprite) {
    const w = 256;
    const h = 112;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (g) {
      // Three offset, softly feathered overlapping warm sand-beige haze puffs -> organic dust veil
      const puffs: ReadonlyArray<{ cx: number; cy: number; rx: number; ry: number; a: number }> = [
        { cx: w * 0.44, cy: h * 0.54, rx: w * 0.38, ry: h * 0.36, a: 0.62 },
        { cx: w * 0.64, cy: h * 0.48, rx: w * 0.32, ry: h * 0.32, a: 0.48 },
        { cx: w * 0.28, cy: h * 0.58, rx: w * 0.26, ry: h * 0.28, a: 0.40 },
      ];
      for (let i = 0; i < puffs.length; i++) {
        const pf = puffs[i];
        g.save();
        g.translate(pf.cx, pf.cy);
        g.scale(1, pf.ry / pf.rx);
        const grad = g.createRadialGradient(0, 0, pf.rx * 0.06, 0, 0, pf.rx);
        grad.addColorStop(0.0, `rgba(232, 194, 134, ${(0.54 * pf.a).toFixed(3)})`);
        grad.addColorStop(0.42, `rgba(220, 178, 118, ${(0.28 * pf.a).toFixed(3)})`);
        grad.addColorStop(0.76, `rgba(208, 166, 108, ${(0.07 * pf.a).toFixed(3)})`);
        grad.addColorStop(1.0, 'rgba(204, 162, 104, 0)');
        g.fillStyle = grad;
        g.beginPath();
        g.arc(0, 0, pf.rx, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    }
    cachedSandVeilSprite = c;
  }
  return cachedSandVeilSprite;
}

function getPauseVignette(): HTMLCanvasElement {
  if (!cachedPauseVig) {
    cachedPauseVig = makeRadialSprite(256, [
      [0.0, 'rgba(14, 11, 8, 0)'],
      [0.58, 'rgba(14, 11, 8, 0.06)'],
      [0.85, 'rgba(10, 8, 6, 0.36)'],
      [1.0, 'rgba(8, 6, 4, 0.64)'],
    ]);
  }
  return cachedPauseVig;
}

/**
 * Lazily builds soft-masked photo cutouts directly from col-inzivasi.webp:
 * 1. Dervish head/turban/shoulders horizon occlusion mask (caravan passes behind dervish)
 * 2. Soft-feathered upper-back & shoulder breathing patch (waist/rug/sand 100% locked)
 * 3. Soft-masked burlap tent side wall fabric patch (poles & ground 100% locked)
 * 4. Soft-masked burlap tent left hanging curtain patch (roof beam & ground 100% locked)
 * 5. Soft-masked hanging white turban sash tail patch (head/torso 100% locked)
 */
function ensureDerivedPhotoPatches(bgImg: HTMLImageElement): void {
  if (
    cachedSourceImg === bgImg &&
    cachedDervishHorizonMask &&
    cachedUpperBackBreathPatch &&
    cachedTentSideWallPatch &&
    cachedTentLeftCurtainPatch &&
    cachedTurbanTailPatch &&
    cachedBookLeftPageTex &&
    cachedFireFrontLogsPatch
  ) {
    return;
  }
  cachedSourceImg = bgImg;
  const natW = bgImg.naturalWidth;
  const natH = bgImg.naturalHeight;

  // 1. 100% opaque dervish foreground cutout (cap, turban, beard, neck, hanging white sash & shoulders)
  //    Uses the exact pixel-verified DERVISH_HORIZON_SILHOUETTE polygon with solid alpha=1.0 (zero
  //    transparent neck/shoulder holes and zero blind-spot gap on either side of the silhouette).
  {
    const mw = 380;
    const mh = Math.round(mw * (OCCLUDE_BOX.h / OCCLUDE_BOX.w) * (natH / natW));
    const c = document.createElement('canvas');
    c.width = mw;
    c.height = mh;
    const g = c.getContext('2d');
    if (g) {
      g.drawImage(
        bgImg,
        OCCLUDE_BOX.x * natW,
        OCCLUDE_BOX.y * natH,
        OCCLUDE_BOX.w * natW,
        OCCLUDE_BOX.h * natH,
        0,
        0,
        mw,
        mh
      );

      const lx = (nx: number) => ((nx - OCCLUDE_BOX.x) / OCCLUDE_BOX.w) * mw;
      const ly = (ny: number) => ((ny - OCCLUDE_BOX.y) / OCCLUDE_BOX.h) * mh;
      g.save();
      g.globalCompositeOperation = 'destination-in';
      g.globalAlpha = 1;
      g.fillStyle = '#ffffff';
      g.beginPath();
      for (let i = 0; i < DERVISH_HORIZON_SILHOUETTE.length; i++) {
        const [px, py] = DERVISH_HORIZON_SILHOUETTE[i];
        if (i === 0) g.moveTo(lx(px), ly(py));
        else g.lineTo(lx(px), ly(py));
      }
      g.closePath();
      g.fill();
      g.restore();
    }
    cachedDervishHorizonMask = c;
  }

  // 2. Soft radial-masked upper-back & shoulder breathing layer strictly inside cloak silhouette
  {
    const bw = 360;
    const bh = Math.round(bw * (BREATH_BOX.h / BREATH_BOX.w) * (natH / natW));
    const c = document.createElement('canvas');
    c.width = bw;
    c.height = bh;
    const g = c.getContext('2d');
    if (g) {
      g.drawImage(
        bgImg,
        BREATH_BOX.x * natW,
        BREATH_BOX.y * natH,
        BREATH_BOX.w * natW,
        BREATH_BOX.h * natH,
        0,
        0,
        bw,
        bh
      );
      const bx = (nx: number) => ((nx - BREATH_BOX.x) / BREATH_BOX.w) * bw;
      const by = (ny: number) => ((ny - BREATH_BOX.y) / BREATH_BOX.h) * bh;
      g.globalCompositeOperation = 'destination-in';
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(bx(0.660), by(0.678));
      g.bezierCurveTo(bx(0.654), by(0.618), bx(0.658), by(0.542), bx(0.678), by(0.486));
      g.bezierCurveTo(bx(0.692), by(0.456), bx(0.722), by(0.450), bx(0.758), by(0.456));
      g.bezierCurveTo(bx(0.784), by(0.472), bx(0.798), by(0.518), bx(0.798), by(0.584));
      g.bezierCurveTo(bx(0.798), by(0.634), bx(0.794), by(0.662), bx(0.788), by(0.678));
      g.closePath();
      g.fill();

      g.save();
      const cx = bx(0.724);
      const cy = by(0.562);
      const rx = (0.072 / BREATH_BOX.w) * bw;
      const ry = (0.106 / BREATH_BOX.h) * bh;
      g.translate(cx, cy);
      g.scale(1, ry / rx);
      const maskGrad = g.createRadialGradient(0, 0, rx * 0.10, 0, 0, rx);
      maskGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
      maskGrad.addColorStop(0.44, 'rgba(255, 255, 255, 0.90)');
      maskGrad.addColorStop(0.74, 'rgba(255, 255, 255, 0.32)');
      maskGrad.addColorStop(0.92, 'rgba(255, 255, 255, 0.05)');
      maskGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
      g.fillStyle = maskGrad;
      g.beginPath();
      g.arc(0, 0, rx, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    cachedUpperBackBreathPatch = c;
  }

  // 3. Soft-masked burlap tent back-right hanging cloth wall (strictly inside wooden poles!)
  {
    const tw = 220;
    const th = Math.round(tw * (TENT_SIDE_BOX.h / TENT_SIDE_BOX.w) * (natH / natW));
    const c = document.createElement('canvas');
    c.width = tw;
    c.height = th;
    const g = c.getContext('2d');
    if (g) {
      g.drawImage(
        bgImg,
        TENT_SIDE_BOX.x * natW,
        TENT_SIDE_BOX.y * natH,
        TENT_SIDE_BOX.w * natW,
        TENT_SIDE_BOX.h * natH,
        0,
        0,
        tw,
        th
      );
      g.globalCompositeOperation = 'destination-in';
      g.save();
      g.translate(tw * 0.5, th * 0.5);
      g.scale(1, th / tw);
      const rad = tw * 0.48;
      const grad = g.createRadialGradient(0, 0, rad * 0.15, 0, 0, rad);
      grad.addColorStop(0.0, 'rgba(255,255,255,0.96)');
      grad.addColorStop(0.58, 'rgba(255,255,255,0.82)');
      grad.addColorStop(0.86, 'rgba(255,255,255,0.22)');
      grad.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, rad, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    cachedTentSideWallPatch = c;
  }

  // 4. Soft-masked front-left sunlit burlap hanging curtain (strictly between roof pole & ground)
  {
    const lw = 200;
    const lh = Math.round(lw * (TENT_LEFT_BOX.h / TENT_LEFT_BOX.w) * (natH / natW));
    const c = document.createElement('canvas');
    c.width = lw;
    c.height = lh;
    const g = c.getContext('2d');
    if (g) {
      g.drawImage(
        bgImg,
        TENT_LEFT_BOX.x * natW,
        TENT_LEFT_BOX.y * natH,
        TENT_LEFT_BOX.w * natW,
        TENT_LEFT_BOX.h * natH,
        0,
        0,
        lw,
        lh
      );
      g.globalCompositeOperation = 'destination-in';
      g.save();
      g.translate(lw * 0.46, lh * 0.52);
      g.scale(1, lh / lw);
      const rad = lw * 0.46;
      const grad = g.createRadialGradient(0, 0, rad * 0.12, 0, 0, rad);
      grad.addColorStop(0.0, 'rgba(255,255,255,0.94)');
      grad.addColorStop(0.55, 'rgba(255,255,255,0.78)');
      grad.addColorStop(0.85, 'rgba(255,255,255,0.20)');
      grad.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, rad, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    cachedTentLeftCurtainPatch = c;
  }

  // 5. Soft-masked hanging white turban sash tail (taylasan) for ultra-delicate gust flutter
  {
    const sw = 160;
    const sh = Math.round(sw * (TURBAN_TAIL_BOX.h / TURBAN_TAIL_BOX.w) * (natH / natW));
    const c = document.createElement('canvas');
    c.width = sw;
    c.height = sh;
    const g = c.getContext('2d');
    if (g) {
      g.drawImage(
        bgImg,
        TURBAN_TAIL_BOX.x * natW,
        TURBAN_TAIL_BOX.y * natH,
        TURBAN_TAIL_BOX.w * natW,
        TURBAN_TAIL_BOX.h * natH,
        0,
        0,
        sw,
        sh
      );
      const tx = (nx: number) => ((nx - TURBAN_TAIL_BOX.x) / TURBAN_TAIL_BOX.w) * sw;
      const ty = (ny: number) => ((ny - TURBAN_TAIL_BOX.y) / TURBAN_TAIL_BOX.h) * sh;
      g.globalCompositeOperation = 'destination-in';
      const grad = g.createLinearGradient(0, ty(0.382), 0, ty(0.552));
      grad.addColorStop(0.0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.18, 'rgba(255,255,255,0.88)');
      grad.addColorStop(0.86, 'rgba(255,255,255,0.95)');
      grad.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(tx(0.720), ty(0.385));
      g.lineTo(tx(0.750), ty(0.385));
      g.bezierCurveTo(tx(0.764), ty(0.440), tx(0.778), ty(0.502), tx(0.778), ty(0.548));
      g.lineTo(tx(0.746), ty(0.552));
      g.bezierCurveTo(tx(0.734), ty(0.495), tx(0.722), ty(0.442), tx(0.720), ty(0.385));
      g.closePath();
      g.fill();
    }
    cachedTurbanTailPatch = c;
  }

  // 6. Ultra-subtle soft-masked outer right robe edge (only ripples gently during strong gusts)
  {
    const rw = 128;
    const rh = Math.round(rw * (ROBE_HEM_BOX.h / ROBE_HEM_BOX.w) * (natH / natW));
    const c = document.createElement('canvas');
    c.width = rw;
    c.height = rh;
    const g = c.getContext('2d');
    if (g) {
      g.drawImage(
        bgImg,
        ROBE_HEM_BOX.x * natW,
        ROBE_HEM_BOX.y * natH,
        ROBE_HEM_BOX.w * natW,
        ROBE_HEM_BOX.h * natH,
        0,
        0,
        rw,
        rh
      );
      g.globalCompositeOperation = 'destination-in';
      g.save();
      g.translate(rw * 0.52, rh * 0.52);
      g.scale(1, rh / rw);
      const rad = rw * 0.46;
      const grad = g.createRadialGradient(0, 0, rad * 0.10, 0, 0, rad);
      grad.addColorStop(0.0, 'rgba(255,255,255,0.88)');
      grad.addColorStop(0.55, 'rgba(255,255,255,0.62)');
      grad.addColorStop(0.86, 'rgba(255,255,255,0.14)');
      grad.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, rad, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    cachedRobeHemPatch = c;
  }

  // 7. Rectified full left-page parchment texture sampled directly from /col-bg.jpg
  //    Locked 100% to the diagonal spine crease (u = 0) through the free outer edge (u = 1)
  //    so wind wave deformation never tears, clips, or mismatches the book's real ink & lighting.
  {
    const texW = 128;
    const texH = 128;
    const cropNX = 0.512;
    const cropNY = 0.578;
    const cropNW = 0.092;
    const cropNH = 0.098;
    const srcW = Math.max(32, Math.round(cropNW * natW));
    const srcH = Math.max(32, Math.round(cropNH * natH));
    const scratch = document.createElement('canvas');
    scratch.width = srcW;
    scratch.height = srcH;
    const sg = scratch.getContext('2d');

    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = texW;
    pageCanvas.height = texH;
    const pg = pageCanvas.getContext('2d');

    if (sg && pg) {
      sg.drawImage(
        bgImg,
        cropNX * natW,
        cropNY * natH,
        cropNW * natW,
        cropNH * natH,
        0,
        0,
        srcW,
        srcH
      );
      try {
        const srcData = sg.getImageData(0, 0, srcW, srcH).data;
        const dstImg = pg.createImageData(texW, texH);
        const dst = dstImg.data;

        for (let py = 0; py < texH; py++) {
          const v = py / (texH - 1);
          // Inset slightly from top/bottom borders so ZERO golden sand or saddlebag pixels ever leak onto the page
          const vSample = 0.035 + v * 0.93;
          for (let px = 0; px < texW; px++) {
            const u = px / (texW - 1);
            // Inset slightly from spine & outer edge so every pixel is 100% real parchment & ink
            const uSample = 0.025 + u * 0.945;

            const rest = sampleDesertBookLeftPageNorm(uSample, vSample);
            const fx = clamp((rest.nx - cropNX) / cropNW, 0, 1) * (srcW - 1);
            const fy = clamp((rest.ny - cropNY) / cropNH, 0, 1) * (srcH - 1);
            const x0 = Math.floor(fx);
            const y0 = Math.floor(fy);
            const x1 = Math.min(srcW - 1, x0 + 1);
            const y1 = Math.min(srcH - 1, y0 + 1);
            const tx = fx - x0;
            const ty = fy - y0;

            const i00 = (y0 * srcW + x0) * 4;
            const i10 = (y0 * srcW + x1) * 4;
            const i01 = (y1 * srcW + x0) * 4;
            const i11 = (y1 * srcW + x1) * 4;

            const o = (py * texW + px) * 4;
            for (let ch = 0; ch < 3; ch++) {
              const top = srcData[i00 + ch] + (srcData[i10 + ch] - srcData[i00 + ch]) * tx;
              const bot = srcData[i01 + ch] + (srcData[i11 + ch] - srcData[i01 + ch]) * tx;
              dst[o + ch] = Math.round(top + (bot - top) * ty);
            }
            // Strictly 100% solid opaque paper (255) — NEVER translucent/saydam when lifted in the wind
            dst[o + 3] = 255;
          }
        }
        pg.putImageData(dstImg, 0, 0);
      } catch {
        // Solid 100% opaque parchment fallback if canvas pixel read is ever restricted
        const fg = pg.createLinearGradient(0, 0, texW, 0);
        fg.addColorStop(0, 'rgb(198, 178, 146)');
        fg.addColorStop(0.16, 'rgb(232, 214, 180)');
        fg.addColorStop(1, 'rgb(242, 228, 198)');
        pg.fillStyle = fg;
        pg.fillRect(0, 0, texW, texH);
      }
    }
    cachedBookLeftPageTex = pageCanvas;
  }

  // 8. Foreground dark charred-stick occlusion mask sampled strictly from the black charcoal logs
  //    inside /col-bg.jpg's firepit so flames visibly emerge FROM BEHIND & BETWEEN the crossed wood
  //    (strictly dark charcoal lum < 52 & non-red-ember, so sunlit sand & glowing coals pass freely).
  {
    const lw = 112;
    const lh = 76;
    const logCanvas = document.createElement('canvas');
    logCanvas.width = lw;
    logCanvas.height = lh;
    const lg = logCanvas.getContext('2d');
    if (lg) {
      lg.drawImage(
        bgImg,
        FIRE_LOGS_BOX.x * natW,
        FIRE_LOGS_BOX.y * natH,
        FIRE_LOGS_BOX.w * natW,
        FIRE_LOGS_BOX.h * natH,
        0,
        0,
        lw,
        lh
      );
      try {
        const imgData = lg.getImageData(0, 0, lw, lh);
        const d = imgData.data;
        for (let py = 0; py < lh; py++) {
          const vy = py / (lh - 1);
          // Fade out cleanly near top & bottom borders so there's zero hard box edge
          const envY = smoothstep(0.02, 0.24, vy) * smoothstep(1.0, 0.80, vy);
          for (let px = 0; px < lw; px++) {
            const vx = px / (lw - 1);
            const envX = smoothstep(0.04, 0.22, vx) * smoothstep(0.96, 0.78, vx);
            const idx = (py * lw + px) * 4;
            const r = d[idx];
            const g = d[idx + 1];
            const b = d[idx + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            // Exclude bright red glowing embers (r - g > 24) and sunlit sand/stones (lum > 54)
            const redGlow = r - g;
            const isCharcoal = smoothstep(54, 24, lum) * smoothstep(26, 10, redGlow);
            // Slightly deeper charcoal silhouette so it harmonizes seamlessly in Day, Sunset & Night
            d[idx] = Math.round(r * 0.78);
            d[idx + 1] = Math.round(g * 0.74);
            d[idx + 2] = Math.round(b * 0.72);
            d[idx + 3] = Math.round(clamp01(isCharcoal * envX * envY) * 255);
          }
        }
        lg.putImageData(imgData, 0, 0);
      } catch {
        lg.clearRect(0, 0, lw, lh);
      }
    }
    cachedFireFrontLogsPatch = logCanvas;
  }
}

/** Exact photo horizon floor Y along x ∈ [0.27, 0.98] */
function sampleDesertHorizonNY(nx: number): number {
  return 0.424 - 0.0045 * smoothstep(0.58, 0.95, nx);
}

// ============================================================================
// REALISTIC WALK -> STOP & KNEEL/REST -> STAND UP & WALK CARAVAN SCHEDULE
// ============================================================================

interface CaravanJourneySample {
  journeyPos: number;
  kneelTarget: number;
  isWalkingStage: boolean;
  departT: number;
}

function computeCaravanJourney(progress: number, totalSeconds: number): CaravanJourneySample {
  const u = clamp01(progress);
  const totalSec = Math.max(20, totalSeconds);
  const departT = u > 0.93 ? smoothstep(0.93, 1.0, u) : 0;

  if (totalSec <= 85) {
    const w0End = 0.41;
    const r0End = 0.59;
    const transFrac = Math.min(0.045, 2.2 / totalSec);
    if (u < w0End) {
      return { journeyPos: lerp(0, 0.48, u / w0End), kneelTarget: 0, isWalkingStage: true, departT };
    }
    if (u < r0End) {
      const kneelIn = smoothstep(w0End, w0End + transFrac, u);
      const standOut = 1 - smoothstep(r0End - transFrac, r0End, u);
      return { journeyPos: 0.48, kneelTarget: clamp01(Math.min(kneelIn, standOut)), isWalkingStage: false, departT };
    }
    return {
      journeyPos: lerp(0.48, 1.0, (u - r0End) / Math.max(0.001, 1.0 - r0End)),
      kneelTarget: 0,
      isWalkingStage: true,
      departT,
    };
  }

  const numWalks = totalSec <= 360 ? 3 : Math.max(4, Math.min(9, Math.round(totalSec / 260)));
  const numRests = numWalks - 1;
  const finalWalkStart = totalSec <= 360 ? 0.78 : 0.93;
  const finalPosShare = totalSec <= 360 ? 0.30 : totalSec > 1800 ? 0.28 : 0.22;
  const interiorPosTotal = 1.0 - finalPosShare;

  if (u >= finalWalkStart) {
    const localU = clamp01((u - finalWalkStart) / Math.max(0.001, 1.0 - finalWalkStart));
    return {
      journeyPos: lerp(interiorPosTotal, 1.0, localU),
      kneelTarget: 0,
      isWalkingStage: true,
      departT,
    };
  }

  const interiorWalkCount = numRests;
  const targetInteriorWalkSec = totalSec <= 360 ? Math.min(38, totalSec * 0.16) : 30;
  const maxWalkShare = (finalWalkStart * 0.62) / interiorWalkCount;
  const walkFrac = Math.min(maxWalkShare, Math.max(0.011, targetInteriorWalkSec / totalSec));
  const restFrac = (finalWalkStart - interiorWalkCount * walkFrac) / numRests;
  const pairFrac = walkFrac + restFrac;

  const pairIdx = Math.min(numRests - 1, Math.floor(u / Math.max(0.0001, pairFrac)));
  const pairLocal = u - pairIdx * pairFrac;
  const posPerInteriorWalk = interiorPosTotal / interiorWalkCount;
  const basePos = pairIdx * posPerInteriorWalk;

  if (pairLocal < walkFrac) {
    const wU = clamp01(pairLocal / Math.max(0.0001, walkFrac));
    return {
      journeyPos: basePos + wU * posPerInteriorWalk,
      kneelTarget: 0,
      isWalkingStage: true,
      departT,
    };
  }

  const restElapsedFrac = pairLocal - walkFrac;
  const kneelTransFrac = Math.min(restFrac * 0.28, 2.8 / totalSec);
  const kneelDown = smoothstep(0, kneelTransFrac, restElapsedFrac);
  const standUp = 1 - smoothstep(restFrac - kneelTransFrac, restFrac, restElapsedFrac);

  return {
    journeyPos: basePos + posPerInteriorWalk,
    kneelTarget: clamp01(Math.min(kneelDown, standUp)),
    isWalkingStage: false,
    departT,
  };
}

function drawDistantCamelSilhouette(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  unit: number,
  gaitPhase: number,
  walkBlend: number,
  kneel: number,
  windTime: number,
  idleSeed: number,
  hasPack: boolean,
  bodyColor: string,
  shadowColor: string,
  reducedMotion: boolean
): void {
  const k = clamp01(kneel);
  const activeWalk = walkBlend * (1 - smoothstep(0.0, 0.25, k));

  const strideA = Math.sin(gaitPhase) * activeWalk;
  const strideB = Math.sin(gaitPhase + Math.PI) * activeWalk;
  const liftA = Math.max(0, Math.cos(gaitPhase)) * activeWalk;
  const liftB = Math.max(0, Math.cos(gaitPhase + Math.PI)) * activeWalk;

  const kneelDrop = k * 0.45 * unit;
  const bodyBob = -Math.abs(Math.sin(gaitPhase)) * 0.048 * unit * activeWalk + kneelDrop;

  let headNodY = Math.sin(gaitPhase - 0.65) * 0.055 * unit * activeWalk;
  let headShiftX = 0;
  if (k > 0.55 && !reducedMotion) {
    const restGate = smoothstep(0.55, 0.92, k);
    const wave = Math.sin(windTime * 0.34 + idleSeed * 2.1);
    const lookPulse = smoothstep(0.32, 0.96, wave);
    const slowDip = Math.sin(windTime * 0.58 + idleSeed * 1.4) * lookPulse;
    headNodY += (slowDip * 0.068 - 0.02 * lookPulse) * unit * restGate;
    headShiftX += Math.cos(windTime * 0.42 + idleSeed) * 0.032 * unit * lookPulse * restGate;
  }

  ctx.save();
  ctx.translate(x, y);

  // Leftward-elongated soft ground shadow
  ctx.fillStyle = shadowColor;
  ctx.beginPath();
  ctx.ellipse(
    lerp(-0.42, -0.34, k) * unit,
    0.045 * unit,
    lerp(0.92, 0.84, k) * unit,
    lerp(0.068, 0.088, k) * unit,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = bodyColor;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawLeg = (
    hipX: number,
    hipY: number,
    stride: number,
    lift: number,
    isFront: boolean,
    alphaMul: number
  ) => {
    const walkFootX = hipX + stride * CAMEL_STRIDE_AMP * unit;
    const walkFootY = -lift * 0.068 * unit;
    const walkKneeX =
      (hipX + walkFootX) * 0.5 + (isFront ? 0.045 : -0.055) * unit + stride * 0.055 * unit;
    const walkKneeY = hipY * 0.48 - lift * 0.028 * unit;

    const foldKneeX = hipX + (isFront ? 0.19 : -0.18) * unit;
    const foldKneeY = -0.04 * unit;
    const foldFootX = hipX + (isFront ? -0.08 : 0.06) * unit;
    const foldFootY = 0;

    const kneeX = lerp(walkKneeX, foldKneeX, k);
    const kneeY = lerp(walkKneeY, foldKneeY, k);
    const footX = lerp(walkFootX, foldFootX, k);
    const footY = lerp(walkFootY, foldFootY, k);

    ctx.save();
    ctx.globalAlpha *= alphaMul;
    ctx.lineWidth = Math.max(0.85, 0.086 * unit);
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(footX, footY);
    ctx.stroke();
    ctx.restore();
  };

  drawLeg(-0.34 * unit, -0.58 * unit + bodyBob, strideB, liftB, false, 0.80);
  drawLeg(0.28 * unit, -0.60 * unit + bodyBob, strideB, liftB, true, 0.80);

  ctx.beginPath();
  ctx.moveTo(-0.50 * unit, -0.68 * unit + bodyBob);
  ctx.bezierCurveTo(
    -0.46 * unit,
    -0.90 * unit + bodyBob,
    -0.24 * unit,
    -1.08 * unit + bodyBob,
    -0.05 * unit,
    (hasPack ? -1.14 : -1.07) * unit + bodyBob
  );
  ctx.bezierCurveTo(
    0.16 * unit,
    (hasPack ? -1.12 : -1.04) * unit + bodyBob,
    0.29 * unit,
    -0.90 * unit + bodyBob,
    0.42 * unit,
    -0.78 * unit + bodyBob
  );
  ctx.bezierCurveTo(
    0.58 * unit,
    -0.72 * unit + bodyBob,
    0.66 * unit + headShiftX * 0.5,
    -0.88 * unit + bodyBob + headNodY,
    0.76 * unit + headShiftX,
    -1.02 * unit + bodyBob + headNodY
  );
  ctx.lineTo(0.93 * unit + headShiftX, -0.99 * unit + bodyBob + headNodY);
  ctx.lineTo(0.91 * unit + headShiftX, -0.91 * unit + bodyBob + headNodY);
  ctx.bezierCurveTo(
    0.76 * unit + headShiftX,
    -0.90 * unit + bodyBob + headNodY,
    0.66 * unit + headShiftX * 0.4,
    -0.63 * unit + bodyBob,
    0.42 * unit,
    -0.55 * unit + bodyBob
  );
  ctx.bezierCurveTo(
    0.18 * unit,
    -0.48 * unit + bodyBob,
    -0.16 * unit,
    -0.49 * unit + bodyBob,
    -0.44 * unit,
    -0.56 * unit + bodyBob
  );
  ctx.closePath();
  ctx.fill();

  ctx.lineWidth = Math.max(0.7, 0.054 * unit);
  ctx.beginPath();
  ctx.moveTo(-0.49 * unit, -0.68 * unit + bodyBob);
  ctx.quadraticCurveTo(
    -0.58 * unit,
    -0.52 * unit + bodyBob,
    -0.54 * unit + Math.sin(gaitPhase * 0.5) * 0.028 * unit * activeWalk,
    Math.min(0, -0.37 * unit + bodyBob)
  );
  ctx.stroke();

  drawLeg(-0.27 * unit, -0.57 * unit + bodyBob, strideA, liftA, false, 1.0);
  drawLeg(0.34 * unit, -0.59 * unit + bodyBob, strideA, liftA, true, 1.0);

  ctx.restore();
}

function drawDistantCaravanGuide(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  unit: number,
  gaitPhase: number,
  walkBlend: number,
  kneel: number,
  bodyColor: string,
  shadowColor: string
): void {
  const k = clamp01(kneel);
  const activeWalk = walkBlend * (1 - smoothstep(0.0, 0.25, k));
  const step = Math.sin(gaitPhase) * activeWalk;
  const restCrouch = k * 0.22 * unit;
  const bob = -Math.abs(Math.sin(gaitPhase)) * 0.036 * unit * activeWalk + restCrouch;

  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = shadowColor;
  ctx.beginPath();
  ctx.ellipse(-0.22 * unit, 0.035 * unit, 0.44 * unit, 0.055 * unit, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = bodyColor;
  ctx.lineCap = 'round';

  ctx.lineWidth = Math.max(0.85, 0.085 * unit);
  ctx.beginPath();
  ctx.moveTo(-0.04 * unit, -0.34 * unit + bob);
  ctx.lineTo(-0.04 * unit - step * 0.14 * unit, 0);
  ctx.moveTo(0.04 * unit, -0.34 * unit + bob);
  ctx.lineTo(0.04 * unit + step * 0.14 * unit, 0);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-0.15 * unit, Math.min(-0.04 * unit, -0.22 * unit + bob));
  ctx.quadraticCurveTo(-0.16 * unit, -0.56 * unit + bob, -0.07 * unit, -0.74 * unit + bob);
  ctx.lineTo(0.11 * unit, -0.72 * unit + bob);
  ctx.quadraticCurveTo(0.16 * unit, -0.48 * unit + bob, 0.13 * unit, Math.min(-0.04 * unit, -0.22 * unit + bob));
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0.02 * unit, -0.84 * unit + bob, 0.105 * unit, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = Math.max(0.65, 0.045 * unit);
  ctx.beginPath();
  ctx.moveTo(0.12 * unit, -0.56 * unit + bob);
  ctx.lineTo(0.24 * unit + step * 0.08 * unit, 0);
  ctx.stroke();

  ctx.restore();
}

function drawHorizonCamelCaravan(
  ctx: CanvasRenderingContext2D,
  toScreenX: (nx: number) => number,
  toScreenY: (ny: number) => number,
  W: number,
  imgX: number,
  drawW: number,
  drawH: number,
  visibleBounds: VisibleBounds,
  sessionProgress: number,
  totalSeconds: number,
  dt: number,
  windTime: number,
  windIntensity: number,
  isCalmPaused: boolean,
  sunsetF: number,
  nightF: number,
  mistF: number,
  reducedMotion: boolean
): { isActivelyWalking: boolean; leadNX: number; startNX: number; endNX: number } {
  const progress = clamp01(sessionProgress);

  const entrySpan = Math.min(0.045, Math.max(0.004, 6.0 / Math.max(30, totalSeconds)));
  const entryAlpha = progress <= 0.0001 ? 0 : smoothstep(0.0, entrySpan, progress);

  const schedule = computeCaravanJourney(progress, totalSeconds);
  const departAlpha = Math.pow(1 - schedule.departT, 1.68);
  const totalAlpha = entryAlpha * departAlpha;

  const visLeftNX = visibleBounds.visibleMinX;
  const visRightNX = visibleBounds.visibleMaxX;
  const visWidth = visRightNX - visLeftNX;
  const isNarrowCrop = visWidth < 0.72;
  const startNX = isNarrowCrop ? Math.max(0.278, visLeftNX + 0.04) : 0.278;
  const endNX = isNarrowCrop ? Math.min(0.955, Math.max(startNX + 0.08, visRightNX - 0.04)) : 0.955;

  const leadNX = lerp(startNX, endNX, schedule.journeyPos);
  const leadScreenX = toScreenX(leadNX);

  const perspectiveShrink = lerp(1.0, 0.56, schedule.departT);
  const baseUnit = Math.max(5.8, Math.min(13.8, drawH * 0.0124)) * perspectiveShrink;
  const spacingPx = baseUnit * 1.62;
  const horizonLiftPx = -schedule.departT * drawH * 0.0042;

  const progressDelta =
    desertState.lastSessionProgress >= 0 ? progress - desertState.lastSessionProgress : 0;
  desertState.lastSessionProgress = progress;

  // Focus <-> Break caravan demeanor: on Break (relaxFactor -> 1), smoothly kneel right in place
  // on the horizon without resetting journeyPos or disappearing; stand back up cleanly on Focus!
  const relaxF = readAudioReactivity().relaxFactor;
  const isBreakKneelActive = relaxF > 0.02;
  const targetKneel = isBreakKneelActive
    ? Math.max(schedule.kneelTarget, relaxF)
    : isCalmPaused
      ? desertState.guideKneel
      : schedule.kneelTarget;
  if (!isCalmPaused || isBreakKneelActive || desertState.guideKneel > schedule.kneelTarget + 0.005) {
    const kneelSpeed = isBreakKneelActive ? 1.75 : 2.2;
    desertState.guideKneel += (targetKneel - desertState.guideKneel) * Math.min(1, dt * kneelSpeed);
    for (let i = 0; i < CARAVAN_CAMELS.length; i++) {
      const lagRate = (isBreakKneelActive ? 1.65 : 2.1) / (1 + CARAVAN_CAMELS[i].kneelLag * 0.65);
      desertState.camelKneels[i] +=
        (targetKneel - desertState.camelKneels[i]) * Math.min(1, dt * lagRate);
    }
  }

  const isActivelyWalking =
    !isCalmPaused &&
    !reducedMotion &&
    relaxF < 0.22 &&
    schedule.isWalkingStage &&
    totalAlpha > 0.005 &&
    desertState.guideKneel < 0.12;

  const targetWalkBlend = isActivelyWalking ? 1 : 0;
  desertState.walkBlend += (targetWalkBlend - desertState.walkBlend) * Math.min(1, dt * 4.5);

  if (desertState.lastLeadScreenX >= 0 && isActivelyWalking && progressDelta >= 0 && progressDelta < 0.04) {
    const dxPx = Math.max(0, leadScreenX - desertState.lastLeadScreenX);
    if (dxPx > 0.0001 && dxPx < 14) {
      desertState.caravanGaitPhase += dxPx / Math.max(1.2, baseUnit * CAMEL_STRIDE_AMP);
    }
  }
  desertState.lastLeadScreenX = leadScreenX;

  const targetDust = isActivelyWalking ? 1 : 0;
  desertState.dustAlpha += (targetDust - desertState.dustAlpha) * Math.min(1, dt * 2.4);

  if (totalAlpha <= 0.004) {
    return { isActivelyWalking: false, leadNX, startNX, endNX };
  }

  // Warm dusty brown-gray atmospheric haze silhouette (opacity ~0.68, clearly readable on horizon)
  const hazeMix = clamp01(0.26 + schedule.departT * 0.54 + mistF * 0.28);
  let baseR = 122;
  let baseG = 98;
  let baseB = 76;
  let hazeR = 216;
  let hazeG = 186;
  let hazeB = 148;

  if (sunsetF > 0.05) {
    baseR = lerp(baseR, 128, sunsetF);
    baseG = lerp(baseG, 78, sunsetF);
    baseB = lerp(baseB, 52, sunsetF);
    hazeR = lerp(hazeR, 232, sunsetF);
    hazeG = lerp(hazeG, 156, sunsetF);
    hazeB = lerp(hazeB, 102, sunsetF);
  }
  if (nightF > 0.05) {
    baseR = lerp(baseR, 42, nightF);
    baseG = lerp(baseG, 52, nightF);
    baseB = lerp(baseB, 76, nightF);
    hazeR = lerp(hazeR, 64, nightF);
    hazeG = lerp(hazeG, 78, nightF);
    hazeB = lerp(hazeB, 108, nightF);
  }

  const colR = Math.round(lerp(baseR, hazeR, hazeMix));
  const colG = Math.round(lerp(baseG, hazeG, hazeMix));
  const colB = Math.round(lerp(baseB, hazeB, hazeMix));

  const bodyAlpha = clamp01(totalAlpha * (0.68 - nightF * 0.10 - mistF * 0.14));
  const bodyColor = `rgba(${colR}, ${colG}, ${colB}, ${bodyAlpha.toFixed(3)})`;
  const shadowColor = `rgba(${Math.round(colR * 0.65)}, ${Math.round(colG * 0.60)}, ${Math.round(colB * 0.54)}, ${(bodyAlpha * 0.38).toFixed(3)})`;
  const ropeColor = `rgba(${colR}, ${colG}, ${colB}, ${(bodyAlpha * 0.54).toFixed(3)})`;

  const guideY = toScreenY(sampleDesertHorizonNY(leadNX)) + horizonLiftPx;

  ctx.save();
  const tentClipLeftX = toScreenX(0.264);
  ctx.beginPath();
  // Outer allowed horizon strip strictly right of tent
  ctx.rect(tentClipLeftX, 0, W - tentClipLeftX + 20, toScreenY(0.55));
  // Hard evenodd exclusion cutout of the exact seated dervish silhouette so 0% of any
  // camel, guide, rope, shadow, or caravan dust can ever paint over the dervish!
  for (let i = 0; i < DERVISH_HORIZON_SILHOUETTE.length; i++) {
    const [nx, ny] = DERVISH_HORIZON_SILHOUETTE[i];
    if (i === 0) ctx.moveTo(toScreenX(nx), toScreenY(ny));
    else ctx.lineTo(toScreenX(nx), toScreenY(ny));
  }
  ctx.closePath();
  ctx.clip('evenodd');

  const memberEdgeAlpha = (screenX: number) => {
    const nx = (screenX - imgX) / Math.max(1, drawW);
    const leftEdge = smoothstep(startNX - 0.014, startNX + 0.022, nx);
    const rightEdge = 1 - smoothstep(endNX - 0.012, endNX + 0.028, nx);
    return clamp01(leftEdge * rightEdge);
  };

  const mirageActive = !reducedMotion && nightF < 0.52;
  const mirageAmp = mirageActive ? 0.50 * (drawH / 900) : 0;

  // Walking-only faint golden sand dust trail at hoof level
  if (desertState.dustAlpha > 0.02 && !reducedMotion && nightF < 0.65) {
    const dustSprite = getHoofDustSprite();
    const dustBaseA = desertState.dustAlpha * totalAlpha * (1 - nightF * 0.7) * (0.14 + windIntensity * 0.06);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < CARAVAN_CAMELS.length; i++) {
      const camel = CARAVAN_CAMELS[i];
      const cx = leadScreenX - camel.trailUnits * spacingPx;
      const cNX = (cx - imgX) / Math.max(1, drawW);
      const cy = toScreenY(sampleDesertHorizonNY(cNX)) + horizonLiftPx;
      const edgeA = memberEdgeAlpha(cx);
      if (edgeA <= 0.04) continue;
      const cu = baseUnit * camel.sizeMult;
      const puffCycle = ((windTime * 0.85 + i * 0.37) % 1 + 1) % 1;
      const puffFade = Math.sin(puffCycle * Math.PI);
      const px = cx - (0.35 + puffCycle * (0.95 + windIntensity * 0.75)) * cu;
      const py = cy - puffCycle * 0.14 * cu;
      const pw = cu * (1.2 + puffCycle * 0.9);
      const ph = cu * (0.38 + puffCycle * 0.25);
      ctx.globalAlpha = clamp01(dustBaseA * edgeA * puffFade);
      ctx.drawImage(dustSprite, px - pw * 0.5, py - ph * 0.5, pw, ph);
    }
    ctx.restore();
  }

  // Slack connecting lead ropes
  ctx.strokeStyle = ropeColor;
  ctx.lineWidth = Math.max(0.55, baseUnit * 0.04);

  let prevAnchorX = leadScreenX - 0.08 * baseUnit;
  let prevAnchorY = guideY - (0.52 - desertState.guideKneel * 0.20) * baseUnit;

  for (let i = 0; i < CARAVAN_CAMELS.length; i++) {
    const camel = CARAVAN_CAMELS[i];
    const k = desertState.camelKneels[i];
    const cx = leadScreenX - camel.trailUnits * spacingPx;
    const cNX = (cx - imgX) / Math.max(1, drawW);
    const cy = toScreenY(sampleDesertHorizonNY(cNX)) + horizonLiftPx;
    const cu = baseUnit * camel.sizeMult;
    const edgeA = memberEdgeAlpha(cx);

    if (edgeA > 0.04) {
      const muzzleX = cx + 0.88 * cu;
      const muzzleY = cy - (0.94 - k * 0.45) * cu;
      ctx.save();
      ctx.globalAlpha = edgeA;
      ctx.beginPath();
      ctx.moveTo(prevAnchorX, prevAnchorY);
      ctx.quadraticCurveTo(
        (prevAnchorX + muzzleX) * 0.5,
        Math.min(cy - 0.04 * cu, Math.max(prevAnchorY, muzzleY) + (0.16 + k * 0.12) * cu),
        muzzleX,
        muzzleY
      );
      ctx.stroke();
      ctx.restore();
    }

    prevAnchorX = cx - 0.45 * cu;
    prevAnchorY = cy - (0.72 - k * 0.42) * cu;
  }

  // 5 camels
  for (let i = CARAVAN_CAMELS.length - 1; i >= 0; i--) {
    const camel = CARAVAN_CAMELS[i];
    const cx = leadScreenX - camel.trailUnits * spacingPx;
    const cNX = (cx - imgX) / Math.max(1, drawW);
    const mirageDy = mirageAmp * Math.sin(windTime * 4.2 + i * 1.9);
    const cy = toScreenY(sampleDesertHorizonNY(cNX)) + horizonLiftPx + mirageDy;
    const cu = baseUnit * camel.sizeMult;
    const edgeA = memberEdgeAlpha(cx);
    if (edgeA <= 0.02) continue;

    ctx.save();
    ctx.globalAlpha = edgeA;
    drawDistantCamelSilhouette(
      ctx,
      cx,
      cy,
      cu,
      desertState.caravanGaitPhase + camel.phaseOffset,
      desertState.walkBlend,
      desertState.camelKneels[i],
      windTime,
      camel.idleSeed,
      camel.hasPack,
      bodyColor,
      shadowColor,
      reducedMotion
    );
    ctx.restore();
  }

  // Leading guide (kılavuz)
  const guideEdgeA = memberEdgeAlpha(leadScreenX);
  if (guideEdgeA > 0.02) {
    const guideMirageDy = mirageAmp * Math.sin(windTime * 3.9 + 0.6);
    ctx.save();
    ctx.globalAlpha = guideEdgeA;
    drawDistantCaravanGuide(
      ctx,
      leadScreenX,
      guideY + guideMirageDy,
      baseUnit * 0.88,
      desertState.caravanGaitPhase * 1.12,
      desertState.walkBlend,
      desertState.guideKneel,
      bodyColor,
      shadowColor
    );
    ctx.restore();
  }

  // Millimetric horizon mirage shimmer along camel leg line
  if (mirageActive && totalAlpha > 0.08) {
    const mirageSprite = getMirageBandSprite();
    const caravanMidX = leadScreenX - 2.9 * spacingPx;
    const caravanSpanW = spacingPx * 7.8;
    const shimmerY = guideY - baseUnit * 0.14 + Math.sin(windTime * 3.6) * 0.7 * (drawH / 900);
    const shimmerH = Math.max(3.2, baseUnit * 0.65);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = clamp01(totalAlpha * (0.09 + 0.032 * Math.sin(windTime * 2.8)) * (1 - nightF * 1.8));
    ctx.drawImage(
      mirageSprite,
      caravanMidX - caravanSpanW * 0.5 + Math.sin(windTime * 1.7) * 3.2,
      shimmerY - shimmerH * 0.5,
      caravanSpanW,
      shimmerH
    );
    ctx.restore();
  }

  ctx.restore();
  return { isActivelyWalking, leadNX, startNX, endNX };
}

// ============================================================================
// SOFT-MASKED PHOTO BURLAP TENT FABRIC WAVE (Ground, poles & anchor stones 100% locked!)
// ============================================================================

function drawMaskedBurlapWave(
  ctx: CanvasRenderingContext2D,
  patch: HTMLCanvasElement,
  box: { x: number; y: number; w: number; h: number },
  toScreenX: (nx: number) => number,
  toScreenY: (ny: number) => number,
  drawW: number,
  drawH: number,
  windTime: number,
  windIntensity: number,
  gustFactor: number,
  _nightF: number,
  reducedMotion: boolean
): void {
  // Barely perceptible, natural sunlit burlap cloth flex strictly during wind swells.
  // ZERO bright highlight patches, ZERO dark wave bands, poles & stones 100% locked!
  if (reducedMotion || gustFactor < 0.08) return;
  const w = clamp01(windIntensity);
  const scale = drawH / 900;
  const bx = toScreenX(box.x);
  const by = toScreenY(box.y);
  const bw = box.w * drawW;
  const bh = box.h * drawH;

  const strips = 6;
  const srcStripH = patch.height / strips;
  const dstStripH = bh / strips;
  // Whisper-subtle cloth give (max ~1.4px at 900p during gust peak)
  const maxPushPx = (0.35 + gustFactor * 1.15) * scale;

  ctx.save();
  ctx.globalAlpha = clamp01(gustFactor * 0.85);
  for (let s = 0; s < strips; s++) {
    const vMid = (s + 0.5) / strips;
    // Top roof pole (v=0) and bottom ground hem (v=1) remain 100% stationary
    const bellAnchor = Math.sin(vMid * Math.PI);
    const wave =
      Math.sin(windTime * (1.8 + w * 0.9) - vMid * 2.4) * 0.65 +
      Math.sin(windTime * 3.1 + vMid * 1.8) * 0.35;
    const dx = (-maxPushPx * 0.45 + wave * maxPushPx * 0.55) * bellAnchor;

    ctx.drawImage(
      patch,
      0,
      s * srcStripH,
      patch.width,
      srcStripH + 1,
      bx + dx,
      by + s * dstStripH,
      bw,
      dstStripH + 0.8
    );
  }
  ctx.restore();
}

// ============================================================================
// VOLUMETRIC PHOTOREALISTIC DESERT CAMPFIRE
// - Offscreen 160×192 blackbody turbulent flame buffer (zero vector teardrops,
//   zero ctx.filter = 'blur', organic multi-segment Rayleigh-Taylor ribbons)
// - Front charred-stick occlusion interlock so flames emerge FROM INSIDE logs
// - Oxygen-breathing glowing ember crevices, warm stone/sand/tent bounce light,
//   sinuous wispy daylight smoke filaments & velocity-streaked glowing sparks
// ============================================================================

const FIRE_SEGMENTS = 9;
const fireLeftX = new Float32Array(FIRE_SEGMENTS + 1);
const fireLeftY = new Float32Array(FIRE_SEGMENTS + 1);
const fireRightX = new Float32Array(FIRE_SEGMENTS + 1);
const fireRightY = new Float32Array(FIRE_SEGMENTS + 1);

function getFireVolumetricBuffer(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  if (!cachedFireVolCanvas) {
    cachedFireVolCanvas = document.createElement('canvas');
    cachedFireVolCanvas.width = 160;
    cachedFireVolCanvas.height = 192;
    cachedFireVolCtx = cachedFireVolCanvas.getContext('2d');
  }
  if (!cachedFireVolCtx) return null;
  return { canvas: cachedFireVolCanvas, ctx: cachedFireVolCtx };
}

function drawTurbulentFlameRibbon(
  fctx: CanvasRenderingContext2D,
  rootX: number,
  rootY: number,
  halfW: number,
  height: number,
  windLeanPx: number,
  t: number,
  fp: FlameParticle,
  u: number,
  widthScale: number,
  fill: CanvasGradient
): void {
  for (let s = 0; s <= FIRE_SEGMENTS; s++) {
    const h = s / FIRE_SEGMENTS;
    // Traveling buoyancy wave propagating upward from root (h=0) to whipping tip (h=1)
    const wave1 = Math.sin(h * 5.6 - t * fp.curlFreq + fp.phase);
    const wave2 = Math.sin(h * 11.2 - t * fp.curlFreq * 1.62 + fp.pinchPhase) * 0.42;
    const turb = (wave1 + wave2) * fp.curlAmp * 1650 * Math.pow(h, 0.92);

    // Asymmetric wind bend increases smoothly toward the hot free tip
    const shear = windLeanPx * Math.pow(h, 1.38) + fp.forkBias * 1450 * h * h;
    const cx = rootX + shear + turb;
    const cy = rootY - h * height;

    // Organic combustion width profile: rounded hot root -> pulsing belly -> dynamic neck pinch -> fine tip
    const baseProfile = Math.pow(Math.sin(Math.pow(h, 0.62) * Math.PI), 0.78);
    const pinch =
      1 + 0.24 * Math.sin(h * 7.8 - t * (fp.curlFreq * 1.15) + fp.pinchPhase + u * 4.2) * h;
    const tipFade = 1 - smoothstep(0.76, 1.0, h) * 0.92;
    const rw = Math.max(0.45, halfW * widthScale * baseProfile * pinch * tipFade);

    // Subtle organic left/right asymmetry so edges never look mirror-symmetrical
    const asym = 1 + 0.14 * wave1 * h;
    fireLeftX[s] = cx - rw * asym;
    fireLeftY[s] = cy;
    fireRightX[s] = cx + rw * (2 - asym);
    fireRightY[s] = cy;
  }

  fctx.fillStyle = fill;
  fctx.beginPath();
  // Smooth rounded root buried in the embers
  fctx.moveTo(rootX, rootY + halfW * 0.45);
  for (let s = 0; s <= FIRE_SEGMENTS; s++) {
    fctx.lineTo(fireLeftX[s], fireLeftY[s]);
  }
  for (let s = FIRE_SEGMENTS; s >= 0; s--) {
    fctx.lineTo(fireRightX[s], fireRightY[s]);
  }
  fctx.closePath();
  fctx.fill();
}

function stepAndDrawLiveCampfire(
  ctx: CanvasRenderingContext2D,
  toScreenX: (nx: number) => number,
  toScreenY: (ny: number) => number,
  drawW: number,
  drawH: number,
  dt: number,
  windTime: number,
  windIntensity: number,
  gustFactor: number,
  nightF: number,
  sunsetF: number,
  reducedMotion: boolean
): void {
  const cx = toScreenX(CAMPFIRE_CX);
  const coalY = toScreenY(CAMPFIRE_BASE_Y);
  const flameY = toScreenY(CAMPFIRE_FLAME_CY);
  const scale = drawH / 900;
  const w = clamp01(windIntensity);
  const t = reducedMotion ? 0 : windTime;

  // Step audio reactivity once for coherent flame, ember, light & spark coupling (zero React re-renders)
  const audioReact = stepAudioReactivity(dt);
  const isColAudio = audioReact.activeVenue === 'col_inzivasi';
  const fireLevel = isColAudio ? audioReact.fireLevel : 0.65;
  const fireBurst = isColAudio ? audioReact.fireBurst : 0;
  const fireReactMul = isColAudio ? audioReact.fireLightMul : 1.0;
  const fireSpreadMul = 1 + (isColAudio ? audioReact.fireSurge * 0.45 : 0);
  const relaxCampF = audioReact.relaxFactor;

  // Step 36 turbulent flame ribbons + compute organic flicker energy
  let energySum = 0;
  const stepDt = reducedMotion ? dt * 0.22 : dt;
  const campStepDt = stepDt * (1 - relaxCampF * 0.28);
  for (let i = 0; i < desertState.flames.length; i++) {
    const fp = desertState.flames[i];
    fp.age += campStepDt;
    if (fp.age >= fp.maxAge) {
      resetFlameParticle(fp, false);
    }
    const u = clamp01(fp.age / fp.maxAge);
    energySum += Math.sin(u * Math.PI);
  }
  const instantEnergy = clamp(energySum / 19.5, 0.78, 1.26);
  desertState.fireEnergy += (instantEnergy - desertState.fireEnergy) * Math.min(1, dt * 9.0);
  const campFlickerAmp = 1 - relaxCampF * 0.34;
  const flicker =
    desertState.fireEnergy *
    (0.92 +
      (0.055 * Math.sin(t * 8.1) +
        0.042 * Math.cos(t * 14.3 + 0.7) +
        0.028 * Math.sin(t * 21.7 + 2.1)) *
        campFlickerAmp) *
    (1 - relaxCampF * 0.14);

  // Step 12 thin smoke filaments
  for (let i = 0; i < desertState.smokePuffs.length; i++) {
    const sp = desertState.smokePuffs[i];
    sp.age += campStepDt;
    if (sp.age >= sp.maxAge) {
      resetSmokePuff(sp, false);
    }
  }

  // Spawn & step crisp velocity-streaked sparks (responds to fireLevel/fireBurst, calmer on Break)
  if (!reducedMotion) {
    const sparkActivity = lerp(0.50, 1.30, fireLevel) * (1 + fireBurst * 0.65);
    desertState.sparkCooldown -= dt * (0.85 + w * 0.50) * sparkActivity * (1 - relaxCampF * 0.48);
    if (desertState.sparkCooldown <= 0) {
      desertState.sparkCooldown = randRange(0.55, 1.55);
      for (let i = 0; i < desertState.sparks.length; i++) {
        const sp = desertState.sparks[i];
        if (!sp.active) {
          sp.active = true;
          sp.age = 0;
          sp.maxAge = randRange(1.05, 2.20);
          sp.nx = CAMPFIRE_CX + randRange(-0.011, 0.011);
          sp.ny = CAMPFIRE_FLAME_CY + randRange(0.004, 0.022);
          sp.vx = -(0.008 + w * 0.026 + gustFactor * 0.014) + randRange(-0.005, 0.004);
          sp.vy = -randRange(0.042, 0.074);
          sp.size = randRange(1.1, 2.0);
          sp.phase = randRange(0, Math.PI * 2);
          break;
        }
      }
    }

    for (let i = 0; i < desertState.sparks.length; i++) {
      const sp = desertState.sparks[i];
      if (!sp.active) continue;
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        sp.active = false;
        continue;
      }
      const eddyX = Math.sin(sp.age * 7.8 + sp.phase) * 0.0065;
      sp.vx += (-0.012 * (w + gustFactor * 0.45) - sp.vx * 0.34) * dt;
      sp.nx += (sp.vx + eddyX) * dt;
      sp.ny += sp.vy * dt;
      sp.vy *= Math.max(0.60, 1 - dt * 0.28);
    }
  }

  // --------------------------------------------------------------------------
  // LAYER A: SLENDER, PALE, SINUOUS DAYTIME SMOKE FILAMENTS (Fades before dark tent)
  // --------------------------------------------------------------------------
  if (!reducedMotion) {
    const smokeBody = getSmokeBodySprite();
    const smokeRim = getSmokeRimSprite();
    const smokeOriginY = toScreenY(CAMPFIRE_FLAME_CY - 0.028);
    const smokeDim = lerp(1.0, 0.36, nightF);

    ctx.save();
    for (let i = 0; i < desertState.smokePuffs.length; i++) {
      const sp = desertState.smokePuffs[i];
      const u = clamp01(sp.age / sp.maxAge);
      const fadeIn = smoothstep(0.0, 0.20, u);
      const fadeOut = Math.pow(1 - smoothstep(0.30, 1.0, u), 1.60);
      if (fadeIn * fadeOut <= 0.014) continue;

      const leftBendNorm =
        -(0.009 + w * 0.034 + gustFactor * 0.018) * sp.leanMul * Math.pow(u, 1.34);
      const curlNorm =
        Math.sin(u * 6.4 + sp.curlPhase + windTime * 1.02) * (0.0034 + u * 0.0056);
      const pxNorm = CAMPFIRE_CX + sp.baseOx + leftBendNorm + curlNorm;

      // Hard tent-fabric exclusion fade: smoke NEVER leaves a round fog blotch on dark tent
      const tentClear = smoothstep(0.256, 0.296, pxNorm);
      const env = fadeIn * fadeOut * sp.alphaMul * smokeDim * tentClear;
      if (env <= 0.012) continue;

      const px = toScreenX(pxNorm);
      const rise = -u * sp.riseSpeed * sp.maxAge * (1.0 - w * 0.14) * drawH;
      const py = smokeOriginY + rise;
      const d = lerp(sp.startSize, sp.endSize, Math.pow(u, 0.85)) * drawH;

      // Slender rotated wisp aligned slightly with the leftward wind drift
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-(0.12 + w * 0.26 + gustFactor * 0.14) * u);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = clamp01(0.095 * env);
      ctx.drawImage(smokeBody, -d * 0.30, -d * 0.72, d * 0.60, d * 1.44);

      ctx.globalAlpha = clamp01(0.115 * env * (1 - nightF * 0.58));
      ctx.drawImage(smokeRim, d * 0.03 - d * 0.26, -d * 0.74, d * 0.52, d * 1.36);
      ctx.restore();
    }
    ctx.restore();
  }

  // --------------------------------------------------------------------------
  // LAYER B: OXYGEN-BREATHING EMBER CREVICES & WARM STONE-FACE BOUNCE LIGHT
  // --------------------------------------------------------------------------
  const fireGlow = getFireGlowSprite();
  const emberSprite = getEmberGlowSprite();
  const nightBoost = 1 + nightF * 0.92 + sunsetF * 0.36;
  const reactiveFlicker = flicker * fireReactMul;
  // Wind oxygen draft genuinely brightens glowing wood coals!
  const oxygenDraft = 1 + gustFactor * 0.24 + w * 0.10;

  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  // 1. Warm flickering light reflection kissing the inner stone ring faces & surrounding sand
  ctx.globalAlpha = clamp01(0.18 * reactiveFlicker * nightBoost);
  const stoneGlowW = drawW * 0.125 * (0.95 + 0.07 * flicker) * fireSpreadMul;
  const stoneGlowH = drawH * 0.070 * (0.95 + 0.07 * flicker) * fireSpreadMul;
  ctx.drawImage(
    fireGlow,
    cx - stoneGlowW * 0.5,
    coalY - stoneGlowH * 0.44,
    stoneGlowW,
    stoneGlowH
  );

  // Subtle firelight kissing the nearest dark tent edge (stronger at sunset/night)
  const tentSurgeKiss = isColAudio ? audioReact.fireSurge * 0.14 : 0;
  if (nightF > 0.08 || sunsetF > 0.15 || tentSurgeKiss > 0.01) {
    ctx.globalAlpha = clamp01((nightF * 0.26 + sunsetF * 0.08) * reactiveFlicker + tentSurgeKiss);
    const tentGlowW = drawW * 0.112 * fireSpreadMul;
    const tentGlowH = drawH * 0.19 * fireSpreadMul;
    ctx.drawImage(
      fireGlow,
      toScreenX(0.242) - tentGlowW * 0.5,
      toScreenY(0.562) - tentGlowH * 0.5,
      tentGlowW,
      tentGlowH
    );
  }

  // 2. 7 incandescent glowing ember crevices aligned directly with the red coal gaps inside col-bg.jpg
  const coalPockets: ReadonlyArray<{
    ox: number;
    oy: number;
    rx: number;
    ry: number;
    ph: number;
    hot: number;
  }> = [
    { ox: -0.014, oy: -0.002, rx: 0.016, ry: 0.011, ph: 0.4, hot: 0.85 },
    { ox: -0.006, oy: -0.008, rx: 0.020, ry: 0.013, ph: 1.5, hot: 1.05 },
    { ox: 0.001, oy: -0.004, rx: 0.023, ry: 0.015, ph: 2.3, hot: 1.15 },
    { ox: 0.006, oy: -0.012, rx: 0.014, ry: 0.010, ph: 3.7, hot: 0.92 },
    { ox: 0.011, oy: 0.001, rx: 0.017, ry: 0.011, ph: 4.8, hot: 0.82 },
    { ox: -0.002, oy: 0.004, rx: 0.018, ry: 0.010, ph: 5.5, hot: 0.88 },
    { ox: 0.003, oy: -0.017, rx: 0.011, ry: 0.008, ph: 1.1, hot: 0.90 },
  ];
  for (let i = 0; i < coalPockets.length; i++) {
    const cp = coalPockets[i];
    const breath =
      0.66 + 0.24 * Math.sin(t * (1.7 + i * 0.37) + cp.ph) + 0.10 * Math.cos(t * 5.2 + cp.ph * 2);
    ctx.globalAlpha = clamp01(
      (0.24 + nightF * 0.38 + sunsetF * 0.14) *
        cp.hot *
        breath *
        oxygenDraft *
        lerp(0.84, 1.15, fireLevel) *
        (1 + relaxCampF * 0.16 + fireBurst * 0.15)
    );
    const ew = drawW * cp.rx * fireSpreadMul;
    const eh = drawH * cp.ry * fireSpreadMul;
    ctx.drawImage(
      emberSprite,
      cx + cp.ox * drawW - ew * 0.5,
      coalY + cp.oy * drawH - eh * 0.5,
      ew,
      eh
    );
  }

  // --------------------------------------------------------------------------
  // LAYER C: VOLUMETRIC OFFSCREEN TURBULENT FIRE BUFFER (160×192, ZERO ctx.filter)
  // - Multi-segment buoyancy-driven organic ribbons (NO smooth vector teardrops!)
  // - True incandescent blackbody accumulation: vermilion -> amber -> gold -> white-cream core
  // - Optical softness & photographic daylight density + luminous night glow
  // --------------------------------------------------------------------------
  const vol = getFireVolumetricBuffer();
  if (vol) {
    const { canvas: volCanvas, ctx: fctx } = vol;
    const vw = volCanvas.width; // 160
    const vh = volCanvas.height; // 192
    // Map buffer space to screen space anchored on the charred-log cavity
    const boxW = drawW * 0.092;
    const boxH = drawH * 0.178;
    const rootNormY = 0.84; // Root sits deep at 84% down inside the buffer

    fctx.clearRect(0, 0, vw, vh);
    fctx.save();
    fctx.globalCompositeOperation = 'lighter';

    const flameLevelScale =
      lerp(0.66, 1.14, fireLevel) * (1 + fireBurst * 0.24) * (1 - relaxCampF * 0.15);

    // 1. Deep incandescent heart plasma anchored at the crossed-stick intersection
    const heartRx = vw * 0.16 * (0.94 + 0.10 * flicker);
    const heartRy = vh * 0.12 * (0.94 + 0.10 * flicker);
    const heartX = vw * 0.50 + Math.sin(t * 6.4) * 1.8 - w * 2.2;
    const heartY = vh * (rootNormY - 0.045);
    fctx.save();
    fctx.translate(heartX, heartY);
    fctx.scale(1, heartRy / Math.max(1, heartRx));
    const heartGrad = fctx.createRadialGradient(0, 0, 1, 0, 0, heartRx);
    heartGrad.addColorStop(0.0, 'rgba(255, 248, 214, 0.58)');
    heartGrad.addColorStop(0.35, 'rgba(255, 178, 54, 0.36)');
    heartGrad.addColorStop(0.72, 'rgba(226, 76, 12, 0.14)');
    heartGrad.addColorStop(1.0, 'rgba(180, 34, 4, 0)');
    fctx.fillStyle = heartGrad;
    fctx.beginPath();
    fctx.arc(0, 0, heartRx, 0, Math.PI * 2);
    fctx.fill();
    fctx.restore();

    // 2. 36 multi-segment turbulent flame ribbons (outer soft fiery envelope + bright inner plasma core)
    for (let i = 0; i < desertState.flames.length; i++) {
      const fp = desertState.flames[i];
      const u = clamp01(fp.age / fp.maxAge);
      const env = smoothstep(0.0, 0.18, u) * Math.pow(1 - smoothstep(0.28, 1.0, u), 1.38);
      if (env <= 0.015) continue;

      // Convert normalized campfire offsets into buffer pixel space
      const rootLiftNorm =
        fp.tier === 'tip'
          ? u * fp.riseHeight * 0.72
          : fp.tier === 'mid'
            ? u * fp.riseHeight * 0.16
            : u * fp.riseHeight * 0.08;
      const windLeanNorm =
        -(0.0028 + w * 0.0135 + gustFactor * 0.0095) * fp.leanMul * (0.45 + u * 0.85);
      const windLeanBuf = (windLeanNorm / 0.092) * vw;

      const rx =
        vw * 0.50 +
        (fp.baseOx / 0.092) * vw +
        (fp.tier === 'tip' ? windLeanBuf * 0.38 : 0);
      const ry = vh * rootNormY + ((fp.baseOy - rootLiftNorm) / 0.178) * vh;

      const fhBuf =
        ((fp.riseHeight * flameLevelScale * (0.76 + 0.44 * Math.sin(u * Math.PI)) * (0.90 + 0.16 * flicker)) /
          0.178) *
        vh;
      const fwBuf =
        ((fp.widthFrac * (0.72 + (1 - u) * 0.38) * lerp(0.90, 1.08, fireLevel)) / 0.178) * vh * 0.72;

      // Pass 1: Soft wide vermilion-orange luminous outer mantle (eliminates crisp vector outlines)
      const outerGrad = fctx.createLinearGradient(rx, ry + fwBuf * 0.4, rx + windLeanBuf, ry - fhBuf);
      if (fp.tier === 'core') {
        outerGrad.addColorStop(0.0, 'rgba(218, 72, 10, 0)');
        outerGrad.addColorStop(0.16, `rgba(255, 134, 24, ${(0.34 * env).toFixed(3)})`);
        outerGrad.addColorStop(0.44, `rgba(255, 198, 74, ${(0.42 * env).toFixed(3)})`);
        outerGrad.addColorStop(0.76, `rgba(242, 108, 18, ${(0.18 * env).toFixed(3)})`);
        outerGrad.addColorStop(1.0, 'rgba(196, 44, 6, 0)');
      } else if (fp.tier === 'mid') {
        outerGrad.addColorStop(0.0, 'rgba(194, 52, 8, 0)');
        outerGrad.addColorStop(0.18, `rgba(238, 92, 14, ${(0.30 * env).toFixed(3)})`);
        outerGrad.addColorStop(0.45, `rgba(255, 152, 34, ${(0.34 * env).toFixed(3)})`);
        outerGrad.addColorStop(0.78, `rgba(216, 68, 10, ${(0.14 * env).toFixed(3)})`);
        outerGrad.addColorStop(1.0, 'rgba(162, 28, 4, 0)');
      } else {
        outerGrad.addColorStop(0.0, 'rgba(210, 66, 10, 0)');
        outerGrad.addColorStop(0.24, `rgba(255, 138, 28, ${(0.28 * env).toFixed(3)})`);
        outerGrad.addColorStop(0.62, `rgba(248, 178, 56, ${(0.18 * env).toFixed(3)})`);
        outerGrad.addColorStop(1.0, 'rgba(196, 48, 6, 0)');
      }
      drawTurbulentFlameRibbon(fctx, rx, ry, fwBuf, fhBuf, windLeanBuf, t, fp, u, 1.48, outerGrad);

      // Pass 2: Tighter hot incandescent inner spine (golden-yellow -> cream-white heart)
      if (fp.tier !== 'tip' || fp.tempBias > 0.45) {
        const innerGrad = fctx.createLinearGradient(rx, ry, rx + windLeanBuf * 0.88, ry - fhBuf * 0.86);
        if (fp.tier === 'core') {
          innerGrad.addColorStop(0.0, 'rgba(255, 160, 40, 0)');
          innerGrad.addColorStop(0.18, `rgba(255, 232, 148, ${(0.52 * env).toFixed(3)})`);
          innerGrad.addColorStop(0.46, `rgba(255, 252, 224, ${(0.56 * env).toFixed(3)})`);
          innerGrad.addColorStop(0.78, `rgba(255, 178, 54, ${(0.22 * env).toFixed(3)})`);
          innerGrad.addColorStop(1.0, 'rgba(232, 92, 14, 0)');
        } else {
          innerGrad.addColorStop(0.0, 'rgba(240, 110, 20, 0)');
          innerGrad.addColorStop(0.22, `rgba(255, 198, 86, ${(0.36 * env).toFixed(3)})`);
          innerGrad.addColorStop(0.55, `rgba(255, 228, 136, ${(0.30 * env).toFixed(3)})`);
          innerGrad.addColorStop(1.0, 'rgba(220, 74, 12, 0)');
        }
        drawTurbulentFlameRibbon(
          fctx,
          rx,
          ry - fhBuf * 0.03,
          fwBuf,
          fhBuf * 0.86,
          windLeanBuf * 0.88,
          t,
          fp,
          u,
          0.66,
          innerGrad
        );
      }
    }

    // Softly feather bottom edge of fire buffer across the FULL canvas so upper flames stay 100% intact
    fctx.globalCompositeOperation = 'destination-in';
    const rootMask = fctx.createLinearGradient(0, 0, 0, vh);
    rootMask.addColorStop(0.0, 'rgba(255, 255, 255, 1)');
    rootMask.addColorStop(0.80, 'rgba(255, 255, 255, 1)');
    rootMask.addColorStop(0.92, 'rgba(255, 255, 255, 0.68)');
    rootMask.addColorStop(0.99, 'rgba(255, 255, 255, 0)');
    fctx.fillStyle = rootMask;
    fctx.fillRect(0, 0, vw, vh);
    fctx.restore();

    // Composite volumetric fire buffer onto scene canvas
    const destX = cx - boxW * 0.5;
    const destY = coalY - boxH * rootNormY;
    const flameAlphaBoost = clamp(fireReactMul, 0.68, 1.24);
    const dayScale = lerp(0.86, 1.0, clamp01(nightF + sunsetF * 0.45));

    // Pass A: Soft optical atmospheric bloom halo around the fire plume
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = clamp01((0.26 + nightF * 0.24 + sunsetF * 0.10) * flameAlphaBoost);
    ctx.drawImage(
      volCanvas,
      destX - boxW * 0.08,
      destY - boxH * 0.06,
      boxW * 1.16,
      boxH * 1.12
    );

    // Pass B: Subtle daylight physical flame density so fire reads vividly against bright sand
    const daylightBodyAlpha = clamp01(0.28 * (1 - nightF * 0.75) * flameAlphaBoost);
    if (daylightBodyAlpha > 0.02) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = daylightBodyAlpha;
      ctx.drawImage(volCanvas, destX, destY, boxW, boxH);
    }

    // Pass C: Primary luminous turbulent fire plume (`screen`)
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = clamp01(0.94 * dayScale * flameAlphaBoost);
    ctx.drawImage(volCanvas, destX, destY, boxW, boxH);

    // Pass D: Foreground dark charred-stick interlock (flames emerge physically FROM INSIDE the sticks)
    if (cachedFireFrontLogsPatch) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = lerp(0.56, 0.42, nightF);
      ctx.drawImage(
        cachedFireFrontLogsPatch,
        toScreenX(FIRE_LOGS_BOX.x),
        toScreenY(FIRE_LOGS_BOX.y),
        FIRE_LOGS_BOX.w * drawW,
        FIRE_LOGS_BOX.h * drawH
      );
    }
  }

  // --------------------------------------------------------------------------
  // LAYER D: SUBTLE LOCALIZED HEAT SHIMMER ABOVE THE FLAME TIPS
  // --------------------------------------------------------------------------
  if (!reducedMotion) {
    const mirageSprite = getMirageBandSprite();
    for (let s = 0; s < 4; s++) {
      const shCycle = ((t * (0.64 + s * 0.14) + s * 0.24) % 1 + 1) % 1;
      const shFade = Math.sin(shCycle * Math.PI);
      const leanX = -(0.004 + w * 0.017) * shCycle * drawW;
      const shimmerWave = Math.sin(t * (5.2 + s * 1.2) + s * 1.7) * 4.0 * scale;
      const shX = cx + leanX + shimmerWave;
      const shY = flameY - drawH * (0.032 + shCycle * 0.075);
      const shW = drawW * (0.036 + shCycle * 0.020);
      const shH = drawH * (0.009 + shCycle * 0.007);
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = clamp01(0.068 * shFade * (1 - nightF * 0.4));
      ctx.drawImage(mirageSprite, shX - shW * 0.5, shY - shH * 0.5, shW, shH);
    }
  }

  // --------------------------------------------------------------------------
  // LAYER E: VELOCITY-STREAKED RISING GLOWING SPARKS (Swept left, fades before tent)
  // --------------------------------------------------------------------------
  if (!reducedMotion) {
    const sparkSprite = getSparkSprite();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < desertState.sparks.length; i++) {
      const sp = desertState.sparks[i];
      if (!sp.active) continue;
      const u = clamp01(sp.age / sp.maxAge);
      const fade = smoothstep(0.0, 0.08, u) * Math.pow(1 - u, 1.42);
      const tentClear = smoothstep(0.258, 0.292, sp.nx);
      const twinkle = 0.68 + 0.32 * Math.sin(sp.age * 20 + sp.phase);
      const alpha = clamp01((0.76 + nightF * 0.22) * fade * twinkle * tentClear);
      if (alpha <= 0.02) continue;

      const sx = toScreenX(sp.nx);
      const sy = toScreenY(sp.ny);
      const tailX = sx - sp.vx * drawW * 0.048;
      const tailY = sy - sp.vy * drawH * 0.048;

      // Delicate glowing ember streak tail
      ctx.strokeStyle = `rgba(255, 166, 52, ${(alpha * 0.72).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.85, sp.size * scale * (1 - u * 0.35) * 0.72);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(sx, sy);
      ctx.stroke();

      // Hot twinkling pinpoint head
      const sd = Math.max(2.0, sp.size * scale * (1 - u * 0.35) * 2.1);
      ctx.globalAlpha = alpha;
      ctx.drawImage(sparkSprite, sx - sd * 0.5, sy - sd * 0.5, sd, sd);
    }
  }

  ctx.restore();
}

// ============================================================================
// RARE, TENT-MASKED DIFFUSE SAND WHISPER (Every 12–18s, 3–5s calm wave)
// - ZERO continuous horizontal streaks, ZERO white laser lines
// - Strictly depth-masked OUT of the dark tent fabric, tent interior shade,
//   tent poles/cushions, sky, and dervish cloak
// - Soft diffuse golden-beige sand dust veils (opacity 0.08–0.18) skimming low
//   right-to-left ONLY over the sunlit center & right open desert sand floor
// ============================================================================

function computeOpenSunlitSandMask(nx: number, ny: number): number {
  // 1. Strictly below horizon (zero sky dust)
  const belowHorizon = smoothstep(0.440, 0.475, ny);
  if (belowHorizon <= 0.001) return 0;

  // 2. Hard + feathered exclusion of the entire left tent fabric, interior shade,
  //    tent poles, guy-ropes & campfire zone (completely alpha: 0 well before tent edge!)
  const rightOfTent = smoothstep(0.355, 0.445, nx);
  if (rightOfTent <= 0.001) return 0;

  // 3. Exclude foreground kilim / bottom crop edge
  const aboveBottom = 1 - smoothstep(0.68, 0.78, ny);
  if (aboveBottom <= 0.001) return 0;

  // 4. Soft feather around the seated dervish's cloak & saddlebag so dust veils stay on open sand
  const dx = (nx - 0.715) / 0.135;
  const dy = (ny - 0.620) / 0.215;
  const dervishDist = Math.hypot(dx, dy);
  const aroundDervish = smoothstep(0.86, 1.32, dervishDist);

  // 5. Soft right-edge screen fade
  const leftOfRightEdge = 1 - smoothstep(0.95, 1.03, nx);

  return clamp01(belowHorizon * rightOfTent * aboveBottom * aroundDervish * leftOfRightEdge);
}

function stepAndDrawGroundSandFlow(
  ctx: CanvasRenderingContext2D,
  toScreenX: (nx: number) => number,
  toScreenY: (ny: number) => number,
  drawW: number,
  drawH: number,
  dt: number,
  windTime: number,
  _windIntensity: number,
  gustFactor: number,
  nightF: number,
  sunsetF: number,
  reducedMotion: boolean
): void {
  if (reducedMotion || nightF > 0.72) return;

  const audioReact = stepAudioReactivity(dt);
  const relaxSandF = audioReact.relaxFactor;
  const windMul =
    (audioReact.activeVenue === 'col_inzivasi' ? audioReact.windMul : 1.0) *
    (1 - relaxSandF * 0.54);

  // Calm rare wave scheduler: every 12–18 seconds, smoothly scaled by col_wind slider + Break calm
  if (!desertState.sandWaveActive) {
    desertState.sandWaveCooldown -= dt * clamp(windMul, 0.14, 1.35);
    // Allow an upcoming gust swell (or 5-min bush gust) to gently cue the wave once cooldown elapses
    if (
      windMul > 0.24 &&
      desertState.sandWaveCooldown <= 0 &&
      (gustFactor > 0.18 || desertState.sandWaveCooldown < -2.2)
    ) {
      desertState.sandWaveActive = true;
      desertState.sandWaveAge = 0;
      desertState.sandWaveDuration = randRange(3.2, 4.8); // Strictly 3–5 seconds
      populateSandVeilWave();
    }
    return;
  }

  desertState.sandWaveAge += dt * clamp(0.65 + windMul * 0.42, 0.48, 1.25);
  const waveU = desertState.sandWaveAge / Math.max(0.1, desertState.sandWaveDuration);
  if (waveU >= 1.0) {
    desertState.sandWaveActive = false;
    desertState.sandWaveCooldown = randRange(12.0, 18.0); // Strictly 12–18 seconds quiet pause
    return;
  }

  const dayVis = clamp01(1 - nightF * 1.45);
  const veilSprite = getDiffuseSandVeilSprite();
  // Smooth bell envelope across the 3–5s wave
  const masterEnv = Math.pow(Math.sin(clamp01(waveU) * Math.PI), 1.35);
  if (masterEnv <= 0.015) return;

  ctx.save();
  // Hard Canvas geometric depth clip: strictly right of the dark tent & below horizon
  // so NOT A SINGLE PIXEL of sand veil can ever overlap the tent cloth, poles, or sky!
  const clipLeftX = toScreenX(0.345);
  const clipTopY = toScreenY(0.435);
  const clipRightX = toScreenX(1.02);
  const clipBotY = toScreenY(0.80);
  ctx.beginPath();
  ctx.rect(clipLeftX, clipTopY, Math.max(0, clipRightX - clipLeftX), Math.max(0, clipBotY - clipTopY));
  ctx.clip();

  // Warm natural dust veil via source-over (ZERO glaring white screen lines!)
  ctx.globalCompositeOperation = 'source-over';
  const warmBoost = (1 + sunsetF * 0.14) * clamp(windMul, 0.14, 1.22);

  for (let i = 0; i < desertState.sandVeils.length; i++) {
    const v = desertState.sandVeils[i];
    const localU = clamp01((waveU - v.delayFrac) / Math.max(0.12, v.spanFrac));
    if (localU <= 0.001 || localU >= 0.999) continue;

    // Gentle right-to-left low ground drift with soft organic wave undulation
    const nx = v.startNX - localU * v.travelNX;
    const ny = v.ny + Math.sin(localU * Math.PI * 1.5 + v.phase + windTime * 0.6) * v.archAmp;

    // Combine soft open-sand depth mask with smooth fade-in / fade-out
    const sandMask = computeOpenSunlitSandMask(nx, ny);
    if (sandMask <= 0.01) continue;

    const localEnv = smoothstep(0.0, 0.28, localU) * (1 - smoothstep(0.62, 1.0, localU));
    // Strictly cap opacity inside realistic 0.08–0.18 veil range
    const alpha = clamp(v.peakAlpha * localEnv * masterEnv * sandMask * dayVis * warmBoost, 0, 0.18);
    if (alpha <= 0.008) continue;

    const sx = toScreenX(nx);
    const sy = toScreenY(ny);
    const sw = drawW * v.wFrac * (0.88 + localU * 0.34);
    const sh = drawH * v.hFrac * (0.90 + localU * 0.28);

    ctx.globalAlpha = alpha;
    ctx.drawImage(veilSprite, sx - sw * 0.5, sy - sh * 0.5, sw, sh);
  }

  ctx.restore();
}

// ============================================================================
// WIND-SYNCED OPEN BOOK PAGE WAVE FLUTTER (SPINE-LOCKED, ZERO CLIP/TEAR)
// ============================================================================

const BOOK_PAGE_STRIPS = 14;
const bookTopX = new Float32Array(BOOK_PAGE_STRIPS + 1);
const bookTopY = new Float32Array(BOOK_PAGE_STRIPS + 1);
const bookBotX = new Float32Array(BOOK_PAGE_STRIPS + 1);
const bookBotY = new Float32Array(BOOK_PAGE_STRIPS + 1);
const bookRestTopX = new Float32Array(BOOK_PAGE_STRIPS + 1);
const bookRestTopY = new Float32Array(BOOK_PAGE_STRIPS + 1);
const bookRestBotX = new Float32Array(BOOK_PAGE_STRIPS + 1);
const bookRestBotY = new Float32Array(BOOK_PAGE_STRIPS + 1);
const bookLiftTop = new Float32Array(BOOK_PAGE_STRIPS + 1);

/**
 * Pixel-verified normalized coordinates on 2688×1512 /col-bg.jpg for the unobstructed
 * left page of the open book:
 * - u = 0: diagonal center spine crease (0.5605, 0.6055) -> (0.5912, 0.6602)
 * - u = 1: free outer left page edge   (0.5206, 0.5998) -> (0.5526, 0.6642)
 * - v ∈ [0, 1]: top edge -> bottom edge
 */
function sampleDesertBookLeftPageNorm(u: number, v: number): { nx: number; ny: number } {
  const sx = 0.5596 + (0.5916 - 0.5596) * v;
  const sy = 0.6042 + (0.6608 - 0.6042) * v;
  const ox = 0.5204 + (0.5536 - 0.5204) * v;
  const oy = 0.6006 + (0.6636 - 0.6006) * v;

  // Calibrated open-book dome arch staying 100% inside the real cream parchment (zero sand bleed above!)
  const arch = Math.sin(u * Math.PI) * (1.12 - 0.32 * u);
  const archLift = arch * (0.0072 - 0.0034 * v);

  return {
    nx: sx + (ox - sx) * u,
    ny: sy + (oy - sy) * u - archLift,
  };
}

function drawAffineTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  tex: HTMLCanvasElement,
  sx0: number,
  sy0: number,
  sx1: number,
  sy1: number,
  sx2: number,
  sy2: number,
  dx0: number,
  dy0: number,
  dx1: number,
  dy1: number,
  dx2: number,
  dy2: number
): void {
  const du1 = sx1 - sx0;
  const dv1 = sy1 - sy0;
  const du2 = sx2 - sx0;
  const dv2 = sy2 - sy0;
  const det = du1 * dv2 - du2 * dv1;
  if (Math.abs(det) < 1e-6) return;

  const a = ((dx1 - dx0) * dv2 - (dx2 - dx0) * dv1) / det;
  const b = ((dy1 - dy0) * dv2 - (dy2 - dy0) * dv1) / det;
  const c = (du1 * (dx2 - dx0) - du2 * (dx1 - dx0)) / det;
  const d = (du1 * (dy2 - dy0) - du2 * (dy1 - dy0)) / det;
  const e = dx0 - a * sx0 - c * sy0;
  const f = dy0 - b * sx0 - d * sy0;

  // Constant +0.95px outward pixel expansion seals ALL anti-aliased seams between adjacent narrow strips
  // (outer page boundary stays razor-clean because the caller clips to the exact page silhouette)
  const cx = (dx0 + dx1 + dx2) / 3;
  const cy = (dy0 + dy1 + dy2) / 3;
  const padPx = 0.95;
  const d0 = Math.hypot(dx0 - cx, dy0 - cy) || 1;
  const d1 = Math.hypot(dx1 - cx, dy1 - cy) || 1;
  const d2 = Math.hypot(dx2 - cx, dy2 - cy) || 1;
  const ex0 = dx0 + ((dx0 - cx) / d0) * padPx;
  const ey0 = dy0 + ((dy0 - cy) / d0) * padPx;
  const ex1 = dx1 + ((dx1 - cx) / d1) * padPx;
  const ey1 = dy1 + ((dy1 - cy) / d1) * padPx;
  const ex2 = dx2 + ((dx2 - cx) / d2) * padPx;
  const ey2 = dy2 + ((dy2 - cy) / d2) * padPx;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ex0, ey0);
  ctx.lineTo(ex1, ey1);
  ctx.lineTo(ex2, ey2);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(tex, 0, 0);
  ctx.restore();
}

function drawOpenBookBreezeFlutter(
  ctx: CanvasRenderingContext2D,
  toScreenX: (nx: number) => number,
  toScreenY: (ny: number) => number,
  drawW: number,
  drawH: number,
  dt: number,
  windTime: number,
  windIntensity: number,
  gustFactor: number,
  nightF: number,
  reducedMotion: boolean
): void {
  if (reducedMotion || !cachedBookLeftPageTex) return;

  const audioReact = readAudioReactivity();
  const windLevel = clamp01(audioReact.windLevel);
  const relaxF = clamp01(audioReact.relaxFactor);

  // --------------------------------------------------------------------------
  // INTERMITTENT WIND-CATCH CONTROLLER ("arada rüzgardan canlansın")
  // - Page mostly rests quietly on the saddlebag; every ~5.5–12s (or nudged by
  //   a passing desert gust), a breeze catches the free outer corner, lifts and
  //   ripples the full spine-locked sheet organically, then settles it back down.
  // - During Break (relaxFactor -> 1), breezes arrive rarer & softer (never leaps).
  // --------------------------------------------------------------------------
  const relaxRate = lerp(1.0, 0.45, relaxF);
  const windFreqBoost = lerp(0.72, 1.38, windLevel) + gustFactor * 0.55;

  if (!desertState.bookGustActive) {
    desertState.bookGustCooldown -= dt * windFreqBoost * relaxRate;
    const gustTrigger = gustFactor > 0.62 && desertState.bookGustCooldown < 2.4;
    if (desertState.bookGustCooldown <= 0 || gustTrigger) {
      desertState.bookGustActive = true;
      desertState.bookGustAge = 0;
      desertState.bookGustDuration = randRange(2.5, 4.1);
      desertState.bookGustStrength = randRange(0.72, 1.14);
      desertState.bookGustMode = Math.floor(nextRand() * 3); // 0: soft lift, 1: double flutter, 2: rolling wave
      desertState.bookGustPhase = randRange(0, Math.PI * 2);
    }
  } else {
    desertState.bookGustAge += dt;
    if (desertState.bookGustAge >= desertState.bookGustDuration) {
      desertState.bookGustActive = false;
      desertState.bookGustAge = 0;
      desertState.bookGustCooldown = randRange(5.5, 11.8);
    }
  }

  let burstEnv = 0;
  let burstRippleT = 0;
  let burstRippleB = 0;
  if (desertState.bookGustActive) {
    const p = clamp01(desertState.bookGustAge / Math.max(0.1, desertState.bookGustDuration));
    // Natural wind-catch envelope: brisk soft lift (0..0.20), organic flutter peak, unhurried settle (0.62..1)
    const attack = smoothstep(0.0, 0.20, p);
    const settle = Math.pow(1 - smoothstep(0.54, 1.0, p), 1.45);
    burstEnv = attack * settle * desertState.bookGustStrength;

    if (desertState.bookGustMode === 0) {
      // Gentle single breezy lift with a subtle mid-air shiver before settling
      burstRippleT = 0.78 + 0.22 * Math.sin(p * Math.PI * 3.2 + desertState.bookGustPhase);
      burstRippleB = 0.72 + 0.28 * Math.sin(p * Math.PI * 3.0 - 0.55 + desertState.bookGustPhase);
    } else if (desertState.bookGustMode === 1) {
      // Lively double-flutter catch in a desert gust
      burstRippleT =
        0.64 +
        0.36 *
          (0.74 * Math.sin(p * Math.PI * 5.2 + 0.3) +
            0.26 * Math.sin(p * Math.PI * 9.4 + desertState.bookGustPhase));
      burstRippleB =
        0.58 +
        0.42 *
          (0.74 * Math.sin(p * Math.PI * 5.0 - 0.55) +
            0.26 * Math.sin(p * Math.PI * 9.0 + desertState.bookGustPhase));
    } else {
      // Slow, graceful rolling parchment wave from spine out to the sun-lit corner
      burstRippleT = 0.70 + 0.30 * Math.sin(p * Math.PI * 4.0 + 0.2);
      burstRippleB = 0.66 + 0.34 * Math.sin(p * Math.PI * 4.0 - 0.75);
    }
  }

  // Calm ambient whisper between intermittent wind-catch events + lively peak during a gust
  const relaxCalmMul = lerp(1.0, 0.38, relaxF);
  const windScale = lerp(0.55, 1.18, windLevel);
  const ambientWhisper = clamp01(0.06 * clamp01(windIntensity) + 0.14 * gustFactor) * relaxCalmMul;
  const gustDrive = clamp01(ambientWhisper + burstEnv * windScale * relaxCalmMul);
  if (gustDrive <= 0.015) return;

  // Noticeable, lifelike 3D lift during intermittent gusts (~20–32px on 900p, 100% spine-locked!)
  const maxLiftPx = drawH * (0.0045 + 0.0285 * gustDrive);
  const waveFreq = (2.8 + windLevel * 1.3 + gustFactor * 1.1) * lerp(1.0, 0.74, relaxF);
  const lightMul = 1 - nightF * 0.52;

  for (let i = 0; i <= BOOK_PAGE_STRIPS; i++) {
    const u = i / BOOK_PAGE_STRIPS;
    const restTop = sampleDesertBookLeftPageNorm(u, 0);
    const restBot = sampleDesertBookLeftPageNorm(u, 1);

    const rtx = toScreenX(restTop.nx);
    const rty = toScreenY(restTop.ny);
    const rbx = toScreenX(restBot.nx);
    const rby = toScreenY(restBot.ny);

    bookRestTopX[i] = rtx;
    bookRestTopY[i] = rty;
    bookRestBotX[i] = rbx;
    bookRestBotY[i] = rby;

    // Strictly 0 at spine (u = 0) so the sheet remains physically welded to the binding crease
    const envTop = Math.pow(u, 1.52);
    const envBot = Math.pow(u, 1.68);
    const phaseTop = windTime * waveFreq - u * 3.15;
    const phaseBot = phaseTop - 0.52;

    const waveTravelTop =
      0.66 + 0.34 * (0.72 * Math.sin(phaseTop) + 0.28 * Math.sin(phaseTop * 1.75 + 0.9));
    const waveTravelBot =
      0.62 + 0.38 * (0.72 * Math.sin(phaseBot) + 0.28 * Math.sin(phaseBot * 1.75 + 0.9));

    const rippleT = burstEnv > 0.02 ? lerp(waveTravelTop, burstRippleT * (0.72 + 0.28 * waveTravelTop), clamp01(burstEnv)) : waveTravelTop;
    const rippleB = burstEnv > 0.02 ? lerp(waveTravelBot, burstRippleB * (0.72 + 0.28 * waveTravelBot), clamp01(burstEnv)) : waveTravelBot;

    // Diagonal wind peel: top outer corner catches the breeze highest, bottom corner follows smoothly
    const liftT = Math.max(0, maxLiftPx * envTop * rippleT);
    const liftB = Math.max(0, maxLiftPx * envBot * rippleB * 0.48);

    // Paper arc-length foreshortening: as the outer edge lifts up, it curls naturally inward toward spine
    const aspectCorr = (drawW / Math.max(1, drawH)) * 0.56;
    const curlInT = liftT * (0.34 + 0.12 * u) * aspectCorr;
    const curlInB = liftB * (0.28 + 0.08 * u) * aspectCorr;

    bookLiftTop[i] = liftT;
    bookTopX[i] = rtx + curlInT;
    bookTopY[i] = rty - liftT;
    bookBotX[i] = rbx + curlInB;
    bookBotY[i] = rby - liftB;
  }

  ctx.save();
  ctx.globalAlpha = 1.0;
  ctx.globalCompositeOperation = 'source-over';

  // 1. Soft darkening cast shadow on the resting page underneath, anchored cleanly at the spine
  const shadowGrad = ctx.createLinearGradient(
    bookRestTopX[0],
    bookRestTopY[0],
    bookRestTopX[BOOK_PAGE_STRIPS],
    bookRestTopY[BOOK_PAGE_STRIPS]
  );
  const shPeak = clamp01(0.42 * gustDrive * lightMul);
  shadowGrad.addColorStop(0.0, 'rgba(34, 19, 8, 0)');
  shadowGrad.addColorStop(0.22, `rgba(34, 19, 8, ${(shPeak * 0.42).toFixed(3)})`);
  shadowGrad.addColorStop(0.74, `rgba(34, 19, 8, ${(shPeak * 0.92).toFixed(3)})`);
  shadowGrad.addColorStop(1.0, `rgba(34, 19, 8, ${shPeak.toFixed(3)})`);

  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.moveTo(bookRestTopX[0], bookRestTopY[0]);
  for (let i = 1; i <= BOOK_PAGE_STRIPS; i++) {
    ctx.lineTo(bookRestTopX[i], bookRestTopY[i] + bookLiftTop[i] * 0.09);
  }
  for (let i = BOOK_PAGE_STRIPS; i >= 0; i--) {
    ctx.lineTo(bookRestBotX[i], bookRestBotY[i]);
  }
  ctx.closePath();
  ctx.fill();

  // 2. Build exact continuous outer silhouette of the lifted leaf:
  //    First fill with 100% SOLID OPAQUE parchment base (guarantees ZERO transparency or sand/text bleed-through),
  //    then clip to this silhouette and stamp all 100% opaque photo-textured strips + wave shading cleanly inside!
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(bookTopX[0], bookTopY[0]);
  for (let i = 1; i <= BOOK_PAGE_STRIPS; i++) {
    ctx.lineTo(bookTopX[i], bookTopY[i]);
  }
  for (let i = BOOK_PAGE_STRIPS; i >= 0; i--) {
    ctx.lineTo(bookBotX[i], bookBotY[i]);
  }
  ctx.closePath();

  const solidBaseGrad = ctx.createLinearGradient(
    bookTopX[0],
    bookTopY[0],
    bookTopX[BOOK_PAGE_STRIPS],
    bookTopY[BOOK_PAGE_STRIPS]
  );
  solidBaseGrad.addColorStop(0.0, 'rgb(184, 165, 134)');
  solidBaseGrad.addColorStop(0.16, 'rgb(220, 204, 174)');
  solidBaseGrad.addColorStop(0.65, 'rgb(232, 217, 188)');
  solidBaseGrad.addColorStop(1.0, 'rgb(238, 224, 196)');
  ctx.fillStyle = solidBaseGrad;
  ctx.fill();

  ctx.clip();

  // 2b. Continuous spine-locked 100% opaque photo-mapped parchment sheet
  const tex = cachedBookLeftPageTex;
  const texW = tex.width;
  const texH = tex.height;
  for (let i = 0; i < BOOK_PAGE_STRIPS; i++) {
    const sx0 = (i / BOOK_PAGE_STRIPS) * (texW - 1);
    const sx1 = ((i + 1) / BOOK_PAGE_STRIPS) * (texW - 1);
    const sy0 = 0;
    const sy1 = texH - 1;

    drawAffineTexturedTriangle(
      ctx,
      tex,
      sx0,
      sy0,
      sx1,
      sy0,
      sx1,
      sy1,
      bookTopX[i],
      bookTopY[i],
      bookTopX[i + 1],
      bookTopY[i + 1],
      bookBotX[i + 1],
      bookBotY[i + 1]
    );
    drawAffineTexturedTriangle(
      ctx,
      tex,
      sx0,
      sy0,
      sx1,
      sy1,
      sx0,
      sy1,
      bookTopX[i],
      bookTopY[i],
      bookBotX[i + 1],
      bookBotY[i + 1],
      bookBotX[i],
      bookBotY[i]
    );
  }

  // 3. Wave-curvature sunlit crest & trough shading over the continuous solid sheet
  for (let i = 1; i < BOOK_PAGE_STRIPS; i++) {
    const slope = (bookLiftTop[i + 1] - bookLiftTop[i - 1]) / Math.max(1, maxLiftPx);
    const u = i / BOOK_PAGE_STRIPS;
    const fade = smoothstep(0.08, 0.34, u);
    const toneA = clamp01(Math.abs(slope) * 0.54 * gustDrive * fade * lightMul);
    if (toneA < 0.008) continue;

    ctx.fillStyle =
      slope > 0
        ? `rgba(255, 250, 232, ${(toneA * 0.56).toFixed(3)})`
        : `rgba(72, 44, 18, ${(toneA * 0.44).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(bookTopX[i], bookTopY[i]);
    ctx.lineTo(bookTopX[i + 1], bookTopY[i + 1]);
    ctx.lineTo(bookBotX[i + 1], bookBotY[i + 1]);
    ctx.lineTo(bookBotX[i], bookBotY[i]);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 4. Crisp solid paper-thickness rim along the lifted top & outer edge (subtle underside lip + sunlit top edge)
  const rimAlpha = clamp01(0.68 * gustDrive * lightMul);
  if (rimAlpha > 0.015) {
    ctx.strokeStyle = `rgba(116, 88, 54, ${(rimAlpha * 0.55).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.15, drawH * 0.0016);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(bookTopX[0], bookTopY[0] + 0.6);
    for (let i = 1; i <= BOOK_PAGE_STRIPS; i++) {
      ctx.lineTo(bookTopX[i], bookTopY[i] + 0.6);
    }
    ctx.lineTo(bookBotX[BOOK_PAGE_STRIPS], bookBotY[BOOK_PAGE_STRIPS] + 0.6);
    ctx.stroke();

    const rimGrad = ctx.createLinearGradient(
      bookTopX[0],
      bookTopY[0],
      bookTopX[BOOK_PAGE_STRIPS],
      bookTopY[BOOK_PAGE_STRIPS]
    );
    rimGrad.addColorStop(0.0, 'rgba(248, 238, 214, 0)');
    rimGrad.addColorStop(0.18, `rgba(255, 248, 230, ${(rimAlpha * 0.72).toFixed(3)})`);
    rimGrad.addColorStop(1.0, `rgba(255, 252, 240, ${rimAlpha.toFixed(3)})`);
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = Math.max(1.0, drawH * 0.0013);
    ctx.beginPath();
    ctx.moveTo(bookTopX[0], bookTopY[0]);
    for (let i = 1; i <= BOOK_PAGE_STRIPS; i++) {
      ctx.lineTo(bookTopX[i], bookTopY[i]);
    }
    ctx.lineTo(bookBotX[BOOK_PAGE_STRIPS], bookBotY[BOOK_PAGE_STRIPS]);
    ctx.stroke();
  }

  ctx.restore();
}

// ============================================================================
// MAIN ÇÖL İNZİVASI 2.5D PHOTO-INTEGRATED RENDERER
// ============================================================================

function renderDesertRetreatPhotoScene(
  p: SanctuaryRenderParams,
  bgImg: HTMLImageElement
): void {
  const { ctx, W, H, windTime, windStrength, palette } = p;
  const natW = bgImg.naturalWidth;
  const natH = bgImg.naturalHeight;
  const reducedMotion = prefersReducedMotion();

  ensureParticlePools();
  ensureDerivedPhotoPatches(bgImg);

  let dt = 0.016;
  if (desertState.lastWindTime >= 0) {
    const rawDt = windTime - desertState.lastWindTime;
    if (rawDt > 0 && rawDt < 0.25) {
      dt = Math.max(0.001, Math.min(0.05, rawDt));
    }
  }
  desertState.lastWindTime = windTime;

  const isSleeping = Boolean(p.isSleeping);
  const isActivityRunning = p.isActivityRunning ?? !isSleeping;
  const isCalmPaused = !isActivityRunning || isSleeping;

  const sessionProgress = clamp01(p.sessionProgress ?? 0);
  const totalSec = Math.max(20, p.sessionTotalSeconds ?? 1500);

  // 1. LOCKED PANORAMIC OBJECT-COVER COORDINATE BOX (shared SceneStage math; zero drift across desktop & mobile!)
  const desertFocal = resolveDesertFocalPoint(W, H, natW, natH);
  const baseStageRect = computeCoverStageRect(W, H, natW, natH, desertFocal.focalX, desertFocal.focalY);
  const stageRect = computePanoramicCoverStageRect(
    W,
    H,
    natW,
    natH,
    desertFocal.focalX,
    desertFocal.focalY,
    p.cameraPanX ?? 0
  );
  const drawW = stageRect.renderWidth;
  const drawH = stageRect.renderHeight;
  const imgX = stageRect.offsetX;
  const imgY = stageRect.offsetY;
  // Keep world-locked entities (caravan, mirage, birds, lizard) anchored to unpanned world bounds so panning never slides them
  const visibleBounds = baseStageRect.visibleBounds;

  // Step authoritative shared Desert Wind Bus (`baseWind = 0.25`, 8–14s natural desert gusts)
  setDesertEventWindBoost(0);
  const windBus = stepDesertWindBus(dt, reducedMotion);
  const windIntensity = windBus.intensity;
  const gustFactor = windBus.gustFactor;

  const toScreenX = (nx: number) => imgX + nx * drawW;
  const toScreenY = (ny: number) => imgY + ny * drawH;

  const nightF = clamp01(palette.nightFactor);
  const sunsetF = clamp01(
    Math.max(0, 1 - Math.abs(palette.daylightFactor - 0.36) * 2.5) * (1 - nightF * 0.78)
  );
  const mistF = clamp01(palette.mistAlpha * 0.72);

  // Sync exact locked photo box to <FireAtmosphere />
  p.onPhotoBounds?.(imgX, imgY, drawW, drawH, nightF, sunsetF);

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = isMobileOrNativePlatform() ? 'medium' : 'high';

  // 2. FULL-BLEED LOCKED DESERT PHOTOGRAPH (viewport-cropped for 4x faster Android GPU performance)
  drawCroppedCoverImage(ctx, bgImg, imgX, imgY, drawW, drawH, W, H);

  // 2b. RARE NATURE MOMENT (every 2.5–4.5 min): Subtle sunlit horizon heat-shimmer mirage
  //     Strictly above middle/right sunlit dune ridge; BEFORE caravan, tent, dervish & campfire!
  drawSunlitHorizonHeatMirage(
    ctx,
    bgImg,
    natW,
    natH,
    toScreenX,
    toScreenY,
    drawW,
    drawH,
    visibleBounds,
    dt,
    windTime,
    nightF,
    sunsetF,
    reducedMotion
  );

  // 3. DISTANT DUNE-CREST SAND PLUME (every 20–40s, 4–6s golden sand veil streaming right -> left)
  dunePlumeCtrl.stepAndDraw(
    ctx,
    toScreenX,
    toScreenY,
    drawW,
    drawH,
    dt,
    windIntensity,
    nightF,
    sunsetF,
    reducedMotion
  );

  // 4. ZERO-SLIP HORIZON CAMEL CARAVAN (Walk -> Kneel/Rest -> Walk, progress 0 -> 1 inside visibleBounds)
  const caravanLive = drawHorizonCamelCaravan(
    ctx,
    toScreenX,
    toScreenY,
    W,
    imgX,
    drawW,
    drawH,
    visibleBounds,
    sessionProgress,
    totalSec,
    dt,
    windTime,
    windIntensity,
    isCalmPaused,
    sunsetF,
    nightF,
    mistF,
    reducedMotion
  );
  setDesertCaravanAudioState(caravanLive.isActivelyWalking, caravanLive.leadNX);

  // Publish live locked coordinate snapshot for hidden `?test=koordinat` / `Shift+Alt+G` overlay
  publishDesertDebugState({
    campfireCX: CAMPFIRE_CX,
    campfireBaseY: CAMPFIRE_BASE_Y,
    caravanStartNX: caravanLive.startNX,
    caravanEndNX: caravanLive.endNX,
    caravanHorizonStartY: sampleDesertHorizonNY(caravanLive.startNX),
    caravanHorizonMidY: sampleDesertHorizonNY((caravanLive.startNX + caravanLive.endNX) * 0.5),
    caravanHorizonEndY: sampleDesertHorizonNY(caravanLive.endNX),
    caravanLeadNX: caravanLive.leadNX,
    bushSlots: [],
    lizardCorridor: sandLizardCtrl.getDebugCorridor(visibleBounds),
    stageRect,
  });

  // 5. WHISPER-SUBTLE GUST FLEX STRICTLY ON SUNLIT OUTER TENT FABRIC EDGE (dark interior, poles & stones 100% locked)
  //    Smoothly scales with col_wind slider (`windMul = 0.2 + windLevel * 1.1`); 5-min dry bush timer stays untouched!
  const desertAudioReact = stepAudioReactivity(dt);
  const tentWindMul =
    desertAudioReact.activeVenue === 'col_inzivasi' ? desertAudioReact.windMul : 1.0;
  if (cachedTentLeftCurtainPatch) {
    drawMaskedBurlapWave(
      ctx,
      cachedTentLeftCurtainPatch,
      TENT_LEFT_BOX,
      toScreenX,
      toScreenY,
      drawW,
      drawH,
      windTime + 0.55,
      clamp01(windIntensity * tentWindMul),
      clamp01(gustFactor * tentWindMul),
      nightF,
      reducedMotion
    );
  }

  // 6. DERVISH FOREGROUND OCCLUSION (100% opaque solid cutout over caravan) + SHOULDER BREATHING + SASH SWAY
  if (cachedDervishHorizonMask) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.drawImage(
      cachedDervishHorizonMask,
      toScreenX(OCCLUDE_BOX.x),
      toScreenY(OCCLUDE_BOX.y),
      OCCLUDE_BOX.w * drawW,
      OCCLUDE_BOX.h * drawH
    );
    ctx.restore();
  }

  if (cachedUpperBackBreathPatch) {
    const breathEnv = sampleCalmBreathingEnvelope(windTime, reducedMotion);
    if (breathEnv > 0.0005) {
      const waistPivotX = toScreenX(0.724);
      const waistPivotY = toScreenY(0.680);
      const scaleX = 1 + breathEnv * 0.006;
      const scaleY = 1 + breathEnv * 0.014;
      const liftY = -breathEnv * 1.5 * (drawH / 900);

      ctx.save();
      ctx.translate(waistPivotX, waistPivotY + liftY);
      ctx.scale(scaleX, scaleY);
      ctx.drawImage(
        cachedUpperBackBreathPatch,
        toScreenX(BREATH_BOX.x) - waistPivotX,
        toScreenY(BREATH_BOX.y) - waistPivotY,
        BREATH_BOX.w * drawW,
        BREATH_BOX.h * drawH
      );
      ctx.restore();
    }
  }

  // Delicate wind-gust sway strictly on the hanging white turban sash tail (head/torso 100% stationary!)
  if (cachedTurbanTailPatch && !reducedMotion && gustFactor > 0.04) {
    const pivotX = toScreenX(0.730);
    const pivotY = toScreenY(0.388);
    const flutter = Math.sin(windTime * 3.8) * 0.35 + Math.sin(windTime * 6.4 + 1.1) * 0.25;
    // Breeze from right pushes hanging cloth tail gently clockwise (leftward at bottom tip!)
    const rotRad = (0.016 + 0.012 * flutter) * gustFactor;
    ctx.save();
    ctx.translate(pivotX, pivotY);
    ctx.rotate(rotRad);
    ctx.drawImage(
      cachedTurbanTailPatch,
      toScreenX(TURBAN_TAIL_BOX.x) - pivotX,
      toScreenY(TURBAN_TAIL_BOX.y) - pivotY,
      TURBAN_TAIL_BOX.w * drawW,
      TURBAN_TAIL_BOX.h * drawH
    );
    ctx.restore();
  }

  // Ultra-subtle wind-gust fabric ripple strictly on outer right robe hem edge (torso/ground 100% locked!)
  if (cachedRobeHemPatch && !reducedMotion && gustFactor > 0.12) {
    const scalePx = drawH / 900;
    const ripple =
      Math.sin(windTime * 4.6 + 0.8) * 0.55 + Math.sin(windTime * 7.8 + 1.9) * 0.45;
    const shiftX = -(0.8 + 1.1 * (0.5 + 0.5 * ripple)) * gustFactor * scalePx;
    ctx.save();
    ctx.globalAlpha = clamp01(0.75 * gustFactor);
    ctx.drawImage(
      cachedRobeHemPatch,
      toScreenX(ROBE_HEM_BOX.x) + shiftX,
      toScreenY(ROBE_HEM_BOX.y),
      ROBE_HEM_BOX.w * drawW,
      ROBE_HEM_BOX.h * drawH
    );
    ctx.restore();
  }

  // 6b. WIND-SYNCED OPEN BOOK LEFT PAGE WAVE FLUTTER (spine-locked, before time-of-day grading so exposure matches Day/Sunset/Night)
  drawOpenBookBreezeFlutter(
    ctx,
    toScreenX,
    toScreenY,
    drawW,
    drawH,
    dt,
    windTime,
    windIntensity,
    gustFactor,
    nightF,
    reducedMotion
  );

  // 6c. White-stone sand cover & wind-swept golden particles are rendered in DOM <DesertStoneSandCover />
  //     inside <SceneStage> at z-index: 6 strictly above the background canvas (zero clipping, zero double-stacking).

  // 7. SOARING DESERT BIRDS (every 30–60s — Solitary Hawk OR 2–3 Distant Birds, cloudless blue sky!)
  skyBirdsCtrl.stepAndDraw(
    ctx,
    toScreenX,
    toScreenY,
    drawH,
    dt,
    windTime,
    nightF,
    sunsetF,
    reducedMotion,
    visibleBounds
  );

  // 8. SUBTLE AFTERNOON (İKİNDİ) LIGHT MATURATION ACROSS PROGRESS 0% -> 100%
  if (nightF < 0.72 && sessionProgress > 0.05) {
    const dayAllow = clamp01(1 - nightF * 1.25);
    const ikindiT = smoothstep(0.08, 1.0, sessionProgress) * dayAllow;
    const lateQuarterT = smoothstep(0.62, 1.0, sessionProgress) * dayAllow;
    const horizonY = toScreenY(0.425);

    ctx.save();
    const skyDeepGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    const skyDeepAlpha = clamp01(0.075 * ikindiT + 0.055 * lateQuarterT);
    skyDeepGrad.addColorStop(0.0, `rgba(14, 52, 118, ${skyDeepAlpha.toFixed(3)})`);
    skyDeepGrad.addColorStop(0.62, `rgba(22, 70, 138, ${(skyDeepAlpha * 0.45).toFixed(3)})`);
    skyDeepGrad.addColorStop(1.0, 'rgba(32, 86, 148, 0)');
    ctx.fillStyle = skyDeepGrad;
    ctx.fillRect(0, 0, W, horizonY);

    const sandWarmGrad = ctx.createLinearGradient(0, horizonY - drawH * 0.06, 0, H);
    const sandWarmAlpha = clamp01(0.055 * ikindiT + 0.075 * lateQuarterT);
    sandWarmGrad.addColorStop(0.0, 'rgba(238, 166, 72, 0)');
    sandWarmGrad.addColorStop(0.24, `rgba(234, 152, 56, ${sandWarmAlpha.toFixed(3)})`);
    sandWarmGrad.addColorStop(0.68, `rgba(222, 132, 42, ${(sandWarmAlpha * 0.82).toFixed(3)})`);
    sandWarmGrad.addColorStop(1.0, `rgba(202, 114, 34, ${(sandWarmAlpha * 0.56).toFixed(3)})`);
    ctx.fillStyle = sandWarmGrad;
    ctx.fillRect(0, horizonY - drawH * 0.06, W, H - (horizonY - drawH * 0.06));
    ctx.restore();
  }

  // 8b. UNIFIED TIME-OF-DAY & CLIMATE GRADING
  if (sunsetF > 0.04) {
    ctx.save();
    const sunGrad = ctx.createLinearGradient(0, 0, 0, H);
    sunGrad.addColorStop(0.0, `rgba(116, 48, 36, ${(sunsetF * 0.24).toFixed(3)})`);
    sunGrad.addColorStop(0.38, `rgba(232, 114, 44, ${(sunsetF * 0.28).toFixed(3)})`);
    sunGrad.addColorStop(0.56, `rgba(210, 112, 42, ${(sunsetF * 0.16).toFixed(3)})`);
    sunGrad.addColorStop(1.0, `rgba(54, 26, 14, ${(sunsetF * 0.22).toFixed(3)})`);
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  if (nightF > 0.04) {
    ctx.save();
    const nightGrad = ctx.createLinearGradient(0, 0, 0, H);
    nightGrad.addColorStop(0.0, `rgba(7, 14, 34, ${(nightF * 0.72).toFixed(3)})`);
    nightGrad.addColorStop(0.42, `rgba(12, 22, 46, ${(nightF * 0.62).toFixed(3)})`);
    nightGrad.addColorStop(1.0, `rgba(10, 14, 24, ${(nightF * 0.56).toFixed(3)})`);
    ctx.fillStyle = nightGrad;
    ctx.fillRect(0, 0, W, H);

    for (let i = 0; i < DESERT_NIGHT_STARS.length; i++) {
      const st = DESERT_NIGHT_STARS[i];
      const tw = reducedMotion
        ? 0.78
        : 0.52 + 0.48 * Math.sin(windTime * (1.1 + (i % 4) * 0.28) + st.ph);
      const a = clamp01(nightF * tw * 0.78 * (1 - p.rainIntensity * 0.75));
      if (a <= 0.03) continue;
      ctx.fillStyle = `rgba(228, 238, 255, ${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(toScreenX(st.x), toScreenY(st.y), st.r * (drawH / 900), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if (mistF > 0.06) {
    ctx.save();
    const hY = toScreenY(0.422);
    const mistGrad = ctx.createLinearGradient(0, hY - drawH * 0.14, 0, hY + drawH * 0.18);
    mistGrad.addColorStop(0.0, 'rgba(232, 218, 194, 0)');
    mistGrad.addColorStop(0.48, `rgba(234, 218, 192, ${(mistF * 0.24).toFixed(3)})`);
    mistGrad.addColorStop(1.0, 'rgba(232, 218, 194, 0)');
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, hY - drawH * 0.14, W, drawH * 0.32);
    ctx.restore();
  }

  // 9. LIVE HORIZON HEAT MIRAGE / DESERT SHIMMER (daylight only)
  if (!reducedMotion && nightF < 0.55 && p.rainIntensity < 0.3) {
    const mirageSprite = getMirageBandSprite();
    const mirageVis = clamp01((1 - nightF * 1.6) * (1 - p.rainIntensity * 2.5));
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const bands = [
      { cx: 0.38, cy: 0.421, w: 0.26, h: 0.022, spd: 0.48, ph: 0.4, a: 0.095 },
      { cx: 0.56, cy: 0.426, w: 0.24, h: 0.020, spd: 0.39, ph: 2.1, a: 0.085 },
      { cx: 0.84, cy: 0.417, w: 0.26, h: 0.022, spd: 0.44, ph: 3.9, a: 0.092 },
    ];
    for (let i = 0; i < bands.length; i++) {
      const b = bands[i];
      const driftX = Math.sin(windTime * b.spd + b.ph) * drawW * 0.018;
      const shimmerY = Math.cos(windTime * (b.spd * 3.1) + b.ph) * drawH * 0.0022;
      const pulse = 0.62 + 0.38 * Math.sin(windTime * (b.spd * 2.2) + b.ph);
      const bw = b.w * drawW;
      const bh = b.h * drawH;
      ctx.globalAlpha = clamp01(b.a * pulse * mirageVis);
      ctx.drawImage(
        mirageSprite,
        toScreenX(b.cx) + driftX - bw * 0.5,
        toScreenY(b.cy) + shimmerY - bh * 0.5,
        bw,
        bh
      );
    }
    ctx.restore();
  }

  // 10. VISIBLY FLOWING RIGHT-TO-LEFT GROUND-SKIMMING SAND STREAMS & GLINTING GRAINS
  stepAndDrawGroundSandFlow(
    ctx,
    toScreenX,
    toScreenY,
    drawW,
    drawH,
    dt,
    windTime,
    windIntensity,
    gustFactor,
    nightF,
    sunsetF,
    reducedMotion
  );

  // 11. CAMOUFLAGED DESERT SAND LIZARD (every 70–130s, open foreground sand only, zero-slip stop/freeze/dart)
  sandLizardCtrl.stepAndDraw(
    ctx,
    toScreenX,
    toScreenY,
    drawH,
    dt,
    windIntensity,
    isCalmPaused,
    nightF,
    sunsetF,
    reducedMotion,
    visibleBounds
  );

  // 12. PERCHING SAND-COLORED DESERT BIRD (every 50–90s, rests 6–12s on stone/sand/pole)
  perchBirdCtrl.stepAndDraw(
    ctx,
    toScreenX,
    toScreenY,
    drawH,
    dt,
    nightF,
    sunsetF,
    reducedMotion,
    visibleBounds
  );

  // 14. GENUINELY BURNING 22-PARTICLE CAMPFIRE, DAYTIME SMOKE, SPARKS (0.5–1.5s) & HEAT SHIMMER
  stepAndDrawLiveCampfire(
    ctx,
    toScreenX,
    toScreenY,
    drawW,
    drawH,
    dt,
    windTime,
    windIntensity,
    gustFactor,
    nightF,
    sunsetF,
    reducedMotion
  );

  // 15. OPTIONAL LIGHT RAIN (only if user explicitly picks Rain weather)
  if (p.rainIntensity > 0.04) {
    const rainF = clamp01(p.rainIntensity);
    const rScale = drawH / 900;
    ctx.save();
    ctx.lineCap = 'round';
    const count = Math.round(68 * clamp01(rainF * 1.1));
    const slant = -(0.12 + windIntensity * 0.14 + windStrength * 0.04);
    for (let i = 0; i < count; i++) {
      const layer = i % 2;
      const spd = layer === 0 ? 0.62 + (i % 5) * 0.06 : 0.94 + (i % 4) * 0.08;
      const xFrac = (((i * 0.173 - windTime * (0.06 + layer * 0.04)) % 1.08) + 1.08) % 1.08 - 0.04;
      const yFrac = (((i * 0.241 + windTime * spd) % 1.08) + 1.08) % 1.08 - 0.04;
      const rx = xFrac * W;
      const ry = yFrac * H;
      const len = (layer === 0 ? 15 : 23) * rScale;
      const alpha = clamp01(rainF * (layer === 0 ? 0.16 : 0.24) * (1 - nightF * 0.2));
      ctx.strokeStyle = `rgba(214, 228, 242, ${alpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.65, (layer === 0 ? 0.72 : 1.0) * rScale);
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + len * slant, ry + len);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 16. TOP-SKY & BOTTOM-LEFT CONTRAST PROTECTION SCRIMS (timer, Sade Mod & quote card always crisp)
  {
    const topScrimH = Math.max(120, H * 0.24);
    const topGrad = ctx.createLinearGradient(0, 0, 0, topScrimH);
    const topPeak = 0.34 * (1 - nightF * 0.55);
    topGrad.addColorStop(0.0, `rgba(7, 16, 30, ${topPeak.toFixed(3)})`);
    topGrad.addColorStop(0.45, `rgba(7, 16, 30, ${(topPeak * 0.42).toFixed(3)})`);
    topGrad.addColorStop(1.0, 'rgba(7, 16, 30, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, W, topScrimH);

    const blR = Math.max(260, Math.min(W, H) * 0.52);
    const blGrad = ctx.createRadialGradient(0, H, 10, 0, H, blR);
    blGrad.addColorStop(0.0, `rgba(14, 10, 6, ${(0.28 * (1 - nightF * 0.4)).toFixed(3)})`);
    blGrad.addColorStop(0.55, `rgba(14, 10, 6, ${(0.11 * (1 - nightF * 0.4)).toFixed(3)})`);
    blGrad.addColorStop(1.0, 'rgba(14, 10, 6, 0)');
    ctx.fillStyle = blGrad;
    ctx.fillRect(0, H - blR, blR, blR);
  }

  // 17. Subtle serenity vignette when paused/sleeping
  if (isCalmPaused) {
    const vig = getPauseVignette();
    ctx.save();
    ctx.globalAlpha = isSleeping ? 0.30 : 0.10;
    ctx.drawImage(vig, 0, 0, W, H);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Attempts to render the live 2.5D Çöl İnzivası photo scene.
 * Returns true if rendered, or false while lazy-loading.
 */
export function tryRenderDesertRetreat(p: SanctuaryRenderParams): boolean {
  const bgImg = getCachedImage(COL_INZIVASI_BG_URL);
  if (!bgImg) {
    return false;
  }
  try {
    renderDesertRetreatPhotoScene(p, bgImg);
    return true;
  } catch (err) {
    if (import.meta.env.DEV) {
      console.warn('[İnziva] Çöl 2.5D render hatası:', err);
    }
    return false;
  }
}
