import { CSSProperties, RefObject, memo } from 'react';
import { CameraViewMode, FocusStyle, SittingVenue } from '../types/menzil';
import { TreeCanopyAtmosphere } from './TreeCanopyAtmosphere';

/**
 * Exact screen-space projection of the currently rendered 16:9 background photograph
 * (including object-cover scaling, resize, 2.5D mouse parallax, and 1st-person pan).
 */
export interface ScenePhotoBounds {
  visible: boolean;
  imgX: number;
  imgY: number;
  drawW: number;
  drawH: number;
  nightFactor: number;
  goldenFactor: number;
}

export type FireSceneKey =
  | 'dergah_3p'
  | 'dergah_1p'
  | 'magara_3p'
  | 'magara_1p'
  | 'agac_3p'
  | 'col_3p';

export interface FireSourceSpec {
  id: string;
  /**
   * true  -> Photograph already contains real fire/flame:
   *          ZERO synthetic flame shapes; purely edgeless radial-gradient screen & soft-light glow
   *          (+ up to 3 very rare soft-blurred embers strictly for the cave campfire).
   * false -> Photograph has an unlit wick (Ağaç Dibi clay oil lamp):
   *          ZERO sparks; soft multi-layered organic blurred teardrop flame at wick tip
   *          + low-opacity mix-blend-mode: screen ambient light.
   */
  hasPhotoFire: boolean;
  /** Large hearth/campfire gets broader warm bounce; oil lamps stay compact. */
  isLargeFire: boolean;
  /** Normalized horizontal coordinate [0..1] on the 2688×1512 source photograph. */
  x: number;
  /** Normalized vertical coordinate [0..1] on the 2688×1512 source photograph. */
  y: number;
  /** Inner warm glow diameter relative to image height (drawH). */
  innerGlowScale: number;
  /** Broad ambient light wash diameter relative to image height (drawH). */
  ambientGlowScale: number;
  /** Base screen-glow opacity multiplier (boosted automatically at dusk/night via CSS var). */
  glowStrength: number;
  /** Very rare, soft-blurred warm ember count (0 for Dergâh/lamps; max 3 for Mağara campfire). */
  rareEmberCount: number;
  /** Horizontal bed spread for rare ember origins relative to drawH. */
  emberSpread?: number;
  /** Vertical rise distance for rare embers relative to drawH. */
  emberRise?: number;
  /** Optional scale multiplier for organic wick flame when hasPhotoFire is false. */
  wickFlameScale?: number;
}

/**
 * Pixel-verified coordinates across all 2688×1512 (16:9) background photographs.
 */
const SCENE_FIRE_SOURCES: Record<FireSceneKey, readonly FireSourceSpec[]> = {
  // Dergâh Hücresi (3. Şahıs) — /dergah-3d-bg.jpg (tightened warm arch bounce; layered live fire in Canvas)
  dergah_3p: [
    {
      id: 'dergah-3p-hearth',
      hasPhotoFire: true,
      isLargeFire: true,
      x: 0.515,
      y: 0.535,
      innerGlowScale: 0.19,
      ambientGlowScale: 0.44,
      glowStrength: 0.54,
      rareEmberCount: 0,
    },
  ],
  // Dergâh Hücresi (1. Şahıs) — /rahle-bg.jpg (tightened warm arch bounce; layered live fire in Canvas)
  dergah_1p: [
    {
      id: 'dergah-1p-hearth',
      hasPhotoFire: true,
      isLargeFire: true,
      x: 0.494,
      y: 0.464,
      innerGlowScale: 0.23,
      ambientGlowScale: 0.52,
      glowStrength: 0.56,
      rareEmberCount: 0,
    },
  ],
  // Dağ İnzivası / Mağara (3. Şahıs) — /magara-bg.jpg (campfire fully driven in seamless Canvas; lit clay kandil glow here)
  magara_3p: [
    {
      id: 'magara-3p-kandil',
      hasPhotoFire: true,
      isLargeFire: false,
      x: 0.1287,
      y: 0.623,
      innerGlowScale: 0.095,
      ambientGlowScale: 0.26,
      glowStrength: 0.64,
      rareEmberCount: 0,
    },
  ],
  // Dağ İnzivası / Mağara (1. Şahıs) — /magara-1p-bg.jpg (cleaned clay kandil; crisp procedural flame in Canvas + soft screen aura here)
  magara_1p: [
    {
      id: 'magara-1p-kandil',
      hasPhotoFire: true,
      isLargeFire: false,
      x: 0.1476,
      y: 0.786,
      innerGlowScale: 0.145,
      ambientGlowScale: 0.38,
      glowStrength: 0.68,
      rareEmberCount: 0,
    },
  ],
  // Ağaç Gölgesi (3. Şahıs) — /agac-bg.jpg (unlit clay oil lamp on tree root -> organic wick flame)
  agac_3p: [
    {
      id: 'agac-3p-kandil',
      hasPhotoFire: false,
      isLargeFire: false,
      x: 0.3572,
      y: 0.6738,
      innerGlowScale: 0.078,
      ambientGlowScale: 0.21,
      glowStrength: 0.54,
      rareEmberCount: 0,
      wickFlameScale: 0.96,
    },
  ],
  // Çöl (3. Şahıs) — /col-bg.jpg (subtle coal-bed light; slender flames in full Canvas)
  col_3p: [
    {
      id: 'col-3p-campfire',
      hasPhotoFire: true,
      isLargeFire: true,
      x: 0.3112,
      y: 0.626,
      innerGlowScale: 0.09,
      ambientGlowScale: 0.20,
      glowStrength: 0.22,
      rareEmberCount: 0,
    },
  ],
};

interface RareEmberSeed {
  offsetFrac: number;
  startYFrac: number;
  driftFrac: number;
  riseFrac: number;
  sizePxScale: number;
  durationSec: number;
  delaySec: number;
}

// Strictly 3 rare, staggered soft-blurred warm ember glows for Mağara campfire.
// Each stays completely invisible for ~60% of its long cycle before softly rising & fading.
const RARE_EMBER_SEEDS: readonly RareEmberSeed[] = [
  { offsetFrac: -0.22, startYFrac: 0.06, driftFrac: 0.78, riseFrac: 0.96, sizePxScale: 0.0026, durationSec: 11.4, delaySec: -2.1 },
  { offsetFrac: 0.18, startYFrac: 0.02, driftFrac: -0.72, riseFrac: 1.08, sizePxScale: 0.0023, durationSec: 13.8, delaySec: -6.9 },
  { offsetFrac: -0.04, startYFrac: -0.02, driftFrac: 0.52, riseFrac: 0.88, sizePxScale: 0.0024, durationSec: 15.2, delaySec: -11.3 },
];

interface DustMoteSeed {
  /** Normalized photo X inside the hearth/candle-lit dark air. */
  x: number;
  /** Normalized photo Y inside the hearth/candle-lit dark air. */
  y: number;
  /** Soft glowing mote diameter in px. */
  sizePx: number;
  /** Soft blur radius in px so no mote ever looks sharp or snow-like. */
  blurPx: number;
  /** Ultra-low peak opacity (0.12 - 0.21). */
  peakOpacity: number;
  /** Slow aimless drift cycle duration in seconds. */
  durationSec: number;
  delaySec: number;
  variant: 'a' | 'b' | 'c';
}

// Strictly 5 ultra-transparent slow-drifting dust motes confined to Dergâh 3P's left window light shaft.
const DERGAH_3P_WINDOW_MOTES: readonly DustMoteSeed[] = [
  { x: 0.298, y: 0.225, sizePx: 2.5, blurPx: 1.3, peakOpacity: 0.14, durationSec: 18.4, delaySec: -2.4, variant: 'a' },
  { x: 0.322, y: 0.295, sizePx: 2.2, blurPx: 1.2, peakOpacity: 0.15, durationSec: 21.6, delaySec: -8.1, variant: 'b' },
  { x: 0.344, y: 0.362, sizePx: 2.7, blurPx: 1.4, peakOpacity: 0.13, durationSec: 24.2, delaySec: -14.2, variant: 'c' },
  { x: 0.362, y: 0.425, sizePx: 2.3, blurPx: 1.2, peakOpacity: 0.12, durationSec: 19.8, delaySec: -5.3, variant: 'a' },
  { x: 0.314, y: 0.352, sizePx: 2.4, blurPx: 1.3, peakOpacity: 0.13, durationSec: 22.8, delaySec: -11.7, variant: 'b' },
];

// Strictly 5 ultra-transparent slow-drifting dust motes confined to Dergâh 1P's left window light shaft.
const DERGAH_1P_WINDOW_MOTES: readonly DustMoteSeed[] = [
  { x: 0.152, y: 0.128, sizePx: 2.6, blurPx: 1.3, peakOpacity: 0.14, durationSec: 18.8, delaySec: -3.1, variant: 'a' },
  { x: 0.184, y: 0.205, sizePx: 2.3, blurPx: 1.2, peakOpacity: 0.15, durationSec: 22.1, delaySec: -9.4, variant: 'b' },
  { x: 0.218, y: 0.285, sizePx: 2.8, blurPx: 1.4, peakOpacity: 0.13, durationSec: 24.6, delaySec: -15.2, variant: 'c' },
  { x: 0.246, y: 0.355, sizePx: 2.4, blurPx: 1.2, peakOpacity: 0.11, durationSec: 20.2, delaySec: -6.0, variant: 'a' },
  { x: 0.172, y: 0.272, sizePx: 2.5, blurPx: 1.3, peakOpacity: 0.13, durationSec: 23.0, delaySec: -12.3, variant: 'b' },
];

// Whisper-subtle foreground air motes on Plane 2 (depth: 2) for Mağara, Ağaç Gölgesi & Çöl İnzivası
const FOREGROUND_AIR_MOTES: Record<'magara' | 'agac' | 'col', readonly DustMoteSeed[]> = {
  magara: [
    { x: 0.28, y: 0.42, sizePx: 2.4, blurPx: 1.4, peakOpacity: 0.11, durationSec: 21.0, delaySec: -4.2, variant: 'a' },
    { x: 0.46, y: 0.34, sizePx: 2.1, blurPx: 1.3, peakOpacity: 0.10, durationSec: 24.4, delaySec: -11.5, variant: 'b' },
    { x: 0.64, y: 0.48, sizePx: 2.5, blurPx: 1.5, peakOpacity: 0.11, durationSec: 19.6, delaySec: -7.8, variant: 'c' },
    { x: 0.38, y: 0.58, sizePx: 2.2, blurPx: 1.3, peakOpacity: 0.09, durationSec: 22.8, delaySec: -15.1, variant: 'a' },
  ],
  agac: [
    { x: 0.24, y: 0.32, sizePx: 2.5, blurPx: 1.3, peakOpacity: 0.14, durationSec: 20.5, delaySec: -3.4, variant: 'a' },
    { x: 0.48, y: 0.26, sizePx: 2.2, blurPx: 1.2, peakOpacity: 0.13, durationSec: 23.8, delaySec: -9.7, variant: 'b' },
    { x: 0.68, y: 0.38, sizePx: 2.6, blurPx: 1.4, peakOpacity: 0.12, durationSec: 26.2, delaySec: -16.4, variant: 'c' },
    { x: 0.36, y: 0.52, sizePx: 2.1, blurPx: 1.2, peakOpacity: 0.11, durationSec: 21.9, delaySec: -6.8, variant: 'a' },
  ],
  col: [
    { x: 0.34, y: 0.46, sizePx: 2.3, blurPx: 1.4, peakOpacity: 0.10, durationSec: 19.4, delaySec: -2.8, variant: 'a' },
    { x: 0.56, y: 0.38, sizePx: 2.1, blurPx: 1.3, peakOpacity: 0.10, durationSec: 22.6, delaySec: -10.2, variant: 'b' },
    { x: 0.72, y: 0.50, sizePx: 2.5, blurPx: 1.5, peakOpacity: 0.09, durationSec: 24.8, delaySec: -14.7, variant: 'c' },
    { x: 0.44, y: 0.60, sizePx: 2.2, blurPx: 1.3, peakOpacity: 0.09, durationSec: 21.2, delaySec: -6.1, variant: 'a' },
  ],
};

interface SoftBounceSpec {
  id: string;
  x: number;
  y: number;
  widthScale: number;
  heightScale: number;
  baseOpacity: number;
  gradient: string;
  durationSec: number;
}

// Photo-integrated soft-light wall/hands/hearth bounce washes (focused tightly on arch & stone, zero pale haze)
const SCENE_SOFT_BOUNCE: Partial<Record<FireSceneKey, readonly SoftBounceSpec[]>> = {
  dergah_3p: [
    {
      id: 'dergah-3p-hearth-soft-wash',
      x: 0.515,
      y: 0.525,
      widthScale: 0.68,
      heightScale: 0.58,
      baseOpacity: 0.19,
      durationSec: 7.4,
      gradient:
        'radial-gradient(ellipse 54% 50% at 50% 54%, rgba(255, 190, 102, 0.64) 0%, rgba(226, 122, 38, 0.26) 42%, rgba(154, 60, 14, 0.05) 70%, rgba(0, 0, 0, 0) 100%)',
    },
  ],
  dergah_1p: [
    {
      id: 'dergah-1p-hearth-soft-wash',
      x: 0.494,
      y: 0.485,
      widthScale: 0.74,
      heightScale: 0.64,
      baseOpacity: 0.21,
      durationSec: 7.1,
      gradient:
        'radial-gradient(ellipse 56% 52% at 50% 48%, rgba(255, 194, 108, 0.62) 0%, rgba(224, 120, 38, 0.25) 44%, rgba(146, 58, 12, 0.05) 72%, rgba(0, 0, 0, 0) 100%)',
    },
  ],
  magara_3p: [
    {
      id: 'magara-3p-stone-fire-wash',
      x: 0.56,
      y: 0.56,
      widthScale: 1.12,
      heightScale: 0.96,
      baseOpacity: 0.14,
      durationSec: 6.4,
      gradient:
        'radial-gradient(ellipse 55% 55% at 56% 62%, rgba(255, 188, 96, 0.72) 0%, rgba(226, 116, 36, 0.32) 42%, rgba(140, 56, 14, 0.07) 72%, rgba(0, 0, 0, 0) 100%)',
    },
  ],
  magara_1p: [
    {
      id: 'magara-1p-hands-book-wash',
      x: 0.36,
      y: 0.73,
      widthScale: 1.06,
      heightScale: 0.78,
      baseOpacity: 0.36,
      durationSec: 5.9,
      gradient:
        'radial-gradient(ellipse 62% 58% at 32% 58%, rgba(255, 206, 122, 0.76) 0%, rgba(238, 138, 48, 0.34) 44%, rgba(164, 72, 18, 0.08) 74%, rgba(0, 0, 0, 0) 100%)',
    },
  ],
  col_3p: [
    {
      id: 'col-3p-stone-tent-bounce',
      x: 0.3112,
      y: 0.634,
      widthScale: 0.22,
      heightScale: 0.14,
      baseOpacity: 0.09,
      durationSec: 6.8,
      gradient:
        'radial-gradient(ellipse 56% 52% at 50% 54%, rgba(255, 184, 88, 0.52) 0%, rgba(226, 118, 38, 0.20) 46%, rgba(146, 56, 12, 0.04) 74%, rgba(0, 0, 0, 0) 100%)',
    },
  ],
};

export function resolveFireSceneKey(
  focusStyle: FocusStyle,
  sittingVenue: SittingVenue,
  cameraViewMode: CameraViewMode
): FireSceneKey | null {
  if (focusStyle !== 'sitting') return null;
  if (sittingVenue === 'dergah_hucresi') {
    return cameraViewMode === 'first_person' ? 'dergah_1p' : 'dergah_3p';
  }
  if (sittingVenue === 'magara') {
    return cameraViewMode === 'first_person' ? 'magara_1p' : 'magara_3p';
  }
  if (sittingVenue === 'agac_golgesi') {
    return 'agac_3p';
  }
  if (sittingVenue === 'col_inzivasi') {
    return 'col_3p';
  }
  return null;
}

interface FireAtmosphereProps {
  focusStyle: FocusStyle;
  sittingVenue: SittingVenue;
  cameraViewMode: CameraViewMode;
  stageRef: RefObject<HTMLDivElement | null>;
  isMobileOptimized?: boolean;
}

/**
 * Per-venue photo-integrated cinematic light & atmosphere layer (pointer-events: none):
 * - Desktop: Soft screen/soft-light ambient glow washes, dust motes, and living canopy motion.
 * - Android APK / Mobile (`isMobileOptimized`): Strips `mix-blend-mode` and CSS `filter: blur()`
 *   that trigger Skia tile flickering in Android WebView, using clean fixed-size `radial-gradient`
 *   layers with low-frequency `opacity` breathing and GPU `backface-visibility: hidden` isolation.
 */
export const FireAtmosphere = memo(function FireAtmosphere({
  focusStyle,
  sittingVenue,
  cameraViewMode,
  stageRef,
  isMobileOptimized = false,
}: FireAtmosphereProps) {
  const sceneKey = resolveFireSceneKey(focusStyle, sittingVenue, cameraViewMode);
  const sources = sceneKey ? SCENE_FIRE_SOURCES[sceneKey] : [];
  const softBounces = sceneKey ? SCENE_SOFT_BOUNCE[sceneKey] ?? [] : [];
  const isDergah = sceneKey === 'dergah_3p' || sceneKey === 'dergah_1p';
  const isMagara = sceneKey === 'magara_3p' || sceneKey === 'magara_1p';
  const isAgac = sceneKey === 'agac_3p';
  const isCol = sceneKey === 'col_3p';

  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 z-[2] pointer-events-none select-none overflow-hidden"
    >
      {/* Photo-locked stage (Plane 1): exact (imgX, imgY, drawW, drawH) synchronized every frame */}
      <div
        ref={stageRef}
        className="absolute top-0 left-0 overflow-visible will-change-transform opacity-0 invisible"
        style={{ backfaceVisibility: 'hidden' }}
      >
        {/* A. Per-venue soft-light bounce washes (omitted on mobile where normal radial glow handles warmth smoothly) */}
        {!isMobileOptimized &&
          softBounces.map((wash) => (
            <div
              key={wash.id}
              className="menzil-hearth-soft-wash absolute pointer-events-none"
              style={{
                left: `${(wash.x * 100).toFixed(3)}%`,
                top: `${(wash.y * 100).toFixed(3)}%`,
                width: `calc(var(--fire-h) * ${wash.widthScale})`,
                height: `calc(var(--fire-h) * ${wash.heightScale})`,
                mixBlendMode: 'soft-light',
                background: wash.gradient,
                ['--wash-base' as string]: wash.baseOpacity.toFixed(3),
                ['--wash-dur' as string]: `${wash.durationSec}s`,
              }}
            />
          ))}

        {/* B. Photo-anchored fire / kandil glows (+ rare soft embers for Mağara campfire only) */}
        {sources.map((src) => {
          const rareEmbers =
            src.hasPhotoFire && src.rareEmberCount > 0
              ? RARE_EMBER_SEEDS.slice(0, src.rareEmberCount)
              : [];

          const anchorStyle: CSSProperties = {
            left: `${(src.x * 100).toFixed(4)}%`,
            top: `${(src.y * 100).toFixed(4)}%`,
          };

          const innerSize = `calc(var(--fire-h) * ${src.innerGlowScale})`;
          const ambientSize = `calc(var(--fire-h) * ${src.ambientGlowScale})`;

          return (
            <div
              key={src.id}
              className="absolute overflow-visible"
              style={anchorStyle}
            >
              {/* 1. Broad, edgeless ambient warm light wash */}
              <div
                className={`${
                  isMobileOptimized ? 'menzil-fire-glow-mobile' : 'menzil-fire-glow-b'
                } absolute top-0 left-0 rounded-full pointer-events-none`}
                style={{
                  width: ambientSize,
                  height: ambientSize,
                  ...(isMobileOptimized ? {} : { mixBlendMode: 'screen' as const }),
                  ['--glow-base' as string]: (
                    src.glowStrength * (isMobileOptimized ? 0.28 : 0.42)
                  ).toFixed(3),
                  opacity: `calc(${(
                    src.glowStrength * (isMobileOptimized ? 0.28 : 0.42)
                  ).toFixed(3)} * var(--fire-boost, 1))`,
                  background:
                    'radial-gradient(circle, rgba(255, 176, 74, 0.46) 0%, rgba(235, 118, 34, 0.20) 28%, rgba(176, 66, 14, 0.05) 56%, rgba(120, 38, 6, 0) 76%, rgba(0, 0, 0, 0) 100%)',
                }}
              />

              {/* 2. Inner focal warm light breath */}
              <div
                className={`${
                  isMobileOptimized ? 'menzil-fire-glow-mobile' : 'menzil-fire-glow-a'
                } absolute top-0 left-0 rounded-full pointer-events-none`}
                style={{
                  width: innerSize,
                  height: innerSize,
                  ...(isMobileOptimized
                    ? { animationDelay: '-2.1s' }
                    : { mixBlendMode: 'screen' as const }),
                  ['--glow-base' as string]: (
                    src.glowStrength * (isMobileOptimized ? 0.42 : 0.6)
                  ).toFixed(3),
                  opacity: `calc(${(
                    src.glowStrength * (isMobileOptimized ? 0.42 : 0.6)
                  ).toFixed(3)} * var(--fire-boost, 1))`,
                  background: src.isLargeFire
                    ? 'radial-gradient(circle, rgba(255, 224, 140, 0.54) 0%, rgba(255, 158, 56, 0.28) 32%, rgba(218, 86, 20, 0.08) 60%, rgba(160, 46, 8, 0) 80%, rgba(0, 0, 0, 0) 100%)'
                    : 'radial-gradient(circle, rgba(255, 232, 164, 0.52) 0%, rgba(252, 166, 64, 0.25) 34%, rgba(212, 92, 22, 0.07) 62%, rgba(140, 44, 8, 0) 82%, rgba(0, 0, 0, 0) 100%)',
                }}
              />

              {/* 3. Very rare, low-opacity soft embers — STRICTLY Mağara campfire (max 3) */}
              {rareEmbers.map((em, i) => {
                const spread = src.emberSpread ?? 0.038;
                const rise = src.emberRise ?? 0.135;
                const offsetX = `calc(var(--fire-h) * ${(em.offsetFrac * spread).toFixed(5)})`;
                const offsetY = `calc(var(--fire-h) * ${(em.startYFrac * 0.05).toFixed(5)})`;
                const emberSize = `max(2.2px, calc(var(--fire-h) * ${em.sizePxScale}))`;
                const emberStyle: CSSProperties = {
                  left: offsetX,
                  top: offsetY,
                  width: emberSize,
                  height: emberSize,
                  ...(isMobileOptimized
                    ? {}
                    : { mixBlendMode: 'screen' as const, filter: 'blur(0.85px)' }),
                  animationDelay: `${em.delaySec}s`,
                  ['--ember-dur' as string]: `${em.durationSec}s`,
                  ['--ember-drift' as string]: `calc(var(--fire-h) * ${(em.driftFrac * spread * 0.55).toFixed(5)})`,
                  ['--ember-rise' as string]: `calc(var(--fire-h) * ${(-rise * em.riseFrac).toFixed(5)})`,
                  background:
                    'radial-gradient(circle, rgba(255, 224, 156, 0.92) 0%, rgba(246, 138, 42, 0.62) 48%, rgba(204, 68, 14, 0) 100%)',
                };

                return (
                  <span
                    key={`${src.id}-ember-${i}`}
                    className="menzil-rare-ember absolute rounded-full pointer-events-none"
                    style={emberStyle}
                  />
                );
              })}

              {/* 4. Organic oil-lamp flame — STRICTLY when hasPhotoFire === false (Ağaç Dibi Kandili) */}
              {!src.hasPhotoFire && (
                <div
                  className="absolute left-0 bottom-0 overflow-visible pointer-events-none"
                  style={{
                    transform: 'translate3d(0, 1px, 0)',
                    backfaceVisibility: 'hidden',
                    ...(isMobileOptimized ? {} : { mixBlendMode: 'screen' as const }),
                  }}
                >
                  <div
                    className="absolute left-0 bottom-0 rounded-full"
                    style={{
                      transform: 'translateX(-50%)',
                      width: `calc(var(--fire-h) * ${0.0072 * (src.wickFlameScale ?? 1)})`,
                      height: `calc(var(--fire-h) * ${0.0052 * (src.wickFlameScale ?? 1)})`,
                      background:
                        'radial-gradient(circle, rgba(164, 188, 255, 0.34) 0%, rgba(235, 138, 42, 0.26) 55%, rgba(0, 0, 0, 0) 100%)',
                      ...(isMobileOptimized ? {} : { filter: 'blur(0.9px)' }),
                    }}
                  />
                  <div
                    className={`${
                      isMobileOptimized ? 'menzil-lamp-mobile-breath' : 'menzil-lamp-outer'
                    } absolute left-0 bottom-0`}
                    style={{
                      width: `calc(var(--fire-h) * ${0.0145 * (src.wickFlameScale ?? 1)})`,
                      height: `calc(var(--fire-h) * ${0.0255 * (src.wickFlameScale ?? 1)})`,
                      borderRadius: '52% 48% 50% 50% / 68% 66% 34% 32%',
                      background:
                        'radial-gradient(ellipse 68% 72% at 50% 66%, rgba(255, 206, 108, 0.78) 0%, rgba(248, 134, 34, 0.52) 46%, rgba(204, 68, 14, 0.16) 76%, rgba(160, 42, 6, 0) 100%)',
                      ...(isMobileOptimized ? {} : { filter: 'blur(1.8px)' }),
                    }}
                  />
                  <div
                    className={`${
                      isMobileOptimized ? 'menzil-lamp-mobile-breath' : 'menzil-lamp-mid'
                    } absolute left-0`}
                    style={{
                      bottom: `calc(var(--fire-h) * ${0.0014 * (src.wickFlameScale ?? 1)})`,
                      width: `calc(var(--fire-h) * ${0.0092 * (src.wickFlameScale ?? 1)})`,
                      height: `calc(var(--fire-h) * ${0.0185 * (src.wickFlameScale ?? 1)})`,
                      borderRadius: '50% 50% 48% 52% / 66% 66% 34% 34%',
                      background:
                        'radial-gradient(ellipse 64% 70% at 50% 68%, rgba(255, 252, 224, 0.92) 0%, rgba(255, 208, 96, 0.76) 44%, rgba(242, 128, 28, 0.22) 80%, rgba(214, 76, 12, 0) 100%)',
                      ...(isMobileOptimized
                        ? { animationDelay: '-1.6s' }
                        : { filter: 'blur(0.85px)' }),
                    }}
                  />
                  <div
                    className={`${
                      isMobileOptimized ? 'menzil-lamp-mobile-breath' : 'menzil-lamp-core'
                    } absolute left-0`}
                    style={{
                      bottom: `calc(var(--fire-h) * ${0.0024 * (src.wickFlameScale ?? 1)})`,
                      width: `calc(var(--fire-h) * ${0.0046 * (src.wickFlameScale ?? 1)})`,
                      height: `calc(var(--fire-h) * ${0.0098 * (src.wickFlameScale ?? 1)})`,
                      borderRadius: '50% 50% 48% 52% / 64% 64% 36% 36%',
                      background:
                        'radial-gradient(ellipse 68% 72% at 50% 65%, rgba(255, 254, 244, 0.96) 0%, rgba(255, 236, 168, 0.82) 56%, rgba(255, 186, 74, 0) 100%)',
                      ...(isMobileOptimized
                        ? { animationDelay: '-2.9s' }
                        : { filter: 'blur(0.45px)' }),
                    }}
                  />
                </div>
              )}
            </div>
          );
        })}

        {/* D. Ağaç Gölgesi only: Photo-locked living foliage canopy (mobile-safe GPU isolation) */}
        {isAgac && <TreeCanopyAtmosphere isMobileOptimized={isMobileOptimized} />}
      </div>

      {/* Static foreground floating dust/pollen & soft ambient air light halos */}
      <div
        className="absolute inset-0 pointer-events-none select-none"
        style={{ backfaceVisibility: 'hidden', transform: 'translateZ(0)' }}
      >
        {/* Dergâh Plane 2: Sunlit window dust motes + soft foreground ambient candle/hearth air warmth */}
        {isDergah && (
          <>
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                ...(isMobileOptimized ? {} : { mixBlendMode: 'screen' as const }),
                opacity: isMobileOptimized ? 0.09 : 0.14,
                background:
                  sceneKey === 'dergah_1p'
                    ? 'radial-gradient(ellipse 46% 42% at 62% 52%, rgba(255, 206, 126, 0.42) 0%, rgba(235, 146, 58, 0.12) 48%, rgba(0, 0, 0, 0) 78%)'
                    : 'radial-gradient(ellipse 44% 40% at 54% 55%, rgba(255, 202, 120, 0.38) 0%, rgba(232, 142, 54, 0.10) 48%, rgba(0, 0, 0, 0) 78%)',
              }}
            />
            {(sceneKey === 'dergah_1p' ? DERGAH_1P_WINDOW_MOTES : DERGAH_3P_WINDOW_MOTES).map(
              (m, idx) => (
                <span
                  key={`dergah-dust-${sceneKey}-${idx}`}
                  className={`absolute rounded-full pointer-events-none ${
                    m.variant === 'a'
                      ? 'menzil-dust-mote-a'
                      : m.variant === 'b'
                        ? 'menzil-dust-mote-b'
                        : 'menzil-dust-mote-c'
                  }`}
                  style={{
                    left: `${(m.x * 100).toFixed(2)}%`,
                    top: `${(m.y * 100).toFixed(2)}%`,
                    width: `${m.sizePx}px`,
                    height: `${m.sizePx}px`,
                    ...(isMobileOptimized
                      ? {}
                      : { filter: `blur(${m.blurPx}px)`, mixBlendMode: 'screen' as const }),
                    animationDuration: `${m.durationSec}s`,
                    animationDelay: `${m.delaySec}s`,
                    ['--mote-peak' as string]: m.peakOpacity.toFixed(3),
                    background:
                      'radial-gradient(circle, rgba(255, 240, 212, 0.88) 0%, rgba(242, 210, 158, 0.4) 52%, rgba(214, 170, 108, 0) 100%)',
                  }}
                />
              )
            )}
          </>
        )}

        {/* Mağara Plane 2: Soft foreground cave-air warm halo & gentle airborne motes */}
        {isMagara && (
          <>
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                ...(isMobileOptimized ? {} : { mixBlendMode: 'screen' as const }),
                opacity: isMobileOptimized ? 0.08 : 0.11,
                background:
                  sceneKey === 'magara_1p'
                    ? 'radial-gradient(ellipse 44% 38% at 24% 72%, rgba(255, 196, 110, 0.42) 0%, rgba(226, 128, 46, 0.12) 52%, rgba(0, 0, 0, 0) 80%)'
                    : 'radial-gradient(ellipse 46% 38% at 48% 66%, rgba(255, 190, 102, 0.36) 0%, rgba(224, 122, 42, 0.10) 52%, rgba(0, 0, 0, 0) 80%)',
              }}
            />
            {FOREGROUND_AIR_MOTES.magara.map((m, idx) => (
              <span
                key={`magara-air-${idx}`}
                className={`absolute rounded-full pointer-events-none ${
                  m.variant === 'a'
                    ? 'menzil-dust-mote-a'
                    : m.variant === 'b'
                      ? 'menzil-dust-mote-b'
                      : 'menzil-dust-mote-c'
                }`}
                style={{
                  left: `${(m.x * 100).toFixed(2)}%`,
                  top: `${(m.y * 100).toFixed(2)}%`,
                  width: `${m.sizePx}px`,
                  height: `${m.sizePx}px`,
                  ...(isMobileOptimized
                    ? {}
                    : { filter: `blur(${m.blurPx}px)`, mixBlendMode: 'screen' as const }),
                  animationDuration: `${m.durationSec}s`,
                  animationDelay: `${m.delaySec}s`,
                  ['--mote-peak' as string]: m.peakOpacity.toFixed(3),
                  background:
                    'radial-gradient(circle, rgba(255, 232, 190, 0.85) 0%, rgba(242, 194, 128, 0.36) 52%, rgba(214, 150, 82, 0) 100%)',
                }}
              />
            ))}
          </>
        )}

        {/* Ağaç Gölgesi Plane 2: Sunlit foreground pollen specks & soft sunlit air depth */}
        {isAgac && (
          <>
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                ...(isMobileOptimized ? {} : { mixBlendMode: 'soft-light' as const }),
                opacity: isMobileOptimized ? 0.07 : 0.12,
                background:
                  'radial-gradient(ellipse 52% 40% at 62% 28%, rgba(255, 246, 212, 0.44) 0%, rgba(244, 224, 168, 0.14) 52%, rgba(0, 0, 0, 0) 80%)',
              }}
            />
            {FOREGROUND_AIR_MOTES.agac.map((m, idx) => (
              <span
                key={`agac-pollen-${idx}`}
                className={`absolute rounded-full pointer-events-none ${
                  m.variant === 'a'
                    ? 'menzil-dust-mote-a'
                    : m.variant === 'b'
                      ? 'menzil-dust-mote-b'
                      : 'menzil-dust-mote-c'
                }`}
                style={{
                  left: `${(m.x * 100).toFixed(2)}%`,
                  top: `${(m.y * 100).toFixed(2)}%`,
                  width: `${m.sizePx}px`,
                  height: `${m.sizePx}px`,
                  ...(isMobileOptimized
                    ? {}
                    : { filter: `blur(${m.blurPx}px)`, mixBlendMode: 'screen' as const }),
                  animationDuration: `${m.durationSec}s`,
                  animationDelay: `${m.delaySec}s`,
                  ['--mote-peak' as string]: m.peakOpacity.toFixed(3),
                  background:
                    'radial-gradient(circle, rgba(255, 248, 220, 0.88) 0%, rgba(235, 222, 168, 0.38) 54%, rgba(196, 186, 126, 0) 100%)',
                }}
              />
            ))}
          </>
        )}

        {/* Çöl İnzivası Plane 2: Sunlit golden desert air specks & subtle campfire warm air sheen */}
        {isCol && (
          <>
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                ...(isMobileOptimized ? {} : { mixBlendMode: 'screen' as const }),
                opacity: isMobileOptimized ? 0.06 : 0.09,
                background:
                  'radial-gradient(ellipse 40% 34% at 34% 62%, rgba(255, 202, 120, 0.36) 0%, rgba(234, 146, 62, 0.10) 52%, rgba(0, 0, 0, 0) 80%)',
              }}
            />
            {FOREGROUND_AIR_MOTES.col.map((m, idx) => (
              <span
                key={`col-dust-${idx}`}
                className={`absolute rounded-full pointer-events-none ${
                  m.variant === 'a'
                    ? 'menzil-dust-mote-a'
                    : m.variant === 'b'
                      ? 'menzil-dust-mote-b'
                      : 'menzil-dust-mote-c'
                }`}
                style={{
                  left: `${(m.x * 100).toFixed(2)}%`,
                  top: `${(m.y * 100).toFixed(2)}%`,
                  width: `${m.sizePx}px`,
                  height: `${m.sizePx}px`,
                  ...(isMobileOptimized
                    ? {}
                    : { filter: `blur(${m.blurPx}px)`, mixBlendMode: 'screen' as const }),
                  animationDuration: `${m.durationSec}s`,
                  animationDelay: `${m.delaySec}s`,
                  ['--mote-peak' as string]: m.peakOpacity.toFixed(3),
                  background:
                    'radial-gradient(circle, rgba(255, 236, 198, 0.84) 0%, rgba(238, 198, 134, 0.34) 54%, rgba(212, 162, 98, 0) 100%)',
                }}
              />
            ))}
          </>
        )}
      </div>

      {/* Viewport-edge cinematic framing: warm umber vignette for Dergâh, cool-stone contrast for Mağara */}
      {isDergah && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse 76% 74% at 50% 52%, transparent 48%, rgba(16, 10, 5, 0.22) 78%, rgba(8, 5, 3, 0.48) 100%)',
          }}
        />
      )}
      {isMagara && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse 74% 72% at 52% 54%, transparent 44%, rgba(11, 18, 28, 0.25) 76%, rgba(5, 9, 17, 0.50) 100%)',
          }}
        />
      )}
    </div>
  );
});
