import { useEffect, useRef, useState } from 'react';
import {
  areSceneImagesReady,
  ensureVenueImages,
  getVenueImageUrls,
  subscribeImageCacheSettled,
} from '../engine/imageCache';
import { CameraViewMode, FocusStyle, SittingVenue } from '../types/menzil';
import { hideNativeSplash } from '../utils/nativeBridge';

interface SplashScreenProps {
  initialFocusStyle: FocusStyle;
  initialSittingVenue: SittingVenue;
  initialCameraViewMode: CameraViewMode;
}

const MIN_DISPLAY_MS = 850;
const MAX_WAIT_MS = 2200;
const FADE_DURATION_MS = 650;

/**
 * Full-screen warm obsidian launch screen (`#120E0A`) that bridges app launch
 * cleanly into the opening scene without any white flash or sudden pop-in.
 * Waits until the opening scene's background image is decoded (min 850ms,
 * safety max 2200ms), then smoothly fades out over 650ms and unmounts.
 */
export function SplashScreen({
  initialFocusStyle,
  initialSittingVenue,
  initialCameraViewMode,
}: SplashScreenProps) {
  const [phase, setPhase] = useState<'visible' | 'fading' | 'gone'>('visible');
  const initialConfigRef = useRef({
    focusStyle: initialFocusStyle,
    sittingVenue: initialSittingVenue,
    cameraViewMode: initialCameraViewMode,
  });

  useEffect(() => {
    const { focusStyle, sittingVenue, cameraViewMode } = initialConfigRef.current;
    const requiredUrls = getVenueImageUrls(focusStyle, sittingVenue, cameraViewMode);

    // Ensure opening venue's background is prioritized immediately
    ensureVenueImages(focusStyle, sittingVenue, cameraViewMode);

    // Hand off seamlessly from Android Capacitor SplashScreen into our web splash
    hideNativeSplash(400);

    let minElapsed = false;
    let sceneReady = requiredUrls.length === 0 || areSceneImagesReady(requiredUrls);
    let fadeStarted = false;
    let unmountTimerId: number | null = null;

    const beginFadeOut = () => {
      if (fadeStarted) return;
      fadeStarted = true;
      setPhase('fading');
      unmountTimerId = window.setTimeout(() => {
        setPhase('gone');
      }, FADE_DURATION_MS + 40);
    };

    const tryFinish = () => {
      if (minElapsed && sceneReady) {
        beginFadeOut();
      }
    };

    const minTimerId = window.setTimeout(() => {
      minElapsed = true;
      tryFinish();
    }, MIN_DISPLAY_MS);

    const maxTimerId = window.setTimeout(() => {
      sceneReady = true;
      minElapsed = true;
      beginFadeOut();
    }, MAX_WAIT_MS);

    const unsubscribe = subscribeImageCacheSettled(() => {
      if (!sceneReady && areSceneImagesReady(requiredUrls)) {
        sceneReady = true;
        tryFinish();
      }
    });

    return () => {
      window.clearTimeout(minTimerId);
      window.clearTimeout(maxTimerId);
      if (unmountTimerId !== null) {
        window.clearTimeout(unmountTimerId);
      }
      unsubscribe();
    };
  }, []);

  if (phase === 'gone') return null;

  const isFading = phase === 'fading';

  return (
    <div
      role="presentation"
      aria-hidden={isFading}
      className={`fixed inset-0 z-[120] flex flex-col items-center justify-center bg-[#120E0A] select-none transition-[opacity,transform] duration-[650ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isFading
          ? 'opacity-0 scale-[1.02] pointer-events-none'
          : 'opacity-100 scale-100 pointer-events-auto'
      }`}
    >
      {/* Subtle warm radial room glow behind the emblem */}
      <div className="relative flex flex-col items-center justify-center">
        <div
          aria-hidden="true"
          className="menzil-splash-glow pointer-events-none absolute -inset-12 rounded-full bg-[radial-gradient(circle,rgba(217,167,96,0.22)_0%,rgba(243,213,165,0.08)_42%,rgba(18,14,10,0)_72%)] blur-xl"
        />

        <img
          src={`${import.meta.env.BASE_URL}icon.svg`}
          alt="İnziva"
          width={92}
          height={92}
          decoding="async"
          className="relative h-[88px] w-[88px] sm:h-[96px] sm:w-[96px] drop-shadow-[0_12px_28px_rgba(217,167,96,0.18)]"
        />

        <h1 className="font-editorial relative mt-6 text-[28px] sm:text-[31px] font-normal tracking-[0.28em] pl-[0.28em] text-[#F3D5A5]/95">
          İNZİVA
        </h1>

        <p className="relative mt-2 text-[12px] sm:text-[12.5px] font-light tracking-[0.14em] pl-[0.14em] text-[#D9A760]/60">
          Sükûnet ve Tefekkür
        </p>
      </div>
    </div>
  );
}
