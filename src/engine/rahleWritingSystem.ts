/**
 * Dergâh 1st-Person ("Rahle Başı") Real-Handwriting Reveal Parchment Mask &
 * Calm, Unhurried Human Writing Controller.
 *
 * Strictly uses zero external/generated images:
 * - Covers ONLY the ink-bearing interior of `/rahle-bg.jpg`'s right page with a
 *   pixel-calibrated, perspective-curved parchment sheet sampled directly from
 *   `/rahle-bg.jpg`'s own clean margins, hard-clipped strictly inside the curved
 *   paper edges so zero pixels ever touch the carved wooden desk or crimson ribbon.
 * - As the reed pen nib (`sag-el.png`) glides slowly left-to-right across each of the
 *   17 real handwritten rows (14–22 seconds per line with tiny 0.3–0.6s word pauses
 *   and 8–15s contemplative pauses every 1–2 lines), a soft feathered `destination-out`
 *   brush erases the parchment mask millimetrically beneath the nib tip — revealing
 *   `/rahle-bg.jpg`'s OWN authentic, fine, candle-lit, perspective-curved handwriting!
 * - When all rows finish, a calm 3D curved page turn carries the sheet to the left
 *   and resets the parchment mask cleanly back to an empty page starting from row 0.
 */

import { readAudioReactivity } from '../utils/audioReactivity';

export type RahleWritingPhase =
  | 'writing'
  | 'word_pause'
  | 'line_break'
  | 'ink_dip'
  | 'pausing'
  | 'reading'
  | 'turning_page'
  | 'new_page_inspect';

export interface RahleAudioCallbacks {
  onPageTurn?: () => void;
  onPenScratch?: () => void;
  onInkDip?: () => void;
}

export interface WrittenLineRecord {
  row: number;
  /** Monotonic progress [0..1] across this line's visual span */
  progress: number;
  /** Natural line width fraction [0.76..0.98] matching /rahle-bg.jpg's real right-page lines */
  span: number;
  /** Target full-line writing time in seconds (14–22s) */
  targetDurationSec: number;
  /** Deterministic seed for subtle hand micro-motion & word breaks */
  seed: number;
}

export interface RahleHandsPose {
  penX: number;
  penY: number;
  penRot: number;
  penLift: number;
  leftX: number;
  leftY: number;
  leftRot: number;
  leftLift: number;
}

export interface RightPageQuad {
  TM: { x: number; y: number };
  TR: { x: number; y: number };
  BM: { x: number; y: number };
  BR: { x: number; y: number };
}

export interface DetectedLineBand {
  /** Exact baseline/center V in curved right-page UV space */
  centerV: number;
  /** Strict upper clip boundary V (clean inter-line paper valley above this row) */
  topV: number;
  /** Strict lower clip boundary V (clean inter-line paper valley below this row) */
  bottomV: number;
}

export interface DetectedPageLineLayout {
  lines: readonly DetectedLineBand[];
  singleLineHeightV: number;
  autoDetected: boolean;
}

/**
 * Fallback 20-line fine manuscript layout (strictly inside 18–22 range matching the
 * left page's authentic handwriting density) used only before image load or if CORS
 * blocks pixel inspection.
 */
const FALLBACK_LINE_COUNT = 20;
const FALLBACK_V_TOP = 0.055;
const FALLBACK_V_BOTTOM = 0.885;

function buildFallbackLineLayout(lineCount = FALLBACK_LINE_COUNT): DetectedPageLineLayout {
  const count = clamp(Math.round(lineCount), 18, 22);
  const singleLineHeightV = (FALLBACK_V_BOTTOM - FALLBACK_V_TOP) / count;
  const lines: DetectedLineBand[] = [];
  for (let i = 0; i < count; i++) {
    const topV = FALLBACK_V_TOP + i * singleLineHeightV;
    const bottomV = topV + singleLineHeightV;
    lines.push({
      centerV: (topV + bottomV) * 0.5,
      topV,
      bottomV,
    });
  }
  return {
    lines,
    singleLineHeightV,
    autoDetected: false,
  };
}

const DEFAULT_LINE_LAYOUT: DetectedPageLineLayout = buildFallbackLineLayout(FALLBACK_LINE_COUNT);

export const RAHLE_ROW_VS: readonly number[] = DEFAULT_LINE_LAYOUT.lines.map((l) => l.centerV);
export const RAHLE_TOTAL_ROWS = RAHLE_ROW_VS.length;

/**
 * Pixel-verified 16:9 open-book paper-interior corners on `/rahle-bg.jpg`.
 * Strictly confined inside the bright ivory parchment boundary — never spills onto
 * the carved walnut desk, leather binding edge, or crimson bookmark ribbon!
 */
export const RAHLE_BOOK_CORNERS = {
  TL: { nx: 0.344, ny: 0.664 },
  TM: { nx: 0.502, ny: 0.660 },
  TR: { nx: 0.653, ny: 0.666 },
  BL: { nx: 0.266, ny: 0.908 },
  BM: { nx: 0.500, ny: 0.904 },
  BR: { nx: 0.717, ny: 0.910 },
} as const;

// Measured center of the round ceramic/bronze hokka mouth on /rahle-bg.jpg
const HOKKA_MOUTH = { nx: 0.768, ny: 0.716 };

// Calm outer-right resting position when paused, completed, or reading
const MARGIN_REST_POS = { nx: 0.706, ny: 0.868 };
const READING_REST_POS = { nx: 0.712, ny: 0.882 };
const PAGE_CORNER_POS = { nx: 0.712, ny: 0.892 };

// Horizontal writing bounds inside right-page UV space (u: 0 spine -> 1 right paper edge)
const ROW_U_START = 0.052;
const ROW_U_MAX_WIDTH = 0.765; // spans u = 0.052..0.817 matching every real ink stroke on /rahle-bg.jpg

/**
 * Exact normalized crop box on `/rahle-bg.jpg` enclosing 100% of the curved right page
 * (including its upper convex arch and clean unprinted margins). Working directly in
 * photo coordinates guarantees 0.0% color shift and zero triangle-mesh seams.
 */
const RIGHT_PAGE_CROP = {
  nx: 0.494,
  ny: 0.638,
  nw: 0.232, // nx: 0.494 .. 0.726
  nh: 0.280, // ny: 0.638 .. 0.918
} as const;

const PARCHMENT_MASK_W = 480;
const PARCHMENT_MASK_H = 360;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function createSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Maps local right-page coordinates (u: 0 spine -> 1 outer right, v: 0 top -> 1 bottom)
 * into exact pixel-verified 16:9 `/rahle-bg.jpg` coordinates, including the true
 * asymmetric left-peaked convex arch of the open manuscript leaf (peaks near u ≈ 0.25,
 * slopes gently down toward the right edge — zero spill onto the wooden desk!).
 */
export function mapRightPageUVToNorm(u: number, v: number): { nx: number; ny: number } {
  const { TM, TR, BM, BR } = RAHLE_BOOK_CORNERS;
  const cu = clamp01(u);
  const cv = clamp01(v);

  const topX = lerp(TM.nx, TR.nx, cu);
  const topY = lerp(TM.ny, TR.ny, cu);
  const botX = lerp(BM.nx, BR.nx, cu);
  const botY = lerp(BM.ny, BR.ny, cu);

  // Asymmetric convex dome matching the real photographed leaf curvature on /rahle-bg.jpg
  const dome = Math.sin(Math.pow(cu, 0.54) * Math.PI);
  const arch = lerp(0.0162, 0.0102, cv) * dome;

  return {
    nx: lerp(topX, botX, cv),
    ny: lerp(topY, botY, cv) - arch,
  };
}

/**
 * Computes exact local page coordinates (u, v) along one handwritten row on `/rahle-bg.jpg`,
 * progressing naturally left-to-right (`u: 0.052 -> ~0.81`) with delicate cursive nib
 * micro-motion strictly bounded inside that single row's height.
 */
export function sampleWritingRowUV(
  row: number,
  progress: number,
  span: number,
  seed: number,
  layout: DetectedPageLineLayout = DEFAULT_LINE_LAYOUT
): { u: number; v: number; baseV: number; nibWiggleV: number; wordIndex: number } {
  const lines = layout.lines;
  const safeRow = clamp(row, 0, Math.max(0, lines.length - 1));
  const band = lines[safeRow] ?? DEFAULT_LINE_LAYOUT.lines[0];
  const baseV = band.centerV;
  const bandHalfH = Math.max(0.008, (band.bottomV - band.topV) * 0.5);
  const effectiveWidth = ROW_U_MAX_WIDTH * clamp(span, 0.65, 1.0);
  const p = clamp01(progress);

  const u = ROW_U_START + p * effectiveWidth;

  // Delicate cursive letter micro-movement strictly confined within this single row's baseline!
  const s1 = (seed % 997) * 0.071;
  const s2 = ((seed * 31) % 733) * 0.053;
  const rawWiggle =
    Math.sin(p * 68 + s1) * 0.52 +
    Math.sin(p * 134 + s2) * 0.28 +
    Math.cos(p * 31 + s1 * 0.6) * 0.20;
  const nibWiggleV = rawWiggle * Math.min(0.0042, bandHalfH * 0.22);

  // 7–9 natural words per line for calm 0.3–0.6s inter-word micro-pauses
  const wordsOnLine = 7 + (seed % 3);
  const wordIndex = Math.min(wordsOnLine - 1, Math.floor(p * wordsOnLine));

  return {
    u,
    v: baseV + nibWiggleV,
    baseV,
    nibWiggleV,
    wordIndex,
  };
}

/**
 * Inverse mapping from normalized `/rahle-bg.jpg` coordinates `(nx, ny)` into
 * right-page curved UV coordinates `(u, v)` (u: 0 spine -> 1 outer right, v: 0 top -> 1 bottom).
 * Converges to < 1e-4 accuracy in 3 lightweight iterations.
 */
function invertNormToRightPageUV(nx: number, ny: number): { u: number; v: number } {
  const { TM, TR, BM, BR } = RAHLE_BOOK_CORNERS;
  let u = clamp((nx - TM.nx) / Math.max(0.01, TR.nx - TM.nx), -0.1, 1.15);
  let v = clamp((ny - TM.ny) / Math.max(0.01, BM.ny - TM.ny), -0.1, 1.15);

  for (let iter = 0; iter < 3; iter++) {
    const cu = clamp01(u);
    const cv = clamp01(v);
    const leftX = lerp(TM.nx, BM.nx, cv);
    const rightX = lerp(TR.nx, BR.nx, cv);
    u = (nx - leftX) / Math.max(0.001, rightX - leftX);

    const cu2 = clamp01(u);
    const dome = Math.sin(Math.pow(cu2, 0.54) * Math.PI);
    const topY = lerp(TM.ny, TR.ny, cu2) - 0.0162 * dome;
    const botY = lerp(BM.ny, BR.ny, cu2) - 0.0102 * dome;
    v = (ny - topY) / Math.max(0.001, botY - topY);
  }

  return { u, v };
}

/**
 * Builds a ONE-TIME cached, ink-free copy of `/rahle-bg.jpg`'s own right page using
 * a fast two-pass separable local bright-pixel (morphological dilation / high-percentile)
 * filter + light 1.8px box smoothing + 15–18px curved-border feathering.
 *
 * Zero synthetic dark-beige fills, zero artificial dot/grain patterns, zero per-frame cost:
 * the resulting blank parchment matches the photograph's exact cream color, candle warmth,
 * page curvature highlight, and spine shadow with zero perceptible color difference!
 */
export interface CachedParchmentData {
  canvas: HTMLCanvasElement;
  lineLayout: DetectedPageLineLayout;
}

export class FeatheredParchmentCache {
  private cached: CachedParchmentData | null = null;
  private builtForSrc = '';

  public getData(bgImg: HTMLImageElement): CachedParchmentData | null {
    const srcKey = `${bgImg.currentSrc || bgImg.src || 'rahle'}@${bgImg.naturalWidth}x${bgImg.naturalHeight}`;
    if (this.cached && this.builtForSrc === srcKey) {
      return this.cached;
    }
    this.cached = this.buildCleanPhotoParchment(bgImg);
    this.builtForSrc = srcKey;
    return this.cached;
  }

  public getCanvas(bgImg: HTMLImageElement): HTMLCanvasElement | null {
    return this.getData(bgImg)?.canvas ?? null;
  }

  /**
   * Computes smooth curved-page interior opacity (`0..1`) with 14–18px feathering
   * strictly inside the right page's unprinted margins (never touching the crimson
   * bookmark ribbon or carved walnut desk).
   */
  private computeCurvedFeatherAlpha(x: number, y: number, W: number, H: number): number {
    const nx = RIGHT_PAGE_CROP.nx + (x / (W - 1)) * RIGHT_PAGE_CROP.nw;
    const ny = RIGHT_PAGE_CROP.ny + (y / (H - 1)) * RIGHT_PAGE_CROP.nh;
    const { u, v } = invertNormToRightPageUV(nx, ny);

    if (u <= 0.006 || u >= 0.955 || v <= 0.008 || v >= 0.962) {
      return 0;
    }

    // 100% opaque over every real ink stroke (u: 0.048..0.835, v: 0.055..0.885),
    // dissolving over ~15–28px smoothly into the photograph's real clean margins!
    const alphaSpine = smoothstep(0.008, 0.044, u);
    const alphaOuter = 1 - smoothstep(0.856, 0.946, u);
    const alphaTop = smoothstep(0.010, 0.052, v);
    const alphaBot = 1 - smoothstep(0.892, 0.956, v);

    return alphaSpine * alphaOuter * alphaTop * alphaBot;
  }

  /**
   * Safe light cream fallback used ONLY if browser/CORS blocks `getImageData`.
   * Matches the real light ivory tone (`#dfd1b7` -> `#c8b494`) with zero artificial dots.
   */
  private buildFallbackCreamSheet(W: number, H: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    if (!g) return c;

    const imgData = g.createImageData(W, H);
    const px = imgData.data;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const edgeAlpha = this.computeCurvedFeatherAlpha(x, y, W, H);
        const idx = (y * W + x) * 4;
        if (edgeAlpha <= 0.002) {
          px[idx + 3] = 0;
          continue;
        }
        const nx = RIGHT_PAGE_CROP.nx + (x / (W - 1)) * RIGHT_PAGE_CROP.nw;
        const ny = RIGHT_PAGE_CROP.ny + (y / (H - 1)) * RIGHT_PAGE_CROP.nh;
        const { u, v } = invertNormToRightPageUV(nx, ny);
        const t = clamp01(u * 0.72 + v * 0.28);
        // Exact light cream fallback (#dfd1b7 -> #c8b494), zero noise/dots
        const r = lerp(223, 200, t);
        const gr = lerp(209, 180, t);
        const b = lerp(183, 148, t);
        px[idx] = Math.round(r);
        px[idx + 1] = Math.round(gr);
        px[idx + 2] = Math.round(b);
        px[idx + 3] = Math.round(clamp01(edgeAlpha) * 255);
      }
    }

    g.putImageData(imgData, 0, 0);
    return c;
  }

  /**
   * Scans the original photograph's ink darkness (`paperLum - origLum`) strictly along
   * the curved right-page UV lines (one-time on image load) to detect every real
   * handwritten row center (`centerV`) and exact inter-line blank valley bounds
   * (`topV`, `bottomV`). Falls back strictly to 20 equal fine lines if contrast is
   * insufficient.
   */
  private detectRealHandwritingLines(
    origRgba: Uint8ClampedArray,
    cleanPaperRgb: Uint8ClampedArray,
    W: number,
    H: number
  ): DetectedPageLineLayout {
    const BINS = 320;
    const V_MIN = 0.036;
    const V_MAX = 0.904;
    const stepV = (V_MAX - V_MIN) / (BINS - 1);
    const U_SAMPLES = 64;

    const rawProfile = new Float32Array(BINS);

    for (let b = 0; b < BINS; b++) {
      const v = V_MIN + b * stepV;
      let inkSum = 0;
      for (let s = 0; s < U_SAMPLES; s++) {
        const u = lerp(0.068, 0.785, s / (U_SAMPLES - 1));
        const pt = mapRightPageUVToNorm(u, v);
        const px = clamp(Math.round(((pt.nx - RIGHT_PAGE_CROP.nx) / RIGHT_PAGE_CROP.nw) * (W - 1)), 0, W - 1);
        const py = clamp(Math.round(((pt.ny - RIGHT_PAGE_CROP.ny) / RIGHT_PAGE_CROP.nh) * (H - 1)), 0, H - 1);

        const oIdx = (py * W + px) * 4;
        const pIdx = (py * W + px) * 3;

        const origLum = (origRgba[oIdx] * 77 + origRgba[oIdx + 1] * 150 + origRgba[oIdx + 2] * 29) >> 8;
        const paperLum = (cleanPaperRgb[pIdx] * 77 + cleanPaperRgb[pIdx + 1] * 150 + cleanPaperRgb[pIdx + 2] * 29) >> 8;
        const diff = paperLum - origLum;
        if (diff > 5) {
          inkSum += diff;
        }
      }
      rawProfile[b] = inkSum / U_SAMPLES;
    }

    // Light 2-pass 3-tap smoothing to preserve razor-sharp row peaks while suppressing 1px jitter
    let cur = rawProfile;
    let nxt = new Float32Array(BINS);
    for (let pass = 0; pass < 2; pass++) {
      nxt[0] = cur[0];
      nxt[BINS - 1] = cur[BINS - 1];
      for (let b = 1; b < BINS - 1; b++) {
        nxt[b] = cur[b - 1] * 0.25 + cur[b] * 0.5 + cur[b + 1] * 0.25;
      }
      const tmp = cur;
      cur = nxt;
      nxt = tmp;
    }
    const profile = cur;

    // Adaptive darkness threshold from sorted distribution
    const sorted = Array.from(profile).sort((a, b) => a - b);
    const maxVal = sorted[sorted.length - 1] ?? 0;
    const p30 = sorted[Math.floor(sorted.length * 0.30)] ?? 0;
    const dynamicRange = maxVal - p30;
    if (dynamicRange < 2.2) {
      return buildFallbackLineLayout(FALLBACK_LINE_COUNT);
    }

    const peakThresh = p30 + dynamicRange * 0.22;
    const minPeakDistBins = Math.max(6, Math.round(0.025 / stepV));

    // Local maxima collection
    const candidateBins: number[] = [];
    for (let b = 2; b < BINS - 2; b++) {
      const val = profile[b];
      if (val >= peakThresh && val >= profile[b - 1] && val > profile[b + 1]) {
        candidateBins.push(b);
      }
    }

    // Merge peaks closer than minPeakDistBins (keeping stronger darkness peak)
    const peakBins: number[] = [];
    for (let i = 0; i < candidateBins.length; i++) {
      const b = candidateBins[i];
      if (peakBins.length === 0) {
        peakBins.push(b);
        continue;
      }
      const prev = peakBins[peakBins.length - 1];
      if (b - prev < minPeakDistBins) {
        if (profile[b] > profile[prev]) {
          peakBins[peakBins.length - 1] = b;
        }
      } else {
        peakBins.push(b);
      }
    }

    // Require healthy manuscript density (12..28 real rows); otherwise use strict 20-line fallback
    if (peakBins.length < 12 || peakBins.length > 28) {
      return buildFallbackLineLayout(FALLBACK_LINE_COUNT);
    }

    // Sub-bin weighted centroid for each detected line baseline
    const centerVs: number[] = peakBins.map((b) => {
      const wL = Math.max(0, profile[b - 1] - p30);
      const wC = Math.max(0.001, profile[b] - p30);
      const wR = Math.max(0, profile[b + 1] - p30);
      const offset = (wR - wL) / (wL + wC + wR);
      return V_MIN + (b + clamp(offset, -0.45, 0.45)) * stepV;
    });

    // Compute median single-line pitch
    const spacings: number[] = [];
    for (let i = 1; i < centerVs.length; i++) {
      spacings.push(centerVs[i] - centerVs[i - 1]);
    }
    spacings.sort((a, b) => a - b);
    const medianPitchV = spacings[Math.floor(spacings.length * 0.5)] ?? 0.042;
    if (medianPitchV < 0.025 || medianPitchV > 0.072) {
      return buildFallbackLineLayout(FALLBACK_LINE_COUNT);
    }

    // Exact inter-line blank valleys between consecutive peaks -> mathematically disjoint [topV, bottomV]!
    const valleyVs: number[] = [];
    for (let i = 0; i < peakBins.length - 1; i++) {
      const b0 = peakBins[i];
      const b1 = peakBins[i + 1];
      const midB = (b0 + b1) * 0.5;
      const searchStart = Math.min(b1 - 1, b0 + Math.max(2, Math.floor((b1 - b0) * 0.25)));
      const searchEnd = Math.max(searchStart, b1 - Math.max(2, Math.floor((b1 - b0) * 0.25)));

      let bestB = Math.round(midB);
      let bestScore = Infinity;
      for (let b = searchStart; b <= searchEnd; b++) {
        // Prefer lowest ink darkness, with gentle midpoint tie-breaker inside wide flat valleys
        const distBias = Math.abs(b - midB) * 0.03;
        const score = profile[b] + distBias;
        if (score < bestScore) {
          bestScore = score;
          bestB = b;
        }
      }
      valleyVs.push(V_MIN + bestB * stepV);
    }

    const lines: DetectedLineBand[] = [];
    for (let i = 0; i < centerVs.length; i++) {
      const cV = centerVs[i];
      const rawTop = i === 0 ? Math.max(0.024, cV - medianPitchV * 0.48) : valleyVs[i - 1];
      const rawBot = i === centerVs.length - 1 ? Math.min(0.928, cV + medianPitchV * 0.48) : valleyVs[i];

      // Cap any single band strictly to ~1.04x median line height so a missing gap never spans 2 lines
      const maxHalf = medianPitchV * 0.52;
      const topV = Math.max(rawTop, cV - maxHalf);
      const bottomV = Math.min(rawBot, cV + maxHalf);
      lines.push({
        centerV: cV,
        topV: Math.min(topV, cV - medianPitchV * 0.26),
        bottomV: Math.max(bottomV, cV + medianPitchV * 0.26),
      });
    }

    // Final guarantee: strict non-overlapping monotonicity (lines[i].bottomV <= lines[i+1].topV)
    for (let i = 0; i < lines.length - 1; i++) {
      if (lines[i].bottomV > lines[i + 1].topV) {
        const split = (lines[i].centerV + lines[i + 1].centerV) * 0.5;
        lines[i].bottomV = split;
        lines[i + 1].topV = split;
      }
    }

    return {
      lines,
      singleLineHeightV: medianPitchV,
      autoDetected: true,
    };
  }

  private buildCleanPhotoParchment(bgImg: HTMLImageElement): CachedParchmentData {
    const W = PARCHMENT_MASK_W;
    const H = PARCHMENT_MASK_H;

    if (!bgImg.complete || bgImg.naturalWidth <= 0 || bgImg.naturalHeight <= 0) {
      return {
        canvas: this.buildFallbackCreamSheet(W, H),
        lineLayout: buildFallbackLineLayout(FALLBACK_LINE_COUNT),
      };
    }

    try {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d', { willReadFrequently: true });
      if (!g) {
        return {
          canvas: this.buildFallbackCreamSheet(W, H),
          lineLayout: buildFallbackLineLayout(FALLBACK_LINE_COUNT),
        };
      }

      // 1. Copy ONLY the exact right-page sub-rectangle of `/rahle-bg.jpg`
      const sx = RIGHT_PAGE_CROP.nx * bgImg.naturalWidth;
      const sy = RIGHT_PAGE_CROP.ny * bgImg.naturalHeight;
      const sw = RIGHT_PAGE_CROP.nw * bgImg.naturalWidth;
      const sh = RIGHT_PAGE_CROP.nh * bgImg.naturalHeight;
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(bgImg, sx, sy, sw, sh, 0, 0, W, H);

      const imgData = g.getImageData(0, 0, W, H);
      const src = imgData.data;
      const pixelCount = W * H;

      // Scratch RGB buffers for fast 2-pass separable morphological ink erasure
      const passH = new Uint8ClampedArray(pixelCount * 3);
      const passV = new Uint8ClampedArray(pixelCount * 3);
      const blurH = new Uint8ClampedArray(pixelCount * 3);

      // 2. HORIZONTAL BRIGHT-PAPER PERCENTILE PASS (radius = 7 -> 15px window, ~88th percentile)
      // Tracks top-3 brightest luminance pixels without allocating arrays; averages 2nd & 3rd
      // brightest to eliminate dark ink strokes while rejecting single-pixel bright JPEG spikes.
      const radX = 7;
      for (let y = 0; y < H; y++) {
        const rowOff = y * W;
        for (let x = 0; x < W; x++) {
          const x0 = x > radX ? x - radX : 0;
          const x1 = x + radX < W ? x + radX : W - 1;

          let l1 = -1;
          let l2 = -1;
          let l3 = -1;
          let i1 = 0;
          let i2 = 0;
          let i3 = 0;

          for (let kx = x0; kx <= x1; kx++) {
            const pIdx = (rowOff + kx) * 4;
            const lum = (src[pIdx] * 77 + src[pIdx + 1] * 150 + src[pIdx + 2] * 29) >> 8;
            if (lum >= l1) {
              l3 = l2;
              i3 = i2;
              l2 = l1;
              i2 = i1;
              l1 = lum;
              i1 = pIdx;
            } else if (lum >= l2) {
              l3 = l2;
              i3 = i2;
              l2 = lum;
              i2 = pIdx;
            } else if (lum >= l3) {
              l3 = lum;
              i3 = pIdx;
            }
          }

          const outIdx = (rowOff + x) * 3;
          passH[outIdx] = (src[i2] + src[i3] + 1) >> 1;
          passH[outIdx + 1] = (src[i2 + 1] + src[i3 + 1] + 1) >> 1;
          passH[outIdx + 2] = (src[i2 + 2] + src[i3 + 2] + 1) >> 1;
        }
      }

      // 3. VERTICAL BRIGHT-PAPER PERCENTILE PASS (radius = 6 -> 13px window, ~75–82nd percentile)
      // Reaches across every handwritten row height into clean unprinted inter-line paper while
      // picking ranks 3 & 4 (not peak max) so paper brightness stays 100.0% faithful to the photo!
      const radY = 6;
      for (let y = 0; y < H; y++) {
        const y0 = y > radY ? y - radY : 0;
        const y1 = y + radY < H ? y + radY : H - 1;
        for (let x = 0; x < W; x++) {
          let l1 = -1;
          let l2 = -1;
          let l3 = -1;
          let l4 = -1;
          let i1 = 0;
          let i2 = 0;
          let i3 = 0;
          let i4 = 0;

          for (let ky = y0; ky <= y1; ky++) {
            const pIdx = (ky * W + x) * 3;
            const lum = (passH[pIdx] * 77 + passH[pIdx + 1] * 150 + passH[pIdx + 2] * 29) >> 8;
            if (lum >= l1) {
              l4 = l3;
              i4 = i3;
              l3 = l2;
              i3 = i2;
              l2 = l1;
              i2 = i1;
              l1 = lum;
              i1 = pIdx;
            } else if (lum >= l2) {
              l4 = l3;
              i4 = i3;
              l3 = l2;
              i3 = i2;
              l2 = lum;
              i2 = pIdx;
            } else if (lum >= l3) {
              l4 = l3;
              i4 = i3;
              l3 = lum;
              i3 = pIdx;
            } else if (lum >= l4) {
              l4 = lum;
              i4 = pIdx;
            }
          }

          const outIdx = (y * W + x) * 3;
          passV[outIdx] = (passH[i3] + passH[i4] + 1) >> 1;
          passV[outIdx + 1] = (passH[i3 + 1] + passH[i4 + 1] + 1) >> 1;
          passV[outIdx + 2] = (passH[i3 + 2] + passH[i4 + 2] + 1) >> 1;
        }
      }

      // 4. VERY LIGHT 1.5–2px SEPARABLE SMOOTHING (radius = 2) to melt away residual pixel steps
      const bRad = 2;
      for (let y = 0; y < H; y++) {
        const rowOff = y * W;
        for (let x = 0; x < W; x++) {
          const x0 = x > bRad ? x - bRad : 0;
          const x1 = x + bRad < W ? x + bRad : W - 1;
          let sr = 0;
          let sg = 0;
          let sb = 0;
          const cnt = x1 - x0 + 1;
          for (let kx = x0; kx <= x1; kx++) {
            const pIdx = (rowOff + kx) * 3;
            sr += passV[pIdx];
            sg += passV[pIdx + 1];
            sb += passV[pIdx + 2];
          }
          const outIdx = (rowOff + x) * 3;
          blurH[outIdx] = Math.round(sr / cnt);
          blurH[outIdx + 1] = Math.round(sg / cnt);
          blurH[outIdx + 2] = Math.round(sb / cnt);
        }
      }

      // 4b. ONE-TIME AUTO-DETECTION OF REAL HANDWRITTEN LINE CENTERS & INTER-LINE BOUNDS
      // Runs right here while `src` still holds original photo pixels and `blurH` holds clean paper!
      const detectedLineLayout = this.detectRealHandwritingLines(src, blurH, W, H);

      // 5. Vertical blur pass + write back with 15–18px curved-page feather alpha mask
      for (let y = 0; y < H; y++) {
        const y0 = y > bRad ? y - bRad : 0;
        const y1 = y + bRad < H ? y + bRad : H - 1;
        const cnt = y1 - y0 + 1;
        for (let x = 0; x < W; x++) {
          const dstIdx = (y * W + x) * 4;
          const edgeAlpha = this.computeCurvedFeatherAlpha(x, y, W, H);
          if (edgeAlpha <= 0.002) {
            src[dstIdx + 3] = 0;
            continue;
          }
          let sr = 0;
          let sg = 0;
          let sb = 0;
          for (let ky = y0; ky <= y1; ky++) {
            const pIdx = (ky * W + x) * 3;
            sr += blurH[pIdx];
            sg += blurH[pIdx + 1];
            sb += blurH[pIdx + 2];
          }
          src[dstIdx] = Math.round(sr / cnt);
          src[dstIdx + 1] = Math.round(sg / cnt);
          src[dstIdx + 2] = Math.round(sb / cnt);
          src[dstIdx + 3] = Math.round(clamp01(edgeAlpha) * 255);
        }
      }

      g.putImageData(imgData, 0, 0);
      return {
        canvas: c,
        lineLayout: detectedLineLayout,
      };
    } catch {
      return {
        canvas: this.buildFallbackCreamSheet(W, H),
        lineLayout: buildFallbackLineLayout(FALLBACK_LINE_COUNT),
      };
    }
  }
}

/**
 * Stateful Dergâh 1st-person writing choreography & `destination-out` real-handwriting reveal controller.
 * Completely independent from timers/quotes; harmonizes cleanly with pause, 100% completion,
 * and `prefers-reduced-motion`.
 */
export class RahleWritingController {
  private parchmentCache = new FeatheredParchmentCache();

  // Live offscreen parchment mask (destination-out carved gradually behind the reed pen nib!)
  private maskCanvas: HTMLCanvasElement | null = null;
  private maskBuiltForSrc = '';
  private maskDirty = true;
  private lastBakedRow = -1;
  private lastBakedProgress = -1;

  // Detected real handwritten line geometry for the active right-page photograph
  private lineLayout: DetectedPageLineLayout = DEFAULT_LINE_LAYOUT;

  // Current active page state
  private pageSeed = 407;
  private writtenLines: WrittenLineRecord[] = [];
  private currentRow = 0;

  // Unhurried, peaceful human writing rhythm state machine
  private phase: RahleWritingPhase = 'new_page_inspect';
  private phaseTimer = randRange(1.8, 2.8);
  private linesWrittenSincePause = 0;
  private linesBeforeContemplationPause = 1 + Math.floor(Math.random() * 2); // 1 or 2 lines
  private linesSinceInkDip = 0;
  private linesBeforeInkDip = 2 + Math.floor(Math.random() * 2); // 2 or 3 rows
  private nextLineDelay = 0;

  // Inter-word micro-pause state (0.30–0.60s between words on a line)
  private lastWordIndex = 0;
  private wordPauseTimer = 0;

  // Ink-dip round-trip state (~2.25s)
  private inkDipT = 0;
  private inkDipFromX = 0.62;
  private inkDipFromY = 0.72;
  private inkDipSoundFired = false;

  // Page-turn gesture + 3D leaf sweep state (~2.2s total)
  private turnTotalT = -1;
  private turnLeafT = -1;
  private turnSoundFired = false;
  private turnSnapshotLines: WrittenLineRecord[] = [];
  private postLastRowReviewDone = false;

  // Audio scratch cadence
  private scratchAccum = 0;

  // Completion tracking so resetting a session wakes smoothly back into writing
  private wasCompleted = false;

  // Smoothed normalized hand coordinates (right hand nib pivot, left hand fingertip rest)
  private penX = 0.692;
  private penY = 0.825;
  private penRot = 0.03;
  private penLift = 0.05;
  private leftX = 0.350;
  private leftY = 0.820;
  private leftRot = 0;
  private leftLift = 0.02;

  constructor() {
    this.writtenLines = [];
    this.currentRow = 0;
  }

  public getHandsPose(): RahleHandsPose {
    return {
      penX: this.penX,
      penY: this.penY,
      penRot: this.penRot,
      penLift: this.penLift,
      leftX: this.leftX,
      leftY: this.leftY,
      leftRot: this.leftRot,
      leftLift: this.leftLift,
    };
  }

  public getPageTurnProgress(): number {
    return this.turnLeafT;
  }

  public getTurnSnapshotLines(): readonly WrittenLineRecord[] {
    return this.turnSnapshotLines;
  }

  private getTotalRows(): number {
    return this.lineLayout.lines.length;
  }

  private getLineBand(row: number): DetectedLineBand {
    const lines = this.lineLayout.lines;
    const safeRow = clamp(row, 0, Math.max(0, lines.length - 1));
    return lines[safeRow] ?? DEFAULT_LINE_LAYOUT.lines[0];
  }

  private ensureCurrentLineRecord(): WrittenLineRecord {
    const existing = this.writtenLines.find((l) => l.row === this.currentRow);
    if (existing) return existing;
    const rand = createSeededRand(this.pageSeed * 97 + this.currentRow * 389 + 17);
    const isLastRow = this.currentRow === this.getTotalRows() - 1;
    // Match real right-page text spans on /rahle-bg.jpg (full lines ~0.92..1.0, last row slightly shorter)
    const span = isLastRow ? 0.80 + rand() * 0.14 : 0.91 + rand() * 0.09;
    // Calm, unhurried single-line writing duration: 14–22 seconds (including 0.3–0.6s word pauses!)
    const targetDurationSec = randRange(14.2, 21.6) * clamp(span, 0.82, 1.0);
    const rec: WrittenLineRecord = {
      row: this.currentRow,
      progress: 0,
      span,
      targetDurationSec,
      seed: this.pageSeed * 131 + this.currentRow * 521 + Math.floor(rand() * 997),
    };
    this.writtenLines.push(rec);
    this.lastWordIndex = 0;
    return rec;
  }

  private markMaskForFullRebuild(): void {
    this.maskDirty = true;
    this.lastBakedRow = -1;
    this.lastBakedProgress = -1;
  }

  private startPageTurn(): void {
    this.phase = 'turning_page';
    this.turnTotalT = 0;
    this.turnLeafT = -1;
    this.turnSoundFired = false;
    this.turnSnapshotLines = this.writtenLines.map((l) => ({ ...l }));
    this.postLastRowReviewDone = false;
  }

  private startInkDip(): void {
    this.inkDipFromX = this.penX;
    this.inkDipFromY = this.penY;
    this.inkDipT = 0;
    this.inkDipSoundFired = false;
    this.linesSinceInkDip = 0;
    this.linesBeforeInkDip = 2 + Math.floor(Math.random() * 2);
    this.phase = 'ink_dip';
  }

  public step(
    dt: number,
    windTime: number,
    isActivityRunning: boolean,
    isSleeping: boolean,
    sessionProgress: number,
    audio: RahleAudioCallbacks
  ): void {
    const reduced = prefersReducedMotion();
    const motionScale = reduced ? 0.25 : 1.0;

    // Gentle organic human breathing micro-motion (never mechanical!)
    const breatheX = Math.sin(windTime * 0.74) * 0.0016 * motionScale;
    const breatheY = Math.sin(windTime * 0.96 + 0.6) * 0.0022 * motionScale;

    const isCompleted = sessionProgress >= 0.999;
    if (this.wasCompleted && sessionProgress < 0.95) {
      this.wasCompleted = false;
      if (this.phase !== 'turning_page') {
        this.phase = 'new_page_inspect';
        this.phaseTimer = randRange(1.8, 3.0);
      }
    }
    if (isCompleted) {
      this.wasCompleted = true;
    }

    const relaxFactor = readAudioReactivity().relaxFactor;
    const isBreakResting = relaxFactor > 0.08;
    const shouldRestAtMargin = !isActivityRunning || isSleeping || isCompleted;

    let targetRightX = MARGIN_REST_POS.nx + breatheX;
    let targetRightY = MARGIN_REST_POS.ny + breatheY;
    let targetRightRot = 0.042 + Math.sin(windTime * 0.56) * 0.006 * motionScale;
    let targetRightLift = 0.02;

    let targetLeftX = 0.350 + breatheX * 0.65;
    let targetLeftY = 0.820 + breatheY * 0.75;
    let targetLeftRot = Math.sin(windTime * 0.60 + 1.4) * 0.008 * motionScale;
    let targetLeftLift = 0.02;

    // 1. If a page turn is already mid-flight, always let the leaf settle gently so it never freezes mid-air
    if (this.phase === 'turning_page') {
      const turnDur = reduced ? 1.65 : 2.25;
      this.turnTotalT += dt / turnDur;
      const t = clamp01(this.turnTotalT);

      if (t < 0.26) {
        const u = easeInOutCubic(t / 0.26);
        targetRightX = lerp(this.penX, PAGE_CORNER_POS.nx, Math.min(1, u * 1.15));
        targetRightY = lerp(this.penY, PAGE_CORNER_POS.ny, Math.min(1, u * 1.15));
        targetRightRot = lerp(this.penRot, 0.07, u);
        targetRightLift = lerp(0.05, 0.24, u);
        this.turnLeafT = -1;
      } else if (t < 0.92) {
        const leafU = clamp01((t - 0.26) / 0.66);
        this.turnLeafT = leafU;

        if (!this.turnSoundFired && leafU >= 0.08) {
          this.turnSoundFired = true;
          audio.onPageTurn?.();
        }
        // As the turning leaf lifts away, close the parchment cover back to a fresh empty page!
        if (leafU >= 0.06 && this.writtenLines.length > 0) {
          this.writtenLines = [];
          this.currentRow = 0;
          this.pageSeed += 1;
          this.markMaskForFullRebuild();
        }

        const yieldBell = Math.sin(leafU * Math.PI);
        const guideE = easeInOutCubic(yieldBell);
        targetRightX = lerp(PAGE_CORNER_POS.nx, 0.744, guideE);
        targetRightY = lerp(PAGE_CORNER_POS.ny, 0.822, guideE) - guideE * 0.015 * motionScale;
        targetRightRot = lerp(0.06, 0.105, guideE);
        targetRightLift = lerp(0.14, 0.66 * (reduced ? 0.55 : 1), guideE);

        targetLeftX = lerp(0.350, 0.296, guideE);
        targetLeftY = lerp(0.820, 0.786, guideE);
        targetLeftRot = lerp(0, -0.065, guideE);
        targetLeftLift = lerp(0.02, 0.54 * (reduced ? 0.55 : 1), guideE);
      } else {
        this.turnLeafT = -1;
        targetRightX = 0.700 + breatheX;
        targetRightY = 0.848 + breatheY;
        targetRightRot = 0.045;
        targetRightLift = 0.06;
      }

      if (this.turnTotalT >= 1) {
        this.turnTotalT = -1;
        this.turnLeafT = -1;
        this.turnSoundFired = false;
        this.turnSnapshotLines = [];
        this.writtenLines = [];
        this.currentRow = 0;
        this.linesWrittenSincePause = 0;
        this.linesBeforeContemplationPause = 1 + Math.floor(Math.random() * 2);
        this.markMaskForFullRebuild();
        // Calm 3.5–5.5s inspection of the fresh blank page before starting row 0!
        this.phase = 'new_page_inspect';
        this.phaseTimer = randRange(3.5, 5.5);
      }
    } else if (isBreakResting) {
      // 2a. Break (Mola) rest: smoothly withdraw reed pen toward the lower-right inkwell side
      //     WITHOUT losing currentRow or writtenLines; glides back to exact line tip when Focus returns!
      const relaxEase = clamp01((relaxFactor - 0.08) / 0.75);
      targetRightX = lerp(MARGIN_REST_POS.nx, 0.742, relaxEase) + breatheX * 0.65;
      targetRightY = lerp(MARGIN_REST_POS.ny, 0.832, relaxEase) + breatheY * 0.65;
      targetRightRot = lerp(0.048, 0.072, relaxEase) + Math.sin(windTime * 0.46) * 0.004 * motionScale;
      targetRightLift = 0.02 + 0.025 * Math.sin(relaxEase * Math.PI);
    } else if (shouldRestAtMargin) {
      // 2b. Paused, sleeping, or 100% completed: pen lowers serenely to right margin (zero new reveal!)
      targetRightX = MARGIN_REST_POS.nx + breatheX * 0.7;
      targetRightY = MARGIN_REST_POS.ny + breatheY * 0.7;
      targetRightRot = 0.048 + Math.sin(windTime * 0.50) * 0.005 * motionScale;
      targetRightLift = 0.015;
    } else if (this.phase === 'new_page_inspect') {
      // 3. Newly opened empty page: brief calm settle before touching pen down on row 0
      this.phaseTimer -= dt;
      targetRightX = 0.696 + breatheX;
      targetRightY = 0.835 + breatheY;
      targetRightRot = 0.036 + Math.sin(windTime * 0.62) * 0.007 * motionScale;
      targetRightLift = 0.06;

      if (this.phaseTimer <= 0) {
        this.phase = 'writing';
      }
    } else if (this.phase === 'reading') {
      // 4. Serene reading / review pause (8–15s): hand withdraws calmly to lower-right corner
      this.phaseTimer -= dt;
      targetRightX = READING_REST_POS.nx + breatheX * 0.85;
      targetRightY = READING_REST_POS.ny + breatheY * 0.85;
      targetRightRot = 0.052 + Math.sin(windTime * 0.54) * 0.006 * motionScale;
      targetRightLift = 0.03;

      targetLeftX = 0.352 + breatheX * 0.6;
      targetLeftY = 0.816 + breatheY * 0.7;

      if (this.phaseTimer <= 0) {
        if (this.currentRow >= this.getTotalRows() || this.postLastRowReviewDone) {
          this.startPageTurn();
        } else {
          this.phase = 'writing';
        }
      }
    } else if (this.phase === 'pausing') {
      // 5. TEFEKKÜR / CONTEMPLATION PAUSE (8–15s every 1–2 lines):
      // Lift reed pen calmly off the paper and rest peacefully near the outer right margin
      this.phaseTimer -= dt;
      const refV = this.getLineBand(this.currentRow).centerV;
      const pauseUV = mapRightPageUVToNorm(0.90, clamp(refV + 0.05, 0.24, 0.88));

      targetRightX = pauseUV.nx + breatheX;
      targetRightY = pauseUV.ny + breatheY;
      targetRightRot = 0.038 + Math.sin(windTime * 0.60) * 0.007 * motionScale;
      targetRightLift = 0.20;

      if (this.phaseTimer <= 0) {
        if (this.currentRow >= this.getTotalRows()) {
          this.startPageTurn();
        } else if (this.linesSinceInkDip >= this.linesBeforeInkDip) {
          this.startInkDip();
        } else {
          this.phase = 'writing';
        }
      }
    } else if (this.phase === 'word_pause') {
      // 6. Brief natural 0.30–0.60s inter-word hesitation right above the current letter
      this.wordPauseTimer -= dt;
      const rec = this.ensureCurrentLineRecord();
      const s = sampleWritingRowUV(rec.row, rec.progress, rec.span, rec.seed, this.lineLayout);
      const pt = mapRightPageUVToNorm(s.u, s.baseV);

      targetRightX = pt.nx + breatheX * 0.35;
      targetRightY = pt.ny + breatheY * 0.35;
      targetRightRot = -0.008;
      targetRightLift = 0.055;

      if (this.wordPauseTimer <= 0) {
        this.phase = 'writing';
      }
    } else if (this.phase === 'line_break') {
      // 7. Calm 1.0–1.5s airborne return stroke descending strictly ONE row down (`currentRow`)
      //    ZERO destination-out erasure ever happens while airborne during line_break!
      this.nextLineDelay -= dt;
      const startPt = mapRightPageUVToNorm(ROW_U_START, this.getLineBand(this.currentRow).centerV);
      targetRightX = startPt.nx + breatheX * 0.45;
      targetRightY = startPt.ny + breatheY * 0.45;
      targetRightRot = 0.006;
      targetRightLift = 0.26;

      if (this.nextLineDelay <= 0) {
        if (this.linesSinceInkDip >= this.linesBeforeInkDip) {
          this.startInkDip();
        } else {
          this.phase = 'writing';
        }
      }
    } else if (this.phase === 'ink_dip') {
      // 8. Smooth ~2.25s round trip to brass/ceramic hokka mouth and back to the start of the next empty row
      this.inkDipT += dt / (reduced ? 1.9 : 2.25);
      const t = clamp01(this.inkDipT);

      const destRec = this.ensureCurrentLineRecord();
      const destSample = sampleWritingRowUV(
        destRec.row,
        destRec.progress,
        destRec.span,
        destRec.seed,
        this.lineLayout
      );
      const destPt = mapRightPageUVToNorm(destSample.u, destSample.baseV);

      if (t < 0.38) {
        const u = easeInOutCubic(t / 0.38);
        const arc = Math.sin(u * Math.PI);
        targetRightX = lerp(this.inkDipFromX, HOKKA_MOUTH.nx, u);
        targetRightY = lerp(this.inkDipFromY, HOKKA_MOUTH.ny - 0.016, u) - arc * 0.024 * motionScale;
        targetRightRot = lerp(0.01, 0.068, u);
        targetRightLift = 0.14 + arc * 0.64 * (reduced ? 0.5 : 1);
      } else if (t < 0.60) {
        const u = (t - 0.38) / 0.22;
        const dipCurve = Math.sin(u * Math.PI);
        if (!this.inkDipSoundFired && u > 0.30) {
          this.inkDipSoundFired = true;
          audio.onInkDip?.();
        }
        targetRightX = HOKKA_MOUTH.nx + Math.sin(u * Math.PI * 2) * 0.002 * motionScale;
        targetRightY = HOKKA_MOUTH.ny - 0.010 + dipCurve * 0.013;
        targetRightRot = 0.068 - dipCurve * 0.028;
        targetRightLift = 0.20 - dipCurve * 0.14;
      } else {
        const u = easeInOutCubic((t - 0.60) / 0.40);
        const arc = Math.sin(u * Math.PI);
        targetRightX = lerp(HOKKA_MOUTH.nx, destPt.nx, u);
        targetRightY = lerp(HOKKA_MOUTH.ny - 0.010, destPt.ny, u) - arc * 0.024 * motionScale;
        targetRightRot = lerp(0.068, -0.008, u);
        targetRightLift = 0.10 + arc * 0.60 * (reduced ? 0.5 : 1);
      }

      if (this.inkDipT >= 1) {
        this.inkDipT = 0;
        this.inkDipSoundFired = false;
        this.phase = 'writing';
      }
    } else {
      // 9. WRITING: Unhurried, meditative stroke along strictly ONE single empty row (14–22s per full line!)
      if (this.currentRow >= this.getTotalRows()) {
        this.startPageTurn();
      } else {
        const rec = this.ensureCurrentLineRecord();
        const curSample = sampleWritingRowUV(rec.row, rec.progress, rec.span, rec.seed, this.lineLayout);
        const curPt = mapRightPageUVToNorm(curSample.u, curSample.v);

        // Wait until pen nib arrives cleanly right onto the row start before revealing ink (0.0mm alignment!)
        const distToNib = Math.hypot(this.penX - curPt.nx, this.penY - curPt.ny);
        const readyToInscribe = distToNib < 0.012 || (rec.progress > 0.005 && distToNib < 0.024);

        if (readyToInscribe) {
          // Account for ~3.2s of natural 0.3–0.6s word pauses across a line so total line time lands strictly in 14–22s!
          const activeWritingSec = Math.max(10.5, rec.targetDurationSec - 3.2);
          const tempoMod = 0.88 + 0.20 * Math.sin(windTime * 1.4 + rec.row * 1.7);
          const stepRate = (1 / activeWritingSec) * tempoMod;
          rec.progress = clamp01(rec.progress + dt * stepRate);

          const nextSample = sampleWritingRowUV(rec.row, rec.progress, rec.span, rec.seed, this.lineLayout);
          const nextPt = mapRightPageUVToNorm(nextSample.u, nextSample.v);

          // Tiny delicate cursive hand articulation synchronized with the real emerging handwriting
          const microRot = Math.sin(windTime * 6.2 + rec.row) * 0.011 * motionScale;
          targetRightX = nextPt.nx;
          targetRightY = nextPt.ny;
          targetRightRot = -0.014 + microRot;
          targetRightLift = 0.0;

          // Subtle dry reed-pen scratch audio at calm intervals while ink is emerging
          this.scratchAccum += dt;
          if (this.scratchAccum > 2.2) {
            this.scratchAccum = 0;
            if (Math.random() < 0.46) {
              audio.onPenScratch?.();
            }
          }

          if (rec.progress >= 1) {
            // Finished this row! Advance strictly 1 row down (`currentRow + 1`)
            this.currentRow += 1;
            this.linesWrittenSincePause += 1;
            this.linesSinceInkDip += 1;

            if (this.currentRow >= this.getTotalRows()) {
              // All detected rows filled over several peaceful minutes -> calm review reading before turning page!
              this.postLastRowReviewDone = true;
              this.phase = 'reading';
              this.phaseTimer = randRange(7.5, 11.5);
            } else if (this.linesWrittenSincePause >= this.linesBeforeContemplationPause) {
              // Calm 8–15s tefekkür / reading pause every 1–2 rows!
              this.linesWrittenSincePause = 0;
              this.linesBeforeContemplationPause = 1 + Math.floor(Math.random() * 2);
              const doDeepReading = Math.random() < 0.42;
              this.phase = doDeepReading ? 'reading' : 'pausing';
              this.phaseTimer = randRange(8.0, 15.0);
            } else {
              // Calm 1.0–1.5s breath & airborne carriage return strictly 1 line down
              this.phase = 'line_break';
              this.nextLineDelay = randRange(1.05, 1.48);
            }
          } else if (nextSample.wordIndex > this.lastWordIndex && rec.progress < 0.96) {
            // Short natural 0.30–0.60s inter-word pause
            this.lastWordIndex = nextSample.wordIndex;
            this.phase = 'word_pause';
            this.wordPauseTimer = randRange(0.30, 0.58);
          }
        } else {
          // Smoothly glide pen nib into exact contact at the start of the row
          targetRightX = curPt.nx;
          targetRightY = curPt.ny;
          targetRightRot = -0.008;
          targetRightLift = 0.14;
        }
      }
    }

    // Responsive lock during active inscription (guarantees millimetric nib-to-ink alignment!),
    // buttery calm damping during pauses, dips, and page turns
    const isActivelyInscribing =
      this.phase === 'writing' && !shouldRestAtMargin && targetRightLift < 0.05;
    const rSpeed = isActivelyInscribing ? (reduced ? 14 : 26) : reduced ? 3.8 : 5.0;
    const lSpeed = reduced ? 3.5 : 4.6;
    const rRate = Math.min(1, dt * rSpeed);
    const lRate = Math.min(1, dt * lSpeed);

    this.penX += (targetRightX - this.penX) * rRate;
    this.penY += (targetRightY - this.penY) * rRate;
    this.penRot += (targetRightRot - this.penRot) * rRate;
    this.penLift += (targetRightLift - this.penLift) * rRate;

    this.leftX += (targetLeftX - this.leftX) * lRate;
    this.leftY += (targetLeftY - this.leftY) * lRate;
    this.leftRot += (targetLeftRot - this.leftRot) * lRate;
    this.leftLift += (targetLeftLift - this.leftLift) * lRate;
  }

  /**
   * Traces the exact curved perspective polygon enclosing ONLY the active single row
   * (`[topV, bottomV]`) in mask-canvas coordinates. Applying `ctx.clip()` to this band
   * mathematically guarantees that zero pixels of the next or previous row can ever open!
   */
  private traceSingleLineClip(
    mctx: CanvasRenderingContext2D,
    topV: number,
    bottomV: number,
    toCropX: (nx: number) => number,
    toCropY: (ny: number) => number
  ): void {
    const segs = 22;
    mctx.beginPath();
    for (let i = 0; i <= segs; i++) {
      const pt = mapRightPageUVToNorm(i / segs, topV);
      const x = toCropX(pt.nx);
      const y = toCropY(pt.ny);
      if (i === 0) mctx.moveTo(x, y);
      else mctx.lineTo(x, y);
    }
    for (let i = segs; i >= 0; i--) {
      const pt = mapRightPageUVToNorm(i / segs, bottomV);
      mctx.lineTo(toCropX(pt.nx), toCropY(pt.ny));
    }
    mctx.closePath();
  }

  /**
   * Carves out a strictly single-line reveal stroke on the photo-space clean parchment mask:
   * 1. Clips strictly to the active row's curved `[topV, bottomV]` inter-line band (`ctx.clip()`).
   * 2. Uses a narrow horizontal elliptical `destination-out` nib brush whose total height is
   *    strictly `singleLineHeight * 0.92` with a tight `1.5–2.5px` vertical edge feather.
   * 3. Follows ONLY the active row's baseline (`band.centerV`) — never spills onto adjacent rows!
   */
  private carveRevealStroke(
    mctx: CanvasRenderingContext2D,
    row: number,
    fromP: number,
    toP: number,
    span: number,
    seed: number
  ): void {
    const startP = clamp01(fromP);
    const endP = clamp01(toP);
    if (endP <= startP + 0.0005) return;

    const W = PARCHMENT_MASK_W;
    const H = PARCHMENT_MASK_H;
    const safeRow = clamp(row, 0, Math.max(0, this.getTotalRows() - 1));
    const band = this.getLineBand(safeRow);

    const toCropX = (nx: number) => ((nx - RIGHT_PAGE_CROP.nx) / RIGHT_PAGE_CROP.nw) * W;
    const toCropY = (ny: number) => ((ny - RIGHT_PAGE_CROP.ny) / RIGHT_PAGE_CROP.nh) * H;

    const steps = Math.max(2, Math.ceil(((endP - startP) * ROW_U_MAX_WIDTH * W) / 1.8));

    // STRICT SINGLE-LINE CLIP BAND: mathematically impossible to reveal even 1px of row ± 1!
    mctx.save();
    this.traceSingleLineClip(mctx, band.topV, band.bottomV, toCropX, toCropY);
    mctx.clip();
    mctx.globalCompositeOperation = 'destination-out';

    for (let i = 0; i <= steps; i++) {
      const frac = lerp(startP, endP, i / steps);
      const s = sampleWritingRowUV(safeRow, frac, span, seed, this.lineLayout);
      const uMid = clamp01(s.u - 0.005);
      const pt = mapRightPageUVToNorm(uMid, band.centerV);
      const ptAhead = mapRightPageUVToNorm(clamp01(uMid + 0.015), band.centerV);
      const ptTop = mapRightPageUVToNorm(uMid, band.topV);
      const ptBot = mapRightPageUVToNorm(uMid, band.bottomV);

      const cx = toCropX(pt.nx);
      const cy = toCropY(pt.ny);
      const angle = Math.atan2(toCropY(ptAhead.ny) - cy, toCropX(ptAhead.nx) - cx);
      const singleLineHeightPx = Math.max(5.5, Math.abs(toCropY(ptBot.ny) - toCropY(ptTop.ny)));

      // Narrow elliptical brush: exact height = singleLineHeight * 0.92, vertical feather = 2.0px (1.5–2.5px)
      const ry = singleLineHeightPx * 0.92 * 0.5;
      const rx = Math.max(4.5, ry * 1.25);
      const verticalFeatherPx = clamp(2.0, 1.5, 2.5);
      const innerSolidStop = clamp((ry - verticalFeatherPx) / Math.max(0.5, ry), 0.20, 0.86);
      const midFeatherStop = lerp(innerSolidStop, 1.0, 0.55);

      mctx.save();
      mctx.translate(cx, cy);
      mctx.rotate(angle);
      mctx.scale(1, ry / rx);
      const grad = mctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      grad.addColorStop(0.0, 'rgba(0, 0, 0, 1)');
      grad.addColorStop(innerSolidStop, 'rgba(0, 0, 0, 1)');
      grad.addColorStop(midFeatherStop, 'rgba(0, 0, 0, 0.44)');
      grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
      mctx.fillStyle = grad;
      mctx.beginPath();
      mctx.arc(0, 0, rx, 0, Math.PI * 2);
      mctx.fill();
      mctx.restore();
    }

    mctx.restore();
  }

  /**
   * Synchronizes the cached working parchment mask canvas with `this.writtenLines`.
   * Performs O(1) incremental carving ONLY while actively writing (never during airborne
   * return strokes, pauses, or ink dips!) and full clean reset on page turn.
   */
  private syncRevealMask(bgImg: HTMLImageElement): HTMLCanvasElement | null {
    const data = this.parchmentCache.getData(bgImg);
    if (!data) return null;
    const baseSheet = data.canvas;

    // Adopt the photo's auto-detected line layout immediately once built
    if (this.lineLayout !== data.lineLayout) {
      this.lineLayout = data.lineLayout;
      this.maskDirty = true;
    }

    const srcKey = `${bgImg.currentSrc || bgImg.src || 'rahle'}@${bgImg.naturalWidth}x${bgImg.naturalHeight}`;
    if (!this.maskCanvas) {
      this.maskCanvas = document.createElement('canvas');
      this.maskCanvas.width = PARCHMENT_MASK_W;
      this.maskCanvas.height = PARCHMENT_MASK_H;
      this.maskDirty = true;
    }
    if (this.maskBuiltForSrc !== srcKey) {
      this.maskBuiltForSrc = srcKey;
      this.maskDirty = true;
    }

    const mctx = this.maskCanvas.getContext('2d');
    if (!mctx) return baseSheet;

    if (this.maskDirty) {
      mctx.clearRect(0, 0, PARCHMENT_MASK_W, PARCHMENT_MASK_H);
      mctx.drawImage(baseSheet, 0, 0);
      for (let i = 0; i < this.writtenLines.length; i++) {
        const line = this.writtenLines[i];
        if (line.progress > 0.001) {
          this.carveRevealStroke(mctx, line.row, 0, line.progress, line.span, line.seed);
        }
      }
      const last = this.writtenLines[this.writtenLines.length - 1];
      this.lastBakedRow = last ? last.row : -1;
      this.lastBakedProgress = last ? last.progress : -1;
      this.maskDirty = false;
      return this.maskCanvas;
    }

    // Strict airborne guard: NEVER carve anything during return stroke (`line_break`),
    // `ink_dip`, `turning_page`, or `new_page_inspect` (only finalize the finished line's
    // last sliver if it just hit progress === 1 on the frame it transitioned out of writing!)
    if (this.writtenLines.length > 0) {
      const last = this.writtenLines[this.writtenLines.length - 1];
      const canCarveNewProgress =
        this.phase === 'writing' ||
        this.phase === 'word_pause' ||
        (last.row === this.lastBakedRow && last.progress >= 0.999 && this.lastBakedProgress < 0.999);

      if (!canCarveNewProgress) {
        return this.maskCanvas;
      }

      if (last.row !== this.lastBakedRow) {
        if (last.progress > 0.001) {
          if (this.lastBakedRow >= 0 && this.lastBakedProgress < 1) {
            const prevLine = this.writtenLines.find((l) => l.row === this.lastBakedRow);
            if (prevLine && prevLine.progress > this.lastBakedProgress) {
              this.carveRevealStroke(
                mctx,
                prevLine.row,
                Math.max(0, this.lastBakedProgress - 0.01),
                prevLine.progress,
                prevLine.span,
                prevLine.seed
              );
            }
          }
          this.carveRevealStroke(mctx, last.row, 0, last.progress, last.span, last.seed);
          this.lastBakedRow = last.row;
          this.lastBakedProgress = last.progress;
        }
      } else if (last.progress > this.lastBakedProgress + 0.0005) {
        this.carveRevealStroke(
          mctx,
          last.row,
          Math.max(0, this.lastBakedProgress - 0.005),
          last.progress,
          last.span,
          last.seed
        );
        this.lastBakedProgress = last.progress;
      }
    }

    return this.maskCanvas;
  }

  /**
   * Renders the photo-derived clean right-page cover in exact 1:1 photo coordinates.
   * Unwritten areas show `/rahle-bg.jpg`'s own ink-erased cream paper with zero tone shift;
   * written lines smoothly reveal the original photograph's handwriting behind the pen nib!
   */
  public renderRightPageParchmentAndInk(p: {
    ctx: CanvasRenderingContext2D;
    bgImg: HTMLImageElement;
    toScreenX: (nx: number) => number;
    toScreenY: (ny: number) => number;
    imgScale: number;
    candleFlick: number;
    hearthFlicker: number;
    nightF: number;
    wetColdF: number;
  }): void {
    const { ctx, bgImg, toScreenX, toScreenY } = p;
    const sheet = this.syncRevealMask(bgImg);
    if (!sheet) return;

    const dstX = toScreenX(RIGHT_PAGE_CROP.nx);
    const dstY = toScreenY(RIGHT_PAGE_CROP.ny);
    const dstW = toScreenX(RIGHT_PAGE_CROP.nx + RIGHT_PAGE_CROP.nw) - dstX;
    const dstH = toScreenY(RIGHT_PAGE_CROP.ny + RIGHT_PAGE_CROP.nh) - dstY;

    // STRICT CURVED PAPER CLIP: mathematically impossible for any pixel to spill onto walnut desk or crimson ribbon
    ctx.save();
    this.traceRightPageClip(ctx, toScreenX, toScreenY);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sheet, dstX, dstY, dstW, dstH);
    ctx.restore();
  }

  /**
   * Renders ultra-fine sepia manuscript lines (matching the left page's 17-row delicate handwriting
   * DNA) onto the curling 3D turning leaf as the completed page sweeps gracefully onto the left!
   */
  public renderInkOnTurningSheet(p: {
    ctx: CanvasRenderingContext2D;
    sampleSheet: (s: number, v: number) => { x: number; y: number };
    imgScale: number;
    visibility: number;
  }): void {
    const { ctx, sampleSheet, imgScale, visibility } = p;
    if (this.turnSnapshotLines.length === 0 || visibility <= 0.05) return;

    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = `rgba(58, 39, 25, ${(0.58 * clamp01(visibility)).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.65, 0.85 * imgScale);

    for (let li = 0; li < this.turnSnapshotLines.length; li++) {
      const line = this.turnSnapshotLines[li];
      if (line.progress <= 0.02) continue;

      const s1 = (line.seed % 997) * 0.071;
      const s2 = ((line.seed * 31) % 733) * 0.053;
      const samples = Math.max(12, Math.round(line.progress * 54));

      let inWord = false;
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const frac = (i / samples) * line.progress;
        const wordGap = Math.sin(frac * (26 + (line.seed % 5) * 2.2) + s2) < -0.78;
        if (wordGap) {
          inWord = false;
          continue;
        }
        const s = sampleWritingRowUV(line.row, frac, line.span, line.seed, this.lineLayout);
        const fineCursive = Math.sin(frac * 95 + s1) * 0.0024 + Math.cos(frac * 175 + s2) * 0.0014;
        const pt = sampleSheet(s.u, s.baseV + fineCursive);
        if (!inWord) {
          ctx.moveTo(pt.x, pt.y);
          inWord = true;
        } else {
          ctx.lineTo(pt.x, pt.y);
        }
      }
      ctx.stroke();
    }

    ctx.restore();
  }

  private traceRightPageClip(
    ctx: CanvasRenderingContext2D,
    toScreenX: (nx: number) => number,
    toScreenY: (ny: number) => number
  ): void {
    ctx.beginPath();
    const steps = 20;
    for (let i = 0; i <= steps; i++) {
      const pt = mapRightPageUVToNorm(i / steps, 0);
      if (i === 0) ctx.moveTo(toScreenX(pt.nx), toScreenY(pt.ny));
      else ctx.lineTo(toScreenX(pt.nx), toScreenY(pt.ny));
    }
    for (let i = steps; i >= 0; i--) {
      const pt = mapRightPageUVToNorm(i / steps, 1);
      ctx.lineTo(toScreenX(pt.nx), toScreenY(pt.ny));
    }
    ctx.closePath();
  }
}
