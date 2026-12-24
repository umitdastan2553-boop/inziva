import { VenueSoundChannelId } from '../types/menzil';
import { HYBRID_SOUND_MANIFEST, HybridSoundSpec } from './soundManifest';

export type HybridSoundStatus = 'unknown' | 'real' | 'synthetic';

export interface HybridLoadResult {
  buffer: AudioBuffer | null;
  url: string;
  shortName: string;
  reason?: string;
  aborted?: boolean;
}

interface RawFetchOutcome {
  bytes: ArrayBuffer | null;
  reason?: string;
}

interface DecodedCacheEntry {
  buffer: AudioBuffer | null;
  reason?: string;
}

type StatusListener = () => void;

// Raw ArrayBuffer cache shared across AudioContexts (MenzilAudioEngine & WalkingAudioEngine)
const rawBytesCache = new Map<VenueSoundChannelId, RawFetchOutcome>();
const inflightRawFetch = new Map<VenueSoundChannelId, Promise<RawFetchOutcome>>();

// Per-AudioContext decoded AudioBuffer cache (avoids redundant decodeAudioData)
const decodedBufferCache = new WeakMap<AudioContext, Map<VenueSoundChannelId, DecodedCacheEntry>>();

// Reactive store of verified real-audio channels for subtle UI badge inside Atmosfer panel
const channelStatusMap = new Map<VenueSoundChannelId, HybridSoundStatus>();
const statusListeners = new Set<StatusListener>();
let statusSnapshot: Readonly<Partial<Record<VenueSoundChannelId, HybridSoundStatus>>> = {};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function setChannelStatus(id: VenueSoundChannelId, next: HybridSoundStatus): void {
  if (channelStatusMap.get(id) === next) return;
  channelStatusMap.set(id, next);
  const rebuilt: Partial<Record<VenueSoundChannelId, HybridSoundStatus>> = {};
  for (const [k, v] of channelStatusMap.entries()) {
    rebuilt[k] = v;
  }
  statusSnapshot = rebuilt;
  for (const listener of statusListeners) {
    listener();
  }
}

export function subscribeHybridSoundStatus(listener: StatusListener): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

export function getHybridSoundStatusSnapshot(): Readonly<
  Partial<Record<VenueSoundChannelId, HybridSoundStatus>>
> {
  return statusSnapshot;
}

export function getHybridSoundSpec(id: VenueSoundChannelId): HybridSoundSpec {
  return HYBRID_SOUND_MANIFEST[id];
}

export function getHybridSoundShortName(id: VenueSoundChannelId): string {
  const url = HYBRID_SOUND_MANIFEST[id].url;
  const filename = url.split('/').pop() ?? id;
  return filename.replace(/\.[^.]+$/, '');
}

/**
 * Single clean diagnostic log whenever a channel actually starts playing.
 * Zero extra UI chrome — strictly console visibility for verifying real vs. fallback audio.
 */
export function logHybridChannelStart(
  id: VenueSoundChannelId,
  isReal: boolean,
  reason?: string
): void {
  const spec = HYBRID_SOUND_MANIFEST[id];
  const shortName = getHybridSoundShortName(id);
  if (isReal) {
    console.info(`[Menzil Audio] ${shortName} → GERÇEK SES (${spec.url})`);
  } else {
    console.warn(
      `[Menzil Audio] ${shortName} → SENTETİK YEDEK (sebep: ${reason ?? 'dosya bulunamadı'})`
    );
  }
}

/**
 * Quick guard to reject Vite/SPA HTML fallback responses (which return HTTP 200 + index.html
 * when an audio file is missing in `public/sounds/`).
 */
function looksLikeHtmlOrTextPayload(bytes: ArrayBuffer): boolean {
  if (bytes.byteLength < 64) return true;
  const view = new Uint8Array(bytes, 0, Math.min(64, bytes.byteLength));
  let idx = 0;
  while (
    idx < view.length &&
    (view[idx] === 0x20 ||
      view[idx] === 0x09 ||
      view[idx] === 0x0a ||
      view[idx] === 0x0d ||
      view[idx] === 0xef ||
      view[idx] === 0xbb ||
      view[idx] === 0xbf)
  ) {
    idx += 1;
  }
  // HTML starts with '<' (0x3C), JSON with '{' (0x7B) or '[' (0x5B)
  if (idx < view.length) {
    const ch = view[idx];
    if (ch === 0x3c || ch === 0x7b || ch === 0x5b) {
      return true;
    }
  }
  return false;
}

function isAcceptableAudioContentType(rawHeader: string | null): boolean {
  if (!rawHeader) return true;
  const ct = rawHeader.toLowerCase().split(';')[0].trim();
  if (!ct) return true;
  if (ct.startsWith('audio/')) return true;
  if (ct === 'application/ogg' || ct === 'application/octet-stream') return true;
  return false;
}

/**
 * Races an async task against a caller's AbortSignal WITHOUT cancelling the shared fetch
 * (so a React StrictMode unmount on mount #1 does not abort the download for mount #2).
 */
function raceWithAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal
): Promise<{ aborted: true } | { aborted: false; value: T }> {
  if (!signal) {
    return promise.then((value) => ({ aborted: false as const, value }));
  }
  if (signal.aborted) {
    return Promise.resolve({ aborted: true as const });
  }
  return new Promise((resolve) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      resolve({ aborted: true as const });
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        if (settled) return;
        settled = true;
        resolve({ aborted: false as const, value });
      },
      () => {
        signal.removeEventListener('abort', onAbort);
        if (settled) return;
        settled = true;
        resolve({ aborted: true as const });
      }
    );
  });
}

async function fetchVerifiedRawAudio(id: VenueSoundChannelId): Promise<RawFetchOutcome> {
  const cached = rawBytesCache.get(id);
  if (cached) {
    return cached;
  }

  const existing = inflightRawFetch.get(id);
  if (existing) return existing;

  const spec = HYBRID_SOUND_MANIFEST[id];
  const candidateUrls = [spec.url, ...(spec.fallbackUrls ?? [])];
  const task = (async (): Promise<RawFetchOutcome> => {
    let lastReason = 'dosya bulunamadı';
    try {
      for (const candidateUrl of candidateUrls) {
        try {
          const response = await fetch(candidateUrl, { cache: 'default' });
          if (!response.ok) {
            lastReason = `HTTP ${response.status} (dosya bulunamadı)`;
            continue;
          }

          const contentType = response.headers.get('content-type');
          if (!isAcceptableAudioContentType(contentType)) {
            const ctShort = contentType ? contentType.split(';')[0].trim() : 'bilinmiyor';
            lastReason = `dosya bulunamadı (Content-Type: ${ctShort})`;
            continue;
          }

          const buffer = await response.arrayBuffer();
          if (looksLikeHtmlOrTextPayload(buffer)) {
            lastReason = 'dosya bulunamadı (HTML/metin yanıtı)';
            continue;
          }

          const outcome: RawFetchOutcome = { bytes: buffer };
          rawBytesCache.set(id, outcome);
          return outcome;
        } catch {
          lastReason = 'yerel ses yüklenemedi';
        }
      }

      const outcome: RawFetchOutcome = {
        bytes: null,
        reason: lastReason,
      };
      rawBytesCache.set(id, outcome);
      setChannelStatus(id, 'synthetic');
      return outcome;
    } finally {
      inflightRawFetch.delete(id);
    }
  })();

  inflightRawFetch.set(id, task);
  return task;
}

/**
 * Synchronously returns an already-resolved hybrid result for `(ctx, id)` if available:
 * - `{ buffer: AudioBuffer, ... }` -> verified real sound ready for immediate playback
 * - `{ buffer: null, reason, ... }` -> already confirmed missing/invalid (safe to start synthetic immediately)
 * - `undefined` -> not resolved yet; caller MUST wait for `loadHybridAudioBuffer` before starting synthetic!
 */
export function getCachedHybridResult(
  ctx: AudioContext,
  id: VenueSoundChannelId
): HybridLoadResult | undefined {
  const spec = HYBRID_SOUND_MANIFEST[id];
  const shortName = getHybridSoundShortName(id);

  const ctxMap = decodedBufferCache.get(ctx);
  if (ctxMap && ctxMap.has(id)) {
    const entry = ctxMap.get(id)!;
    return {
      buffer: entry.buffer,
      url: spec.url,
      shortName,
      reason: entry.reason,
    };
  }

  const raw = rawBytesCache.get(id);
  if (raw && raw.bytes === null) {
    return {
      buffer: null,
      url: spec.url,
      shortName,
      reason: raw.reason,
    };
  }

  return undefined;
}

/**
 * Safely fetches, Content-Type validates, and decodes a real audio file for `id`.
 * Supports AbortSignal so cancelled/stale callers exit cleanly without triggering fallback
 * or poisoning the shared cache.
 */
export async function loadHybridAudioBuffer(
  ctx: AudioContext,
  id: VenueSoundChannelId,
  signal?: AbortSignal
): Promise<HybridLoadResult> {
  const spec = HYBRID_SOUND_MANIFEST[id];
  const shortName = getHybridSoundShortName(id);

  if (signal?.aborted) {
    return { buffer: null, url: spec.url, shortName, aborted: true };
  }

  let ctxMap = decodedBufferCache.get(ctx);
  if (!ctxMap) {
    ctxMap = new Map<VenueSoundChannelId, DecodedCacheEntry>();
    decodedBufferCache.set(ctx, ctxMap);
  }

  if (ctxMap.has(id)) {
    const entry = ctxMap.get(id)!;
    return { buffer: entry.buffer, url: spec.url, shortName, reason: entry.reason };
  }

  const fetchRace = await raceWithAbort(fetchVerifiedRawAudio(id), signal);
  if (fetchRace.aborted || signal?.aborted) {
    return { buffer: null, url: spec.url, shortName, aborted: true };
  }

  const rawOutcome = fetchRace.value;
  if (!rawOutcome.bytes) {
    const reason = rawOutcome.reason ?? 'dosya bulunamadı';
    ctxMap.set(id, { buffer: null, reason });
    setChannelStatus(id, 'synthetic');
    return { buffer: null, url: spec.url, shortName, reason };
  }

  if (ctx.state === 'closed') {
    return { buffer: null, url: spec.url, shortName, aborted: true };
  }

  try {
    // Always pass a fresh copy because decodeAudioData detaches the ArrayBuffer
    const decodePromise = ctx.decodeAudioData(rawOutcome.bytes.slice(0));
    const decodeRace = await raceWithAbort(decodePromise, signal);
    if (decodeRace.aborted || signal?.aborted) {
      return { buffer: null, url: spec.url, shortName, aborted: true };
    }

    const decoded = decodeRace.value;
    if (!decoded || !Number.isFinite(decoded.duration) || decoded.duration < 0.15) {
      const reason = 'decodeAudioData hatası (geçersiz ses süresi)';
      ctxMap.set(id, { buffer: null, reason });
      setChannelStatus(id, 'synthetic');
      return { buffer: null, url: spec.url, shortName, reason };
    }

    ctxMap.set(id, { buffer: decoded });
    setChannelStatus(id, 'real');
    return { buffer: decoded, url: spec.url, shortName };
  } catch {
    if (signal?.aborted || (ctx.state as AudioContextState) === 'closed') {
      return { buffer: null, url: spec.url, shortName, aborted: true };
    }
    const reason = 'decodeAudioData hatası (desteklenmeyen veya bozuk dosya)';
    rawBytesCache.set(id, { bytes: null, reason });
    ctxMap.set(id, { buffer: null, reason });
    setChannelStatus(id, 'synthetic');
    return { buffer: null, url: spec.url, shortName, reason };
  }
}

/**
 * Equal-power cosine/sine curve caches for ultra-smooth, click-free 1.5–2s loop crossfades.
 */
const FADE_CURVE_STEPS = 64;
const FADE_IN_CURVE = new Float32Array(FADE_CURVE_STEPS);
const FADE_OUT_CURVE = new Float32Array(FADE_CURVE_STEPS);
for (let i = 0; i < FADE_CURVE_STEPS; i++) {
  const t = i / (FADE_CURVE_STEPS - 1);
  FADE_IN_CURVE[i] = Math.sin(t * Math.PI * 0.5);
  FADE_OUT_CURVE[i] = Math.cos(t * Math.PI * 0.5);
}

/**
 * Seamless overlapping A/B crossfade loop player for continuous real ambient audio files.
 *
 * - Strictly maintains a single A/B crossfade pair (never more than 2 simultaneous voices:
 *   outgoing pass + incoming crossfade pass).
 * - Overlaps each loop boundary by `1.5–2.0s` using equal-power sin/cos gain curves so
 *   there is NEVER a click, dip, or abrupt cut when returning to the beginning of a track.
 * - Routes directly into the caller's Web Audio `GainNode` (preserving Master Volume,
 *   channel slider, wind swells, and 50ms linear hard-mute).
 */
export class SeamlessBufferLooper {
  private ctx: AudioContext;
  private buffer: AudioBuffer;
  private destination: AudioNode;
  private fadeSec: number;
  private trimGain: number;
  /** Active musical duration in seconds (trimmed before any trailing fade-out silence) */
  private effectiveDuration: number;

  private activeVoices = new Set<{ src: AudioBufferSourceNode; gain: GainNode }>();
  private lookaheadTimer: number | null = null;
  private nextStartTime = 0;
  private started = false;
  private stopped = false;
  private useNativeLoop = false;

  constructor(
    ctx: AudioContext,
    buffer: AudioBuffer,
    destination: AudioNode,
    crossfadeSec = 1.85,
    trimGain = 1.0,
    trimTrailingSilence = false
  ) {
    this.ctx = ctx;
    this.buffer = buffer;
    this.destination = destination;
    this.trimGain = clamp(trimGain, 0, 1.5);

    const rawDur = buffer.duration;
    this.effectiveDuration = trimTrailingSilence
      ? SeamlessBufferLooper.detectActiveEndSeconds(buffer)
      : rawDur;

    const dur = this.effectiveDuration;
    if (dur < 1.2) {
      this.useNativeLoop = true;
      this.fadeSec = 0;
    } else {
      const maxSafeFade = dur * 0.3;
      this.fadeSec = clamp(Math.min(crossfadeSec, maxSafeFade), 0.15, 3.0);
    }
  }

  /**
   * Scans backwards in 100ms RMS windows from the end of an AudioBuffer to find
   * where musical content ends before a fade-out/silence tail (so loop crossfades
   * bridge seamlessly without any quiet gap).
   */
  private static detectActiveEndSeconds(buffer: AudioBuffer): number {
    const sr = buffer.sampleRate;
    const totalFrames = buffer.length;
    if (totalFrames <= sr * 3) return buffer.duration;

    const data = buffer.getChannelData(0);
    const winFrames = Math.max(1, Math.floor(sr * 0.1));
    const rmsThreshold = 0.016;
    const minKeepFrames = Math.floor(totalFrames * 0.65);

    for (let end = totalFrames; end > minKeepFrames; end -= winFrames) {
      const start = Math.max(0, end - winFrames);
      let sumSq = 0;
      const stride = 4;
      let count = 0;
      for (let i = start; i < end; i += stride) {
        const s = data[i];
        sumSq += s * s;
        count += 1;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, count));
      if (rms >= rmsThreshold) {
        // Leave a tiny 0.25s natural tail past the last audible beat for the crossfade to glide over
        return Math.min(buffer.duration, end / sr + 0.25);
      }
    }

    return buffer.duration;
  }

  public start(fadeInSec = 0.2): void {
    if (this.started || this.stopped) return;
    this.started = true;

    const now = this.ctx.currentTime + 0.02;

    if (this.useNativeLoop) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffer;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(this.trimGain, now + Math.max(0.05, fadeInSec));
      src.connect(g);
      g.connect(this.destination);
      src.start(now);
      this.activeVoices.add({ src, gain: g });
      return;
    }

    // Schedule the first pass cleanly at t=0 with gentle entry fade
    this.schedulePass(now, Math.min(Math.max(0.08, fadeInSec), this.fadeSec));
    const step = Math.max(0.35, this.effectiveDuration - this.fadeSec);
    this.nextStartTime = now + step;

    this.lookaheadTimer = window.setInterval(() => {
      this.tickScheduler();
    }, 250);
    this.tickScheduler();
  }

  private tickScheduler(): void {
    if (this.stopped) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const step = Math.max(0.35, this.effectiveDuration - this.fadeSec);
    // Tight lookahead ensures strictly one incoming voice is queued ahead of the active pass
    const lookaheadHorizon = now + Math.max(0.65, this.fadeSec + 0.45);

    // Recover gracefully if browser tab slept and currentTime jumped past nextStartTime
    if (this.nextStartTime < now - 0.15) {
      this.nextStartTime = now + 0.05;
    }

    while (this.nextStartTime < lookaheadHorizon && this.activeVoices.size < 2) {
      this.schedulePass(this.nextStartTime, this.fadeSec);
      this.nextStartTime += step;
    }
  }

  private schedulePass(startTime: number, fadeInSec: number): void {
    if (this.stopped) return;
    const dur = this.effectiveDuration;
    const fadeOutSec = this.fadeSec;
    const fadeOutStart = startTime + Math.max(fadeInSec + 0.05, dur - fadeOutSec);

    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.loop = false;

    const voiceGain = this.ctx.createGain();
    const peak = this.trimGain;

    try {
      voiceGain.gain.setValueAtTime(0, startTime);
      if (fadeInSec >= 0.05) {
        const scaledIn = new Float32Array(FADE_CURVE_STEPS);
        for (let i = 0; i < FADE_CURVE_STEPS; i++) {
          scaledIn[i] = FADE_IN_CURVE[i] * peak;
        }
        voiceGain.gain.setValueCurveAtTime(scaledIn, startTime, fadeInSec);
      } else {
        voiceGain.gain.linearRampToValueAtTime(peak, startTime + 0.04);
      }

      const scaledOut = new Float32Array(FADE_CURVE_STEPS);
      for (let i = 0; i < FADE_CURVE_STEPS; i++) {
        scaledOut[i] = FADE_OUT_CURVE[i] * peak;
      }
      voiceGain.gain.setValueCurveAtTime(scaledOut, fadeOutStart, fadeOutSec);
    } catch {
      voiceGain.gain.setValueAtTime(peak, startTime);
    }

    src.connect(voiceGain);
    voiceGain.connect(this.destination);

    const voice = { src, gain: voiceGain };
    this.activeVoices.add(voice);

    src.onended = () => {
      this.activeVoices.delete(voice);
      try {
        src.disconnect();
        voiceGain.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    };

    try {
      src.start(startTime, 0, dur);
    } catch {
      this.activeVoices.delete(voice);
      try {
        src.disconnect();
        voiceGain.disconnect();
      } catch {
        // Ignore
      }
    }
  }

  /**
   * Immediately halts all future scheduled loops and disconnects all active buffer sources.
   * Caller's channel GainNode handles the 50ms click-free fade to 0 before calling `stop()`.
   */
  public stop(): void {
    if (this.stopped) return;
    this.stopped = true;

    if (this.lookaheadTimer !== null) {
      window.clearInterval(this.lookaheadTimer);
      this.lookaheadTimer = null;
    }

    for (const voice of Array.from(this.activeVoices)) {
      try {
        voice.src.onended = null;
        voice.src.stop();
      } catch {
        // Already stopped
      }
      try {
        voice.src.disconnect();
      } catch {
        // Ignore
      }
      try {
        voice.gain.disconnect();
      } catch {
        // Ignore
      }
    }
    this.activeVoices.clear();
  }
}
