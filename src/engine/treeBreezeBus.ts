// ============================================================================
// SHARED AĞAÇ GÖLGESİ BREEZE & ATMOSPHERE SYNC BUS
// Single authoritative gentle breeze engine shared in real time between:
// - Visuals (SVG + Canvas):
//   * Micro leaf rustle (SVG feTurbulence + feDisplacementMap scale 2..3.5 -> 5..8)
//   * Macro soft-feathered branch-tip sway (out-of-phase rotate -1.4..+1.8deg & skewX ±1.2deg)
//   * Komorebi dappled leaf shadows & warm sunbeams on grass, soil & stone fountain top
//   * Gust-triggered rare drifting natural leaves (1–2 leaves every 15–30s) & sunbeam motes
// - Audio:
//   * Web Audio `agac_leaves` (yaprak hışırtısı) gain & bandpass brightness lockstep
//
// Physics:
// - Continuous calm base breeze (`TREE_BASE_BREEZE = 0.28`) so foliage is never frozen
// - Every 7–13 seconds, a smooth organic wind gust rises & settles:
//   `intensity: 0.28 -> 1.0 -> 0.28`
// Zero per-frame heap allocations; offline Capacitor APK & 60 FPS mobile friendly.
// ============================================================================

import { stepAudioReactivity } from '../utils/audioReactivity';

export const TREE_BASE_BREEZE = 0.28;

export interface TreeBreezeSnapshot {
  /** Shared live breeze intensity: continuous 0.28 base swelling smoothly 0.28 -> 1.0 -> 0.28 */
  intensity: number;
  /** Normalized gust surge above base breeze (0 during calm base -> 1 at gust peak) */
  gustFactor: number;
  /** Progress along active gust wave (0..1; 0 during calm base window) */
  gustProgress: number;
  /** True while a 7–13s breeze gust wave is passing through the canopy */
  gustActive: boolean;
  /** Monotonic gust counter (increments on each new gust wave) */
  gustId: number;
  /** Continuous wind clock (seconds) for organic multi-frequency foliage sway */
  windClockSec: number;
  /** Primary smooth directional canopy bend (-1..+1) synced across branches & komorebi */
  canopySway: number;
  /** Live scene lighting factors so SVG canopy tint harmonizes 100% with Canvas time/weather */
  nightF: number;
  sunriseF: number;
  sunsetF: number;
  wetColdF: number;
  sunnyClearF: number;
  /** True when user prefers reduced motion */
  reducedMotion: boolean;
  /** Timestamp (performance.now) of the most recent visual tick */
  lastVisualTickMs: number;
}

const state: TreeBreezeSnapshot = {
  intensity: TREE_BASE_BREEZE,
  gustFactor: 0,
  gustProgress: 0,
  gustActive: false,
  gustId: 0,
  windClockSec: 0,
  canopySway: 0,
  nightF: 0,
  sunriseF: 0,
  sunsetF: 0,
  wetColdF: 0,
  sunnyClearF: 1,
  reducedMotion: false,
  lastVisualTickMs: 0,
};

// Deterministic lightweight LCG so gust intervals vary naturally between 7.0s and 13.0s
let rngSeed = 0x3b71e4a9;
function nextRand01(): number {
  rngSeed = (rngSeed * 1664525 + 1013904223) >>> 0;
  return rngSeed / 4294967296;
}

// Each full breeze cycle lasts 7.0–13.0s:
// - Calm base breeze valley (2.4–5.2s) hovering around ~0.28
// - Smooth organic gust wave (4.4–7.8s) swelling 0.28 -> 1.0 -> 0.28
let cycleElapsed = 1.6; // First natural gust arrives gently ~1.2s after entering Ağaç Gölgesi
let calmDuration = 2.8;
let gustDuration = 6.2; // Initial cycle = 9.0s (within 7–13s)
let gustPeakMul = 0.96;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function advanceTreeBreezeClock(dt: number, reducedMotion: boolean): void {
  const safeDt = Math.max(0, Math.min(0.2, dt));
  const audioReact = stepAudioReactivity(safeDt);
  const relaxF = audioReact.relaxFactor;
  const relaxBreezeMul = 1 - relaxF * 0.42;
  const rawWindMul = audioReact.activeVenue === 'agac_golgesi' ? audioReact.windMul : 1.0;
  const clampedWindMul = Math.max(0.18, Math.min(1.3, rawWindMul * relaxBreezeMul));
  const clockSpeedMul = Math.max(0.28, Math.min(1.32, 0.42 + clampedWindMul * 0.65));

  state.windClockSec += safeDt * clockSpeedMul;
  state.reducedMotion = reducedMotion;
  cycleElapsed +=
    safeDt *
    Math.max(0.36, Math.min(1.25, 0.55 + clampedWindMul * 0.52)) *
    (1 - relaxF * 0.38);

  const totalCycle = calmDuration + gustDuration;
  if (cycleElapsed >= totalCycle) {
    cycleElapsed -= totalCycle;
    const nextTotal = 7.0 + nextRand01() * 6.0; // Strictly 7–13 seconds
    const gustShare = 0.56 + nextRand01() * 0.14; // Smooth gust swell + calm breathing interval
    gustDuration = nextTotal * gustShare;
    calmDuration = nextTotal - gustDuration;
    gustPeakMul = 0.85 + nextRand01() * 0.15; // Natural variation in gust strength (0.85..1.0)
  }

  // Subtle organic air breath riding on top of the 0.28 base breeze
  const t = state.windClockSec;
  const baseBreath =
    TREE_BASE_BREEZE +
    0.032 * Math.sin(t * 0.68) +
    0.018 * Math.sin(t * 1.49 + 1.15);

  let natGustFactor = 0;
  let natGustActive = false;
  let natGustProgress = 0;

  if (cycleElapsed >= calmDuration) {
    if (!state.gustActive) {
      state.gustId += 1;
    }
    natGustActive = true;
    const u = clamp01((cycleElapsed - calmDuration) / Math.max(0.01, gustDuration));
    natGustProgress = u;

    // Asymmetric natural breeze wave: graceful rise (0 -> 0.40), softer lingering release (0.40 -> 1.0)
    const warped = u < 0.40 ? (u / 0.40) * 0.5 : 0.5 + ((u - 0.40) / 0.60) * 0.5;
    natGustFactor = Math.pow(Math.max(0, Math.sin(warped * Math.PI)), 1.28) * gustPeakMul;
  }

  const scaledGust = clamp01(natGustFactor * clampedWindMul);
  state.gustActive = natGustActive && clampedWindMul > 0.24;
  state.gustProgress = natGustProgress;
  state.gustFactor = reducedMotion ? scaledGust * 0.16 : scaledGust;

  const fullIntensity = clamp01(
    baseBreath * Math.max(0.22, Math.min(1.22, clampedWindMul)) +
      scaledGust * (1.0 - TREE_BASE_BREEZE)
  );
  state.intensity = reducedMotion
    ? TREE_BASE_BREEZE * 0.45 * clampedWindMul + scaledGust * 0.10
    : fullIntensity;

  // Smooth multi-harmonic sway wave biased gently right-to-left (valley breeze direction) during gusts
  const harmonic =
    Math.sin(t * 0.84) * 0.52 +
    Math.sin(t * 1.56 + 0.9) * 0.28 +
    Math.cos(t * 0.41 + 2.2) * 0.20;
  const gustPush = state.gustFactor * (0.58 + 0.42 * Math.sin(t * 1.85 + 0.4));
  const rawSway =
    (harmonic * (0.34 + state.intensity * 0.48) + gustPush * 0.55) *
    Math.max(0.22, Math.min(1.25, clampedWindMul));
  state.canopySway = reducedMotion ? rawSway * 0.14 : Math.max(-1, Math.min(1, rawSway));
}

/**
 * Called once per animation frame by `treeShade25DRenderer.ts`.
 * Steps the shared Ağaç Gölgesi breeze engine and publishes live atmospheric lighting
 * so SVG canopy layers and Web Audio leaf rustle stay in 100% real-time lockstep.
 */
export function stepTreeBreezeBus(
  dt: number,
  reducedMotion: boolean,
  lighting?: {
    nightF: number;
    sunriseF: number;
    sunsetF: number;
    wetColdF: number;
    sunnyClearF: number;
  }
): TreeBreezeSnapshot {
  advanceTreeBreezeClock(dt, reducedMotion);
  if (lighting) {
    state.nightF = clamp01(lighting.nightF);
    state.sunriseF = clamp01(lighting.sunriseF);
    state.sunsetF = clamp01(lighting.sunsetF);
    state.wetColdF = clamp01(lighting.wetColdF);
    state.sunnyClearF = clamp01(lighting.sunnyClearF);
  }
  state.lastVisualTickMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return state;
}

/**
 * Called by Web Audio's `agac_leaves` channel and `<TreeCanopyAtmosphere />`.
 * If the canvas RAF is paused/backgrounded, advances smoothly on fallback dt so
 * leaf-rustle audio continues to breathe organically.
 */
export function readTreeBreezeSnapshot(fallbackDtSec = 0): TreeBreezeSnapshot {
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (fallbackDtSec > 0 && nowMs - state.lastVisualTickMs > 320) {
    advanceTreeBreezeClock(fallbackDtSec, state.reducedMotion);
  }
  return state;
}
