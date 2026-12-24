/**
 * Procedural seamless horizontally-tileable organic mist texture generator.
 *
 * Pre-renders 3 lightweight domain-warped periodic fBM mist textures ONCE onto offscreen canvases
 * and caches them as PNG data URLs. Uses matte, eye-resting Seher tones (cool smoky silver-blue
 * `#B8C1C8` -> `#CFD5DA` and muted warm ash-gray) — never harsh pure white — so even at heavy
 * 88-94% starting coverage the mist feels alive, sculpted, and restful at a locked 60 FPS via
 * GPU-composited `transform: translate3d(...)` and `opacity`.
 */

export interface SeherMistTextureSet {
  horizonBankUrl: string;
  midVeilUrl: string;
  nearWispUrl: string;
}

let cachedTextures: SeherMistTextureSet | null = null;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function quintic(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function hash2D(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

/**
 * Horizontally periodic 2D value noise with C2 quintic interpolation.
 * Guarantees exact seamless tiling across u = 0 and u = 1 for any integer `periodX`.
 */
function periodicNoise2D(
  u: number,
  v: number,
  periodX: number,
  scaleY: number,
  seed: number
): number {
  const wrappedU = ((u % 1) + 1) % 1;
  const x = wrappedU * periodX;
  const y = v * scaleY;

  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = quintic(x - x0);
  const fy = quintic(y - y0);

  const ix0 = ((x0 % periodX) + periodX) % periodX;
  const ix1 = (ix0 + 1) % periodX;
  const iy0 = y0;
  const iy1 = y0 + 1;

  const n00 = hash2D(ix0, iy0, seed);
  const n10 = hash2D(ix1, iy0, seed);
  const n01 = hash2D(ix0, iy1, seed);
  const n11 = hash2D(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * fx;
  const nx1 = n01 + (n11 - n01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

/**
 * Multi-octave horizontally periodic fBM noise.
 */
function periodicFbm(
  u: number,
  v: number,
  basePeriodX: number,
  baseScaleY: number,
  octaves: number,
  seed: number
): number {
  let sum = 0;
  let amp = 0.54;
  let norm = 0;
  let px = basePeriodX;
  let sy = baseScaleY;

  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise2D(u, v, px, sy, seed + i * 97);
    norm += amp;
    px *= 2;
    sy *= 2;
    amp *= 0.5;
  }

  return sum / norm;
}

interface MistTextureSpec {
  width: number;
  height: number;
  basePeriodX: number;
  baseScaleY: number;
  octaves: number;
  seed: number;
  warpStrengthX: number;
  warpStrengthY: number;
  shearX: number;
  lowCut: number;
  highCut: number;
  peakV: number;
  spreadTop: number;
  spreadBottom: number;
  topRgb: [number, number, number];
  bottomRgb: [number, number, number];
  crestRgb: [number, number, number];
  maxAlpha: number;
}

function bakeSeamlessMistTexture(spec: MistTextureSpec): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(spec.width, spec.height);
  const data = img.data;

  for (let y = 0; y < spec.height; y++) {
    const v = y / (spec.height - 1);

    // Smooth vertical bell envelope with zero hard top/bottom cutoff
    const vFadeTop = smoothstep(0.0, 0.22, v);
    const vFadeBottom = smoothstep(1.0, 0.78, v);
    const dv = v - spec.peakV;
    const spread = dv < 0 ? spec.spreadTop : spec.spreadBottom;
    const verticalEnvelope =
      Math.exp(-(dv * dv) / (2 * spread * spread)) * vFadeTop * vFadeBottom;

    // Subtle matte vertical tone shift (smoky silver-blue above -> muted warm ash-gray below)
    const rVert = spec.topRgb[0] + (spec.bottomRgb[0] - spec.topRgb[0]) * v;
    const gVert = spec.topRgb[1] + (spec.bottomRgb[1] - spec.topRgb[1]) * v;
    const bVert = spec.topRgb[2] + (spec.bottomRgb[2] - spec.topRgb[2]) * v;

    for (let x = 0; x < spec.width; x++) {
      const u = x / spec.width;

      // Low-frequency periodic domain warp produces living, slow-drifting internal mist currents
      const wx = (periodicFbm(u, v, 2, 2, 2, spec.seed + 311) - 0.5) * spec.warpStrengthX;
      const wy = (periodicFbm(u, v, 3, 2, 2, spec.seed + 577) - 0.5) * spec.warpStrengthY;

      const uSample = u + wx + (v - 0.5) * spec.shearX;
      const vSample = clamp(v + wy, 0, 1);

      const n = periodicFbm(
        uSample,
        vSample,
        spec.basePeriodX,
        spec.baseScaleY,
        spec.octaves,
        spec.seed
      );

      // Soft organic cloud density shaping with gentle internal shading (brighter pale crest vs deeper ash trough)
      const cloud = smoothstep(spec.lowCut, spec.highCut, n);
      const shaped = Math.pow(cloud, 1.14);
      const crestMix = smoothstep(0.35, 0.88, cloud) * 0.52;

      const r = Math.round(rVert + (spec.crestRgb[0] - rVert) * crestMix);
      const g = Math.round(gVert + (spec.crestRgb[1] - gVert) * crestMix);
      const b = Math.round(bVert + (spec.crestRgb[2] - bVert) * crestMix);
      const alpha = clamp(shaped * verticalEnvelope * spec.maxAlpha, 0, 1);

      const idx = (y * spec.width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

export function getSeherMistTextures(): SeherMistTextureSet {
  if (cachedTextures) return cachedTextures;

  cachedTextures = {
    // 1. Deep horizon & steppe mist strata (#B8C1C8 cool silver-blue -> muted ash-gray -> #CFD5DA crest)
    horizonBankUrl: bakeSeamlessMistTexture({
      width: 480,
      height: 220,
      basePeriodX: 3,
      baseScaleY: 2.3,
      octaves: 4,
      seed: 17,
      warpStrengthX: 0.18,
      warpStrengthY: 0.13,
      shearX: 0.08,
      lowCut: 0.2,
      highCut: 0.8,
      peakV: 0.52,
      spreadTop: 0.31,
      spreadBottom: 0.36,
      topRgb: [176, 187, 196], // cool smoky silver-blue
      bottomRgb: [194, 198, 197], // muted warm ash-gray
      crestRgb: [208, 214, 218], // soft broken matte #D0D6DA (never harsh #FFF)
      maxAlpha: 0.82,
    }),

    // 2. Mid-depth drifting organic mist currents (sculpted moving fog waves)
    midVeilUrl: bakeSeamlessMistTexture({
      width: 512,
      height: 220,
      basePeriodX: 4,
      baseScaleY: 3.1,
      octaves: 4,
      seed: 43,
      warpStrengthX: 0.22,
      warpStrengthY: 0.14,
      shearX: 0.15,
      lowCut: 0.3,
      highCut: 0.83,
      peakV: 0.54,
      spreadTop: 0.28,
      spreadBottom: 0.32,
      topRgb: [184, 193, 200], // #B8C1C8
      bottomRgb: [199, 202, 200], // subtle warm ash
      crestRgb: [212, 217, 220], // soft pearl-mist
      maxAlpha: 0.78,
    }),

    // 3. Foreground wind-sheared mist filaments hovering over grass & crossing the silhouette
    nearWispUrl: bakeSeamlessMistTexture({
      width: 512,
      height: 200,
      basePeriodX: 5,
      baseScaleY: 4.1,
      octaves: 4,
      seed: 89,
      warpStrengthX: 0.25,
      warpStrengthY: 0.12,
      shearX: 0.22,
      lowCut: 0.36,
      highCut: 0.86,
      peakV: 0.58,
      spreadTop: 0.24,
      spreadBottom: 0.28,
      topRgb: [190, 198, 204],
      bottomRgb: [204, 206, 203],
      crestRgb: [215, 219, 221],
      maxAlpha: 0.72,
    }),
  };

  return cachedTextures;
}
