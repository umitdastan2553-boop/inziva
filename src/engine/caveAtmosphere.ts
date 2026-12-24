// ============================================================================
// ORGANIC MAĞARA ATMOSPHERE & SEAMLESS EDGELESS CAMPFIRE ENGINE
// - Zero hard edges, zero clipping boxes, zero flat horizontal cutlines:
//   every flame, glow, smoke wisp, spark, shimmer, and mist layer uses soft
//   radial-gradient falloff to alpha: 0 inside generous sprite margins.
// - Pre-allocated particle pools (zero per-frame heap allocations) for 60 FPS
//   offline Capacitor APK performance.
// - Full `prefers-reduced-motion: reduce` support.
// - Never draws extra valley/sky birds (timer birds stay 100% untouched).
// ============================================================================

import { getCaveDryDripCount } from './caveDripBus';
import {
  createRareTimedEventState,
  stepRareTimedEvent,
} from './rareNatureEventBus';
import { stepAudioReactivity } from '../utils/audioReactivity';

const caveValleyCloudEvent = createRareTimedEventState(240, 360);
let cachedCave3PValleyShadowWork: HTMLCanvasElement | null = null;
let cachedCave3PValleyShadowMask: HTMLCanvasElement | null = null;

function ensureCave3PValleyShadowCanvases(): {
  work: HTMLCanvasElement;
  mask: HTMLCanvasElement;
} | null {
  if (typeof document === 'undefined') return null;
  const W = 200;
  const H = 120;
  if (!cachedCave3PValleyShadowWork) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    cachedCave3PValleyShadowWork = c;
  }
  if (!cachedCave3PValleyShadowMask) {
    const m = document.createElement('canvas');
    m.width = W;
    m.height = H;
    const g = m.getContext('2d');
    if (g) {
      // Wide organic feathered ellipse strictly matching the distant valley opening in /magara-bg.jpg
      // Fades cleanly to alpha=0 well before touching cave interior walls, ceiling overhang, or floor!
      g.save();
      g.translate(W * 0.5, H * 0.52);
      g.scale(1, H / W);
      const rg = g.createRadialGradient(0, 0, W * 0.14, 0, 0, W * 0.49);
      rg.addColorStop(0.0, 'rgba(255, 255, 255, 1)');
      rg.addColorStop(0.46, 'rgba(255, 255, 255, 0.86)');
      rg.addColorStop(0.76, 'rgba(255, 255, 255, 0.28)');
      rg.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
      g.fillStyle = rg;
      g.beginPath();
      g.arc(0, 0, W * 0.5, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    cachedCave3PValleyShadowMask = m;
  }
  return { work: cachedCave3PValleyShadowWork, mask: cachedCave3PValleyShadowMask };
}

/**
 * Rare 4–6 min slow mountain cloud shadow gliding strictly across the distant rocky/wooded
 * valley outside the cave opening (10–14s duration).
 * - Strictly excludes cave interior rock walls, campfire, dervish & 1st-person hands.
 * - Zero hard edges (wide feathered mask fading smoothly to alpha=0).
 * - Never touches timer birds or adds any extra birds!
 */
export function drawCaveValleyMountainCloudShadow(params: {
  ctx: CanvasRenderingContext2D;
  regionX: number;
  regionY: number;
  regionW: number;
  regionH: number;
  dt: number;
  nightF: number;
  overcastF: number;
  reducedMotion: boolean;
  /** True for 3P unclipped photo scene (uses feathered offscreen mask); false for 1P already clipped to cave mouth */
  useFeatheredOffscreenMask: boolean;
}): void {
  const {
    ctx,
    regionX,
    regionY,
    regionW,
    regionH,
    dt,
    nightF,
    overcastF,
    reducedMotion,
    useFeatheredOffscreenMask,
  } = params;

  const isValleyLit = nightF < 0.55;
  const prog = stepRareTimedEvent({
    scene: 'magara',
    state: caveValleyCloudEvent,
    dt,
    minIntervalSec: 240,
    maxIntervalSec: 360,
    minDurationSec: 10,
    maxDurationSec: 14,
    canTriggerNaturally: isValleyLit && overcastF < 0.65,
    canTriggerManually: isValleyLit,
    cancelIf: !isValleyLit,
  });

  if (prog < 0) return;

  const bell = Math.pow(Math.sin(Math.PI * clamp01(prog)), 1.25);
  const dayScale = clamp01(1 - nightF * 1.65) * (1 - overcastF * 0.45);
  const intensity = clamp01(bell * Math.max(caveValleyCloudEvent.wasManual ? 0.45 : 0, dayScale));
  if (intensity <= 0.004) return;

  const sweepU = reducedMotion ? 0.5 : lerp(-0.34, 1.34, clamp01(prog));
  const peakA = 0.21 * intensity;

  if (useFeatheredOffscreenMask) {
    const off = ensureCave3PValleyShadowCanvases();
    if (!off) return;
    const wctx = off.work.getContext('2d');
    if (!wctx) return;
    const ow = off.work.width;
    const oh = off.work.height;

    wctx.clearRect(0, 0, ow, oh);
    wctx.globalCompositeOperation = 'source-over';

    // Wide soft diagonal mountain cloud shadow gliding smoothly across the valley slopes
    const cx = ow * sweepU;
    const cy = oh * 0.54;
    const rx = ow * 0.58;
    const ry = oh * 0.64;

    wctx.save();
    wctx.translate(cx, cy);
    wctx.rotate(-0.18);
    wctx.scale(1, ry / Math.max(1, rx));
    const sg = wctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
    sg.addColorStop(0.0, `rgba(22, 32, 46, ${peakA.toFixed(3)})`);
    sg.addColorStop(0.52, `rgba(26, 36, 50, ${(peakA * 0.64).toFixed(3)})`);
    sg.addColorStop(0.84, `rgba(28, 38, 52, ${(peakA * 0.20).toFixed(3)})`);
    sg.addColorStop(1.0, 'rgba(28, 38, 52, 0)');
    wctx.fillStyle = sg;
    wctx.beginPath();
    wctx.arc(0, 0, rx, 0, Math.PI * 2);
    wctx.fill();
    wctx.restore();

    // Mask cleanly with wide 0-edge elliptical valley feather so cave rocks NEVER darken
    wctx.globalCompositeOperation = 'destination-in';
    wctx.drawImage(off.mask, 0, 0, ow, oh);
    wctx.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(off.work, regionX, regionY, regionW, regionH);
    ctx.restore();
    return;
  }

  // 1P Mağara: already clipped strictly inside `traceCave1pMouthOpening`, feathering smoothly
  // over the distant wooded/rocky valley slopes (ny: 0.22..0.64) while leaving sky & cave walls untouched
  const cx = regionX + regionW * sweepU;
  const cy = regionY + regionH * 0.52;
  const rx = regionW * 0.56;
  const ry = regionH * 0.54;

  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.translate(cx, cy);
  ctx.rotate(-0.14);
  ctx.scale(1, ry / Math.max(1, rx));
  const sg = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
  sg.addColorStop(0.0, `rgba(22, 32, 46, ${peakA.toFixed(3)})`);
  sg.addColorStop(0.54, `rgba(26, 36, 50, ${(peakA * 0.62).toFixed(3)})`);
  sg.addColorStop(0.86, `rgba(28, 38, 52, ${(peakA * 0.18).toFixed(3)})`);
  sg.addColorStop(1.0, 'rgba(28, 38, 52, 0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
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
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// Lightweight deterministic PRNG for organic irregularity without GC pressure
let caveRng = 0x3b8e4f91;
function nextRand01(): number {
  caveRng = (caveRng * 1664525 + 1013904223) >>> 0;
  return caveRng / 4294967296;
}
function randRange(min: number, max: number): number {
  return min + nextRand01() * (max - min);
}

// ============================================================================
// CACHED SOFT-RADIAL OFFSCREEN SPRITES (ALL FADE TO ALPHA 0 WELL BEFORE EDGE)
// ============================================================================

function makeSoftRadialSprite(
  size: number,
  stops: ReadonlyArray<readonly [number, string]>
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const h = size * 0.5;
    // Fade radius strictly to 0.94 * h so the outer pixel ring is guaranteed alpha 0
    const grad = g.createRadialGradient(h, h, 0.5, h, h, h * 0.94);
    for (let i = 0; i < stops.length; i++) {
      grad.addColorStop(stops[i][0], stops[i][1]);
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  return c;
}

/**
 * Builds a vertical soft-feathered organic flame-wisp sprite (128x160) whose
 * entire perimeter (top, bottom, left, right) falls smoothly to alpha: 0.
 * Zero hard lines, zero flat bottom seam!
 */
function makeSoftFlameTongueSprite(
  coreColor: string,
  midColor: string,
  outerColor: string,
  edgeZero: string
): HTMLCanvasElement {
  const w = 128;
  const h = 176;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) {
    // Slightly bottom-weighted teardrop luminous plume composed purely of feathered radial blobs
    g.save();
    g.translate(w * 0.5, h * 0.62);
    g.scale(0.56, 1.0);
    const outerGrad = g.createRadialGradient(0, -10, 2, 0, -4, h * 0.54);
    outerGrad.addColorStop(0.0, coreColor);
    outerGrad.addColorStop(0.28, midColor);
    outerGrad.addColorStop(0.62, outerColor);
    outerGrad.addColorStop(0.88, edgeZero);
    outerGrad.addColorStop(1.0, edgeZero);
    g.fillStyle = outerGrad;
    g.beginPath();
    g.arc(0, -4, h * 0.54, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // Soft upper taper wisp (elongates the flame tip with zero hard polygon edge)
    g.save();
    g.translate(w * 0.5, h * 0.36);
    g.scale(0.32, 0.95);
    const tipGrad = g.createRadialGradient(0, 0, 1, 0, 0, h * 0.34);
    tipGrad.addColorStop(0.0, midColor);
    tipGrad.addColorStop(0.45, outerColor);
    tipGrad.addColorStop(0.88, edgeZero);
    tipGrad.addColorStop(1.0, edgeZero);
    g.fillStyle = tipGrad;
    g.beginPath();
    g.arc(0, 0, h * 0.34, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  return c;
}

let cachedFlameCoreSprite: HTMLCanvasElement | null = null;
let cachedFlameAmberSprite: HTMLCanvasElement | null = null;
let cachedFlameDeepSprite: HTMLCanvasElement | null = null;
let cachedEmberBedSprite: HTMLCanvasElement | null = null;
let cachedStoneBounceSprite: HTMLCanvasElement | null = null;
let cachedHeatShimmerSprite: HTMLCanvasElement | null = null;
let cachedSmokeWispSprite: HTMLCanvasElement | null = null;
let cachedSparkSprite: HTMLCanvasElement | null = null;
let cachedValleyMistSprite: HTMLCanvasElement | null = null;
let cachedDustMoteSprite: HTMLCanvasElement | null = null;

// Cached soft-masked foliage patch strictly for the upper-right green bush on /magara-bg.jpg
let cachedBushSrcImg: HTMLImageElement | null = null;
let cachedBushPatch: HTMLCanvasElement | null = null;

function getFlameCoreSprite(): HTMLCanvasElement {
  if (!cachedFlameCoreSprite) {
    cachedFlameCoreSprite = makeSoftFlameTongueSprite(
      'rgba(255, 246, 204, 0.88)',
      'rgba(255, 198, 92, 0.58)',
      'rgba(244, 118, 28, 0.22)',
      'rgba(180, 48, 8, 0)'
    );
  }
  return cachedFlameCoreSprite;
}

function getFlameAmberSprite(): HTMLCanvasElement {
  if (!cachedFlameAmberSprite) {
    cachedFlameAmberSprite = makeSoftFlameTongueSprite(
      'rgba(255, 212, 118, 0.78)',
      'rgba(248, 134, 34, 0.50)',
      'rgba(208, 66, 14, 0.18)',
      'rgba(140, 28, 4, 0)'
    );
  }
  return cachedFlameAmberSprite;
}

function getFlameDeepSprite(): HTMLCanvasElement {
  if (!cachedFlameDeepSprite) {
    cachedFlameDeepSprite = makeSoftFlameTongueSprite(
      'rgba(255, 174, 72, 0.68)',
      'rgba(224, 86, 18, 0.42)',
      'rgba(168, 38, 8, 0.14)',
      'rgba(110, 18, 2, 0)'
    );
  }
  return cachedFlameDeepSprite;
}

function getEmberBedSprite(): HTMLCanvasElement {
  if (!cachedEmberBedSprite) {
    cachedEmberBedSprite = makeSoftRadialSprite(224, [
      [0.0, 'rgba(255, 224, 138, 0.86)'],
      [0.24, 'rgba(255, 134, 34, 0.58)'],
      [0.54, 'rgba(212, 62, 12, 0.24)'],
      [0.82, 'rgba(146, 28, 4, 0.05)'],
      [1.0, 'rgba(110, 18, 2, 0)'],
    ]);
  }
  return cachedEmberBedSprite;
}

function getStoneBounceSprite(): HTMLCanvasElement {
  if (!cachedStoneBounceSprite) {
    cachedStoneBounceSprite = makeSoftRadialSprite(256, [
      [0.0, 'rgba(255, 186, 86, 0.66)'],
      [0.26, 'rgba(244, 120, 32, 0.34)'],
      [0.56, 'rgba(196, 72, 16, 0.12)'],
      [0.82, 'rgba(132, 38, 6, 0.025)'],
      [1.0, 'rgba(90, 22, 4, 0)'],
    ]);
  }
  return cachedStoneBounceSprite;
}

function getHeatShimmerSprite(): HTMLCanvasElement {
  if (!cachedHeatShimmerSprite) {
    cachedHeatShimmerSprite = makeSoftRadialSprite(128, [
      [0.0, 'rgba(255, 220, 158, 0.34)'],
      [0.42, 'rgba(248, 178, 102, 0.14)'],
      [0.76, 'rgba(232, 146, 82, 0.03)'],
      [1.0, 'rgba(220, 130, 72, 0)'],
    ]);
  }
  return cachedHeatShimmerSprite;
}

function getSmokeWispSprite(): HTMLCanvasElement {
  if (!cachedSmokeWispSprite) {
    cachedSmokeWispSprite = makeSoftRadialSprite(160, [
      [0.0, 'rgba(226, 222, 218, 0.44)'],
      [0.34, 'rgba(202, 198, 196, 0.24)'],
      [0.66, 'rgba(176, 174, 174, 0.08)'],
      [0.88, 'rgba(154, 154, 156, 0.015)'],
      [1.0, 'rgba(148, 148, 152, 0)'],
    ]);
  }
  return cachedSmokeWispSprite;
}

function getSparkSprite(): HTMLCanvasElement {
  if (!cachedSparkSprite) {
    cachedSparkSprite = makeSoftRadialSprite(48, [
      [0.0, 'rgba(255, 248, 214, 1.0)'],
      [0.28, 'rgba(255, 168, 54, 0.80)'],
      [0.64, 'rgba(226, 78, 14, 0.24)'],
      [0.90, 'rgba(168, 36, 4, 0.02)'],
      [1.0, 'rgba(150, 28, 2, 0)'],
    ]);
  }
  return cachedSparkSprite;
}

function getValleyMistSprite(): HTMLCanvasElement {
  if (!cachedValleyMistSprite) {
    cachedValleyMistSprite = makeSoftRadialSprite(224, [
      [0.0, 'rgba(232, 236, 242, 0.56)'],
      [0.36, 'rgba(220, 226, 234, 0.30)'],
      [0.68, 'rgba(204, 212, 222, 0.09)'],
      [0.90, 'rgba(194, 204, 216, 0.015)'],
      [1.0, 'rgba(190, 200, 212, 0)'],
    ]);
  }
  return cachedValleyMistSprite;
}

function getDustMoteSprite(): HTMLCanvasElement {
  if (!cachedDustMoteSprite) {
    cachedDustMoteSprite = makeSoftRadialSprite(32, [
      [0.0, 'rgba(252, 246, 226, 0.92)'],
      [0.36, 'rgba(238, 226, 194, 0.44)'],
      [0.74, 'rgba(214, 198, 166, 0.08)'],
      [1.0, 'rgba(200, 184, 152, 0)'],
    ]);
  }
  return cachedDustMoteSprite;
}

// ============================================================================
// SOFT-MASKED UPPER-RIGHT GREEN BUSH PATCH (/magara-bg.jpg)
// Isolates ONLY the sunlit green shrub leaves right of the campfire/valley edge
// (nx: 0.674..0.752, ny: 0.564..0.646) with a smooth radial alpha feather to 0
// so surrounding rocks and cliff faces stay 100% motionless.
// ============================================================================

const CAVE_BUSH_RECT = {
  nx0: 0.668,
  ny0: 0.556,
  nw: 0.094,
  nh: 0.096,
};

function getCaveUpperRightBushPatch(bgImg: HTMLImageElement): HTMLCanvasElement {
  if (cachedBushSrcImg === bgImg && cachedBushPatch) {
    return cachedBushPatch;
  }
  cachedBushSrcImg = bgImg;
  const pw = 192;
  const ph = 144;
  const c = document.createElement('canvas');
  c.width = pw;
  c.height = ph;
  const g = c.getContext('2d');
  if (g) {
    const sx = CAVE_BUSH_RECT.nx0 * bgImg.naturalWidth;
    const sy = CAVE_BUSH_RECT.ny0 * bgImg.naturalHeight;
    const sw = CAVE_BUSH_RECT.nw * bgImg.naturalWidth;
    const sh = CAVE_BUSH_RECT.nh * bgImg.naturalHeight;
    g.drawImage(bgImg, sx, sy, sw, sh, 0, 0, pw, ph);

    // Soft elliptical radial feather mask strictly around the leafy crown
    g.globalCompositeOperation = 'destination-in';
    g.save();
    g.translate(pw * 0.48, ph * 0.52);
    g.scale(1.0, ph / pw);
    const r = pw * 0.44;
    const mask = g.createRadialGradient(0, 0, r * 0.14, 0, 0, r);
    mask.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
    mask.addColorStop(0.46, 'rgba(255, 255, 255, 0.76)');
    mask.addColorStop(0.74, 'rgba(255, 255, 255, 0.24)');
    mask.addColorStop(0.92, 'rgba(255, 255, 255, 0.03)');
    mask.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    g.fillStyle = mask;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  cachedBushPatch = c;
  return c;
}

// ============================================================================
// PRE-ALLOCATED SIMULATION STATE (FLAMES, SMOKE, SPARKS, BREEZE, DRIP, MOTH)
// ============================================================================

interface CaveFlameTongue {
  age: number;
  maxAge: number;
  baseOx: number; // normalized offset around campfire center X
  baseOy: number; // normalized offset around campfire log base Y
  riseSpeed: number; // normalized drawH / sec
  widthScale: number;
  heightScale: number;
  curlAmp: number;
  curlFreq: number;
  phase: number;
  leanMul: number;
  tier: 0 | 1 | 2; // 0 = bright golden core, 1 = mid amber, 2 = deep ember-orange outer
}

interface CaveSmokeWisp {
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

interface CaveEmberSpark {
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

interface CaveSyncedSideDrop {
  active: boolean;
  stage: 'fall' | 'ring';
  age: number;
  fallDur: number;
  ringDur: number;
  startX: number;
  startY: number;
  landX: number;
  landY: number;
}

interface CaveRareMoth {
  active: boolean;
  cooldown: number;
  age: number;
  duration: number;
  startSide: -1 | 1;
  arcLift: number;
  wingFreq: number;
  phase: number;
}

interface CaveAtmosphereRuntime {
  initialized: boolean;
  // 10–16s organic cave mouth draft cycle
  breezeElapsed: number;
  breezeCycleDur: number;
  breezeCalmShare: number;
  breezePeak: number;
  breezeLevel: number; // smooth 0..1 instantaneous breeze swell
  breezeDir: number; // gentle horizontal lean bias toward valley (-1 leans slightly left/back)
  // 20 pooled organic flame tongues (15–22 range)
  flames: CaveFlameTongue[];
  fireEnergy: number;
  // 14 pooled thin translucent gray-white smoke wisps
  smoke: CaveSmokeWisp[];
  // 12 pooled ember sparks (spawning every 0.8–2.0s)
  sparks: CaveEmberSpark[];
  sparkCooldown: number;
  // Audio-synced dry side droplet + 0.5s impact ring glint
  lastDryDripCount: number;
  sideDrops: CaveSyncedSideDrop[];
  // Rare natural cave moth (every 70–130s, 3.5–5.0s flight arc)
  moth: CaveRareMoth;
}

const FIRE_CX = 0.618;
const FIRE_LOG_Y = 0.704;

const caveAtmoState: CaveAtmosphereRuntime = {
  initialized: false,
  breezeElapsed: 3.4,
  breezeCycleDur: 12.6,
  breezeCalmShare: 0.44,
  breezePeak: 0.92,
  breezeLevel: 0.16,
  breezeDir: -1,
  flames: [],
  fireEnergy: 1.0,
  smoke: [],
  sparks: [],
  sparkCooldown: 0.75,
  lastDryDripCount: -1,
  sideDrops: [],
  moth: {
    active: false,
    cooldown: 48.0, // Initial calm delay; subsequent intervals strictly 70–130s
    age: 0,
    duration: 4.2,
    startSide: 1,
    arcLift: 0.055,
    wingFreq: 21,
    phase: 0,
  },
};

function resetCaveFlame(fp: CaveFlameTongue, staggerAge: boolean): void {
  const tierRoll = nextRand01();
  const tier: 0 | 1 | 2 = tierRoll < 0.28 ? 0 : tierRoll < 0.74 ? 1 : 2;
  fp.tier = tier;
  fp.maxAge = tier === 0 ? randRange(0.55, 0.92) : tier === 1 ? randRange(0.75, 1.25) : randRange(0.92, 1.50);
  fp.age = staggerAge ? nextRand01() * fp.maxAge : 0;
  // Tuck organically between the criss-crossing logs without forming a rigid row
  const spreadX = tier === 0 ? 0.013 : tier === 1 ? 0.021 : 0.027;
  fp.baseOx = randRange(-spreadX, spreadX);
  fp.baseOy = randRange(-0.011, 0.008);
  fp.riseSpeed = tier === 0 ? randRange(0.036, 0.056) : tier === 1 ? randRange(0.052, 0.084) : randRange(0.064, 0.102);
  fp.widthScale = tier === 0 ? randRange(0.018, 0.028) : tier === 1 ? randRange(0.022, 0.036) : randRange(0.028, 0.044);
  fp.heightScale = tier === 0 ? randRange(0.046, 0.072) : tier === 1 ? randRange(0.064, 0.102) : randRange(0.076, 0.118);
  fp.curlAmp = randRange(0.0022, 0.0058);
  fp.curlFreq = randRange(3.2, 6.4);
  fp.phase = randRange(0, Math.PI * 2);
  fp.leanMul = randRange(0.76, 1.28);
}

function resetCaveSmoke(sp: CaveSmokeWisp, staggerAge: boolean): void {
  sp.maxAge = randRange(5.4, 8.8);
  sp.age = staggerAge ? nextRand01() * sp.maxAge : 0;
  sp.baseOx = randRange(-0.010, 0.010);
  sp.riseSpeed = randRange(0.028, 0.042);
  sp.startSize = randRange(0.028, 0.042);
  sp.endSize = randRange(0.115, 0.168);
  sp.curlPhase = randRange(0, Math.PI * 2);
  sp.leanMul = randRange(0.75, 1.32);
  sp.alphaMul = randRange(0.68, 1.0);
}

function ensureCaveAtmosphereInitialized(): void {
  if (caveAtmoState.initialized) return;
  caveAtmoState.initialized = true;

  // 20 organic soft flame tongues (within requested 15–22 range)
  caveAtmoState.flames = [];
  for (let i = 0; i < 20; i++) {
    const fp: CaveFlameTongue = {
      age: 0,
      maxAge: 1,
      baseOx: 0,
      baseOy: 0,
      riseSpeed: 0.06,
      widthScale: 0.025,
      heightScale: 0.08,
      curlAmp: 0.003,
      curlFreq: 4.5,
      phase: 0,
      leanMul: 1,
      tier: 1,
    };
    resetCaveFlame(fp, true);
    caveAtmoState.flames.push(fp);
  }

  // 14 thin translucent smoke wisps
  caveAtmoState.smoke = [];
  for (let i = 0; i < 14; i++) {
    const sp: CaveSmokeWisp = {
      age: 0,
      maxAge: 6.8,
      baseOx: 0,
      riseSpeed: 0.034,
      startSize: 0.034,
      endSize: 0.135,
      curlPhase: 0,
      leanMul: 1,
      alphaMul: 0.85,
    };
    resetCaveSmoke(sp, true);
    caveAtmoState.smoke.push(sp);
  }

  // 12 pooled ember sparks
  caveAtmoState.sparks = [];
  for (let i = 0; i < 12; i++) {
    caveAtmoState.sparks.push({
      active: false,
      age: 0,
      maxAge: 1.8,
      nx: FIRE_CX,
      ny: FIRE_LOG_Y - 0.02,
      vx: 0,
      vy: -0.06,
      size: 2.2,
      phase: 0,
    });
  }

  // 4 pooled audio-synced side damp-rock droplets
  caveAtmoState.sideDrops = [];
  for (let i = 0; i < 4; i++) {
    caveAtmoState.sideDrops.push({
      active: false,
      stage: 'fall',
      age: 0,
      fallDur: 0.30,
      ringDur: 0.50,
      startX: 0.918,
      startY: 0.31,
      landX: 0.918,
      landY: 0.885,
    });
  }

  caveAtmoState.lastDryDripCount = getCaveDryDripCount();
}

/** Advances the shared 10–16s cave mouth breeze cycle smoothly. */
function stepCaveBreeze(dt: number, reducedMotion: boolean): number {
  caveAtmoState.breezeElapsed += dt;
  if (caveAtmoState.breezeElapsed >= caveAtmoState.breezeCycleDur) {
    caveAtmoState.breezeElapsed -= caveAtmoState.breezeCycleDur;
    caveAtmoState.breezeCycleDur = randRange(10.0, 16.0);
    caveAtmoState.breezeCalmShare = randRange(0.36, 0.52);
    caveAtmoState.breezePeak = randRange(0.76, 1.0);
  }

  const calmDur = caveAtmoState.breezeCycleDur * caveAtmoState.breezeCalmShare;
  let target = 0.14 + 0.04 * Math.sin(caveAtmoState.breezeElapsed * 0.9);
  if (caveAtmoState.breezeElapsed > calmDur) {
    const u = clamp01(
      (caveAtmoState.breezeElapsed - calmDur) / Math.max(0.1, caveAtmoState.breezeCycleDur - calmDur)
    );
    // Asymmetric gentle mountain draft: smooth inhale swell, soft lingering decay
    const warped = u < 0.38 ? (u / 0.38) * 0.5 : 0.5 + ((u - 0.38) / 0.62) * 0.5;
    const swell = Math.pow(Math.max(0, Math.sin(warped * Math.PI)), 1.35) * caveAtmoState.breezePeak;
    target = clamp01(0.16 + swell * 0.84);
  }
  if (reducedMotion) {
    target *= 0.2;
  }
  caveAtmoState.breezeLevel += (target - caveAtmoState.breezeLevel) * Math.min(1, dt * 2.8);
  return caveAtmoState.breezeLevel;
}

/** Triggers a delicate visual droplet + 0.5s glint ring strictly synced to the dry drip audio event. */
function syncAndStepSideDrops(
  dt: number,
  isFirstPerson: boolean,
  reducedMotion: boolean
): void {
  const latestCount = getCaveDryDripCount();
  if (caveAtmoState.lastDryDripCount < 0) {
    caveAtmoState.lastDryDripCount = latestCount;
  } else if (latestCount > caveAtmoState.lastDryDripCount) {
    caveAtmoState.lastDryDripCount = latestCount;
    if (!reducedMotion) {
      for (let i = 0; i < caveAtmoState.sideDrops.length; i++) {
        const d = caveAtmoState.sideDrops[i];
        if (!d.active) {
          d.active = true;
          d.stage = 'fall';
          d.age = 0;
          d.fallDur = randRange(0.24, 0.34);
          d.ringDur = 0.50; // Crisp 0.5s fading damp-rock impact glint
          // Right-side shadowed overhang -> damp dark side floor (matches dry audio right pan 0.12..0.46)
          if (isFirstPerson) {
            d.startX = 0.896 + randRange(-0.012, 0.012);
            d.startY = 0.21;
            d.landX = d.startX;
            d.landY = 0.858 + randRange(-0.012, 0.012);
          } else {
            d.startX = 0.916 + randRange(-0.014, 0.014);
            d.startY = 0.31;
            d.landX = d.startX;
            d.landY = 0.882 + randRange(-0.014, 0.014);
          }
          break;
        }
      }
    }
  }

  for (let i = 0; i < caveAtmoState.sideDrops.length; i++) {
    const d = caveAtmoState.sideDrops[i];
    if (!d.active) continue;
    d.age += dt;
    if (d.stage === 'fall') {
      if (d.age >= d.fallDur) {
        d.stage = 'ring';
        d.age = 0;
      }
    } else if (d.age >= d.ringDur) {
      d.active = false;
    }
  }
}

function drawSyncedSideDrops(
  ctx: CanvasRenderingContext2D,
  toScreenX: (nx: number) => number,
  toScreenY: (ny: number) => number,
  imgScale: number,
  nightF: number
): void {
  const bright = lerp(1.0, 0.62, nightF);
  for (let i = 0; i < caveAtmoState.sideDrops.length; i++) {
    const d = caveAtmoState.sideDrops[i];
    if (!d.active) continue;

    if (d.stage === 'fall') {
      const u = clamp01(d.age / Math.max(0.05, d.fallDur));
      // Gravity acceleration curve (u^1.85)
      const ny = lerp(d.startY, d.landY, Math.pow(u, 1.85));
      const x = toScreenX(d.startX);
      const y = toScreenY(ny);
      const tailLen = lerp(4.5, 11.5, u) * imgScale;
      const alpha = smoothstep(0.0, 0.14, u) * 0.54 * bright;

      ctx.save();
      const grad = ctx.createLinearGradient(x, y - tailLen, x, y + 1.5 * imgScale);
      grad.addColorStop(0.0, 'rgba(206, 224, 238, 0)');
      grad.addColorStop(0.65, `rgba(218, 234, 246, ${(alpha * 0.72).toFixed(3)})`);
      grad.addColorStop(1.0, `rgba(246, 250, 255, ${alpha.toFixed(3)})`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.max(0.9, 1.25 * imgScale);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y - tailLen);
      ctx.lineTo(x, y);
      ctx.stroke();

      // Tiny bright droplet bead at tip
      ctx.fillStyle = `rgba(242, 249, 255, ${(alpha * 0.92).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.95, 1.25 * imgScale), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      // Delicate 0.5s fading damp-stone impact ring glint
      const u = clamp01(d.age / Math.max(0.1, d.ringDur));
      const easeOut = 1 - Math.pow(1 - u, 2.2);
      const fade = Math.pow(1 - u, 1.6);
      const lx = toScreenX(d.landX);
      const ly = toScreenY(d.landY);
      const rx = lerp(2.0, 14.5, easeOut) * imgScale;
      const ry = rx * 0.34;

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      // Soft wet impact pinpoint glint fading in first 0.2s
      if (u < 0.45) {
        const gA = (1 - u / 0.45) * 0.34 * bright;
        ctx.fillStyle = `rgba(232, 242, 250, ${gA.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(lx, ly, 3.2 * imgScale, 1.3 * imgScale, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // Subtle expanding specular ring on damp rock
      ctx.strokeStyle = `rgba(220, 236, 248, ${(0.34 * fade * bright).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.65, (1.1 - u * 0.45) * imgScale);
      ctx.beginPath();
      ctx.ellipse(lx, ly, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}

// ============================================================================
// RARE NATURAL CAVE MOTH (1 moth every 70–130s, gentle 3.5–5.0s firelight arc)
// ============================================================================

function stepAndDrawRareCaveMoth(
  ctx: CanvasRenderingContext2D,
  toScreenX: (nx: number) => number,
  toScreenY: (ny: number) => number,
  drawW: number,
  drawH: number,
  imgScale: number,
  dt: number,
  anchorNX: number,
  anchorNY: number,
  reducedMotion: boolean
): void {
  if (reducedMotion) return;
  const m = caveAtmoState.moth;

  if (!m.active) {
    m.cooldown -= dt;
    if (m.cooldown <= 0) {
      m.active = true;
      m.age = 0;
      m.duration = randRange(3.4, 5.0);
      m.startSide = nextRand01() < 0.5 ? -1 : 1;
      m.arcLift = randRange(0.042, 0.072);
      m.wingFreq = randRange(18.5, 24.5);
      m.phase = randRange(0, Math.PI * 2);
    }
    return;
  }

  m.age += dt;
  if (m.age >= m.duration) {
    m.active = false;
    m.cooldown = randRange(70.0, 130.0); // Strictly 70–130 seconds between visits
    return;
  }

  const u = clamp01(m.age / m.duration);
  // Smooth emerge from cave shadow -> curve near warm firelight edge -> retreat back into shadow
  const alpha = smoothstep(0.0, 0.16, u) * (1 - smoothstep(0.80, 1.0, u));
  if (alpha <= 0.01) return;

  const s = m.startSide;
  const xSweep = lerp(s * 0.115, -s * 0.085, u) + Math.sin(u * Math.PI * 2.4 + m.phase) * 0.014;
  const yCurve = -Math.sin(u * Math.PI) * m.arcLift + Math.sin(u * Math.PI * 5.2 + m.phase) * 0.008;
  const mx = toScreenX(anchorNX + xSweep);
  const my = toScreenY(anchorNY - 0.045 + yCurve);

  // Subtle heading tangent
  const dirX = -s;
  const flutter = Math.sin(m.age * m.wingFreq + m.phase);
  const wingSpread = 0.35 + 0.65 * Math.abs(flutter);
  const span = Math.max(3.6, 5.6 * imgScale);

  // Closer to firelight center -> warmer amber rim illumination
  const distToLight = Math.hypot((mx - toScreenX(anchorNX)) / Math.max(1, drawW * 0.14), (my - toScreenY(anchorNY)) / Math.max(1, drawH * 0.14));
  const warmth = clamp01(1.15 - distToLight * 0.72);
  const r = Math.round(lerp(132, 232, warmth));
  const g = Math.round(lerp(116, 186, warmth));
  const b = Math.round(lerp(94, 128, warmth));

  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(dirX * 0.12 + flutter * 0.08);
  ctx.globalAlpha = clamp01(alpha * 0.78);

  // Two delicate softly-rounded natural moth wings
  ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.88)`;
  ctx.beginPath();
  ctx.ellipse(-span * 0.44 * wingSpread, -span * 0.18, span * 0.56 * wingSpread, span * 0.34, -0.35, 0, Math.PI * 2);
  ctx.ellipse(span * 0.44 * wingSpread, -span * 0.18, span * 0.56 * wingSpread, span * 0.34, 0.35, 0, Math.PI * 2);
  ctx.fill();

  // Lower hindwings
  ctx.fillStyle = `rgba(${Math.round(r * 0.82)}, ${Math.round(g * 0.78)}, ${Math.round(b * 0.74)}, 0.72)`;
  ctx.beginPath();
  ctx.ellipse(-span * 0.28 * wingSpread, span * 0.14, span * 0.34 * wingSpread, span * 0.22, -0.15, 0, Math.PI * 2);
  ctx.ellipse(span * 0.28 * wingSpread, span * 0.14, span * 0.34 * wingSpread, span * 0.22, 0.15, 0, Math.PI * 2);
  ctx.fill();

  // Tiny slender thorax
  ctx.fillStyle = `rgba(${Math.round(r * 0.55)}, ${Math.round(g * 0.48)}, ${Math.round(b * 0.40)}, 0.92)`;
  ctx.beginPath();
  ctx.ellipse(0, 0, span * 0.12, span * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ============================================================================
// 8 FAINT SUNLIT CAVE-MOUTH DUST MOTES (6–10 range)
// ============================================================================

const CAVE_DUST_MOTES = [
  { bx: 0.41, by: 0.32, rx: 0.017, ry: 0.013, sx: 0.17, sy: 0.13, ph: 0.4, sz: 3.8 },
  { bx: 0.47, by: 0.42, rx: 0.020, ry: 0.015, sx: 0.14, sy: 0.17, ph: 1.7, sz: 3.3 },
  { bx: 0.53, by: 0.36, rx: 0.018, ry: 0.014, sx: 0.19, sy: 0.12, ph: 3.1, sz: 3.6 },
  { bx: 0.59, by: 0.46, rx: 0.019, ry: 0.013, sx: 0.15, sy: 0.16, ph: 4.5, sz: 3.1 },
  { bx: 0.45, by: 0.53, rx: 0.021, ry: 0.014, sx: 0.13, sy: 0.15, ph: 5.6, sz: 3.2 },
  { bx: 0.64, by: 0.38, rx: 0.016, ry: 0.012, sx: 0.20, sy: 0.14, ph: 2.3, sz: 3.4 },
  { bx: 0.51, by: 0.27, rx: 0.017, ry: 0.012, sx: 0.16, sy: 0.11, ph: 0.9, sz: 3.0 },
  { bx: 0.56, by: 0.54, rx: 0.018, ry: 0.012, sx: 0.12, sy: 0.15, ph: 3.9, sz: 2.9 },
];

// ============================================================================
// PUBLIC API 1: MAĞARA 3P (/magara-bg.jpg) SEAMLESS FIRE & LIVING ATMOSPHERE
// ============================================================================

export interface Cave3PAtmosphereParams {
  ctx: CanvasRenderingContext2D;
  bgImg: HTMLImageElement;
  W: number;
  H: number;
  drawW: number;
  drawH: number;
  imgScale: number;
  toScreenX: (nx: number) => number;
  toScreenY: (ny: number) => number;
  dt: number;
  windTime: number;
  nightF: number;
  sunriseF: number;
  sunsetF: number;
  wetColdF: number;
  sessionProgress: number;
  hasDervish: boolean;
  liveDervishX: number;
  liveDervishY: number;
  liveDervishH: number;
  reducedMotion: boolean;
}

/**
 * Renders the soft-masked upper-right green bush wind rustle (strictly BEFORE
 * atmospheric grading & foreground layers so rocks/ground stay 100% static).
 */
export function drawCave3PBushWindRustle(
  ctx: CanvasRenderingContext2D,
  bgImg: HTMLImageElement,
  drawW: number,
  drawH: number,
  toScreenX: (nx: number) => number,
  toScreenY: (ny: number) => number,
  windTime: number,
  reducedMotion: boolean
): void {
  if (reducedMotion) return;
  ensureCaveAtmosphereInitialized();
  const breeze = caveAtmoState.breezeLevel;
  const imgScale = drawH / 900;

  // Very gentle, natural bush-leaf tremor amplified subtly during the 10–16s breeze swell
  const swayAmp = (0.75 + breeze * 2.15) * imgScale;
  const dx =
    Math.sin(windTime * 2.35 + 0.4) * swayAmp * 0.65 +
    Math.sin(windTime * 4.9 + 1.8) * swayAmp * 0.35 -
    breeze * 1.15 * imgScale;
  const dy = Math.cos(windTime * 3.1 + 0.9) * (0.28 + breeze * 0.42) * imgScale;

  if (Math.abs(dx) < 0.08 && Math.abs(dy) < 0.08) return;

  const patch = getCaveUpperRightBushPatch(bgImg);
  const px = toScreenX(CAVE_BUSH_RECT.nx0);
  const py = toScreenY(CAVE_BUSH_RECT.ny0);
  const pw = CAVE_BUSH_RECT.nw * drawW;
  const ph = CAVE_BUSH_RECT.nh * drawH;

  ctx.save();
  // Hinge softly near the bush base so upper leaves flutter naturally while roots stay anchored
  ctx.translate(px + pw * 0.5, py + ph * 0.84);
  ctx.transform(1, 0, dx / Math.max(24, ph), 1, 0, dy * 0.45);
  ctx.globalAlpha = clamp01(0.62 + breeze * 0.24);
  ctx.drawImage(patch, -pw * 0.5, -ph * 0.84, pw, ph);
  ctx.restore();
}

/**
 * Renders the complete seamless Mağara 3P campfire simulation (20 soft radial-feathered
 * flame tongues, synced stone/floor/wall/dervish light bounce, edgeless heat shimmer,
 * 0.8–2.0s ember sparks, valley-leaning thin smoke ribbon) + living cave atmosphere
 * (valley mist, 8 sunlit dust motes, progress-maturing daylight warmth, rare moth, and
 * audio-synced dry water droplet + 0.5s impact ring glint).
 */
export function renderCave3PLivingFireAndAtmosphere(p: Cave3PAtmosphereParams): void {
  ensureCaveAtmosphereInitialized();
  const {
    ctx,
    W,
    H,
    drawW,
    drawH,
    imgScale,
    toScreenX,
    toScreenY,
    dt,
    windTime,
    nightF,
    sunriseF,
    sunsetF,
    wetColdF,
    sessionProgress,
    hasDervish,
    liveDervishX,
    liveDervishY,
    liveDervishH,
    reducedMotion,
  } = p;

  const progress = clamp01(sessionProgress);
  // Final-quarter calm ember maturity (0 in first 75%, smoothly 0 -> 1 in final 25%)
  const finalQuarterEmber = smoothstep(0.72, 1.0, progress);
  const breeze = stepCaveBreeze(dt, reducedMotion);
  const t = reducedMotion ? 0 : windTime;
  const stepDt = reducedMotion ? dt * 0.22 : dt;

  // -------------------------------------------------------------------------
  // 1. PROGRESS-MATURING VALLEY LIGHT WARMTH + SLOW VALLEY MIST (0.08–0.16)
  //    Never darkens the scene; gently warms the distant mountain valley!
  // -------------------------------------------------------------------------
  const dayVisibility = clamp01((1 - nightF * 1.08) * (1 - wetColdF * 0.45));
  if (dayVisibility > 0.03) {
    // 1a. Subtle breathing cave-mouth daylight + progress warmth (full-canvas rect -> ZERO seam!)
    const breath = 0.86 + 0.14 * Math.sin(t * 0.62 + 0.5);
    const warmFactor = clamp01(sunriseF + sunsetF + progress * 0.65);
    const dR = Math.round(lerp(226, 255, warmFactor));
    const dG = Math.round(lerp(236, 212, warmFactor));
    const dB = Math.round(lerp(248, 158, warmFactor));
    const dA = dayVisibility * breath * (0.072 + progress * 0.068);

    const mouthGrad = ctx.createRadialGradient(
      toScreenX(0.57),
      toScreenY(0.32),
      drawH * 0.03,
      toScreenX(0.57),
      toScreenY(0.38),
      drawW * 0.42
    );
    mouthGrad.addColorStop(0.0, `rgba(${dR}, ${dG}, ${dB}, ${dA.toFixed(3)})`);
    mouthGrad.addColorStop(0.52, `rgba(${dR}, ${dG}, ${dB}, ${(dA * 0.42).toFixed(3)})`);
    mouthGrad.addColorStop(1.0, `rgba(${dR}, ${dG}, ${dB}, 0)`);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = mouthGrad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  const audioReact = stepAudioReactivity(dt);
  const relaxF = audioReact.relaxFactor;
  const isMagaraAudio = audioReact.activeVenue === 'magara';
  const windMul = isMagaraAudio ? audioReact.windMul : 1.0;
  const fireReactMul = (isMagaraAudio ? audioReact.fireLightMul : 1.0) * (1 - relaxF * 0.10);
  const fireSpreadMul = 1 + (isMagaraAudio ? audioReact.fireSurge * 0.45 * (1 - relaxF * 0.35) : 0);

  // 1b. Thin slow-drifting mountain valley mist strictly across outer valley (opacity 0.08–0.16)
  {
    const mistSprite = getValleyMistSprite();
    const mistDim = lerp(1.0, 0.36, nightF);
    const mistWindScale = clamp(0.35 + windMul * 0.72, 0.22, 1.38) * (1 - relaxF * 0.38);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 4; i++) {
      const speed = (0.0042 + i * 0.0012 + breeze * 0.0018) * mistWindScale;
      const u = (((t * speed) + i * 0.27) % 1 + 1) % 1;
      const nx = lerp(0.38, 0.72, u);
      const ny = 0.41 + (i % 2) * 0.065 + Math.sin(t * 0.22 + i * 1.7) * 0.010;
      // Smooth envelope so mist fades invisibly at both cave rock edges (zero hard clip)
      const edgeEnv = smoothstep(0.0, 0.22, u) * (1 - smoothstep(0.76, 1.0, u));
      const baseOp = lerp(0.095, 0.145, (i % 2) * 0.65 + (1 - dayVisibility) * 0.25);
      const a = clamp01(baseOp * edgeEnv * mistDim);
      if (a <= 0.006) continue;
      const mw = drawW * (0.20 + (i % 3) * 0.045);
      const mh = drawH * (0.065 + (i % 2) * 0.022);
      ctx.globalAlpha = a;
      ctx.drawImage(mistSprite, toScreenX(nx) - mw * 0.5, toScreenY(ny) - mh * 0.5, mw, mh);
    }
    ctx.restore();
  }

  // 1c. 8 Faint sunlit dust motes drifting lazily in cave-mouth daylight
  if (!reducedMotion && dayVisibility > 0.04) {
    const moteSprite = getDustMoteSprite();
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < CAVE_DUST_MOTES.length; i++) {
      const m = CAVE_DUST_MOTES[i];
      const mx = toScreenX(m.bx + Math.sin(t * m.sx + m.ph) * m.rx - breeze * 0.006);
      const my = toScreenY(m.by + Math.cos(t * m.sy + m.ph * 1.25) * m.ry);
      const tw = 0.36 + 0.64 * Math.sin(t * 0.44 + m.ph * 2.1);
      const a = clamp01(dayVisibility * tw * 0.23);
      if (a <= 0.01) continue;
      const d = m.sz * imgScale;
      ctx.globalAlpha = a;
      ctx.drawImage(moteSprite, mx - d * 0.5, my - d * 0.5, d, d);
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 2. STEP SEAMLESS CAMPFIRE PARTICLES (20 FLAMES, 14 SMOKE, 0.8–2.0s SPARKS)
  // -------------------------------------------------------------------------
  const fireCalmTempo = 1 - relaxF * 0.26;
  let energySum = 0;
  for (let i = 0; i < caveAtmoState.flames.length; i++) {
    const fp = caveAtmoState.flames[i];
    fp.age += stepDt * (0.94 + breeze * 0.26 - finalQuarterEmber * 0.14) * fireCalmTempo;
    if (fp.age >= fp.maxAge) {
      resetCaveFlame(fp, false);
    }
    const u = clamp01(fp.age / fp.maxAge);
    energySum += Math.sin(u * Math.PI);
  }
  const instantEnergy = clamp(energySum / 11.2, 0.74, 1.28);
  caveAtmoState.fireEnergy += (instantEnergy - caveAtmoState.fireEnergy) * Math.min(1, dt * 8.5);

  const flickerCalmAmp = 1 - relaxF * 0.34;
  const flicker =
    caveAtmoState.fireEnergy *
    (0.93 + (0.055 * Math.sin(t * 5.6 + 0.3) + 0.035 * Math.cos(t * 10.4 + 1.4)) * flickerCalmAmp);
  const nightFireBoost = 1 + nightF * 0.76 + sunsetF * 0.24;

  // Step thin smoke ribbon wisps (speed up smoothly with cave draft, settle during Break)
  for (let i = 0; i < caveAtmoState.smoke.length; i++) {
    const sp = caveAtmoState.smoke[i];
    sp.age += stepDt * (0.92 + breeze * 0.58) * fireCalmTempo;
    if (sp.age >= sp.maxAge) {
      resetCaveSmoke(sp, false);
    }
  }

  // Spawn & step warm orange ember sparks every 0.8–2.0 seconds (sparser during Break)
  if (!reducedMotion) {
    caveAtmoState.sparkCooldown -= dt * (0.9 + breeze * 0.45) * (1 - relaxF * 0.48);
    if (caveAtmoState.sparkCooldown <= 0) {
      caveAtmoState.sparkCooldown = randRange(0.8, 2.0);
      for (let i = 0; i < caveAtmoState.sparks.length; i++) {
        const sp = caveAtmoState.sparks[i];
        if (!sp.active) {
          sp.active = true;
          sp.age = 0;
          sp.maxAge = randRange(1.55, 2.85);
          sp.nx = FIRE_CX + randRange(-0.015, 0.015);
          sp.ny = FIRE_LOG_Y - randRange(0.012, 0.036);
          sp.vx = -(0.004 + breeze * 0.018) + randRange(-0.006, 0.007);
          sp.vy = -randRange(0.044, 0.074);
          sp.size = randRange(1.7, 2.8);
          sp.phase = randRange(0, Math.PI * 2);
          break;
        }
      }
    }

    for (let i = 0; i < caveAtmoState.sparks.length; i++) {
      const sp = caveAtmoState.sparks[i];
      if (!sp.active) continue;
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        sp.active = false;
        continue;
      }
      // Gently drift toward the rear valley draft as they rise and fade into shadow
      sp.vx += (-0.008 * breeze - sp.vx * 0.42) * dt;
      sp.nx += (sp.vx + Math.sin(sp.age * 5.2 + sp.phase) * 0.0055) * dt;
      sp.ny += sp.vy * dt;
      sp.vy *= Math.max(0.65, 1 - dt * 0.24);
    }
  }

  const fireCX = toScreenX(FIRE_CX);
  const fireBaseY = toScreenY(FIRE_LOG_Y);

  // -------------------------------------------------------------------------
  // 3. LAYER A: THIN SEMI-TRANSPARENT GRAY-WHITE SMOKE RIBBON (LEANING TO VALLEY)
  // -------------------------------------------------------------------------
  if (!reducedMotion) {
    const smokeSprite = getSmokeWispSprite();
    const smokeDim = lerp(1.0, 0.48, nightF);
    const smokeStartY = toScreenY(FIRE_LOG_Y - 0.056);

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < caveAtmoState.smoke.length; i++) {
      const sp = caveAtmoState.smoke[i];
      const u = clamp01(sp.age / sp.maxAge);
      const fadeIn = smoothstep(0.0, 0.18, u);
      const fadeOut = Math.pow(1 - smoothstep(0.28, 1.0, u), 1.45);
      const a = clamp01(0.20 * fadeIn * fadeOut * sp.alphaMul * smokeDim);
      if (a <= 0.006) continue;

      // Cave mouth draft bends the delicate smoke ribbon gently toward the rear valley (-x)
      const valleyLean = -(0.008 + breeze * 0.044) * sp.leanMul * Math.pow(u, 1.25) * drawW;
      const curl = Math.sin(u * 4.8 + sp.curlPhase + t * 0.72) * (0.005 + u * 0.009) * drawW;
      const rise = -u * sp.riseSpeed * sp.maxAge * drawH;
      const sz = lerp(sp.startSize, sp.endSize, Math.pow(u, 0.82)) * drawH;

      ctx.globalAlpha = a;
      ctx.drawImage(
        smokeSprite,
        fireCX + sp.baseOx * drawW + valleyLean + curl - sz * 0.5,
        smokeStartY + rise - sz * 0.5,
        sz,
        sz
      );
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 4. LAYER B: SUBTLE EDGELESS HEAT SHIMMER DIRECTLY ABOVE THE FLAMES
  // -------------------------------------------------------------------------
  if (!reducedMotion) {
    const shimmerSprite = getHeatShimmerSprite();
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 4; i++) {
      const u = (((t * (0.85 + breeze * 0.25)) + i * 0.25) % 1 + 1) % 1;
      const shA = Math.sin(u * Math.PI) * 0.046 * flicker * (1 + nightF * 0.35);
      if (shA <= 0.004) continue;
      const shX =
        fireCX -
        breeze * 0.012 * u * drawW +
        Math.sin(t * 4.6 + i * 1.9) * 3.8 * imgScale;
      const shY = toScreenY(FIRE_LOG_Y - 0.058) - u * drawH * 0.088;
      const shW = drawW * (0.052 + u * 0.028);
      const shH = drawH * (0.026 + u * 0.014);
      ctx.globalAlpha = clamp01(shA);
      ctx.drawImage(shimmerSprite, shX - shW * 0.5, shY - shH * 0.5, shW, shH);
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 5. LAYER C: SEAMLESS 20-TONGUE RADIAL-FEATHERED CAMPFIRE (ZERO HARD SEAMS!)
  //    Every sprite fades smoothly to alpha: 0 on ALL sides -> impossible to box!
  // -------------------------------------------------------------------------
  const emberBed = getEmberBedSprite();
  const stoneBounce = getStoneBounceSprite();
  const flameCore = getFlameCoreSprite();
  const flameAmber = getFlameAmberSprite();
  const flameDeep = getFlameDeepSprite();

  ctx.save();

  // 5a. Deep glowing coal & ember bed nestled organically between the hearth logs
  //     (Deepens into richer calm ember tone during the final quarter of focus!)
  ctx.globalCompositeOperation = 'screen';
  const coalBreath = 0.88 + 0.12 * Math.sin(t * 1.65 + 0.6) + 0.06 * Math.sin(t * 3.8);
  const coalAlpha = clamp01((0.46 + nightF * 0.26 + finalQuarterEmber * 0.14) * coalBreath);
  const coalW = drawW * (0.095 + finalQuarterEmber * 0.012);
  const coalH = drawH * (0.058 + finalQuarterEmber * 0.008);
  ctx.globalAlpha = coalAlpha;
  ctx.drawImage(emberBed, fireCX - coalW * 0.5, fireBaseY - coalH * 0.48, coalW, coalH);

  // 5b. 20 soft-feathered curving amber/orange/gold flame tongues (`screen` + `lighter`)
  const flameHeightMaturation = lerp(1.0, 0.84, finalQuarterEmber);
  for (let i = 0; i < caveAtmoState.flames.length; i++) {
    const fp = caveAtmoState.flames[i];
    const u = clamp01(fp.age / fp.maxAge);
    // Smooth birth & gradual feathery dissolution (never snaps or clips at base)
    const env = smoothstep(0.0, 0.18, u) * Math.pow(1 - smoothstep(0.24, 1.0, u), 1.32);
    if (env <= 0.015) continue;

    // Cave draft bends rising tongues gently toward the valley opening (conservatively scaled by wind slider)
    const flameWindLeanMul = clamp(0.45 + windMul * 0.65, 0.45, 1.32);
    const draftShift =
      -(0.002 + breeze * 0.014) * flameWindLeanMul * fp.leanMul * Math.pow(u, 1.12) * drawW;
    const curl = Math.sin(t * fp.curlFreq + fp.phase + u * 4.2) * fp.curlAmp * (0.45 + u) * drawW;

    const fx = fireCX + fp.baseOx * drawW + draftShift * 0.55 + curl * 0.52;
    const fy =
      fireBaseY +
      fp.baseOy * drawH -
      u * fp.riseSpeed * fp.maxAge * 0.62 * drawH * flameHeightMaturation;

    const fw = fp.widthScale * drawW * (0.78 + (1 - u) * 0.44);
    const fh = fp.heightScale * drawH * (0.82 + (1 - u) * 0.36) * (0.92 + 0.14 * flicker) * flameHeightMaturation;
    const tiltRad = clamp((draftShift * 0.72 + curl * 0.9) / Math.max(18, fh), -0.34, 0.34);

    // Choose feathered flame sprite; in final quarter shift subtly toward richer deep amber
    const sprite =
      fp.tier === 0 && finalQuarterEmber < 0.65
        ? flameCore
        : fp.tier === 2 || finalQuarterEmber > 0.75
          ? flameDeep
          : flameAmber;

    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(tiltRad);
    ctx.globalCompositeOperation = fp.tier === 0 ? 'lighter' : 'screen';
    const baseOp = fp.tier === 0 ? 0.30 : fp.tier === 1 ? 0.36 : 0.30;
    ctx.globalAlpha = clamp01(baseOp * env * (0.88 + nightF * 0.24));
    ctx.drawImage(sprite, -fw * 0.5, -fh * 0.72, fw, fh);
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // 6. LAYER D: WARM ORANGE EMBER SPARKS (0.8–2.0s, CURVING INTO DARKNESS)
  // -------------------------------------------------------------------------
  if (!reducedMotion) {
    const sparkSprite = getSparkSprite();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < caveAtmoState.sparks.length; i++) {
      const sp = caveAtmoState.sparks[i];
      if (!sp.active) continue;
      const u = clamp01(sp.age / sp.maxAge);
      const spA = smoothstep(0.0, 0.12, u) * Math.pow(1 - u, 1.35) * (0.68 + nightF * 0.28);
      if (spA <= 0.015) continue;
      const sx = toScreenX(sp.nx);
      const sy = toScreenY(sp.ny);
      const sd = Math.max(3.2, sp.size * imgScale * (1.15 - u * 0.45) * 2.4);
      ctx.globalAlpha = clamp01(spA);
      ctx.drawImage(sparkSprite, sx - sd * 0.5, sy - sd * 0.5, sd, sd);
    }
  }

  // -------------------------------------------------------------------------
  // 7. LAYER E: SYNCHRONIZED WARM FIRELIGHT BOUNCE ON HEARTH STONES, FLOOR,
  //    CAVE WALLS & DERVISH ROBE (BROAD >3x SPREAD, ZERO CLIPPING BOUNDARIES)
  //    Audio-reactive: smoothly scales with fire slider & live crackle bursts!
  // -------------------------------------------------------------------------
  const reactiveFlicker = flicker * fireReactMul;
  // 7a. Hearth stone ring inner faces & cave floor warm orange reflection
  ctx.globalCompositeOperation = 'screen';
  const ringW = drawW * 0.26 * (0.96 + 0.06 * flicker) * fireSpreadMul;
  const ringH = drawH * 0.16 * (0.96 + 0.06 * flicker) * fireSpreadMul;
  ctx.globalAlpha = clamp01((0.26 + finalQuarterEmber * 0.05) * reactiveFlicker * nightFireBoost);
  ctx.drawImage(stoneBounce, fireCX - ringW * 0.5, fireBaseY - ringH * 0.34, ringW, ringH);

  // 7b. Broad warm cavern floor & hearth-ring glow (wide >4x fade to zero)
  const broadW = drawW * 0.46 * (0.97 + 0.05 * flicker) * fireSpreadMul;
  const broadH = drawH * 0.34 * (0.97 + 0.05 * flicker) * fireSpreadMul;
  ctx.globalAlpha = clamp01(0.14 * reactiveFlicker * nightFireBoost);
  ctx.drawImage(stoneBounce, fireCX - broadW * 0.5, fireBaseY - broadH * 0.46, broadW, broadH);

  // 7c. Soft-light warm dance across left/right stone walls & cavern arch vault
  ctx.globalCompositeOperation = 'soft-light';
  const leftWallR = drawW * 0.28 * fireSpreadMul;
  ctx.globalAlpha = clamp01(0.19 * reactiveFlicker * nightFireBoost);
  ctx.drawImage(stoneBounce, toScreenX(0.18) - leftWallR, toScreenY(0.56) - leftWallR, leftWallR * 2, leftWallR * 2);

  const rightWallR = drawW * 0.34 * fireSpreadMul;
  ctx.globalAlpha = clamp01(0.26 * reactiveFlicker * nightFireBoost);
  ctx.drawImage(stoneBounce, toScreenX(0.76) - rightWallR, toScreenY(0.54) - rightWallR, rightWallR * 2, rightWallR * 2);

  const archWallR = drawW * 0.30 * fireSpreadMul;
  ctx.globalAlpha = clamp01(0.17 * reactiveFlicker * nightFireBoost);
  ctx.drawImage(stoneBounce, toScreenX(0.58) - archWallR, toScreenY(0.46) - archWallR, archWallR * 2, archWallR * 2);

  // 7d. Warm firelight kissing the seated dervish's fire-facing shoulder & robe edge
  if (hasDervish) {
    ctx.globalCompositeOperation = 'screen';
    const rimW = liveDervishH * 0.64 * fireSpreadMul;
    const rimH = liveDervishH * 0.90 * fireSpreadMul;
    ctx.globalAlpha = clamp01(0.16 * reactiveFlicker * nightFireBoost);
    ctx.drawImage(
      stoneBounce,
      liveDervishX + liveDervishH * 0.18 - rimW * 0.5,
      liveDervishY - liveDervishH * 0.46 - rimH * 0.5,
      rimW,
      rimH
    );
  }

  ctx.restore();

  // -------------------------------------------------------------------------
  // 8. RARE NATURAL CAVE MOTH (1 moth every 70–130s near warm firelight edge)
  // -------------------------------------------------------------------------
  stepAndDrawRareCaveMoth(
    ctx,
    toScreenX,
    toScreenY,
    drawW,
    drawH,
    imgScale,
    dt,
    FIRE_CX,
    FIRE_LOG_Y - 0.06,
    reducedMotion
  );

  // -------------------------------------------------------------------------
  // 9. AUDIO-SYNCED DRY WATER DROPLET + 0.5s DAMP-STONE IMPACT RING GLINT
  // -------------------------------------------------------------------------
  syncAndStepSideDrops(dt, false, reducedMotion);
  drawSyncedSideDrops(ctx, toScreenX, toScreenY, imgScale, nightF);
}

// ============================================================================
// PUBLIC API 2: MAĞARA 1P (/magara-1p-bg.jpg) LIVING ATMOSPHERE DETAILS
// (Timer birds & 1st-person hands/pages stay 100% untouched!)
// ============================================================================

export interface Cave1PAtmosphereParams {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
  imgScale: number;
  dt: number;
  windTime: number;
  nightF: number;
  goldenF: number;
  overcastF: number;
  sessionProgress: number;
  reducedMotion: boolean;
}

/**
 * Renders non-timer living cave atmosphere for Mağara 1P:
 * - Slow drifting thin mountain valley mist (opacity 0.08–0.16)
 * - Gentle progress-maturing valley sunlight warmth (never darkens scene)
 * - 8 faint sunlit dust motes in the cave-mouth daylight
 * - Rare cave moth near the terracotta kandil edge (every 70–130s)
 * - Audio-synced dry water droplet + 0.5s damp-rock glint on shadowed right edge
 */
export function renderCave1PLivingAtmosphere(p: Cave1PAtmosphereParams): void {
  ensureCaveAtmosphereInitialized();
  const {
    ctx,
    W,
    H,
    drawX,
    drawY,
    drawW,
    drawH,
    imgScale,
    dt,
    windTime,
    nightF,
    goldenF,
    overcastF,
    sessionProgress,
    reducedMotion,
  } = p;

  const toScreenX = (nx: number) => drawX + nx * drawW;
  const toScreenY = (ny: number) => drawY + ny * drawH;
  const progress = clamp01(sessionProgress);
  const breeze = stepCaveBreeze(dt, reducedMotion);
  const t = reducedMotion ? 0 : windTime;
  const dayVisibility = clamp01((1 - nightF * 1.12) * (1 - overcastF * 0.45));

  // 1. Subtle progress-maturing warm valley sunlight (full-screen, never darkens)
  if (dayVisibility > 0.04 && progress > 0.02) {
    const warmA = dayVisibility * progress * 0.075;
    const g = ctx.createRadialGradient(
      toScreenX(0.50),
      toScreenY(0.32),
      drawH * 0.05,
      toScreenX(0.50),
      toScreenY(0.38),
      drawW * 0.48
    );
    g.addColorStop(0.0, `rgba(255, 224, 168, ${warmA.toFixed(3)})`);
    g.addColorStop(0.55, `rgba(255, 206, 148, ${(warmA * 0.42).toFixed(3)})`);
    g.addColorStop(1.0, 'rgba(255, 198, 138, 0)');
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // 2. Slow thin mountain valley mist across distant slopes (opacity 0.08–0.15, wind & Break reactive)
  {
    const audioReact1P = stepAudioReactivity(dt);
    const windMul1P = audioReact1P.activeVenue === 'magara' ? audioReact1P.windMul : 1.0;
    const mistWindScale =
      clamp(0.35 + windMul1P * 0.72, 0.22, 1.38) * (1 - audioReact1P.relaxFactor * 0.38);
    const mistSprite = getValleyMistSprite();
    const mistDim = lerp(1.0, 0.34, nightF);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 4; i++) {
      const speed = (0.0038 + i * 0.0011 + breeze * 0.0015) * mistWindScale;
      const u = (((t * speed) + i * 0.26) % 1 + 1) % 1;
      const nx = lerp(0.18, 0.82, u);
      const ny = 0.45 + (i % 2) * 0.055 + Math.sin(t * 0.20 + i * 1.6) * 0.009;
      const edgeEnv = smoothstep(0.0, 0.20, u) * (1 - smoothstep(0.78, 1.0, u));
      const a = clamp01(lerp(0.09, 0.14, (i % 2) * 0.6 + goldenF * 0.2) * edgeEnv * mistDim);
      if (a <= 0.006) continue;
      const mw = drawW * (0.24 + (i % 3) * 0.05);
      const mh = drawH * (0.068 + (i % 2) * 0.020);
      ctx.globalAlpha = a;
      ctx.drawImage(mistSprite, toScreenX(nx) - mw * 0.5, toScreenY(ny) - mh * 0.5, mw, mh);
    }
    ctx.restore();
  }

  // 3. 8 Faint sunlit dust motes drifting slowly inside cave-mouth light
  if (!reducedMotion && dayVisibility > 0.05) {
    const moteSprite = getDustMoteSprite();
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < CAVE_DUST_MOTES.length; i++) {
      const m = CAVE_DUST_MOTES[i];
      const mx = toScreenX(m.bx + Math.sin(t * m.sx + m.ph) * m.rx - breeze * 0.005);
      const my = toScreenY(m.by - 0.04 + Math.cos(t * m.sy + m.ph * 1.2) * m.ry);
      const tw = 0.38 + 0.62 * Math.sin(t * 0.45 + m.ph * 2.0);
      const a = clamp01(dayVisibility * tw * 0.22);
      if (a <= 0.01) continue;
      const d = m.sz * imgScale;
      ctx.globalAlpha = a;
      ctx.drawImage(moteSprite, mx - d * 0.5, my - d * 0.5, d, d);
    }
    ctx.restore();
  }

  // 4. Rare natural cave moth curving gently near the left terracotta kandil light edge (70–130s)
  stepAndDrawRareCaveMoth(
    ctx,
    toScreenX,
    toScreenY,
    drawW,
    drawH,
    imgScale,
    dt,
    0.205,
    0.72,
    reducedMotion
  );

  // 5. Audio-synced dry water droplet + 0.5s damp-stone impact ring glint
  syncAndStepSideDrops(dt, true, reducedMotion);
  drawSyncedSideDrops(ctx, toScreenX, toScreenY, imgScale, nightF);
}
