import { memo, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  LiveEnvironmentTelemetry,
  LiveTimerClock,
  SteppeCanvasEngine,
} from '../engine/steppeScene';
import { ensureVenueImages } from '../engine/imageCache';
import {
  ActiveRestPose,
  CameraViewMode,
  FocusStyle,
  MenzilRoute,
  SittingVenue,
  SkyTimeMode,
  WeatherMode,
} from '../types/menzil';
import { computeCoverStageRect, publishActiveStageRect } from '../engine/sceneStageMath';
import { DesertStoneSandCover } from './DesertStoneSandCover';
import { FireAtmosphere } from './FireAtmosphere';
import { SceneStage } from './SceneStage';
import { stepAudioReactivity } from '../utils/audioReactivity';
import { isMobileOrNativePlatform } from '../utils/nativeBridge';

interface SteppeCanvasProps {
  timingRef: { current: LiveTimerClock };
  totalSeconds: number;
  isSleeping: boolean;
  focusStyle: FocusStyle;
  sittingVenue: SittingVenue;
  cameraViewMode: CameraViewMode;
  activePose: ActiveRestPose;
  isWalking: boolean;
  isActivityRunning: boolean;
  sunCycleEnabled: boolean;
  skyTimeMode: SkyTimeMode;
  sidebarOpen: boolean;
  route: MenzilRoute;
  weather: WeatherMode;
  onFootstep: (side: 'left' | 'right') => void;
  onStaffPlant: () => void;
  onTesbihBead: () => void;
  onPageTurn: (allowIdleScene?: boolean) => void;
  onCaveWaterDrop?: (fillRatio: number) => void;
  onPenScratch: () => void;
  onInkDip: () => void;
  onBookCover: (opening: boolean) => void;
  onBookFlip: (fast?: boolean) => void;
  onDryDustWindGust?: (durationSec: number) => void;
  onEnvironmentUpdate: (env: LiveEnvironmentTelemetry) => void;
}

/**
 * Memoized full-bleed HD Canvas container.
 * Starts its 60 FPS requestAnimationFrame engine strictly ONCE on mount and reads
 * continuous sub-second timer progress from timingRef — so React timer ticks NEVER
 * re-render the canvas or interrupt the animation loop.
 */
export const SteppeCanvas = memo(function SteppeCanvas({
  timingRef,
  totalSeconds,
  isSleeping,
  focusStyle,
  sittingVenue,
  cameraViewMode,
  activePose,
  isWalking,
  isActivityRunning,
  sunCycleEnabled,
  skyTimeMode,
  sidebarOpen,
  route,
  weather,
  onFootstep,
  onStaffPlant,
  onTesbihBead,
  onPageTurn,
  onCaveWaterDrop,
  onPenScratch,
  onInkDip,
  onBookCover,
  onBookFlip,
  onDryDustWindGust,
  onEnvironmentUpdate,
}: SteppeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fireStageRef = useRef<HTMLDivElement | null>(null);
  const sandStageRef = useRef<HTMLDivElement | null>(null);
  const lastPhotoBoundsRef = useRef({
    visible: false,
    imgX: Number.NaN,
    imgY: Number.NaN,
    drawW: Number.NaN,
    drawH: Number.NaN,
    nightF: Number.NaN,
    goldenF: Number.NaN,
    opacity: Number.NaN,
  });
  const engineRef = useRef<SteppeCanvasEngine | null>(null);
  const [isPannedAway, setIsPannedAway] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [swipeHintVisible, setSwipeHintVisible] = useState(false);
  const [isMobileOrNative, setIsMobileOrNative] = useState<boolean>(() =>
    isMobileOrNativePlatform()
  );

  useEffect(() => {
    const syncPlatform = () => {
      setIsMobileOrNative(isMobileOrNativePlatform());
    };
    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(min-width: 1024px) and (pointer: fine)')
        : null;
    mq?.addEventListener?.('change', syncPlatform);
    window.addEventListener('resize', syncPlatform);
    return () => {
      mq?.removeEventListener?.('change', syncPlatform);
      window.removeEventListener('resize', syncPlatform);
    };
  }, []);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    lastX: number;
    lastY: number;
    lastMoveMs: number;
    startX: number;
    startY: number;
    moved: boolean;
    lastTapMs: number;
  }>({
    active: false,
    pointerId: null,
    lastX: 0,
    lastY: 0,
    lastMoveMs: 0,
    startX: 0,
    startY: 0,
    moved: false,
    lastTapMs: 0,
  });

  const callbacksRef = useRef({
    onFootstep,
    onStaffPlant,
    onTesbihBead,
    onPageTurn,
    onCaveWaterDrop,
    onPenScratch,
    onInkDip,
    onBookCover,
    onBookFlip,
    onDryDustWindGust,
    onEnvironmentUpdate,
  });

  useEffect(() => {
    callbacksRef.current = {
      onFootstep,
      onStaffPlant,
      onTesbihBead,
      onPageTurn,
      onCaveWaterDrop,
      onPenScratch,
      onInkDip,
      onBookCover,
      onBookFlip,
      onDryDustWindGust,
      onEnvironmentUpdate,
    };
  }, [
    onFootstep,
    onStaffPlant,
    onTesbihBead,
    onPageTurn,
    onCaveWaterDrop,
    onPenScratch,
    onInkDip,
    onBookCover,
    onBookFlip,
    onDryDustWindGust,
    onEnvironmentUpdate,
  ]);

  const isRahleFirstPerson =
    focusStyle === 'sitting' &&
    sittingVenue === 'dergah_hucresi' &&
    cameraViewMode === 'first_person';
  // Dergâh 1. Şahıs pans on BOTH PC and Mobile/APK; all other sitting venues pan ONLY on Mobile/APK
  const isPanoramicScene =
    focusStyle === 'sitting' && !isSleeping && (isRahleFirstPerson || isMobileOrNative);

  // Brief, unobtrusive swipe cue when entering a wide panoramic scene on a portrait phone
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isPortraitNow = window.innerHeight > window.innerWidth;
    if (!isPanoramicScene || !isPortraitNow || isRahleFirstPerson) {
      setSwipeHintVisible(false);
      return;
    }
    setSwipeHintVisible(true);
    const timer = window.setTimeout(() => setSwipeHintVisible(false), 2900);
    const hideIfLandscape = () => {
      if (window.innerWidth >= window.innerHeight) {
        setSwipeHintVisible(false);
      }
    };
    window.addEventListener('resize', hideIfLandscape);
    window.addEventListener('orientationchange', hideIfLandscape);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', hideIfLandscape);
      window.removeEventListener('orientationchange', hideIfLandscape);
    };
  }, [isPanoramicScene, isRahleFirstPerson, sittingVenue, cameraViewMode]);

  // Mount-only effect: initializes high-DPI canvas engine and starts uninterrupted 60 FPS loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new SteppeCanvasEngine(
      canvas,
      {
        totalSeconds,
        isSleeping,
        focusStyle,
        sittingVenue,
        cameraViewMode,
        activePose,
        isWalking,
        isActivityRunning,
        sunCycleEnabled,
        skyTimeMode,
        sidebarOpen,
        route,
        weather,
      },
      timingRef,
      {
        onFootstep: (side) => callbacksRef.current.onFootstep(side),
        onStaffPlant: () => callbacksRef.current.onStaffPlant(),
        onTesbihBead: () => callbacksRef.current.onTesbihBead(),
        onPageTurn: (allowIdleScene) => callbacksRef.current.onPageTurn(allowIdleScene),
        onCaveWaterDrop: (fillRatio) => callbacksRef.current.onCaveWaterDrop?.(fillRatio),
        onPenScratch: () => callbacksRef.current.onPenScratch(),
        onInkDip: () => callbacksRef.current.onInkDip(),
        onBookCover: (opening) => callbacksRef.current.onBookCover(opening),
        onBookFlip: (fast) => callbacksRef.current.onBookFlip(fast),
        onFirstPersonPannedChange: (panned) => setIsPannedAway(panned),
        onDryDustWindGust: (dur) => callbacksRef.current.onDryDustWindGust?.(dur),
        onEnvironmentUpdate: (env) => callbacksRef.current.onEnvironmentUpdate(env),
        onPhotoBounds: (visible, imgX, imgY, drawW, drawH, nightF, goldenF, opacity) => {
          const el = fireStageRef.current;
          const sandEl = sandStageRef.current;
          if (!el && !sandEl) return;
          const prev = lastPhotoBoundsRef.current;
          const show = visible && drawW > 0 && drawH > 0 && opacity > 0.01;

          if (!show) {
            if (prev.visible || prev.opacity !== 0) {
              prev.visible = false;
              prev.opacity = 0;
              if (el) {
                el.style.opacity = '0';
                el.style.visibility = 'hidden';
              }
              if (sandEl) {
                sandEl.style.opacity = '0';
                sandEl.style.visibility = 'hidden';
              }
            }
            return;
          }

          const needsSandInit =
            Boolean(sandEl) &&
            (sandEl!.dataset.synced !== '1' ||
              !sandEl!.style.width ||
              !sandEl!.style.height ||
              sandEl!.style.visibility !== 'visible');

          if (!prev.visible) {
            prev.visible = true;
            if (el) el.style.visibility = 'visible';
            if (sandEl) sandEl.style.visibility = 'visible';
          }

          const hasSandTint = nightF > 0.02 || goldenF > 0.02;
          const sandBrightness = (1 - nightF * 0.56 - goldenF * 0.08).toFixed(3);
          const sandSaturate = (1 + goldenF * 0.24 - nightF * 0.34).toFixed(3);
          const sandHue = (-goldenF * 8 + nightF * 14).toFixed(1);
          const sandFilter = hasSandTint
            ? `brightness(${sandBrightness}) saturate(${sandSaturate}) hue-rotate(${sandHue}deg)`
            : 'none';
          const particleBrightness = (1 - nightF * 0.45 - goldenF * 0.05).toFixed(3);
          const particleFilter = hasSandTint
            ? `brightness(${particleBrightness}) saturate(${sandSaturate}) hue-rotate(${sandHue}deg)`
            : 'none';

          // Always ensure newly mounted sandStageRef inherits the latest locked bounds immediately
          if (sandEl && needsSandInit) {
            sandEl.dataset.synced = '1';
            sandEl.style.visibility = 'visible';
            sandEl.style.opacity = opacity.toFixed(3);
            sandEl.style.transform = `translate3d(${imgX.toFixed(2)}px, ${imgY.toFixed(2)}px, 0)`;
            sandEl.style.width = `${drawW.toFixed(2)}px`;
            sandEl.style.height = `${drawH.toFixed(2)}px`;
            sandEl.style.setProperty('--sand-filter', sandFilter);
            sandEl.style.setProperty('--sand-particle-filter', particleFilter);
          }

          if (!(Math.abs(opacity - prev.opacity) <= 0.012)) {
            prev.opacity = opacity;
            if (el) el.style.opacity = opacity.toFixed(3);
            if (sandEl) sandEl.style.opacity = opacity.toFixed(3);
          }

          if (
            !(Math.abs(imgX - prev.imgX) <= 0.05) ||
            !(Math.abs(imgY - prev.imgY) <= 0.05) ||
            !(Math.abs(drawW - prev.drawW) <= 0.1) ||
            !(Math.abs(drawH - prev.drawH) <= 0.1)
          ) {
            const vpW = Math.max(1, canvas.clientWidth || window.innerWidth);
            const vpH = Math.max(1, canvas.clientHeight || window.innerHeight);
            const baseStage = computeCoverStageRect(vpW, vpH, drawW, drawH, 0.5, 0.5);
            publishActiveStageRect({
              ...baseStage,
              renderWidth: drawW,
              renderHeight: drawH,
              offsetX: imgX,
              offsetY: imgY,
              visibleBounds: {
                visibleMinX: Math.max(0, Math.min(1, -imgX / Math.max(1, drawW))),
                visibleMaxX: Math.max(0, Math.min(1, (vpW - imgX) / Math.max(1, drawW))),
                visibleMinY: Math.max(0, Math.min(1, -imgY / Math.max(1, drawH))),
                visibleMaxY: Math.max(0, Math.min(1, (vpH - imgY) / Math.max(1, drawH))),
              },
            });
          }

          if (
            !(Math.abs(imgX - prev.imgX) <= 0.05) ||
            !(Math.abs(imgY - prev.imgY) <= 0.05)
          ) {
            prev.imgX = imgX;
            prev.imgY = imgY;
            const tf = `translate3d(${imgX.toFixed(2)}px, ${imgY.toFixed(2)}px, 0)`;
            if (el) el.style.transform = tf;
            if (sandEl) sandEl.style.transform = tf;
          }

          if (!(Math.abs(drawW - prev.drawW) <= 0.15)) {
            prev.drawW = drawW;
            const wPx = `${drawW.toFixed(2)}px`;
            if (el) el.style.width = wPx;
            if (sandEl) sandEl.style.width = wPx;
          }

          if (!(Math.abs(drawH - prev.drawH) <= 0.15)) {
            prev.drawH = drawH;
            const hPx = `${drawH.toFixed(2)}px`;
            if (el) {
              el.style.height = hPx;
              el.style.setProperty('--fire-h', hPx);
            }
            if (sandEl) sandEl.style.height = hPx;
          }

          const audioReact = stepAudioReactivity();
          const isFireVenue =
            audioReact.activeVenue === 'dergah_hucresi' ||
            audioReact.activeVenue === 'magara' ||
            audioReact.activeVenue === 'col_inzivasi';
          const fireReactFactor = isFireVenue ? audioReact.fireLightMul : 1;
          const nextFireBoost = (1 + nightF * 0.65 + goldenF * 0.25) * fireReactFactor;

          if (
            !(Math.abs(nightF - prev.nightF) <= 0.015) ||
            !(Math.abs(goldenF - prev.goldenF) <= 0.015) ||
            !(Math.abs(nextFireBoost - (prev as { fireBoost?: number }).fireBoost!) <= 0.018)
          ) {
            prev.nightF = nightF;
            prev.goldenF = goldenF;
            (prev as { fireBoost?: number }).fireBoost = nextFireBoost;
            if (el) {
              el.style.setProperty('--fire-night', nightF.toFixed(3));
              el.style.setProperty('--fire-boost', nextFireBoost.toFixed(3));
            }
            if (sandEl) {
              sandEl.style.setProperty('--sand-filter', sandFilter);
              sandEl.style.setProperty('--sand-particle-filter', particleFilter);
            }
          }
        },
      }
    );
    engineRef.current = engine;
    engine.start();

    const handleResize = () => engine.resize();
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(canvas);
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      resizeObserver.disconnect();
      engine.stop();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push discrete user setting changes (never called on per-second timer ticks!)
  useEffect(() => {
    engineRef.current?.updateState({
      totalSeconds,
      isSleeping,
      focusStyle,
      sittingVenue,
      cameraViewMode,
      activePose,
      isWalking,
      isActivityRunning,
      sunCycleEnabled,
      skyTimeMode,
      sidebarOpen,
      route,
      weather,
    });
  }, [
    totalSeconds,
    isSleeping,
    focusStyle,
    sittingVenue,
    cameraViewMode,
    activePose,
    isWalking,
    isActivityRunning,
    sunCycleEnabled,
    skyTimeMode,
    sidebarOpen,
    route,
    weather,
  ]);

  // Sequential lazy-loading of ONLY the active venue's image layers.
  // Depends strictly on active scene/venue/camera — NEVER on timer ticks or animation frames.
  useEffect(() => {
    ensureVenueImages(focusStyle, sittingVenue, cameraViewMode);
  }, [focusStyle, sittingVenue, cameraViewMode]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isPanoramicScene) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const engine = engineRef.current;
    if (!engine || (!engine.canPanScene() && !isRahleFirstPerson)) return;

    const now = performance.now();
    const prevTap = dragRef.current.lastTapMs;
    dragRef.current.active = true;
    dragRef.current.pointerId = e.pointerId;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    dragRef.current.lastMoveMs = now;
    dragRef.current.startX = e.clientX;
    dragRef.current.startY = e.clientY;
    dragRef.current.moved = false;
    setSwipeHintVisible(false);
    setIsDragging(true);
    engine.beginScenePan();

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture restrictions
    }

    // Touch double-tap smoothly glides camera back to venue's focal center
    if (e.pointerType !== 'mouse' && now - prevTap < 310) {
      engine.resetScenePan();
      dragRef.current.lastTapMs = 0;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    if (!isPanoramicScene) return;

    const now = performance.now();
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    const dtSec = Math.max(0.004, Math.min(0.05, (now - dragRef.current.lastMoveMs) / 1000));
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    dragRef.current.lastMoveMs = now;

    if (
      !dragRef.current.moved &&
      Math.hypot(e.clientX - dragRef.current.startX, e.clientY - dragRef.current.startY) > 6
    ) {
      dragRef.current.moved = true;
    }

    engineRef.current?.panSceneByPixels(dx, dy, dtSec);
  };

  const finishPointerDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const now = performance.now();
    const staleMs = Math.max(0, now - dragRef.current.lastMoveMs);
    if (!dragRef.current.moved && e.pointerType !== 'mouse') {
      dragRef.current.lastTapMs = now;
    }
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
    setIsDragging(false);
    engineRef.current?.endScenePan(staleMs);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
  };

  const handleDoubleClick = () => {
    if (!isPanoramicScene) return;
    engineRef.current?.resetScenePan();
  };

  // On PC desktop, allow trackpad/mouse horizontal or vertical scroll wheel to gently pan Dergâh 1. Şahıs
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (!isRahleFirstPerson || isSleeping) return;
    const engine = engineRef.current;
    if (!engine || !engine.canPanScene()) return;
    const primaryDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(primaryDelta) < 0.5) return;
    engine.panSceneByPixels(-primaryDelta * 0.65, 0, 0.016);
    engine.endScenePan(120);
  };

  return (
    <SceneStage
      focusStyle={focusStyle}
      sittingVenue={sittingVenue}
      cameraViewMode={cameraViewMode}
      onViewportChange={() => engineRef.current?.resize()}
      overlayChildren={
        <>
          {isPanoramicScene && swipeHintVisible && !isPannedAway && (
            <div
              aria-hidden="true"
              style={{ bottom: 'calc(var(--menzil-safe-bottom) + 64px)' }}
              className="fixed left-1/2 z-20 -translate-x-1/2 pointer-events-none select-none rounded-full border border-[#f5e6cc]/22 bg-[#0b130f]/82 px-3.5 py-1.5 text-[11px] font-light tracking-[0.04em] text-[#f7ecd6]/90 shadow-[0_6px_20px_rgba(4,8,6,0.42)] whitespace-nowrap"
            >
              ← Etrafa bakmak için kaydır →
            </div>
          )}
          {isPanoramicScene && isPannedAway && (
            <button
              type="button"
              onClick={() => engineRef.current?.resetScenePan()}
              aria-label={isRahleFirstPerson ? 'Rahleye dön' : 'Merkeze dön'}
              style={{ bottom: 'var(--menzil-safe-bottom)' }}
              className="fixed right-[max(12px,env(safe-area-inset-right))] z-20 flex items-center gap-1.5 rounded-full border border-[#f5e6cc]/24 bg-[#0d1511]/58 px-3.5 py-2 text-[11.5px] font-light tracking-[0.03em] text-[#fcf4e4]/92 backdrop-blur-md shadow-[0_6px_22px_rgba(4,8,6,0.42)] transition-colors duration-200 hover:border-[#f5dfa9]/48 hover:bg-[#0d1511]/76 hover:text-[#fff9ee] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0 text-[#f3d492]" strokeWidth={1.65} />
              <span>{isRahleFirstPerson ? 'Rahleye Dön' : 'Merkeze Dön'}</span>
            </button>
          )}
        </>
      }
    >
      <canvas
        ref={canvasRef}
        aria-label="İnziva odaklanma ve tefekkür sahnesi"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerDrag}
        onPointerCancel={finishPointerDrag}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        style={{ backfaceVisibility: 'hidden', transform: 'translateZ(0)' }}
        className={`absolute inset-0 h-full w-full block ${
          isPanoramicScene
            ? isDragging
              ? 'cursor-grabbing touch-none select-none'
              : isRahleFirstPerson
                ? 'cursor-grab touch-none select-none'
                : 'touch-none select-none'
            : ''
        }`}
      />

      <FireAtmosphere
        focusStyle={focusStyle}
        sittingVenue={sittingVenue}
        cameraViewMode={cameraViewMode}
        stageRef={fireStageRef}
        isMobileOptimized={isMobileOrNative}
      />

      <DesertStoneSandCover
        focusStyle={focusStyle}
        sittingVenue={sittingVenue}
        timingRef={timingRef}
        isActivityRunning={isActivityRunning}
        isSleeping={isSleeping}
        stageRef={sandStageRef}
      />
    </SceneStage>
  );
});
