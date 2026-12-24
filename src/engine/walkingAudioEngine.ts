import {
  SeamlessBufferLooper,
  getCachedHybridResult,
  getHybridSoundSpec,
  loadHybridAudioBuffer,
  logHybridChannelStart,
} from '../audio/hybridAudioLoader';
import { readRelaxModeTarget, subscribeRelaxModeChange } from '../utils/audioReactivity';

/**
 * Hybrid Web Audio API sound engine exclusively for the walking video scene.
 * - Video audio remains strictly muted.
 * - Checks `public/sounds/yuruyus-{ruzgar,adim,kus}.mp3` first with safe Content-Type & decodeAudioData
 *   verification; plays verified real tracks via seamless 1.5–2s crossfade loops, or transparently falls
 *   back to multi-layered filtered pink/brown noise synthesis with zero errors.
 * - Supports live BPM (50–90, default 68) and phase shift (-0.5s to +0.5s) calibration, plus strict Hard Mute.
 */

export const DEFAULT_WALKING_BPM = 68;
export const MIN_WALKING_BPM = 50;
export const MAX_WALKING_BPM = 90;
export const DEFAULT_WALKING_PHASE = 0;
export const MIN_WALKING_PHASE = -0.5;
export const MAX_WALKING_PHASE = 0.5;

const STAFF_OFFSET_SEC = 0.15;
const SCHEDULER_INTERVAL_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.12;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function jitter(base: number, pct = 0.12): number {
  return base * (1 + (Math.random() * 2 - 1) * pct);
}

export class WalkingAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  /** Temporary Focus <-> Break mood multipliers (never mutate user slider levels) */
  private stepsMoodGain: GainNode | null = null;
  private windMoodGain: GainNode | null = null;
  private noiseBuffers: { pink: AudioBuffer; brown: AudioBuffer } | null = null;

  // Continuous undulating meadow breeze nodes (real file OR synthetic)
  private windRunning = false;
  private windIsReal = false;
  private windRealLooper: SeamlessBufferLooper | null = null;
  private windNodes: AudioNode[] = [];
  private windSources: AudioScheduledSourceNode[] = [];
  private windGain: GainNode | null = null;
  private windSwellGain: GainNode | null = null;
  private windStopTimeout: number | null = null;
  private windGen = 0;

  // Hybrid real-audio beds for steps & birds (used automatically when MP3 exists)
  private stepsRealRunning = false;
  private stepsRealLooper: SeamlessBufferLooper | null = null;
  private stepsRealGain: GainNode | null = null;
  private stepsStopTimeout: number | null = null;
  private stepsGen = 0;

  private birdsRealRunning = false;
  private birdsRealLooper: SeamlessBufferLooper | null = null;
  private birdsRealGain: GainNode | null = null;
  private birdsStopTimeout: number | null = null;
  private birdsGen = 0;

  // Per-channel AbortControllers for race-condition & StrictMode safety (no synthetic while probing)
  private windProbeAbort: AbortController | null = null;
  private stepsProbeAbort: AbortController | null = null;
  private birdsProbeAbort: AbortController | null = null;

  // State (matches Yürüyüş Ses Paketi defaults: 45% wind, 35% steps, 20% birds)
  private enabled = false;
  private volume = 0.85;
  private windVolume = 0.45;
  private stepsVolume = 0.35;
  private birdsVolume = 0.2;
  private isPlaying = false;
  private bpm = DEFAULT_WALKING_BPM;
  private phaseOffsetSec = DEFAULT_WALKING_PHASE;

  // Continuous rhythm scheduler (strictly decoupled from video crossfades)
  private schedulerTimer: number | null = null;
  private birdTimer: number | null = null;
  private nextStepTime = 0;
  private savedRemainingSec: number | null = null;
  private stepIndex = 0; // even = left foot, odd = right foot (+ wooden staff)
  private lastScheduledStepAudioTime = -10;
  private disposed = false;
  private isRelaxMode = readRelaxModeTarget();
  private unsubscribeRelaxMode: (() => void) | null = null;

  constructor() {
    this.unsubscribeRelaxMode = subscribeRelaxModeChange((isRelaxed) => {
      this.setRelaxMode(isRelaxed);
    });
  }

  /**
   * Smoothly fades walking footsteps out over 2.5s on Break (and back in over 2.5s on Focus)
   * while keeping meadow wind and distant sky birds serenely audible.
   */
  public setRelaxMode(isRelaxed: boolean): void {
    this.isRelaxMode = isRelaxed;
    if (this.disposed || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.stepsMoodGain) {
      const targetSteps = isRelaxed ? 0 : 1;
      try {
        this.stepsMoodGain.gain.cancelScheduledValues(now);
        this.stepsMoodGain.gain.setValueAtTime(this.stepsMoodGain.gain.value, now);
        this.stepsMoodGain.gain.linearRampToValueAtTime(targetSteps, now + 2.5);
      } catch {
        this.stepsMoodGain.gain.value = targetSteps;
      }
    }
    if (this.windMoodGain) {
      const targetWind = isRelaxed ? 0.86 : 1.0;
      try {
        this.windMoodGain.gain.cancelScheduledValues(now);
        this.windMoodGain.gain.setValueAtTime(this.windMoodGain.gain.value, now);
        this.windMoodGain.gain.linearRampToValueAtTime(targetWind, now + (isRelaxed ? 2.8 : 2.5));
      } catch {
        this.windMoodGain.gain.value = targetWind;
      }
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

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;

      // Dedicated temporary mood buses for Focus <-> Break transitions
      this.stepsMoodGain = this.ctx.createGain();
      this.stepsMoodGain.gain.value = this.isRelaxMode ? 0 : 1;
      this.stepsMoodGain.connect(this.masterGain);

      this.windMoodGain = this.ctx.createGain();
      this.windMoodGain.gain.value = this.isRelaxMode ? 0.86 : 1.0;
      this.windMoodGain.connect(this.masterGain);

      // Gentle master warmth filter so nothing ever sounds sharp or fatiguing
      const warmShelf = this.ctx.createBiquadFilter();
      warmShelf.type = 'lowpass';
      warmShelf.frequency.value = 5400;
      warmShelf.Q.value = 0.5;

      this.masterGain.connect(warmShelf);
      warmShelf.connect(this.ctx.destination);

      this.noiseBuffers = this.createNoiseBuffers(this.ctx);
    }
    return this.ctx;
  }

  /**
   * Generates 4-second looping pink (1/f) and brown (1/f^2) noise buffers once in RAM.
   */
  private createNoiseBuffers(ctx: AudioContext): { pink: AudioBuffer; brown: AudioBuffer } {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * 4.0);

    // Pink noise (Paul Kellet's refined 7-stage filter)
    const pinkBuf = ctx.createBuffer(1, length, sampleRate);
    const pinkData = pinkBuf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      pinkData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }

    // Brown noise (leaky integrator)
    const brownBuf = ctx.createBuffer(1, length, sampleRate);
    const brownData = brownBuf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.024 * white) / 1.024;
      brownData[i] = clamp(lastOut * 3.1, -1, 1);
    }

    // Short crossfade on buffer edges so looping noise has zero click at wrap
    const fadeSamples = Math.min(2048, Math.floor(length * 0.05));
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const tailIdx = length - fadeSamples + i;
      pinkData[i] = pinkData[i] * t + pinkData[tailIdx] * (1 - t);
      brownData[i] = brownData[i] * t + brownData[tailIdx] * (1 - t);
    }

    return { pink: pinkBuf, brown: brownBuf };
  }

  private isMasterAudible(): boolean {
    return !this.disposed && this.isPlaying && this.enabled && this.volume > 0.0001;
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  public setAudioParams(enabled: boolean, volume: number): void {
    this.enabled = enabled;
    this.volume = clamp(volume, 0, 1);
    if (this.isMasterAudible() && !this.ctx) {
      this.ensureContext();
    }
    this.syncMasterGain();
    this.syncLayers();
  }

  public setLayerVolumes(windVol: number, stepsVol: number, birdsVol: number): void {
    this.windVolume = clamp(windVol, 0, 1);
    this.stepsVolume = clamp(stepsVol, 0, 1);
    this.birdsVolume = clamp(birdsVol, 0, 1);
    this.syncLayers();
  }

  /**
   * Gently swells the meadow wind bed by ~18% over `durationSec` (default 3s)
   * synchronized with the drifting morning mist wave, then eases back to 1.0.
   */
  public triggerMistWindSwell(durationSec = 3.0): void {
    if (!this.isMasterAudible() || this.windVolume <= 0.005) return;
    if (!this.ctx || !this.windSwellGain || this.ctx.state !== 'running') return;

    const dur = clamp(durationSec, 1.2, 5.0);
    const now = this.ctx.currentTime;
    const peakTime = now + dur * 0.45;
    const endTime = now + dur;
    const g = this.windSwellGain.gain;

    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(1.0, g.value), now);
      g.linearRampToValueAtTime(1.18, peakTime);
      g.linearRampToValueAtTime(1.0, endTime);
    } catch {
      g.value = 1.0;
    }
  }

  public setRhythmCalibration(bpm: number, phaseOffsetSec: number): void {
    const nextBpm = clamp(Math.round(bpm), MIN_WALKING_BPM, MAX_WALKING_BPM);
    const nextPhase = clamp(phaseOffsetSec, MIN_WALKING_PHASE, MAX_WALKING_PHASE);

    const prevPhase = this.phaseOffsetSec;
    this.bpm = nextBpm;
    this.phaseOffsetSec = nextPhase;

    // Apply live phase nudge smoothly while running without double-firing
    const deltaPhase = nextPhase - prevPhase;
    if (this.isPlaying && this.ctx && Math.abs(deltaPhase) > 0.001) {
      const interval = 60 / this.bpm;
      const now = this.ctx.currentTime;
      let shifted = this.nextStepTime + deltaPhase;
      while (shifted < now + 0.04) shifted += interval;
      while (shifted > now + interval + 0.08) shifted -= interval;
      this.nextStepTime = shifted;
    }
  }

  public start(fromUserGesture = false): void {
    if (this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (fromUserGesture || ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    if (this.isPlaying) {
      this.syncMasterGain();
      this.syncLayers();
      return;
    }

    this.isPlaying = true;
    const interval = 60 / this.bpm;
    const now = ctx.currentTime;

    if (this.savedRemainingSec !== null) {
      this.nextStepTime = now + clamp(this.savedRemainingSec, 0.05, interval);
      this.savedRemainingSec = null;
    } else {
      // Initial alignment incorporating user's persisted phase offset
      const rawOffset = (((this.phaseOffsetSec % interval) + interval) % interval);
      this.nextStepTime = now + Math.max(0.08, rawOffset < 0.06 ? interval * 0.35 : rawOffset);
    }

    this.syncMasterGain();
    this.syncLayers();
  }

  public pause(): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;

    if (this.ctx) {
      const rem = this.nextStepTime - this.ctx.currentTime;
      this.savedRemainingSec = clamp(rem, 0.06, 60 / this.bpm);
    }

    this.abortAllProbes();
    this.stopStepScheduler();
    this.stopBirdTimer();
    this.resetWindSwell();
    this.syncMasterGain();
    this.hardStopWindBedWithFade();
    this.hardStopStepsRealWithFade();
    this.hardStopBirdsRealWithFade();
  }

  public reset(): void {
    this.isPlaying = false;
    this.savedRemainingSec = null;
    this.stepIndex = 0;
    this.lastScheduledStepAudioTime = -10;
    this.abortAllProbes();
    this.stopStepScheduler();
    this.stopBirdTimer();
    this.resetWindSwell();
    this.syncMasterGain();
    this.hardStopWindBedWithFade();
    this.hardStopStepsRealWithFade();
    this.hardStopBirdsRealWithFade();
  }

  private resetWindSwell(): void {
    if (!this.ctx || !this.windSwellGain) return;
    const now = this.ctx.currentTime;
    try {
      this.windSwellGain.gain.cancelScheduledValues(now);
      this.windSwellGain.gain.setValueAtTime(this.windSwellGain.gain.value, now);
      this.windSwellGain.gain.linearRampToValueAtTime(1.0, now + 0.05);
    } catch {
      this.windSwellGain.gain.value = 1.0;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.isPlaying = false;
    if (this.unsubscribeRelaxMode) {
      this.unsubscribeRelaxMode();
      this.unsubscribeRelaxMode = null;
    }
    this.abortAllProbes();
    this.clearWindStopTimeout();
    this.clearStepsStopTimeout();
    this.clearBirdsStopTimeout();
    this.stopStepScheduler();
    this.stopBirdTimer();
    this.stopWindBed();
    this.stopStepsRealImmediate();
    this.stopBirdsRealImmediate();
    if (this.stepsMoodGain) {
      try {
        this.stepsMoodGain.disconnect();
      } catch {
        // Ignore
      }
      this.stepsMoodGain = null;
    }
    if (this.windMoodGain) {
      try {
        this.windMoodGain.disconnect();
      } catch {
        // Ignore
      }
      this.windMoodGain = null;
    }
    if (this.masterGain && this.ctx) {
      try {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(0, now);
        this.masterGain.disconnect();
      } catch {
        // Ignore teardown errors
      }
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.noiseBuffers = null;
  }

  private syncMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const active = this.isMasterAudible();
    const target = active ? this.volume * 0.92 : 0;
    const now = this.ctx.currentTime;
    try {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(target, now + (active ? 0.08 : 0.05));
    } catch {
      this.masterGain.gain.value = target;
    }
  }

  private abortWindProbe(): void {
    if (this.windProbeAbort) {
      try {
        this.windProbeAbort.abort();
      } catch {
        // Ignore
      }
      this.windProbeAbort = null;
    }
    this.windGen += 1;
  }

  private abortStepsProbe(): void {
    if (this.stepsProbeAbort) {
      try {
        this.stepsProbeAbort.abort();
      } catch {
        // Ignore
      }
      this.stepsProbeAbort = null;
    }
    this.stepsGen += 1;
  }

  private abortBirdsProbe(): void {
    if (this.birdsProbeAbort) {
      try {
        this.birdsProbeAbort.abort();
      } catch {
        // Ignore
      }
      this.birdsProbeAbort = null;
    }
    this.birdsGen += 1;
  }

  private abortAllProbes(): void {
    this.abortWindProbe();
    this.abortStepsProbe();
    this.abortBirdsProbe();
  }

  /**
   * Synchronizes all 3 walking channels with strict Single-Sound-Per-Channel + Hard Mute:
   * - Never starts synthetic sound while probing a real file; waits for probe confirmation.
   * - Any layer at 0% (or when master/playback is off) aborts pending probes, ramps linearly
   *   to exact 0, and immediately stops/disconnects its sources and cancels all timers.
   */
  private syncLayers(): void {
    const audible = this.isMasterAudible();
    const ctx = this.ctx;

    // 1. Meadow wind layer (real file if available, else synthetic ONLY after confirmed absent)
    if (audible && this.windVolume > 0.0001 && ctx) {
      this.clearWindStopTimeout();
      if (!this.windRunning) {
        const cachedWind = getCachedHybridResult(ctx, 'walking_wind');
        if (cachedWind?.buffer) {
          this.startRealWindBed(ctx, cachedWind.buffer);
          logHybridChannelStart('walking_wind', true);
        } else if (cachedWind && cachedWind.buffer === null) {
          this.startWindBed(ctx);
          logHybridChannelStart('walking_wind', false, cachedWind.reason);
        } else if (!this.windProbeAbort) {
          const ctrl = new AbortController();
          this.windProbeAbort = ctrl;
          const token = ++this.windGen;
          void loadHybridAudioBuffer(ctx, 'walking_wind', ctrl.signal).then((result) => {
            if (this.windProbeAbort === ctrl) {
              this.windProbeAbort = null;
            }
            if (result.aborted || ctrl.signal.aborted) return;
            if (this.disposed || this.ctx !== ctx || this.windGen !== token) return;
            if (!this.isMasterAudible() || this.windVolume <= 0.0001 || this.windRunning) return;
            if (result.buffer) {
              this.startRealWindBed(ctx, result.buffer);
              logHybridChannelStart('walking_wind', true);
            } else {
              this.startWindBed(ctx);
              logHybridChannelStart('walking_wind', false, result.reason);
            }
          });
        }
      }
      if (this.windGain) {
        const now = ctx.currentTime;
        const targetWind = (this.windIsReal ? 0.92 : 0.56) * this.windVolume;
        try {
          this.windGain.gain.cancelScheduledValues(now);
          this.windGain.gain.setValueAtTime(this.windGain.gain.value, now);
          this.windGain.gain.linearRampToValueAtTime(targetWind, now + 0.06);
        } catch {
          this.windGain.gain.value = targetWind;
        }
      }
    } else {
      this.abortWindProbe();
      this.hardStopWindBedWithFade();
    }

    // 2. Dirt footsteps & wooden staff layer (real file if available, else synthetic ONLY after confirmed absent)
    if (audible && this.stepsVolume > 0.0001 && ctx) {
      this.clearStepsStopTimeout();
      const cachedSteps = getCachedHybridResult(ctx, 'walking_steps');
      if (cachedSteps?.buffer) {
        this.stopStepScheduler();
        if (!this.stepsRealRunning) {
          this.startStepsRealBed(ctx, cachedSteps.buffer);
          logHybridChannelStart('walking_steps', true);
        }
        this.rampGain(this.stepsRealGain, ctx, this.stepsVolume * 0.95);
      } else if (cachedSteps && cachedSteps.buffer === null) {
        this.hardStopStepsRealWithFade();
        if (this.schedulerTimer === null) {
          const now = ctx.currentTime;
          if (this.nextStepTime < now + 0.04) {
            this.nextStepTime = now + 0.08;
          }
          this.startStepScheduler();
          logHybridChannelStart('walking_steps', false, cachedSteps.reason);
        }
      } else if (!this.stepsProbeAbort && !this.stepsRealRunning && this.schedulerTimer === null) {
        const ctrl = new AbortController();
        this.stepsProbeAbort = ctrl;
        const token = ++this.stepsGen;
        void loadHybridAudioBuffer(ctx, 'walking_steps', ctrl.signal).then((result) => {
          if (this.stepsProbeAbort === ctrl) {
            this.stepsProbeAbort = null;
          }
          if (result.aborted || ctrl.signal.aborted) return;
          if (this.disposed || this.ctx !== ctx || this.stepsGen !== token) return;
          if (!this.isMasterAudible() || this.stepsVolume <= 0.0001) return;
          if (result.buffer) {
            this.stopStepScheduler();
            if (!this.stepsRealRunning) {
              this.startStepsRealBed(ctx, result.buffer);
              logHybridChannelStart('walking_steps', true);
            }
          } else {
            this.hardStopStepsRealWithFade();
            if (this.schedulerTimer === null) {
              const now = ctx.currentTime;
              if (this.nextStepTime < now + 0.04) {
                this.nextStepTime = now + 0.08;
              }
              this.startStepScheduler();
              logHybridChannelStart('walking_steps', false, result.reason);
            }
          }
        });
      }
    } else {
      this.abortStepsProbe();
      this.stopStepScheduler();
      this.hardStopStepsRealWithFade();
    }

    // 3. Distant sky birds layer (real file if available, else synthetic ONLY after confirmed absent)
    if (audible && this.birdsVolume > 0.0001 && ctx) {
      this.clearBirdsStopTimeout();
      const cachedBirds = getCachedHybridResult(ctx, 'walking_birds');
      if (cachedBirds?.buffer) {
        this.stopBirdTimer();
        if (!this.birdsRealRunning) {
          this.startBirdsRealBed(ctx, cachedBirds.buffer);
          logHybridChannelStart('walking_birds', true);
        }
        this.rampGain(this.birdsRealGain, ctx, this.birdsVolume * 0.9);
      } else if (cachedBirds && cachedBirds.buffer === null) {
        this.hardStopBirdsRealWithFade();
        if (this.birdTimer === null) {
          this.scheduleNextBird();
          logHybridChannelStart('walking_birds', false, cachedBirds.reason);
        }
      } else if (!this.birdsProbeAbort && !this.birdsRealRunning && this.birdTimer === null) {
        const ctrl = new AbortController();
        this.birdsProbeAbort = ctrl;
        const token = ++this.birdsGen;
        void loadHybridAudioBuffer(ctx, 'walking_birds', ctrl.signal).then((result) => {
          if (this.birdsProbeAbort === ctrl) {
            this.birdsProbeAbort = null;
          }
          if (result.aborted || ctrl.signal.aborted) return;
          if (this.disposed || this.ctx !== ctx || this.birdsGen !== token) return;
          if (!this.isMasterAudible() || this.birdsVolume <= 0.0001) return;
          if (result.buffer) {
            this.stopBirdTimer();
            if (!this.birdsRealRunning) {
              this.startBirdsRealBed(ctx, result.buffer);
              logHybridChannelStart('walking_birds', true);
            }
          } else {
            this.hardStopBirdsRealWithFade();
            if (this.birdTimer === null) {
              this.scheduleNextBird();
              logHybridChannelStart('walking_birds', false, result.reason);
            }
          }
        });
      }
    } else {
      this.abortBirdsProbe();
      this.stopBirdTimer();
      this.hardStopBirdsRealWithFade();
    }
  }

  private rampGain(node: GainNode | null, ctx: AudioContext, target: number): void {
    if (!node) return;
    const now = ctx.currentTime;
    try {
      node.gain.cancelScheduledValues(now);
      node.gain.setValueAtTime(node.gain.value, now);
      node.gain.linearRampToValueAtTime(target, now + 0.06);
    } catch {
      node.gain.value = target;
    }
  }

  private clearWindStopTimeout(): void {
    if (this.windStopTimeout !== null) {
      window.clearTimeout(this.windStopTimeout);
      this.windStopTimeout = null;
    }
  }

  private clearStepsStopTimeout(): void {
    if (this.stepsStopTimeout !== null) {
      window.clearTimeout(this.stepsStopTimeout);
      this.stepsStopTimeout = null;
    }
  }

  private clearBirdsStopTimeout(): void {
    if (this.birdsStopTimeout !== null) {
      window.clearTimeout(this.birdsStopTimeout);
      this.birdsStopTimeout = null;
    }
  }

  private hardStopWindBedWithFade(): void {
    if (!this.windRunning) return;
    this.clearWindStopTimeout();
    const stopToken = ++this.windGen;

    if (this.ctx && this.windGain) {
      const now = this.ctx.currentTime;
      try {
        this.windGain.gain.cancelScheduledValues(now);
        this.windGain.gain.setValueAtTime(this.windGain.gain.value, now);
        this.windGain.gain.linearRampToValueAtTime(0, now + 0.05);
      } catch {
        this.windGain.gain.value = 0;
      }
      this.windStopTimeout = window.setTimeout(() => {
        this.windStopTimeout = null;
        if (this.windGen === stopToken) {
          this.stopWindBed();
        }
      }, 62);
    } else {
      this.stopWindBed();
    }
  }

  private startRealWindBed(ctx: AudioContext, buffer: AudioBuffer): void {
    if (this.windRunning || !this.masterGain) return;
    this.clearWindStopTimeout();
    this.windGen += 1;
    this.windRunning = true;
    this.windIsReal = true;

    const now = ctx.currentTime;
    const windMaster = ctx.createGain();
    windMaster.gain.setValueAtTime(0, now);
    windMaster.gain.linearRampToValueAtTime(0.92 * this.windVolume, now + 0.14);

    const windSwell = ctx.createGain();
    windSwell.gain.value = 1.0;

    windMaster.connect(windSwell);
    windSwell.connect(this.windMoodGain ?? this.masterGain);

    const spec = getHybridSoundSpec('walking_wind');
    const looper = new SeamlessBufferLooper(ctx, buffer, windMaster, spec.crossfadeSec, spec.gainTrim);
    looper.start(0.18);

    this.windGain = windMaster;
    this.windSwellGain = windSwell;
    this.windRealLooper = looper;
    this.windNodes = [windMaster, windSwell];
    this.windSources = [];
  }

  private startStepsRealBed(ctx: AudioContext, buffer: AudioBuffer): void {
    if (this.stepsRealRunning || !this.masterGain) return;
    this.clearStepsStopTimeout();
    this.stepsGen += 1;
    this.stepsRealRunning = true;

    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(this.stepsVolume * 0.95, now + 0.14);
    gain.connect(this.stepsMoodGain ?? this.masterGain);

    const spec = getHybridSoundSpec('walking_steps');
    const looper = new SeamlessBufferLooper(ctx, buffer, gain, spec.crossfadeSec, spec.gainTrim);
    looper.start(0.16);

    this.stepsRealGain = gain;
    this.stepsRealLooper = looper;
  }

  private hardStopStepsRealWithFade(): void {
    if (!this.stepsRealRunning) return;
    this.clearStepsStopTimeout();
    const stopToken = ++this.stepsGen;
    if (this.ctx && this.stepsRealGain) {
      const now = this.ctx.currentTime;
      try {
        this.stepsRealGain.gain.cancelScheduledValues(now);
        this.stepsRealGain.gain.setValueAtTime(this.stepsRealGain.gain.value, now);
        this.stepsRealGain.gain.linearRampToValueAtTime(0, now + 0.05);
      } catch {
        this.stepsRealGain.gain.value = 0;
      }
      this.stepsStopTimeout = window.setTimeout(() => {
        this.stepsStopTimeout = null;
        if (this.stepsGen === stopToken) {
          this.stopStepsRealImmediate();
        }
      }, 62);
    } else {
      this.stopStepsRealImmediate();
    }
  }

  private stopStepsRealImmediate(): void {
    this.clearStepsStopTimeout();
    if (this.stepsRealLooper) {
      this.stepsRealLooper.stop();
      this.stepsRealLooper = null;
    }
    if (this.stepsRealGain) {
      try {
        this.stepsRealGain.disconnect();
      } catch {
        // Ignore
      }
      this.stepsRealGain = null;
    }
    this.stepsRealRunning = false;
  }

  private startBirdsRealBed(ctx: AudioContext, buffer: AudioBuffer): void {
    if (this.birdsRealRunning || !this.masterGain) return;
    this.clearBirdsStopTimeout();
    this.birdsGen += 1;
    this.birdsRealRunning = true;

    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(this.birdsVolume * 0.9, now + 0.16);
    gain.connect(this.masterGain);

    const spec = getHybridSoundSpec('walking_birds');
    const looper = new SeamlessBufferLooper(ctx, buffer, gain, spec.crossfadeSec, spec.gainTrim);
    looper.start(0.18);

    this.birdsRealGain = gain;
    this.birdsRealLooper = looper;
  }

  private hardStopBirdsRealWithFade(): void {
    if (!this.birdsRealRunning) return;
    this.clearBirdsStopTimeout();
    const stopToken = ++this.birdsGen;
    if (this.ctx && this.birdsRealGain) {
      const now = this.ctx.currentTime;
      try {
        this.birdsRealGain.gain.cancelScheduledValues(now);
        this.birdsRealGain.gain.setValueAtTime(this.birdsRealGain.gain.value, now);
        this.birdsRealGain.gain.linearRampToValueAtTime(0, now + 0.05);
      } catch {
        this.birdsRealGain.gain.value = 0;
      }
      this.birdsStopTimeout = window.setTimeout(() => {
        this.birdsStopTimeout = null;
        if (this.birdsGen === stopToken) {
          this.stopBirdsRealImmediate();
        }
      }, 62);
    } else {
      this.stopBirdsRealImmediate();
    }
  }

  private stopBirdsRealImmediate(): void {
    this.clearBirdsStopTimeout();
    if (this.birdsRealLooper) {
      this.birdsRealLooper.stop();
      this.birdsRealLooper = null;
    }
    if (this.birdsRealGain) {
      try {
        this.birdsRealGain.disconnect();
      } catch {
        // Ignore
      }
      this.birdsRealGain = null;
    }
    this.birdsRealRunning = false;
  }

  // =========================================================================
  // 1. CONTINUOUS UNDULATING MEADOW BREEZE (SYNTHETIC FALLBACK)
  // =========================================================================
  private startWindBed(ctx: AudioContext): void {
    if (this.windRunning || !this.noiseBuffers || !this.masterGain) return;
    this.clearWindStopTimeout();
    this.windGen += 1;
    this.windRunning = true;
    this.windIsReal = false;

    const now = ctx.currentTime;
    const windMaster = ctx.createGain();
    windMaster.gain.setValueAtTime(0, now);
    windMaster.gain.linearRampToValueAtTime(0.56 * this.windVolume, now + 0.06);

    // Layer 1: Deep soft open-plain air flow (brown noise, lowpass ~260Hz)
    const lowSrc = ctx.createBufferSource();
    lowSrc.buffer = this.noiseBuffers.brown;
    lowSrc.loop = true;

    const lowFilter = ctx.createBiquadFilter();
    lowFilter.type = 'lowpass';
    lowFilter.frequency.value = 260;
    lowFilter.Q.value = 0.65;

    const lowGain = ctx.createGain();
    lowGain.gain.value = 0.48;

    // Layer 2: Soft meadow grass breeze (pink noise, bandpass ~460Hz modulated slowly)
    const midSrc = ctx.createBufferSource();
    midSrc.buffer = this.noiseBuffers.pink;
    midSrc.loop = true;

    const midFilter = ctx.createBiquadFilter();
    midFilter.type = 'bandpass';
    midFilter.frequency.value = 460;
    midFilter.Q.value = 0.95;

    const midGain = ctx.createGain();
    midGain.gain.value = 0.16;

    // Two slow incommensurate LFOs for natural, non-repetitive steppe breeze swells
    const freqLfo = ctx.createOscillator();
    freqLfo.type = 'sine';
    freqLfo.frequency.value = 0.073; // ~13.7s breath cycle
    const freqLfoDepth = ctx.createGain();
    freqLfoDepth.gain.value = 155;
    freqLfo.connect(freqLfoDepth);
    freqLfoDepth.connect(midFilter.frequency);

    const ampLfo = ctx.createOscillator();
    ampLfo.type = 'sine';
    ampLfo.frequency.value = 0.113; // ~8.8s swell cycle
    const ampLfoDepth = ctx.createGain();
    ampLfoDepth.gain.value = 0.065;
    ampLfo.connect(ampLfoDepth);
    ampLfoDepth.connect(midGain.gain);

    lowSrc.connect(lowFilter);
    lowFilter.connect(lowGain);
    lowGain.connect(windMaster);

    midSrc.connect(midFilter);
    midFilter.connect(midGain);
    midGain.connect(windMaster);

    const windSwell = ctx.createGain();
    windSwell.gain.value = 1.0;

    windMaster.connect(windSwell);
    windSwell.connect(this.windMoodGain ?? this.masterGain);

    lowSrc.start(now);
    midSrc.start(now, 1.3);
    freqLfo.start(now);
    ampLfo.start(now);

    this.windGain = windMaster;
    this.windSwellGain = windSwell;
    this.windSources = [lowSrc, midSrc, freqLfo, ampLfo];
    this.windNodes = [
      windMaster,
      windSwell,
      lowFilter,
      lowGain,
      midFilter,
      midGain,
      freqLfoDepth,
      ampLfoDepth,
    ];
  }

  private stopWindBed(): void {
    this.clearWindStopTimeout();
    if (this.windRealLooper) {
      this.windRealLooper.stop();
      this.windRealLooper = null;
    }
    for (const src of this.windSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped source
      }
    }
    for (const node of this.windNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    this.windSources = [];
    this.windNodes = [];
    this.windGain = null;
    this.windSwellGain = null;
    this.windRunning = false;
    this.windIsReal = false;
  }

  // =========================================================================
  // 2. SEAM-IMMUNE FOOTSTEP & WOODEN STAFF SCHEDULER
  // =========================================================================
  private startStepScheduler(): void {
    this.stopStepScheduler();
    if (!this.isMasterAudible() || this.stepsVolume <= 0.0001) return;
    this.schedulerTimer = window.setInterval(() => {
      if (!this.isMasterAudible() || this.stepsVolume <= 0.0001 || !this.ctx || this.ctx.state !== 'running') {
        return;
      }
      const now = this.ctx.currentTime;
      const interval = 60 / this.bpm;

      // Guard against background-tab catch-up bursts: if timer slept > 1.2s, snap forward cleanly
      if (this.nextStepTime < now - 0.35) {
        this.nextStepTime = now + 0.06;
      }

      while (this.nextStepTime < now + SCHEDULE_AHEAD_SEC) {
        // Minimum spacing guard prevents double-triggering on live phase adjustments
        if (this.nextStepTime - this.lastScheduledStepAudioTime >= 0.22) {
          const isRightFoot = this.stepIndex % 2 === 1;
          this.scheduleDirtFootstep(this.nextStepTime, isRightFoot ? 'right' : 'left');
          if (isRightFoot) {
            this.scheduleWoodenStaff(this.nextStepTime + STAFF_OFFSET_SEC);
          }
          this.lastScheduledStepAudioTime = this.nextStepTime;
          this.stepIndex += 1;
        }
        // Tiny human gait micro-rubato (±1.5%) so the cadence feels alive, never robotic
        const humanMicro = 1 + (Math.random() * 2 - 1) * 0.015;
        this.nextStepTime += interval * humanMicro;
      }
    }, SCHEDULER_INTERVAL_MS);
  }

  private stopStepScheduler(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  /**
   * Two-layer organic dirt-path footstep:
   *  - Layer A: Soft low-mid earthy heel thud (brown noise bandpass ~150-210Hz, short decay)
   *  - Layer B: Very quiet dry soil friction brush (pink noise bandpass ~1600-2600Hz, ~80ms)
   *  - Subtle left/right stereo pan (-0.08 / +0.08) + ±12% pitch/gain randomization.
   */
  private scheduleDirtFootstep(when: number, side: 'left' | 'right'): void {
    const ctx = this.ctx;
    const buffers = this.noiseBuffers;
    const dest = this.stepsMoodGain ?? this.masterGain;
    if (!ctx || !buffers || !dest) return;
    // Skip scheduling new synthetic impulses once steps have faded completely to 0 during Break
    if (this.isRelaxMode && this.stepsMoodGain && this.stepsMoodGain.gain.value < 0.002) return;

    const panValue = side === 'left' ? -0.08 : 0.08;
    const outputNode = this.createOptionalPanner(ctx, panValue, dest);

    // Randomize start offset into 4s noise buffers so no two footsteps share the same grain
    const brownOffset = Math.random() * 3.2;
    const pinkOffset = Math.random() * 3.2;

    // --- Layer A: Soft earthy heel thud (~150-210Hz) ---
    const heelSrc = ctx.createBufferSource();
    heelSrc.buffer = buffers.brown;

    const heelBp = ctx.createBiquadFilter();
    heelBp.type = 'bandpass';
    heelBp.frequency.value = clamp(jitter(178, 0.12), 148, 212);
    heelBp.Q.value = jitter(1.85, 0.1);

    const heelLp = ctx.createBiquadFilter();
    heelLp.type = 'lowpass';
    heelLp.frequency.value = jitter(420, 0.1);

    const stepScale = this.stepsVolume / 0.45;
    const heelGain = ctx.createGain();
    const heelPeak = jitter(0.46, 0.12) * stepScale;
    const heelDecay = jitter(0.082, 0.1);

    heelGain.gain.setValueAtTime(0.0001, when);
    heelGain.gain.linearRampToValueAtTime(heelPeak, when + 0.012);
    heelGain.gain.exponentialRampToValueAtTime(0.0008, when + 0.012 + heelDecay);

    heelSrc.connect(heelBp);
    heelBp.connect(heelLp);
    heelLp.connect(heelGain);
    heelGain.connect(outputNode);

    heelSrc.start(when, brownOffset, heelDecay + 0.04);

    // --- Layer B: Subtle dry-earth sole scuff (~1600-2600Hz, ~80ms) ---
    const scuffStart = when + jitter(0.014, 0.15);
    const scuffSrc = ctx.createBufferSource();
    scuffSrc.buffer = buffers.pink;

    const scuffBp = ctx.createBiquadFilter();
    scuffBp.type = 'bandpass';
    scuffBp.frequency.value = clamp(jitter(2080, 0.12), 1600, 2600);
    scuffBp.Q.value = jitter(1.35, 0.12);

    const scuffGain = ctx.createGain();
    const scuffPeak = jitter(0.052, 0.12) * stepScale;
    const scuffDur = jitter(0.08, 0.1);

    scuffGain.gain.setValueAtTime(0.0001, scuffStart);
    scuffGain.gain.linearRampToValueAtTime(scuffPeak, scuffStart + 0.016);
    scuffGain.gain.exponentialRampToValueAtTime(0.0005, scuffStart + scuffDur);

    scuffSrc.connect(scuffBp);
    scuffBp.connect(scuffGain);
    scuffGain.connect(outputNode);

    scuffSrc.start(scuffStart, pinkOffset, scuffDur + 0.03);

    // Clean up panner after sound completes
    scuffSrc.onended = () => {
      try {
        heelSrc.disconnect();
        heelBp.disconnect();
        heelLp.disconnect();
        heelGain.disconnect();
        scuffSrc.disconnect();
        scuffBp.disconnect();
        scuffGain.disconnect();
        if (outputNode !== dest) outputNode.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    };
  }

  /**
   * Calm, muted wooden staff tip contact on compacted soil:
   *  - Filtered pink noise bandpass ~380-480Hz, very low level, crisp 35ms natural decay.
   *  - Placed gently toward the right hand (+0.10 stereo).
   */
  private scheduleWoodenStaff(when: number): void {
    const ctx = this.ctx;
    const buffers = this.noiseBuffers;
    const dest = this.stepsMoodGain ?? this.masterGain;
    if (!ctx || !buffers || !dest) return;
    if (this.isRelaxMode && this.stepsMoodGain && this.stepsMoodGain.gain.value < 0.002) return;

    const outputNode = this.createOptionalPanner(ctx, 0.1, dest);
    const offset = Math.random() * 3.4;

    const src = ctx.createBufferSource();
    src.buffer = buffers.pink;

    const woodBp = ctx.createBiquadFilter();
    woodBp.type = 'bandpass';
    woodBp.frequency.value = clamp(jitter(428, 0.11), 375, 485);
    woodBp.Q.value = jitter(3.1, 0.12);

    const warmLp = ctx.createBiquadFilter();
    warmLp.type = 'lowpass';
    warmLp.frequency.value = 1150;

    const gain = ctx.createGain();
    const peak = jitter(0.115, 0.12) * (this.stepsVolume / 0.45);
    const decay = jitter(0.035, 0.1);

    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(peak, when + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0004, when + 0.004 + decay);

    src.connect(woodBp);
    woodBp.connect(warmLp);
    warmLp.connect(gain);
    gain.connect(outputNode);

    src.start(when, offset, decay + 0.025);
    src.onended = () => {
      try {
        src.disconnect();
        woodBp.disconnect();
        warmLp.disconnect();
        gain.disconnect();
        if (outputNode !== dest) outputNode.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  // =========================================================================
  // 3. DISTANT RANDOM MEADOW BIRDS (15–40s intervals)
  // =========================================================================
  private scheduleNextBird(): void {
    this.stopBirdTimer();
    if (!this.isMasterAudible() || this.birdsVolume <= 0.0001) return;

    // Completely random interval between 15 and 40 seconds
    const delayMs = (15 + Math.random() * 25) * 1000;
    this.birdTimer = window.setTimeout(() => {
      this.birdTimer = null;
      if (!this.isMasterAudible() || this.birdsVolume <= 0.0001) return;
      if (this.ctx && this.ctx.state === 'running') {
        this.playDistantBirdPhrase();
      }
      this.scheduleNextBird();
    }, delayMs);
  }

  private stopBirdTimer(): void {
    if (this.birdTimer !== null) {
      window.clearTimeout(this.birdTimer);
      this.birdTimer = null;
    }
  }

  /**
   * Very soft, far-away pastoral steppe bird motif (2–3 delicate gliding notes,
   * filtered softly and panned across the open horizon so it stays serene and distant).
   */
  private playDistantBirdPhrase(): void {
    const ctx = this.ctx;
    const dest = this.masterGain;
    if (!ctx || !dest) return;

    const now = ctx.currentTime + 0.05;
    const pan = (Math.random() * 2 - 1) * 0.58;
    const panner = this.createOptionalPanner(ctx, pan, dest);

    const distanceLp = ctx.createBiquadFilter();
    distanceLp.type = 'lowpass';
    distanceLp.frequency.value = 2600 + Math.random() * 700;
    distanceLp.Q.value = 0.5;
    distanceLp.connect(panner);

    const noteCount = Math.random() < 0.55 ? 2 : 3;
    const baseFreq = 2150 + Math.random() * 780;
    let cursor = now;

    const birdScale = this.birdsVolume / 0.3;
    for (let i = 0; i < noteCount; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const noteDur = 0.11 + Math.random() * 0.09;
      const startF = baseFreq * (1 + (Math.random() * 0.16 - 0.08));
      const endF = startF * (i % 2 === 0 ? 1.16 : 0.84);

      osc.frequency.setValueAtTime(startF, cursor);
      osc.frequency.exponentialRampToValueAtTime(endF, cursor + noteDur);

      const env = ctx.createGain();
      const peak = (0.014 + Math.random() * 0.01) * birdScale;
      env.gain.setValueAtTime(0.0001, cursor);
      env.gain.linearRampToValueAtTime(peak, cursor + noteDur * 0.28);
      env.gain.exponentialRampToValueAtTime(0.0002, cursor + noteDur);

      osc.connect(env);
      env.connect(distanceLp);

      osc.start(cursor);
      osc.stop(cursor + noteDur + 0.02);

      const isLast = i === noteCount - 1;
      osc.onended = () => {
        try {
          osc.disconnect();
          env.disconnect();
          if (isLast) {
            distanceLp.disconnect();
            if (panner !== dest) panner.disconnect();
          }
        } catch {
          // Ignore
        }
      };

      cursor += noteDur + 0.07 + Math.random() * 0.08;
    }
  }

  private createOptionalPanner(
    ctx: AudioContext,
    pan: number,
    dest: AudioNode
  ): AudioNode {
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -1, 1);
      panner.connect(dest);
      return panner;
    }
    return dest;
  }
}
