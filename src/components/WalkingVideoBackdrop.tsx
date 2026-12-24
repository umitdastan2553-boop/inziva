import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  drawDriftingSkyClouds,
  drawHorizonGlidingBirds,
  drawSubtleSunlightBreath,
  prefersReducedMotion,
} from '../engine/natureLifeRenderer';
import {
  createRareTimedEventState,
  stepRareTimedEvent,
} from '../engine/rareNatureEventBus';
import { computeCoverStageRect } from '../engine/sceneStageMath';
import { getSeherMistTextures } from '../engine/seherMistTextures';
import {
  DEFAULT_WALKING_BPM,
  DEFAULT_WALKING_PHASE,
  WalkingAudioEngine,
} from '../engine/walkingAudioEngine';
import { PomodoroMode, SkyTimeMode, TimerStatus, WeatherMode } from '../types/menzil';
import {
  readRelaxModeTarget,
  stepAudioReactivity,
  subscribeRelaxModeChange,
} from '../utils/audioReactivity';
import { SceneStage } from './SceneStage';
import type { LiveTimerClock } from '../engine/steppeScene';
import {
  isCapacitorNative,
  isMobileOrNativePlatform,
  subscribeAppStateChange,
} from '../utils/nativeBridge';

const walkingRisingBirdEvent = createRareTimedEventState(180, 300);

const VIDEO_SRC = `${import.meta.env.BASE_URL || './'}yuruyus-3p.mp4`;
export const DEFAULT_WALKING_TRIM_START = 0.3;
export const DEFAULT_WALKING_TRIM_END = 0.3;
export const MIN_WALKING_TRIM = 0.0;
export const MAX_WALKING_TRIM = 2.5;

// Clean tail skip ensures any end-of-clip stutter/jump (last ~0.65s) is always skipped
const MIN_TAIL_SKIP_SEC = 0.65;
// Standby video pre-rolls silently 1.5s before loopEnd; mist wave begins simultaneously (~1.2s before peak)
const PREROLL_LEAD_SEC = 1.5;
// Smoothstep A/B opacity crossfade occurs inside the densest 1.2s core of the mist wave
const CROSSFADE_DURATION_SEC = 1.2;
// Total drifting mist wave lifespan from soft left entry -> center peak -> soft right dissipation
const MIST_WAVE_DURATION_SEC = 3.0;
const FALLBACK_DURATION_SEC = 8.0;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function smoothRange(edge0: number, edge1: number, x: number): number {
  return smoothstep((x - edge0) / (edge1 - edge0));
}

function resolveLoopBounds(
  duration: number,
  trimStart: number,
  trimEnd: number
): {
  safeStart: number;
  loopEnd: number;
  preRollStart: number;
  fadeStart: number;
} {
  const validDur =
    Number.isFinite(duration) && duration > 2.5 ? duration : FALLBACK_DURATION_SEC;
  const safeStart = clamp(trimStart, 0, Math.max(0, validDur - 2.4));
  const effectiveTrimEnd = Math.max(
    MIN_TAIL_SKIP_SEC,
    clamp(trimEnd, 0, Math.max(0, validDur - 2.4))
  );
  const loopEnd = Math.max(safeStart + 2.0, validDur - effectiveTrimEnd);
  const fadeStart = Math.max(safeStart + 0.35, loopEnd - CROSSFADE_DURATION_SEC);
  const preRollStart = Math.max(safeStart + 0.15, loopEnd - PREROLL_LEAD_SEC);
  return { safeStart, loopEnd, preRollStart, fadeStart };
}

export interface WalkingVideoHandle {
  startWithUserGesture: (audioEnabled: boolean, volume: number) => void;
  pauseAll: () => void;
  resetToFirstFrame: () => void;
  syncAudioNow: (audioEnabled: boolean, volume: number) => void;
}

interface WalkingVideoBackdropProps {
  status: TimerStatus;
  audioEnabled: boolean;
  volume: number; // 0..1
  stepBpm?: number; // 50..90 (default 68)
  stepPhase?: number; // -0.5..+0.5 seconds (default 0)
  trimStart?: number; // 0.0..2.5 seconds (default 0.30)
  trimEnd?: number; // 0.0..2.5 seconds (default 0.30)
  windVolume?: number; // 0..1 (default 0.75)
  stepsVolume?: number; // 0..1 (default 0.85)
  birdsVolume?: number; // 0..1 (default 0.70)
  skyTimeMode: SkyTimeMode;
  weather: WeatherMode;
  pomodoroMode?: PomodoroMode;
  workProgress: number; // 0..1
  timingRef?: { current: LiveTimerClock };
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  depth: number;
  alpha: number;
}

/**
 * Lightweight, delicate rain overlay strictly for the Yürüyüş video when `weather === 'yagmur'`.
 * Zero snow or other synthetic particles.
 */
function WalkingRainCanvas({ active, isNight }: { active: boolean; isNight: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const dropCount = 92;
    const drops: RainDrop[] = Array.from({ length: dropCount }, (_, i) => {
      const depth = i % 2 === 0 ? 0.55 + Math.random() * 0.25 : 0.85 + Math.random() * 0.35;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        len: (13 + Math.random() * 14) * depth,
        speed: (520 + Math.random() * 280) * depth,
        depth,
        alpha: (0.14 + Math.random() * 0.16) * (depth > 0.8 ? 1.1 : 0.82),
      };
    });

    let lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'round';
      const nightDim = isNight ? 0.72 : 1;

      for (let i = 0; i < drops.length; i++) {
        const d = drops[i];
        d.x += d.speed * 0.15 * dt;
        d.y += d.speed * dt;
        if (d.y > height + 30) {
          d.y = -24 - Math.random() * 40;
          d.x = Math.random() * (width + 120) - 90;
        }
        if (d.x > width + 40) {
          d.x -= width + 80;
        }
        ctx.strokeStyle = `rgba(214, 228, 242, ${(d.alpha * nightDim).toFixed(3)})`;
        ctx.lineWidth = d.depth > 0.8 ? 1.05 : 0.72;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x + d.len * 0.15, d.y + d.len);
        ctx.stroke();
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [active, isNight]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 z-[4] h-full w-full pointer-events-none select-none"
    />
  );
}

/**
 * Lightweight, timer-independent upper-sky nature life overlay for Yürüyüş:
 * - Renders at z-[1] right above the walking video and beneath the Seher Sisi fog layers,
 *   so drifting clouds and distant horizon-fading gliding birds naturally emerge as morning
 *   fog clears into Kuşluk clarity.
 * - Throttled (~30fps) for low GPU/battery footprint alongside video playback and strictly
 *   honors `prefers-reduced-motion: reduce`.
 */
function WalkingSkyNatureCanvas({
  isNight,
  isSunset,
  isRain,
  isMistWeather,
}: {
  isNight: boolean;
  isSunset: boolean;
  isRain: boolean;
  isMistWeather: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const envRef = useRef({ isNight, isSunset, isRain, isMistWeather });
  envRef.current = { isNight, isSunset, isRain, isMistWeather };

  useEffect(() => {
    const reducedMotion = prefersReducedMotion();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      // Only allocate canvas for upper sky & far treeline band (top 56% of viewport)
      const bandH = Math.max(1, Math.ceil(height * 0.56));
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(bandH * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    let lastDraw = 0;
    let lastStepMs = performance.now();
    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (now - lastDraw < (reducedMotion ? 50 : 32)) return; // calm ~30fps cap (20fps in reduced-motion)
      lastDraw = now;

      const dt = clamp((now - lastStepMs) / 1000, 0.001, 0.12);
      lastStepMs = now;

      // Keep Focus <-> Break relaxFactor advancing smoothly even while video is paused/idle
      stepAudioReactivity(dt);

      const bandH = Math.ceil(height * 0.56);
      ctx.clearRect(0, 0, width, bandH);

      const {
        isNight: nightNow,
        isSunset: sunsetNow,
        isRain: rainNow,
        isMistWeather: mistNow,
      } = envRef.current;

      const windTime = now * 0.001;
      const nightF = nightNow ? 1 : 0;
      const goldenF = sunsetNow ? 0.85 : 0.14;
      const overcastF = rainNow ? 0.72 : mistNow ? 0.32 : 0;

      if (!reducedMotion) {
        // 1. Ultra-slow upper-sky drifting clouds
        drawDriftingSkyClouds({
          ctx,
          regionX: 0,
          regionY: 0,
          regionW: width,
          regionH: height * 0.42,
          windTime,
          windStrength: rainNow ? 0.62 : 0.44,
          nightF,
          goldenF,
          overcastF,
          opacityScale: 0.74,
          reducedMotion: false,
        });

        // 2. Subtle natural cloud-passing sunlight brightness breath
        drawSubtleSunlightBreath(
          ctx,
          width * 0.58,
          height * 0.22,
          Math.max(width, height) * 0.42,
          windTime,
          nightF,
          goldenF,
          overcastF,
          0.82,
          false
        );

        // 3. Distant gliding birds that shrink & dissolve naturally into the horizon haze
        drawHorizonGlidingBirds({
          ctx,
          toScreenX: (nx) => nx * width,
          toScreenY: (ny) => ny * height,
          scalePx: height,
          windTime,
          nightF,
          goldenF,
          overcastF,
          skyCorridor: {
            startX: 0.12,
            endX: 0.88,
            minY: 0.08,
            maxY: 0.24,
            horizonX: 0.52,
            horizonY: 0.41,
          },
          seedOffset: 7.4,
          birdCount: 2,
          reducedMotion: false,
        });
      }

      // 4. RARE NATURE MOMENT (every 3–5 min, or Shift+Alt+N):
      //    Single small natural dark-silhouette bird rising gently from the distant treeline
      //    at the far end of the path and dissolving smoothly into the upper dawn mist (6–9s).
      //    Strictly clamped inside `visibleBounds` so portrait phones never clip it off-frame!
      const riseProg = stepRareTimedEvent({
        scene: 'walking',
        state: walkingRisingBirdEvent,
        dt,
        minIntervalSec: 180,
        maxIntervalSec: 300,
        minDurationSec: 6.5,
        maxDurationSec: 9.0,
        canTriggerNaturally: !nightNow && !rainNow,
        canTriggerManually: true,
      });

      if (riseProg >= 0) {
        const stageRect = computeCoverStageRect(width, height, 1920, 1080, 0.5, 0.5);
        const vb = stageRect.visibleBounds;
        const visSpanX = Math.max(0.18, vb.visibleMaxX - vb.visibleMinX);
        const seed = walkingRisingBirdEvent.seed;
        const dir = Math.sin(seed * 3.1) >= 0 ? 1 : -1;

        // Takeoff strictly along the distant wooded/hilltop line inside visibleBounds
        const startNX = clamp(
          0.5 + (Math.sin(seed * 1.7) * 0.08),
          vb.visibleMinX + visSpanX * 0.24,
          vb.visibleMaxX - visSpanX * 0.24
        );
        const endNX = clamp(
          startNX + dir * visSpanX * 0.28,
          vb.visibleMinX + visSpanX * 0.14,
          vb.visibleMaxX - visSpanX * 0.14
        );
        const startNY = clamp(0.455 + Math.cos(seed * 2.3) * 0.012, vb.visibleMinY + 0.25, vb.visibleMaxY - 0.12);
        const endNY = clamp(0.165 + Math.sin(seed * 4.1) * 0.025, vb.visibleMinY + 0.08, startNY - 0.18);

        const u = clamp(riseProg, 0, 1);
        const easeClimb = 1 - Math.pow(1 - u, 1.55);
        // Gentle quadratic arc climbing steadily from distant treeline into the misty dawn sky
        const ctrlNX = (startNX + endNX) * 0.5 + dir * visSpanX * 0.05;
        const ctrlNY = startNY * 0.42 + endNY * 0.58 - 0.035;
        const inv = 1 - easeClimb;
        const curNX = inv * inv * startNX + 2 * inv * easeClimb * ctrlNX + easeClimb * easeClimb * endNX;
        const curNY = inv * inv * startNY + 2 * inv * easeClimb * ctrlNY + easeClimb * easeClimb * endNY;

        const bx = stageRect.offsetX + curNX * stageRect.renderWidth;
        const by = stageRect.offsetY + curNY * stageRect.renderHeight;

        const fadeIn = smoothRange(0.0, 0.14, u);
        const dissolveOut = 1 - smoothRange(0.58, 1.0, u);
        const nightFade = nightNow ? 0.48 : 1.0;
        const birdAlpha = fadeIn * dissolveOut * nightFade * 0.78;

        if (birdAlpha > 0.012) {
          const span = Math.max(4.2, height * 0.0155 * (1.0 - u * 0.42));
          // Natural wingbeats slowing subtly into a serene misty glide as bird rises higher
          const flapFreq = reducedMotion ? 2.2 : 5.4 - u * 1.9;
          const glidePause = reducedMotion ? 0.35 : 0.65 + 0.35 * Math.sin(u * Math.PI * 2.2);
          const wingWave = Math.sin(windTime * flapFreq + seed) * glidePause;
          const tipLift = (-0.16 - wingWave * 0.58) * span * 0.56;
          const midLift = (-0.24 - wingWave * 0.26) * span * 0.38;

          // Blend from dark natural charcoal silhouette at treeline -> pale dawn mist as it climbs
          const hazeMix = clamp(smoothRange(0.25, 0.95, u) * 0.82, 0, 0.85);
          const mistR = nightNow ? 64 : sunsetNow ? 214 : 188;
          const mistG = nightNow ? 76 : sunsetNow ? 182 : 196;
          const mistB = nightNow ? 96 : sunsetNow ? 156 : 204;
          const r = Math.round(36 + (mistR - 36) * hazeMix);
          const g = Math.round(40 + (mistG - 40) * hazeMix);
          const b = Math.round(46 + (mistB - 46) * hazeMix);

          ctx.save();
          ctx.translate(bx, by);
          ctx.rotate(dir * -0.14 + wingWave * 0.05);
          ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${birdAlpha.toFixed(3)})`;
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(birdAlpha * 0.88).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.85, span * 0.13);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          // Subtle tapered bird body
          ctx.beginPath();
          ctx.ellipse(0, span * 0.03, span * 0.17, span * 0.07, 0, 0, Math.PI * 2);
          ctx.fill();

          // Soft double-curved wings
          ctx.beginPath();
          ctx.moveTo(-span, tipLift);
          ctx.quadraticCurveTo(-span * 0.45, midLift, 0, 0);
          ctx.quadraticCurveTo(span * 0.45, midLift, span, tipLift);
          ctx.stroke();
          ctx.restore();
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-x-0 top-0 z-[1] h-[56%] w-full pointer-events-none select-none"
      style={{
        WebkitMaskImage:
          'linear-gradient(180deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 72%, rgba(0,0,0,0) 100%)',
        maskImage:
          'linear-gradient(180deg, rgba(0,0,0,1) 0%, rgba(0,0,0,0.92) 72%, rgba(0,0,0,0) 100%)',
      }}
    />
  );
}

/**
 * RAM-cached dual A/B walking video engine paired with dense progressive "Seher Sisi" atmosphere:
 * - Downloads `/yuruyus-3p.mp4` ONCE into RAM (`Blob` + `URL.createObjectURL`) shared by A & B.
 * - Starts at 0% in deep, matte, eye-resting Seher fog (`#B8C1C8 -> #CFD5DA` + ash-gray,
 *   ~88-94% visual veiling with fixed-radius GPU `backdrop-blur` diffusion so the walker is
 *   barely discernible as a ghostly silhouette within living drifting mist currents).
 * - Clears along a non-linear 4-stage curve:
 *   0%-15% (Zifirî Seher) -> 15%-45% (Silhouette emerges) -> 45%-75% (Thin ribbons + warm
 *   golden-amber `soft-light` dawn) -> 75%-100% (Crisp, razor-sharp Kuşluk clarity & Breaks).
 * - Freezes dissipation ratio when paused (gentle breeze drift continues), returns smoothly
 *   over ~2.6s on reset or new focus start, and synchronizes the loop-seam wave to live mist density.
 */
export const WalkingVideoBackdrop = forwardRef<WalkingVideoHandle, WalkingVideoBackdropProps>(
  function WalkingVideoBackdrop(
    {
      status,
      audioEnabled,
      volume,
      stepBpm = DEFAULT_WALKING_BPM,
      stepPhase = DEFAULT_WALKING_PHASE,
      trimStart = DEFAULT_WALKING_TRIM_START,
      trimEnd = DEFAULT_WALKING_TRIM_END,
      windVolume = 0.45,
      stepsVolume = 0.35,
      birdsVolume = 0.2,
      skyTimeMode,
      weather,
      pomodoroMode = 'focus',
      workProgress,
      timingRef,
    },
    ref
  ) {
    const videoARef = useRef<HTMLVideoElement | null>(null);
    const videoBRef = useRef<HTMLVideoElement | null>(null);
    const videoSwayWrapRef = useRef<HTMLDivElement | null>(null);
    const audioEngineRef = useRef<WalkingAudioEngine | null>(null);
    const stepBpmRef = useRef<number>(stepBpm);
    stepBpmRef.current = stepBpm;

    // Direct DOM refs for 60 FPS GPU-composited loop-transition mist wave (zero React re-renders)
    const mistStageRef = useRef<HTMLDivElement | null>(null);
    const mistLayer1Ref = useRef<HTMLDivElement | null>(null);
    const mistLayer2Ref = useRef<HTMLDivElement | null>(null);
    const mistLayer3Ref = useRef<HTMLDivElement | null>(null);
    const mistBreathRef = useRef<HTMLDivElement | null>(null);
    const seherMistRootRef = useRef<HTMLDivElement | null>(null);
    const mistPlaybackRateRef = useRef<number>(clamp(0.2 + windVolume * 1.1, 0.2, 1.35));

    // Smoothly harmonize Seher low-ground mist drift speed with `walking_wind` slider + Focus/Break relax state
    // Uses Web Animations `playbackRate` so drift speed shifts fluidly with zero phase jumps or re-renders
    useEffect(() => {
      const root = seherMistRootRef.current;
      if (!root) return undefined;
      const reduced = prefersReducedMotion();
      const baseTarget = reduced
        ? 0.25
        : clamp(0.2 + clamp(windVolume, 0, 1) * 1.1, 0.2, 1.35);

      const getTargetRate = () =>
        readRelaxModeTarget() ? Math.max(0.16, baseTarget * 0.72) : baseTarget;

      const applyRate = (rate: number) => {
        try {
          const nodes = root.querySelectorAll<HTMLElement>(
            '.menzil-seher-drift-far, .menzil-seher-drift-mid, .menzil-seher-drift-near, .menzil-seher-depth-valley, .menzil-seher-depth-ground'
          );
          for (let i = 0; i < nodes.length; i++) {
            const anims = nodes[i].getAnimations?.();
            if (!anims) continue;
            for (let j = 0; j < anims.length; j++) {
              anims[j].playbackRate = rate;
            }
          }
        } catch {
          // Safe fallback on WebViews without Web Animations API
        }
      };

      let rafId = 0;
      let lastMs = performance.now();
      const startEase = () => {
        if (rafId) cancelAnimationFrame(rafId);
        lastMs = performance.now();
        const easeStep = (nowMs: number) => {
          const targetRate = getTargetRate();
          if (document.hidden) {
            applyRate(targetRate);
            mistPlaybackRateRef.current = targetRate;
            rafId = 0;
            return;
          }
          const dt = Math.min(0.05, Math.max(0.004, (nowMs - lastMs) / 1000));
          lastMs = nowMs;
          const curr = mistPlaybackRateRef.current;
          const next = curr + (targetRate - curr) * (1 - Math.exp(-dt * 2.2));
          if (Math.abs(targetRate - next) <= 0.008) {
            mistPlaybackRateRef.current = targetRate;
            applyRate(targetRate);
            rafId = 0;
            return;
          }
          mistPlaybackRateRef.current = next;
          applyRate(next);
          rafId = requestAnimationFrame(easeStep);
        };
        rafId = requestAnimationFrame(easeStep);
      };

      const initialTarget = getTargetRate();
      if (Math.abs(initialTarget - mistPlaybackRateRef.current) <= 0.01) {
        mistPlaybackRateRef.current = initialTarget;
        applyRate(initialTarget);
      } else {
        startEase();
      }

      const unsubscribe = subscribeRelaxModeChange(() => {
        startEase();
      });
      return () => {
        unsubscribe();
        if (rafId) cancelAnimationFrame(rafId);
      };
    }, [windVolume]);

    const [blobUrl, setBlobUrl] = useState<string | null>(null);

    // Pre-baked seamless periodic fBM mist textures (generated ONCE and cached in memory)
    const mistTextures = useMemo(() => getSeherMistTextures(), []);

    const isNight = skyTimeMode === 'night' || weather === 'gece';
    const isSunset = skyTimeMode === 'sunset' && !isNight;
    const isRain = weather === 'yagmur';
    const isMistWeather = weather === 'sis';

    // Breaks & completed focus sessions always open into crystal-clear, sharp Kuşluk plain
    const isBreakOrFinished =
      pomodoroMode !== 'focus' ||
      status === 'completed' ||
      status === 'post_rest' ||
      status === 'post_rest_done';

    // Sample live focus progress gently every 1.5s from timingRef when running so Seher mist
    // dissipates smoothly without causing per-second App-level re-renders
    const [sampledProgress, setSampledProgress] = useState<number>(workProgress);

    useEffect(() => {
      setSampledProgress(workProgress);
    }, [workProgress]);

    useEffect(() => {
      if (status !== 'running' || pomodoroMode !== 'focus' || !timingRef) return undefined;
      const sample = () => {
        const timing = timingRef.current;
        if (timing.isRunning && timing.targetEndTimeMs !== null && timing.totalSeconds > 0) {
          const leftSec = Math.max(0, (timing.targetEndTimeMs - Date.now()) / 1000);
          const next = clamp((timing.totalSeconds - leftSec) / timing.totalSeconds, 0, 1);
          setSampledProgress((prev) => (Math.abs(prev - next) >= 0.002 ? next : prev));
        }
      };
      sample();
      const id = window.setInterval(sample, 1500);
      return () => window.clearInterval(id);
    }, [status, pomodoroMode, timingRef]);

    // While paused during focus, `workProgress` holds steady so dissipation stays frozen
    const effectiveProgress = isBreakOrFinished ? 1 : clamp(sampledProgress, 0, 1);

    // 4-Stage Non-Linear Clearing Curves:
    // - 0%..15%: Heavy Seher plateau (denseBase ~0.94-1.00, blur ~0.92-1.00 -> ~88-94% ghostly veil)
    // - 15%..45%: Heavy fog parts & blur lifts so shoulders, silhouette & step rhythm emerge
    // - 45%..75%: Thin undulating ribbons drift away as soft golden-amber `soft-light` dawn enters
    // - 75%..100%: Remaining mist & blur drop cleanly to 0 for crisp Kuşluk clarity
    const denseBase = 1 - smoothRange(0.05, 0.72, effectiveProgress);
    const blurDiffusion = 1 - smoothRange(0.06, 0.58, effectiveProgress);
    const horizonMist = 1 - smoothRange(0.12, 0.94, effectiveProgress);
    const midMist = 1 - smoothRange(0.1, 0.88, effectiveProgress);
    const nearMist = 1 - smoothRange(0.08, 0.8, effectiveProgress);

    // Time & weather harmony multipliers (zero runtime CSS filter pass needed)
    const nightMistScale = isNight ? 0.58 : isSunset ? 0.84 : 1.0;
    const weatherMistBoost = isMistWeather ? 1.06 : 1.0;

    // Color & light progression:
    // 1. Cool smoky silver-blue Seher air (0%..45%)
    const seherCoolFactor = 1 - smoothRange(0.18, 0.56, effectiveProgress);
    // 2. Subtle warm golden-amber horizon sunlight (`soft-light`) emerging 45%..75% and softening into Kuşluk
    const dawnWarmth =
      smoothRange(0.38, 0.66, effectiveProgress) *
      (1 - 0.55 * smoothRange(0.76, 0.98, effectiveProgress));
    // 3. Open, crisp Kuşluk daylight clarity (75%..100% & Breaks)
    const kuslukClarity = smoothRange(0.72, 0.96, effectiveProgress);

    // Expose live mist density to the 60 FPS video-loop RAF without re-binding RAF
    const liveAtmosphereRef = useRef({
      mistDensity: horizonMist,
      denseBase,
      nightScale: nightMistScale,
      isNight,
    });
    liveAtmosphereRef.current.mistDensity = horizonMist;
    liveAtmosphereRef.current.denseBase = denseBase;
    liveAtmosphereRef.current.nightScale = nightMistScale;
    liveAtmosphereRef.current.isNight = isNight;

    const trimRef = useRef({
      trimStart: clamp(trimStart, MIN_WALKING_TRIM, MAX_WALKING_TRIM),
      trimEnd: clamp(trimEnd, MIN_WALKING_TRIM, MAX_WALKING_TRIM),
    });
    trimRef.current.trimStart = clamp(trimStart, MIN_WALKING_TRIM, MAX_WALKING_TRIM);
    trimRef.current.trimEnd = clamp(trimEnd, MIN_WALKING_TRIM, MAX_WALKING_TRIM);

    const engineRef = useRef<{
      activeSlot: 'A' | 'B';
      preRolled: boolean;
      playing: boolean;
      audioEnabled: boolean;
      volume: number;
      mistActive: boolean;
      mistElapsed: number;
    }>({
      activeSlot: 'A',
      preRolled: false,
      playing: false,
      audioEnabled,
      volume: clamp(volume, 0, 1),
      mistActive: false,
      mistElapsed: 0,
    });

    // Synchronized loop-transition wave:
    // - In dense Seher (denseBase ~ 1): soft matte surge blends seamlessly without over-brightening.
    // - In mid-dawn: proportional drifting mist bank veils the A/B loop seam.
    // - In Kuşluk / Break (mistDensity -> 0): thick clouds drop to near-zero and hand off to a
    //   gossamer soft-light daylight breath so crystal-clear air is never interrupted.
    const renderMistFrame = (progress: number | null) => {
      const stage = mistStageRef.current;
      const l1 = mistLayer1Ref.current;
      const l2 = mistLayer2Ref.current;
      const l3 = mistLayer3Ref.current;
      const breath = mistBreathRef.current;
      if (!stage || !l1 || !l2 || !l3 || !breath) return;

      if (progress === null || progress <= 0 || progress >= 1) {
        stage.style.visibility = 'hidden';
        l1.style.opacity = '0';
        l2.style.opacity = '0';
        l3.style.opacity = '0';
        breath.style.opacity = '0';
        return;
      }

      stage.style.visibility = 'visible';

      const {
        mistDensity,
        denseBase: denseNow,
        nightScale,
        isNight: nightNow,
      } = liveAtmosphereRef.current;

      const p = clamp(progress, 0, 1);
      const bell = Math.pow(Math.sin(Math.PI * p), 1.35);
      const bellLead = Math.pow(Math.sin(Math.PI * clamp(p * 1.06, 0, 1)), 1.4);
      const bellTrail = Math.pow(Math.sin(Math.PI * clamp((p - 0.04) / 0.96, 0, 1)), 1.35);

      // Parallax horizontal drift (left -> right) matching ambient Seher Sisi wind direction
      const x1 = -24 + p * 50;
      const x2 = -34 + p * 68;
      const x3 = -44 + p * 88;
      const xBreath = -18 + p * 36;
      const liftY = Math.sin(Math.PI * p) * -1.2;

      const mistAmt = clamp(mistDensity, 0, 1);
      // Temper extra wave opacity slightly when denseBase is already ~90% so fog never flashes white
      const denseDamp = 1 - denseNow * 0.34;
      const clearAirWeight = 1 - mistAmt * 0.72;

      l1.style.opacity = (bellTrail * (0.02 + 0.38 * mistAmt * denseDamp) * nightScale).toFixed(3);
      l1.style.transform = `translate3d(${x1.toFixed(2)}vw, ${(liftY * 0.5).toFixed(2)}vh, 0)`;

      l2.style.opacity = (bell * (0.015 + 0.32 * mistAmt * denseDamp) * nightScale).toFixed(3);
      l2.style.transform = `translate3d(${x2.toFixed(2)}vw, ${liftY.toFixed(2)}vh, 0)`;

      l3.style.opacity = (bellLead * (0.01 + 0.24 * mistAmt * denseDamp) * nightScale).toFixed(3);
      l3.style.transform = `translate3d(${x3.toFixed(2)}vw, ${(liftY * 1.3).toFixed(2)}vh, 0)`;

      const breathPeak = nightNow ? 0.1 : 0.19;
      breath.style.opacity = (bell * breathPeak * clearAirWeight).toFixed(3);
      breath.style.transform = `translate3d(${xBreath.toFixed(2)}vw, 0, 0)`;
    };

    // 1. On desktop web, fetch `yuruyus-3p.mp4` once into RAM Blob URL for zero-latency seeks.
    // Inside a Capacitor Android APK, the MP4 is already bundled locally on disk — duplicating
    // 18MB into JS heap RAM alongside two hardware video decoders risks OOM crashes on budget devices.
    useEffect(() => {
      if (isCapacitorNative()) {
        setBlobUrl(VIDEO_SRC);
        return;
      }

      const controller = new AbortController();
      let createdUrl: string | null = null;
      let cancelled = false;

      fetch(VIDEO_SRC, { signal: controller.signal })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.blob();
        })
        .then((blob) => {
          if (cancelled) return;
          createdUrl = URL.createObjectURL(blob);
          setBlobUrl(createdUrl);
        })
        .catch(() => {
          if (!cancelled) {
            setBlobUrl(VIDEO_SRC);
          }
        });

      return () => {
        cancelled = true;
        controller.abort();
        if (createdUrl) {
          URL.revokeObjectURL(createdUrl);
        }
      };
    }, []);

    // 2. Mount dedicated organic Web Audio walking sound engine once & seed initial stacking
    useEffect(() => {
      if (videoARef.current) {
        videoARef.current.style.zIndex = '2';
        videoARef.current.style.opacity = '1';
      }
      if (videoBRef.current) {
        videoBRef.current.style.zIndex = '1';
        videoBRef.current.style.opacity = '0';
      }
      renderMistFrame(null);

      const engine = new WalkingAudioEngine();
      engine.setAudioParams(engineRef.current.audioEnabled, engineRef.current.volume);
      engine.setLayerVolumes(windVolume, stepsVolume, birdsVolume);
      engine.setRhythmCalibration(stepBpm, stepPhase);
      audioEngineRef.current = engine;

      return () => {
        engine.dispose();
        audioEngineRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Push live BPM & Phase calibration directly into the walking audio scheduler
    useEffect(() => {
      audioEngineRef.current?.setRhythmCalibration(stepBpm, stepPhase);
    }, [stepBpm, stepPhase]);

    // Push live walking ambience layer volumes (wind, steps/staff, distant birds)
    useEffect(() => {
      audioEngineRef.current?.setLayerVolumes(windVolume, stepsVolume, birdsVolume);
    }, [windVolume, stepsVolume, birdsVolume]);

    const getSlots = () => {
      const vidA = videoARef.current;
      const vidB = videoBRef.current;
      if (!vidA || !vidB) return null;
      return engineRef.current.activeSlot === 'A'
        ? { activeVid: vidA, standbyVid: vidB }
        : { activeVid: vidB, standbyVid: vidA };
    };

    const seekTo = (v: HTMLVideoElement, timeSec: number) => {
      try {
        if (v.readyState >= 1) {
          v.currentTime = Math.max(0, timeSec);
        }
      } catch {
        // Ignore seek before metadata ready
      }
    };

    // When user adjusts trimStart while idle or while standby is parked, keep parked frames aligned
    useEffect(() => {
      const slots = getSlots();
      if (!slots) return;
      const { activeVid, standbyVid } = slots;
      const bounds = resolveLoopBounds(
        activeVid.duration,
        trimRef.current.trimStart,
        trimRef.current.trimEnd
      );
      if (status === 'idle' && !engineRef.current.playing) {
        seekTo(activeVid, bounds.safeStart);
      }
      if (!engineRef.current.preRolled && standbyVid.paused) {
        seekTo(standbyVid, bounds.safeStart);
      }
    }, [trimStart, trimEnd, status]);

    const applyAudioLevels = (enabled: boolean, vol: number) => {
      const eng = engineRef.current;
      eng.audioEnabled = enabled;
      eng.volume = clamp(vol, 0, 1);

      // Native video audio MUST remain muted at all times
      if (videoARef.current) videoARef.current.muted = true;
      if (videoBRef.current) videoBRef.current.muted = true;

      audioEngineRef.current?.setAudioParams(eng.audioEnabled, eng.volume);
    };

    const pauseAllVideos = () => {
      const eng = engineRef.current;
      eng.playing = false;
      videoARef.current?.pause();
      videoBRef.current?.pause();
      audioEngineRef.current?.pause();
    };

    const resetAllToTrimStart = () => {
      const eng = engineRef.current;
      eng.playing = false;
      eng.activeSlot = 'A';
      eng.preRolled = false;
      eng.mistActive = false;
      eng.mistElapsed = 0;
      renderMistFrame(null);

      const vidA = videoARef.current;
      const vidB = videoBRef.current;
      const refDur = vidA?.duration || vidB?.duration || FALLBACK_DURATION_SEC;
      const bounds = resolveLoopBounds(
        refDur,
        trimRef.current.trimStart,
        trimRef.current.trimEnd
      );

      if (vidA) {
        vidA.pause();
        vidA.muted = true;
        vidA.playbackRate = 1.0;
        vidA.style.zIndex = '2';
        vidA.style.opacity = '1';
        seekTo(vidA, bounds.safeStart);
      }
      if (vidB) {
        vidB.pause();
        vidB.muted = true;
        vidB.playbackRate = 1.0;
        vidB.style.zIndex = '1';
        vidB.style.opacity = '0';
        seekTo(vidB, bounds.safeStart);
      }
      audioEngineRef.current?.reset();
    };

    const startPlayback = (audioOn: boolean, vol: number, fromUserGesture: boolean) => {
      const eng = engineRef.current;
      eng.playing = true;
      eng.audioEnabled = audioOn;
      eng.volume = clamp(vol, 0, 1);

      audioEngineRef.current?.setAudioParams(eng.audioEnabled, eng.volume);
      if (fromUserGesture) {
        audioEngineRef.current?.unlock();
      }
      audioEngineRef.current?.start(fromUserGesture);

      const slots = getSlots();
      if (!slots) return;
      const { activeVid, standbyVid } = slots;

      activeVid.muted = true;
      standbyVid.muted = true;
      activeVid.playbackRate = 1.0;
      standbyVid.playbackRate = 1.0;

      if (!eng.preRolled) {
        activeVid.style.zIndex = '2';
        activeVid.style.opacity = '1';
        standbyVid.style.zIndex = '1';
        standbyVid.style.opacity = '0';
      }

      if (activeVid.readyState >= 1) {
        const bounds = resolveLoopBounds(
          activeVid.duration,
          trimRef.current.trimStart,
          trimRef.current.trimEnd
        );
        if (
          activeVid.currentTime < bounds.safeStart - 0.05 ||
          activeVid.currentTime >= bounds.loopEnd
        ) {
          seekTo(activeVid, bounds.safeStart);
        }
      }

      if (activeVid.src) {
        void activeVid.play().catch(() => {});
      }

      // If user paused during the pre-roll / crossfade window, resume standby synchronously too
      if (eng.preRolled && standbyVid.src) {
        void standbyVid.play().catch(() => {});
      }
    };

    useImperativeHandle(
      ref,
      () => ({
        startWithUserGesture: (audioOn: boolean, vol: number) => {
          startPlayback(audioOn, vol, true);
        },
        pauseAll: () => {
          pauseAllVideos();
        },
        resetToFirstFrame: () => {
          resetAllToTrimStart();
        },
        syncAudioNow: (audioOn: boolean, vol: number) => {
          audioEngineRef.current?.unlock();
          applyAudioLevels(audioOn, vol);
        },
      }),
      // Refs are stable; imperative handlers always read latest refs
      []
    );

    // Sync mute & volume changes in real time
    useEffect(() => {
      applyAudioLevels(audioEnabled, volume);
    }, [audioEnabled, volume]);

    // Sync Pomodoro timer status -> video playback + walking audio engine
    useEffect(() => {
      if (status === 'running') {
        if (!engineRef.current.playing) {
          startPlayback(engineRef.current.audioEnabled, engineRef.current.volume, false);
        }
      } else if (status === 'idle') {
        resetAllToTrimStart();
      } else {
        // paused | completed | post_rest | post_rest_done
        pauseAllVideos();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [status]);

    // If blobUrl finishes loading while timer is already running, start playing immediately
    useEffect(() => {
      if (!blobUrl) return;
      const slots = getSlots();
      if (!slots) return;
      const { activeVid, standbyVid } = slots;
      activeVid.muted = true;
      standbyVid.muted = true;
      if (engineRef.current.playing) {
        void activeVid.play().catch(() => {});
        if (engineRef.current.preRolled) {
          void standbyVid.play().catch(() => {});
        }
      }
    }, [blobUrl]);

    // 3. 60 FPS requestAnimationFrame loop: Pre-Roll + Smoothstep A/B Crossfade + Synchronized Loop Wave + Focus/Break Sway
    useEffect(() => {
      if (status !== 'running') {
        if (videoSwayWrapRef.current) {
          videoSwayWrapRef.current.style.transform = 'translate3d(0, 0, 0)';
        }
        return undefined;
      }

      let rafId = 0;
      let lastTs = performance.now();
      let walkBobPhase = 0;
      let videoHeldForBreak = false;

      const tick = (now: number) => {
        const dt = Math.min(0.08, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;

        const audioReact = stepAudioReactivity(dt);
        const relaxF = audioReact.relaxFactor;
        const reduced = audioReact.reducedMotion;
        const eng = engineRef.current;
        const slots = getSlots();

        // Subtle walking head-bob synced to step cadence during Focus; smoothly settles to 0 on Break
        const bobWeight = reduced ? 0 : Math.pow(Math.max(0, 1 - relaxF), 1.35);
        if (bobWeight > 0.004) {
          const strideRadPerSec = (clamp(stepBpmRef.current, 50, 90) / 60) * Math.PI;
          walkBobPhase += dt * strideRadPerSec * (0.65 + 0.35 * bobWeight);
          const bobX = Math.sin(walkBobPhase) * 0.9 * bobWeight;
          const bobY = Math.sin(walkBobPhase * 2) * 2.1 * bobWeight;
          if (videoSwayWrapRef.current) {
            videoSwayWrapRef.current.style.transform = `translate3d(${bobX.toFixed(2)}px, ${bobY.toFixed(2)}px, 0) scale(1.012)`;
          }
        } else if (videoSwayWrapRef.current) {
          videoSwayWrapRef.current.style.transform = 'translate3d(0, 0, 0)';
        }

        if (slots && eng.playing) {
          const { activeVid, standbyVid } = slots;

          if (activeVid.readyState >= 1) {
            if (!activeVid.muted) activeVid.muted = true;
            if (!standbyVid.muted) standbyVid.muted = true;

            // Smoothly decelerate & rest on a serene still vista during Break (audio wind + birds stay alive!)
            if (relaxF >= 0.90) {
              if (!videoHeldForBreak) {
                videoHeldForBreak = true;
                if (!activeVid.paused) activeVid.pause();
                if (!standbyVid.paused) standbyVid.pause();
              }
            } else {
              if (videoHeldForBreak && relaxF < 0.84) {
                videoHeldForBreak = false;
                if (activeVid.src && activeVid.paused) {
                  void activeVid.play().catch(() => {});
                }
                if (eng.preRolled && standbyVid.src && standbyVid.paused) {
                  void standbyVid.play().catch(() => {});
                }
              }
              const targetRate = clamp(1.0 - (relaxF / 0.90) * 0.44, 0.56, 1.0);
              if (Math.abs(activeVid.playbackRate - targetRate) > 0.015) {
                activeVid.playbackRate = targetRate;
              }
              if (Math.abs(standbyVid.playbackRate - targetRate) > 0.015) {
                standbyVid.playbackRate = targetRate;
              }
            }

            if (!videoHeldForBreak) {
              const bounds = resolveLoopBounds(
                activeVid.duration,
                trimRef.current.trimStart,
                trimRef.current.trimEnd
              );
              const currentTime = activeVid.currentTime;

              // Phase A — Pre-Roll & Synchronized Mist Wave Launch (1.5s before loopEnd)
              if (!eng.preRolled && currentTime >= bounds.preRollStart) {
                eng.preRolled = true;
                eng.mistActive = true;
                eng.mistElapsed = 0;

                audioEngineRef.current?.triggerMistWindSwell(MIST_WAVE_DURATION_SEC);

                activeVid.style.zIndex = '1';
                activeVid.style.opacity = '1';
                standbyVid.style.zIndex = '2';
                standbyVid.style.opacity = '0';

                if (Math.abs(standbyVid.currentTime - bounds.safeStart) > 0.06) {
                  seekTo(standbyVid, bounds.safeStart);
                }
                if (standbyVid.paused) {
                  void standbyVid.play().catch(() => {});
                }
              }

              // Phase B — Smoothstep A/B Crossfade (final 1.2s inside mist peak core)
              if (eng.preRolled && currentTime >= bounds.fadeStart && currentTime < bounds.loopEnd) {
                const fadeSpan = Math.max(0.2, bounds.loopEnd - bounds.fadeStart);
                const rawT = (currentTime - bounds.fadeStart) / fadeSpan;
                const blend = smoothstep(rawT);

                activeVid.style.zIndex = '1';
                activeVid.style.opacity = '1';
                standbyVid.style.zIndex = '2';
                standbyVid.style.opacity = blend.toFixed(4);
              }

              // Phase C — Crossfade Complete right at Wave Center Peak (loopEnd)
              if (currentTime >= bounds.loopEnd || activeVid.ended) {
                if (!eng.preRolled) {
                  seekTo(standbyVid, bounds.safeStart);
                  if (standbyVid.paused) {
                    void standbyVid.play().catch(() => {});
                  }
                }

                standbyVid.style.zIndex = '2';
                standbyVid.style.opacity = '1';
                activeVid.style.zIndex = '1';
                activeVid.style.opacity = '0';

                activeVid.pause();
                seekTo(activeVid, bounds.safeStart);

                eng.activeSlot = eng.activeSlot === 'A' ? 'B' : 'A';
                eng.preRolled = false;
              }
            }
          }

          if (eng.mistActive) {
            eng.mistElapsed += dt;
            const p = eng.mistElapsed / MIST_WAVE_DURATION_SEC;
            if (p >= 1) {
              eng.mistActive = false;
              eng.mistElapsed = 0;
              renderMistFrame(null);
            } else {
              renderMistFrame(p);
            }
          }
        }

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
      return () => {
        cancelAnimationFrame(rafId);
        if (videoSwayWrapRef.current) {
          videoSwayWrapRef.current.style.transform = 'translate3d(0, 0, 0)';
        }
      };
    }, [status]);

    // Mobile resilience: re-sync video & audio playback after backgrounding or first touch if autoplay was deferred
    useEffect(() => {
      if (status !== 'running') return undefined;

      const ensurePlaying = () => {
        if (document.visibilityState !== 'visible' || !engineRef.current.playing) return;
        const slots = getSlots();
        if (!slots) return;
        const { activeVid, standbyVid } = slots;
        activeVid.muted = true;
        standbyVid.muted = true;
        audioEngineRef.current?.unlock();
        if (activeVid.paused && activeVid.src) {
          void activeVid.play().catch(() => {});
        }
        if (engineRef.current.preRolled && standbyVid.paused && standbyVid.src) {
          void standbyVid.play().catch(() => {});
        }
      };

      const handleAppState = (isActive: boolean) => {
        if (!isActive) {
          videoARef.current?.pause();
          videoBRef.current?.pause();
          return;
        }
        ensurePlaying();
      };

      const unsubscribeAppState = subscribeAppStateChange(handleAppState);
      document.addEventListener('visibilitychange', ensurePlaying);
      window.addEventListener('pointerdown', ensurePlaying, { passive: true });
      window.addEventListener('touchstart', ensurePlaying, { passive: true });
      return () => {
        unsubscribeAppState();
        document.removeEventListener('visibilitychange', ensurePlaying);
        window.removeEventListener('pointerdown', ensurePlaying);
        window.removeEventListener('touchstart', ensurePlaying);
      };
    }, [status]);

    // Pause cleanly on unmount
    useEffect(() => {
      return () => {
        videoARef.current?.pause();
        videoBRef.current?.pause();
      };
    }, []);

    // Safety fallback if Android/mobile background throttling lets a video reach EOF before rAF crossfade
    const handleVideoEnded =
      (slot: 'A' | 'B') => (e: React.SyntheticEvent<HTMLVideoElement>) => {
        const eng = engineRef.current;
        if (!eng.playing || eng.activeSlot !== slot) return;
        const slots = getSlots();
        if (!slots) return;
        const { activeVid, standbyVid } = slots;
        const bounds = resolveLoopBounds(
          e.currentTarget.duration,
          trimRef.current.trimStart,
          trimRef.current.trimEnd
        );

        seekTo(standbyVid, bounds.safeStart);
        standbyVid.muted = true;
        standbyVid.style.zIndex = '2';
        standbyVid.style.opacity = '1';
        activeVid.style.zIndex = '1';
        activeVid.style.opacity = '0';
        seekTo(activeVid, bounds.safeStart);

        eng.activeSlot = slot === 'A' ? 'B' : 'A';
        eng.preRolled = false;
        void standbyVid.play().catch(() => {});
      };

    const handleLoadedMetadata =
      (slot: 'A' | 'B') => (e: React.SyntheticEvent<HTMLVideoElement>) => {
        const v = e.currentTarget;
        v.muted = true;
        v.playbackRate = 1.0;

        const bounds = resolveLoopBounds(
          v.duration,
          trimRef.current.trimStart,
          trimRef.current.trimEnd
        );
        const isActive = engineRef.current.activeSlot === slot;
        v.style.zIndex = isActive ? '2' : '1';
        v.style.opacity = isActive ? '1' : '0';
        seekTo(v, bounds.safeStart);

        if (engineRef.current.playing && isActive) {
          void v.play().catch(() => {});
        }
      };

    // Computed layer opacities (2.6s smooth GPU opacity transition so resets/new cycles never snap)
    const blurLayerOpacity = clamp(blurDiffusion * (isNight ? 0.85 : 1), 0, 1);
    const denseVeilOpacity = clamp(denseBase * nightMistScale * 0.98, 0, 0.98);
    const farParallaxOpacity = clamp(
      horizonMist * nightMistScale * weatherMistBoost * 0.72,
      0,
      0.78
    );
    const midParallaxOpacity = clamp(midMist * nightMistScale * weatherMistBoost * 0.66, 0, 0.72);
    const nearParallaxOpacity = clamp(nearMist * nightMistScale * weatherMistBoost * 0.56, 0, 0.62);

    // Subtle permanent dual-layer depth mist (never obscures the background video):
    // 1. Far distant hill/valley mist moving ultra-slowly (opacity 0.06–0.11)
    // 2. Nearer low-ground path mist moving more fluidly (opacity 0.08–0.14)
    const farDepthMistOpacity = clamp(
      (isMistWeather ? 0.11 : 0.085) * (isNight ? 0.72 : 1.0),
      0.06,
      0.11
    );
    const nearGroundMistOpacity = clamp(
      (isMistWeather ? 0.135 : 0.11) * (isNight ? 0.74 : 1.0),
      0.08,
      0.14
    );

    const seherCoolOpacity =
      isNight || isSunset ? 0 : clamp(seherCoolFactor * (isRain ? 0.36 : 0.66), 0, 0.7);
    const dawnSunlightOpacity =
      isNight || isSunset ? 0 : clamp(dawnWarmth * (isRain ? 0.22 : 0.74), 0, 0.76);
    const kuslukLightOpacity =
      isNight || isSunset ? 0 : clamp(kuslukClarity * (isRain ? 0.16 : 0.54), 0, 0.58);

    // Adaptive smoky corner scrim strengthens slightly during heavy light-gray mist to keep Sade Mod digits crisp
    const mistUiScrimOpacity = clamp(denseBase * (isNight ? 0.18 : 0.86), 0, 0.86);

    const mistTransitionStyle = 'opacity 2600ms cubic-bezier(0.22, 0.61, 0.36, 1)';
    const isMobileWebView = useMemo(() => isMobileOrNativePlatform(), []);

    return (
      <SceneStage
        focusStyle="walking"
        sittingVenue="dergah_hucresi"
        cameraViewMode="third_person"
      >
        {/* z-0: Full-bleed dual A/B video backdrop (pre-rolled 1.2s smoothstep crossfade, Plane 1 locked) */}
        <div
          aria-label="Yürüyüş arka plan sahnesi"
          className="absolute inset-0 z-0 overflow-hidden bg-[#0a0f0c]"
        >
          <div
            ref={videoSwayWrapRef}
            className="absolute inset-0 h-full w-full pointer-events-none select-none"
            style={{
              willChange: 'transform',
              transform: 'translate3d(0, 0, 0)',
              backfaceVisibility: 'hidden',
            }}
          >
            <video
              ref={videoARef}
              src={blobUrl ?? undefined}
              playsInline
              preload="auto"
              muted
              loop={false}
              disablePictureInPicture
              disableRemotePlayback
              onLoadedMetadata={handleLoadedMetadata('A')}
              onEnded={handleVideoEnded('A')}
              className="absolute inset-0 h-full w-full object-cover object-center pointer-events-none select-none"
              style={{
                transform: 'translate3d(0, 0, 0)',
                backfaceVisibility: 'hidden',
              }}
            />
            <video
              ref={videoBRef}
              src={blobUrl ?? undefined}
              playsInline
              preload="auto"
              muted
              loop={false}
              disablePictureInPicture
              disableRemotePlayback
              onLoadedMetadata={handleLoadedMetadata('B')}
              onEnded={handleVideoEnded('B')}
              className="absolute inset-0 h-full w-full object-cover object-center pointer-events-none select-none"
              style={{
                transform: 'translate3d(0, 0, 0)',
                backfaceVisibility: 'hidden',
              }}
            />
          </div>
        </div>

        {/* z-[1]: Timer-independent upper-sky nature life (drifting clouds, sunlight breath, distant horizon-fading birds) */}
        <WalkingSkyNatureCanvas
          isNight={isNight}
          isSunset={isSunset}
          isRain={isRain}
          isMistWeather={isMistWeather}
        />

        {/* z-[2]: Dense Progressive "Seher Sisi" Atmosphere (Strictly Yürüyüş scene, GPU transform+opacity only) */}
        <div
          ref={seherMistRootRef}
          aria-hidden="true"
          className="fixed inset-0 z-[2] pointer-events-none overflow-hidden select-none"
        >
          {/* 2A. Optical fog diffusion (desktop uses backdrop blur; Android WebView uses matte haze veil to prevent video black-flicker) */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={
              isMobileWebView
                ? {
                    opacity: blurLayerOpacity * 0.42,
                    transition: mistTransitionStyle,
                    background:
                      'linear-gradient(180deg, rgba(182, 192, 200, 0.32) 0%, rgba(196, 203, 208, 0.24) 52%, rgba(176, 185, 190, 0.28) 100%)',
                  }
                : {
                    opacity: blurLayerOpacity,
                    transition: mistTransitionStyle,
                    backdropFilter: 'blur(9px)',
                    WebkitBackdropFilter: 'blur(9px)',
                  }
            }
          />

          {/* 2B. Deep Matte Seher Base Veil (#B8C1C8 -> #CFD5DA & muted warm ash-gray, zero harsh #FFF)
              Veils ~88-94% combined with drifting layers at 0%, letting a faint ghostly walking shadow breathe through */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              opacity: denseVeilOpacity,
              transition: mistTransitionStyle,
              // Very subtle center silhouette breath (~9% dip right over the walker) so a ghostly form lingers
              WebkitMaskImage:
                'radial-gradient(ellipse 22% 40% at 50% 56%, rgba(0,0,0,0.89) 0%, rgba(0,0,0,0.96) 52%, rgba(0,0,0,1) 100%)',
              maskImage:
                'radial-gradient(ellipse 22% 40% at 50% 56%, rgba(0,0,0,0.89) 0%, rgba(0,0,0,0.96) 52%, rgba(0,0,0,1) 100%)',
              background:
                'radial-gradient(ellipse 110% 34% at 50% 47%, rgba(207, 213, 218, 0.72) 0%, rgba(195, 203, 209, 0.42) 56%, rgba(184, 193, 200, 0) 90%), linear-gradient(180deg, rgba(168, 180, 190, 0.62) 0%, rgba(184, 193, 200, 0.72) 28%, rgba(202, 209, 214, 0.76) 47%, rgba(194, 200, 201, 0.72) 68%, rgba(183, 190, 191, 0.68) 88%, rgba(173, 181, 184, 0.66) 100%)',
            }}
          />

          {/* 2C. Cool smoky silver-blue Seher air tint (0%..45%) */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              opacity: isMobileWebView ? seherCoolOpacity * 0.55 : seherCoolOpacity,
              transition: mistTransitionStyle,
              ...(isMobileWebView ? {} : { mixBlendMode: 'soft-light' as const }),
              background:
                'linear-gradient(180deg, rgba(124, 150, 178, 0.48) 0%, rgba(154, 176, 196, 0.36) 46%, rgba(128, 148, 164, 0.24) 78%, rgba(108, 128, 144, 0.18) 100%)',
            }}
          />

          {/* 2D. Parallax Layer 1 — Deep Full-Field Drifting Mist Bank (128s ultra-slow living currents) */}
          <div
            className="absolute inset-x-0 top-[6%] bottom-0 overflow-hidden pointer-events-none"
            style={{
              opacity: farParallaxOpacity,
              transition: mistTransitionStyle,
              WebkitMaskImage:
                'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.52) 18%, rgba(0,0,0,1) 44%, rgba(0,0,0,0.88) 78%, rgba(0,0,0,0.45) 100%)',
              maskImage:
                'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.52) 18%, rgba(0,0,0,1) 44%, rgba(0,0,0,0.88) 78%, rgba(0,0,0,0.45) 100%)',
            }}
          >
            <div
              className="h-full w-[200%] menzil-seher-drift-far pointer-events-none"
              style={{
                backgroundImage: mistTextures.horizonBankUrl
                  ? `url(${mistTextures.horizonBankUrl})`
                  : undefined,
                backgroundRepeat: 'repeat-x',
                backgroundSize: '50% 100%',
              }}
            />
          </div>

          {/* 2E. Parallax Layer 2 — Mid-Depth Sculpted Organic Fog Veil (86s breeze drift) */}
          <div
            className="absolute inset-x-0 top-[22%] bottom-[-2%] overflow-hidden pointer-events-none"
            style={{
              opacity: midParallaxOpacity,
              transition: mistTransitionStyle,
              willChange: 'opacity',
              WebkitMaskImage:
                'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.74) 24%, rgba(0,0,0,1) 52%, rgba(0,0,0,0.84) 84%, rgba(0,0,0,0.38) 100%)',
              maskImage:
                'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.74) 24%, rgba(0,0,0,1) 52%, rgba(0,0,0,0.84) 84%, rgba(0,0,0,0.38) 100%)',
            }}
          >
            <div
              className="h-full w-[200%] menzil-seher-drift-mid pointer-events-none"
              style={{
                animationDelay: '-29s',
                backgroundImage: mistTextures.midVeilUrl
                  ? `url(${mistTextures.midVeilUrl})`
                  : undefined,
                backgroundRepeat: 'repeat-x',
                backgroundSize: '50% 100%',
              }}
            />
          </div>

          {/* 2F-ii. Permanent Dual-Layer Transparent Depth Mist — Far Hill/Valley Veil (ultra-slow, 0.06–0.11, Plane 1) */}
          <div
            className="absolute inset-x-0 top-[22%] bottom-[42%] overflow-hidden pointer-events-none"
            style={{
              opacity: farDepthMistOpacity,
              transition: mistTransitionStyle,
              willChange: 'opacity',
              WebkitMaskImage:
                'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.82) 32%, rgba(0,0,0,1) 58%, rgba(0,0,0,0) 100%)',
              maskImage:
                'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.82) 32%, rgba(0,0,0,1) 58%, rgba(0,0,0,0) 100%)',
            }}
          >
            <div
              className="h-full w-[200%] menzil-seher-depth-valley pointer-events-none"
              style={{
                animationDelay: '-54s',
                backgroundImage: mistTextures.horizonBankUrl
                  ? `url(${mistTextures.horizonBankUrl})`
                  : undefined,
                backgroundRepeat: 'repeat-x',
                backgroundSize: '50% 100%',
              }}
            />
          </div>

          {/* Static low-ground Seher mist gliding subtly in front of walker & hills */}
          <div className="absolute inset-0 pointer-events-none">
            {/* 2F. Parallax Layer 3 — Foreground Silhouette-Crossing Mist Filaments (56s drift, clears into ribbons 45%..75%) */}
            <div
              className="absolute inset-x-0 top-[38%] bottom-[-4%] overflow-hidden pointer-events-none"
              style={{
                opacity: nearParallaxOpacity,
                transition: mistTransitionStyle,
                willChange: 'opacity',
                WebkitMaskImage:
                  'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.72) 22%, rgba(0,0,0,1) 56%, rgba(0,0,0,0.76) 88%, rgba(0,0,0,0.3) 100%)',
                maskImage:
                  'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.72) 22%, rgba(0,0,0,1) 56%, rgba(0,0,0,0.76) 88%, rgba(0,0,0,0.3) 100%)',
              }}
            >
              <div
                className="h-full w-[200%] menzil-seher-drift-near pointer-events-none"
                style={{
                  animationDelay: '-17s',
                  backgroundImage: mistTextures.nearWispUrl
                    ? `url(${mistTextures.nearWispUrl})`
                    : undefined,
                  backgroundRepeat: 'repeat-x',
                  backgroundSize: '50% 100%',
                }}
              />
            </div>

            {/* 2F-iii. Permanent Dual-Layer Transparent Depth Mist — Nearer Low-Ground Path Mist (fluid, 0.08–0.14) */}
            <div
              className="absolute inset-x-0 top-[54%] bottom-0 overflow-hidden pointer-events-none"
              style={{
                opacity: nearGroundMistOpacity,
                transition: mistTransitionStyle,
                willChange: 'opacity',
                WebkitMaskImage:
                  'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.78) 28%, rgba(0,0,0,1) 66%, rgba(0,0,0,0.36) 100%)',
                maskImage:
                  'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.78) 28%, rgba(0,0,0,1) 66%, rgba(0,0,0,0.36) 100%)',
              }}
            >
              <div
                className="h-full w-[200%] menzil-seher-depth-ground pointer-events-none"
                style={{
                  animationDelay: '-23s',
                  backgroundImage: mistTextures.nearWispUrl
                    ? `url(${mistTextures.nearWispUrl})`
                    : undefined,
                  backgroundRepeat: 'repeat-x',
                  backgroundSize: '50% 100%',
                }}
              />
            </div>
          </div>

          {/* 2G. Günün Ağarması (45%..75%): Subtle golden-amber horizon sunlight (normal blend on Android WebView) */}
          <div
            className="absolute inset-0 pointer-events-none overflow-hidden"
            style={{
              opacity: isMobileWebView ? dawnSunlightOpacity * 0.42 : dawnSunlightOpacity,
              transition: mistTransitionStyle,
              ...(isMobileWebView ? {} : { mixBlendMode: 'soft-light' as const }),
            }}
          >
            <div
              className="absolute inset-[-4%] pointer-events-none menzil-horizon-sun-breath"
              style={{
                background:
                  'radial-gradient(ellipse 88% 46% at 66% 45%, rgba(255, 214, 142, 0.64) 0%, rgba(246, 188, 112, 0.34) 44%, rgba(235, 178, 106, 0.1) 72%, transparent 100%), linear-gradient(180deg, rgba(255, 228, 178, 0.12) 0%, rgba(252, 204, 132, 0.24) 46%, rgba(226, 186, 122, 0.14) 76%, transparent 100%)',
              }}
            />
          </div>

          {/* 2H. Kuşluk Berraklığı (75%..100% & Break): Crisp, open morning clarity + subtle horizon depth air drift */}
          <div
            className="absolute inset-0 pointer-events-none overflow-hidden"
            style={{
              opacity: isMobileWebView ? kuslukLightOpacity * 0.4 : kuslukLightOpacity,
              transition: mistTransitionStyle,
              ...(isMobileWebView ? {} : { mixBlendMode: 'soft-light' as const }),
            }}
          >
            <div
              className="absolute inset-[-3%] pointer-events-none menzil-seher-horizon-drift"
              style={{
                background:
                  'radial-gradient(ellipse 96% 56% at 62% 28%, rgba(255, 251, 238, 0.44) 0%, rgba(246, 249, 242, 0.18) 54%, transparent 86%), linear-gradient(180deg, rgba(240, 248, 252, 0.16) 0%, rgba(255, 250, 236, 0.12) 48%, rgba(235, 244, 224, 0.08) 100%)',
              }}
            />
          </div>
        </div>

        {/* z-[3]: Video Loop Transition Wave — blends into dense Seher mist and becomes a gossamer light-breath in clear air */}
        <div
          ref={mistStageRef}
          aria-hidden="true"
          className="fixed inset-0 z-[3] pointer-events-none overflow-hidden"
          style={{
            visibility: 'hidden',
            WebkitMaskImage:
              'linear-gradient(180deg, rgba(0,0,0,0.04) 0%, rgba(0,0,0,0.18) 24%, rgba(0,0,0,0.46) 38%, rgba(0,0,0,0.84) 54%, rgba(0,0,0,1) 74%, rgba(0,0,0,0.92) 100%)',
            maskImage:
              'linear-gradient(180deg, rgba(0,0,0,0.04) 0%, rgba(0,0,0,0.18) 24%, rgba(0,0,0,0.46) 38%, rgba(0,0,0,0.84) 54%, rgba(0,0,0,1) 74%, rgba(0,0,0,0.92) 100%)',
          }}
        >
          {/* Wave Layer 1: Slow low ground mist bank in matching matte silver-ash tones */}
          <div
            ref={mistLayer1Ref}
            className="absolute left-[-45vw] top-[24%] bottom-[-8%] w-[190vw] pointer-events-none"
            style={{
              opacity: 0,
              willChange: 'transform, opacity',
              background:
                'radial-gradient(ellipse 34% 46% at 24% 66%, rgba(188, 198, 205, 0.66) 0%, rgba(188, 198, 205, 0.28) 48%, rgba(188, 198, 205, 0) 76%), radial-gradient(ellipse 38% 50% at 52% 60%, rgba(206, 212, 217, 0.70) 0%, rgba(190, 199, 206, 0.32) 46%, rgba(190, 199, 206, 0) 78%), radial-gradient(ellipse 32% 44% at 78% 70%, rgba(188, 198, 205, 0.60) 0%, rgba(188, 198, 205, 0.24) 50%, rgba(188, 198, 205, 0) 76%)',
            }}
          />

          {/* Wave Layer 2: Pre-baked organic fBM cloud bank */}
          <div
            ref={mistLayer2Ref}
            className="absolute left-[-55vw] top-[20%] bottom-[-6%] w-[210vw] pointer-events-none"
            style={{
              opacity: 0,
              willChange: 'transform, opacity',
              WebkitMaskImage:
                'radial-gradient(ellipse 46% 52% at 50% 60%, rgba(0,0,0,1) 18%, rgba(0,0,0,0.62) 52%, rgba(0,0,0,0) 84%)',
              maskImage:
                'radial-gradient(ellipse 46% 52% at 50% 60%, rgba(0,0,0,1) 18%, rgba(0,0,0,0.62) 52%, rgba(0,0,0,0) 84%)',
              backgroundImage: mistTextures.midVeilUrl
                ? `url(${mistTextures.midVeilUrl})`
                : undefined,
              backgroundRepeat: 'repeat-x',
              backgroundSize: '50% 100%',
            }}
          />

          {/* Wave Layer 3: Wind-swept foreground mist wisps */}
          <div
            ref={mistLayer3Ref}
            className="absolute left-[-60vw] top-[34%] bottom-[-6%] w-[220vw] pointer-events-none"
            style={{
              opacity: 0,
              willChange: 'transform, opacity',
              WebkitMaskImage:
                'radial-gradient(ellipse 44% 48% at 50% 58%, rgba(0,0,0,1) 16%, rgba(0,0,0,0.55) 54%, rgba(0,0,0,0) 82%)',
              maskImage:
                'radial-gradient(ellipse 44% 48% at 50% 58%, rgba(0,0,0,1) 16%, rgba(0,0,0,0.55) 54%, rgba(0,0,0,0) 82%)',
              backgroundImage: mistTextures.nearWispUrl
                ? `url(${mistTextures.nearWispUrl})`
                : undefined,
              backgroundRepeat: 'repeat-x',
              backgroundSize: '50% 100%',
            }}
          />

          {/* Wave Layer 4: Clear-air gossamer atmospheric light-breath (imperceptible seam veil during Kuşluk/Break) */}
          <div
            ref={mistBreathRef}
            className="absolute left-[-28vw] top-[32%] bottom-[-4%] w-[156vw] pointer-events-none"
            style={{
              opacity: 0,
              willChange: 'transform, opacity',
              ...(isMobileWebView ? {} : { mixBlendMode: 'soft-light' as const }),
              background: isMobileWebView
                ? 'radial-gradient(ellipse 44% 42% at 50% 56%, rgba(255, 246, 224, 0.34) 0%, rgba(238, 242, 232, 0.16) 48%, rgba(238, 242, 232, 0) 80%)'
                : 'radial-gradient(ellipse 44% 42% at 50% 56%, rgba(255, 246, 224, 0.72) 0%, rgba(238, 242, 232, 0.34) 48%, rgba(238, 242, 232, 0) 80%)',
            }}
          />
        </div>

        {/* z-[4]: Delicate rain overlay strictly when rain weather is selected */}
        <WalkingRainCanvas active={isRain} isNight={isNight} />

        {/* z-[5]: Cinematic weather grade + adaptive UI legibility corner scrim during dense Seher mist */}
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[5] pointer-events-none transition-all duration-1000 ease-out"
          style={{
            background: isNight
              ? 'radial-gradient(ellipse 80% 55% at 72% 16%, rgba(124, 158, 224, 0.16), transparent 62%), linear-gradient(180deg, rgba(7, 13, 28, 0.62) 0%, rgba(9, 17, 34, 0.48) 52%, rgba(5, 10, 18, 0.64) 100%)'
              : isSunset
                ? 'radial-gradient(ellipse 85% 58% at 50% 34%, rgba(255, 152, 76, 0.24), transparent 65%), linear-gradient(180deg, rgba(66, 26, 36, 0.30) 0%, rgba(196, 94, 46, 0.22) 48%, rgba(28, 16, 12, 0.38) 100%)'
                : isRain
                  ? 'linear-gradient(180deg, rgba(16, 26, 34, 0.32) 0%, rgba(20, 30, 38, 0.16) 52%, rgba(10, 16, 20, 0.32) 100%)'
                  : 'radial-gradient(ellipse 46% 32% at 12% 92%, rgba(7, 13, 10, 0.24), transparent 76%), linear-gradient(180deg, rgba(8, 14, 10, 0.14) 0%, rgba(8, 14, 10, 0.02) 42%, rgba(8, 14, 10, 0.22) 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[5] pointer-events-none"
          style={{
            opacity: mistUiScrimOpacity,
            transition: mistTransitionStyle,
            willChange: 'opacity',
            background:
              'radial-gradient(ellipse 46% 38% at 10% 92%, rgba(11, 18, 22, 0.60) 0%, rgba(13, 21, 25, 0.32) 46%, transparent 78%), linear-gradient(180deg, rgba(12, 19, 24, 0.24) 0%, transparent 24%)',
          }}
        />
      </SceneStage>
    );
  }
);
