// ============================================================================
// SHARED DESERT WIND & CARAVAN SYNC BUS (Çöl İnzivası)
// Single authoritative desert wind engine shared in real time between:
// - Visuals: campfire flames/smoke/sparks/shimmer, right-to-left ground sand flow,
//   tent burlap wave, open book page flutter, dervish sash/robe edge, sand lizard
// - Audio: Web Audio `col_wind` filter/gain/stereo swell & `col_bell` walking cadence
//
// Physics:
// - Continuous calm base breeze (`baseWind = 0.25`) so the desert never feels frozen
// - Every 8–14 seconds, a real right-to-left gust swells smoothly:
//   `windIntensity: 0.25 -> 1.0 -> 0.25`
// Zero per-frame heap allocations; safe for offline Capacitor APK & 60 FPS mobile.
// ============================================================================

import { readAudioReactivity } from '../utils/audioReactivity';

export const DESERT_BASE_WIND = 0.25;

export interface DesertWindSnapshot {
  /** Shared live wind intensity: continuous 0.25 base breeze swelling smoothly 0.25 -> 1.0 -> 0.25 */
  intensity: number;
  /** Normalized gust surge above base breeze (0 during calm base wind -> 1 at gust peak) */
  gustFactor: number;
  /** Progress along the active right-to-left gust wave: 0 -> 1 (0 during calm base window) */
  gustProgress: number;
  /** True while an active 8–14s gust wave is sweeping right-to-left across the clearing */
  gustActive: boolean;
  /** Monotonic gust counter (increments on each new gust wave) */
  gustId: number;
  /** Continuous phase time (seconds) for subtle organic wind micro-turbulence */
  windClockSec: number;
  /** True only while the horizon camel caravan is actively walking (false while kneeling/paused) */
  caravanWalking: boolean;
  /** Normalized horizontal screen position of the caravan lead (0..1) for subtle stereo bell panning */
  caravanLeadNX: number;
  /** Timestamp (performance.now) of the most recent visual tick */
  lastVisualTickMs: number;
}

const state: DesertWindSnapshot = {
  intensity: DESERT_BASE_WIND,
  gustFactor: 0,
  gustProgress: 0,
  gustActive: false,
  gustId: 0,
  windClockSec: 0,
  caravanWalking: false,
  caravanLeadNX: 0.5,
  lastVisualTickMs: 0,
};

// Deterministic lightweight LCG so gust periods vary naturally between 8.0s and 14.0s
let rngSeed = 0x5c3a91d7;
function nextRand01(): number {
  rngSeed = (rngSeed * 1664525 + 1013904223) >>> 0;
  return rngSeed / 4294967296;
}

// Each full desert gust cycle lasts 8.0–14.0s:
// - Calm base-breeze valley (2.4–4.8s) at ~0.25
// - Smooth right-to-left gust swell (5.6–9.2s) rising 0.25 -> 1.0 -> 0.25
let cycleElapsed = 1.8; // First visible gust arrives naturally ~1.2s after entering Çöl İnzivası!
let calmDuration = 3.0;
let gustDuration = 7.4; // Initial cycle = 10.4s (within 8–14s)
let gustPeakMul = 0.96;

// Smooth external gust boost (e.g. triggered during each 5-minute dry desert bush uprooting!)
let targetEventWindBoost = 0;
let currentEventWindBoost = 0;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function advanceWindClock(dt: number, reducedMotion: boolean): void {
  const safeDt = Math.max(0, Math.min(0.2, dt));
  const relaxF = readAudioReactivity().relaxFactor;
  const relaxWindScale = 1 - relaxF * 0.45;
  state.windClockSec += safeDt * (1 - relaxF * 0.24);
  cycleElapsed += safeDt * relaxWindScale;

  // Smoothly ramp event wind boost up/down so audio & visuals swell organically
  const boostRate = targetEventWindBoost > currentEventWindBoost ? 2.4 : 1.35;
  currentEventWindBoost +=
    (targetEventWindBoost - currentEventWindBoost) * Math.min(1, safeDt * boostRate);
  if (currentEventWindBoost < 0.002 && targetEventWindBoost === 0) {
    currentEventWindBoost = 0;
  }

  const totalCycle = calmDuration + gustDuration;
  if (cycleElapsed >= totalCycle) {
    cycleElapsed -= totalCycle;
    const nextTotal = 8.0 + nextRand01() * 6.0; // Strictly 8–14 seconds
    const gustShare = 0.62 + nextRand01() * 0.14; // 5.2–9.5s active swell + calm base interval
    gustDuration = nextTotal * gustShare;
    calmDuration = nextTotal - gustDuration;
    gustPeakMul = 0.84 + nextRand01() * 0.16; // Natural variation in gust strength (0.84..1.0)
  }

  // Subtle organic air breath riding on the 0.25 base breeze (gently calmer on Break)
  const baseBreath =
    DESERT_BASE_WIND * (1 - relaxF * 0.24) +
    (0.028 * Math.sin(state.windClockSec * 0.62) +
      0.016 * Math.sin(state.windClockSec * 1.37 + 0.9)) *
      (1 - relaxF * 0.35);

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

    // Asymmetric natural desert gust envelope: brisk smooth swell (0->0.38), gentle lingering tail (0.38->1)
    const warped = u < 0.38 ? (u / 0.38) * 0.5 : 0.5 + ((u - 0.38) / 0.62) * 0.5;
    natGustFactor =
      Math.pow(Math.max(0, Math.sin(warped * Math.PI)), 1.25) *
      gustPeakMul *
      (1 - relaxF * 0.58);
  }

  const combinedGust = clamp01(Math.max(natGustFactor, currentEventWindBoost));
  const anyGustActive = natGustActive || currentEventWindBoost > 0.06;

  state.gustActive = anyGustActive;
  state.gustProgress = natGustActive
    ? natGustProgress
    : clamp01(0.22 + currentEventWindBoost * 0.65);
  state.gustFactor = reducedMotion ? combinedGust * 0.25 : combinedGust;

  const fullIntensity = clamp01(baseBreath + combinedGust * (1.0 - DESERT_BASE_WIND));
  state.intensity = reducedMotion
    ? DESERT_BASE_WIND * 0.55 + combinedGust * 0.18
    : fullIntensity;
}

/**
 * Sets an additional wind gust target (0..1) from scene events such as the 5-minute
 * dry-bush uprooting gust, swelling both visuals and Web Audio desert breeze together.
 */
export function setDesertEventWindBoost(boost01: number): void {
  targetEventWindBoost = clamp01(boost01);
}

/**
 * Called once per animation frame by the Çöl İnzivası renderer.
 * Advances the shared wind clock and returns the authoritative live snapshot.
 */
export function stepDesertWindBus(dt: number, reducedMotion: boolean): DesertWindSnapshot {
  advanceWindClock(dt, reducedMotion);
  state.lastVisualTickMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return state;
}

/**
 * Updates live caravan motion state so the distant caravan bell audio stays in harmony
 * with walking vs. kneeling/resting stages and stereo horizon position.
 */
export function setDesertCaravanAudioState(walking: boolean, leadNX: number): void {
  state.caravanWalking = walking;
  state.caravanLeadNX = clamp01(leadNX);
}

/**
 * Called by Web Audio's desert wind & caravan bell channels.
 * If the visual tab is backgrounded and canvas RAF is throttled, advances the clock
 * smoothly on its own fallback dt so the desert breeze audio still breathes naturally.
 */
export function readDesertWindSnapshot(fallbackDtSec = 0): DesertWindSnapshot {
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (fallbackDtSec > 0 && nowMs - state.lastVisualTickMs > 320) {
    advanceWindClock(fallbackDtSec, false);
  }
  return state;
}

/** Resets caravan walking state & event wind boost cleanly when leaving Çöl İnzivası or muting. */
export function resetDesertCaravanAudioState(): void {
  state.caravanWalking = false;
  targetEventWindBoost = 0;
  currentEventWindBoost = 0;
}
