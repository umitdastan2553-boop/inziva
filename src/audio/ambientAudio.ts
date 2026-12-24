import {
  ActiveRestPose,
  DEFAULT_MASTER_VOLUME,
  SoundChannelConfig,
  VENUE_SOUND_PACKS,
  VenueSoundChannelId,
  VenueSoundPackId,
  createDefaultAllVenueSoundPacks,
} from '../types/menzil';
import {
  SeamlessBufferLooper,
  getCachedHybridResult,
  getHybridSoundSpec,
  loadHybridAudioBuffer,
  logHybridChannelStart,
} from './hybridAudioLoader';
import {
  readDesertWindSnapshot,
  resetDesertCaravanAudioState,
} from '../engine/desertWindBus';
import { readTreeBreezeSnapshot } from '../engine/treeBreezeBus';
import { notifyCaveDryDrip } from '../engine/caveDripBus';
import {
  attachFireAnalyser,
  detachFireAnalyser,
  readRelaxModeTarget,
  subscribeRelaxModeChange,
} from '../utils/audioReactivity';

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export type AcousticSpace = 'open' | 'cave' | 'indoor';

interface ManagedChannel {
  id: VenueSoundChannelId;
  gain: GainNode;
  /** Temporary Focus <-> Break scene multiplier (NEVER mutates user slider gain or localStorage) */
  moodGain: GainNode;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
  timers: Set<number>;
  intervals: Set<number>;
  disposed: boolean;
  /** True while waiting for real-file probe/decode; ZERO synthetic sources exist while pending */
  pending?: boolean;
  /** Per-channel request token & AbortController for strict race-condition / StrictMode safety */
  requestToken?: number;
  abortController?: AbortController;
  /** Optional extra modulation gain (e.g. gentle wind gust) */
  gustGain?: GainNode;
  /** Active seamless crossfade looper when playing a verified real audio file */
  looper?: SeamlessBufferLooper;
  /** True when this channel is driven by a verified real audio file from public/sounds/ */
  isRealAudio?: boolean;
  /** Optional lifecycle hook notified when active sitting focus starts/pauses/stops */
  onFocusStateChange?: (isFocusRunning: boolean) => void;
  /** Optional lifecycle hook notified when timer pauses/resumes */
  onPauseStateChange?: (isPaused: boolean) => void;
  /** Lightweight side-tapped AnalyserNode for fire channels (dergah_hearth, magara_fire, col_fire) */
  fireAnalyser?: AnalyserNode;
}

/**
 * 100% procedural Web Audio API sound engine organized around strict per-venue
 * "Ready Sound Packs" (Dergâh, Mağara, Ağaç Gölgesi).
 *
 * Guarantees:
 * - Hard Mute: setting a channel (or master) to 0% or muted linearly ramps its GainNode
 *   to exact 0 in 50ms, cancels every setTimeout/setInterval for that channel, and calls
 *   stop() + disconnect() on all continuous AudioScheduledSourceNodes.
 * - Zero Venue Leak: switching venues immediately tears down 100% of the previous venue's
 *   audio graph, filters, delays, and timers before building ONLY the new venue's channels.
 */
export class MenzilAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterWarmth: BiquadFilterNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;

  // Seamless 12-second stereo-decorrelated noise buffers (generated once per AudioContext)
  private pinkBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;

  // Optional local one-shot page-turn sample (/sounds/sayfa-cevirme.*) probed at most once, played 100% dry
  private pageTurnSampleBuffer: AudioBuffer | null = null;
  private pageTurnSampleProbeState: 'idle' | 'loading' | 'ready' | 'missing' = 'idle';

  // Active venue & active channel controllers (STRICTLY isolated to activeVenue)
  private activeVenue: VenueSoundPackId = 'dergah_hucresi';
  private activeChannels = new Map<VenueSoundChannelId, ManagedChannel>();
  private venueGeneration = 0;
  private channelRequestSeq = 0;

  // Master & per-venue channel state
  private masterEnabled = false;
  private masterVolume = DEFAULT_MASTER_VOLUME;
  private venuePacks: Record<VenueSoundPackId, Record<string, SoundChannelConfig>> =
    createDefaultAllVenueSoundPacks();

  // Live scene context for subtle one-shot cues, intermittent ney, and pause-aware channels
  private isActivityRunning = false;
  private isFocusRunning = false;
  private isTimerPaused = false;
  private activePose: ActiveRestPose = 'reading';
  private disposed = false;
  private backgroundSuspended = false;
  private backgroundSuspendTimer: number | null = null;
  private isRelaxMode = readRelaxModeTarget();
  private unsubscribeRelaxMode: (() => void) | null = null;

  constructor() {
    this.unsubscribeRelaxMode = subscribeRelaxModeChange((isRelaxed) => {
      this.setRelaxMode(isRelaxed);
    });
  }

  private getRelaxMoodGainTarget(id: VenueSoundChannelId): number {
    if (!this.isRelaxMode) return 1.0;
    switch (id) {
      case 'dergah_zikir':
        return 0.35;
      case 'agac_fountain':
        return 0.85;
      case 'agac_leaves':
        return 0.70;
      case 'col_wind':
        return 0.64;
      case 'col_ney':
        return 0.82;
      case 'dergah_hearth':
      case 'magara_fire':
      case 'col_fire':
        return 0.82;
      default:
        return 1.0;
    }
  }

  /**
   * Applies a temporary, non-destructive Focus <-> Break gain multiplier (`moodGain`)
   * with a smooth 2.6–3.2s linear ramp. NEVER modifies user slider levels or localStorage.
   */
  public setRelaxMode(isRelaxed: boolean): void {
    this.isRelaxMode = isRelaxed;
    if (this.disposed || !this.ctx) return;
    const now = this.ctx.currentTime;
    const rampSec = isRelaxed ? 3.2 : 2.6;
    for (const handle of this.activeChannels.values()) {
      if (handle.disposed) continue;
      const target = this.getRelaxMoodGainTarget(handle.id);
      try {
        handle.moodGain.gain.cancelScheduledValues(now);
        handle.moodGain.gain.setValueAtTime(handle.moodGain.gain.value, now);
        handle.moodGain.gain.linearRampToValueAtTime(target, now + rampSec);
      } catch {
        handle.moodGain.gain.value = target;
      }
    }
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended' && !this.backgroundSuspended) {
      void ctx.resume().catch(() => {});
    }
    this.syncAudioGraph();
  }

  /**
   * Returns the shared AudioContext (lazily creating & resuming it on user gesture)
   * so dry micro-UI sounds reuse the exact same Web Audio context without leaking contexts.
   */
  public getAudioContext(): AudioContext | null {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended' && !this.backgroundSuspended) {
      void ctx.resume().catch(() => {});
    }
    return ctx;
  }

  /**
   * Smoothly fades out master bus and suspends AudioContext when the app moves
   * to the background (unless the user enabled "Arka planda sesler sürsün").
   */
  public suspendForBackground(): void {
    if (this.disposed) return;
    this.backgroundSuspended = true;
    if (this.backgroundSuspendTimer !== null) {
      window.clearTimeout(this.backgroundSuspendTimer);
      this.backgroundSuspendTimer = null;
    }
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    try {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(0, now + 0.28);
    } catch {
      this.masterGain.gain.value = 0;
    }

    const ctxRef = this.ctx;
    this.backgroundSuspendTimer = window.setTimeout(() => {
      this.backgroundSuspendTimer = null;
      if (this.disposed || !this.backgroundSuspended) return;
      if (ctxRef.state === 'running') {
        void ctxRef.suspend().catch(() => {});
      }
    }, 310);
  }

  /**
   * Resumes AudioContext and smoothly fades ambient sound back in when returning
   * to the foreground.
   */
  public resumeFromBackground(): void {
    if (this.disposed) return;
    const wasSuspended = this.backgroundSuspended;
    this.backgroundSuspended = false;
    if (this.backgroundSuspendTimer !== null) {
      window.clearTimeout(this.backgroundSuspendTimer);
      this.backgroundSuspendTimer = null;
    }
    if (!this.ctx || !this.masterGain) return;

    const finishResume = () => {
      if (this.disposed || this.backgroundSuspended || !this.ctx || !this.masterGain) return;
      const sanctuaryMasterActive =
        this.activeVenue !== 'walking' && this.masterEnabled && this.masterVolume > 0.0001;
      if (!sanctuaryMasterActive) {
        this.syncAudioGraph();
        return;
      }
      const now = this.ctx.currentTime;
      const targetMaster = clamp(this.masterVolume, 0, 1) * 0.85;
      try {
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
        this.masterGain.gain.linearRampToValueAtTime(targetMaster, now + 0.42);
      } catch {
        this.masterGain.gain.value = targetMaster;
      }
      if (wasSuspended) {
        this.syncAudioGraph();
      }
    };

    if (this.ctx.state === 'suspended') {
      void this.ctx
        .resume()
        .then(finishResume)
        .catch(() => {});
    } else if (wasSuspended) {
      finishResume();
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.setupMasterBus(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private setupMasterBus(ctx: AudioContext): void {
    this.createSeamlessNoiseBuffers(ctx, 12);

    const master = ctx.createGain();
    master.gain.value = 0;

    // Gentle analog warmth lowpass so nothing ever sounds sharp or fatiguing
    const warmth = ctx.createBiquadFilter();
    warmth.type = 'lowpass';
    warmth.frequency.value = 4800;
    warmth.Q.value = 0.52;

    // Soft master glue compressor prevents clipping when multiple channels are raised
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.knee.value = 18;
    limiter.ratio.value = 3.0;
    limiter.attack.value = 0.02;
    limiter.release.value = 0.22;

    master.connect(warmth);
    warmth.connect(limiter);
    limiter.connect(ctx.destination);

    this.masterGain = master;
    this.masterWarmth = warmth;
    this.masterLimiter = limiter;
  }

  /**
   * Generates seamless 12-second stereo-decorrelated pink & brown noise buffers
   * with equal-power loop crossfades so loop wraps are completely inaudible.
   */
  private createSeamlessNoiseBuffers(ctx: AudioContext, seconds = 12): void {
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * seconds;
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.6), Math.floor(length * 0.1));

    const pink = ctx.createBuffer(2, length, sampleRate);
    const brown = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const pData = pink.getChannelData(ch);
      const bData = brown.getChannelData(ch);

      const totalGen = length + fadeSamples;
      const pTemp = new Float32Array(totalGen);
      const bTemp = new Float32Array(totalGen);

      let b0 = 0,
        b1 = 0,
        b2 = 0,
        b3 = 0,
        b4 = 0,
        b5 = 0,
        b6 = 0;
      let lastBrown = 0;

      for (let i = 0; i < totalGen; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        pTemp[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.074;
        b6 = white * 0.115926;

        lastBrown = (lastBrown + 0.018 * white) / 1.018;
        bTemp[i] = clamp(lastBrown * 2.75, -0.95, 0.95);
      }

      for (let i = 0; i < length; i++) {
        pData[i] = pTemp[i];
        bData[i] = bTemp[i];
      }

      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        const fadeIn = Math.sin(t * Math.PI * 0.5);
        const fadeOut = Math.cos(t * Math.PI * 0.5);
        pData[i] = pTemp[i] * fadeIn + pTemp[length + i] * fadeOut;
        bData[i] = bTemp[i] * fadeIn + bTemp[length + i] * fadeOut;
      }
    }

    this.pinkBuffer = pink;
    this.brownBuffer = brown;
  }

  // ===========================================================================
  // PUBLIC STATE SYNC API
  // ===========================================================================

  /**
   * Switches active venue and tears down 100% of the previous venue's nodes & timers.
   * When switching to 'walking', all sanctuary channels are completely destroyed.
   */
  public setActiveVenue(venue: VenueSoundPackId): void {
    if (this.activeVenue === venue) return;
    if (this.activeVenue === 'col_inzivasi') {
      resetDesertCaravanAudioState();
    }
    this.teardownAllVenueChannels(0.48);
    this.activeVenue = venue;
    this.syncAudioGraph();
  }

  public updateMixerState(params: {
    venue: VenueSoundPackId;
    masterEnabled: boolean;
    masterVolume: number;
    venuePacks: Record<VenueSoundPackId, Record<string, SoundChannelConfig>>;
  }): void {
    const venueChanged = this.activeVenue !== params.venue;
    if (venueChanged) {
      if (this.activeVenue === 'col_inzivasi') {
        resetDesertCaravanAudioState();
      }
      this.teardownAllVenueChannels(0.48);
      this.activeVenue = params.venue;
    }

    this.masterEnabled = params.masterEnabled;
    this.masterVolume = clamp(params.masterVolume, 0, 1);
    this.venuePacks = params.venuePacks;

    const shouldRunSanctuary =
      this.activeVenue !== 'walking' && this.masterEnabled && this.masterVolume > 0.0001;

    if (shouldRunSanctuary && !this.ctx) {
      this.ensureContext();
    }

    this.syncAudioGraph();
  }

  public setSceneActivity(
    running: boolean,
    pose: ActiveRestPose,
    isFocusRunning = false,
    isTimerPaused = false
  ): void {
    const prevFocus = this.isFocusRunning;
    const prevPaused = this.isTimerPaused;
    this.isActivityRunning = running;
    this.activePose = pose;
    this.isFocusRunning = isFocusRunning;
    this.isTimerPaused = isTimerPaused;

    if (prevFocus !== this.isFocusRunning) {
      for (const handle of this.activeChannels.values()) {
        if (!handle.disposed) {
          handle.onFocusStateChange?.(this.isFocusRunning);
        }
      }
    }

    if (prevPaused !== this.isTimerPaused) {
      for (const handle of this.activeChannels.values()) {
        if (!handle.disposed) {
          handle.onPauseStateChange?.(this.isTimerPaused);
        }
      }
    }
  }

  public updateEnvironment(
    _rainIntensity: number,
    _windStrength: number,
    _sunriseLevel: number,
    _snowIntensity = 0
  ): void {
    // User-selected per-venue sound pack levels remain strictly authoritative
    // so zeroed/muted channels can never be re-energized by weather telemetry.
  }

  public triggerGentleWindGust(durationSec = 2.6): void {
    if (!this.isSanctuaryAudible() || !this.ctx) return;
    const windCh =
      this.activeChannels.get('magara_wind') ??
      this.activeChannels.get('agac_leaves') ??
      this.activeChannels.get('col_wind') ??
      this.activeChannels.get('dergah_window_rain');
    if (!windCh?.gustGain) return;

    const now = this.ctx.currentTime;
    const dur = clamp(durationSec, 1.2, 4.5);
    const g = windCh.gustGain.gain;
    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(1.0, g.value), now);
      g.linearRampToValueAtTime(1.22, now + dur * 0.42);
      g.linearRampToValueAtTime(1.0, now + dur);
    } catch {
      g.value = 1.0;
    }
  }

  private isSanctuaryAudible(): boolean {
    return Boolean(
      !this.disposed &&
        this.activeVenue !== 'walking' &&
        this.masterEnabled &&
        this.masterVolume > 0.0001 &&
        this.ctx &&
        this.masterGain &&
        this.ctx.state === 'running'
    );
  }

  // ===========================================================================
  // HARD-MUTE & ZERO-LEAK CHANNEL LIFECYCLE MANAGER
  // ===========================================================================

  private syncAudioGraph(): void {
    if (this.disposed || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const sanctuaryMasterActive =
      this.activeVenue !== 'walking' && this.masterEnabled && this.masterVolume > 0.0001;

    if (!sanctuaryMasterActive) {
      // HARD MUTE: linearly ramp master to exact 0 in 50ms & destroy all active venue channels/timers
      try {
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
        this.masterGain.gain.linearRampToValueAtTime(0, now + 0.05);
      } catch {
        this.masterGain.gain.value = 0;
      }
      this.teardownAllVenueChannels();
      return;
    }

    if (this.backgroundSuspended) {
      return;
    }

    // Master is active -> ramp master smoothly to target level
    const targetMaster = clamp(this.masterVolume, 0, 1) * 0.85;
    try {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(targetMaster, now + 0.08);
    } catch {
      this.masterGain.gain.value = targetMaster;
    }

    const packMeta = VENUE_SOUND_PACKS[this.activeVenue];
    const allowedIds = new Set<VenueSoundChannelId>(packMeta.channels.map((c) => c.id));
    const packState = this.venuePacks[this.activeVenue] ?? {};

    // 1. Tear down any channel that doesn't belong to the active venue
    for (const [id] of Array.from(this.activeChannels.entries())) {
      if (!allowedIds.has(id)) {
        this.teardownChannel(id);
      }
    }

    // 2. Sync each channel of the active venue
    for (const chMeta of packMeta.channels) {
      const cfg = packState[chMeta.id] ?? { enabled: true, volume: chMeta.defaultVolume };
      const isChannelOn = cfg.enabled && cfg.volume > 0.0001;

      if (!isChannelOn) {
        // HARD MUTE: ramp to exact 0, clear all timers, stop() + disconnect() all sources!
        if (this.activeChannels.has(chMeta.id)) {
          this.teardownChannel(chMeta.id);
        }
        continue;
      }

      const targetGain = clamp(cfg.volume, 0, 1);
      const existing = this.activeChannels.get(chMeta.id);
      if (existing) {
        try {
          existing.gain.gain.cancelScheduledValues(now);
          existing.gain.gain.setValueAtTime(existing.gain.gain.value, now);
          existing.gain.gain.linearRampToValueAtTime(targetGain, now + 0.06);
        } catch {
          existing.gain.gain.value = targetGain;
        }
      } else {
        const created = this.createChannel(chMeta.id, targetGain);
        if (created) {
          this.activeChannels.set(chMeta.id, created);
        }
      }
    }
  }

  private teardownChannel(id: VenueSoundChannelId, fadeOutSec = 0.05): void {
    const handle = this.activeChannels.get(id);
    if (!handle) return;
    this.activeChannels.delete(id);
    this.destroyChannelHandle(handle, fadeOutSec);
  }

  private teardownAllVenueChannels(fadeOutSec = 0.05): void {
    this.venueGeneration += 1;
    for (const handle of Array.from(this.activeChannels.values())) {
      this.destroyChannelHandle(handle, fadeOutSec);
    }
    this.activeChannels.clear();
  }

  private destroyChannelHandle(handle: ManagedChannel, fadeOutSec = 0.05): void {
    if (handle.disposed) return;
    handle.disposed = true;

    if (handle.fireAnalyser) {
      detachFireAnalyser(handle.fireAnalyser);
      handle.fireAnalyser = undefined;
    }

    // 0. Immediately abort any in-flight real-audio probe so stale async callbacks can never fire
    if (handle.abortController) {
      try {
        handle.abortController.abort();
      } catch {
        // Ignore
      }
      handle.abortController = undefined;
    }

    // 1. Immediately cancel every timer & interval so zero future events can trigger
    for (const tid of handle.timers) {
      window.clearTimeout(tid);
    }
    handle.timers.clear();
    for (const iid of handle.intervals) {
      window.clearInterval(iid);
    }
    handle.intervals.clear();

    // 2. Helper to completely stop() and disconnect() every audio source, looper & node
    const disconnectAll = () => {
      if (handle.looper) {
        handle.looper.stop();
        handle.looper = undefined;
      }
      for (const src of handle.sources) {
        try {
          src.stop();
        } catch {
          // Already stopped
        }
        try {
          src.disconnect();
        } catch {
          // Already disconnected
        }
      }
      for (const node of handle.nodes) {
        try {
          node.disconnect();
        } catch {
          // Ignore
        }
      }
      try {
        handle.gain.disconnect();
      } catch {
        // Ignore
      }
      handle.sources.length = 0;
      handle.nodes.length = 0;
    };

    // Pending placeholder has zero active audio sources -> disconnect synchronously with zero delay
    if (handle.pending || this.disposed) {
      disconnectAll();
      return;
    }

    // 3. Smooth linear fade to exact 0 (50ms for hard mute, ~480ms for scene switches, ~320ms for col_ney fade-out)
    const effectiveFade = clamp(
      handle.id === 'col_ney' ? Math.max(fadeOutSec, 0.35) : fadeOutSec,
      0.05,
      1.2
    );
    const ctx = this.ctx;
    if (ctx) {
      const now = ctx.currentTime;
      try {
        handle.gain.gain.cancelScheduledValues(now);
        handle.gain.gain.setValueAtTime(handle.gain.gain.value, now);
        handle.gain.gain.linearRampToValueAtTime(0, now + effectiveFade);
      } catch {
        handle.gain.gain.value = 0;
      }
    }

    if (ctx && ctx.state === 'running') {
      window.setTimeout(disconnectAll, Math.round(effectiveFade * 1000) + 25);
    } else {
      disconnectAll();
    }
  }

  private scheduleOnChannel(handle: ManagedChannel, fn: () => void, delayMs: number): void {
    if (handle.disposed || this.disposed) return;
    const id = window.setTimeout(() => {
      handle.timers.delete(id);
      if (!handle.disposed && !this.disposed && this.ctx && this.ctx.state === 'running') {
        fn();
      }
    }, Math.max(25, Math.round(delayMs)));
    handle.timers.add(id);
  }

  private createManagedBase(
    id: VenueSoundChannelId,
    targetGain: number,
    allowFireAnalyser = true
  ): ManagedChannel | null {
    if (!this.ctx || !this.masterGain) return null;
    const now = this.ctx.currentTime;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(clamp(targetGain, 0, 1), now + 0.14);

    // Separate temporary moodGain node preserves user slider gain 100% untouched
    const moodGain = this.ctx.createGain();
    moodGain.gain.value = this.getRelaxMoodGainTarget(id);
    gain.connect(moodGain);
    moodGain.connect(this.masterGain);

    const nodes: AudioNode[] = [moodGain];
    let fireAnalyser: AnalyserNode | undefined;
    if (
      allowFireAnalyser &&
      (id === 'dergah_hearth' || id === 'magara_fire' || id === 'col_fire')
    ) {
      try {
        const analyser = this.ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.72;
        moodGain.connect(analyser);
        nodes.push(analyser);
        fireAnalyser = analyser;
        attachFireAnalyser(analyser, id);
      } catch {
        // Safe fallback: audioReactivity smoothly falls back to procedural flame energy
      }
    }

    return {
      id,
      gain,
      moodGain,
      sources: [],
      nodes,
      timers: new Set<number>(),
      intervals: new Set<number>(),
      disposed: false,
      fireAnalyser,
    };
  }

  private createLoopSource(
    ctx: AudioContext,
    buffer: AudioBuffer,
    handle: ManagedChannel,
    startOffset?: number
  ): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.start(ctx.currentTime, startOffset ?? randRange(0, 9.5));
    handle.sources.push(src);
    return src;
  }

  private createPanner(ctx: AudioContext, pan: number, dest: AudioNode): AudioNode {
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      p.connect(dest);
      return p;
    }
    return dest;
  }

  // ===========================================================================
  // CHANNEL FACTORY — HYBRID (REAL FILE FIRST, SEAMLESS FALLBACK TO SYNTHETIC)
  // ===========================================================================

  private createChannel(id: VenueSoundChannelId, targetGain: number): ManagedChannel | null {
    if (!this.ctx || !this.pinkBuffer || !this.brownBuffer) return null;

    const cached = getCachedHybridResult(this.ctx, id);

    // 1. Verified real audio file is already decoded in memory -> start real audio immediately
    if (cached?.buffer) {
      const realHandle = this.buildRealAudioChannel(id, targetGain, cached.buffer);
      if (realHandle) {
        logHybridChannelStart(id, true);
      }
      return realHandle;
    }

    // 2. Real file is ALREADY confirmed absent or invalid -> start synthetic fallback immediately
    if (cached && cached.buffer === null) {
      const syntheticHandle = this.buildSyntheticChannel(id, targetGain);
      if (syntheticHandle) {
        logHybridChannelStart(id, false, cached.reason);
      }
      return syntheticHandle;
    }

    // 3. STRICT SINGLE-SOUND RULE: While checking/decoding the real audio file, NEVER start
    //    synthetic oscillators or noise sources. Reserve a silent pending handle and resolve
    //    into EITHER real audio OR synthetic fallback once verified.
    const pendingHandle = this.createManagedBase(id, targetGain, false);
    if (!pendingHandle) return null;
    pendingHandle.pending = true;
    pendingHandle.requestToken = ++this.channelRequestSeq;
    pendingHandle.abortController = new AbortController();

    this.resolvePendingChannel(id, pendingHandle, this.venueGeneration);
    return pendingHandle;
  }

  private buildRealAudioChannel(
    id: VenueSoundChannelId,
    targetGain: number,
    buffer: AudioBuffer
  ): ManagedChannel | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    let destination: AudioNode = handle.gain;
    if (
      id === 'dergah_window_rain' ||
      id === 'magara_wind' ||
      id === 'agac_leaves' ||
      id === 'col_wind'
    ) {
      const gustGain = ctx.createGain();
      gustGain.gain.value = 1.0;
      gustGain.connect(handle.gain);
      handle.gustGain = gustGain;
      handle.nodes.push(gustGain);
      destination = gustGain;
    }

    const spec = getHybridSoundSpec(id);

    // -----------------------------------------------------------------------
    // DERGÂH — UZAKTAN GELEN DOĞU RİTMİ (dogu-ritim.mp3.wav)
    // Heard softly from across the courtyard / behind stone walls:
    // - highpass (~120 Hz) clears muddy sub-bass rumble
    // - lowpass (~940 Hz, low Q) softens sharp highs for natural distance
    // - subtle low-passed early courtyard diffusion (zero feedback, zero touch to Mağara drip!)
    // - pause-aware smooth fade-out/in + silence-trimmed seamless 2.2s crossfade loop
    // -----------------------------------------------------------------------
    if (id === 'dergah_zikir') {
      const pauseGate = ctx.createGain();
      pauseGate.gain.value = this.isTimerPaused ? 0 : 1;
      pauseGate.connect(destination);

      const wallHp = ctx.createBiquadFilter();
      wallHp.type = 'highpass';
      wallHp.frequency.value = 120;
      wallHp.Q.value = 0.7;

      const wallLp = ctx.createBiquadFilter();
      wallLp.type = 'lowpass';
      wallLp.frequency.value = 940;
      wallLp.Q.value = 0.55;

      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.84;

      // Subtle distant courtyard air softness (two short damped reflections, zero feedback loop)
      const airLp = ctx.createBiquadFilter();
      airLp.type = 'lowpass';
      airLp.frequency.value = 620;
      airLp.Q.value = 0.5;

      const delayL = ctx.createDelay(0.25);
      delayL.delayTime.value = 0.056;
      const delayR = ctx.createDelay(0.25);
      delayR.delayTime.value = 0.089;

      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.16;

      const panL = this.createPanner(ctx, -0.35, wetGain);
      const panR = this.createPanner(ctx, 0.35, wetGain);

      wallHp.connect(wallLp);
      wallLp.connect(dryGain);
      dryGain.connect(pauseGate);

      wallLp.connect(airLp);
      airLp.connect(delayL);
      airLp.connect(delayR);
      delayL.connect(panL);
      delayR.connect(panR);
      wetGain.connect(pauseGate);

      handle.nodes.push(pauseGate, wallHp, wallLp, dryGain, airLp, delayL, delayR, wetGain);
      if (panL !== wetGain) handle.nodes.push(panL);
      if (panR !== wetGain) handle.nodes.push(panR);

      handle.onPauseStateChange = (paused: boolean) => {
        if (handle.disposed || this.disposed) return;
        const now = ctx.currentTime;
        const target = paused ? 0 : 1;
        try {
          pauseGate.gain.cancelScheduledValues(now);
          pauseGate.gain.setValueAtTime(pauseGate.gain.value, now);
          pauseGate.gain.linearRampToValueAtTime(target, now + 0.65);
        } catch {
          pauseGate.gain.value = target;
        }
      };

      const looper = new SeamlessBufferLooper(
        ctx,
        buffer,
        wallHp,
        spec.crossfadeSec,
        spec.gainTrim,
        Boolean(spec.trimTrailingSilence)
      );
      looper.start(0.45);
      handle.looper = looper;
      handle.isRealAudio = true;
      return handle;
    }

    // -----------------------------------------------------------------------
    // ÇÖL İNZİVASI — ARALIKLI UZAK NEY (ney-nefes.mp3.wav)
    // - Strictly ONLY in Çöl İnzivası, NEVER continuous loop
    // - Triggers ONLY during active focus every 90–150s at random intervals
    // - Smooth 1.5–2.0s fade-in and fade-out drifting naturally through desert wind
    // - Immediately halts new entries & softly fades out any active phrase when paused/muted
    // -----------------------------------------------------------------------
    if (id === 'col_ney') {
      const airLp = ctx.createBiquadFilter();
      airLp.type = 'lowpass';
      airLp.frequency.value = 2200;
      airLp.Q.value = 0.5;
      airLp.connect(destination);
      handle.nodes.push(airLp);

      let activePhrase: {
        src: AudioBufferSourceNode;
        env: GainNode;
        fadeCleanupId?: number;
      } | null = null;
      let nextScheduleId: number | null = null;

      const clearPendingSchedule = () => {
        if (nextScheduleId !== null) {
          window.clearTimeout(nextScheduleId);
          handle.timers.delete(nextScheduleId);
          nextScheduleId = null;
        }
      };

      const fadeOutActivePhrase = (fadeSec = 1.6) => {
        if (!activePhrase) return;
        const phrase = activePhrase;
        activePhrase = null;

        if (phrase.fadeCleanupId !== undefined) {
          window.clearTimeout(phrase.fadeCleanupId);
          handle.timers.delete(phrase.fadeCleanupId);
        }

        const now = ctx.currentTime;
        const dur = clamp(fadeSec, 0.2, 2.0);
        try {
          phrase.env.gain.cancelScheduledValues(now);
          phrase.env.gain.setValueAtTime(Math.max(0.0001, phrase.env.gain.value), now);
          phrase.env.gain.linearRampToValueAtTime(0.0001, now + dur);
        } catch {
          phrase.env.gain.value = 0.0001;
        }

        const stopAndClean = () => {
          const idx = handle.sources.indexOf(phrase.src);
          if (idx >= 0) handle.sources.splice(idx, 1);
          try {
            phrase.src.onended = null;
            phrase.src.stop();
          } catch {
            // Already stopped
          }
          try {
            phrase.src.disconnect();
            phrase.env.disconnect();
          } catch {
            // Ignore
          }
        };

        if (ctx.state === 'running' && !this.disposed) {
          const tid = window.setTimeout(() => {
            handle.timers.delete(tid);
            stopAndClean();
          }, Math.round(dur * 1000) + 45);
          handle.timers.add(tid);
        } else {
          stopAndClean();
        }
      };

      const scheduleNextNeyBreath = (overrideDelayMs?: number) => {
        clearPendingSchedule();
        if (handle.disposed || this.disposed || !this.isFocusRunning || activePhrase) return;
        const waitMs =
          overrideDelayMs !== undefined ? overrideDelayMs : Math.round(randRange(90000, 150000));
        const tid = window.setTimeout(() => {
          handle.timers.delete(tid);
          nextScheduleId = null;
          if (handle.disposed || this.disposed || !this.isFocusRunning) return;
          if (ctx.state === 'running') {
            playOneNeyPhrase();
          } else {
            scheduleNextNeyBreath(3000);
          }
        }, waitMs);
        handle.timers.add(tid);
        nextScheduleId = tid;
      };

      const playOneNeyPhrase = () => {
        if (handle.disposed || this.disposed || !this.isFocusRunning || activePhrase) return;
        const now = ctx.currentTime + 0.06;
        const clipDur = Math.max(4.0, buffer.duration);
        const fadeIn = Math.min(randRange(1.5, 2.0), clipDur * 0.25);
        const fadeOut = Math.min(randRange(1.5, 2.0), clipDur * 0.28);

        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = false;

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(spec.gainTrim, now + fadeIn);
        env.gain.setValueAtTime(
          spec.gainTrim,
          Math.max(now + fadeIn + 0.05, now + clipDur - fadeOut)
        );
        env.gain.linearRampToValueAtTime(0.0001, now + clipDur);

        src.connect(env);
        env.connect(airLp);
        src.start(now);
        src.stop(now + clipDur + 0.08);
        handle.sources.push(src);

        const phrase = { src, env };
        activePhrase = phrase;

        src.onended = () => {
          if (activePhrase === phrase) {
            activePhrase = null;
          }
          const idx = handle.sources.indexOf(src);
          if (idx >= 0) handle.sources.splice(idx, 1);
          try {
            src.disconnect();
            env.disconnect();
          } catch {
            // Ignore
          }
          if (!handle.disposed && !this.disposed && this.isFocusRunning) {
            scheduleNextNeyBreath();
          }
        };
      };

      handle.onFocusStateChange = (focusRunning: boolean) => {
        if (handle.disposed || this.disposed) return;
        if (focusRunning) {
          if (!activePhrase && nextScheduleId === null) {
            scheduleNextNeyBreath();
          }
        } else {
          clearPendingSchedule();
          fadeOutActivePhrase(1.6);
        }
      };

      // Begin 90–150s intermittent scheduling only if an active focus session is already running
      if (this.isFocusRunning) {
        scheduleNextNeyBreath();
      }
      handle.isRealAudio = true;
      return handle;
    }

    let looperDest: AudioNode = destination;
    if (id === 'agac_leaves') {
      const leafToneLp = ctx.createBiquadFilter();
      leafToneLp.type = 'lowpass';
      leafToneLp.frequency.value = 1850;
      leafToneLp.Q.value = 0.55;

      const leafBreezeGain = ctx.createGain();
      leafBreezeGain.gain.value = 0.72;

      leafToneLp.connect(leafBreezeGain);
      leafBreezeGain.connect(destination);
      handle.nodes.push(leafToneLp, leafBreezeGain);
      looperDest = leafToneLp;

      const syncRealLeafBreeze = () => {
        if (handle.disposed) return;
        const snap = readTreeBreezeSnapshot(0.11);
        const w = clamp(snap.intensity, 0.14, 1.0);
        const gust = clamp(snap.gustFactor, 0, 1);
        const now = ctx.currentTime;
        const tc = 0.22;
        try {
          leafBreezeGain.gain.setTargetAtTime(0.56 + w * 0.52 + gust * 0.12, now, tc);
          leafToneLp.frequency.setTargetAtTime(1180 + w * 2450 + gust * 480, now, tc);
        } catch {
          // Ignore
        }
      };
      syncRealLeafBreeze();
      const intervalId = window.setInterval(syncRealLeafBreeze, 110);
      handle.intervals.add(intervalId);
    }

    const looper = new SeamlessBufferLooper(
      ctx,
      buffer,
      looperDest,
      spec.crossfadeSec,
      spec.gainTrim,
      Boolean(spec.trimTrailingSilence)
    );
    looper.start(0.18);
    handle.looper = looper;
    handle.isRealAudio = true;
    return handle;
  }

  private resolvePendingChannel(
    id: VenueSoundChannelId,
    pendingHandle: ManagedChannel,
    expectedVenueGen: number
  ): void {
    const ctx = this.ctx;
    const token = pendingHandle.requestToken;
    const signal = pendingHandle.abortController?.signal;
    if (!ctx || !token) return;

    void loadHybridAudioBuffer(ctx, id, signal).then((result) => {
      // Strict race-condition / StrictMode / venue-switch / mute cancellation guards
      if (result.aborted || signal?.aborted) return;
      if (this.disposed || this.ctx !== ctx) return;
      if (this.venueGeneration !== expectedVenueGen) return;
      if (pendingHandle.disposed || pendingHandle.requestToken !== token) return;
      if (this.activeChannels.get(id) !== pendingHandle) return;

      if (this.activeVenue === 'walking' || !this.masterEnabled || this.masterVolume <= 0.0001) {
        this.teardownChannel(id);
        return;
      }

      const packMeta = VENUE_SOUND_PACKS[this.activeVenue];
      const chMeta = packMeta?.channels.find((c) => c.id === id);
      if (!chMeta) {
        this.teardownChannel(id);
        return;
      }

      const packState = this.venuePacks[this.activeVenue] ?? {};
      const cfg = packState[id] ?? { enabled: true, volume: chMeta.defaultVolume };
      if (!cfg.enabled || cfg.volume <= 0.0001) {
        this.teardownChannel(id);
        return;
      }

      const liveGain = clamp(cfg.volume, 0, 1);

      if (result.buffer) {
        // Real audio loaded cleanly: start ONLY real audio (zero synthetic nodes ever created)
        const realHandle = this.buildRealAudioChannel(id, liveGain, result.buffer);
        if (!realHandle) {
          this.teardownChannel(id);
          return;
        }
        this.activeChannels.set(id, realHandle);
        this.destroyChannelHandle(pendingHandle);
        logHybridChannelStart(id, true);
      } else {
        // Confirmed missing/unplayable file: ONLY NOW start synthetic fallback
        const syntheticHandle = this.buildSyntheticChannel(id, liveGain);
        if (!syntheticHandle) {
          this.teardownChannel(id);
          return;
        }
        this.activeChannels.set(id, syntheticHandle);
        this.destroyChannelHandle(pendingHandle);
        logHybridChannelStart(id, false, result.reason);
      }
    });
  }

  private buildSyntheticChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    switch (id) {
      // Dergâh Ses Paketi
      case 'dergah_hearth':
        return this.buildHearthFireChannel(id, targetGain, false);
      case 'dergah_zikir':
        // Eski yakın/sentetik zikir tamamen devre dışı: yalnızca dogu-ritim yerel dosyası çalar;
        // dosya bulunamazsa veya yüklenemezse hata vermeden sessizce devam eder.
        return null;
      case 'dergah_window_rain':
        return this.buildWindowRainChannel(id, targetGain);
      case 'dergah_room_wood':
        return this.buildRoomWoodChannel(id, targetGain);

      // Mağara Ses Paketi
      case 'magara_fire':
        return this.buildHearthFireChannel(id, targetGain, true);
      case 'magara_drip':
        return this.buildCaveDripChannel(id, targetGain);
      case 'magara_wind':
        return this.buildMountainWindChannel(id, targetGain);
      case 'magara_birds':
        return this.buildCaveNightBirdsChannel(id, targetGain);
      case 'magara_wildlife':
        return this.buildCaveWildlifeChannel(id, targetGain);

      // Ağaç Gölgesi Ses Paketi
      case 'agac_fountain':
        return this.buildStoneFountainChannel(id, targetGain);
      case 'agac_leaves':
        return this.buildTreeLeavesChannel(id, targetGain);
      case 'agac_birds':
        return this.buildDayBirdsAndDoveChannel(id, targetGain);
      case 'agac_insects':
        return this.buildMeadowInsectsChannel(id, targetGain);

      // Çöl İnzivası Ses Paketi (tamamen çevrimdışı Web Audio)
      case 'col_wind':
        return this.buildDesertWindChannel(id, targetGain);
      case 'col_fire':
        return this.buildDesertCampfireChannel(id, targetGain);
      case 'col_bell':
        return this.buildDistantCaravanBellChannel(id, targetGain);
      case 'col_ney':
        // Yalnızca yerel ney-nefes dosyası çalar; dosya yoksa hata vermeden sessizce devam eder.
        return null;

      default:
        return null;
    }
  }

  // ===========================================================================
  // 1. DERGÂH & MAĞARA — OCAK / KANDİL / MEŞALE & ATEŞ SESİ
  // ===========================================================================
  private buildHearthFireChannel(
    id: VenueSoundChannelId,
    targetGain: number,
    isCaveTorch: boolean
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    // Warm low hearth ember rumble (brown noise, lowpass ~145–155Hz)
    const rumbleSrc = this.createLoopSource(ctx, this.brownBuffer!, handle);
    const rumbleLp = ctx.createBiquadFilter();
    rumbleLp.type = 'lowpass';
    rumbleLp.frequency.value = isCaveTorch ? 148 : 155;
    rumbleLp.Q.value = 0.65;
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = isCaveTorch ? 0.28 : 0.3;

    // Flame licking mid flutter (pink noise, bandpass ~285Hz modulated softly)
    const flameSrc = this.createLoopSource(ctx, this.pinkBuffer!, handle);
    const flameBp = ctx.createBiquadFilter();
    flameBp.type = 'bandpass';
    flameBp.frequency.value = isCaveTorch ? 265 : 285;
    flameBp.Q.value = 1.05;
    const flameGain = ctx.createGain();
    flameGain.gain.value = isCaveTorch ? 0.16 : 0.17;

    // Organic flame flicker LFO
    const flickerLfo = ctx.createOscillator();
    flickerLfo.type = 'sine';
    flickerLfo.frequency.value = isCaveTorch ? 2.6 : 2.9;
    const flickerDepth = ctx.createGain();
    flickerDepth.gain.value = isCaveTorch ? 0.032 : 0.045;
    flickerLfo.connect(flickerDepth);
    flickerDepth.connect(flameGain.gain);
    flickerLfo.start(ctx.currentTime);
    handle.sources.push(flickerLfo);

    // 100% DRY direct routing (ZERO DelayNode / echo / reverb for Mağara fire & embers)
    const fireBus: AudioNode = handle.gain;

    rumbleSrc.connect(rumbleLp);
    rumbleLp.connect(rumbleGain);
    rumbleGain.connect(fireBus);

    flameSrc.connect(flameBp);
    flameBp.connect(flameGain);
    flameGain.connect(fireBus);

    handle.nodes.push(rumbleLp, rumbleGain, flameBp, flameGain, flickerDepth);

    // Slow macro flame breath
    const scheduleBreath = () => {
      if (handle.disposed) return;
      const now = ctx.currentTime;
      const dur = randRange(3.5, 7.5);
      const nextRumble = randRange(isCaveTorch ? 0.28 : 0.24, isCaveTorch ? 0.42 : 0.36);
      const nextFlame = randRange(isCaveTorch ? 0.16 : 0.12, isCaveTorch ? 0.28 : 0.22);
      try {
        rumbleGain.gain.setTargetAtTime(nextRumble, now, dur * 0.35);
        flameGain.gain.setTargetAtTime(nextFlame, now, dur * 0.35);
      } catch {
        // Ignore
      }
      this.scheduleOnChannel(handle, scheduleBreath, dur * 1000);
    };
    this.scheduleOnChannel(handle, scheduleBreath, 1200);

    // Warm, calm, dry wood crackles & soft ember pops
    const scheduleCrackle = () => {
      if (handle.disposed || !this.pinkBuffer) return;
      const burstCount = Math.random() < 0.24 ? 2 : 1;
      const now = ctx.currentTime;
      for (let i = 0; i < burstCount; i++) {
        const t0 = now + i * randRange(0.035, 0.095);
        const src = ctx.createBufferSource();
        src.buffer = this.pinkBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = isCaveTorch ? randRange(1180, 2450) : randRange(1350, 2900);
        bp.Q.value = randRange(1.7, 3.2);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = isCaveTorch ? 2850 : 3400;

        const dur = randRange(0.008, 0.02);
        const env = ctx.createGain();
        const peak = randRange(0.075, 0.185) * (isCaveTorch ? 0.96 : 0.92);
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(peak, t0 + 0.0025);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        const pan = this.createPanner(ctx, isCaveTorch ? randRange(0.05, 0.34) : randRange(-0.22, 0.22), fireBus);
        src.connect(bp);
        bp.connect(lp);
        lp.connect(env);
        env.connect(pan);
        src.start(t0, randRange(0, 10.5), dur + 0.02);
        src.onended = () => {
          try {
            src.disconnect();
            bp.disconnect();
            lp.disconnect();
            env.disconnect();
            if (pan !== fireBus) pan.disconnect();
          } catch {
            // Ignore
          }
        };
      }
      this.scheduleOnChannel(
        handle,
        scheduleCrackle,
        isCaveTorch ? randRange(420, 2250) : randRange(260, 1950)
      );
    };
    this.scheduleOnChannel(handle, scheduleCrackle, randRange(360, 1050));

    return handle;
  }

  // (Eski sentetik Dergâh zikir kanalı kaldırıldı; Dergâh'ta yalnızca uzaktan filtrelenmiş dogu-ritim yerel dosyası kullanılır.)

  // ===========================================================================
  // 3. DERGÂH — CAM ARDINDAN YAĞMUR & GECE RÜZGÂRI
  // ===========================================================================
  private buildWindowRainChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    const gustGain = ctx.createGain();
    gustGain.gain.value = 1.0;
    handle.gustGain = gustGain;

    // Thick stone & glass window acoustic filter (strictly muffled indoor perspective)
    const windowLp = ctx.createBiquadFilter();
    windowLp.type = 'lowpass';
    windowLp.frequency.value = 690;
    windowLp.Q.value = 0.58;

    gustGain.connect(windowLp);
    windowLp.connect(handle.gain);

    // Steady soft exterior rain wash
    const rainSrc = this.createLoopSource(ctx, this.pinkBuffer!, handle);
    const rainHp = ctx.createBiquadFilter();
    rainHp.type = 'highpass';
    rainHp.frequency.value = 210;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.32;

    rainSrc.connect(rainHp);
    rainHp.connect(rainGain);
    rainGain.connect(gustGain);

    // Muffled outside night wind against stone walls
    const windSrc = this.createLoopSource(ctx, this.brownBuffer!, handle);
    const windLp = ctx.createBiquadFilter();
    windLp.type = 'lowpass';
    windLp.frequency.value = 215;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.24;

    windSrc.connect(windLp);
    windLp.connect(windGain);
    windGain.connect(gustGain);

    handle.nodes.push(gustGain, windowLp, rainHp, rainGain, windLp, windGain);

    // Organic rain & night-breeze swells
    const scheduleSwell = () => {
      if (handle.disposed) return;
      const now = ctx.currentTime;
      const dur = randRange(7.5, 16.0);
      try {
        rainGain.gain.setTargetAtTime(randRange(0.24, 0.4), now, dur * 0.35);
        windGain.gain.setTargetAtTime(randRange(0.14, 0.32), now, dur * 0.35);
        windowLp.frequency.setTargetAtTime(randRange(580, 820), now, dur * 0.4);
      } catch {
        // Ignore
      }
      this.scheduleOnChannel(handle, scheduleSwell, dur * 1000);
    };
    this.scheduleOnChannel(handle, scheduleSwell, 2400);

    // Delicate muted raindrop patters on window glass
    const scheduleGlassTap = () => {
      if (handle.disposed || !this.pinkBuffer) return;
      const t0 = ctx.currentTime + 0.02;
      const src = ctx.createBufferSource();
      src.buffer = this.pinkBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = randRange(760, 1280);
      bp.Q.value = 2.8;
      const env = ctx.createGain();
      const dur = randRange(0.015, 0.032);
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(randRange(0.025, 0.055), t0 + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      const pan = this.createPanner(ctx, randRange(-0.5, -0.15), gustGain);
      src.connect(bp);
      bp.connect(env);
      env.connect(pan);
      src.start(t0, randRange(0, 10.5), dur + 0.02);
      src.onended = () => {
        try {
          src.disconnect();
          bp.disconnect();
          env.disconnect();
          if (pan !== gustGain) pan.disconnect();
        } catch {
          // Ignore
        }
      };

      this.scheduleOnChannel(handle, scheduleGlassTap, randRange(320, 1650));
    };
    this.scheduleOnChannel(handle, scheduleGlassTap, randRange(400, 1200));

    return handle;
  }

  // ===========================================================================
  // 4. DERGÂH — HÜCRE SÜKÛNETİ & HAFİF AHŞAP
  // ===========================================================================
  private buildRoomWoodChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    // Very soft warm stone-room stillness air bed
    const roomSrc = this.createLoopSource(ctx, this.brownBuffer!, handle);
    const roomBp = ctx.createBiquadFilter();
    roomBp.type = 'bandpass';
    roomBp.frequency.value = 115;
    roomBp.Q.value = 0.85;
    const roomGain = ctx.createGain();
    roomGain.gain.value = 0.24;

    const airSrc = this.createLoopSource(ctx, this.pinkBuffer!, handle);
    const airLp = ctx.createBiquadFilter();
    airLp.type = 'lowpass';
    airLp.frequency.value = 310;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.09;

    roomSrc.connect(roomBp);
    roomBp.connect(roomGain);
    roomGain.connect(handle.gain);

    airSrc.connect(airLp);
    airLp.connect(airGain);
    airGain.connect(handle.gain);

    handle.nodes.push(roomBp, roomGain, airLp, airGain);

    // Rare, delicate warm timber/walnut settling creaks (14–34s)
    const scheduleWoodCreak = () => {
      if (handle.disposed || !this.pinkBuffer) return;
      const now = ctx.currentTime + 0.03;
      const pulses = 2 + Math.floor(Math.random() * 3);
      const baseFreq = randRange(310, 620);
      const panVal = randRange(-0.45, 0.45);
      const pan = this.createPanner(ctx, panVal, handle.gain);

      let cursor = now;
      for (let i = 0; i < pulses; i++) {
        const src = ctx.createBufferSource();
        src.buffer = this.pinkBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = baseFreq * randRange(0.9, 1.12);
        bp.Q.value = randRange(6.5, 11.0);
        const dur = randRange(0.025, 0.055);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, cursor);
        env.gain.linearRampToValueAtTime(randRange(0.05, 0.11), cursor + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, cursor + dur);

        src.connect(bp);
        bp.connect(env);
        env.connect(pan);
        src.start(cursor, randRange(0, 10.5), dur + 0.02);

        const isLast = i === pulses - 1;
        src.onended = () => {
          try {
            src.disconnect();
            bp.disconnect();
            env.disconnect();
            if (isLast && pan !== handle.gain) pan.disconnect();
          } catch {
            // Ignore
          }
        };
        cursor += dur + randRange(0.02, 0.06);
      }

      this.scheduleOnChannel(handle, scheduleWoodCreak, randRange(14000, 34000));
    };
    this.scheduleOnChannel(handle, scheduleWoodCreak, randRange(5000, 14000));

    return handle;
  }

  // ===========================================================================
  // 5. MAĞARA — KURU, NET VE DOĞAL SU DAMLALARI (YANKISIZ / DRY)
  // ===========================================================================
  private buildCaveDripChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    // 100% DRY direct output — ZERO DelayNode, ZERO feedback, ZERO ConvolverNode/reverb!
    const triggerDryDrip = () => {
      if (handle.disposed || !this.pinkBuffer) return;
      notifyCaveDryDrip();
      const t0 = ctx.currentTime + 0.018;
      // Subtle per-drip pitch & loudness variation for authentic natural drops
      const startF = randRange(740, 1320);
      const endF = startF * randRange(1.24, 1.38);
      const dur = randRange(0.019, 0.032);
      const peak = randRange(0.095, 0.175);

      const pan = this.createPanner(ctx, randRange(0.12, 0.46), handle.gain);

      // Clean, short, dry Minnaert water droplet plop
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(startF, t0);
      osc.frequency.exponentialRampToValueAtTime(endF, t0 + dur);
      const oscEnv = ctx.createGain();
      oscEnv.gain.setValueAtTime(0.0001, t0);
      oscEnv.gain.linearRampToValueAtTime(peak, t0 + 0.0028);
      oscEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.011);

      osc.connect(oscEnv);
      oscEnv.connect(pan);
      osc.start(t0);
      osc.stop(t0 + dur + 0.018);

      // Tiny dry surface contact tick (zero tail/echo)
      const splash = ctx.createBufferSource();
      splash.buffer = this.pinkBuffer;
      const sBp = ctx.createBiquadFilter();
      sBp.type = 'bandpass';
      sBp.frequency.value = randRange(1650, 2450);
      sBp.Q.value = 3.2;
      const sEnv = ctx.createGain();
      sEnv.gain.setValueAtTime(0.0001, t0);
      sEnv.gain.linearRampToValueAtTime(peak * 0.24, t0 + 0.002);
      sEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.018);

      splash.connect(sBp);
      sBp.connect(sEnv);
      sEnv.connect(pan);
      splash.start(t0, randRange(0, 10), 0.025);

      osc.onended = () => {
        try {
          osc.disconnect();
          oscEnv.disconnect();
          splash.disconnect();
          sBp.disconnect();
          sEnv.disconnect();
          if (pan !== handle.gain) pan.disconnect();
        } catch {
          // Ignore
        }
      };
    };

    // Irregular, non-metronomic 3.0–9.0 second natural intervals
    const scheduleNextDrip = () => {
      if (handle.disposed) return;
      triggerDryDrip();
      this.scheduleOnChannel(handle, scheduleNextDrip, randRange(3000, 9000));
    };
    this.scheduleOnChannel(handle, scheduleNextDrip, randRange(2400, 6200));

    return handle;
  }

  // ===========================================================================
  // 6. MAĞARA — DIŞARIDAKİ DAĞ RÜZGÂRI
  // ===========================================================================
  private buildMountainWindChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    const gustGain = ctx.createGain();
    gustGain.gain.value = 1.0;
    handle.gustGain = gustGain;

    const mouthLp = ctx.createBiquadFilter();
    mouthLp.type = 'lowpass';
    mouthLp.frequency.value = 680;
    mouthLp.Q.value = 0.6;

    gustGain.connect(mouthLp);
    mouthLp.connect(handle.gain);

    // Deep muffled mountain air rumble
    const lowSrc = this.createLoopSource(ctx, this.brownBuffer!, handle);
    const lowLp = ctx.createBiquadFilter();
    lowLp.type = 'lowpass';
    lowLp.frequency.value = 210;
    const lowGain = ctx.createGain();
    lowGain.gain.value = 0.34;

    // Cave-mouth gentle hollow wind resonance
    const howlSrc = this.createLoopSource(ctx, this.pinkBuffer!, handle);
    const howlBp = ctx.createBiquadFilter();
    howlBp.type = 'bandpass';
    howlBp.frequency.value = 390;
    howlBp.Q.value = 2.1;
    const howlGain = ctx.createGain();
    howlGain.gain.value = 0.16;

    lowSrc.connect(lowLp);
    lowLp.connect(lowGain);
    lowGain.connect(gustGain);

    howlSrc.connect(howlBp);
    howlBp.connect(howlGain);
    howlGain.connect(gustGain);

    handle.nodes.push(gustGain, mouthLp, lowLp, lowGain, howlBp, howlGain);

    const scheduleGust = () => {
      if (handle.disposed) return;
      const now = ctx.currentTime;
      const dur = randRange(7.0, 16.5);
      const calmDip = Math.random() < 0.25;
      try {
        lowGain.gain.setTargetAtTime(calmDip ? randRange(0.16, 0.24) : randRange(0.28, 0.44), now, dur * 0.35);
        howlGain.gain.setTargetAtTime(calmDip ? randRange(0.06, 0.11) : randRange(0.14, 0.26), now, dur * 0.35);
        howlBp.frequency.setTargetAtTime(randRange(290, 520), now, dur * 0.4);
      } catch {
        // Ignore
      }
      this.scheduleOnChannel(handle, scheduleGust, dur * 1000);
    };
    this.scheduleOnChannel(handle, scheduleGust, 1400);

    return handle;
  }

  // ===========================================================================
  // 7. MAĞARA — DIŞARIDAKİ KARGA & GECE KUŞLARI (12–35 sn doğal aralıklar)
  // ===========================================================================
  private buildCaveNightBirdsChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    // Distant exterior filter + subtle mountain valley echo
    const exteriorLp = ctx.createBiquadFilter();
    exteriorLp.type = 'lowpass';
    exteriorLp.frequency.value = 1850;
    exteriorLp.Q.value = 0.55;

    const bus = ctx.createGain();
    bus.gain.value = 1.0;

    const echo = ctx.createDelay(0.6);
    echo.delayTime.value = 0.32;
    const echoLp = ctx.createBiquadFilter();
    echoLp.type = 'lowpass';
    echoLp.frequency.value = 1150;
    const echoFb = ctx.createGain();
    echoFb.gain.value = 0.26;
    const echoWet = ctx.createGain();
    echoWet.gain.value = 0.34;

    bus.connect(exteriorLp);
    exteriorLp.connect(handle.gain);
    exteriorLp.connect(echo);
    echo.connect(echoLp);
    echoLp.connect(echoFb);
    echoFb.connect(echo);
    echoLp.connect(echoWet);
    echoWet.connect(handle.gain);

    handle.nodes.push(bus, exteriorLp, echo, echoLp, echoFb, echoWet);

    const playDistantCrow = () => {
      if (handle.disposed || !this.pinkBuffer) return;
      const cawCount = Math.random() < 0.55 ? 2 : 3;
      const panVal = randRange(-0.62, 0.62);
      const pan = this.createPanner(ctx, panVal, bus);
      let cursor = ctx.currentTime + 0.04;
      const basePitch = randRange(158, 192);

      for (let i = 0; i < cawCount; i++) {
        const dur = randRange(0.24, 0.36);

        // Raspy vocal core (sawtooth modulated subtly + breathy pink rasp)
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(basePitch * randRange(0.97, 1.04), cursor);
        osc.frequency.exponentialRampToValueAtTime(basePitch * 0.86, cursor + dur);

        // Coarse avian vocal flutter (~34Hz AM)
        const raspLfo = ctx.createOscillator();
        raspLfo.type = 'sine';
        raspLfo.frequency.value = randRange(30, 40);
        const raspDepth = ctx.createGain();
        raspDepth.gain.value = 22;
        raspLfo.connect(raspDepth);
        raspDepth.connect(osc.frequency);

        // Dual crow formant bandpass filters (characteristic distant "gaak")
        const f1 = ctx.createBiquadFilter();
        f1.type = 'bandpass';
        f1.frequency.setValueAtTime(randRange(760, 880), cursor);
        f1.frequency.linearRampToValueAtTime(660, cursor + dur);
        f1.Q.value = 3.4;

        const f2 = ctx.createBiquadFilter();
        f2.type = 'bandpass';
        f2.frequency.setValueAtTime(randRange(1320, 1520), cursor);
        f2.Q.value = 4.2;

        const raspNoise = ctx.createBufferSource();
        raspNoise.buffer = this.pinkBuffer;
        const raspGain = ctx.createGain();
        raspGain.gain.value = 0.25;

        const env = ctx.createGain();
        const peak = randRange(0.09, 0.15) * (i === cawCount - 1 ? 0.85 : 1);
        env.gain.setValueAtTime(0.0001, cursor);
        env.gain.linearRampToValueAtTime(peak, cursor + 0.045);
        env.gain.setValueAtTime(peak * 0.82, cursor + dur * 0.65);
        env.gain.exponentialRampToValueAtTime(0.0001, cursor + dur);

        osc.connect(f1);
        osc.connect(f2);
        raspNoise.connect(raspGain);
        raspGain.connect(f2);
        f1.connect(env);
        f2.connect(env);
        env.connect(pan);

        osc.start(cursor);
        raspLfo.start(cursor);
        raspNoise.start(cursor, randRange(0, 10), dur + 0.04);
        osc.stop(cursor + dur + 0.03);
        raspLfo.stop(cursor + dur + 0.03);

        const isLast = i === cawCount - 1;
        osc.onended = () => {
          try {
            osc.disconnect();
            raspLfo.disconnect();
            raspDepth.disconnect();
            raspNoise.disconnect();
            raspGain.disconnect();
            f1.disconnect();
            f2.disconnect();
            env.disconnect();
            if (isLast && pan !== bus) pan.disconnect();
          } catch {
            // Ignore
          }
        };

        cursor += dur + randRange(0.18, 0.34);
      }
    };

    const playDeepOwlHoot = () => {
      if (handle.disposed || !this.pinkBuffer) return;
      const panVal = randRange(-0.55, 0.55);
      const pan = this.createPanner(ctx, panVal, bus);
      const now = ctx.currentTime + 0.04;
      const baseF = randRange(345, 415);

      // Classic serene two-note nocturnal owl ("huu ... huuuu")
      const notes = [
        { offset: 0, dur: randRange(0.32, 0.42), freq: baseF, droop: 0.96, amp: 0.14 },
        { offset: randRange(0.56, 0.72), dur: randRange(0.75, 1.05), freq: baseF * 0.94, droop: 0.87, amp: 0.16 },
      ];

      notes.forEach((n, idx) => {
        const t0 = now + n.offset;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(n.freq * 0.98, t0);
        osc.frequency.linearRampToValueAtTime(n.freq, t0 + 0.08);
        osc.frequency.exponentialRampToValueAtTime(n.freq * n.droop, t0 + n.dur);

        // Soft breathy air overtone
        const breath = ctx.createBufferSource();
        breath.buffer = this.pinkBuffer!;
        const breathBp = ctx.createBiquadFilter();
        breathBp.type = 'bandpass';
        breathBp.frequency.value = n.freq * 2.0;
        breathBp.Q.value = 8.0;
        const breathGain = ctx.createGain();
        breathGain.gain.value = 0.06;

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(n.amp, t0 + 0.09);
        env.gain.setValueAtTime(n.amp * 0.85, t0 + n.dur * 0.62);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + n.dur);

        osc.connect(env);
        breath.connect(breathBp);
        breathBp.connect(breathGain);
        breathGain.connect(env);
        env.connect(pan);

        osc.start(t0);
        breath.start(t0, randRange(0, 10), n.dur + 0.05);
        osc.stop(t0 + n.dur + 0.04);

        const isLast = idx === notes.length - 1;
        osc.onended = () => {
          try {
            osc.disconnect();
            breath.disconnect();
            breathBp.disconnect();
            breathGain.disconnect();
            env.disconnect();
            if (isLast && pan !== bus) pan.disconnect();
          } catch {
            // Ignore
          }
        };
      });
    };

    const scheduleCall = () => {
      if (handle.disposed) return;
      if (Math.random() < 0.58) {
        playDistantCrow();
      } else {
        playDeepOwlHoot();
      }
      // Natural non-repeating 12–35s intervals as requested
      this.scheduleOnChannel(handle, scheduleCall, randRange(12000, 35000));
    };
    this.scheduleOnChannel(handle, scheduleCall, randRange(3500, 9500));

    return handle;
  }

  // ===========================================================================
  // 8. MAĞARA — DIŞARIDAKİ YABAN HAYATI & GECE BÖCEKLERİ
  // ===========================================================================
  private buildCaveWildlifeChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    // Soft cave-mouth filter keeps night crickets smooth & distant (never piercing)
    const caveMouthLp = ctx.createBiquadFilter();
    caveMouthLp.type = 'lowpass';
    caveMouthLp.frequency.value = 3900;
    caveMouthLp.Q.value = 0.5;
    caveMouthLp.connect(handle.gain);
    handle.nodes.push(caveMouthLp);

    // Distant soft nocturnal cricket phrases
    const scheduleCricket = () => {
      if (handle.disposed) return;
      const now = ctx.currentTime + 0.03;
      const chirps = 2 + Math.floor(Math.random() * 4);
      const baseFreq = randRange(3150, 3750);
      const pan = this.createPanner(ctx, randRange(-0.65, 0.65), caveMouthLp);
      let cursor = now;

      for (let i = 0; i < chirps; i++) {
        const dur = randRange(0.11, 0.18);
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = baseFreq + randRange(-25, 25);

        // Soft rhythmic wing-trill AM (~28Hz)
        const trill = ctx.createOscillator();
        trill.type = 'sine';
        trill.frequency.value = randRange(24, 32);
        const trillGain = ctx.createGain();
        trillGain.gain.value = 0.011;

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, cursor);
        env.gain.linearRampToValueAtTime(0.016, cursor + 0.025);
        env.gain.exponentialRampToValueAtTime(0.0001, cursor + dur);

        trill.connect(trillGain);
        trillGain.connect(env.gain);
        osc.connect(env);
        env.connect(pan);

        osc.start(cursor);
        trill.start(cursor);
        osc.stop(cursor + dur + 0.02);
        trill.stop(cursor + dur + 0.02);

        const isLast = i === chirps - 1;
        osc.onended = () => {
          try {
            osc.disconnect();
            trill.disconnect();
            trillGain.disconnect();
            env.disconnect();
            if (isLast && pan !== caveMouthLp) pan.disconnect();
          } catch {
            // Ignore
          }
        };

        cursor += dur + randRange(0.09, 0.16);
      }

      this.scheduleOnChannel(handle, scheduleCricket, randRange(2200, 6800));
    };
    this.scheduleOnChannel(handle, scheduleCricket, randRange(700, 2200));

    // Rare, non-intrusive far-off valley night atmosphere (distant brush rustle or ultra-far mountain night call)
    const scheduleWilderness = () => {
      if (handle.disposed || !this.pinkBuffer) return;
      const now = ctx.currentTime + 0.05;
      const pan = this.createPanner(ctx, randRange(-0.6, 0.6), caveMouthLp);

      if (Math.random() < 0.55) {
        // Ultra-distant soft night breeze brushing hillside pines/scrub outside the cave
        const src = ctx.createBufferSource();
        src.buffer = this.pinkBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = randRange(420, 740);
        bp.Q.value = 1.4;
        const dur = randRange(1.8, 3.4);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.045, now + dur * 0.45);
        env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        src.connect(bp);
        bp.connect(env);
        env.connect(pan);
        src.start(now, randRange(0, 8), dur + 0.05);
        src.onended = () => {
          try {
            src.disconnect();
            bp.disconnect();
            env.disconnect();
            if (pan !== caveMouthLp) pan.disconnect();
          } catch {
            // Ignore
          }
        };
      } else {
        // Very distant, soft valley night-wildlife atmospheric call (gentle muffled harmonic glide)
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        const f0 = randRange(290, 355);
        const dur = randRange(1.3, 2.2);
        osc.frequency.setValueAtTime(f0 * 0.92, now);
        osc.frequency.linearRampToValueAtTime(f0 * 1.12, now + dur * 0.35);
        osc.frequency.exponentialRampToValueAtTime(f0 * 0.84, now + dur);

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 540;

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.036, now + dur * 0.32);
        env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        osc.connect(lp);
        lp.connect(env);
        env.connect(pan);
        osc.start(now);
        osc.stop(now + dur + 0.05);
        osc.onended = () => {
          try {
            osc.disconnect();
            lp.disconnect();
            env.disconnect();
            if (pan !== caveMouthLp) pan.disconnect();
          } catch {
            // Ignore
          }
        };
      }

      this.scheduleOnChannel(handle, scheduleWilderness, randRange(20000, 46000));
    };
    this.scheduleOnChannel(handle, scheduleWilderness, randRange(9000, 18000));

    return handle;
  }

  // ===========================================================================
  // 9. AĞAÇ GÖLGESİ — ÇEŞMEDEN AKAN SU SESİ
  // Natural village stone-fountain flow into a stone basin: layered bandpass
  // stream + sparkling liquid shimmer + continuous gentle bubbling (fokurtu).
  // ===========================================================================
  private buildStoneFountainChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    const fountainBus = ctx.createGain();
    fountainBus.gain.value = 1.0;

    // Gentle stereo placement & stone-trough warmth
    const troughLp = ctx.createBiquadFilter();
    troughLp.type = 'lowpass';
    troughLp.frequency.value = 3400;
    troughLp.Q.value = 0.55;

    fountainBus.connect(troughLp);
    troughLp.connect(handle.gain);

    // Layer 1: Warm stone-basin water body (brown noise -> lowpass 340Hz)
    const bodySrc = this.createLoopSource(ctx, this.brownBuffer!, handle);
    const bodyLp = ctx.createBiquadFilter();
    bodyLp.type = 'lowpass';
    bodyLp.frequency.value = 330;
    const bodyGain = ctx.createGain();
    bodyGain.gain.value = 0.28;

    // Layer 2: Continuous spout pouring stream (pink noise -> bandpass 740Hz)
    const spoutSrc = this.createLoopSource(ctx, this.pinkBuffer!, handle);
    const spoutBp = ctx.createBiquadFilter();
    spoutBp.type = 'bandpass';
    spoutBp.frequency.value = 740;
    spoutBp.Q.value = 0.9;
    const spoutGain = ctx.createGain();
    spoutGain.gain.value = 0.34;

    // Layer 3: Sparkling water surface ripple (pink noise -> modulated bandpass 1620Hz)
    const shimmerSrc = this.createLoopSource(ctx, this.pinkBuffer!, handle);
    const shimmerBp = ctx.createBiquadFilter();
    shimmerBp.type = 'bandpass';
    shimmerBp.frequency.value = 1620;
    shimmerBp.Q.value = 1.55;
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.value = 0.14;

    // Subtle organic flow-rate LFO on spout & shimmer frequency
    const flowLfo = ctx.createOscillator();
    flowLfo.type = 'sine';
    flowLfo.frequency.value = 0.21;
    const flowDepth = ctx.createGain();
    flowDepth.gain.value = 95;
    flowLfo.connect(flowDepth);
    flowDepth.connect(spoutBp.frequency);
    flowLfo.start(ctx.currentTime);
    handle.sources.push(flowLfo);

    bodySrc.connect(bodyLp);
    bodyLp.connect(bodyGain);
    bodyGain.connect(fountainBus);

    spoutSrc.connect(spoutBp);
    spoutBp.connect(spoutGain);
    spoutGain.connect(fountainBus);

    shimmerSrc.connect(shimmerBp);
    shimmerBp.connect(shimmerGain);
    shimmerGain.connect(fountainBus);

    handle.nodes.push(
      fountainBus,
      troughLp,
      bodyLp,
      bodyGain,
      spoutBp,
      spoutGain,
      shimmerBp,
      shimmerGain,
      flowDepth
    );

    // Layer 4: Continuous soothing water-bubble / fokurtu clusters in the stone basin
    const scheduleBubble = () => {
      if (handle.disposed) return;
      const now = ctx.currentTime + 0.015;
      const cluster = Math.random() < 0.35 ? 2 : 1;

      for (let i = 0; i < cluster; i++) {
        const t0 = now + i * randRange(0.03, 0.075);
        const startF = randRange(480, 1180);
        const endF = startF * randRange(1.22, 1.48);
        const dur = randRange(0.022, 0.048);

        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(startF, t0);
        osc.frequency.exponentialRampToValueAtTime(endF, t0 + dur);

        const env = ctx.createGain();
        const peak = randRange(0.016, 0.042);
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(peak, t0 + 0.005);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        const pan = this.createPanner(ctx, randRange(-0.24, 0.16), fountainBus);
        osc.connect(env);
        env.connect(pan);
        osc.start(t0);
        osc.stop(t0 + dur + 0.015);
        osc.onended = () => {
          try {
            osc.disconnect();
            env.disconnect();
            if (pan !== fountainBus) pan.disconnect();
          } catch {
            // Ignore
          }
        };
      }

      this.scheduleOnChannel(handle, scheduleBubble, randRange(85, 280));
    };
    this.scheduleOnChannel(handle, scheduleBubble, 120);

    return handle;
  }

  // ===========================================================================
  // 10. AĞAÇ GÖLGESİ — YAPRAK HIŞIRTISI & ESİNTİ
  // ===========================================================================
  private buildTreeLeavesChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    const gustGain = ctx.createGain();
    gustGain.gain.value = 1.0;
    handle.gustGain = gustGain;
    gustGain.connect(handle.gain);

    // Gentle hillside breeze undercurrent
    const breezeSrc = this.createLoopSource(ctx, this.brownBuffer!, handle);
    const breezeLp = ctx.createBiquadFilter();
    breezeLp.type = 'lowpass';
    breezeLp.frequency.value = 250;
    const breezeGain = ctx.createGain();
    breezeGain.gain.value = 0.22;

    // Soft plane-tree leafy rustle (two smooth complementary foliage bands)
    const leafSrcA = this.createLoopSource(ctx, this.pinkBuffer!, handle);
    const leafBpA = ctx.createBiquadFilter();
    leafBpA.type = 'bandpass';
    leafBpA.frequency.value = 960;
    leafBpA.Q.value = 0.95;
    const leafGainA = ctx.createGain();
    leafGainA.gain.value = 0.18;

    const leafSrcB = this.createLoopSource(ctx, this.pinkBuffer!, handle);
    const leafBpB = ctx.createBiquadFilter();
    leafBpB.type = 'bandpass';
    leafBpB.frequency.value = 2150;
    leafBpB.Q.value = 1.25;
    const leafGainB = ctx.createGain();
    leafGainB.gain.value = 0.09;

    breezeSrc.connect(breezeLp);
    breezeLp.connect(breezeGain);
    breezeGain.connect(gustGain);

    leafSrcA.connect(leafBpA);
    leafBpA.connect(leafGainA);
    leafGainA.connect(gustGain);

    leafSrcB.connect(leafBpB);
    leafBpB.connect(leafGainB);
    leafGainB.connect(gustGain);

    handle.nodes.push(
      gustGain,
      breezeLp,
      breezeGain,
      leafBpA,
      leafGainA,
      leafBpB,
      leafGainB
    );

    // Lock-step modulation synced to the shared 7–13s Ağaç Gölgesi breeze engine (0.28 -> 1.0 -> 0.28)
    const syncTreeBreezeFromBus = () => {
      if (handle.disposed) return;
      const snap = readTreeBreezeSnapshot(0.11);
      const w = clamp(snap.intensity, 0.14, 1.0);
      const gust = clamp(snap.gustFactor, 0, 1);
      const now = ctx.currentTime;
      const tc = 0.22;

      // Soft natural rustling swell & bright leaf-shimmer lift matching overhead branch sway
      const targetBreezeGain = 0.11 + w * 0.22;
      const targetBreezeFreq = 185 + w * 135;
      const targetLeafGainA = 0.088 + w * 0.22 + gust * 0.045;
      const targetLeafFreqA = 780 + w * 460 + gust * 130;
      const targetLeafGainB = 0.028 + w * 0.095 + gust * 0.055;
      const targetLeafFreqB = 1820 + w * 880 + gust * 260;

      try {
        breezeGain.gain.setTargetAtTime(targetBreezeGain, now, tc);
        breezeLp.frequency.setTargetAtTime(targetBreezeFreq, now, tc);
        leafGainA.gain.setTargetAtTime(targetLeafGainA, now, tc);
        leafBpA.frequency.setTargetAtTime(targetLeafFreqA, now, tc);
        leafGainB.gain.setTargetAtTime(targetLeafGainB, now, tc);
        leafBpB.frequency.setTargetAtTime(targetLeafFreqB, now, tc);
      } catch {
        // Ignore
      }
    };

    syncTreeBreezeFromBus();
    const intervalId = window.setInterval(syncTreeBreezeFromBus, 110);
    handle.intervals.add(intervalId);

    return handle;
  }

  // ===========================================================================
  // 11. AĞAÇ GÖLGESİ — KUŞ CIVILTILARI & KUMRU
  // ===========================================================================
  private buildDayBirdsAndDoveChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    const airLp = ctx.createBiquadFilter();
    airLp.type = 'lowpass';
    airLp.frequency.value = 3400;
    airLp.Q.value = 0.5;
    airLp.connect(handle.gain);
    handle.nodes.push(airLp);

    const playSongbird = () => {
      if (handle.disposed) return;
      const pan = this.createPanner(ctx, randRange(-0.68, 0.68), airLp);
      const notes = 2 + Math.floor(Math.random() * 3);
      const baseF = randRange(2150, 3050);
      let cursor = ctx.currentTime + 0.04;

      for (let i = 0; i < notes; i++) {
        const dur = randRange(0.09, 0.17);
        const startF = baseF * randRange(0.92, 1.1);
        const endF = startF * (i % 2 === 0 ? randRange(1.12, 1.24) : randRange(0.78, 0.88));

        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(startF, cursor);
        osc.frequency.exponentialRampToValueAtTime(endF, cursor + dur);

        const env = ctx.createGain();
        const peak = randRange(0.032, 0.062);
        env.gain.setValueAtTime(0.0001, cursor);
        env.gain.linearRampToValueAtTime(peak, cursor + dur * 0.28);
        env.gain.exponentialRampToValueAtTime(0.0001, cursor + dur);

        osc.connect(env);
        env.connect(pan);
        osc.start(cursor);
        osc.stop(cursor + dur + 0.02);

        const isLast = i === notes - 1;
        osc.onended = () => {
          try {
            osc.disconnect();
            env.disconnect();
            if (isLast && pan !== airLp) pan.disconnect();
          } catch {
            // Ignore
          }
        };

        cursor += dur + randRange(0.055, 0.13);
      }
    };

    // Peaceful distant Anatolian turtledove / kumru ("gu - gûû - guk")
    const playKumruCoo = () => {
      if (handle.disposed) return;
      const pan = this.createPanner(ctx, randRange(-0.58, 0.58), airLp);
      const now = ctx.currentTime + 0.04;
      const baseF = randRange(445, 505);

      const syllables = [
        { offset: 0.0, dur: 0.22, fStart: baseF * 0.96, fEnd: baseF * 1.02, amp: 0.065 },
        { offset: 0.30, dur: 0.52, fStart: baseF * 1.03, fEnd: baseF * 0.94, amp: 0.088 },
        { offset: 0.92, dur: 0.18, fStart: baseF * 0.94, fEnd: baseF * 0.88, amp: 0.055 },
      ];

      syllables.forEach((s, idx) => {
        const t0 = now + s.offset;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(s.fStart, t0);
        osc.frequency.exponentialRampToValueAtTime(s.fEnd, t0 + s.dur);

        // Soft dove throat purr vibrato (~20Hz)
        const purr = ctx.createOscillator();
        purr.type = 'sine';
        purr.frequency.value = 19.5;
        const purrDepth = ctx.createGain();
        purrDepth.gain.value = 6.5;
        purr.connect(purrDepth);
        purrDepth.connect(osc.frequency);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(s.amp, t0 + 0.05);
        env.gain.setValueAtTime(s.amp * 0.82, t0 + s.dur * 0.65);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + s.dur);

        osc.connect(env);
        env.connect(pan);
        osc.start(t0);
        purr.start(t0);
        osc.stop(t0 + s.dur + 0.025);
        purr.stop(t0 + s.dur + 0.025);

        const isLast = idx === syllables.length - 1;
        osc.onended = () => {
          try {
            osc.disconnect();
            purr.disconnect();
            purrDepth.disconnect();
            env.disconnect();
            if (isLast && pan !== airLp) pan.disconnect();
          } catch {
            // Ignore
          }
        };
      });
    };

    const scheduleNextBird = () => {
      if (handle.disposed) return;
      if (Math.random() < 0.34) {
        playKumruCoo();
      } else {
        playSongbird();
      }
      this.scheduleOnChannel(handle, scheduleNextBird, randRange(4200, 14500));
    };
    this.scheduleOnChannel(handle, scheduleNextBird, randRange(1200, 3800));

    return handle;
  }

  // ===========================================================================
  // 12. AĞAÇ GÖLGESİ — KIR BÖCEKLERİ & ÖĞLE SÜKÛNETİ
  // ===========================================================================
  private buildMeadowInsectsChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    // Warm sunlit noon stillness air
    const airSrc = this.createLoopSource(ctx, this.pinkBuffer!, handle);
    const airBp = ctx.createBiquadFilter();
    airBp.type = 'bandpass';
    airBp.frequency.value = 2650;
    airBp.Q.value = 1.4;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.055;

    airSrc.connect(airBp);
    airBp.connect(airGain);
    airGain.connect(handle.gain);
    handle.nodes.push(airBp, airGain);

    // Gentle distant afternoon field cicada / cricket pulses
    const schedulePulse = () => {
      if (handle.disposed) return;
      const now = ctx.currentTime + 0.03;
      const pan = this.createPanner(ctx, randRange(-0.62, 0.62), handle.gain);
      const dur = randRange(0.65, 1.45);
      const freq = randRange(3600, 4250);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;

      const am = ctx.createOscillator();
      am.type = 'sine';
      am.frequency.value = randRange(22, 30);
      const amDepth = ctx.createGain();
      amDepth.gain.value = 0.008;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.015, now + dur * 0.25);
      env.gain.setValueAtTime(0.013, now + dur * 0.72);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      am.connect(amDepth);
      amDepth.connect(env.gain);
      osc.connect(env);
      env.connect(pan);

      osc.start(now);
      am.start(now);
      osc.stop(now + dur + 0.03);
      am.stop(now + dur + 0.03);

      osc.onended = () => {
        try {
          osc.disconnect();
          am.disconnect();
          amDepth.disconnect();
          env.disconnect();
          if (pan !== handle.gain) pan.disconnect();
        } catch {
          // Ignore
        }
      };

      this.scheduleOnChannel(handle, schedulePulse, randRange(2800, 8200));
    };
    this.scheduleOnChannel(handle, schedulePulse, randRange(900, 2800));

    return handle;
  }

  // ===========================================================================
  // 14. ÇÖL İNZİVASI — ORTAK RÜZGÂR MOTORUNA TAM SENKRON ÇÖL ESİNTİSİ
  // Warm, silky, low-frequency desert air whose filter frequency, soft volume,
  // and right-to-left stereo sweep rise and fall in exact lockstep with the
  // shared 10–15s `windIntensity` (0 -> 1 -> 0) visual breeze curve.
  // ===========================================================================
  private buildDesertWindChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    const gustGain = ctx.createGain();
    gustGain.gain.value = 1.0;
    handle.gustGain = gustGain;

    // Warm desert air ceiling filter (opens softly as right-to-left gust peaks)
    const masterLp = ctx.createBiquadFilter();
    masterLp.type = 'lowpass';
    masterLp.frequency.value = 680;
    masterLp.Q.value = 0.55;

    gustGain.connect(masterLp);
    masterLp.connect(handle.gain);

    // Layer 1: Deep open-dune low-frequency air bed (brown noise)
    const duneSrc = this.createLoopSource(ctx, this.brownBuffer!, handle);
    const duneLp = ctx.createBiquadFilter();
    duneLp.type = 'lowpass';
    duneLp.frequency.value = 138;
    duneLp.Q.value = 0.65;
    const duneGain = ctx.createGain();
    duneGain.gain.value = 0.21;

    duneSrc.connect(duneLp);
    duneLp.connect(duneGain);
    duneGain.connect(gustGain);

    // Layer 2: Soft whisper of warm breeze gliding right-to-left over dry sand
    const sandSrc = this.createLoopSource(ctx, this.pinkBuffer!, handle);
    const sandBp = ctx.createBiquadFilter();
    sandBp.type = 'bandpass';
    sandBp.frequency.value = 290;
    sandBp.Q.value = 0.78;
    const sandGain = ctx.createGain();
    sandGain.gain.value = 0.068;

    const sandPan =
      typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (sandPan) {
      sandPan.pan.value = 0.14;
      sandSrc.connect(sandBp);
      sandBp.connect(sandGain);
      sandGain.connect(sandPan);
      sandPan.connect(gustGain);
      handle.nodes.push(sandPan);
    } else {
      sandSrc.connect(sandBp);
      sandBp.connect(sandGain);
      sandGain.connect(gustGain);
    }

    handle.nodes.push(gustGain, masterLp, duneLp, duneGain, sandBp, sandGain);

    // Lock-step modulation synced to the shared 8–14s desert wind bus (0.25 -> 1.0 -> 0.25)
    const syncDesertWindFromBus = () => {
      if (handle.disposed) return;
      const snap = readDesertWindSnapshot(0.11);
      const w = clamp(snap.intensity, 0.15, 1.0);
      const gust = clamp(snap.gustFactor, 0, 1);
      const now = ctx.currentTime;
      const tc = 0.20;

      // Expressive yet velvety desert breeze swell matching visual sand streams & smoke bend
      const targetDuneGain = 0.16 + w * 0.34;
      const targetDuneFreq = 124 + w * 74;
      const targetSandGain = 0.048 + w * 0.21 + gust * 0.055;
      const targetSandFreq = 260 + w * 320 + gust * 65;
      const targetMasterFreq = 600 + w * 540;

      try {
        duneGain.gain.setTargetAtTime(targetDuneGain, now, tc);
        duneLp.frequency.setTargetAtTime(targetDuneFreq, now, tc);
        sandGain.gain.setTargetAtTime(targetSandGain, now, tc);
        sandBp.frequency.setTargetAtTime(targetSandFreq, now, tc);
        masterLp.frequency.setTargetAtTime(targetMasterFreq, now, tc);
        if (sandPan) {
          // Audible right (+0.30) to left (-0.30) desert gust sweep synced to sand streams
          const targetPan = snap.gustActive ? 0.30 - snap.gustProgress * 0.60 : 0.10;
          sandPan.pan.setTargetAtTime(targetPan, now, 0.26);
        }
      } catch {
        // Ignore
      }
    };

    syncDesertWindFromBus();
    const intervalId = window.setInterval(syncDesertWindFromBus, 110);
    handle.intervals.add(intervalId);

    return handle;
  }

  // ===========================================================================
  // 15. ÇÖL İNZİVASI — SAKİN AÇIK HAVA KAMP ATEŞİ ÇITIRTISI
  // Calm, dry open-air woodfire with warm embers and gentle wood crackles,
  // positioned subtly toward the left-center campfire in the desert clearing.
  // ===========================================================================
  private buildDesertCampfireChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    // Subtle stereo placement toward the campfire on the left-center of the scene
    const fireBus = this.createPanner(ctx, -0.22, handle.gain);
    if (fireBus !== handle.gain) {
      handle.nodes.push(fireBus);
    }

    // Warm open-air glowing ember bed (softer & drier than indoor hearth)
    const emberSrc = this.createLoopSource(ctx, this.brownBuffer!, handle);
    const emberLp = ctx.createBiquadFilter();
    emberLp.type = 'lowpass';
    emberLp.frequency.value = 150;
    emberLp.Q.value = 0.65;
    const emberGain = ctx.createGain();
    emberGain.gain.value = 0.24;

    // Gentle flame flutter in desert breeze
    const flameSrc = this.createLoopSource(ctx, this.pinkBuffer!, handle);
    const flameBp = ctx.createBiquadFilter();
    flameBp.type = 'bandpass';
    flameBp.frequency.value = 305;
    flameBp.Q.value = 1.05;
    const flameGain = ctx.createGain();
    flameGain.gain.value = 0.145;

    const flickerLfo = ctx.createOscillator();
    flickerLfo.type = 'sine';
    flickerLfo.frequency.value = 2.65;
    const flickerDepth = ctx.createGain();
    flickerDepth.gain.value = 0.036;
    flickerLfo.connect(flickerDepth);
    flickerDepth.connect(flameGain.gain);
    flickerLfo.start(ctx.currentTime);
    handle.sources.push(flickerLfo);

    emberSrc.connect(emberLp);
    emberLp.connect(emberGain);
    emberGain.connect(fireBus);

    flameSrc.connect(flameBp);
    flameBp.connect(flameGain);
    flameGain.connect(fireBus);

    handle.nodes.push(emberLp, emberGain, flameBp, flameGain, flickerDepth);

    // Slow natural campfire breath
    const scheduleCampfireBreath = () => {
      if (handle.disposed) return;
      const now = ctx.currentTime;
      const dur = randRange(4.0, 8.2);
      try {
        emberGain.gain.setTargetAtTime(randRange(0.19, 0.3), now, dur * 0.36);
        flameGain.gain.setTargetAtTime(randRange(0.11, 0.19), now, dur * 0.36);
      } catch {
        // Ignore
      }
      this.scheduleOnChannel(handle, scheduleCampfireBreath, dur * 1000);
    };
    this.scheduleOnChannel(handle, scheduleCampfireBreath, 1300);

    // Calm dry-wood crackles (delicate, natural, never startling)
    const scheduleDesertCrackle = () => {
      if (handle.disposed || !this.pinkBuffer) return;
      const burstCount = Math.random() < 0.24 ? 2 : 1;
      const now = ctx.currentTime;
      for (let i = 0; i < burstCount; i++) {
        const t0 = now + i * randRange(0.032, 0.095);
        const src = ctx.createBufferSource();
        src.buffer = this.pinkBuffer;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = randRange(1450, 2850);
        bp.Q.value = randRange(1.9, 3.5);

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 3300;

        const dur = randRange(0.008, 0.02);
        const env = ctx.createGain();
        const peak = randRange(0.065, 0.17);
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(peak, t0 + 0.0022);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        const pan = this.createPanner(ctx, randRange(-0.34, -0.08), handle.gain);
        src.connect(bp);
        bp.connect(lp);
        lp.connect(env);
        env.connect(pan);
        src.start(t0, randRange(0, 10.5), dur + 0.02);
        src.onended = () => {
          try {
            src.disconnect();
            bp.disconnect();
            lp.disconnect();
            env.disconnect();
            if (pan !== handle.gain) pan.disconnect();
          } catch {
            // Ignore
          }
        };
      }
      this.scheduleOnChannel(handle, scheduleDesertCrackle, randRange(320, 1850));
    };
    this.scheduleOnChannel(handle, scheduleDesertCrackle, randRange(360, 950));

    return handle;
  }

  // ===========================================================================
  // 16. ÇÖL İNZİVASI — ÇOK SEYREK UZAK KERVAN ÇINGIRAĞI
  // Distant, warm bronze caravan bell softened by desert air & open distance.
  // Rings very sparsely (16–30s) with gentle swaying camel-stride cadence.
  // ===========================================================================
  private buildDistantCaravanBellChannel(
    id: VenueSoundChannelId,
    targetGain: number
  ): ManagedChannel | null {
    const ctx = this.ctx!;
    const handle = this.createManagedBase(id, targetGain);
    if (!handle) return null;

    // Distance air-absorption filter + soft desert horizon echo
    const bellBus = ctx.createGain();
    bellBus.gain.value = 1.0;

    const airLp = ctx.createBiquadFilter();
    airLp.type = 'lowpass';
    airLp.frequency.value = 1080;
    airLp.Q.value = 0.55;

    const airEcho = ctx.createDelay(0.6);
    airEcho.delayTime.value = 0.26;
    const airEchoLp = ctx.createBiquadFilter();
    airEchoLp.type = 'lowpass';
    airEchoLp.frequency.value = 720;
    const airEchoGain = ctx.createGain();
    airEchoGain.gain.value = 0.18;

    bellBus.connect(airLp);
    airLp.connect(handle.gain);
    airLp.connect(airEcho);
    airEcho.connect(airEchoLp);
    airEchoLp.connect(airEchoGain);
    airEchoGain.connect(handle.gain);

    handle.nodes.push(bellBus, airLp, airEcho, airEchoLp, airEchoGain);

    const playSingleDistantBell = (t0: number, baseFreq: number, amp: number, panPos: number) => {
      if (handle.disposed) return;
      const pan = this.createPanner(ctx, panPos, bellBus);

      // Soft warm bronze bell partials (non-harsh, distant atmospheric decay)
      const partials = [
        { ratio: 1.0, weight: 0.72, decay: randRange(1.55, 2.25) },
        { ratio: 2.012, weight: 0.22, decay: randRange(0.95, 1.4) },
        { ratio: 2.94, weight: 0.08, decay: randRange(0.55, 0.85) },
      ];

      for (const p of partials) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq * p.ratio, t0);
        // Subtle pitch settle of a distant swaying bell
        osc.frequency.exponentialRampToValueAtTime(baseFreq * p.ratio * 0.996, t0 + p.decay);

        const env = ctx.createGain();
        const peak = Math.max(0.0002, amp * p.weight);
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(peak, t0 + 0.018);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + p.decay);

        osc.connect(env);
        env.connect(pan);
        osc.start(t0);
        osc.stop(t0 + p.decay + 0.04);
        osc.onended = () => {
          try {
            osc.disconnect();
            env.disconnect();
            if (p === partials[0] && pan !== bellBus) {
              pan.disconnect();
            }
          } catch {
            // Ignore
          }
        };
      }
    };

    const scheduleCaravanChime = () => {
      if (handle.disposed) return;
      const snap = readDesertWindSnapshot(0);

      // Prefer ringing softly when the caravan is actually walking on the horizon;
      // if resting/kneeling or paused, wait quietly and check again soon.
      if (!snap.caravanWalking) {
        this.scheduleOnChannel(handle, scheduleCaravanChime, randRange(7000, 13000));
        return;
      }

      const now = ctx.currentTime + 0.05;
      // Stereo position subtly follows the caravan's live position across the horizon
      const panPos = clamp((snap.caravanLeadNX - 0.5) * 0.85 + randRange(-0.08, 0.08), -0.48, 0.48);
      const baseFreq = randRange(485, 560);
      // Faintly carried on the desert breeze (slightly clearer during a breeze swell)
      const windCarry = 0.78 + snap.intensity * 0.32;
      const baseAmp = randRange(0.017, 0.028) * windCarry;

      // 1 or 2 very soft distant camel-stride sways
      playSingleDistantBell(now, baseFreq, baseAmp, panPos);
      if (Math.random() < 0.55) {
        const strideGap = randRange(0.95, 1.48);
        playSingleDistantBell(
          now + strideGap,
          baseFreq * randRange(0.985, 1.015),
          baseAmp * randRange(0.62, 0.84),
          clamp(panPos + randRange(-0.06, 0.06), -0.5, 0.5)
        );
      }

      // Very rare, contemplative desert horizon interval (45–90 seconds)
      this.scheduleOnChannel(handle, scheduleCaravanChime, randRange(45000, 90000));
    };

    // First subtle distant bell after ~14–24s (only plays if caravan is walking)
    this.scheduleOnChannel(handle, scheduleCaravanChime, randRange(14000, 24000));

    return handle;
  }

  // (Çöl İnzivası aralıklı uzak ney yalnızca yerel ney-nefes dosyasıyla çalışır; dosya yoksa sessizce devam eder.)

  // ===========================================================================
  // INTERACTIVE ONE-SHOT SCENE CUES (STRICTLY HONOR MASTER MUTE & 0% VOLUME)
  // ===========================================================================

  public playFootstep(_side: 'left' | 'right'): void {
    // Walking footsteps are synthesized by WalkingAudioEngine in Yürüyüş mode
  }

  public playStaffTap(): void {
    // Walking staff taps are synthesized by WalkingAudioEngine in Yürüyüş mode
  }

  public playTesbihBead(): void {
    if (!this.isSanctuaryAudible() || !this.pinkBuffer) return;
    if (!this.isActivityRunning || this.activePose !== 'tesbih') return;
    const ctx = this.ctx!;
    const dest = this.masterGain!;
    const t0 = ctx.currentTime + randRange(0.01, 0.03);

    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = randRange(1250, 1650);
    bp.Q.value = 4.2;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(0.048, t0 + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.028);

    src.connect(bp);
    bp.connect(env);
    env.connect(dest);
    src.start(t0, randRange(0, 10), 0.04);
    src.onended = () => {
      try {
        src.disconnect();
        bp.disconnect();
        env.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  public playWaterClockDrip(fillRatio = 0.5): void {
    if (!this.isSanctuaryAudible() || !this.pinkBuffer) return;
    if (!this.activeChannels.has('magara_drip')) return;
    const dripCh = this.activeChannels.get('magara_drip')!;
    const ctx = this.ctx!;
    const t0 = ctx.currentTime + 0.008;
    const fill = clamp(fillRatio, 0, 1);

    // 100% dry, crisp, short water droplet plop synced directly to the stalactite visual impact
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const startFreq = 760 + fill * 200 + randRange(-45, 45);
    const dur = randRange(0.02, 0.03);
    osc.frequency.setValueAtTime(startFreq, t0);
    osc.frequency.exponentialRampToValueAtTime(startFreq * randRange(1.25, 1.38), t0 + dur);

    const peak = randRange(0.055, 0.095);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peak, t0 + 0.0025);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.01);

    const pan = this.createPanner(ctx, 0.34, dripCh.gain);
    osc.connect(env);
    env.connect(pan);
    osc.start(t0);
    osc.stop(t0 + dur + 0.016);

    // Subtle dry micro water-surface contact tap
    const splash = ctx.createBufferSource();
    splash.buffer = this.pinkBuffer;
    const sBp = ctx.createBiquadFilter();
    sBp.type = 'bandpass';
    sBp.frequency.value = randRange(1700, 2350);
    sBp.Q.value = 3.1;
    const sEnv = ctx.createGain();
    sEnv.gain.setValueAtTime(0.0001, t0);
    sEnv.gain.linearRampToValueAtTime(peak * 0.26, t0 + 0.002);
    sEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.016);

    splash.connect(sBp);
    sBp.connect(sEnv);
    sEnv.connect(pan);
    splash.start(t0, randRange(0, 10), 0.022);

    osc.onended = () => {
      try {
        osc.disconnect();
        env.disconnect();
        splash.disconnect();
        sBp.disconnect();
        sEnv.disconnect();
        if (pan !== dripCh.gain) pan.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  /**
   * Lazily probes local `${import.meta.env.BASE_URL}sounds/sayfa-cevirme` (.mp3 / .ogg / .wav)
   * at most once per session. If absent, marks 'missing' so zero repeated fetches occur.
   */
  private ensurePageTurnSampleLoaded(ctx: AudioContext): void {
    if (this.pageTurnSampleProbeState !== 'idle' || typeof fetch !== 'function') return;
    this.pageTurnSampleProbeState = 'loading';

    const rawBase =
      typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
        ? import.meta.env.BASE_URL
        : '/';
    const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
    const candidates = [
      `${base}sounds/sayfa-cevirme.mp3`,
      `${base}sounds/sayfa-cevirme.ogg`,
      `${base}sounds/sayfa-cevirme.wav`,
    ];

    void (async () => {
      for (const url of candidates) {
        if (this.disposed || this.ctx !== ctx) return;
        try {
          const res = await fetch(url, { cache: 'force-cache' });
          if (!res.ok) continue;
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('text/html')) continue;
          const arrBuf = await res.arrayBuffer();
          if (arrBuf.byteLength < 64) continue;
          const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
          if (this.disposed || this.ctx !== ctx) return;
          this.pageTurnSampleBuffer = decoded;
          this.pageTurnSampleProbeState = 'ready';
          return;
        } catch {
          // Try next local candidate silently
        }
      }
      if (!this.disposed && this.ctx === ctx) {
        this.pageTurnSampleProbeState = 'missing';
      }
    })();
  }

  /**
   * Gentle, warm, 100% DRY (zero reverb/delay) parchment page-turn rustle for Mağara & Dergâh 1st-person.
   * Uses local public/sounds/sayfa-cevirme.* if available; otherwise synthesizes a light dry paper rustle.
   * Strictly silent when master audio is muted or volume is 0.
   */
  public playPageTurn(allowIdleScene = false): void {
    if (!this.isSanctuaryAudible() || !this.ctx || !this.masterGain) return;
    if (!allowIdleScene && (!this.isActivityRunning || this.activePose !== 'reading')) return;

    const ctx = this.ctx;
    const dest = this.masterGain;

    // Trigger one-shot offline probe if not checked yet
    if (this.pageTurnSampleProbeState === 'idle') {
      this.ensurePageTurnSampleLoaded(ctx);
    }

    // Play local sayfa-cevirme sample 100% DRY (direct to masterGain, zero reverb/delay) when available
    if (this.pageTurnSampleBuffer) {
      const t0 = ctx.currentTime + randRange(0.012, 0.028);
      const src = ctx.createBufferSource();
      src.buffer = this.pageTurnSampleBuffer;
      src.playbackRate.value = randRange(0.97, 1.03);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(randRange(0.24, 0.32), t0 + 0.025);
      gain.gain.setValueAtTime(0.26, Math.max(t0 + 0.05, t0 + this.pageTurnSampleBuffer.duration - 0.08));
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + this.pageTurnSampleBuffer.duration);

      const pan = this.createPanner(ctx, randRange(-0.04, 0.06), dest);
      src.connect(gain);
      gain.connect(pan);
      src.start(t0);
      src.onended = () => {
        try {
          src.disconnect();
          gain.disconnect();
          if (pan !== dest) pan.disconnect();
        } catch {
          // Ignore
        }
      };
      return;
    }

    if (!this.pinkBuffer) return;
    const t0 = ctx.currentTime + randRange(0.015, 0.035);

    // Stage 1: Gentle parchment lift
    const liftSrc = ctx.createBufferSource();
    liftSrc.buffer = this.pinkBuffer;
    const liftBP = ctx.createBiquadFilter();
    liftBP.type = 'bandpass';
    liftBP.frequency.setValueAtTime(randRange(1020, 1280), t0);
    liftBP.frequency.exponentialRampToValueAtTime(randRange(1880, 2320), t0 + 0.18);
    liftBP.Q.value = 1.6;
    const liftLP = ctx.createBiquadFilter();
    liftLP.type = 'lowpass';
    liftLP.frequency.value = 3200;

    const liftDur = randRange(0.18, 0.25);
    const liftEnv = ctx.createGain();
    liftEnv.gain.setValueAtTime(0.0001, t0);
    liftEnv.gain.linearRampToValueAtTime(randRange(0.032, 0.048), t0 + 0.04);
    liftEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + liftDur);

    const pan1 = this.createPanner(ctx, 0.06, dest);
    liftSrc.connect(liftBP);
    liftBP.connect(liftLP);
    liftLP.connect(liftEnv);
    liftEnv.connect(pan1);
    liftSrc.start(t0, randRange(0, 10.2), liftDur + 0.03);
    liftSrc.onended = () => {
      try {
        liftSrc.disconnect();
        liftBP.disconnect();
        liftLP.disconnect();
        liftEnv.disconnect();
        if (pan1 !== dest) pan1.disconnect();
      } catch {
        // Ignore
      }
    };

    // Stage 2: Soft settling onto facing page
    const t1 = t0 + randRange(0.14, 0.21);
    const settleSrc = ctx.createBufferSource();
    settleSrc.buffer = this.pinkBuffer;
    const settleBP = ctx.createBiquadFilter();
    settleBP.type = 'bandpass';
    settleBP.frequency.setValueAtTime(randRange(1580, 1880), t1);
    settleBP.frequency.exponentialRampToValueAtTime(randRange(760, 940), t1 + 0.2);
    settleBP.Q.value = 1.35;

    const settleDur = randRange(0.17, 0.24);
    const settleEnv = ctx.createGain();
    settleEnv.gain.setValueAtTime(0.0001, t1);
    settleEnv.gain.linearRampToValueAtTime(randRange(0.022, 0.034), t1 + 0.045);
    settleEnv.gain.exponentialRampToValueAtTime(0.0001, t1 + settleDur);

    const pan2 = this.createPanner(ctx, -0.08, dest);
    settleSrc.connect(settleBP);
    settleBP.connect(settleEnv);
    settleEnv.connect(pan2);
    settleSrc.start(t1, randRange(0, 10.2), settleDur + 0.03);
    settleSrc.onended = () => {
      try {
        settleSrc.disconnect();
        settleBP.disconnect();
        settleEnv.disconnect();
        if (pan2 !== dest) pan2.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  public playPenScratch(): void {
    if (!this.isSanctuaryAudible() || !this.pinkBuffer) return;
    if (!this.isActivityRunning || this.activePose !== 'reading') return;
    if (this.activeVenue !== 'dergah_hucresi') return;

    const ctx = this.ctx!;
    const dest = this.masterGain!;
    const t0 = ctx.currentTime + randRange(0.008, 0.02);
    const dur = randRange(0.07, 0.14);

    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = randRange(2150, 2950);
    bp.Q.value = 2.6;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(randRange(0.012, 0.02), t0 + 0.016);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(bp);
    bp.connect(env);
    env.connect(dest);
    src.start(t0, randRange(0, 10.2), dur + 0.02);
    src.onended = () => {
      try {
        src.disconnect();
        bp.disconnect();
        env.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  public playInkDip(): void {
    if (!this.isSanctuaryAudible() || !this.pinkBuffer) return;
    if (!this.isActivityRunning || this.activePose !== 'reading') return;
    if (this.activeVenue !== 'dergah_hucresi') return;

    const ctx = this.ctx!;
    const dest = this.masterGain!;
    const t0 = ctx.currentTime + 0.015;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(randRange(620, 740), t0);
    osc.frequency.exponentialRampToValueAtTime(randRange(460, 540), t0 + 0.04);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(0.018, t0 + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.045);

    osc.connect(env);
    env.connect(dest);
    osc.start(t0);
    osc.stop(t0 + 0.055);
    osc.onended = () => {
      try {
        osc.disconnect();
        env.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  public playBookCover(_opening: boolean): void {
    if (!this.isSanctuaryAudible() || !this.brownBuffer) return;
    if (!this.isActivityRunning || this.activePose !== 'reading') return;

    const ctx = this.ctx!;
    const dest = this.masterGain!;
    const t0 = ctx.currentTime + 0.02;
    const src = ctx.createBufferSource();
    src.buffer = this.brownBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 460;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(0.042, t0 + 0.014);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);

    src.connect(lp);
    lp.connect(env);
    env.connect(dest);
    src.start(t0, randRange(0, 10), 0.16);
    src.onended = () => {
      try {
        src.disconnect();
        lp.disconnect();
        env.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  public playBookFlip(fast = false): void {
    this.playPageTurn(fast);
  }

  /**
   * Gentle, non-fatiguing natural woodblock & warm singing-bowl chime at 00:00.
   */
  public playCompletionChime(isRest = false): void {
    // Strictly obey master mute & zero volume
    if (!this.masterEnabled || this.masterVolume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime + 0.02;
    const output = this.masterGain;
    const baseGainScale = 1.0;

    const wood = ctx.createOscillator();
    wood.type = 'triangle';
    wood.frequency.setValueAtTime(isRest ? 420 : 370, now);
    wood.frequency.exponentialRampToValueAtTime(isRest ? 260 : 225, now + 0.045);
    const woodLP = ctx.createBiquadFilter();
    woodLP.type = 'lowpass';
    woodLP.frequency.value = 960;
    const woodEnv = ctx.createGain();
    woodEnv.gain.setValueAtTime(0.0001, now);
    woodEnv.gain.linearRampToValueAtTime(0.052 * baseGainScale, now + 0.008);
    woodEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    wood.connect(woodLP);
    woodLP.connect(woodEnv);
    woodEnv.connect(output);
    wood.start(now);
    wood.stop(now + 0.11);

    const tones = isRest
      ? [
          { freq: 392.0, delay: 0.0, dur: 1.9, amp: 0.068 },
          { freq: 523.25, delay: 0.24, dur: 2.2, amp: 0.052 },
        ]
      : [
          { freq: 329.63, delay: 0.0, dur: 2.0, amp: 0.062 },
          { freq: 440.0, delay: 0.26, dur: 2.4, amp: 0.052 },
        ];

    for (const t of tones) {
      const t0 = now + t.delay;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(t.freq, t0);

      const overtone = ctx.createOscillator();
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(t.freq * 2.0, t0);
      const ovGain = ctx.createGain();
      ovGain.gain.value = 0.13;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(t.amp * baseGainScale, t0 + 0.028);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + t.dur);

      osc.connect(env);
      overtone.connect(ovGain);
      ovGain.connect(env);
      env.connect(output);

      osc.start(t0);
      overtone.start(t0);
      osc.stop(t0 + t.dur + 0.05);
      overtone.stop(t0 + t.dur + 0.05);
    }
  }

  /** Warm, breathy traditional ney arrival phrase when reaching 100% */
  public playArrivalNey(): void {
    if (!this.masterEnabled || this.masterVolume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.pinkBuffer) return;

    const now = ctx.currentTime;
    const phrase = [
      { freq: 293.66, start: 0.0, dur: 2.2, amp: 0.088 },
      { freq: 329.63, start: 1.75, dur: 1.9, amp: 0.072 },
      { freq: 293.66, start: 3.3, dur: 3.6, amp: 0.082 },
    ];

    for (const note of phrase) {
      const t0 = now + note.start;
      const tEnd = t0 + note.dur;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(note.freq * 0.992, t0);
      osc1.frequency.linearRampToValueAtTime(note.freq, t0 + 0.35);

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(note.freq * 2, t0);

      const vib = ctx.createOscillator();
      const vibGain = ctx.createGain();
      vib.frequency.value = 4.3;
      vibGain.gain.value = 1.5;
      vib.connect(vibGain);
      vibGain.connect(osc1.frequency);
      vib.start(t0);
      vib.stop(tEnd + 0.1);

      const h2Gain = ctx.createGain();
      h2Gain.gain.value = 0.14;

      const neyFilter = ctx.createBiquadFilter();
      neyFilter.type = 'lowpass';
      neyFilter.frequency.value = 1120;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(note.amp, t0 + 0.45);
      env.gain.setTargetAtTime(note.amp * 0.72, t0 + note.dur * 0.5, 0.55);
      env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      osc1.connect(neyFilter);
      osc2.connect(h2Gain);
      h2Gain.connect(neyFilter);
      neyFilter.connect(env);
      env.connect(this.masterGain);

      osc1.start(t0);
      osc2.start(t0);
      osc1.stop(tEnd + 0.08);
      osc2.stop(tEnd + 0.08);

      const breathSrc = ctx.createBufferSource();
      breathSrc.buffer = this.pinkBuffer;
      const breathBP = ctx.createBiquadFilter();
      breathBP.type = 'bandpass';
      breathBP.frequency.value = note.freq * 2.1;
      breathBP.Q.value = 6.5;

      const breathEnv = ctx.createGain();
      breathEnv.gain.setValueAtTime(0.0001, t0);
      breathEnv.gain.linearRampToValueAtTime(note.amp * 0.52, t0 + 0.32);
      breathEnv.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      breathSrc.connect(breathBP);
      breathBP.connect(breathEnv);
      breathEnv.connect(this.masterGain);
      breathSrc.start(t0, randRange(0, 6), note.dur + 0.1);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.backgroundSuspended = false;
    if (this.unsubscribeRelaxMode) {
      this.unsubscribeRelaxMode();
      this.unsubscribeRelaxMode = null;
    }
    if (this.backgroundSuspendTimer !== null) {
      window.clearTimeout(this.backgroundSuspendTimer);
      this.backgroundSuspendTimer = null;
    }
    this.teardownAllVenueChannels();
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore
      }
      this.masterGain = null;
    }
    if (this.masterWarmth) {
      try {
        this.masterWarmth.disconnect();
      } catch {
        // Ignore
      }
      this.masterWarmth = null;
    }
    if (this.masterLimiter) {
      try {
        this.masterLimiter.disconnect();
      } catch {
        // Ignore
      }
      this.masterLimiter = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.pinkBuffer = null;
    this.brownBuffer = null;
    this.pageTurnSampleBuffer = null;
    this.pageTurnSampleProbeState = 'idle';
  }
}
