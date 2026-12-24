/**
 * Dry, Reverb-Free Natural Micro-UI Sound Engine for Menzil.
 *
 * Acoustic Red Lines:
 * - 100% dry & close-mic (ZERO reverb, ZERO delay tails, ZERO sharp digital clicks/beeps).
 * - Whisper-quiet (0.08–0.18 peak gain) so ambient venue audio always remains undisturbed.
 * - Completely silent when user preference ("Doğal Arayüz Sesleri") is OFF OR when the
 *   app's master sound is muted.
 * - Reuses the shared MenzilAudioEngine AudioContext when bound (falling back lazily on
 *   first user gesture to an internal AudioContext if needed).
 * - Silently probes optional local samples at `${BASE_URL}sounds/<name>.{mp3,ogg,wav}` once
 *   per key without blocking the gesture or logging errors; uses clean offline Web Audio
 *   synthesis whenever no file is present.
 */

type UiSoundKey = 'dokun-ahsap' | 'baslat-tok' | 'kagit-gecis' | 'mesale-yan';

interface SampleCacheEntry {
  state: 'idle' | 'loading' | 'ready' | 'missing';
  buffer: AudioBuffer | null;
}

const SAMPLE_EXTENSIONS = ['mp3', 'ogg', 'wav'] as const;

let uiSoundsEnabled = true;
let masterAudible = true;
let masterVolumeFactor = 0.72;

let externalContextProvider: (() => AudioContext | null) | null = null;
let fallbackCtx: AudioContext | null = null;
let cachedNoiseCtx: AudioContext | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;

const sampleCache: Record<UiSoundKey, SampleCacheEntry> = {
  'dokun-ahsap': { state: 'idle', buffer: null },
  'baslat-tok': { state: 'idle', buffer: null },
  'kagit-gecis': { state: 'idle', buffer: null },
  'mesale-yan': { state: 'idle', buffer: null },
};

const lastPlayedAt: Record<UiSoundKey, number> = {
  'dokun-ahsap': 0,
  'baslat-tok': 0,
  'kagit-gecis': 0,
  'mesale-yan': 0,
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function getBaseSoundsUrl(): string {
  const base =
    typeof import.meta !== 'undefined' && import.meta.env && typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : '/';
  return base.endsWith('/') ? `${base}sounds/` : `${base}/sounds/`;
}

export function bindUiSoundAudioContextProvider(
  provider: (() => AudioContext | null) | null
): void {
  externalContextProvider = provider;
}

export function setUiSoundsEnabled(enabled: boolean): void {
  uiSoundsEnabled = Boolean(enabled);
}

export function setUiSoundsMasterAudible(audible: boolean, masterVolume?: number): void {
  masterAudible = Boolean(audible);
  if (typeof masterVolume === 'number' && Number.isFinite(masterVolume)) {
    masterVolumeFactor = clamp(masterVolume, 0, 1);
  }
}

function canPlay(key: UiSoundKey, cooldownMs: number): boolean {
  if (!uiSoundsEnabled || !masterAudible || masterVolumeFactor <= 0.001) return false;
  if (typeof document !== 'undefined' && document.hidden) return false;
  const now = nowMs();
  if (now - lastPlayedAt[key] < cooldownMs) return false;
  lastPlayedAt[key] = now;
  return true;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const shared = externalContextProvider?.() ?? null;
    if (shared && shared.state !== 'closed') {
      if (shared.state === 'suspended') {
        void shared.resume().catch(() => {});
      }
      return shared;
    }

    if (!fallbackCtx || fallbackCtx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      fallbackCtx = new AudioCtx();
    }
    if (fallbackCtx.state === 'suspended') {
      void fallbackCtx.resume().catch(() => {});
    }
    return fallbackCtx;
  } catch {
    return null;
  }
}

function getDryNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseCtx === ctx && cachedNoiseBuffer) {
    return cachedNoiseBuffer;
  }
  const durationSec = 0.6;
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  // Subtle pink-tilted dry noise (less harsh hiss than raw white noise)
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    data[i] = clamp((b0 + b1 + b2 + white * 0.24) * 1.45, -1, 1);
  }
  cachedNoiseCtx = ctx;
  cachedNoiseBuffer = buffer;
  return buffer;
}

/**
 * Quietly probes `${BASE_URL}sounds/<key>.{mp3,ogg,wav}` at most once per sound key.
 * Rejects SPA HTML fallbacks safely and never throws or logs warnings when missing.
 */
function probeOptionalSample(ctx: AudioContext, key: UiSoundKey): void {
  const entry = sampleCache[key];
  if (entry.state !== 'idle' || typeof fetch !== 'function') return;
  entry.state = 'loading';

  const baseUrl = getBaseSoundsUrl();
  void (async () => {
    for (const ext of SAMPLE_EXTENSIONS) {
      try {
        const res = await fetch(`${baseUrl}${key}.${ext}`, { cache: 'force-cache' });
        if (!res.ok) continue;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html') || ct.includes('application/json')) continue;
        const arr = await res.arrayBuffer();
        if (arr.byteLength < 128) continue;
        const decoded = await ctx.decodeAudioData(arr.slice(0));
        if (decoded && decoded.duration > 0.01) {
          entry.buffer = decoded;
          entry.state = 'ready';
          return;
        }
      } catch {
        // Silently try next extension or stay on offline Web Audio synthesis
      }
    }
    entry.state = 'missing';
  })();
}

function playDrySampleBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  gainLevel: number,
  playbackRate = 1
): void {
  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.setValueAtTime(playbackRate, now);

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.setValueAtTime(3400, now);
  lpf.Q.setValueAtTime(0.6, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainLevel, now + 0.004);
  const dur = Math.max(0.04, buffer.duration / Math.max(0.5, playbackRate));
  gain.gain.setValueAtTime(gainLevel, now + Math.max(0.01, dur - 0.018));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

  src.connect(lpf);
  lpf.connect(gain);
  gain.connect(ctx.destination);

  src.onended = () => {
    try {
      src.disconnect();
      lpf.disconnect();
      gain.disconnect();
    } catch {
      // Ignore cleanup errors
    }
  };
  src.start(now);
}

/** Scales whisper-quiet base gain gently with master volume while staying in [0.08..0.18]. */
function scaledGain(base: number): number {
  const scale = 0.62 + 0.38 * masterVolumeFactor;
  return clamp(base * scale, 0.055, 0.18);
}

/**
 * `dokun-ahsap` — 50–70 ms muffled walnut wood / tasbih bead touch.
 * Used for task selection, Serbest toggle, task add/delete, venue switch, quote favorite, soft break start.
 */
export function playWoodTap(softness = 1): void {
  if (!canPlay('dokun-ahsap', 45)) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const entry = sampleCache['dokun-ahsap'];
  const amp = clamp(softness, 0.55, 1.05);
  const jitter = 0.96 + Math.random() * 0.08;

  if (entry.state === 'ready' && entry.buffer) {
    playDrySampleBuffer(ctx, entry.buffer, scaledGain(0.125 * amp), jitter);
    return;
  }
  if (entry.state === 'idle') {
    probeOptionalSample(ctx, 'dokun-ahsap');
  }

  try {
    const now = ctx.currentTime;
    const totalDur = 0.062; // ~62 ms (strictly within 50–70 ms)

    // Warm walnut body resonance (short pitch drop, zero digital buzz)
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(325 * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(158 * jitter, now + 0.02);
    osc.frequency.exponentialRampToValueAtTime(132 * jitter, now + totalDur);

    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'lowpass';
    bodyFilter.frequency.setValueAtTime(860 * jitter, now);
    bodyFilter.Q.setValueAtTime(0.75, now);

    const bodyGain = ctx.createGain();
    const peak = scaledGain(0.125 * amp);
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(peak, now + 0.003);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

    osc.connect(bodyFilter);
    bodyFilter.connect(bodyGain);
    bodyGain.connect(ctx.destination);

    // Tiny dry wood-contact grain transient (~11 ms)
    const noise = ctx.createBufferSource();
    noise.buffer = getDryNoiseBuffer(ctx);
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.setValueAtTime(760 * jitter, now);
    noiseFilter.Q.setValueAtTime(1.5, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.linearRampToValueAtTime(peak * 0.42, now + 0.002);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.013);

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(ctx.destination);

    osc.onended = () => {
      try {
        osc.disconnect();
        bodyFilter.disconnect();
        bodyGain.disconnect();
      } catch {
        // Ignore
      }
    };
    noise.onended = () => {
      try {
        noise.disconnect();
        noiseFilter.disconnect();
        noiseGain.disconnect();
      } catch {
        // Ignore
      }
    };

    osc.start(now);
    osc.stop(now + totalDur + 0.008);
    noise.start(now, Math.random() * 0.25, 0.02);
  } catch {
    // Fail silently
  }
}

/**
 * `baslat-tok` — Bismillah (~85 ms warm hollow walnut tap) vs Pause (~65 ms calmer, subdued tap).
 */
export function playStartStopTap(isStart: boolean): void {
  if (!canPlay('baslat-tok', 60)) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const entry = sampleCache['baslat-tok'];
  const jitter = 0.97 + Math.random() * 0.06;

  if (entry.state === 'ready' && entry.buffer) {
    playDrySampleBuffer(
      ctx,
      entry.buffer,
      scaledGain(isStart ? 0.155 : 0.105),
      isStart ? jitter : jitter * 0.88
    );
    return;
  }
  if (entry.state === 'idle') {
    probeOptionalSample(ctx, 'baslat-tok');
  }

  try {
    const now = ctx.currentTime;
    const totalDur = isStart ? 0.085 : 0.065;
    const peak = scaledGain(isStart ? 0.155 : 0.108);

    // Primary hollow wooden desk / rahle knock
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const startHz = (isStart ? 252 : 205) * jitter;
    const endHz = (isStart ? 116 : 102) * jitter;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(endHz, now + (isStart ? 0.026 : 0.02));

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(isStart ? 780 : 540, now);
    lpf.Q.setValueAtTime(0.65, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.0035);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

    osc.connect(lpf);
    lpf.connect(gain);
    gain.connect(ctx.destination);

    // Subtle warm woody harmonic only on Bismillah/Start
    if (isStart) {
      const overtone = ctx.createOscillator();
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(465 * jitter, now);
      overtone.frequency.exponentialRampToValueAtTime(275 * jitter, now + 0.032);

      const ovGain = ctx.createGain();
      ovGain.gain.setValueAtTime(0.0001, now);
      ovGain.gain.linearRampToValueAtTime(peak * 0.22, now + 0.003);
      ovGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);

      overtone.connect(ovGain);
      ovGain.connect(ctx.destination);
      overtone.onended = () => {
        try {
          overtone.disconnect();
          ovGain.disconnect();
        } catch {
          // Ignore
        }
      };
      overtone.start(now);
      overtone.stop(now + 0.05);
    }

    // Short muffled contact transient (13 ms)
    const noise = ctx.createBufferSource();
    noise.buffer = getDryNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isStart ? 620 : 470, now);
    bp.Q.setValueAtTime(1.3, now);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.linearRampToValueAtTime(peak * 0.36, now + 0.0025);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.015);

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(ctx.destination);

    osc.onended = () => {
      try {
        osc.disconnect();
        lpf.disconnect();
        gain.disconnect();
      } catch {
        // Ignore
      }
    };
    noise.onended = () => {
      try {
        noise.disconnect();
        bp.disconnect();
        nGain.disconnect();
      } catch {
        // Ignore
      }
    };

    osc.start(now);
    osc.stop(now + totalDur + 0.008);
    noise.start(now, Math.random() * 0.25, 0.022);
  } catch {
    // Fail silently
  }
}

/**
 * `kagit-gecis` — 120–160 ms dry parchment / paper opening rustle.
 * Used when opening Menzil Defteri, Saklanan Hikmetler, Sound Mixer, or Settings panels.
 */
export function playPaperRustle(): void {
  if (!canPlay('kagit-gecis', 90)) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const entry = sampleCache['kagit-gecis'];
  const jitter = 0.96 + Math.random() * 0.08;

  if (entry.state === 'ready' && entry.buffer) {
    playDrySampleBuffer(ctx, entry.buffer, scaledGain(0.115), jitter);
    return;
  }
  if (entry.state === 'idle') {
    probeOptionalSample(ctx, 'kagit-gecis');
  }

  try {
    const now = ctx.currentTime;
    const totalDur = 0.145; // 145 ms (strictly within 120–160 ms)
    const peak = scaledGain(0.115);

    const noise = ctx.createBufferSource();
    noise.buffer = getDryNoiseBuffer(ctx);

    // Primary dry parchment slide band (soft gentle downward sweep)
    const bpMain = ctx.createBiquadFilter();
    bpMain.type = 'bandpass';
    bpMain.frequency.setValueAtTime(1480 * jitter, now);
    bpMain.frequency.exponentialRampToValueAtTime(980 * jitter, now + totalDur);
    bpMain.Q.setValueAtTime(1.15, now);

    // Cap high frequencies so it never sounds like digital static
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(2450, now);
    lpf.Q.setValueAtTime(0.6, now);

    const mainGain = ctx.createGain();
    mainGain.gain.setValueAtTime(0.0001, now);
    mainGain.gain.linearRampToValueAtTime(peak, now + 0.032);
    mainGain.gain.linearRampToValueAtTime(peak * 0.62, now + 0.085);
    mainGain.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

    // Subtle low-mid paper body rustle
    const bpBody = ctx.createBiquadFilter();
    bpBody.type = 'bandpass';
    bpBody.frequency.setValueAtTime(560 * jitter, now);
    bpBody.Q.setValueAtTime(0.9, now);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(peak * 0.45, now + 0.042);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

    noise.connect(bpMain);
    bpMain.connect(lpf);
    lpf.connect(mainGain);
    mainGain.connect(ctx.destination);

    noise.connect(bpBody);
    bpBody.connect(bodyGain);
    bodyGain.connect(ctx.destination);

    noise.onended = () => {
      try {
        noise.disconnect();
        bpMain.disconnect();
        lpf.disconnect();
        mainGain.disconnect();
        bpBody.disconnect();
        bodyGain.disconnect();
      } catch {
        // Ignore
      }
    };

    noise.start(now, Math.random() * 0.25, totalDur + 0.02);
  } catch {
    // Fail silently
  }
}

/**
 * `mesale-yan` — 0.38–0.45 s gentle, dry match / ember ignition rustle + 1–2 tiny dry crackles.
 * Used when lighting a torch or completing a 100% focus session.
 */
export function playTorchIgnite(): void {
  if (!canPlay('mesale-yan', 180)) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const entry = sampleCache['mesale-yan'];
  const jitter = 0.97 + Math.random() * 0.06;

  if (entry.state === 'ready' && entry.buffer) {
    playDrySampleBuffer(ctx, entry.buffer, scaledGain(0.14), jitter);
    return;
  }
  if (entry.state === 'idle') {
    probeOptionalSample(ctx, 'mesale-yan');
  }

  try {
    const now = ctx.currentTime;
    const totalDur = 0.42; // 0.42 s (strictly within 0.38–0.45 s)
    const peak = scaledGain(0.145);

    // 1) Dry soft ignition sweep (like a match / wick gently catching)
    const breath = ctx.createBufferSource();
    breath.buffer = getDryNoiseBuffer(ctx);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420 * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(1120 * jitter, now + 0.095);
    bp.frequency.exponentialRampToValueAtTime(510 * jitter, now + totalDur);
    bp.Q.setValueAtTime(0.95, now);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(1950, now);
    lpf.Q.setValueAtTime(0.6, now);

    const breathGain = ctx.createGain();
    breathGain.gain.setValueAtTime(0.0001, now);
    breathGain.gain.linearRampToValueAtTime(peak, now + 0.082);
    breathGain.gain.linearRampToValueAtTime(peak * 0.56, now + 0.21);
    breathGain.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

    breath.connect(bp);
    bp.connect(lpf);
    lpf.connect(breathGain);
    breathGain.connect(ctx.destination);

    // 2) Warm low-register dry flame bloom
    const bloom = ctx.createBufferSource();
    bloom.buffer = getDryNoiseBuffer(ctx);
    const lowFilter = ctx.createBiquadFilter();
    lowFilter.type = 'bandpass';
    lowFilter.frequency.setValueAtTime(210 * jitter, now);
    lowFilter.Q.setValueAtTime(0.85, now);

    const bloomGain = ctx.createGain();
    bloomGain.gain.setValueAtTime(0.0001, now);
    bloomGain.gain.linearRampToValueAtTime(peak * 0.48, now + 0.075);
    bloomGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.29);

    bloom.connect(lowFilter);
    lowFilter.connect(bloomGain);
    bloomGain.connect(ctx.destination);

    // 3) Two very quiet, dry ember micro-crackles
    const crackleOffsets = [0.11 + Math.random() * 0.03, 0.23 + Math.random() * 0.05];
    for (let i = 0; i < crackleOffsets.length; i++) {
      const startAt = now + crackleOffsets[i];
      const crk = ctx.createBufferSource();
      crk.buffer = getDryNoiseBuffer(ctx);
      const crkBp = ctx.createBiquadFilter();
      crkBp.type = 'bandpass';
      crkBp.frequency.setValueAtTime((1520 + i * 380) * jitter, startAt);
      crkBp.Q.setValueAtTime(2.6, startAt);

      const crkGain = ctx.createGain();
      const crkPeak = peak * (i === 0 ? 0.34 : 0.26);
      crkGain.gain.setValueAtTime(0.0001, startAt);
      crkGain.gain.linearRampToValueAtTime(crkPeak, startAt + 0.0015);
      crkGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.008);

      crk.connect(crkBp);
      crkBp.connect(crkGain);
      crkGain.connect(ctx.destination);

      crk.onended = () => {
        try {
          crk.disconnect();
          crkBp.disconnect();
          crkGain.disconnect();
        } catch {
          // Ignore
        }
      };
      crk.start(startAt, Math.random() * 0.35, 0.014);
    }

    breath.onended = () => {
      try {
        breath.disconnect();
        bp.disconnect();
        lpf.disconnect();
        breathGain.disconnect();
      } catch {
        // Ignore
      }
    };
    bloom.onended = () => {
      try {
        bloom.disconnect();
        lowFilter.disconnect();
        bloomGain.disconnect();
      } catch {
        // Ignore
      }
    };

    breath.start(now, Math.random() * 0.12, totalDur + 0.02);
    bloom.start(now, Math.random() * 0.15, 0.32);
  } catch {
    // Fail silently
  }
}
