/**
 * Single source of truth for exact `object-fit: cover` stage math across
 * desktop (16:9, 21:9), tablet, and portrait mobile (9:16, 9:19.5) viewports.
 *
 * Every Canvas photo background, fire/smoke/hand/book overlay, and SVG debug layer
 * reads from this exact cover-rect formula so zero drift ever occurs on resize
 * or orientation change.
 */

export interface VisibleBounds {
  /** Normalized left visible edge of the source photo (0..1) */
  visibleMinX: number;
  /** Normalized right visible edge of the source photo (0..1) */
  visibleMaxX: number;
  /** Normalized top visible edge of the source photo (0..1) */
  visibleMinY: number;
  /** Normalized bottom visible edge of the source photo (0..1) */
  visibleMaxY: number;
}

export interface CoverStageRect {
  viewportW: number;
  viewportH: number;
  aspectRatio: number;
  isPortrait: boolean;
  renderWidth: number;
  renderHeight: number;
  offsetX: number;
  offsetY: number;
  focalX: number;
  focalY: number;
  visibleBounds: VisibleBounds;
}

export interface DesertBushDebugPoint {
  nx: number;
  ny: number;
  index: number;
  phase: 'waiting' | 'shaking' | 'tumbling' | 'gone';
}

export interface DesertCoordinateDebugState {
  campfireCX: number;
  campfireBaseY: number;
  caravanStartNX: number;
  caravanEndNX: number;
  caravanHorizonStartY: number;
  caravanHorizonMidY: number;
  caravanHorizonEndY: number;
  caravanLeadNX: number;
  bushSlots: DesertBushDebugPoint[];
  lizardCorridor: Array<{ nx: number; ny: number }>;
  stageRect: CoverStageRect;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(0.0001, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Computes the exact `object-fit: cover` rectangle and normalized visible bounds
 * (`0..1`) of a source image inside a container of size `containerW × containerH`.
 */
export function computeCoverStageRect(
  containerW: number,
  containerH: number,
  naturalW = 16,
  naturalH = 9,
  focalX = 0.5,
  focalY = 0.5,
  minHorizontalOverscan = 1
): CoverStageRect {
  const safeW = Math.max(1, containerW);
  const safeH = Math.max(1, containerH);
  const safeNatW = naturalW > 0 ? naturalW : 16;
  const safeNatH = naturalH > 0 ? naturalH : 9;
  const overscan = Math.max(1, minHorizontalOverscan);

  const scale = Math.max(safeW / safeNatW, safeH / safeNatH, (safeW * overscan) / safeNatW);
  const renderWidth = safeNatW * scale;
  const renderHeight = safeNatH * scale;

  const rawOffsetX = safeW * 0.5 - renderWidth * focalX;
  const rawOffsetY = safeH * 0.5 - renderHeight * focalY;

  const offsetX = Math.max(safeW - renderWidth, Math.min(0, rawOffsetX));
  const offsetY = Math.max(safeH - renderHeight, Math.min(0, rawOffsetY));

  const visibleMinX = clamp01(-offsetX / Math.max(1, renderWidth));
  const visibleMaxX = clamp01((safeW - offsetX) / Math.max(1, renderWidth));
  const visibleMinY = clamp01(-offsetY / Math.max(1, renderHeight));
  const visibleMaxY = clamp01((safeH - offsetY) / Math.max(1, renderHeight));

  const aspectRatio = safeW / safeH;

  return {
    viewportW: safeW,
    viewportH: safeH,
    aspectRatio,
    isPortrait: safeH > safeW,
    renderWidth,
    renderHeight,
    offsetX,
    offsetY,
    focalX,
    focalY,
    visibleBounds: {
      visibleMinX,
      visibleMaxX,
      visibleMinY,
      visibleMaxY,
    },
  };
}

export interface PanoramicPanLimits {
  minPanPx: number;
  maxPanPx: number;
  spanPx: number;
  baseOffsetX: number;
  renderWidth: number;
  renderHeight: number;
}

/**
 * Computes exact horizontal panoramic pan bounds (in CSS px relative to focal center)
 * so the background photo ALWAYS covers `[0..containerW]` with zero empty edge gap.
 */
export function computePanoramicPanLimits(
  containerW: number,
  containerH: number,
  naturalW = 16,
  naturalH = 9,
  focalX = 0.5,
  focalY = 0.5,
  minHorizontalOverscan = 1
): PanoramicPanLimits {
  const base = computeCoverStageRect(
    containerW,
    containerH,
    naturalW,
    naturalH,
    focalX,
    focalY,
    minHorizontalOverscan
  );
  const minOffsetX = base.viewportW - base.renderWidth;
  const maxOffsetX = 0;
  return {
    minPanPx: Math.min(0, minOffsetX - base.offsetX),
    maxPanPx: Math.max(0, maxOffsetX - base.offsetX),
    spanPx: Math.max(0, base.renderWidth - base.viewportW),
    baseOffsetX: base.offsetX,
    renderWidth: base.renderWidth,
    renderHeight: base.renderHeight,
  };
}

/**
 * Computes the exact full-bleed `object-fit: cover` rectangle with a horizontal
 * panoramic camera offset (`panOffsetPx` relative to the venue's focal center),
 * strictly clamped so the photograph NEVER reveals an empty border.
 */
export function computePanoramicCoverStageRect(
  containerW: number,
  containerH: number,
  naturalW = 16,
  naturalH = 9,
  focalX = 0.5,
  focalY = 0.5,
  panOffsetPx = 0,
  minHorizontalOverscan = 1
): CoverStageRect {
  const base = computeCoverStageRect(
    containerW,
    containerH,
    naturalW,
    naturalH,
    focalX,
    focalY,
    minHorizontalOverscan
  );
  if (Math.abs(panOffsetPx) <= 0.001 || base.renderWidth <= base.viewportW + 0.5) {
    return base;
  }

  const minOffsetX = base.viewportW - base.renderWidth;
  const offsetX = Math.max(minOffsetX, Math.min(0, base.offsetX + panOffsetPx));
  const visibleMinX = clamp01(-offsetX / Math.max(1, base.renderWidth));
  const visibleMaxX = clamp01((base.viewportW - offsetX) / Math.max(1, base.renderWidth));

  return {
    ...base,
    offsetX,
    visibleBounds: {
      ...base.visibleBounds,
      visibleMinX,
      visibleMaxX,
    },
  };
}

/**
 * Draws ONLY the visible `[0..viewportW, 0..viewportH]` slice of a large background
 * photograph instead of rasterizing off-screen pixels. On portrait Android phones
 * (where ~75% of a 16:9 photo lies off-screen), this cuts GPU texture bandwidth 4x
 * while producing 100% pixel-identical output to `ctx.drawImage(img, imgX, imgY, drawW, drawH)`.
 */
export function drawCroppedCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  imgX: number,
  imgY: number,
  drawW: number,
  drawH: number,
  viewportW: number,
  viewportH: number
): void {
  const natW = img.naturalWidth;
  const natH = img.naturalHeight;
  if (natW <= 0 || natH <= 0 || drawW <= 0 || drawH <= 0) return;

  const visLeft = Math.max(0, imgX);
  const visTop = Math.max(0, imgY);
  const visRight = Math.min(viewportW, imgX + drawW);
  const visBottom = Math.min(viewportH, imgY + drawH);
  const dstW = visRight - visLeft;
  const dstH = visBottom - visTop;
  if (dstW <= 0 || dstH <= 0) return;

  const sx = ((visLeft - imgX) / drawW) * natW;
  const sy = ((visTop - imgY) / drawH) * natH;
  const sw = (dstW / drawW) * natW;
  const sh = (dstH / drawH) * natH;

  ctx.drawImage(img, sx, sy, sw, sh, visLeft, visTop, dstW, dstH);
}

/**
 * Balanced focal point for Çöl İnzivası:
 * - Landscape (`aspect >= 1.15`): exact center `(0.50, 0.50)`.
 * - Portrait (`aspect < 1.15`): frames the seated dervish (`0.635..0.803`) + open desert
 *   + horizon caravan cleanly on initial open (zero half-sliced subjects), while swiping
 *   left reveals the clay jug, white stone, crackling campfire, and burlap tent.
 */
export function resolveDesertFocalPoint(
  viewportW: number,
  viewportH: number,
  naturalW = 16,
  naturalH = 9
): { focalX: number; focalY: number } {
  const safeW = Math.max(1, viewportW);
  const safeH = Math.max(1, viewportH);
  const aspect = safeW / safeH;
  if (aspect >= 1.15) {
    return { focalX: 0.5, focalY: 0.5 };
  }

  const photoAspect = naturalW > 0 && naturalH > 0 ? naturalW / naturalH : 16 / 9;
  const visW = Math.min(1, aspect / photoAspect);
  // Keep seated dervish (0.635..0.803) framed cleanly inside portrait viewport with breathing room
  const portraitTargetX = Math.max(0.60, Math.min(0.695, 0.785 - visW * 0.42));
  const blend = 1 - smoothstep(0.64, 1.15, aspect);

  return {
    focalX: 0.5 + (portraitTargetX - 0.5) * blend,
    focalY: 0.5 + 0.006 * blend,
  };
}

/**
 * Unified smart focal point across ALL photo venues so portrait phones NEVER slice
 * the seated dervish, open book, or campfire in half on initial open, while desktop
 * landscape viewports (`aspect >= 1.15`) remain locked at `(0.50, 0.50)`.
 */
export function resolveVenueFocalPoint(
  viewKey: string,
  viewportW: number,
  viewportH: number,
  naturalW = 16,
  naturalH = 9
): { focalX: number; focalY: number } {
  if (viewKey === 'col_inzivasi') {
    return resolveDesertFocalPoint(viewportW, viewportH, naturalW, naturalH);
  }

  const safeW = Math.max(1, viewportW);
  const safeH = Math.max(1, viewportH);
  const aspect = safeW / safeH;
  if (aspect >= 1.15) {
    return { focalX: 0.5, focalY: 0.5 };
  }

  const blend = 1 - smoothstep(0.64, 1.15, aspect);

  switch (viewKey) {
    case 'agac_golgesi': {
      // Dervish sits at nx=0.245, open rahle book at 0.355..0.438, jug at 0.45.
      // Framing around 0.335 keeps dervish + book + jug + hanging canopy complete on portrait phones.
      const targetX = 0.335;
      return { focalX: 0.5 + (targetX - 0.5) * blend, focalY: 0.5 };
    }
    case 'magara': {
      // Dervish sits at nx=0.405 facing the open book & mountain valley; avoids slicing dervish/fire in half.
      const targetX = 0.405;
      return { focalX: 0.5 + (targetX - 0.5) * blend, focalY: 0.5 };
    }
    default:
      return { focalX: 0.5, focalY: 0.5 };
  }
}

// ============================================================================
// LIGHTWEIGHT READ-ONLY DEBUG SNAPSHOT BUS (zero React renders during normal use)
// ============================================================================

let latestStageRect: CoverStageRect = computeCoverStageRect(1280, 720, 16, 9, 0.5, 0.5);
let latestDesertDebug: DesertCoordinateDebugState | null = null;

export function publishActiveStageRect(rect: CoverStageRect): void {
  latestStageRect = rect;
}

export function getActiveStageRect(): CoverStageRect {
  return latestStageRect;
}

export function publishDesertDebugState(state: DesertCoordinateDebugState): void {
  latestDesertDebug = state;
  latestStageRect = state.stageRect;
}

export function getDesertDebugState(): DesertCoordinateDebugState | null {
  return latestDesertDebug;
}
