// ============================================================================
// LIGHTWEIGHT ZERO-RERENDER AUDIO-VISUAL REACTIVITY BRIDGE
// - Single shared mutable snapshot read directly inside existing RAF loops
//   (zero React setState, zero per-frame heap allocations).
// - Smooths active venue channel levels (fire, rain, wind, water) via dt-safe lerp.
// - Samples a lightweight AnalyserNode (fftSize: 128) attached to the active
//   fire audio channel (dergah_hearth, magara_fire, col_fire) for organic
//   crackle/roar peaks with fast attack (~0.35) and slow release (~0.08).
// - NEVER reacts to music channels (dergah_zikir / dogu-ritim, col_ney / ney-nefes).
// - Gracefully falls back if AnalyserNode is unavailable; zeroes fireBurst on
//   mute or hidden tab without freezing natural scene motion; calms surges under
//   `prefers-reduced-motion: reduce`.
// ============================================================================

import type {
  PomodoroMode,
  TimerStatus,
  VenueSoundChannelId,
  VenueSoundPackId,
  VenueSoundPacksState,
} from '../types/menzil';
import { VENUE_SOUND_PACKS } from '../types/menzil';

export interface AudioReactivitySnapshot {
  activeVenue: VenueSoundPackId;
  /** Smoothed fire channel level (0..1) for active fire venues */
  fireLevel: number;
  /** Smoothed window rain channel level (0..1) for Dergâh */
  rainLevel: number;
  /** Smoothed wind / breeze / foliage channel level (0..1) */
  windLevel: number;
  /** Smoothed fountain water channel level (0..1) for Ağaç Gölgesi */
  waterLevel: number;
  /** Smoothed live crackle/roar energy peak (0..1), 0 when muted or fire slider = 0 */
  fireBurst: number;
  /** Controlled warm-glow surge factor (0..0.18) from live crackles (never flashes white) */
  fireSurge: number;
  /** Combined fire light multiplier (calm ~0.58 at slider=0, livens up to ~1.22 with crackles) */
  fireLightMul: number;
  /** Smooth wind speed/amplitude multiplier: 0.2 + windLevel * 1.1 */
  windMul: number;
  /** Smooth fountain liveliness multiplier for Ağaç Gölgesi kurna (0.22..1.25) */
  waterMul: number;
  /** True when master audio is muted or volume is 0 */
  isMuted: boolean;
  /** True when user prefers reduced motion */
  reducedMotion: boolean;
  /**
   * Smooth Focus <-> Break demeanor blend (0 = active Focus / calm idle, 1 = Break / Mola rest).
   * Rises smoothly over ~3.4s entering Break; returns smoothly over ~2.7s resuming Focus.
   * Zero React setState — read directly inside RAF loops.
   */
  relaxFactor: number;
  /** Effective boolean target for relaxFactor (timer-driven or Shift+Alt+M preview) */
  isRelaxTarget: boolean;
  /** True while the hidden Shift+Alt+M Focus <-> Break preview override is active */
  relaxPreviewActive: boolean;
}

const FIRE_CHANNEL_BY_VENUE: Partial<Record<VenueSoundPackId, VenueSoundChannelId>> = {
  dergah_hucresi: 'dergah_hearth',
  magara: 'magara_fire',
  col_inzivasi: 'col_fire',
};

const WIND_CHANNEL_BY_VENUE: Partial<Record<VenueSoundPackId, VenueSoundChannelId>> = {
  agac_golgesi: 'agac_leaves',
  col_inzivasi: 'col_wind',
  magara: 'magara_wind',
  walking: 'walking_wind',
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function getChannelEffectiveLevel(
  venue: VenueSoundPackId,
  channelId: VenueSoundChannelId | undefined,
  packs: VenueSoundPacksState
): number {
  if (!channelId) return 0;
  const packState = packs[venue];
  const cfg = packState?.[channelId];
  if (cfg) {
    if (!cfg.enabled) return 0;
    return clamp01(cfg.volume);
  }
  const meta = VENUE_SOUND_PACKS[venue]?.channels.find((c) => c.id === channelId);
  return meta ? clamp01(meta.defaultVolume) : 0;
}

function checkReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

// Target levels synced from App state only when user changes venue/mixer/mute
let targetVenue: VenueSoundPackId = 'dergah_hucresi';
let targetFire = 0.72;
let targetRain = 0.45;
let targetWind = 0.0;
let targetWater = 0.0;
let targetIsMuted = false;

// Attached live fire AnalyserNode (side-tapped from active fire channel gain)
let fireAnalyser: AnalyserNode | null = null;
let fireAnalyserChannelId: VenueSoundChannelId | null = null;
let timeDomainBuf: Uint8Array<ArrayBuffer> | null = null;

// Running baseline & procedural fallback clock (zero heap allocations in RAF)
let energyBaseline = 0.022;
let energyClockSec = 0;
let lastStepPerfMs = -1;
let cachedReducedMotion = false;
let reducedMotionPollMs = -10000;

// Focus <-> Break (Odak <-> Mola) demeanor engine state (in-memory only, never touches localStorage)
let lastSyncedPomodoroMode: PomodoroMode = 'focus';
let timerRelaxTarget = false;
let relaxPreviewOverride: boolean | null = null;
let effectiveRelaxTarget = false;
const relaxModeListeners = new Set<(isRelaxed: boolean) => void>();

function notifyRelaxTargetIfChanged(): void {
  const next = relaxPreviewOverride !== null ? relaxPreviewOverride : timerRelaxTarget;
  if (next === effectiveRelaxTarget) return;
  effectiveRelaxTarget = next;
  snapshot.isRelaxTarget = next;
  snapshot.relaxPreviewActive = relaxPreviewOverride !== null;
  for (const listener of relaxModeListeners) {
    try {
      listener(next);
    } catch {
      // Never let a subscriber break mode synchronization
    }
  }
}

const snapshot: AudioReactivitySnapshot = {
  activeVenue: 'dergah_hucresi',
  fireLevel: 0.72,
  rainLevel: 0.45,
  windLevel: 0.0,
  waterLevel: 0.0,
  fireBurst: 0,
  fireSurge: 0,
  fireLightMul: 0.94,
  windMul: 0.9,
  waterMul: 0.9,
  isMuted: false,
  reducedMotion: false,
  relaxFactor: 0,
  isRelaxTarget: false,
  relaxPreviewActive: false,
};

/**
 * Syncs Focus <-> Break target state from the Pomodoro timer (ONLY called when
 * `pomodoroMode` or `status` changes, NEVER per frame).
 * - Break modes (`short_break` / `long_break`) or `post_rest` -> relaxFactor -> 1 (~3.4s)
 * - Active Focus, Focus-paused, or idle -> relaxFactor -> 0 (~2.7s)
 */
export function syncRelaxModeState(params: {
  pomodoroMode: PomodoroMode;
  status: TimerStatus;
}): void {
  const { pomodoroMode, status } = params;
  // Clear hidden preview override naturally if the real Pomodoro mode transitions
  if (pomodoroMode !== lastSyncedPomodoroMode) {
    lastSyncedPomodoroMode = pomodoroMode;
    relaxPreviewOverride = null;
  }
  const isBreakMode = pomodoroMode === 'short_break' || pomodoroMode === 'long_break';
  timerRelaxTarget = isBreakMode || status === 'post_rest';
  snapshot.relaxPreviewActive = relaxPreviewOverride !== null;
  notifyRelaxTargetIfChanged();
}

/**
 * Hidden developer/test shortcut (`Shift + Alt + M`):
 * Toggles an in-memory Focus <-> Break preview override on the active scene without
 * modifying the real Pomodoro timer or `localStorage`. Pressing again restores timer control.
 */
export function toggleRelaxPreviewOverride(): boolean {
  if (relaxPreviewOverride === null) {
    relaxPreviewOverride = !timerRelaxTarget;
  } else {
    relaxPreviewOverride = null;
  }
  snapshot.relaxPreviewActive = relaxPreviewOverride !== null;
  notifyRelaxTargetIfChanged();
  return effectiveRelaxTarget;
}

/** Returns current effective Focus <-> Break target (true = Break/Mola). */
export function readRelaxModeTarget(): boolean {
  return effectiveRelaxTarget;
}

/**
 * Subscribes audio engines (MenzilAudioEngine / WalkingAudioEngine) to Focus <-> Break
 * transitions so temporary `moodGain` multipliers ramp smoothly over 2.5–3.5s without
 * modifying user mixer sliders or triggering React re-renders.
 */
export function subscribeRelaxModeChange(listener: (isRelaxed: boolean) => void): () => void {
  relaxModeListeners.add(listener);
  return () => {
    relaxModeListeners.delete(listener);
  };
}

/**
 * Updates target mixer levels from React state (ONLY called on venue/slider/mute change,
 * NEVER per animation frame). Music channels (dogu-ritim, ney-nefes) are intentionally ignored.
 */
export function syncAudioReactivityTargets(params: {
  venue: VenueSoundPackId;
  venuePacks: VenueSoundPacksState;
  masterEnabled: boolean;
  masterVolume: number;
}): void {
  const { venue, venuePacks, masterEnabled, masterVolume } = params;
  const venueChanged = venue !== targetVenue;
  targetVenue = venue;
  targetIsMuted = !masterEnabled || masterVolume <= 0.001;

  const fireId = FIRE_CHANNEL_BY_VENUE[venue];
  const windId = WIND_CHANNEL_BY_VENUE[venue];
  const rainId: VenueSoundChannelId | undefined =
    venue === 'dergah_hucresi' ? 'dergah_window_rain' : undefined;
  const waterId: VenueSoundChannelId | undefined =
    venue === 'agac_golgesi' ? 'agac_fountain' : undefined;

  targetFire = getChannelEffectiveLevel(venue, fireId, venuePacks);
  targetRain = getChannelEffectiveLevel(venue, rainId, venuePacks);
  targetWind = getChannelEffectiveLevel(venue, windId, venuePacks);
  targetWater = getChannelEffectiveLevel(venue, waterId, venuePacks);

  snapshot.activeVenue = venue;
  snapshot.isMuted = targetIsMuted;

  // On scene switch, snap base channel levels cleanly so previous venue state doesn't bleed in
  if (venueChanged) {
    snapshot.fireLevel = targetFire;
    snapshot.rainLevel = targetRain;
    snapshot.windLevel = targetWind;
    snapshot.waterLevel = targetWater;
    snapshot.fireBurst = 0;
    snapshot.fireSurge = 0;
    snapshot.windMul = 0.2 + targetWind * 1.1;
    snapshot.waterMul = 0.22 + targetWater * 1.03;
    snapshot.fireLightMul = 0.58 + targetFire * 0.46;
    energyBaseline = 0.022;
  }
}

/**
 * Registers or clears the active fire channel's lightweight AnalyserNode.
 * Called exclusively by MenzilAudioEngine when fire channels are created/destroyed.
 */
export function attachFireAnalyser(
  analyser: AnalyserNode | null,
  channelId: VenueSoundChannelId | null
): void {
  // Ignore stale detach calls from a previously destroyed channel
  if (analyser === null && channelId !== null && fireAnalyserChannelId !== channelId) {
    return;
  }
  fireAnalyser = analyser;
  fireAnalyserChannelId = analyser ? channelId : null;
  if (analyser) {
    const needed = Math.max(64, analyser.fftSize || 128);
    if (!timeDomainBuf || timeDomainBuf.length !== needed) {
      timeDomainBuf = new Uint8Array(new ArrayBuffer(needed));
    }
    energyBaseline = 0.022;
  }
}

export function detachFireAnalyser(analyser: AnalyserNode | null | undefined): void {
  if (!analyser) return;
  if (fireAnalyser === analyser) {
    fireAnalyser = null;
    fireAnalyserChannelId = null;
  }
}

/**
 * Samples live fire crackle/roar transient peak from the attached AnalyserNode.
 * Returns null if analyser is unavailable, silent/suspended, or errors out.
 */
function sampleLiveFireAnalyserPeak(): number | null {
  if (!fireAnalyser || !timeDomainBuf) return null;
  try {
    const ctxState = fireAnalyser.context?.state;
    if (ctxState !== 'running') return null;

    fireAnalyser.getByteTimeDomainData(timeDomainBuf);
    const len = timeDomainBuf.length;
    if (len < 8) return null;

    let sumSq = 0;
    let deltaSum = 0;
    let peakDev = 0;
    let prev = (timeDomainBuf[0] - 128) / 128;

    for (let i = 1; i < len; i++) {
      const s = (timeDomainBuf[i] - 128) / 128;
      sumSq += s * s;
      const d = Math.abs(s - prev);
      deltaSum += d;
      const a = Math.abs(s);
      if (a > peakDev) peakDev = a;
      prev = s;
    }

    const rms = Math.sqrt(sumSq / len);
    const hfCrackle = deltaSum / len;

    // Completely silent buffer (e.g., audio still buffering or suspended) -> fall back safely
    if (rms < 0.0008 && peakDev < 0.0015) {
      return null;
    }

    // Combined crackle + flame roar energy metric
    const combined = rms * 0.52 + hfCrackle * 1.15 + peakDev * 0.28;

    // Track slow running baseline so steady hum settles while real crackles pop cleanly
    energyBaseline += (combined - energyBaseline) * 0.032;
    const base = Math.max(0.012, energyBaseline);

    // Transient ratio above steady hearth bed + gentle absolute loudness contribution
    const transient = Math.max(0, (combined - base * 0.88) / Math.max(0.018, base * 1.15));
    const roar = clamp01(combined * 3.2);
    return clamp01(transient * 0.72 + roar * 0.28);
  } catch {
    return null;
  }
}

/**
 * Organic procedural crackle micro-fluctuation fallback (never rhythmic/periodic,
 * scaled softly by fireLevel) used when AnalyserNode is unavailable or not yet running.
 */
function sampleProceduralFireFallback(t: number, fireLvl: number): number {
  const waveA = Math.sin(t * 3.7 + 0.4) * 0.5 + 0.5;
  const waveB = Math.sin(t * 7.3 + 2.1) * 0.5 + 0.5;
  const waveC = Math.sin(t * 12.9 + 4.7) * 0.5 + 0.5;
  const crackleSpike = Math.pow(waveA * waveB * (0.55 + 0.45 * waveC), 2.4);
  const softBreath = 0.14 * (0.5 + 0.5 * Math.sin(t * 2.1 + 1.2));
  return clamp01((softBreath + crackleSpike * 0.78) * clamp01(fireLvl * 1.15));
}

/**
 * Steps all smoothed audio-visual metrics once per animation frame (deduplicated
 * across multiple callers on the same RAF tick via performance.now()).
 */
export function stepAudioReactivity(dtHintSec?: number): AudioReactivitySnapshot {
  const nowMs =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();

  // Deduplicate if multiple renderers invoke stepAudioReactivity within the same frame (~4ms)
  if (lastStepPerfMs >= 0 && nowMs - lastStepPerfMs < 4) {
    return snapshot;
  }

  let dt =
    typeof dtHintSec === 'number' && Number.isFinite(dtHintSec) && dtHintSec > 0
      ? Math.min(0.05, dtHintSec)
      : lastStepPerfMs >= 0
        ? Math.min(0.05, Math.max(0.004, (nowMs - lastStepPerfMs) / 1000))
        : 0.016;
  lastStepPerfMs = nowMs;

  // Poll reduced-motion preference occasionally (every 4s) to avoid matchMedia overhead
  if (nowMs - reducedMotionPollMs > 4000) {
    reducedMotionPollMs = nowMs;
    cachedReducedMotion = checkReducedMotion();
  }
  snapshot.reducedMotion = cachedReducedMotion;

  const isDocHidden = typeof document !== 'undefined' && document.hidden;
  if (isDocHidden) {
    // Pause AnalyserNode sampling & gently settle fireBurst to 0 while hidden
    snapshot.fireBurst = 0;
    snapshot.fireSurge = 0;
    return snapshot;
  }

  // Clamp dt safely for smooth exponential interpolation
  dt = Math.max(0.001, Math.min(0.05, dt));
  energyClockSec += dt;

  // Smooth Focus <-> Break relaxFactor:
  // - Entering Break (0 -> 1): calm ~3.4s organic settle
  // - Returning to Focus (1 -> 0): responsive ~2.7s awakening
  const targetRelax = effectiveRelaxTarget ? 1 : 0;
  const relaxDelta = targetRelax - snapshot.relaxFactor;
  if (Math.abs(relaxDelta) > 0.0005) {
    const durationSec = targetRelax > 0.5 ? 3.4 : 2.7;
    // Hybrid gentle linear + exponential tail gives an organic ~3.4s / ~2.7s transition
    // with zero abrupt start or infinite slow crawl at the end
    const maxStep = dt / durationSec;
    const easedStep = relaxDelta * (1 - Math.exp(-dt * (targetRelax > 0.5 ? 1.45 : 1.85)));
    const blendedStep =
      Math.abs(easedStep) < maxStep * 0.45
        ? Math.sign(relaxDelta) * Math.min(Math.abs(relaxDelta), maxStep * 0.45)
        : easedStep;
    snapshot.relaxFactor = clamp01(snapshot.relaxFactor + blendedStep);
    if (Math.abs(targetRelax - snapshot.relaxFactor) < 0.002) {
      snapshot.relaxFactor = targetRelax;
    }
  } else {
    snapshot.relaxFactor = targetRelax;
  }
  snapshot.isRelaxTarget = effectiveRelaxTarget;
  snapshot.relaxPreviewActive = relaxPreviewOverride !== null;

  // Smooth channel levels (zero sudden jumps when user drags sliders)
  const levelLerp = 1 - Math.exp(-dt * 4.5);
  snapshot.fireLevel += (targetFire - snapshot.fireLevel) * levelLerp;
  snapshot.rainLevel += (targetRain - snapshot.rainLevel) * levelLerp;
  snapshot.windLevel += (targetWind - snapshot.windLevel) * levelLerp;
  snapshot.waterLevel += (targetWater - snapshot.waterLevel) * levelLerp;
  snapshot.isMuted = targetIsMuted;

  // Smooth wind & fountain multipliers
  const targetWindMul = 0.2 + snapshot.windLevel * 1.1;
  const targetWaterMul = 0.22 + snapshot.waterLevel * 1.03;
  const mulLerp = 1 - Math.exp(-dt * 3.4);
  snapshot.windMul += (targetWindMul - snapshot.windMul) * mulLerp;
  snapshot.waterMul += (targetWaterMul - snapshot.waterMul) * mulLerp;

  // Live fire crackle energy (ONLY for fire venues when unmuted & fire slider > 0.02)
  const isFireVenue =
    snapshot.activeVenue === 'dergah_hucresi' ||
    snapshot.activeVenue === 'magara' ||
    snapshot.activeVenue === 'col_inzivasi';

  let rawBurst = 0;
  if (isFireVenue && !targetIsMuted && snapshot.fireLevel > 0.02) {
    const expectedFireCh = FIRE_CHANNEL_BY_VENUE[snapshot.activeVenue];
    const livePeak =
      fireAnalyserChannelId === expectedFireCh ? sampleLiveFireAnalyserPeak() : null;
    if (livePeak !== null) {
      rawBurst = livePeak * clamp01(snapshot.fireLevel * 1.15);
    } else {
      rawBurst = sampleProceduralFireFallback(energyClockSec, snapshot.fireLevel);
    }
    if (cachedReducedMotion) {
      rawBurst *= 0.25;
    }
  }

  // Fast attack (~0.35 at 60fps), slow natural release (~0.08 at 60fps)
  const frames60 = dt * 60;
  const coeff =
    rawBurst > snapshot.fireBurst
      ? 1 - Math.pow(1 - 0.35, frames60)
      : 1 - Math.pow(1 - 0.08, frames60);
  snapshot.fireBurst = clamp01(snapshot.fireBurst + (rawBurst - snapshot.fireBurst) * coeff);

  // Controlled warm surge (+6% to +18% max amplitude; never white flash; 0 when slider=0 or muted)
  const activeFireScale = clamp01(snapshot.fireLevel * 1.25);
  snapshot.fireSurge = snapshot.fireBurst * 0.175 * activeFireScale;

  // Combined firelight multiplier: serene baseline when slider=0 (~0.58), lively warm glow when raised
  const fireBase = 0.58 + snapshot.fireLevel * 0.46;
  snapshot.fireLightMul = fireBase * (1 + snapshot.fireSurge);

  return snapshot;
}

/**
 * Zero-allocation read of the current smoothed audio-reactivity snapshot.
 */
export function readAudioReactivity(): AudioReactivitySnapshot {
  return snapshot;
}
