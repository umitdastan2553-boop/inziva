import { ReactNode, useEffect, useRef, useState } from 'react';
import {
  computeCoverStageRect,
  CoverStageRect,
  DesertCoordinateDebugState,
  getActiveStageRect,
  getDesertDebugState,
} from '../engine/sceneStageMath';
import { CameraViewMode, FocusStyle, SittingVenue } from '../types/menzil';

interface SceneStageProps {
  focusStyle: FocusStyle;
  sittingVenue: SittingVenue;
  cameraViewMode: CameraViewMode;
  onViewportChange?: (width: number, height: number) => void;
  overlayChildren?: ReactNode;
  children: ReactNode;
}

function hasKoordinatQueryParam(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('test') === 'koordinat';
  } catch {
    return false;
  }
}

function getSceneLabel(
  focusStyle: FocusStyle,
  sittingVenue: SittingVenue,
  cameraViewMode: CameraViewMode
): string {
  if (focusStyle === 'walking') return 'Yürüyüş';
  const viewTag = cameraViewMode === 'first_person' ? '1P' : '3P';
  switch (sittingVenue) {
    case 'dergah_hucresi':
      return `Dergâh (${viewTag})`;
    case 'magara':
      return `Mağara (${viewTag})`;
    case 'agac_golgesi':
      return 'Ağaç Gölgesi (3P)';
    case 'col_inzivasi':
      return 'Çöl (3P)';
    default:
      return sittingVenue;
  }
}

/**
 * Locked viewport container shared across all Menzil scenes.
 * Observes container resize & mobile orientation changes via ResizeObserver +
 * window events, guarantees crisp DPR canvas updates, and hosts the hidden
 * technical coordinate verification overlay (activated ONLY via `?test=koordinat`
 * or `Shift + Alt + G`).
 */
export function SceneStage({
  focusStyle,
  sittingVenue,
  cameraViewMode,
  onViewportChange,
  overlayChildren,
  children,
}: SceneStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onViewportChangeRef = useRef(onViewportChange);
  onViewportChangeRef.current = onViewportChange;

  const [debugVisible, setDebugVisible] = useState<boolean>(() => hasKoordinatQueryParam());
  const [debugSnapshot, setDebugSnapshot] = useState<{
    rect: CoverStageRect;
    desert: DesertCoordinateDebugState | null;
  } | null>(null);

  // Observe container dimension + orientation changes cleanly
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let orientTimerId: number | null = null;
    const emitSize = () => {
      const box = el.getBoundingClientRect();
      const w = Math.max(1, Math.round(box.width || window.innerWidth));
      const h = Math.max(1, Math.round(box.height || window.innerHeight));
      onViewportChangeRef.current?.(w, h);
    };

    const handleOrientation = () => {
      emitSize();
      if (orientTimerId !== null) window.clearTimeout(orientTimerId);
      // Mobile browsers settle innerHeight/safe-area a frame after orientationchange
      orientTimerId = window.setTimeout(emitSize, 120);
    };

    emitSize();
    const ro = new ResizeObserver(emitSize);
    ro.observe(el);
    window.addEventListener('resize', emitSize);
    window.addEventListener('orientationchange', handleOrientation);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', handleOrientation);

    return () => {
      if (orientTimerId !== null) window.clearTimeout(orientTimerId);
      ro.disconnect();
      window.removeEventListener('resize', emitSize);
      window.removeEventListener('orientationchange', handleOrientation);
      vv?.removeEventListener('resize', handleOrientation);
    };
  }, []);

  // Hidden keyboard toggle: Shift + Alt + G (zero buttons in normal UI)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.shiftKey && e.altKey && (e.code === 'KeyG' || e.key.toLowerCase() === 'g')) {
        e.preventDefault();
        setDebugVisible((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Poll live locked coordinate telemetry ONLY while hidden debug overlay is active
  useEffect(() => {
    if (!debugVisible) {
      setDebugSnapshot(null);
      return;
    }

    const sample = () => {
      const el = containerRef.current;
      const w = el ? Math.max(1, el.clientWidth) : Math.max(1, window.innerWidth);
      const h = el ? Math.max(1, el.clientHeight) : Math.max(1, window.innerHeight);
      const isDesert = focusStyle === 'sitting' && sittingVenue === 'col_inzivasi';
      const desert = isDesert ? getDesertDebugState() : null;
      const activeRect = desert ? desert.stageRect : getActiveStageRect();
      const rect =
        activeRect.renderWidth > 1 && Math.abs(activeRect.viewportW - w) < 4
          ? activeRect
          : computeCoverStageRect(w, h, 16, 9, 0.5, 0.5);
      setDebugSnapshot({ rect, desert });
    };

    sample();
    const id = window.setInterval(sample, 160);
    window.addEventListener('resize', sample);
    window.addEventListener('orientationchange', sample);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('resize', sample);
      window.removeEventListener('orientationchange', sample);
    };
  }, [debugVisible, focusStyle, sittingVenue]);

  const isDesert = focusStyle === 'sitting' && sittingVenue === 'col_inzivasi';

  return (
    <div ref={containerRef} className="fixed inset-0 h-[100dvh] w-[100vw] overflow-hidden">
      {/* Single locked stage layer for photo + ALL photo-anchored effects (static 1:1 coordinates) */}
      <div className="absolute inset-0 h-full w-full overflow-hidden">
        {children}

        {/* Hidden Technical Coordinate Verification SVG locked 1:1 to Plane 1 */}
        {debugVisible && debugSnapshot && (
          <div
            aria-hidden="true"
            className="absolute inset-0 z-[95] pointer-events-none overflow-hidden select-none"
          >
            {/* Locked 1:1 photo-space SVG overlay aligned identically to background & fire stage */}
          <svg
            width={debugSnapshot.rect.renderWidth}
            height={debugSnapshot.rect.renderHeight}
            viewBox={`0 0 ${debugSnapshot.rect.renderWidth} ${debugSnapshot.rect.renderHeight}`}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: `${debugSnapshot.rect.renderWidth.toFixed(2)}px`,
              height: `${debugSnapshot.rect.renderHeight.toFixed(2)}px`,
              transform: `translate3d(${debugSnapshot.rect.offsetX.toFixed(2)}px, ${debugSnapshot.rect.offsetY.toFixed(2)}px, 0)`,
              pointerEvents: 'none',
            }}
          >
            {(() => {
              const { renderWidth: rw, renderHeight: rh, visibleBounds: vb } = debugSnapshot.rect;
              const vx = vb.visibleMinX * rw;
              const vy = vb.visibleMinY * rh;
              const vw = (vb.visibleMaxX - vb.visibleMinX) * rw;
              const vh = (vb.visibleMaxY - vb.visibleMinY) * rh;
              const d = isDesert ? debugSnapshot.desert : null;

              return (
                <>
                  {/* Visible viewport rectangle inside photo coordinates */}
                  <rect
                    x={vx + 2}
                    y={vy + 2}
                    width={Math.max(0, vw - 4)}
                    height={Math.max(0, vh - 4)}
                    fill="none"
                    stroke="rgba(243, 213, 165, 0.72)"
                    strokeWidth="1.25"
                    strokeDasharray="6 4"
                  />

                  {/* Photo focal center marker */}
                  <circle
                    cx={debugSnapshot.rect.focalX * rw}
                    cy={debugSnapshot.rect.focalY * rh}
                    r="4"
                    fill="none"
                    stroke="rgba(243, 213, 165, 0.65)"
                    strokeWidth="1"
                  />

                  {/* Çöl İnzivası exact live anchors */}
                  {d && (
                    <>
                      {/* 1. Campfire locked crosshair */}
                      <g stroke="rgba(255, 164, 72, 0.92)" strokeWidth="1.25">
                        <line
                          x1={d.campfireCX * rw - 16}
                          y1={d.campfireBaseY * rh}
                          x2={d.campfireCX * rw + 16}
                          y2={d.campfireBaseY * rh}
                        />
                        <line
                          x1={d.campfireCX * rw}
                          y1={d.campfireBaseY * rh - 16}
                          x2={d.campfireCX * rw}
                          y2={d.campfireBaseY * rh + 16}
                        />
                        <circle
                          cx={d.campfireCX * rw}
                          cy={d.campfireBaseY * rh}
                          r="7"
                          fill="none"
                          strokeDasharray="3 2"
                        />
                      </g>
                      <text
                        x={d.campfireCX * rw + 10}
                        y={d.campfireBaseY * rh - 10}
                        fill="rgba(255, 198, 128, 0.95)"
                        fontSize="10"
                        fontFamily="monospace"
                      >
                        ATEŞ ({d.campfireCX.toFixed(3)}, {d.campfireBaseY.toFixed(3)})
                      </text>

                      {/* 2. Horizon Camel Caravan path (0% -> 100%) */}
                      <path
                        d={`M ${(d.caravanStartNX * rw).toFixed(1)} ${(d.caravanHorizonStartY * rh).toFixed(1)} Q ${(((d.caravanStartNX + d.caravanEndNX) * 0.5) * rw).toFixed(1)} ${(d.caravanHorizonMidY * rh).toFixed(1)} ${(d.caravanEndNX * rw).toFixed(1)} ${(d.caravanHorizonEndY * rh).toFixed(1)}`}
                        fill="none"
                        stroke="rgba(130, 218, 255, 0.85)"
                        strokeWidth="1.25"
                        strokeDasharray="5 4"
                      />
                      <circle
                        cx={d.caravanLeadNX * rw}
                        cy={d.caravanHorizonMidY * rh}
                        r="4"
                        fill="rgba(130, 218, 255, 0.9)"
                      />
                      <text
                        x={d.caravanStartNX * rw + 4}
                        y={d.caravanHorizonStartY * rh - 6}
                        fill="rgba(164, 228, 255, 0.92)"
                        fontSize="9.5"
                        fontFamily="monospace"
                      >
                        KERVAN [{d.caravanStartNX.toFixed(2)}→{d.caravanEndNX.toFixed(2)}]
                      </text>

                      {/* 3. Active 5-minute dry desert bush slots */}
                      {d.bushSlots.map((slot) => (
                        <g key={`bush-${slot.index}`}>
                          <circle
                            cx={slot.nx * rw}
                            cy={slot.ny * rh}
                            r="6.5"
                            fill="none"
                            stroke={
                              slot.phase === 'gone'
                                ? 'rgba(180, 180, 180, 0.35)'
                                : 'rgba(162, 232, 138, 0.9)'
                            }
                            strokeWidth="1.2"
                            strokeDasharray="3 2"
                          />
                          <text
                            x={slot.nx * rw + 9}
                            y={slot.ny * rh + 3}
                            fill="rgba(194, 245, 174, 0.92)"
                            fontSize="9.5"
                            fontFamily="monospace"
                          >
                            Ç{slot.index + 1}
                          </text>
                        </g>
                      ))}

                      {/* 4. Sand lizard open-sand corridor */}
                      {d.lizardCorridor.length >= 2 && (
                        <>
                          <polyline
                            points={d.lizardCorridor
                              .map((pt) => `${(pt.nx * rw).toFixed(1)},${(pt.ny * rh).toFixed(1)}`)
                              .join(' ')}
                            fill="none"
                            stroke="rgba(246, 214, 118, 0.85)"
                            strokeWidth="1.2"
                            strokeDasharray="4 4"
                          />
                          <text
                            x={d.lizardCorridor[0].nx * rw + 4}
                            y={d.lizardCorridor[0].ny * rh - 5}
                            fill="rgba(246, 214, 118, 0.92)"
                            fontSize="9.5"
                            fontFamily="monospace"
                          >
                            KERTENKELE
                          </text>
                        </>
                      )}
                    </>
                  )}
                </>
              );
            })()}
          </svg>
        </div>
      )}
      </div>

      {/* Static viewport-anchored UI overlays (never move with scene parallax) */}
      {overlayChildren}

      {/* Compact non-interactive diagnostic readout (static outside parallax plane) */}
      {debugVisible && debugSnapshot && (
        <div
          aria-hidden="true"
          className="fixed top-[max(0.5rem,env(safe-area-inset-top))] left-[max(0.5rem,env(safe-area-inset-left))] z-[96] pointer-events-none select-none rounded-lg border border-[#F3D5A5]/35 bg-[#120E0A]/84 px-2.5 py-1.5 font-mono text-[10px] leading-[1.45] text-[#F3D5A5]/92 backdrop-blur-md"
        >
          <div>
            {Math.round(debugSnapshot.rect.viewportW)}×{Math.round(debugSnapshot.rect.viewportH)} ·{' '}
            {debugSnapshot.rect.isPortrait ? 'Dikey (Portrait)' : 'Yatay (Landscape)'} ·{' '}
            {getSceneLabel(focusStyle, sittingVenue, cameraViewMode)}
          </div>
          <div className="text-[#D9A760]/85">
            visibleX: {debugSnapshot.rect.visibleBounds.visibleMinX.toFixed(2)}–
            {debugSnapshot.rect.visibleBounds.visibleMaxX.toFixed(2)} · visibleY:{' '}
            {debugSnapshot.rect.visibleBounds.visibleMinY.toFixed(2)}–
            {debugSnapshot.rect.visibleBounds.visibleMaxY.toFixed(2)}
          </div>
          <div className="text-[#F3D5A5]/55">Shift+Alt+G ile kapat</div>
        </div>
      )}
    </div>
  );
}
