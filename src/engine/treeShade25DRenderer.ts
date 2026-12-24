import { getCachedImage } from './imageCache';
import {
  drawDriftingSkyClouds,
  drawHorizonGlidingBirds,
  drawMeadowButterflyAndPollen,
  drawSubtleSunlightBreath,
  PerchingBirdController,
  prefersReducedMotion,
  sampleCalmBreathingEnvelope,
} from './natureLifeRenderer';
import {
  consumeRareNatureTrigger,
  getRareNatureGeneration,
} from './rareNatureEventBus';
import { SanctuaryRenderParams } from './sanctuaryRenderer';
import {
  computePanoramicCoverStageRect,
  drawCroppedCoverImage,
  resolveVenueFocalPoint,
} from './sceneStageMath';
import { stepTreeBreezeBus } from './treeBreezeBus';
import { readAudioReactivity, stepAudioReactivity } from '../utils/audioReactivity';
import { isMobileOrNativePlatform } from '../utils/nativeBridge';

const treePerchingBird = new PerchingBirdController(1453, 14);
let fountainWaterPhaseSec = 0;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

interface FountainBasinLeafState {
  generation: number;
  phase: 'idle' | 'falling' | 'floating';
  cooldownSec: number;
  waitGraceSec: number;
  elapsed: number;
  fallDur: number;
  floatDur: number;
  startNX: number;
  startNY: number;
  landNX: number;
  landNY: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  eddyDir: number;
  driftTargetNX: number;
  driftTargetNY: number;
  sizeScale: number;
  hueShift: number;
}

const fountainLeafState: FountainBasinLeafState = {
  generation: -1,
  phase: 'idle',
  cooldownSec: 180 + Math.random() * 120,
  waitGraceSec: 0,
  elapsed: 0,
  fallDur: 3.6,
  floatDur: 7.6,
  startNX: 0.79,
  startNY: 0.17,
  landNX: 0.846,
  landNY: 0.6835,
  swayAmp: 0.026,
  swayFreq: 2.05,
  swayPhase: 0,
  eddyDir: 1,
  driftTargetNX: 0.822,
  driftTargetNY: 0.6845,
  sizeScale: 1.0,
  hueShift: 0,
};

function startFountainBasinLeafFall(reducedMotion: boolean): void {
  fountainLeafState.phase = 'falling';
  fountainLeafState.elapsed = 0;
  fountainLeafState.waitGraceSec = 0;
  fountainLeafState.fallDur = reducedMotion ? 1.8 : 3.2 + Math.random() * 1.1;
  fountainLeafState.floatDur = reducedMotion ? 5.8 : 6.4 + Math.random() * 2.4;
  // Detach from upper overhanging olive foliage right above & slightly left of fountain
  fountainLeafState.startNX = 0.765 + Math.random() * 0.085;
  fountainLeafState.startNY = 0.145 + Math.random() * 0.075;
  // Land strictly inside the sunlit stone kurna water pool (avoiding stone lip edges)
  fountainLeafState.landNX = 0.828 + Math.random() * 0.026;
  fountainLeafState.landNY = 0.6816 + Math.random() * 0.0038;
  fountainLeafState.swayAmp = reducedMotion ? 0.006 : 0.020 + Math.random() * 0.012;
  fountainLeafState.swayFreq = 1.85 + Math.random() * 0.55;
  fountainLeafState.swayPhase = Math.random() * Math.PI * 2;
  fountainLeafState.eddyDir = Math.random() < 0.5 ? 1 : -1;
  // Final gentle drift toward an inner basin rim corner before dissolving
  fountainLeafState.driftTargetNX =
    fountainLeafState.eddyDir > 0
      ? 0.816 + Math.random() * 0.012
      : 0.852 + Math.random() * 0.011;
  fountainLeafState.driftTargetNY = 0.6822 + Math.random() * 0.0042;
  fountainLeafState.sizeScale = 0.90 + Math.random() * 0.24;
  fountainLeafState.hueShift = (Math.random() - 0.5) * 14;
}

function stepFountainBasinLeaf(
  dt: number,
  breezeIntensity: number,
  reducedMotion: boolean
): void {
  const gen = getRareNatureGeneration('agac_golgesi');
  if (fountainLeafState.generation !== gen) {
    fountainLeafState.generation = gen;
    fountainLeafState.phase = 'idle';
    fountainLeafState.elapsed = 0;
    fountainLeafState.waitGraceSec = 0;
    fountainLeafState.cooldownSec = 180 + Math.random() * 120;
  }

  if (consumeRareNatureTrigger('agac_golgesi')) {
    startFountainBasinLeafFall(reducedMotion);
    return;
  }

  if (fountainLeafState.phase === 'idle') {
    fountainLeafState.cooldownSec -= dt;
    if (fountainLeafState.cooldownSec <= 0) {
      fountainLeafState.waitGraceSec += dt;
      // Trigger organically when the shared tree breeze engine swells (or after 14s grace)
      if (breezeIntensity >= 0.36 || fountainLeafState.waitGraceSec >= 14) {
        startFountainBasinLeafFall(reducedMotion);
      }
    }
    return;
  }

  fountainLeafState.elapsed += dt;
  if (fountainLeafState.phase === 'falling') {
    if (fountainLeafState.elapsed >= fountainLeafState.fallDur) {
      fountainLeafState.phase = 'floating';
      fountainLeafState.elapsed = 0;
    }
  } else if (fountainLeafState.phase === 'floating') {
    if (fountainLeafState.elapsed >= fountainLeafState.floatDur) {
      fountainLeafState.phase = 'idle';
      fountainLeafState.elapsed = 0;
      fountainLeafState.cooldownSec = 180 + Math.random() * 120;
    }
  }
}

function drawNaturalOliveLeaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  lenPx: number,
  widPx: number,
  rotRad: number,
  alpha: number,
  nightF: number,
  warmF: number,
  hueShift: number,
  perspectiveFlatY: number
): void {
  if (alpha <= 0.01) return;
  const lum = 1 - nightF * 0.56;
  const rBase = Math.round(clamp01((94 + hueShift + warmF * 24) / 255) * 255 * lum);
  const gBase = Math.round(clamp01((114 + hueShift * 0.6 + warmF * 10) / 255) * 255 * lum);
  const bBase = Math.round(clamp01((64 - warmF * 12) / 255) * 255 * lum);
  const rLight = Math.min(255, Math.round(rBase * 1.24));
  const gLight = Math.min(255, Math.round(gBase * 1.22));
  const bLight = Math.min(255, Math.round(bBase * 1.15));

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, perspectiveFlatY);
  ctx.rotate(rotRad);
  ctx.globalAlpha = clamp01(alpha);

  const grad = ctx.createLinearGradient(-lenPx * 0.5, -widPx * 0.4, lenPx * 0.5, widPx * 0.4);
  grad.addColorStop(0.0, `rgba(${Math.round(rBase * 0.72)}, ${Math.round(gBase * 0.76)}, ${Math.round(bBase * 0.72)}, 0.96)`);
  grad.addColorStop(0.45, `rgba(${rLight}, ${gLight}, ${bLight}, 0.96)`);
  grad.addColorStop(1.0, `rgba(${rBase}, ${gBase}, ${bBase}, 0.92)`);

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(-lenPx * 0.52, 0);
  ctx.quadraticCurveTo(-lenPx * 0.06, -widPx * 0.62, lenPx * 0.52, 0);
  ctx.quadraticCurveTo(-lenPx * 0.06, widPx * 0.62, -lenPx * 0.52, 0);
  ctx.closePath();
  ctx.fill();

  // Subtle central midrib vein (never cartoon outline)
  ctx.strokeStyle = `rgba(${Math.round(rBase * 0.55)}, ${Math.round(gBase * 0.58)}, ${Math.round(bBase * 0.52)}, 0.42)`;
  ctx.lineWidth = Math.max(0.45, widPx * 0.14);
  ctx.beginPath();
  ctx.moveTo(-lenPx * 0.42, 0);
  ctx.quadraticCurveTo(0, -widPx * 0.04, lenPx * 0.44, 0);
  ctx.stroke();
  ctx.restore();
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutSine(t: number): number {
  const c = clamp01(t);
  return -(Math.cos(Math.PI * c) - 1) * 0.5;
}

// ============================================================================
// 2.5D LIVE INTERACTIVE TREE SHADE SCENE (AĞAÇ GÖLGESİ)
// - Strictly lazy-loaded ONLY when Ağaç Gölgesi renders (prevents 429 bursts)
// - Zero ctx.filter = 'blur' (all glows, shadows, mist & dappled light use
//   cached offscreen radial sprites for locked 60 FPS)
// - Living dervish (/dervis-agac.png), articulated 60 FPS quadruped tortoise,
//   fresh wild clover/leaf tuft eaten leaf-by-leaf at completion, flowing stone
//   fountain, root clay oil lamp (Ateş/Ocak), and full climate/time harmony
// ============================================================================

interface LeafBitParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  size: number;
  age: number;
  life: number;
}

interface DriftingCanopyLeaf {
  nx: number;
  ny: number;
  groundY: number;
  vy: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  tumblePhase: number;
  tumbleSpeed: number;
  rot: number;
  lengthPx: number;
  widthPx: number;
  rgb: readonly [number, number, number];
  landed: boolean;
  landedAge: number;
  fadeDuration: number;
  age: number;
  delaySec: number;
}

interface TreeShade25DState {
  lastWindTime: number;
  smoothActiveBlend: number;
  // Living dervish organic cycles
  postureCooldown: number;
  postureAge: number;
  postureDur: number;
  postureDir: number;
  pageTurnCooldown: number;
  pageTurnAge: number;
  pageTurnDur: number;
  pageTurnSoundFired: boolean;
  gazeCooldown: number;
  gazeAge: number;
  gazeDur: number;
  // Articulated 60 FPS quadruped tortoise state (authentic stop -> linger/look -> real-stride walk)
  tortDisplayProgress: number; // [0..1] along path from fountain -> wild leaf tuft
  tortMode: 'idle_look' | 'walking';
  tortBurstTargetProg: number;
  tortWalkPhase: number; // radians driven 1:1 by real ground distance traveled (zero treadmill!)
  tortWalkBlend: number; // [0..1] smooth walk-to-planted-feet settle factor
  tortIdleNeckExt: number; // [0..1] gentle neck stretch while pausing to survey meadow
  tortIdleDip: number; // [0..1] gentle dip toward grass blades while lingering
  tortBlinkCooldown: number;
  tortBlinkAge: number;
  tortLookCooldown: number;
  tortLookAge: number;
  tortLookDur: number;
  tortLookDir: number;
  // Target wild leaf tuft eating & peaceful post-meal rest state
  leavesEaten: number; // 0..7 leaves consumed one-by-one on each bite
  biteCycleAge: number; // [0..biteCycleDur] within current lean->bite->chew cycle
  biteTriggeredThisCycle: boolean;
  restBlend: number; // [0..1] peaceful rest posture after all leaves are eaten
  leafBits: LeafBitParticle[];
  // Gust-triggered rare natural drifting canopy leaves (1–2 leaves every 15–30s)
  driftingLeaves: DriftingCanopyLeaf[];
  nextLeafDropCooldown: number;
  lastLeafGustId: number;
  leafRngSeed: number;
}

const TOTAL_WILD_LEAVES = 7;
const BITE_CYCLE_DUR = 2.05; // seconds per natural lean -> open mouth -> bite -> chew cycle

const tree25DState: TreeShade25DState = {
  lastWindTime: -1,
  smoothActiveBlend: 1,
  postureCooldown: 15.5,
  postureAge: -1,
  postureDur: 2.6,
  postureDir: 1,
  pageTurnCooldown: 29.0,
  pageTurnAge: -1,
  pageTurnDur: 2.55,
  pageTurnSoundFired: false,
  gazeCooldown: 20.5,
  gazeAge: -1,
  gazeDur: 4.8,
  tortDisplayProgress: -1,
  tortMode: 'idle_look',
  tortBurstTargetProg: 0,
  tortWalkPhase: 0,
  tortWalkBlend: 0,
  tortIdleNeckExt: 0.4,
  tortIdleDip: 0,
  tortBlinkCooldown: 3.4,
  tortBlinkAge: -1,
  tortLookCooldown: 4.2,
  tortLookAge: -1,
  tortLookDur: 3.1,
  tortLookDir: 1,
  leavesEaten: 0,
  biteCycleAge: 0,
  biteTriggeredThisCycle: false,
  restBlend: 0,
  leafBits: [],
  driftingLeaves: [],
  nextLeafDropCooldown: 6.5,
  lastLeafGustId: -1,
  leafRngSeed: 0x2f81b4c3,
};

function nextLeafRand01(): number {
  tree25DState.leafRngSeed = (tree25DState.leafRngSeed * 1664525 + 1013904223) >>> 0;
  return tree25DState.leafRngSeed / 4294967296;
}

// Natural olive-green & sun-warmed yellow-olive leaf tones sampled directly from /agac-bg.jpg
const NATURAL_CANOPY_LEAF_TONES: ReadonlyArray<readonly [number, number, number]> = [
  [114, 128, 64], // muted sunlit olive green
  [146, 144, 70], // warm yellow-olive
  [96, 112, 56],  // shaded plane-tree olive
  [162, 150, 78], // dry golden-olive
];

// 6 slow-drifting faint light/pollen motes suspended inside the sunlit canopy shafts
const CANOPY_SUNBEAM_MOTES: ReadonlyArray<{
  bx: number;
  by: number;
  ax: number;
  ay: number;
  spd: number;
  size: number;
  ph: number;
  peakA: number;
}> = [
  { bx: 0.34, by: 0.36, ax: 0.022, ay: 0.018, spd: 0.24, size: 4.6, ph: 0.4, peakA: 0.28 },
  { bx: 0.46, by: 0.42, ax: 0.026, ay: 0.020, spd: 0.21, size: 5.2, ph: 1.9, peakA: 0.31 },
  { bx: 0.56, by: 0.38, ax: 0.024, ay: 0.016, spd: 0.27, size: 4.2, ph: 3.1, peakA: 0.25 },
  { bx: 0.64, by: 0.50, ax: 0.028, ay: 0.022, spd: 0.19, size: 5.0, ph: 4.4, peakA: 0.29 },
  { bx: 0.42, by: 0.58, ax: 0.020, ay: 0.017, spd: 0.23, size: 4.4, ph: 5.3, peakA: 0.24 },
  { bx: 0.72, by: 0.44, ax: 0.025, ay: 0.019, spd: 0.22, size: 4.8, ph: 2.5, peakA: 0.27 },
];

// Cached offscreen radial sprites (ZERO ctx.filter = 'blur')
let cachedTreeContactShadow: HTMLCanvasElement | null = null;
let cachedTreeSunSpot: HTMLCanvasElement | null = null;
let cachedTreePollenMote: HTMLCanvasElement | null = null;
let cachedTreeMistWisp: HTMLCanvasElement | null = null;
let cachedTreeDawnGlow: HTMLCanvasElement | null = null;
let cachedTreeSunsetGlow: HTMLCanvasElement | null = null;
let cachedTreeMoonGlow: HTMLCanvasElement | null = null;
let cachedTreeFirefly: HTMLCanvasElement | null = null;
let cachedTreePauseVignette: HTMLCanvasElement | null = null;
let cachedDervishBreathSrc: HTMLImageElement | null = null;
let cachedDervishBreathPatch: HTMLCanvasElement | null = null;

/**
 * Builds a soft radial-gradient masked copy of `/dervis-agac.png` strictly isolating
 * the seated dervish's upper back, ribcage, and shoulders (0% alpha at waist, hips,
 * sheepskin, and turban edges — zero hard seams or ghosting).
 */
function getDervishUpperBackBreathPatch(dervishImg: HTMLImageElement): HTMLCanvasElement {
  if (cachedDervishBreathSrc === dervishImg && cachedDervishBreathPatch) {
    return cachedDervishBreathPatch;
  }
  cachedDervishBreathSrc = dervishImg;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    g.drawImage(dervishImg, 0, 0, size, size);
    // Elliptical feather mask centered strictly on upper back, chest & shoulders (cx=0.445, cy=0.465)
    g.globalCompositeOperation = 'destination-in';
    g.save();
    const cx = 0.445 * size;
    const cy = 0.465 * size;
    const rx = 0.245 * size;
    const ry = 0.168 * size;
    g.translate(cx, cy);
    g.scale(1, ry / rx);
    const maskGrad = g.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
    maskGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    maskGrad.addColorStop(0.42, 'rgba(255, 255, 255, 0.92)');
    maskGrad.addColorStop(0.72, 'rgba(255, 255, 255, 0.34)');
    maskGrad.addColorStop(0.90, 'rgba(255, 255, 255, 0.06)');
    maskGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    g.fillStyle = maskGrad;
    g.beginPath();
    g.arc(0, 0, rx, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  cachedDervishBreathPatch = c;
  return c;
}

function makeTreeRadialSprite(
  size: number,
  stops: Array<[number, string]>
): HTMLCanvasElement {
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

function getTreeContactShadow(): HTMLCanvasElement {
  if (!cachedTreeContactShadow) {
    cachedTreeContactShadow = makeTreeRadialSprite(192, [
      [0.0, 'rgba(14, 10, 6, 0.78)'],
      [0.45, 'rgba(18, 13, 8, 0.46)'],
      [0.78, 'rgba(20, 15, 10, 0.14)'],
      [1.0, 'rgba(20, 15, 10, 0)'],
    ]);
  }
  return cachedTreeContactShadow;
}

function getTreeSunSpot(): HTMLCanvasElement {
  if (!cachedTreeSunSpot) {
    cachedTreeSunSpot = makeTreeRadialSprite(160, [
      [0.0, 'rgba(255, 244, 198, 0.54)'],
      [0.42, 'rgba(255, 232, 166, 0.26)'],
      [0.75, 'rgba(248, 214, 132, 0.08)'],
      [1.0, 'rgba(240, 200, 110, 0)'],
    ]);
  }
  return cachedTreeSunSpot;
}

function getTreePollenMote(): HTMLCanvasElement {
  if (!cachedTreePollenMote) {
    cachedTreePollenMote = makeTreeRadialSprite(48, [
      [0.0, 'rgba(255, 252, 228, 0.96)'],
      [0.40, 'rgba(255, 234, 166, 0.60)'],
      [0.76, 'rgba(242, 202, 110, 0.16)'],
      [1.0, 'rgba(232, 184, 82, 0)'],
    ]);
  }
  return cachedTreePollenMote;
}

function getTreeMistWisp(): HTMLCanvasElement {
  if (!cachedTreeMistWisp) {
    cachedTreeMistWisp = makeTreeRadialSprite(160, [
      [0.0, 'rgba(248, 236, 226, 0.46)'],
      [0.46, 'rgba(232, 222, 218, 0.22)'],
      [0.80, 'rgba(210, 208, 212, 0.06)'],
      [1.0, 'rgba(195, 198, 206, 0)'],
    ]);
  }
  return cachedTreeMistWisp;
}

function getTreeDawnGlow(): HTMLCanvasElement {
  if (!cachedTreeDawnGlow) {
    cachedTreeDawnGlow = makeTreeRadialSprite(256, [
      [0.0, 'rgba(255, 218, 178, 0.82)'],
      [0.36, 'rgba(255, 178, 146, 0.42)'],
      [0.72, 'rgba(228, 138, 134, 0.14)'],
      [1.0, 'rgba(182, 108, 128, 0)'],
    ]);
  }
  return cachedTreeDawnGlow;
}

function getTreeSunsetGlow(): HTMLCanvasElement {
  if (!cachedTreeSunsetGlow) {
    cachedTreeSunsetGlow = makeTreeRadialSprite(256, [
      [0.0, 'rgba(255, 178, 86, 0.86)'],
      [0.38, 'rgba(232, 98, 42, 0.48)'],
      [0.72, 'rgba(166, 56, 36, 0.16)'],
      [1.0, 'rgba(104, 30, 28, 0)'],
    ]);
  }
  return cachedTreeSunsetGlow;
}

function getTreeMoonGlow(): HTMLCanvasElement {
  if (!cachedTreeMoonGlow) {
    cachedTreeMoonGlow = makeTreeRadialSprite(256, [
      [0.0, 'rgba(210, 228, 255, 0.78)'],
      [0.34, 'rgba(148, 180, 236, 0.36)'],
      [0.70, 'rgba(84, 118, 182, 0.11)'],
      [1.0, 'rgba(42, 64, 118, 0)'],
    ]);
  }
  return cachedTreeMoonGlow;
}

function getTreeFirefly(): HTMLCanvasElement {
  if (!cachedTreeFirefly) {
    cachedTreeFirefly = makeTreeRadialSprite(64, [
      [0.0, 'rgba(254, 255, 214, 1.0)'],
      [0.24, 'rgba(232, 246, 126, 0.72)'],
      [0.58, 'rgba(186, 216, 68, 0.24)'],
      [1.0, 'rgba(148, 186, 46, 0)'],
    ]);
  }
  return cachedTreeFirefly;
}

function getTreePauseVignette(): HTMLCanvasElement {
  if (!cachedTreePauseVignette) {
    const s = 256;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const g = c.getContext('2d');
    if (g) {
      const h = s * 0.5;
      const grad = g.createRadialGradient(h, h, s * 0.24, h, h, s * 0.64);
      grad.addColorStop(0, 'rgba(6, 8, 12, 0)');
      grad.addColorStop(0.68, 'rgba(6, 8, 12, 0.22)');
      grad.addColorStop(1, 'rgba(4, 6, 10, 0.68)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    }
    cachedTreePauseVignette = c;
  }
  return cachedTreePauseVignette;
}

const TREE_SKY_STARS: Array<{ x: number; y: number; r: number; ph: number }> = [
  { x: 0.42, y: 0.28, r: 1.15, ph: 0.4 },
  { x: 0.49, y: 0.26, r: 1.35, ph: 1.8 },
  { x: 0.55, y: 0.34, r: 1.05, ph: 2.9 },
  { x: 0.62, y: 0.24, r: 1.25, ph: 0.9 },
  { x: 0.69, y: 0.32, r: 1.4, ph: 3.7 },
  { x: 0.74, y: 0.19, r: 1.1, ph: 4.5 },
  { x: 0.78, y: 0.29, r: 1.3, ph: 1.3 },
  { x: 0.83, y: 0.15, r: 1.45, ph: 2.4 },
  { x: 0.86, y: 0.26, r: 1.05, ph: 5.1 },
  { x: 0.91, y: 0.11, r: 1.35, ph: 0.6 },
  { x: 0.94, y: 0.21, r: 1.2, ph: 3.2 },
  { x: 0.96, y: 0.31, r: 1.0, ph: 4.9 },
  { x: 0.77, y: 0.38, r: 1.1, ph: 2.1 },
  { x: 0.88, y: 0.35, r: 1.25, ph: 5.6 },
  { x: 0.66, y: 0.39, r: 1.0, ph: 1.5 },
  { x: 0.58, y: 0.40, r: 0.95, ph: 3.8 },
];

const DAPPLED_LIGHT_SPOTS: Array<{ x: number; y: number; rx: number; ry: number; ph: number; onTrunk?: boolean }> = [
  // Shaded soil, sheepskin & dirt-path dappled sunlight spots
  { x: 0.225, y: 0.795, rx: 0.032, ry: 0.015, ph: 0.2 },
  { x: 0.315, y: 0.845, rx: 0.040, ry: 0.018, ph: 1.4 },
  { x: 0.385, y: 0.775, rx: 0.034, ry: 0.015, ph: 2.7 },
  { x: 0.465, y: 0.855, rx: 0.044, ry: 0.020, ph: 0.9 },
  { x: 0.540, y: 0.815, rx: 0.048, ry: 0.021, ph: 3.5 },
  { x: 0.175, y: 0.895, rx: 0.038, ry: 0.016, ph: 4.8 },
  { x: 0.420, y: 0.925, rx: 0.042, ry: 0.018, ph: 2.1 },
  // Gentle canopy-filtered sun dapples playing along the gnarled tree trunk & root bark
  { x: 0.165, y: 0.485, rx: 0.024, ry: 0.032, ph: 1.1, onTrunk: true },
  { x: 0.215, y: 0.565, rx: 0.028, ry: 0.036, ph: 2.9, onTrunk: true },
  { x: 0.145, y: 0.635, rx: 0.022, ry: 0.028, ph: 4.2, onTrunk: true },
  { x: 0.258, y: 0.655, rx: 0.025, ry: 0.022, ph: 5.4, onTrunk: true },
  // Subtle komorebi sunlight dapples across the upper stone fountain stones
  { x: 0.835, y: 0.512, rx: 0.026, ry: 0.013, ph: 1.8 },
  { x: 0.892, y: 0.538, rx: 0.024, ry: 0.012, ph: 3.9 },
];

const TREE_FIREFLIES: Array<{ bx: number; by: number; ax: number; ay: number; spd: number; ph: number }> = [
  { bx: 0.14, by: 0.72, ax: 0.030, ay: 0.022, spd: 0.52, ph: 0.3 },
  { bx: 0.22, by: 0.66, ax: 0.028, ay: 0.024, spd: 0.44, ph: 1.9 },
  { bx: 0.34, by: 0.64, ax: 0.032, ay: 0.020, spd: 0.58, ph: 3.4 },
  { bx: 0.44, by: 0.70, ax: 0.036, ay: 0.026, spd: 0.48, ph: 4.8 },
  { bx: 0.18, by: 0.84, ax: 0.026, ay: 0.018, spd: 0.41, ph: 2.5 },
  { bx: 0.56, by: 0.76, ax: 0.042, ay: 0.022, spd: 0.55, ph: 0.9 },
  { bx: 0.68, by: 0.72, ax: 0.034, ay: 0.020, spd: 0.47, ph: 5.2 },
  { bx: 0.76, by: 0.82, ax: 0.030, ay: 0.024, spd: 0.51, ph: 3.1 },
  { bx: 0.90, by: 0.76, ax: 0.028, ay: 0.022, spd: 0.46, ph: 1.4 },
];

interface WildLeafSpec {
  // Ordered so right-most leaves closest to tortoise's mouth get eaten first (0 -> 6)
  stemX: number; // root offset in local tuft units
  stemY: number;
  tipX: number;
  tipY: number;
  leafLen: number;
  leafW: number;
  angle: number;
  kind: 'clover' | 'blade';
  hueShift: number; // subtle botanical green variation
  swayPhase: number;
}

const WILD_CLOVER_TUFT: ReadonlyArray<WildLeafSpec> = [
  // 0: right-most tender sprig (first bite!)
  { stemX: 5.2, stemY: 1.0, tipX: 13.5, tipY: -7.5, leafLen: 7.4, leafW: 4.3, angle: -0.45, kind: 'clover', hueShift: 8, swayPhase: 0.4 },
  // 1: upper-right wild leaf
  { stemX: 3.4, stemY: 0.2, tipX: 9.5, tipY: -13.0, leafLen: 8.2, leafW: 4.1, angle: -1.05, kind: 'blade', hueShift: -5, swayPhase: 1.5 },
  // 2: low-right clover leaflet
  { stemX: 2.2, stemY: 2.2, tipX: 11.2, tipY: -2.6, leafLen: 6.8, leafW: 4.4, angle: -0.15, kind: 'clover', hueShift: 12, swayPhase: 2.6 },
  // 3: tall central tender sprig
  { stemX: 0.2, stemY: -0.4, tipX: 1.8, tipY: -15.2, leafLen: 8.6, leafW: 4.5, angle: -1.46, kind: 'clover', hueShift: 2, swayPhase: 3.7 },
  // 4: mid-left wild leaf
  { stemX: -2.4, stemY: 0.8, tipX: -7.8, tipY: -11.4, leafLen: 8.0, leafW: 4.0, angle: -2.18, kind: 'blade', hueShift: -8, swayPhase: 4.8 },
  // 5: low-center-left clover
  { stemX: -3.6, stemY: 1.8, tipX: -11.5, tipY: -5.4, leafLen: 7.0, leafW: 4.2, angle: -2.65, kind: 'clover', hueShift: 6, swayPhase: 5.5 },
  // 6: final inner tender heart leaf
  { stemX: -0.8, stemY: 1.2, tipX: -3.4, tipY: -9.8, leafLen: 7.2, leafW: 4.2, angle: -1.85, kind: 'clover', hueShift: 14, swayPhase: 2.1 },
];

interface SceneLightTone {
  nightF: number;
  sunsetF: number;
  sunriseF: number;
  wetColdF: number;
  snowF: number;
  lampF: number;
}

function shadeOrganicRgb(
  r: number,
  g: number,
  b: number,
  tone: SceneLightTone,
  alpha = 1
): string {
  const { nightF, sunsetF, sunriseF, wetColdF, snowF, lampF } = tone;
  const warm = sunsetF * 0.42 + sunriseF * 0.22 + lampF * (0.14 + nightF * 0.26);
  const cool = nightF * 0.72 + wetColdF * 0.22;

  let rr = r * (1 + warm * 0.32 - cool * 0.64);
  let gg = g * (1 + warm * 0.08 - cool * 0.56);
  let bb = b * (1 - warm * 0.16 - cool * 0.34);

  // Subtle frost tint on foliage/shell if snowing heavily
  if (snowF > 0.15) {
    const f = snowF * 0.16;
    rr = lerp(rr, 205 * (1 - nightF * 0.58), f);
    gg = lerp(gg, 214 * (1 - nightF * 0.55), f);
    bb = lerp(bb, 224 * (1 - nightF * 0.48), f);
  }

  const cr = Math.max(0, Math.min(255, Math.round(rr)));
  const cg = Math.max(0, Math.min(255, Math.round(gg)));
  const cb = Math.max(0, Math.min(255, Math.round(bb)));
  return alpha >= 0.999
    ? `rgb(${cr}, ${cg}, ${cb})`
    : `rgba(${cr}, ${cg}, ${cb}, ${alpha.toFixed(3)})`;
}

/**
 * Draws a natural, small wild clover & tender meadow-leaf tuft sprouting directly
 * out of the sunlit dirt-grass edge. Leaves vanish one-by-one as the tortoise bites them.
 */
function drawWildLeafTuft(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  leavesEaten: number,
  biteTremor: number,
  windTime: number,
  windStrength: number,
  tone: SceneLightTone
): void {
  const remaining = Math.max(0, TOTAL_WILD_LEAVES - leavesEaten);
  const shadowSprite = getTreeContactShadow();

  // Subtle grounded micro-shadow right at the soil root
  ctx.save();
  const shScale = lerp(0.45, 1.0, remaining / TOTAL_WILD_LEAVES);
  const shW = 30 * scale * shScale;
  const shH = 9.5 * scale * shScale;
  ctx.globalAlpha = (0.48 - tone.nightF * 0.18) * shScale;
  ctx.drawImage(shadowSprite, x - shW * 0.5, y - shH * 0.32, shW, shH);
  ctx.restore();

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';

  // Tiny nibbled stem stubs left on the soil for already-eaten leaves
  for (let i = 0; i < Math.min(leavesEaten, TOTAL_WILD_LEAVES); i++) {
    const lf = WILD_CLOVER_TUFT[i];
    ctx.strokeStyle = shadeOrganicRgb(76, 98, 46, tone, 0.85);
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(lf.stemX, lf.stemY);
    ctx.lineTo(
      lerp(lf.stemX, lf.tipX, 0.24),
      lerp(lf.stemY, lf.tipY, 0.24)
    );
    ctx.stroke();
  }

  // Draw remaining fresh leaves (back-to-front for natural depth)
  for (let i = TOTAL_WILD_LEAVES - 1; i >= leavesEaten; i--) {
    const lf = WILD_CLOVER_TUFT[i];
    const isNextTarget = i === leavesEaten;
    const breeze =
      Math.sin(windTime * (1.85 + windStrength * 0.55) + lf.swayPhase) *
      (1.1 + windStrength * 1.4);
    const tremorX = isNextTarget ? Math.sin(windTime * 28) * biteTremor * 2.2 : 0;
    const tremorY = isNextTarget ? biteTremor * 1.6 : 0;

    const tx = lf.tipX + breeze + tremorX;
    const ty = lf.tipY + tremorY;
    const cx = (lf.stemX + tx) * 0.5 + breeze * 0.35;
    const cy = (lf.stemY + ty) * 0.5 - 1.6;

    // Slender organic stem
    ctx.strokeStyle = shadeOrganicRgb(72 + lf.hueShift * 0.4, 102 + lf.hueShift * 0.6, 42, tone);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(lf.stemX, lf.stemY);
    ctx.quadraticCurveTo(cx, cy, tx, ty);
    ctx.stroke();

    const leafRot = Math.atan2(ty - cy, tx - cx);
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(leafRot);

    const baseR = 88 + lf.hueShift;
    const baseG = 132 + lf.hueShift;
    const baseB = 50 + lf.hueShift * 0.3;

    if (lf.kind === 'clover') {
      // Three-lobed fresh wild clover trefoil
      for (let lobe = -1; lobe <= 1; lobe++) {
        ctx.save();
        ctx.rotate(lobe * 0.92);
        const lr = lf.leafLen * (lobe === 0 ? 0.54 : 0.46);
        const lw = lf.leafW * (lobe === 0 ? 0.58 : 0.52);
        ctx.fillStyle = shadeOrganicRgb(
          baseR + (lobe === 0 ? 12 : -4),
          baseG + (lobe === 0 ? 14 : -4),
          baseB + (lobe === 0 ? 4 : -2),
          tone
        );
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(lr * 0.45, -lw, lr * 1.12, -lw * 0.72, lr * 0.92, 0);
        ctx.bezierCurveTo(lr * 1.12, lw * 0.72, lr * 0.45, lw, 0, 0);
        ctx.closePath();
        ctx.fill();

        // Delicate pale clover chevron vein
        ctx.strokeStyle = shadeOrganicRgb(152, 186, 104, tone, 0.42);
        ctx.lineWidth = 0.55;
        ctx.beginPath();
        ctx.moveTo(lr * 0.25, -lw * 0.28);
        ctx.quadraticCurveTo(lr * 0.48, 0, lr * 0.25, lw * 0.28);
        ctx.stroke();
        ctx.restore();
      }
    } else {
      // Tender serrated wild meadow leaf
      const len = lf.leafLen;
      const wid = lf.leafW;
      ctx.fillStyle = shadeOrganicRgb(baseR, baseG, baseB, tone);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(len * 0.42, -wid, len, -wid * 0.08);
      ctx.quadraticCurveTo(len * 0.48, wid * 0.85, 0, 0);
      ctx.closePath();
      ctx.fill();

      // Sunlit upper-half highlight & crisp central midrib vein
      ctx.fillStyle = shadeOrganicRgb(baseR + 22, baseG + 24, baseB + 8, tone, 0.45);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(len * 0.44, -wid * 0.82, len * 0.92, -wid * 0.06);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = shadeOrganicRgb(146, 178, 92, tone, 0.55);
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(0.5, 0);
      ctx.lineTo(len * 0.82, -wid * 0.04);
      ctx.stroke();
    }

    ctx.restore();
  }

  ctx.restore();
}

interface ArticulatedTortoiseDrawParams {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number; // ground contact plane beneath feet
  scale: number; // 1.0 ≈ 76px visual length
  walkPhase: number; // distance-locked radians for diagonal 4-leg gait
  walkBlend: number; // 0 = planted flat on dirt, 1 = actively stepping forward
  breathWave: number; // [-1..1] subtle calm breathing
  lookAngle: number; // gentle head look up/down/side offset (radians)
  idleNeckExt: number; // [0..1] subtle neck stretch while pausing to survey grass
  idleDip: number; // [0..1] subtle head dip toward nearby grass blades while lingering
  blinkAmount: number; // [0..1] eyelid closure
  eatLean: number; // [0..1] neck dipping down toward wild leaf tuft
  mouthOpen: number; // [0..1] jaw opening for biting & chewing
  restBlend: number; // [0..1] peaceful relaxed post-meal posture
  tone: SceneLightTone;
}

/**
 * Computes a single quadruped leg's foot placement `(dx, dy)` and knee bend `(kneeX, kneeY)`
 * from a periodic gait cycle `phase`:
 * - Swing phase `[0 .. 0.44]`: foot lifts clearly off the earth and swings forward (leftward).
 * - Stance phase `[0.44 .. 1.00]`: foot stays planted firmly on the dirt pushing backward.
 */
function sampleTortoiseLeg(
  phaseRad: number,
  strideX: number,
  liftY: number,
  walkBlend: number,
  restBlend: number
): { footX: number; footY: number; lift: number } {
  const u = (((phaseRad / (Math.PI * 2)) % 1) + 1) % 1;
  const swingFrac = 0.44;
  let rawX = 0;
  let rawLift = 0;

  if (u < swingFrac) {
    // Foot lifted & swinging forward (toward -X because tortoise walks left!)
    const s = u / swingFrac;
    rawX = lerp(strideX, -strideX, easeInOutSine(s));
    rawLift = Math.sin(s * Math.PI);
  } else {
    // Stance phase: foot planted flat on earth pushing body forward (+X relative to shell)
    const st = (u - swingFrac) / (1 - swingFrac);
    rawX = lerp(-strideX, strideX, st);
    rawLift = 0;
  }

  const active = walkBlend * (1 - restBlend);
  return {
    footX: rawX * active,
    footY: -rawLift * liftY * active + restBlend * 1.4,
    lift: rawLift * active,
  };
}

function drawTortoiseLeg(
  ctx: CanvasRenderingContext2D,
  hipX: number,
  hipY: number,
  footX: number,
  footY: number,
  isFront: boolean,
  isFarSide: boolean,
  tone: SceneLightTone
): void {
  const shade = isFarSide ? 0.74 : 1.0;
  const kneeBiasX = isFront ? -3.4 : 2.6;
  const kneeX = (hipX + footX) * 0.5 + kneeBiasX;
  const kneeY = (hipY + footY) * 0.5 - 1.2;

  // Upper scaly limb (hip -> knee)
  ctx.strokeStyle = shadeOrganicRgb(116 * shade, 102 * shade, 72 * shade, tone);
  ctx.lineWidth = isFront ? 6.6 : 6.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(kneeX, kneeY);
  ctx.stroke();

  // Lower sturdy elephantine tortoise leg (knee -> foot)
  ctx.strokeStyle = shadeOrganicRgb(106 * shade, 94 * shade, 66 * shade, tone);
  ctx.lineWidth = isFront ? 5.8 : 5.6;
  ctx.beginPath();
  ctx.moveTo(kneeX, kneeY);
  ctx.lineTo(footX, footY - 1.4);
  ctx.stroke();

  // Subtle sunlit front scale ridge on near-side legs
  if (!isFarSide) {
    ctx.strokeStyle = shadeOrganicRgb(148, 134, 96, tone, 0.58);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(hipX - 1.2, hipY + 0.5);
    ctx.lineTo(kneeX - 1.4, kneeY);
    ctx.lineTo(footX - 1.6, footY - 2.0);
    ctx.stroke();
  }

  // Broad padded foot & 3 tiny dark blunt tortoise claws
  ctx.fillStyle = shadeOrganicRgb(96 * shade, 84 * shade, 58 * shade, tone);
  ctx.beginPath();
  ctx.ellipse(footX - 1.2, footY - 1.0, 4.3, 2.3, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = shadeOrganicRgb(58 * shade, 48 * shade, 34 * shade, tone);
  for (let c = 0; c < 3; c++) {
    const cx = footX - 4.4 + c * 1.3;
    const cy = footY - 0.5 + c * 0.35;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 1.05, 0.65, -0.25, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draws an articulated 60 FPS Anatolian tortoise (*Testudo graeca*) facing LEFT:
 * - Grounded soft contact shadow
 * - 4 independent articulated legs using diagonal quadruped gait (FR+BL, FL+BR)
 * - Domed olive-umber carapace with natural hexagonal scute plates & scalloped rim
 * - Articulated wrinkled neck, blinking eye, and opening/closing jaw for biting & chewing
 */
function drawArticulatedTortoise(p: ArticulatedTortoiseDrawParams): void {
  const {
    ctx,
    x,
    y,
    scale,
    walkPhase,
    walkBlend,
    breathWave,
    lookAngle,
    idleNeckExt,
    idleDip,
    blinkAmount,
    eatLean,
    mouthOpen,
    restBlend,
    tone,
  } = p;

  // Diagonal quadruped gait pairs — strictly locked flat (footX=0, footY=0) whenever walkBlend === 0!
  const nearFront = sampleTortoiseLeg(walkPhase, 4.6, 3.6, walkBlend, restBlend);
  const farBack = sampleTortoiseLeg(walkPhase + 0.14, 4.3, 3.1, walkBlend, restBlend);
  const farFront = sampleTortoiseLeg(walkPhase + Math.PI, 4.6, 3.6, walkBlend, restBlend);
  const nearBack = sampleTortoiseLeg(walkPhase + Math.PI + 0.14, 4.3, 3.1, walkBlend, restBlend);

  // Subtle shell sway ONLY while walking; completely planted when stopped/lingering!
  const stepSwayRad = Math.sin(walkPhase) * 0.032 * walkBlend * (1 - restBlend);
  const stepBobY = -Math.abs(Math.sin(walkPhase)) * 1.0 * walkBlend * (1 - restBlend);
  const restSettleY = restBlend * 2.2;
  const breathY = breathWave * 0.28 * (1 - walkBlend * 0.5);
  const shellOffsetY = stepBobY + restSettleY + breathY * 0.35;
  const shellTilt = stepSwayRad - eatLean * 0.08 + restBlend * 0.025;

  // 1. Soft earth-integrated contact shadow directly beneath shell & planted feet
  const shadowSprite = getTreeContactShadow();
  ctx.save();
  const shW = 76 * scale * (1 + restBlend * 0.05);
  const shH = 18 * scale;
  ctx.globalAlpha = 0.58 - tone.nightF * 0.22;
  ctx.drawImage(shadowSprite, x - shW * 0.52, y - shH * 0.42, shW, shH);
  // Subtle tight ambient-occlusion dirt shadow right under plastron & feet
  ctx.fillStyle = `rgba(34, 26, 16, ${(0.28 * (1 - tone.nightF * 0.45)).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(x, y - 0.6 * scale, 24 * scale, 4.6 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // 2. FAR-SIDE LEGS (behind shell, occluded slightly darker for 3D depth)
  drawTortoiseLeg(ctx, -13.5, -9.5 + shellOffsetY, -14.5 + farFront.footX, -1.6 + farFront.footY, true, true, tone);
  drawTortoiseLeg(ctx, 13.5, -9.0 + shellOffsetY, 13.0 + farBack.footX, -1.6 + farBack.footY, false, true, tone);

  // 3. SMALL TUCKED TAIL AT REAR
  ctx.save();
  ctx.translate(22.5, -8.5 + shellOffsetY);
  ctx.rotate(0.18 + Math.sin(walkPhase) * 0.07 * walkBlend);
  ctx.fillStyle = shadeOrganicRgb(96, 84, 58, tone);
  ctx.beginPath();
  ctx.moveTo(0, -1.8);
  ctx.quadraticCurveTo(4.2, -0.6, 5.4, 2.2);
  ctx.quadraticCurveTo(2.0, 2.5, -0.5, 1.4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 4. ARTICULATED NECK, HEAD, BLINKING EYE & BITING JAW
  // While paused/lingering (walkBlend=0): feet stay 100% still while neck gently extends, looks around,
  // dips briefly toward grass, and blinks before resuming the next short burst of real steps!
  const walkNeckReach = Math.sin(walkPhase * 2) * 1.35 * walkBlend * (1 - restBlend);
  const idleStretch = (1 - walkBlend) * (1 - restBlend) * (1 - eatLean) * (idleNeckExt * 3.4 - 0.8);
  const idleHeadDipY = (1 - walkBlend) * (1 - restBlend) * (1 - eatLean) * idleDip * 4.2;
  const neckExt = lerp(1.0, 0.58, restBlend) + eatLean * 0.34;
  const neckBaseX = -18.5;
  const neckBaseY = -12.5 + shellOffsetY;
  const headX = neckBaseX - (13.4 * neckExt + walkNeckReach + idleStretch + eatLean * 3.8);
  const headY =
    neckBaseY -
    2.5 * (1 - restBlend * 0.55) +
    eatLean * 7.6 +
    idleHeadDipY +
    Math.sin(walkPhase * 2 + 0.6) * 0.55 * walkBlend +
    breathY * 0.35;

  // Wrinkled olive-earth neck connecting shell opening cleanly to head
  ctx.strokeStyle = shadeOrganicRgb(110, 98, 68, tone);
  ctx.lineWidth = 6.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(neckBaseX + 2.5, neckBaseY + 0.5);
  ctx.quadraticCurveTo(
    (neckBaseX + headX) * 0.5 + 1.2,
    (neckBaseY + headY) * 0.5 + 2.4 - eatLean * 1.4,
    headX + 2.6,
    headY + 0.4
  );
  ctx.stroke();

  // Subtle sunlit neck ridge
  ctx.strokeStyle = shadeOrganicRgb(136, 124, 88, tone, 0.48);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(neckBaseX + 1.0, neckBaseY - 1.8);
  ctx.quadraticCurveTo(
    (neckBaseX + headX) * 0.5 + 0.8,
    (neckBaseY + headY) * 0.5 - 0.2 - eatLean * 1.4,
    headX + 2.2,
    headY - 1.6
  );
  ctx.stroke();

  // Head + articulated upper skull & lower jaw
  const headAngle =
    lookAngle * (1 - eatLean) * (1 - restBlend * 0.7) -
    eatLean * 0.36 -
    idleDip * 0.22 * (1 - walkBlend) * (1 - eatLean) +
    restBlend * 0.08 +
    Math.sin(walkPhase) * 0.035 * walkBlend;

  ctx.save();
  ctx.translate(headX, headY);
  ctx.rotate(headAngle);

  // Articulated lower jaw (rotates downward around jaw hinge when biting/chewing!)
  const jawAngle = -mouthOpen * 0.46; // negative rotates downward on left-facing head!
  ctx.save();
  ctx.translate(1.2, 1.4);
  ctx.rotate(jawAngle);
  ctx.fillStyle = shadeOrganicRgb(104, 92, 64, tone);
  ctx.beginPath();
  ctx.moveTo(0.8, -0.4);
  ctx.quadraticCurveTo(-3.6, 2.8, -7.8, 1.0);
  ctx.quadraticCurveTo(-5.2, -0.8, 0.4, -1.0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Soft dark mouth interior visible only when jaw opens for a bite
  if (mouthOpen > 0.08) {
    ctx.fillStyle = shadeOrganicRgb(78, 46, 44, tone, clamp01(mouthOpen * 1.1));
    ctx.beginPath();
    ctx.moveTo(-1.2, 0.5);
    ctx.lineTo(-7.2, 0.2);
    ctx.lineTo(-6.2, 1.0 + mouthOpen * 2.9);
    ctx.closePath();
    ctx.fill();
  }

  // Upper domed tortoise head & blunt beak
  ctx.fillStyle = shadeOrganicRgb(126, 114, 78, tone);
  ctx.beginPath();
  ctx.moveTo(3.6, -1.2);
  ctx.quadraticCurveTo(1.2, -4.4, -3.8, -3.8);
  ctx.quadraticCurveTo(-8.4, -3.2, -8.8, 0.1);
  ctx.quadraticCurveTo(-5.8, 1.2, -0.8, 1.2);
  ctx.quadraticCurveTo(2.4, 1.4, 3.6, -1.2);
  ctx.closePath();
  ctx.fill();

  // Soft sunlit crown sheen on top of head
  ctx.fillStyle = shadeOrganicRgb(158, 146, 104, tone, 0.48);
  ctx.beginPath();
  ctx.ellipse(-2.8, -2.5, 3.8, 1.2, -0.08, 0, Math.PI * 2);
  ctx.fill();

  // Expressive dark eye with natural blinking & lazy peaceful half-lid while resting
  const eyeX = -3.8;
  const eyeY = -1.6;
  const lidClose = clamp01(Math.max(blinkAmount, restBlend * 0.65));
  if (lidClose < 0.88) {
    ctx.fillStyle = shadeOrganicRgb(24, 20, 16, tone);
    ctx.beginPath();
    ctx.ellipse(eyeX, eyeY, 1.35, 1.35 * (1 - lidClose * 0.85), 0, 0, Math.PI * 2);
    ctx.fill();
    if (lidClose < 0.45 && tone.nightF < 0.72) {
      ctx.fillStyle = 'rgba(255, 248, 224, 0.72)';
      ctx.beginPath();
      ctx.arc(eyeX - 0.35, eyeY - 0.35, 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = shadeOrganicRgb(68, 60, 42, tone);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(eyeX - 1.3, eyeY);
    ctx.quadraticCurveTo(eyeX, eyeY + 0.55, eyeX + 1.3, eyeY);
    ctx.stroke();
  }
  ctx.restore();

  // 5. DOMED CARAPACE SHELL & PLASTRON WITH REALISTIC ANATOLIAN SCUTE PLATES
  ctx.save();
  ctx.translate(0, shellOffsetY);
  ctx.rotate(shellTilt);

  // Under-belly plastron edge (warm dry ochre-tan)
  ctx.fillStyle = shadeOrganicRgb(138, 118, 78, tone);
  ctx.beginPath();
  ctx.ellipse(1.0, -7.2, 22.5, 4.4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Main domed carapace silhouette
  const shellGrad = ctx.createRadialGradient(-5.5, -24.5, 3.0, 1.0, -16.0, 27.5);
  shellGrad.addColorStop(0.0, shadeOrganicRgb(152, 130, 82, tone));
  shellGrad.addColorStop(0.45, shadeOrganicRgb(112, 94, 56, tone));
  shellGrad.addColorStop(0.84, shadeOrganicRgb(74, 60, 36, tone));
  shellGrad.addColorStop(1.0, shadeOrganicRgb(50, 40, 24, tone));

  ctx.fillStyle = shellGrad;
  ctx.beginPath();
  ctx.moveTo(-22.5, -8.2);
  ctx.bezierCurveTo(-23.0, -23.5, -11.5, -31.8, 1.2, -31.8);
  ctx.bezierCurveTo(14.5, -31.8, 24.8, -22.5, 24.0, -8.0);
  ctx.quadraticCurveTo(1.0, -5.0, -22.5, -8.2);
  ctx.closePath();
  ctx.fill();

  // Clip organic hexagonal scute plates & growth-ring shading inside the dome
  ctx.save();
  ctx.clip();

  // Costal & vertebral olive-ochre scute patches with dark umber borders
  const scutes: ReadonlyArray<readonly [number, number, number, number, number]> = [
    // [cx, cy, rx, ry, rot]
    [-11.5, -17.5, 5.8, 4.6, -0.28],
    [0.5, -20.2, 6.8, 5.1, -0.02],
    [12.8, -17.2, 6.2, 4.7, 0.26],
    [-6.2, -26.8, 5.4, 3.4, -0.15],
    [6.6, -26.6, 5.6, 3.5, 0.16],
    [-16.8, -11.4, 4.8, 2.8, -0.1],
    [-5.8, -11.0, 5.6, 3.0, 0.0],
    [6.2, -10.9, 5.6, 3.0, 0.02],
    [17.2, -11.3, 4.9, 2.8, 0.1],
  ];

  for (let i = 0; i < scutes.length; i++) {
    const [sx, sy, srx, sry, srot] = scutes[i];
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(srot);

    // Dark umber groove border
    ctx.fillStyle = shadeOrganicRgb(54, 42, 24, tone, 0.72);
    ctx.beginPath();
    ctx.ellipse(0, 0, srx, sry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Inner olive-tan scute plate
    ctx.fillStyle = shadeOrganicRgb(126, 108, 66, tone, 0.82);
    ctx.beginPath();
    ctx.ellipse(-0.3, -0.3, srx * 0.78, sry * 0.74, 0, 0, Math.PI * 2);
    ctx.fill();

    // Warm sunlit ochre center areola
    ctx.fillStyle = shadeOrganicRgb(166, 144, 92, tone, 0.56);
    ctx.beginPath();
    ctx.ellipse(-0.6, -0.6, srx * 0.42, sry * 0.40, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Soft top-right dappled sun rim highlight along upper dome
  if (tone.nightF < 0.72) {
    ctx.fillStyle = shadeOrganicRgb(218, 198, 142, tone, 0.22 * (1 - tone.nightF));
    ctx.beginPath();
    ctx.ellipse(2.5, -27.2, 13.5, 4.2, -0.05, 0, Math.PI * 2);
    ctx.fill();
  }

  // Lower shell shadow band right above the scalloped marginal skirt
  ctx.fillStyle = shadeOrganicRgb(34, 26, 16, tone, 0.36);
  ctx.fillRect(-25, -10.5, 52, 5.5);
  ctx.restore();

  // Crisp subtle flared rim edge around base of carapace
  ctx.strokeStyle = shadeOrganicRgb(64, 52, 32, tone, 0.75);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(-22.4, -8.3);
  ctx.quadraticCurveTo(1.0, -5.2, 23.8, -8.1);
  ctx.stroke();

  ctx.restore();

  // 6. NEAR-SIDE LEGS (in front of carapace rim — clearly lifting & planting on the dirt!)
  drawTortoiseLeg(ctx, -11.5, -7.8 + shellOffsetY, -12.2 + nearFront.footX, 0.4 + nearFront.footY, true, false, tone);
  drawTortoiseLeg(ctx, 13.8, -7.6 + shellOffsetY, 14.2 + nearBack.footX, 0.4 + nearBack.footY, false, false, tone);

  ctx.restore();
}

function renderTreeShade25DPhotoScene(
  p: SanctuaryRenderParams,
  bgImg: HTMLImageElement
): void {
  const { ctx, W, H, isPortrait, windTime, windStrength, palette } = p;
  const natW = bgImg.naturalWidth;
  const natH = bgImg.naturalHeight;

  // Frame dt (clamped cleanly for tab-switch safety)
  let dt = 0.016;
  if (tree25DState.lastWindTime >= 0) {
    const rawDt = windTime - tree25DState.lastWindTime;
    if (rawDt > 0 && rawDt < 0.25) {
      dt = Math.max(0.001, Math.min(0.05, rawDt));
    }
  }
  tree25DState.lastWindTime = windTime;

  // 1. FULL-BLEED LOCKED PANORAMIC OBJECT-COVER BACKGROUND (1:1 synced with dervish, tree canopy, tortoise & oil lamp)
  const isMobilePerf = isMobileOrNativePlatform();
  const focal = resolveVenueFocalPoint('agac_golgesi', W, H, natW, natH);
  const stageRect = computePanoramicCoverStageRect(
    W,
    H,
    natW,
    natH,
    focal.focalX,
    focal.focalY,
    p.cameraPanX ?? 0
  );
  const drawW = stageRect.renderWidth;
  const drawH = stageRect.renderHeight;
  const imgScale = drawH / 900;

  const imgX = stageRect.offsetX;
  const imgY = stageRect.offsetY;

  const toScreenX = (nx: number) => imgX + nx * drawW;
  const toScreenY = (ny: number) => imgY + ny * drawH;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = isMobilePerf ? 'medium' : 'high';
  drawCroppedCoverImage(ctx, bgImg, imgX, imgY, drawW, drawH, W, H);

  // Activity, session progress, climate & time-of-day factors
  const isSleeping = Boolean(p.isSleeping);
  const isActivityRunning = p.isActivityRunning ?? !isSleeping;
  const isCalmPaused = !isActivityRunning || isSleeping;
  const targetActive = isCalmPaused ? 0 : 1;
  tree25DState.smoothActiveBlend +=
    (targetActive - tree25DState.smoothActiveBlend) * Math.min(1, dt * 3.8);
  const activeF = tree25DState.smoothActiveBlend;

  const sessionProgress = clamp01(
    p.sessionProgress ?? 1 - clamp01(p.candleState?.remainingRatio ?? 1)
  );
  const totalSec = Math.max(60, p.sessionTotalSeconds ?? 1500);
  const isArrivedEating = sessionProgress >= 0.96;

  // Reset wild leaf tuft & tortoise eating state cleanly when a new session begins
  if (sessionProgress < 0.93 && (tree25DState.leavesEaten > 0 || tree25DState.restBlend > 0.01)) {
    tree25DState.leavesEaten = 0;
    tree25DState.biteCycleAge = 0;
    tree25DState.biteTriggeredThisCycle = false;
    tree25DState.restBlend = 0;
    tree25DState.leafBits.length = 0;
  }

  const nightF = clamp01(palette.nightFactor);
  const wetColdF = clamp01(Math.max(p.rainIntensity, p.snowIntensity));
  const warmHorizonCue = clamp01((palette.skyHorizon[0] - palette.skyHorizon[2] - 22) / 92);
  const lowSunCue =
    clamp01(1 - Math.abs(palette.sunElevation - 0.12) / 0.22) * clamp01(palette.sunAlpha);
  const goldenCue = clamp01(
    Math.max(warmHorizonCue * 0.88, lowSunCue) * (1 - nightF * 0.85) * (1 - wetColdF * 0.65)
  );
  p.onPhotoBounds?.(imgX, imgY, drawW, drawH, nightF, goldenCue);
  const eveningBias = clamp01(
    clamp01((palette.sunOffsetX + 0.01) * 5.5) * 0.65 +
      clamp01((palette.skyHorizon[0] - palette.skyHorizon[1] - 46) / 68) * 0.35
  );
  const sunsetF = clamp01(goldenCue * clamp01(eveningBias * 1.18));
  const sunriseF = clamp01(goldenCue * (1 - eveningBias * 0.78));
  const sunnyClearF = clamp01((1 - nightF * 0.92) * (1 - wetColdF * 0.82));

  // Step the shared Ağaç Gölgesi breeze engine once per frame so SVG canopy sway,
  // komorebi dapples, drifting leaves, and Web Audio `agac_leaves` stay 100% synced.
  const reducedMotionNow = prefersReducedMotion();
  const breezeSnap = stepTreeBreezeBus(dt, reducedMotionNow, {
    nightF,
    sunriseF,
    sunsetF,
    wetColdF,
    sunnyClearF,
  });

  // 2. TIME-OF-DAY & DISTANT HILLS ATMOSPHERE (before foreground characters)
  // 2a. Gün Doğumu: pink-golden morning mist ribbons across distant hills & gentle cool-warm light
  if (sunriseF > 0.04) {
    ctx.save();
    const dawnSkyGrad = ctx.createLinearGradient(0, toScreenY(0.05), 0, toScreenY(0.65));
    dawnSkyGrad.addColorStop(0.0, `rgba(255, 182, 162, ${(sunriseF * 0.20).toFixed(3)})`);
    dawnSkyGrad.addColorStop(0.55, `rgba(255, 214, 158, ${(sunriseF * 0.24).toFixed(3)})`);
    dawnSkyGrad.addColorStop(1.0, 'rgba(255, 198, 148, 0)');
    ctx.fillStyle = dawnSkyGrad;
    ctx.fillRect(0, 0, W, H * 0.72);

    const dawnGlow = getTreeDawnGlow();
    ctx.globalCompositeOperation = 'screen';
    const r = drawW * 0.38;
    ctx.globalAlpha = clamp01(sunriseF * 0.30);
    ctx.drawImage(dawnGlow, toScreenX(0.76) - r, toScreenY(0.32) - r, r * 2, r * 2);

    // Drifting pink-golden morning valley mist over distant hills
    const mistSprite = getTreeMistWisp();
    for (let i = 0; i < 5; i++) {
      const drift = ((windTime * (0.008 + i * 0.0025) + i * 0.23) % 1) * 0.72;
      const mx = toScreenX(0.28 + drift);
      const my = toScreenY(0.47 + (i % 3) * 0.038 + Math.sin(windTime * 0.32 + i) * 0.010);
      const mw = drawW * (0.26 + (i % 3) * 0.06);
      const mh = drawH * (0.075 + (i % 2) * 0.022);
      ctx.globalAlpha = clamp01(sunriseF * (0.24 + (i % 2) * 0.09));
      ctx.drawImage(mistSprite, mx - mw * 0.5, my - mh * 0.5, mw, mh);
    }
    ctx.restore();
  }

  // 2b. Gün Batımı: rich deep amber-copper evening glow over valley, foliage & stone fountain
  if (sunsetF > 0.04) {
    ctx.save();
    const sunsetGrad = ctx.createLinearGradient(0, toScreenY(0.0), 0, toScreenY(0.95));
    sunsetGrad.addColorStop(0.0, `rgba(116, 46, 58, ${(sunsetF * 0.24).toFixed(3)})`);
    sunsetGrad.addColorStop(0.45, `rgba(218, 98, 38, ${(sunsetF * 0.28).toFixed(3)})`);
    sunsetGrad.addColorStop(0.78, `rgba(186, 76, 28, ${(sunsetF * 0.18).toFixed(3)})`);
    sunsetGrad.addColorStop(1.0, `rgba(74, 34, 24, ${(sunsetF * 0.20).toFixed(3)})`);
    ctx.fillStyle = sunsetGrad;
    ctx.fillRect(0, 0, W, H);

    const sunsetSprite = getTreeSunsetGlow();
    ctx.globalCompositeOperation = 'screen';
    const r = drawW * 0.42;
    ctx.globalAlpha = clamp01(sunsetF * 0.34);
    ctx.drawImage(sunsetSprite, toScreenX(0.80) - r, toScreenY(0.36) - r, r * 2, r * 2);
    ctx.restore();
  }

  // 2c. Gece / Mehtap: silver-indigo moonlight atmosphere & fine stars in upper right sky
  if (nightF > 0.04) {
    ctx.save();
    const nightGrad = ctx.createLinearGradient(0, 0, 0, H);
    nightGrad.addColorStop(0.0, `rgba(7, 13, 34, ${(nightF * 0.72).toFixed(3)})`);
    nightGrad.addColorStop(0.50, `rgba(12, 22, 48, ${(nightF * 0.62).toFixed(3)})`);
    nightGrad.addColorStop(1.0, `rgba(8, 14, 30, ${(nightF * 0.68).toFixed(3)})`);
    ctx.fillStyle = nightGrad;
    ctx.fillRect(0, 0, W, H);

    const moonSprite = getTreeMoonGlow();
    ctx.globalCompositeOperation = 'screen';
    const mr = drawW * 0.32;
    ctx.globalAlpha = clamp01(nightF * 0.36);
    ctx.drawImage(moonSprite, toScreenX(0.84) - mr, toScreenY(0.22) - mr, mr * 2, mr * 2);

    // Subtle twinkling stars in open sky gaps around the tree canopy
    for (let i = 0; i < TREE_SKY_STARS.length; i++) {
      const st = TREE_SKY_STARS[i];
      const tw = 0.46 + 0.54 * Math.sin(windTime * (1.2 + (i % 4) * 0.32) + st.ph);
      const alpha = clamp01(nightF * (1 - wetColdF * 0.8) * tw * 0.85);
      if (alpha <= 0.03) continue;
      ctx.fillStyle = `rgba(226, 238, 255, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(toScreenX(st.x), toScreenY(st.y), st.r * imgScale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 2d. Distant hill cool mist when raining/snowing
  if (wetColdF > 0.04) {
    ctx.save();
    ctx.fillStyle = `rgba(26, 38, 50, ${(wetColdF * 0.24).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);

    const mistSprite = getTreeMistWisp();
    for (let i = 0; i < 4; i++) {
      const mShift = Math.sin(windTime * 0.24 + i * 1.4) * drawW * 0.03;
      const mx = toScreenX(0.38 + i * 0.16) + mShift;
      const my = toScreenY(0.49 + (i % 2) * 0.04);
      const mw = drawW * 0.30;
      const mh = drawH * 0.13;
      ctx.globalAlpha = clamp01(wetColdF * 0.22);
      ctx.drawImage(mistSprite, mx - mw * 0.5, my - mh * 0.5, mw, mh);
    }
    ctx.restore();
  }

  // 3. WIND-ANIMATED DAPPLED SUNLIGHT SPOTS & BREATHING CANOPY SHADOW EDGES (trunk bark, soil, fountain top & dirt path)
  if (sunnyClearF > 0.08) {
    const spotSprite = getTreeSunSpot();
    const swayAmp =
      (0.0042 + 0.0095 * breezeSnap.intensity + 0.0045 * breezeSnap.gustFactor) *
      (reducedMotionNow ? 0.15 : 0.65 + 0.35 * activeF);
    const sharedShiftX = reducedMotionNow ? 0 : breezeSnap.canopySway * 0.0085;
    ctx.save();
    ctx.globalCompositeOperation = isMobilePerf ? 'source-over' : 'screen';
    for (let i = 0; i < DAPPLED_LIGHT_SPOTS.length; i++) {
      const sp = DAPPLED_LIGHT_SPOTS[i];
      const dx =
        sharedShiftX + Math.sin(breezeSnap.windClockSec * (0.72 + (i % 3) * 0.17) + sp.ph) * swayAmp;
      const dy =
        Math.cos(breezeSnap.windClockSec * (0.54 + (i % 2) * 0.19) + sp.ph * 1.3) *
        swayAmp *
        (sp.onTrunk ? 0.56 : 0.40);
      const sx = toScreenX(sp.x + dx);
      const rxBase = drawW * sp.rx * 1.05;
      // Frustum-cull dappled spots outside visible viewport (4x faster on portrait Android)
      if (sx + rxBase < 0 || sx - rxBase > W) continue;
      const pulse =
        0.68 +
        0.32 * Math.sin(breezeSnap.windClockSec * (0.92 + (i % 3) * 0.24) + sp.ph) +
        breezeSnap.gustFactor * 0.12;
      const sy = toScreenY(sp.y + dy);
      const rx = drawW * sp.rx * (0.94 + 0.08 * pulse);
      const ry = drawH * sp.ry * (0.94 + 0.08 * pulse);
      const baseAlpha = sp.onTrunk ? 0.15 + 0.10 * pulse : 0.18 + 0.12 * pulse;
      ctx.globalAlpha = clamp01(sunnyClearF * baseAlpha * (isMobilePerf ? 0.65 : 1));
      ctx.drawImage(spotSprite, sx - rx, sy - ry, rx * 2, ry * 2);
    }
    ctx.restore();

    // Soft breathing canopy shadow edge drifting gently across the sunlit grass border (desktop only — saves per-frame gradient + multiply pass on mobile)
    if (!isMobilePerf) {
      const shadowEdgeShift = reducedMotionNow
        ? 0
        : (breezeSnap.canopySway * 0.015 + Math.sin(breezeSnap.windClockSec * 0.46 + 0.6) * 0.009) * drawW;
      const shadowBreath = 0.76 + 0.24 * Math.sin(breezeSnap.windClockSec * 0.66 + 1.4);
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      const canopyEdgeGrad = ctx.createRadialGradient(
        toScreenX(0.36) + shadowEdgeShift,
        toScreenY(0.84),
        drawW * 0.12,
        toScreenX(0.38) + shadowEdgeShift,
        toScreenY(0.84),
        drawW * 0.36
      );
      const shA = sunnyClearF * (0.10 + breezeSnap.gustFactor * 0.04) * shadowBreath;
      canopyEdgeGrad.addColorStop(0.0, 'rgba(28, 38, 22, 0)');
      canopyEdgeGrad.addColorStop(0.58, `rgba(26, 36, 20, ${shA.toFixed(3)})`);
      canopyEdgeGrad.addColorStop(1.0, 'rgba(26, 36, 20, 0)');
      ctx.fillStyle = canopyEdgeGrad;
      ctx.fillRect(toScreenX(0.02), toScreenY(0.64), drawW * 0.76, drawH * 0.36);
      ctx.restore();
    }
  }

  // 3b. ORGANIC UPPER-SKY DRIFTING CLOUDS, SUBTLE SUNLIGHT BREATH & DISTANT HORIZON-FADING BIRDS
  {
    const reducedMotion = prefersReducedMotion();
    const goldenF = clamp01(sunriseF + sunsetF);

    // Ultra-slow clouds gliding across the bright sunlit sky opening on the right-center vista
    drawDriftingSkyClouds({
      ctx,
      regionX: toScreenX(0.36),
      regionY: toScreenY(0.02),
      regionW: drawW * 0.64,
      regionH: drawH * 0.42,
      windTime,
      windStrength,
      nightF,
      goldenF,
      overcastF: wetColdF,
      opacityScale: 0.44,
      reducedMotion,
    });

    // Subtle slow cloud-passing sunlight breath over the open valley sky
    drawSubtleSunlightBreath(
      ctx,
      toScreenX(0.84),
      toScreenY(0.24),
      drawW * 0.36,
      windTime,
      nightF,
      goldenF,
      wetColdF,
      0.85,
      reducedMotion
    );

    // Distant horizon-fading gliding birds over the mountain valley (never clipping off edges)
    drawHorizonGlidingBirds({
      ctx,
      toScreenX,
      toScreenY,
      scalePx: drawH,
      windTime,
      nightF,
      goldenF,
      overcastF: wetColdF,
      skyCorridor: {
        startX: 0.46,
        endX: 0.94,
        minY: 0.27,
        maxY: 0.40,
        horizonX: 0.66,
        horizonY: 0.445,
      },
      seedOffset: 1.3,
      birdCount: 2,
      reducedMotion,
    });
  }

  // 4. STONE FOUNTAIN & INNER BASIN (KURNA) — PIXEL-ALIGNED SHIMMER & STRICT INNER CAVITY MASK
  //    Zero opaque second water line! Enhances the photo's exact real stream (0.8442,0.638 -> 0.8386,0.6852)
  //    and keeps all water depth, ripples & splash strictly INSIDE the stone trough cavity (never spilling
  //    onto the front stone wall!). Audio-reactive to `agac_fountain` slider (calm at 0, lively when raised).
  {
    const spoutX = toScreenX(0.8442);
    const spoutY = toScreenY(0.6385);
    const ctrlX = toScreenX(0.8414);
    const ctrlY = toScreenY(0.662);
    const impactX = toScreenX(0.8386);
    const impactY = toScreenY(0.6852);
    const reducedMotion = prefersReducedMotion();
    const audioReactFountain = stepAudioReactivity(dt);
    const waterMul =
      audioReactFountain.activeVenue === 'agac_golgesi' ? audioReactFountain.waterMul : 1.0;
    if (!reducedMotion) {
      fountainWaterPhaseSec += dt * clamp(0.28 + waterMul * 0.78, 0.25, 1.32);
    }
    const t = reducedMotion ? 0 : fountainWaterPhaseSec;
    const rippleVisMul = clamp(0.22 + waterMul * 0.84, 0.18, 1.28);
    const flowVisMul = clamp(0.24 + waterMul * 0.84, 0.20, 1.30);
    stepFountainBasinLeaf(dt, breezeSnap.intensity, reducedMotion);

    const fountainVisMinX = toScreenX(0.79);
    const fountainVisMaxX = toScreenX(0.89);
    const fountainOnScreen = fountainVisMaxX >= -30 && fountainVisMinX <= W + 30;

    if (fountainOnScreen) {
    const waterBrightness = 1 - nightF * 0.48 - wetColdF * 0.14;
    const warmF = sunsetF * 0.55 + sunriseF * 0.25;
    const rCol = Math.round(lerp(218, 250, warmF) * waterBrightness);
    const gCol = Math.round(lerp(234, 224, warmF) * waterBrightness);
    const bCol = Math.round(lerp(238, 198, warmF) * waterBrightness);

    ctx.save();

    // 4a. STRICTLY MASKED INNER BASIN CAVITY (strictly above sunlit front stone lip & inside side walls!)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(toScreenX(0.806), toScreenY(0.677));
    ctx.lineTo(toScreenX(0.836), toScreenY(0.677));
    ctx.lineTo(toScreenX(0.867), toScreenY(0.680));
    ctx.lineTo(toScreenX(0.872), toScreenY(0.686));
    ctx.lineTo(toScreenX(0.863), toScreenY(0.6905));
    ctx.lineTo(toScreenX(0.848), toScreenY(0.6902));
    ctx.lineTo(toScreenX(0.833), toScreenY(0.6880));
    ctx.lineTo(toScreenX(0.818), toScreenY(0.6852));
    ctx.lineTo(toScreenX(0.808), toScreenY(0.6815));
    ctx.closePath();
    ctx.clip();

    // Subtle dark-greenish reflective water surface depth strictly inside the inner basin hollow
    const basinSurfaceGrad = ctx.createLinearGradient(
      toScreenX(0.808),
      toScreenY(0.678),
      toScreenX(0.868),
      toScreenY(0.690)
    );
    basinSurfaceGrad.addColorStop(0.0, `rgba(28, 38, 30, ${(0.16 * waterBrightness).toFixed(3)})`);
    basinSurfaceGrad.addColorStop(0.48, `rgba(54, 72, 62, ${(0.18 * waterBrightness).toFixed(3)})`);
    basinSurfaceGrad.addColorStop(1.0, `rgba(26, 36, 28, ${(0.14 * waterBrightness).toFixed(3)})`);
    ctx.fillStyle = basinSurfaceGrad;
    ctx.fillRect(toScreenX(0.804), toScreenY(0.675), drawW * 0.072, drawH * 0.018);

    // Subtle shifting sky reflection shimmer across the basin water surface
    const sheenShift = Math.sin(t * 1.45) * drawW * 0.004 * clamp(0.4 + waterMul * 0.65, 0.35, 1.25);
    const sheenAlphaScale = clamp(0.46 + waterMul * 0.62, 0.38, 1.25);
    const sheenGrad = ctx.createRadialGradient(
      impactX + sheenShift,
      impactY,
      1,
      impactX + sheenShift,
      impactY,
      drawW * 0.026
    );
    sheenGrad.addColorStop(
      0.0,
      `rgba(${rCol}, ${gCol}, ${bCol}, ${(0.18 * waterBrightness * sheenAlphaScale).toFixed(3)})`
    );
    sheenGrad.addColorStop(
      0.55,
      `rgba(${rCol}, ${gCol}, ${bCol}, ${(0.07 * waterBrightness * sheenAlphaScale).toFixed(3)})`
    );
    sheenGrad.addColorStop(1.0, `rgba(${rCol}, ${gCol}, ${bCol}, 0)`);
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = sheenGrad;
    ctx.fillRect(toScreenX(0.804), toScreenY(0.675), drawW * 0.072, drawH * 0.018);

    // 3 ultra-delicate, low-opacity (0.15–0.28) perspective-flattened elliptical sheen ripples
    for (let i = 0; i < 3; i++) {
      const cycle = ((t * 0.68 + i * 0.333) % 1 + 1) % 1;
      const easeOut = 1 - Math.pow(1 - cycle, 1.85);
      const rx = drawW * lerp(0.0025, 0.023, easeOut);
      const ry = drawH * lerp(0.0008, 0.0046, easeOut);
      const fadeIn = Math.min(1, cycle / 0.14);
      const alpha = fadeIn * Math.pow(1 - cycle, 1.35) * (0.28 - nightF * 0.10) * rippleVisMul;
      if (alpha <= 0.01) continue;
      ctx.strokeStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.55, (0.85 - cycle * 0.32) * imgScale);
      ctx.beginPath();
      ctx.ellipse(impactX, impactY, rx, ry, 0.05, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Tiny subtle translucent aeration shimmer right at exact stream impact point
    const splashPulse = 0.78 + 0.22 * Math.sin(t * 10.5);
    ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${(0.30 * splashPulse * waterBrightness * rippleVisMul).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(
      impactX,
      impactY,
      2.5 * imgScale * splashPulse * clamp(0.65 + waterMul * 0.4, 0.6, 1.15),
      0.95 * imgScale,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // 4a-ii. RARE NATURE MOMENT (every 3–5 min): Landed leaf water contact ring (0.5s) + swirling leaf strictly inside kurna clip!
    if (fountainLeafState.phase === 'floating') {
      const fAge = fountainLeafState.elapsed;
      const fProg = clamp01(fAge / Math.max(0.1, fountainLeafState.floatDur));

      // Delicate thin elliptical water ring right on water contact, fading cleanly over ~0.5s
      if (fAge < 0.52) {
        const ringT = clamp01(fAge / 0.52);
        const ringEase = 1 - Math.pow(1 - ringT, 2.1);
        const ringRX = drawW * lerp(0.0018, 0.0115, ringEase);
        const ringRY = drawH * lerp(0.0007, 0.0029, ringEase);
        const ringA = (1 - ringT) * (1 - ringT) * (0.34 - nightF * 0.12);
        if (ringA > 0.01) {
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.strokeStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${ringA.toFixed(3)})`;
          ctx.lineWidth = Math.max(0.55, (0.95 - ringT * 0.4) * imgScale);
          ctx.beginPath();
          ctx.ellipse(
            toScreenX(fountainLeafState.landNX),
            toScreenY(fountainLeafState.landNY),
            ringRX,
            ringRY,
            0.04,
            0,
            Math.PI * 2
          );
          ctx.stroke();
          ctx.restore();
        }
      }

      // Gently swirling leaf riding the fountain spout eddy for 6–9s, drifting toward basin edge & dissolving
      const eddyAngle =
        (reducedMotion ? 0.65 : 1.0) * fountainLeafState.eddyDir * fAge * 0.72 +
        Math.atan2(
          (fountainLeafState.landNY - 0.6840) * 3.8,
          fountainLeafState.landNX - 0.8386
        );
      const eddyRadiusX = drawW * lerp(0.009, 0.0145, Math.sin(fProg * Math.PI * 0.85));
      const eddyRadiusY = drawH * lerp(0.0018, 0.0028, Math.sin(fProg * Math.PI * 0.85));
      const rimDrift = easeInOutSine(clamp01((fProg - 0.42) / 0.58));

      const eddyX = toScreenX(0.8386) + Math.cos(eddyAngle) * eddyRadiusX;
      const eddyY = toScreenY(0.6840) + Math.sin(eddyAngle) * eddyRadiusY;
      const targetX = toScreenX(fountainLeafState.driftTargetNX);
      const targetY = toScreenY(fountainLeafState.driftTargetNY);

      // Blend smoothly from exact landing point -> slow circling eddy -> basin inner rim
      const settleT = easeInOutSine(clamp01(fAge / 1.1));
      const orbitX = lerp(toScreenX(fountainLeafState.landNX), eddyX, settleT);
      const orbitY = lerp(toScreenY(fountainLeafState.landNY), eddyY, settleT);
      const leafX = lerp(orbitX, targetX, rimDrift * 0.78);
      const leafY =
        lerp(orbitY, targetY, rimDrift * 0.78) +
        (reducedMotion ? 0 : Math.sin(fAge * 3.2) * 0.45 * imgScale);

      const leafFadeOut = 1 - easeInOutSine(clamp01((fProg - 0.74) / 0.26));
      const leafLen = 7.4 * imgScale * fountainLeafState.sizeScale;
      const leafWid = 3.2 * imgScale * fountainLeafState.sizeScale;
      const leafRot =
        eddyAngle +
        Math.PI * 0.5 * fountainLeafState.eddyDir +
        (reducedMotion ? 0 : Math.sin(fAge * 1.4) * 0.16);

      // Soft underwater shadow strictly beneath floating leaf
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgba(18, 24, 18, ${(0.28 * leafFadeOut).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(
        leafX + 0.8 * imgScale,
        leafY + 1.25 * imgScale,
        leafLen * 0.46,
        leafWid * 0.30,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();

      // Natural perspective-flattened floating olive leaf
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      drawNaturalOliveLeaf(
        ctx,
        leafX,
        leafY,
        leafLen,
        leafWid,
        leafRot,
        leafFadeOut * 0.92,
        nightF,
        warmF,
        fountainLeafState.hueShift,
        0.54
      );
      ctx.restore();
    }
    ctx.restore();

    // 4b. ULTRA-SUBTLE FLOW SHIMMER DIRECTLY OVER THE PHOTO'S EXISTING WATER STREAM
    //     (Zero opaque white line — purely soft screen-blended moving flow glint along exact slope!)
    ctx.globalCompositeOperation = 'screen';
    const microSway = Math.sin(t * 7.2) * 0.25 * imgScale * clamp(0.4 + waterMul * 0.65, 0.35, 1.25);
    const streamGrad = ctx.createLinearGradient(spoutX, spoutY, impactX, impactY);
    const shimmerA = (0.16 + 0.04 * Math.sin(t * 6.4)) * waterBrightness * flowVisMul;
    streamGrad.addColorStop(0.0, `rgba(${rCol}, ${gCol}, ${bCol}, ${(shimmerA * 0.55).toFixed(3)})`);
    streamGrad.addColorStop(0.45, `rgba(${rCol}, ${gCol}, ${bCol}, ${shimmerA.toFixed(3)})`);
    streamGrad.addColorStop(1.0, `rgba(${rCol}, ${gCol}, ${bCol}, ${(shimmerA * 0.45).toFixed(3)})`);
    ctx.strokeStyle = streamGrad;
    ctx.lineWidth = Math.max(1.1, 1.65 * imgScale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(spoutX, spoutY);
    ctx.quadraticCurveTo(ctrlX + microSway, ctrlY, impactX, impactY);
    ctx.stroke();

    // 4 fine translucent glistening flow droplets gliding softly down the photo's real stream
    for (let i = 0; i < 4; i++) {
      const u = ((t * 1.95 + i * 0.25) % 1 + 1) % 1;
      const inv = 1 - u;
      const bx = inv * inv * spoutX + 2 * inv * u * (ctrlX + microSway) + u * u * impactX;
      const by = inv * inv * spoutY + 2 * inv * u * ctrlY + u * u * impactY;
      const dropA = Math.sin(u * Math.PI) * 0.34 * waterBrightness * flowVisMul;
      if (dropA <= 0.02) continue;
      ctx.fillStyle = `rgba(248, 252, 255, ${dropA.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(bx, by, 0.85 * imgScale, 1.75 * imgScale, 0.14, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 4b-ii. RARE NATURE MOMENT — Falling phase: single leaf gliding down in organic pendulum arcs into the kurna
    if (fountainLeafState.phase === 'falling') {
      const u = clamp01(fountainLeafState.elapsed / Math.max(0.1, fountainLeafState.fallDur));
      const yEase = u * 0.84 + easeInOutSine(u) * 0.16;
      const damp = Math.sin(u * Math.PI); // 0 at detachment & 0 at exact water landing point!
      const pendulum =
        Math.sin(u * Math.PI * fountainLeafState.swayFreq + fountainLeafState.swayPhase) *
        fountainLeafState.swayAmp *
        damp;
      const breezeDrift = (reducedMotion ? 0 : breezeSnap.canopySway * 0.008) * damp;
      const curNX = lerp(fountainLeafState.startNX, fountainLeafState.landNX, easeInOutSine(u)) + pendulum + breezeDrift;
      const curNY =
        lerp(fountainLeafState.startNY, fountainLeafState.landNY, yEase) +
        Math.abs(Math.sin(u * Math.PI * fountainLeafState.swayFreq + fountainLeafState.swayPhase)) *
          -0.007 *
          damp;

      const fadeIn = clamp01(u / 0.14);
      const tilt =
        Math.cos(u * Math.PI * fountainLeafState.swayFreq + fountainLeafState.swayPhase) *
          (reducedMotion ? 0.2 : 0.72) *
          (0.35 + 0.65 * damp) +
        0.18;
      // Subtle 3D leaf flutter foreshortening as it turns in the air
      const flutterScaleY = 0.56 + 0.44 * Math.abs(Math.cos(u * Math.PI * 3.1 + fountainLeafState.swayPhase));
      const leafLen = 8.4 * imgScale * fountainLeafState.sizeScale;
      const leafWid = 3.7 * imgScale * fountainLeafState.sizeScale;

      drawNaturalOliveLeaf(
        ctx,
        toScreenX(curNX),
        toScreenY(curNY),
        leafLen,
        leafWid,
        tilt,
        fadeIn * 0.90,
        nightF,
        warmF,
        fountainLeafState.hueShift,
        flutterScaleY
      );
    }
    }
  }

  // 4c. REALISTIC PERCHING BIRD ON THE STONE FOUNTAIN TOP LEDGE (0.858, 0.4915) EVERY 40–90s
  treePerchingBird.stepAndDraw(
    ctx,
    toScreenX,
    toScreenY,
    drawH,
    windTime,
    nightF,
    clamp01(sunriseF + sunsetF),
    wetColdF,
    {
      perchX: 0.858,
      perchY: 0.4915,
      perchFacing: -1,
      approachStartX: 0.56,
      approachStartY: 0.28,
      departEndX: 0.64,
      departEndY: 0.33,
      sizeFrac: 0.0185,
      initialDelaySec: 14,
    },
    prefersReducedMotion()
  );

  // 5. LIVING SEATED DERVISH ON WHITE SHEEPSKIN (/dervis-agac.png)
  const dervishImg = getCachedImage('/dervis-agac.png');
  if (dervishImg) {
    const runDt = dt * (0.12 + 0.88 * activeF);

    // 6a. Posture Shift cycle (every 20–30s, ~2.6s)
    if (tree25DState.postureAge >= 0) {
      tree25DState.postureAge += dt;
      if (tree25DState.postureAge >= tree25DState.postureDur) {
        tree25DState.postureAge = -1;
        tree25DState.postureDir = -tree25DState.postureDir;
        tree25DState.postureCooldown = 20.0 + (Math.sin(windTime * 2.71) * 0.5 + 0.5) * 10.0;
      }
    } else if (activeF > 0.35 && tree25DState.pageTurnAge < 0 && tree25DState.gazeAge < 0) {
      tree25DState.postureCooldown -= runDt;
      if (tree25DState.postureCooldown <= 0) {
        tree25DState.postureAge = 0;
        tree25DState.postureDur = 2.6;
      }
    }

    // 6b. Page-Turn Reach cycle (every 35–50s, ~2.55s, synced with organic paper sound & rahle page sheen)
    if (tree25DState.pageTurnAge >= 0) {
      tree25DState.pageTurnAge += dt;
      const pNorm = clamp01(tree25DState.pageTurnAge / tree25DState.pageTurnDur);
      if (!tree25DState.pageTurnSoundFired && pNorm >= 0.36) {
        tree25DState.pageTurnSoundFired = true;
        if (isActivityRunning && !isSleeping) {
          p.onPageTurn?.();
        }
      }
      if (tree25DState.pageTurnAge >= tree25DState.pageTurnDur) {
        tree25DState.pageTurnAge = -1;
        tree25DState.pageTurnSoundFired = false;
        tree25DState.pageTurnCooldown = 35.0 + (Math.cos(windTime * 1.93) * 0.5 + 0.5) * 15.0;
      }
    } else if (activeF > 0.45 && tree25DState.gazeAge < 0) {
      tree25DState.pageTurnCooldown -= runDt;
      if (tree25DState.pageTurnCooldown <= 0) {
        tree25DState.pageTurnAge = 0;
        tree25DState.pageTurnDur = 2.55;
        tree25DState.pageTurnSoundFired = false;
      }
    }

    // 6c. Contemplative Gaze toward approaching tortoise & sunlit valley (every 24–38s, 4–6s)
    if (tree25DState.gazeAge >= 0) {
      tree25DState.gazeAge += dt;
      if (tree25DState.gazeAge >= tree25DState.gazeDur) {
        tree25DState.gazeAge = -1;
        tree25DState.gazeCooldown = 24.0 + (Math.sin(windTime * 1.63 + 1.1) * 0.5 + 0.5) * 14.0;
      }
    } else if (activeF > 0.40 && tree25DState.pageTurnAge < 0 && tree25DState.postureAge < 0) {
      tree25DState.gazeCooldown -= runDt;
      if (tree25DState.gazeCooldown <= 0) {
        tree25DState.gazeAge = 0;
        tree25DState.gazeDur = 4.0 + (Math.cos(windTime * 3.77) * 0.5 + 0.5) * 2.0;
      }
    }

    let postureEnv = 0;
    if (tree25DState.postureAge >= 0) {
      postureEnv = Math.sin(clamp01(tree25DState.postureAge / tree25DState.postureDur) * Math.PI);
    }

    let pageReachEnv = 0;
    let pageFlipPhase = -1;
    if (tree25DState.pageTurnAge >= 0) {
      const u = clamp01(tree25DState.pageTurnAge / tree25DState.pageTurnDur);
      if (u < 0.42) {
        pageReachEnv = easeInOutSine(u / 0.42);
      } else if (u < 0.65) {
        pageReachEnv = 1 - 0.12 * Math.sin(((u - 0.42) / 0.23) * Math.PI);
      } else {
        pageReachEnv = 1 - easeInOutSine((u - 0.65) / 0.35);
      }
      if (u >= 0.30 && u <= 0.78) {
        pageFlipPhase = clamp01((u - 0.30) / 0.48);
      }
    }

    let gazeEnv = 0;
    if (tree25DState.gazeAge >= 0) {
      const u = clamp01(tree25DState.gazeAge / tree25DState.gazeDur);
      if (u < 0.22) {
        gazeEnv = easeInOutSine(u / 0.22);
      } else if (u > 0.78) {
        gazeEnv = 1 - easeInOutSine((u - 0.78) / 0.22);
      } else {
        gazeEnv = 1;
      }
    }

    // Subtle curved parchment shimmer turning across the open rahle book (x: 0.355..0.440, y: 0.760..0.835)
    if (pageFlipPhase >= 0) {
      const bookLeft = toScreenX(0.355);
      const bookRight = toScreenX(0.438);
      const bookTop = toScreenY(0.760);
      const bookBot = toScreenY(0.830);
      const turnX = lerp(bookRight - drawW * 0.008, bookLeft + drawW * 0.008, easeInOutSine(pageFlipPhase));
      const archLift = Math.sin(pageFlipPhase * Math.PI) * drawH * 0.022;
      const pageW = drawW * (0.010 + 0.016 * Math.sin(pageFlipPhase * Math.PI));
      const pageAlpha = Math.sin(pageFlipPhase * Math.PI) * (0.36 - nightF * 0.14);

      ctx.save();
      const pgGrad = ctx.createLinearGradient(turnX - pageW, bookTop, turnX + pageW, bookBot);
      pgGrad.addColorStop(0.0, 'rgba(250, 238, 206, 0)');
      pgGrad.addColorStop(0.45, `rgba(255, 246, 220, ${pageAlpha.toFixed(3)})`);
      pgGrad.addColorStop(0.75, `rgba(226, 204, 162, ${(pageAlpha * 0.68).toFixed(3)})`);
      pgGrad.addColorStop(1.0, 'rgba(140, 112, 76, 0)');
      ctx.fillStyle = pgGrad;
      ctx.beginPath();
      ctx.moveTo(turnX - pageW * 0.5, bookBot);
      ctx.quadraticCurveTo(turnX - pageW * 0.15, bookTop - archLift, turnX + pageW * 0.5, bookTop - archLift * 0.6);
      ctx.lineTo(turnX + pageW * 0.32, bookBot - drawH * 0.005);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Dervish anchor on back-middle of sheepskin — 100% PLANTED & GROUNDED (ZERO FLOATING/SWAY!)
    const dervishX = toScreenX(0.245);
    const anchorY = toScreenY(0.845);
    const visualH = drawH * 0.31;
    const pngSize = visualH / 0.837;

    if (dervishX + pngSize * 0.65 >= 0 && dervishX - pngSize * 0.65 <= W) {
    // Grounded soft dark contact shadow blending seamlessly into the white sheepskin
    const shadowSprite = getTreeContactShadow();
    ctx.save();
    ctx.globalAlpha = 0.68 - nightF * 0.16;
    const shW = pngSize * 0.84;
    const shH = pngSize * 0.19;
    ctx.drawImage(
      shadowSprite,
      dervishX + visualH * 0.04 - shW * 0.5,
      anchorY - shH * 0.54,
      shW,
      shH
    );
    ctx.restore();

    // Fixed +7° clockwise base orientation facing the open book on the rahle — 100% grounded base!
    const baseTiltRad = (7.0 * Math.PI) / 180;
    const breathEnv = sampleCalmBreathingEnvelope(windTime, prefersReducedMotion());
    const breathPatch = getDervishUpperBackBreathPatch(dervishImg);

    ctx.save();
    ctx.translate(dervishX, anchorY);
    ctx.rotate(baseTiltRad);

    // Layer 1: 100% stationary seated dervish (waist, hips, crossed legs, sheepskin & turban stay nailed in place)
    ctx.drawImage(
      dervishImg,
      -0.488 * pngSize,
      -0.937 * pngSize,
      pngSize,
      pngSize
    );

    // Layer 2: Soft radial-masked upper-back & shoulder micro-breathing pivoted strictly at the waist/lower-back
    if (breathEnv > 0.0005) {
      const waistPivotX = (-0.488 + 0.455) * pngSize;
      const waistPivotY = (-0.937 + 0.635) * pngSize;
      const scaleX = 1 + breathEnv * 0.006;
      const scaleY = 1 + breathEnv * 0.014;
      const liftY = -breathEnv * 1.5 * imgScale;

      ctx.save();
      ctx.translate(waistPivotX, waistPivotY + liftY);
      ctx.scale(scaleX, scaleY);
      ctx.drawImage(
        breathPatch,
        -0.488 * pngSize - waistPivotX,
        -0.937 * pngSize - waistPivotY,
        pngSize,
        pngSize
      );
      ctx.restore();
    }

    ctx.restore();

    // Harmonize dervish with night dimming
    if (nightF > 0.05) {
      ctx.save();
      ctx.globalAlpha = clamp01(nightF * 0.36);
      const shadowSp = getTreeContactShadow();
      const dimW = visualH * 0.96;
      const dimH = visualH * 1.06;
      ctx.drawImage(shadowSp, dervishX - dimW * 0.5, anchorY - visualH * 0.96, dimW, dimH);
      ctx.restore();
    }
    }
  }

  // 7 & 8. FRESH WILD CLOVER / LEAF TUFT & ARTICULATED 60 FPS QUADRUPED TORTOISE
  // Natural dirt-path ground remains 100% untouched (zero artificial grass strips).
  {
    const sceneTone: SceneLightTone = {
      nightF,
      sunsetF,
      sunriseF,
      wetColdF,
      snowF: clamp01(p.snowIntensity),
      lampF: 0,
    };

    // Route along the real sunlit dirt path from stone fountain (0.805, 0.772) to leaf tuft (0.556, 0.904)
    // Authentic Stop -> Look Around / Linger -> Real-Stride Walk Burst state machine!
    // Feet NEVER pump in place: legs step ONLY while position advances in 1:1 stride lockstep!
    const sampleTortoiseScreenPos = (prog: number) => {
      const c = clamp01(prog);
      const rc = Math.sin(c * Math.PI);
      const nx = lerp(0.805, 0.592, c) - rc * 0.010;
      const ny = lerp(0.772, 0.900, c) + rc * 0.008;
      return { x: toScreenX(nx), y: toScreenY(ny) };
    };

    const walkTargetProg = clamp01(sessionProgress / 0.96);
    if (
      tree25DState.tortDisplayProgress < 0 ||
      walkTargetProg < tree25DState.tortDisplayProgress - 0.06 ||
      Math.abs(walkTargetProg - tree25DState.tortDisplayProgress) > 0.22
    ) {
      tree25DState.tortDisplayProgress = walkTargetProg;
      tree25DState.tortMode = 'idle_look';
      tree25DState.tortBurstTargetProg = walkTargetProg;
      tree25DState.tortWalkBlend = 0;
    }

    // Scale lingering pause duration naturally to total session length:
    // ~16–24s pauses on 25–50 min sessions, ~4–5s pauses on 1-min test sessions
    const targetPauseSec = Math.max(4.0, Math.min(23.0, totalSec * 0.0145));
    const burstDurationSec = totalSec <= 120 ? 2.4 : 3.8;
    const burstStepProg = Math.min(
      0.13,
      Math.max(0.016, (targetPauseSec + burstDurationSec) / Math.max(30, totalSec * 0.96))
    );

    const tortRelaxF = readAudioReactivity().relaxFactor;
    const canWalkNow =
      !isCalmPaused &&
      tortRelaxF < 0.22 &&
      !isArrivedEating &&
      sessionProgress < 0.96 &&
      !prefersReducedMotion();

    if (!canWalkNow) {
      tree25DState.tortMode = 'idle_look';
      if (isArrivedEating && tree25DState.tortDisplayProgress < 0.998) {
        const prevPos = sampleTortoiseScreenPos(tree25DState.tortDisplayProgress);
        const stepProg = Math.min(1.0 - tree25DState.tortDisplayProgress, dt * 0.06);
        tree25DState.tortDisplayProgress += stepProg;
        const nextPos = sampleTortoiseScreenPos(tree25DState.tortDisplayProgress);
        const movedPx = Math.hypot(nextPos.x - prevPos.x, nextPos.y - prevPos.y);
        const curScale = imgScale * lerp(0.76, 1.12, tree25DState.tortDisplayProgress);
        tree25DState.tortWalkPhase += movedPx / Math.max(1.5, 2.75 * curScale);
      }
    } else if (tree25DState.tortMode === 'idle_look') {
      const deficit = walkTargetProg - tree25DState.tortDisplayProgress;
      // Trigger a calm, visible 3–4.5s real walking burst once enough timer progress has accumulated!
      if (
        deficit >= burstStepProg * 0.72 ||
        (walkTargetProg >= 0.985 && tree25DState.tortDisplayProgress < 0.995)
      ) {
        tree25DState.tortMode = 'walking';
        tree25DState.tortBurstTargetProg = Math.min(1.0, walkTargetProg + burstStepProg * 0.24);
      }
    } else {
      // Active real walking burst: advance body forward at natural physical tortoise speed (~14–19 px/sec)
      // and drive tortWalkPhase 1:1 from true pixel distance moved!
      const prevPos = sampleTortoiseScreenPos(tree25DState.tortDisplayProgress);
      const curScale = imgScale * lerp(0.76, 1.12, tree25DState.tortDisplayProgress);
      const desiredPxPerSec = (totalSec <= 120 ? 22 : 14.5) * curScale;
      const totalPathPx = Math.max(140, Math.hypot(drawW * 0.213, drawH * 0.128));
      const progStep = (desiredPxPerSec / totalPathPx) * dt;

      const remainingToBurst = tree25DState.tortBurstTargetProg - tree25DState.tortDisplayProgress;
      if (remainingToBurst <= progStep * 0.5) {
        tree25DState.tortDisplayProgress = tree25DState.tortBurstTargetProg;
        tree25DState.tortMode = 'idle_look';
      } else {
        tree25DState.tortDisplayProgress = clamp01(tree25DState.tortDisplayProgress + progStep);
        const nextPos = sampleTortoiseScreenPos(tree25DState.tortDisplayProgress);
        const movedPx = Math.hypot(nextPos.x - prevPos.x, nextPos.y - prevPos.y);
        // Exact 1:1 stride lockstep: feet push dirt backward by exact horizontal distance moved!
        tree25DState.tortWalkPhase += movedPx / Math.max(1.4, 2.65 * curScale);
      }
    }

    const isPhysicallyStepping =
      (canWalkNow && tree25DState.tortMode === 'walking') ||
      (isArrivedEating && tree25DState.tortDisplayProgress < 0.996);

    // Smooth blend between stepping gait (1) and 100% flat planted feet (0)
    const targetWalkBlend = isPhysicallyStepping ? 1 : 0;
    tree25DState.tortWalkBlend +=
      (targetWalkBlend - tree25DState.tortWalkBlend) * Math.min(1, dt * (isPhysicallyStepping ? 6.5 : 5.2));
    if (!isPhysicallyStepping && tree25DState.tortWalkBlend < 0.008) {
      tree25DState.tortWalkBlend = 0;
    }

    // Natural eye-blink timer (runs smoothly even while paused or resting)
    if (tree25DState.tortBlinkAge >= 0) {
      tree25DState.tortBlinkAge += dt;
      if (tree25DState.tortBlinkAge >= 0.24) {
        tree25DState.tortBlinkAge = -1;
        tree25DState.tortBlinkCooldown = 3.4 + (Math.sin(windTime * 2.17) * 0.5 + 0.5) * 3.8;
      }
    } else {
      tree25DState.tortBlinkCooldown -= dt;
      if (tree25DState.tortBlinkCooldown <= 0) {
        tree25DState.tortBlinkAge = 0;
      }
    }
    const blinkAmount =
      tree25DState.tortBlinkAge >= 0
        ? Math.sin(clamp01(tree25DState.tortBlinkAge / 0.24) * Math.PI)
        : 0;

    // Curious head look-around, neck stretch & occasional grass-sniff dip while lingering motionless!
    if (tree25DState.tortLookAge >= 0) {
      tree25DState.tortLookAge += dt;
      if (tree25DState.tortLookAge >= tree25DState.tortLookDur) {
        tree25DState.tortLookAge = -1;
        tree25DState.tortLookDir = -tree25DState.tortLookDir;
        tree25DState.tortLookCooldown = isPhysicallyStepping
          ? 5.2 + (Math.cos(windTime * 1.63) * 0.5 + 0.5) * 4.5
          : 2.6 + (Math.cos(windTime * 1.63) * 0.5 + 0.5) * 3.4;
      }
    } else if (!isArrivedEating) {
      tree25DState.tortLookCooldown -= dt;
      if (tree25DState.tortLookCooldown <= 0) {
        tree25DState.tortLookAge = 0;
        tree25DState.tortLookDur = 2.8 + (Math.sin(windTime * 3.11) * 0.5 + 0.5) * 1.8;
      }
    } else {
      tree25DState.tortLookAge = -1;
    }

    const lookEnv =
      tree25DState.tortLookAge >= 0
        ? Math.sin(clamp01(tree25DState.tortLookAge / tree25DState.tortLookDur) * Math.PI)
        : 0;
    const lookAngle = lookEnv * (isPhysicallyStepping ? 0.12 : 0.22) * tree25DState.tortLookDir;

    // While lingering motionless, neck gently extends out to survey surroundings or dips briefly toward grass
    const targetIdleNeck = isPhysicallyStepping
      ? 0.35
      : 0.35 + 0.55 * lookEnv + 0.14 * Math.sin(windTime * 0.42);
    const targetIdleDip =
      !isPhysicallyStepping && tree25DState.tortLookDir < 0 ? lookEnv * 0.72 : 0;
    tree25DState.tortIdleNeckExt += (targetIdleNeck - tree25DState.tortIdleNeckExt) * Math.min(1, dt * 2.8);
    tree25DState.tortIdleDip += (targetIdleDip - tree25DState.tortIdleDip) * Math.min(1, dt * 3.0);

    // Wild leaf tuft anchor on the natural soil-grass edge right ahead of the tortoise
    const tuftX = toScreenX(0.556);
    const tuftY = toScreenY(0.904);
    const tuftScale = imgScale * 1.08;

    // Eating animation when tortoise reaches the wild leaves (progress >= 0.96)
    let eatLean = 0;
    let mouthOpen = 0;
    let biteTremor = 0;

    const isSessionComplete = sessionProgress >= 0.999;
    const canActivelyEat =
      isArrivedEating &&
      (!isCalmPaused || isSessionComplete) &&
      tree25DState.leavesEaten < TOTAL_WILD_LEAVES;

    if (canActivelyEat) {
      // Scale bite pace gently so all 7 leaves are steadily eaten across 0.96..1.00 (and finish promptly at 100%)
      const eatWindowSec = Math.max(8, totalSec * 0.04);
      const cycleDur = isSessionComplete
        ? BITE_CYCLE_DUR * 0.82
        : Math.max(1.55, Math.min(2.65, eatWindowSec / TOTAL_WILD_LEAVES));

      tree25DState.biteCycleAge += dt;
      const u = clamp01(tree25DState.biteCycleAge / cycleDur);

      if (u < 0.28) {
        // Phase 1: Lean neck gracefully down & open jaw wide toward the next fresh leaf
        const p1 = easeInOutSine(u / 0.28);
        eatLean = p1;
        mouthOpen = p1 * 0.92;
      } else if (u < 0.44) {
        // Phase 2: Bite down & pluck the leaf!
        const p2 = (u - 0.28) / 0.16;
        eatLean = 1.0 - p2 * 0.12;
        mouthOpen = (1 - p2) * 0.92;
        biteTremor = Math.sin(p2 * Math.PI);

        if (!tree25DState.biteTriggeredThisCycle && p2 >= 0.55) {
          tree25DState.biteTriggeredThisCycle = true;
          const eatenIdx = Math.min(tree25DState.leavesEaten, TOTAL_WILD_LEAVES - 1);
          const eatenLeaf = WILD_CLOVER_TUFT[eatenIdx];
          tree25DState.leavesEaten = Math.min(TOTAL_WILD_LEAVES, tree25DState.leavesEaten + 1);

          // Spawn 2–3 tiny tender green leaf bits fluttering softly from the bite
          for (let k = 0; k < 3; k++) {
            tree25DState.leafBits.push({
              x: eatenLeaf.tipX + (k - 1) * 2.2,
              y: eatenLeaf.tipY,
              vx: (k - 1) * 14 + Math.sin(windTime * 7.3 + k) * 7,
              vy: -26 - (k % 2) * 12,
              rot: k * 1.1,
              vrot: (k % 2 === 0 ? 1 : -1) * 4.2,
              size: 1.6 + (k % 2) * 0.8,
              age: 0,
              life: 0.55 + (k % 2) * 0.15,
            });
          }
          if (tree25DState.leafBits.length > 12) {
            tree25DState.leafBits.splice(0, tree25DState.leafBits.length - 12);
          }
        }
      } else {
        // Phase 3: Lift head slightly & do 2–3 realistic rhythmic jaw chews
        const p3 = (u - 0.44) / 0.56;
        eatLean = lerp(0.88, 0.26, easeInOutSine(p3));
        mouthOpen = Math.max(0, Math.sin(p3 * Math.PI * 5.0)) * 0.48 * (1 - p3 * 0.35);
      }

      if (tree25DState.biteCycleAge >= cycleDur) {
        tree25DState.biteCycleAge = 0;
        tree25DState.biteTriggeredThisCycle = false;
      }

      // Ensure leaves stay synced if progress reaches 100% cleanly
      if (sessionProgress >= 0.995 && tree25DState.leavesEaten < TOTAL_WILD_LEAVES - 1) {
        const minExpected = Math.floor(((sessionProgress - 0.96) / 0.04) * TOTAL_WILD_LEAVES);
        if (minExpected > tree25DState.leavesEaten) {
          tree25DState.leavesEaten = Math.min(TOTAL_WILD_LEAVES, minExpected);
        }
      }
    } else if (isArrivedEating && tree25DState.leavesEaten >= TOTAL_WILD_LEAVES) {
      // All wild leaves eaten! Transition smoothly into serene post-meal resting posture
      tree25DState.restBlend += (1.0 - tree25DState.restBlend) * Math.min(1, dt * 1.45);
      eatLean = 0;
      mouthOpen = 0;
    } else {
      // During Break (Mola), smoothly settle into shaded resting posture without losing journey progress
      const targetRestBlend = tortRelaxF * 0.86;
      const restRate = targetRestBlend > tree25DState.restBlend ? 1.55 : 2.6;
      tree25DState.restBlend += (targetRestBlend - tree25DState.restBlend) * Math.min(1, dt * restRate);
    }

    // Advance tiny green leaf-bit particles
    for (let i = tree25DState.leafBits.length - 1; i >= 0; i--) {
      const bit = tree25DState.leafBits[i];
      bit.age += dt;
      bit.x += bit.vx * dt;
      bit.vy += 105 * dt;
      bit.y += bit.vy * dt;
      bit.rot += bit.vrot * dt;
      if (bit.age >= bit.life) {
        tree25DState.leafBits.splice(i, 1);
      }
    }

    // Draw the natural wild clover / green leaf tuft only when visible inside viewport
    if (tuftX + 60 * tuftScale >= 0 && tuftX - 60 * tuftScale <= W) {
      drawWildLeafTuft(
        ctx,
        tuftX,
        tuftY,
        tuftScale,
        tree25DState.leavesEaten,
        biteTremor,
        windTime,
        windStrength,
        sceneTone
      );
    }

    // Compute tortoise's natural curved path position along the sunlit dirt track
    const dispProg = clamp01(tree25DState.tortDisplayProgress);
    const routeCurve = Math.sin(dispProg * Math.PI);
    const tortNX = lerp(0.805, 0.592, dispProg) - routeCurve * 0.010;
    const tortNY = lerp(0.772, 0.900, dispProg) + routeCurve * 0.008;
    const tortX = toScreenX(tortNX);
    const tortY = toScreenY(tortNY);
    // Realistic perspective scaling as tortoise moves closer from fountain toward foreground
    const tortScale = imgScale * lerp(0.76, 1.12, dispProg);
    const breathWave = Math.sin(windTime * 1.55);

    if (tortX + 64 * tortScale >= 0 && tortX - 64 * tortScale <= W) {
      drawArticulatedTortoise({
        ctx,
        x: tortX,
        y: tortY,
        scale: tortScale,
        walkPhase: tree25DState.tortWalkPhase,
        walkBlend: tree25DState.tortWalkBlend,
        breathWave,
        lookAngle,
        idleNeckExt: tree25DState.tortIdleNeckExt,
        idleDip: tree25DState.tortIdleDip,
        blinkAmount,
        eatLean,
        mouthOpen,
        restBlend: tree25DState.restBlend,
        tone: sceneTone,
      });
    }

    // Draw tiny fluttering bitten green leaf particles
    if (tree25DState.leafBits.length > 0) {
      ctx.save();
      for (let i = 0; i < tree25DState.leafBits.length; i++) {
        const bit = tree25DState.leafBits[i];
        const alpha = clamp01(1 - bit.age / bit.life);
        ctx.save();
        ctx.translate(tuftX + bit.x * tuftScale, tuftY + bit.y * tuftScale);
        ctx.rotate(bit.rot);
        ctx.fillStyle = shadeOrganicRgb(106, 152, 58, sceneTone, alpha * 0.92);
        ctx.beginPath();
        ctx.ellipse(0, 0, bit.size * tuftScale, bit.size * 0.62 * tuftScale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // 8a-ii. Meadow Nature Life: Occasional single calm butterfly near daisies + strictly 4 slow sunlit pollen motes
    drawMeadowButterflyAndPollen(
      ctx,
      toScreenX,
      toScreenY,
      drawH,
      windTime,
      nightF,
      wetColdF,
      clamp01(p.rainIntensity),
      prefersReducedMotion()
    );

    // 8b. Subtle independent wind-breeze sway on delicate foreground verge grass tips
    const breeze = reducedMotionNow ? 0 : 0.35 + 0.85 * breezeSnap.intensity;
    ctx.save();
    const vergeBlades: ReadonlyArray<{ nx: number; ny: number; h: number; lean: number; ph: number; spd: number }> = [
      { nx: 0.055, ny: 0.965, h: 30, lean: 0.14, ph: 0.3, spd: 1.35 },
      { nx: 0.068, ny: 0.972, h: 24, lean: -0.1, ph: 1.5, spd: 1.62 },
      { nx: 0.082, ny: 0.968, h: 27, lean: 0.08, ph: 2.7, spd: 1.48 },
      { nx: 0.488, ny: 0.946, h: 17, lean: -0.12, ph: 0.9, spd: 1.55 },
      { nx: 0.498, ny: 0.952, h: 14, lean: 0.16, ph: 2.2, spd: 1.78 },
      { nx: 0.912, ny: 0.965, h: 26, lean: -0.15, ph: 1.8, spd: 1.42 },
      { nx: 0.928, ny: 0.972, h: 32, lean: -0.06, ph: 3.1, spd: 1.28 },
      { nx: 0.942, ny: 0.966, h: 22, lean: 0.12, ph: 4.3, spd: 1.68 },
    ];
    ctx.lineCap = 'round';
    for (let i = 0; i < vergeBlades.length; i++) {
      const gb = vergeBlades[i];
      const bx = toScreenX(gb.nx);
      const by = toScreenY(gb.ny);
      const bh = gb.h * imgScale;
      const sway =
        (Math.sin(breezeSnap.windClockSec * gb.spd + gb.ph) * 0.70 +
          Math.sin(breezeSnap.windClockSec * (gb.spd * 2.1) + gb.ph) * 0.25 +
          breezeSnap.canopySway * 0.42) *
        bh *
        0.16 *
        breeze;
      const tipX = bx + gb.lean * bh + sway;
      const tipY = by - bh;
      ctx.strokeStyle = shadeOrganicRgb(66, 86, 42, sceneTone, 0.44);
      ctx.lineWidth = Math.max(1.0, 1.65 * imgScale);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + gb.lean * bh * 0.35 + sway * 0.38, by - bh * 0.56, tipX, tipY);
      ctx.stroke();
    }
    ctx.restore();

    // 8c. RARE GUST-DETACHED NATURAL DRIFTING LEAVES (1–2 leaves every 15–30s, NEVER a leaf storm)
    //     Pendulum air-resistance glide + rotation + soft ground shadow + 2–3s resting fade-out
    //     Detachment rate smoothly scales with `agac_leaves` wind slider (calm at 0)
    if (!reducedMotionNow) {
      const leafAudioReact = stepAudioReactivity(dt);
      const leafWindMul =
        leafAudioReact.activeVenue === 'agac_golgesi' ? leafAudioReact.windMul : 1.0;
      tree25DState.nextLeafDropCooldown -= dt * clamp(leafWindMul, 0.15, 1.35);
      const gustReady =
        leafWindMul > 0.28 &&
        breezeSnap.gustActive &&
        breezeSnap.gustFactor >= 0.34 &&
        breezeSnap.gustId !== tree25DState.lastLeafGustId &&
        tree25DState.nextLeafDropCooldown <= 0 &&
        tree25DState.driftingLeaves.length < 2 &&
        p.rainIntensity < 0.35;

      if (gustReady) {
        tree25DState.lastLeafGustId = breezeSnap.gustId;
        tree25DState.nextLeafDropCooldown = 15.0 + nextLeafRand01() * 15.0; // Strictly 15–30 seconds
        const spawnCount = nextLeafRand01() < 0.36 ? 2 : 1; // 1–2 small leaves only
        for (let s = 0; s < spawnCount; s++) {
          const originRoll = nextLeafRand01();
          // Detach organically from real upper-canopy hanging foliage zones
          const startNX =
            originRoll < 0.34
              ? 0.10 + nextLeafRand01() * 0.14
              : originRoll < 0.68
                ? 0.38 + nextLeafRand01() * 0.16
                : 0.64 + nextLeafRand01() * 0.22;
          const startNY = 0.14 + nextLeafRand01() * 0.14;
          const toneIdx = Math.floor(nextLeafRand01() * NATURAL_CANOPY_LEAF_TONES.length);
          tree25DState.driftingLeaves.push({
            nx: startNX,
            ny: startNY,
            groundY: 0.80 + nextLeafRand01() * 0.125,
            vy: 0.036 + nextLeafRand01() * 0.014,
            swayAmp: 0.022 + nextLeafRand01() * 0.016,
            swayFreq: 1.55 + nextLeafRand01() * 0.65,
            swayPhase: nextLeafRand01() * Math.PI * 2,
            tumblePhase: nextLeafRand01() * Math.PI * 2,
            tumbleSpeed: 2.1 + nextLeafRand01() * 1.1,
            rot: (nextLeafRand01() - 0.5) * 0.9,
            lengthPx: 5.8 + nextLeafRand01() * 2.4,
            widthPx: 2.7 + nextLeafRand01() * 1.1,
            rgb: NATURAL_CANOPY_LEAF_TONES[toneIdx],
            landed: false,
            landedAge: 0,
            fadeDuration: 2.2 + nextLeafRand01() * 0.8, // 2–3 seconds gentle fade after resting on earth
            age: 0,
            delaySec: s * (0.55 + nextLeafRand01() * 0.55),
          });
        }
      }

      // Advance & draw active drifting canopy leaves
      if (tree25DState.driftingLeaves.length > 0) {
        ctx.save();
        for (let i = tree25DState.driftingLeaves.length - 1; i >= 0; i--) {
          const lf = tree25DState.driftingLeaves[i];
          if (lf.delaySec > 0) {
            lf.delaySec -= dt;
            continue;
          }
          lf.age += dt;

          if (!lf.landed) {
            // Pendulum air-resistance glide: leaf slows downward at pendulum turning edges and sweeps sideways
            const pendWave = Math.sin(lf.age * lf.swayFreq + lf.swayPhase);
            const pendVel = Math.cos(lf.age * lf.swayFreq + lf.swayPhase);
            const airLift = 0.62 + 0.38 * Math.abs(pendVel); // Glides slower near apex turns
            const windDrift = (0.009 + breezeSnap.intensity * 0.014) * (breezeSnap.canopySway * 0.65 - 0.35);

            lf.nx += (pendVel * lf.swayAmp * lf.swayFreq * 0.42 + windDrift) * dt;
            lf.ny += lf.vy * airLift * dt;
            lf.tumblePhase += lf.tumbleSpeed * dt;
            // Natural aerodynamic banking angle aligned to pendulum swing
            lf.rot = pendWave * 0.68 + Math.sin(lf.tumblePhase * 0.5) * 0.22;

            if (lf.ny >= lf.groundY) {
              lf.ny = lf.groundY;
              lf.landed = true;
              lf.landedAge = 0;
              lf.rot = (pendWave >= 0 ? 0.18 : -0.18) + (lf.swayPhase % 0.25);
            }
          } else {
            lf.landedAge += dt;
            if (lf.landedAge >= lf.fadeDuration) {
              tree25DState.driftingLeaves.splice(i, 1);
              continue;
            }
          }

          const fadeIn = clamp01(lf.age / 0.45);
          const fadeOut = lf.landed ? clamp01(1 - lf.landedAge / lf.fadeDuration) : 1;
          const alpha = fadeIn * fadeOut * (0.86 - nightF * 0.32);
          if (alpha <= 0.01) continue;

          const lx = toScreenX(lf.nx);
          const ly = toScreenY(lf.ny);
          const groundScreenY = toScreenY(lf.groundY);
          const heightFrac = clamp01((lf.groundY - lf.ny) / 0.18);

          // Soft ground micro-shadow emerging subtly as the leaf approaches the earth
          if (heightFrac < 1.0 && sunnyClearF > 0.12) {
            const closeness = 1 - heightFrac;
            const shAlpha = closeness * closeness * fadeOut * sunnyClearF * 0.24;
            const shRx = lf.lengthPx * imgScale * (1.25 - closeness * 0.32);
            const shRy = lf.widthPx * imgScale * (0.72 - closeness * 0.16);
            ctx.fillStyle = `rgba(22, 28, 16, ${shAlpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(lx + heightFrac * 8 * imgScale, groundScreenY + 1.2 * imgScale, shRx, shRy, 0, 0, Math.PI * 2);
            ctx.fill();
          }

          // Subtle 3D leaf flutter foreshortening while airborne, flat resting ellipse on earth
          const flatScaleY = lf.landed
            ? 0.66
            : 0.42 + 0.58 * Math.abs(Math.sin(lf.tumblePhase));
          const len = lf.lengthPx * imgScale;
          const wid = lf.widthPx * imgScale * flatScaleY;

          ctx.save();
          ctx.translate(lx, ly);
          ctx.rotate(lf.rot);
          ctx.fillStyle = shadeOrganicRgb(lf.rgb[0], lf.rgb[1], lf.rgb[2], sceneTone, alpha);
          ctx.beginPath();
          ctx.moveTo(-len * 0.56, 0);
          ctx.quadraticCurveTo(-len * 0.05, -wid, len * 0.56, 0);
          ctx.quadraticCurveTo(-len * 0.05, wid, -len * 0.56, 0);
          ctx.closePath();
          ctx.fill();

          // Delicate lighter leaf midrib vein for natural photographic depth
          ctx.strokeStyle = shadeOrganicRgb(
            Math.min(255, lf.rgb[0] + 28),
            Math.min(255, lf.rgb[1] + 26),
            Math.min(255, lf.rgb[2] + 18),
            sceneTone,
            alpha * 0.42
          );
          ctx.lineWidth = Math.max(0.55, 0.72 * imgScale);
          ctx.beginPath();
          ctx.moveTo(-len * 0.44, 0);
          ctx.lineTo(len * 0.42, 0);
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }
    }

    // 8d. 6 SLOW-DRIFTING FAINT LIGHT / POLLEN MOTES SUSPENDED IN SUNLIT CANOPY SHAFTS
    if (sunnyClearF > 0.16 && !reducedMotionNow) {
      const moteSprite = getTreePollenMote();
      const mt = breezeSnap.windClockSec;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < CANOPY_SUNBEAM_MOTES.length; i++) {
        const m = CANOPY_SUNBEAM_MOTES[i];
        const driftX =
          Math.sin(mt * m.spd + m.ph) * m.ax + breezeSnap.canopySway * 0.011;
        const driftY = Math.cos(mt * (m.spd * 0.78) + m.ph * 1.4) * m.ay;
        const shimmer = 0.45 + 0.55 * Math.sin(mt * (0.58 + (i % 3) * 0.18) + m.ph * 2.1);
        const alpha = clamp01(sunnyClearF * m.peakA * shimmer);
        if (alpha <= 0.015) continue;

        const mx = toScreenX(m.bx + driftX);
        const my = toScreenY(m.by + driftY);
        const r = m.size * imgScale;
        ctx.globalAlpha = alpha;
        ctx.drawImage(moteSprite, mx - r, my - r, r * 2, r * 2);
      }
      ctx.restore();
    }
  }

  // 9. Gentle photo-integrated rain when rainy weather is active (zero snow, pollen, or fireflies)
  if (p.rainIntensity > 0.04) {
    const rainF = clamp01(p.rainIntensity);
    ctx.save();
    ctx.lineCap = 'round';
    const rainCount = Math.round(78 * clamp01(rainF * 1.1));
    const slantBase = 0.13 + p.windStrength * 0.08;
    for (let i = 0; i < rainCount; i++) {
      const layer = i % 2;
      const speed = layer === 0 ? 0.62 + (i % 5) * 0.06 : 0.96 + (i % 4) * 0.08;
      const xFrac = ((i * 0.173 + windTime * (0.07 + layer * 0.04)) % 1.08 + 1.08) % 1.08 - 0.04;
      const yFrac = ((i * 0.241 + windTime * speed) % 1.08 + 1.08) % 1.08 - 0.04;
      const rx = xFrac * W;
      const ry = yFrac * H;
      const len = (layer === 0 ? 15 : 24) * imgScale;
      const alpha = clamp01(rainF * (layer === 0 ? 0.16 : 0.26) * (1 - nightF * 0.24));
      ctx.strokeStyle = `rgba(214, 228, 242, ${alpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.65, (layer === 0 ? 0.72 : 1.02) * imgScale);
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + len * slantBase, ry + len);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 12. Subtle serenity vignette when paused/sleeping
  if (isCalmPaused) {
    const vig = getTreePauseVignette();
    ctx.save();
    ctx.globalAlpha = isSleeping ? 0.36 : 0.12;
    ctx.drawImage(vig, 0, 0, W, H);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Attempts to render the live 2.5D Ağaç Gölgesi photo/sprite scene.
 * Returns true if rendered, or false while lazy-loading (triggering safe procedural fallback).
 */
export function tryRenderTreeShade25D(p: SanctuaryRenderParams): boolean {
  const bgImg = getCachedImage('/agac-bg.jpg');
  if (!bgImg) {
    return false;
  }
  try {
    renderTreeShade25DPhotoScene(p, bgImg);
    return true;
  } catch {
    return false;
  }
}
