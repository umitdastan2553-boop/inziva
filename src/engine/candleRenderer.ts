/**
 * ============================================================================
 * PHOTOREALISTIC MELTING BEESWAX CANDLE ENGINE FOR MENZİL
 * - Unified renderer for BOTH photo-integrated brass candlesticks
 *   (Dergâh 1st-Person `/rahle-bg.jpg` & Dergâh 3rd-Person `/dergah-3d-bg.jpg`)
 *   and standalone procedural candlesticks (`drawDergahBeeswaxCandle`).
 * - Exact socket-cavity seating, curved perspective base, ambient-occlusion
 *   contact shadow, growing melted beeswax pool, and front brass lip overlap.
 * - Cached offscreen organic beeswax grain texture + translucent honey-amber
 *   subsurface scattering (top ~20–26%) + vertical shadow integration.
 * - Undulating concave melting crater, glowing molten liquid wax pool,
 *   volumetric shadow-and-highlight wax drips that thicken & pool onto brass.
 * - Curved charred wick with glowing ember tip + gravity-upright 3-layer flame
 *   (translucent blue oxygen base, incandescent white-yellow core, amber outer).
 * - Synchronized brass candlestick rim glints & descending stone-wall halo.
 * - ZERO per-frame `ctx.filter` or `ctx.shadowBlur` -> smooth 60 FPS!
 * ============================================================================
 */

import { readAudioReactivity } from '../utils/audioReactivity';

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export interface CandleRenderState {
  remainingRatio: number; // 1.0 = full new candle, 0.0 = melted stub at 00:00
  flameLit: number; // 0..1 smooth ignition / extinguish transition
  emberGlow: number; // 0..1 red wick tip ember right after extinguishing
  smokeAge: number; // seconds elapsed since extinguish (-1 when inactive)
}

export interface CandleDrawParams {
  ctx: CanvasRenderingContext2D;
  baseX: number; // center X of brass candlestick base resting on chest lid
  baseY: number; // surface Y of chest lid under candlestick
  dH: number; // cell dervish reference height for realistic proportions
  state: CandleRenderState;
  windTime: number;
  daylightFactor: number;
  fireplaceGlow: number; // 0..1 active stone fireplace light for natural two-light balance
}

export interface CandleLightOutput {
  flameX: number;
  flameY: number;
  candleGlow: number; // 0..1 instantaneous flickering candle intensity
}

export interface PhotoBrassRimSpec {
  /** Screen X along stem axis at the top bobeche flange */
  flangeX: number;
  flangeY: number;
  flangeRX: number;
  flangeRY: number;
  /** Screen coordinates of turned brass neck collar, belly bulge, and lower saucer */
  neckX: number;
  neckY: number;
  bulgeX: number;
  bulgeY: number;
  saucerX: number;
  saucerY: number;
  saucerRX: number;
  saucerRY: number;
}

export interface PhotoSeatedCandleParams {
  ctx: CanvasRenderingContext2D;
  /** Screen-space center of the photographed brass candlestick socket cavity */
  socketX: number;
  socketY: number;
  /** Outer candle cylinder width in screen pixels (matched snugly to inner brass socket opening) */
  candleW: number;
  /** Inner brass socket cavity radii in screen pixels */
  socketRX: number;
  socketRY: number;
  /** Outer flared brass bobeche (drip tray) radii in screen pixels */
  flangeRX: number;
  flangeRY: number;
  /** Perspective axis tilt of the photographed candlestick in radians (+ clockwise) */
  tiltRad: number;
  /** Full candle height at 100% remaining */
  maxCandleH: number;
  /** Minimum stub height fraction at 0% remaining (guarantees candle never vanishes into thin air) */
  minHeightFrac?: number;
  remainingRatio: number;
  flameLit: number;
  emberGlow: number;
  smokeAge?: number;
  isCalmPaused: boolean;
  candleFlick: number;
  swayNorm: number;
  windTime: number;
  nightF: number;
  /** Optional brass stem geometry for synchronized warm metal rim highlights */
  brassRim?: PhotoBrassRimSpec;
}

export interface PhotoSeatedCandleResult {
  flameX: number;
  flameY: number;
  topX: number;
  topY: number;
  stubFactor: number;
}

// ============================================================================
// OFFSCREEN-CACHED SPRITES & ORGANIC BEESWAX GRAIN PATTERN (ZERO BLUR COST!)
// ============================================================================
let cachedHaloCanvas: HTMLCanvasElement | null = null;
let cachedWarmGlowCanvas: HTMLCanvasElement | null = null;
let cachedWallHaloCanvas: HTMLCanvasElement | null = null;
let cachedWaxTextureCanvas: HTMLCanvasElement | null = null;

function getCandleHaloSprite(): HTMLCanvasElement {
  if (cachedHaloCanvas) return cachedHaloCanvas;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const half = size * 0.5;
    const grad = g.createRadialGradient(half, half, 2, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 248, 214, 0.96)');
    grad.addColorStop(0.14, 'rgba(255, 212, 118, 0.62)');
    grad.addColorStop(0.36, 'rgba(246, 152, 52, 0.28)');
    grad.addColorStop(0.68, 'rgba(218, 102, 24, 0.09)');
    grad.addColorStop(1.0, 'rgba(180, 68, 12, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  cachedHaloCanvas = c;
  return c;
}

function getWarmAmbientSprite(): HTMLCanvasElement {
  if (cachedWarmGlowCanvas) return cachedWarmGlowCanvas;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const half = size * 0.5;
    const grad = g.createRadialGradient(half, half, 6, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 198, 102, 0.54)');
    grad.addColorStop(0.36, 'rgba(242, 142, 48, 0.25)');
    grad.addColorStop(0.7, 'rgba(208, 92, 22, 0.08)');
    grad.addColorStop(1.0, 'rgba(170, 62, 10, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  cachedWarmGlowCanvas = c;
  return c;
}

function getWallHaloSprite(): HTMLCanvasElement {
  if (cachedWallHaloCanvas) return cachedWallHaloCanvas;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const half = size * 0.5;
    const grad = g.createRadialGradient(half, half, 4, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 214, 132, 0.68)');
    grad.addColorStop(0.26, 'rgba(248, 158, 62, 0.36)');
    grad.addColorStop(0.58, 'rgba(210, 104, 28, 0.14)');
    grad.addColorStop(0.84, 'rgba(154, 62, 12, 0.03)');
    grad.addColorStop(1.0, 'rgba(120, 42, 8, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  cachedWallHaloCanvas = c;
  return c;
}

/**
 * Deterministic 128x128 organic hand-dipped beeswax micro-grain texture (generated ONCE).
 * Breaks sterile vector cylinder flatness with subtle mottled wax pores & horizontal dip rings.
 */
function getBeeswaxGrainCanvas(): HTMLCanvasElement {
  if (cachedWaxTextureCanvas) return cachedWaxTextureCanvas;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    let seed = 0x51a7c9e3;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    // Soft organic mottling clouds
    for (let i = 0; i < 64; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const rx = 5 + rand() * 18;
      const ry = 3 + rand() * 11;
      const dark = rand() > 0.46;
      g.fillStyle = dark ? 'rgba(62, 42, 18, 0.085)' : 'rgba(255, 244, 210, 0.075)';
      g.beginPath();
      g.ellipse(x, y, rx, ry, (rand() - 0.5) * 0.6, 0, Math.PI * 2);
      g.fill();
    }

    // Fine hand-dipped horizontal beeswax strata
    for (let y = 2; y < s; y += 4.5 + rand() * 3.5) {
      g.strokeStyle = rand() > 0.5 ? 'rgba(72, 48, 20, 0.065)' : 'rgba(255, 240, 198, 0.055)';
      g.lineWidth = 0.8 + rand() * 1.1;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(
        s * 0.33,
        y + (rand() - 0.5) * 2.2,
        s * 0.66,
        y + (rand() - 0.5) * 2.2,
        s,
        y
      );
      g.stroke();
    }

    // Subtle vertical cooling striations
    for (let i = 0; i < 24; i++) {
      const x = rand() * s;
      const y0 = rand() * s;
      const h = 10 + rand() * 28;
      g.strokeStyle = rand() > 0.5 ? 'rgba(84, 58, 24, 0.05)' : 'rgba(255, 246, 218, 0.045)';
      g.lineWidth = 0.7 + rand() * 0.9;
      g.beginPath();
      g.moveTo(x, y0);
      g.lineTo(x + (rand() - 0.5) * 1.8, y0 + h);
      g.stroke();
    }
  }
  cachedWaxTextureCanvas = c;
  return c;
}

/** Smooth organic flame sway & breathing flicker (composed low/mid sine waves, never jerky) */
export function sampleCandleFlicker(
  state: CandleRenderState,
  windTime: number
): { intensity: number; sway: number; stretch: number; finalMomentScale: number } {
  const rem = clamp01(state.remainingRatio);
  const lit = clamp01(state.flameLit);
  if (lit <= 0.005) {
    return { intensity: 0, sway: 0, stretch: 1, finalMomentScale: 1 };
  }

  // During Break (relaxFactor -> 1), calm flicker & sway amplitude by ~32% for a steadier flame
  // (NEVER alters remainingRatio melting timer progress!)
  const relaxF = readAudioReactivity().relaxFactor;
  const relaxCalmAmp = 1 - relaxF * 0.32;

  // Final 10% tender flicker & slight gentle shrinking as the candle nears the brass saucer
  const finalT = rem < 0.1 ? rem / 0.1 : 1;
  const finalMomentScale = lerp(0.64, 1.0, Math.pow(finalT, 0.72));
  const finalTremble =
    (1 - finalT) *
    (0.08 * Math.sin(windTime * 11.4) + 0.05 * Math.cos(windTime * 17.8)) *
    relaxCalmAmp;

  const breath =
    0.92 +
    (0.045 * Math.sin(windTime * 3.1) +
      0.03 * Math.sin(windTime * 6.7 + 1.4) +
      0.018 * Math.cos(windTime * 10.9 + 0.6)) *
      relaxCalmAmp +
    finalTremble;

  const sway =
    (Math.sin(windTime * 1.9 + 0.4) * 0.52 +
      Math.sin(windTime * 4.3 + 2.1) * 0.28 +
      Math.cos(windTime * 7.1 + 0.8) * 0.14) *
    relaxCalmAmp;

  const stretch =
    1.0 +
    (0.055 * Math.sin(windTime * 4.7 + 0.9) + 0.03 * Math.cos(windTime * 8.4)) * relaxCalmAmp +
    finalTremble * 0.8;

  const intensity = clamp01(lit * breath * (0.76 + 0.24 * finalMomentScale));
  return { intensity, sway, stretch, finalMomentScale };
}

/**
 * Draws the breathing warm golden light pool on the stone wall directly behind the candle,
 * tracking the candle's live melting flame height smoothly downward as Pomodoro progresses.
 */
export function drawPhotoCandleWallHalo(p: {
  ctx: CanvasRenderingContext2D;
  flameX: number;
  flameY: number;
  radius: number;
  candleFlick: number;
  flameLit: number;
  nightF: number;
  stubFactor: number;
  windTime: number;
}): void {
  const { ctx, flameX, flameY, radius, candleFlick, flameLit, nightF, stubFactor, windTime } = p;
  if (flameLit <= 0.02 || candleFlick <= 0.01) return;

  const wallSprite = getWallHaloSprite();
  const breath = 0.96 + 0.04 * Math.sin(windTime * 3.7 + 0.8);
  const r = radius * breath * (0.86 + 0.14 * stubFactor);

  ctx.save();
  // Soft-light wash integrates warm amber directly into the photographed stone mortar & grain
  ctx.globalCompositeOperation = 'soft-light';
  ctx.globalAlpha = clamp01((0.36 + nightF * 0.28) * candleFlick * flameLit);
  ctx.drawImage(wallSprite, flameX - r * 1.18, flameY - r * 1.04, r * 2.36, r * 2.08);

  // Subtle screen focal aura centered immediately behind the flame
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = clamp01((0.26 + nightF * 0.24) * candleFlick * flameLit);
  ctx.drawImage(wallSprite, flameX - r * 0.72, flameY - r * 0.72, r * 1.44, r * 1.44);
  ctx.restore();
}

/**
 * Synchronized warm golden-orange rim light across the photographed brass candlestick's
 * bobeche lip, turned neck collar, mid bulge, and lower dish — intensifies naturally
 * as the melting flame descends closer to the metal!
 */
export function drawPhotoBrassRimLight(p: {
  ctx: CanvasRenderingContext2D;
  rim: PhotoBrassRimSpec;
  candleFlick: number;
  flameLit: number;
  meltProgress: number;
  nightF: number;
}): void {
  const { ctx, rim, candleFlick, flameLit, meltProgress, nightF } = p;
  const strength = clamp01(candleFlick * flameLit);
  if (strength <= 0.02) return;

  // Proximity boost: as the flame melts closer to the brass, metal highlights brighten subtly
  const prox = 0.86 + 0.34 * meltProgress;
  const nightBoost = 1 + nightF * 0.35;
  const warmSprite = getWarmAmbientSprite();

  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  // 1. Top bobeche flange warm metallic catch-light along upper/front beveled lip
  const flangeAlpha = clamp01(0.42 * strength * prox * nightBoost);
  ctx.strokeStyle = `rgba(255, 210, 122, ${flangeAlpha.toFixed(3)})`;
  ctx.lineWidth = Math.max(1.1, rim.flangeRX * 0.065);
  ctx.beginPath();
  ctx.ellipse(
    rim.flangeX,
    rim.flangeY + rim.flangeRY * 0.06,
    rim.flangeRX * 0.94,
    rim.flangeRY * 0.86,
    0,
    Math.PI * 0.06,
    Math.PI * 0.94
  );
  ctx.stroke();

  // Warm soft glow pooling on the bobeche dish surface
  const dishR = rim.flangeRX * 1.45;
  ctx.globalAlpha = clamp01(0.32 * strength * prox * nightBoost);
  ctx.drawImage(
    warmSprite,
    rim.flangeX - dishR,
    rim.flangeY - dishR * 0.62,
    dishR * 2,
    dishR * 1.24
  );

  // 2. Turned brass neck ring specular glint
  ctx.globalAlpha = clamp01(0.34 * strength * prox);
  const neckW = rim.flangeRX * 0.56;
  const neckGrad = ctx.createLinearGradient(
    rim.neckX - neckW,
    rim.neckY,
    rim.neckX + neckW,
    rim.neckY
  );
  neckGrad.addColorStop(0, 'rgba(255, 194, 96, 0)');
  neckGrad.addColorStop(0.38, 'rgba(255, 224, 146, 0.72)');
  neckGrad.addColorStop(0.75, 'rgba(255, 178, 76, 0.34)');
  neckGrad.addColorStop(1, 'rgba(255, 160, 52, 0)');
  ctx.strokeStyle = neckGrad;
  ctx.lineWidth = Math.max(1.2, rim.flangeRX * 0.08);
  ctx.beginPath();
  ctx.moveTo(rim.neckX - neckW, rim.neckY);
  ctx.quadraticCurveTo(rim.neckX, rim.neckY + rim.flangeRY * 0.24, rim.neckX + neckW, rim.neckY);
  ctx.stroke();

  // 3. Mid turned belly bulge catching warm upper-rim highlight
  const bulgeR = rim.flangeRX * 0.92;
  ctx.globalAlpha = clamp01(0.24 * strength * prox * nightBoost);
  ctx.drawImage(
    warmSprite,
    rim.bulgeX - bulgeR * 0.85,
    rim.bulgeY - bulgeR * 0.8,
    bulgeR * 1.7,
    bulgeR * 1.5
  );

  // 4. Lower wide brass saucer rim reflection
  ctx.globalAlpha = clamp01(0.28 * strength * nightBoost);
  ctx.strokeStyle = `rgba(255, 198, 102, ${(0.52 * strength).toFixed(3)})`;
  ctx.lineWidth = Math.max(1.0, rim.saucerRX * 0.032);
  ctx.beginPath();
  ctx.ellipse(
    rim.saucerX,
    rim.saucerY,
    rim.saucerRX * 0.94,
    rim.saucerRY * 0.92,
    0,
    Math.PI * 0.08,
    Math.PI * 0.88
  );
  ctx.stroke();

  ctx.restore();
}

/**
 * Shared photorealistic 3-layer flame + curved ember-tipped wick renderer.
 * Draws flame upright against gravity (`-parentTiltRad * 0.82`) while anchored
 * precisely to the center of the molten wax crater.
 */
function drawCurvedWickAndThreeLayerFlame(p: {
  ctx: CanvasRenderingContext2D;
  originX: number;
  originY: number;
  candleW: number;
  parentTiltRad: number;
  rem: number;
  flameLit: number;
  emberGlow: number;
  smokeAge: number;
  isCalmPaused: boolean;
  swayNorm: number;
  windTime: number;
}): { localFlameX: number; localFlameY: number } {
  const {
    ctx,
    originX,
    originY,
    candleW,
    parentTiltRad,
    rem,
    flameLit,
    emberGlow,
    smokeAge,
    isCalmPaused,
    swayNorm,
    windTime,
  } = p;

  const litF = clamp01(flameLit);
  const stubScale = 0.82 + 0.18 * rem;
  const wickH = Math.max(4.0, candleW * 0.34) * (0.85 + 0.15 * stubScale);
  const wickCurveX = candleW * 0.055;
  const wickTipX = originX + wickCurveX;
  const wickTipY = originY - wickH;

  // 1. Gently curved charred braided cotton wick emerging from molten pool center
  const wickGrad = ctx.createLinearGradient(originX, originY, wickTipX, wickTipY);
  wickGrad.addColorStop(0.0, '#160f0a');
  wickGrad.addColorStop(0.68, '#281b12');
  wickGrad.addColorStop(0.88, litF > 0.05 ? '#8c3412' : '#2e221b');
  wickGrad.addColorStop(1.0, litF > 0.05 ? '#ff7c24' : '#3a2b22');

  ctx.strokeStyle = wickGrad;
  ctx.lineWidth = Math.max(1.05, candleW * 0.056);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(originX, originY + Math.max(0.8, candleW * 0.03));
  ctx.quadraticCurveTo(
    originX - candleW * 0.035,
    originY - wickH * 0.56,
    wickTipX,
    wickTipY
  );
  ctx.stroke();

  // Glowing orange-red incandescent ember tip at wick crown
  const tipGlow = clamp01(Math.max(litF * 0.96, emberGlow * 0.9));
  if (tipGlow > 0.03) {
    ctx.fillStyle = `rgba(255, ${Math.round(92 + tipGlow * 76)}, 28, ${tipGlow.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(wickTipX, wickTipY, Math.max(0.9, candleW * 0.052), 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Three-Layer Organic Flame (gravity-aligned, gently breathing & swaying)
  const relaxF = readAudioReactivity().relaxFactor;
  const relaxSteady = 1 - relaxF * 0.32;
  const sizeScale = (isCalmPaused ? 0.8 : 1.0) * (0.28 + 0.72 * litF);
  const breath =
    1 +
    (0.05 * Math.sin(windTime * (isCalmPaused ? 3.4 : 6.4)) +
      0.028 * Math.sin(windTime * 11.8 + 0.7)) *
      relaxSteady;
  const flameH = Math.max(11, candleW * 1.48) * sizeScale * stubScale * breath;
  const flameW = Math.max(3.4, candleW * 0.39) * sizeScale * stubScale;
  const swayPx = swayNorm * candleW * (isCalmPaused ? 0.08 : 0.17) * relaxSteady;

  // Flame rises vertically against gravity even when candlestick leans slightly in wide-angle lens
  const counterTilt = -parentTiltRad * 0.82;
  const flameBaseY = wickTipY + Math.max(1.1, wickH * 0.24);
  const flameMidDist = flameH * 0.46;

  if (litF > 0.02 && flameH > 1.5) {
    ctx.save();
    ctx.translate(wickTipX, flameBaseY);
    ctx.rotate(counterTilt);
    ctx.globalAlpha = litF;

    const traceFlameDrop = (w: number, h: number, sx: number, baseYOffset = 0) => {
      const by = baseYOffset;
      const ty = by - h;
      ctx.beginPath();
      ctx.moveTo(0, by);
      ctx.bezierCurveTo(-w * 1.18, by - h * 0.22, sx * 0.52 - w * 0.64, by - h * 0.68, sx, ty);
      ctx.bezierCurveTo(sx * 0.52 + w * 0.64, by - h * 0.68, w * 1.18, by - h * 0.22, 0, by);
      ctx.closePath();
    };

    // Layer 3 (Outer): Soft warm orange-amber halo veil swaying gracefully
    const outerGrad = ctx.createRadialGradient(
      swayPx * 0.32,
      -flameH * 0.44,
      flameW * 0.08,
      swayPx * 0.28,
      -flameH * 0.44,
      flameH * 0.86
    );
    outerGrad.addColorStop(0.0, 'rgba(255, 206, 92, 0.86)');
    outerGrad.addColorStop(0.38, 'rgba(252, 138, 30, 0.58)');
    outerGrad.addColorStop(0.72, 'rgba(224, 82, 12, 0.22)');
    outerGrad.addColorStop(1.0, 'rgba(186, 48, 6, 0)');
    ctx.fillStyle = outerGrad;
    traceFlameDrop(flameW * 1.46, flameH * 1.16, swayPx * 1.12, flameW * 0.26);
    ctx.fill();

    // Layer 2 (Mid-body): Rich golden-amber teardrop body
    const midGrad = ctx.createLinearGradient(0, 0, swayPx, -flameH);
    midGrad.addColorStop(0.0, 'rgba(232, 118, 22, 0.45)');
    midGrad.addColorStop(0.18, 'rgba(255, 178, 50, 0.92)');
    midGrad.addColorStop(0.55, 'rgba(255, 232, 132, 0.96)');
    midGrad.addColorStop(0.86, 'rgba(255, 186, 60, 0.84)');
    midGrad.addColorStop(1.0, 'rgba(255, 130, 24, 0.16)');
    ctx.fillStyle = midGrad;
    traceFlameDrop(flameW, flameH, swayPx, 0);
    ctx.fill();

    // Layer 2b (Core): Incandescent bright white-yellow inner core
    const coreGrad = ctx.createLinearGradient(0, -flameH * 0.1, swayPx * 0.55, -flameH * 0.72);
    coreGrad.addColorStop(0.0, 'rgba(255, 250, 220, 0.92)');
    coreGrad.addColorStop(0.45, 'rgba(255, 255, 244, 0.99)');
    coreGrad.addColorStop(0.84, 'rgba(255, 242, 182, 0.78)');
    coreGrad.addColorStop(1.0, 'rgba(255, 214, 112, 0)');
    ctx.fillStyle = coreGrad;
    traceFlameDrop(flameW * 0.5, flameH * 0.62, swayPx * 0.52, -flameH * 0.11);
    ctx.fill();

    // Layer 1 (Base): Delicate translucent sapphire-blue oxygen combustion zone at wick collar
    const blueGrad = ctx.createRadialGradient(
      0,
      -flameH * 0.05,
      0.3,
      0,
      -flameH * 0.07,
      flameW * 0.68
    );
    blueGrad.addColorStop(0.0, 'rgba(110, 168, 255, 0.52)');
    blueGrad.addColorStop(0.52, 'rgba(62, 112, 228, 0.34)');
    blueGrad.addColorStop(1.0, 'rgba(32, 62, 152, 0)');
    ctx.fillStyle = blueGrad;
    ctx.beginPath();
    ctx.ellipse(0, -flameH * 0.06, flameW * 0.54, flameH * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // Optional gentle curling smoke wisp right after extinguish
  if (smokeAge >= 0 && smokeAge < 5.0) {
    const progress = smokeAge / 5.0;
    const alpha = clamp01(smokeAge / 0.25) * (1 - clamp01((progress - 0.35) / 0.65));
    if (alpha > 0.01) {
      ctx.save();
      ctx.translate(wickTipX, wickTipY);
      ctx.rotate(counterTilt);
      ctx.lineCap = 'round';
      const totalRise = Math.min(candleW * 4.5, smokeAge * candleW * 1.6);
      for (let i = 0; i < 14; i++) {
        const u0 = i / 14;
        const u1 = (i + 1) / 14;
        const x0 = Math.sin(u0 * 6 - smokeAge * 2.2) * candleW * (0.08 + u0 * 0.45);
        const x1 = Math.sin(u1 * 6 - smokeAge * 2.2) * candleW * (0.08 + u1 * 0.45);
        ctx.strokeStyle = `rgba(228, 228, 222, ${(alpha * Math.sin(u0 * Math.PI) * 0.35).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.8, candleW * (0.04 + u0 * 0.14));
        ctx.beginPath();
        ctx.moveTo(x0, -u0 * totalRise);
        ctx.lineTo(x1, -u1 * totalRise);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Compute flame center in parent candle-local coordinates
  const sinC = Math.sin(counterTilt);
  const cosC = Math.cos(counterTilt);
  const localFlameX = wickTipX + (swayPx * 0.34 * cosC + flameMidDist * sinC);
  const localFlameY = flameBaseY + (swayPx * 0.34 * sinC - flameMidDist * cosC);

  return { localFlameX, localFlameY };
}

/**
 * ============================================================================
 * UNIFIED PHOTO-SEATED MELTING BEESWAX CANDLE RENDERER
 * Used by BOTH Dergâh 1st-Person (`/rahle-bg.jpg`) & Dergâh 3rd-Person (`/dergah-3d-bg.jpg`)!
 * ============================================================================
 */
export function drawPhotoSeatedBeeswaxCandle(p: PhotoSeatedCandleParams): PhotoSeatedCandleResult {
  const {
    ctx,
    socketX,
    socketY,
    candleW,
    socketRX,
    socketRY,
    flangeRX,
    flangeRY,
    tiltRad,
    maxCandleH,
    minHeightFrac = 0.14,
    remainingRatio,
    flameLit,
    emberGlow,
    smokeAge = -1,
    isCalmPaused,
    candleFlick,
    swayNorm,
    windTime,
    nightF,
    brassRim,
  } = p;

  const rem = clamp01(remainingRatio);
  const meltProgress = 1 - rem;
  const minCandleH = Math.max(candleW * 0.52, maxCandleH * minHeightFrac);
  const candleH = lerp(minCandleH, maxCandleH, rem);

  const halfW = candleW * 0.5;
  const topRy = Math.max(1.8, candleW * 0.145);
  // Base curves gently downward into the elliptical brass socket cavity
  const seatCurveRy = Math.max(1.6, socketRY * 0.92);
  // Top height moves strictly downward from topY = -candleH; base stays 100% locked at y = 0!
  const topY = -candleH;
  const litF = clamp01(flameLit);
  // Environmental light matching: warm dim beeswax harmonized with stone cell & dark brass
  const envLight = 1 - nightF * 0.24;
  const warmBoost = clamp01(candleFlick * litF);

  ctx.save();
  ctx.translate(socketX, socketY);
  ctx.rotate(tiltRad);

  // =========================================================================
  // 1. BURY EXPOSED EMPTY METAL SOCKET HOLE & SEAT WAX INTO THE BRASS CAVITY
  // =========================================================================
  // Dark interior cup fill eliminates any stray exposed grey/silver inner socket ring
  ctx.fillStyle = 'rgba(12, 8, 4, 0.92)';
  ctx.beginPath();
  ctx.ellipse(0, 0, Math.max(halfW * 1.06, socketRX * 1.06), socketRY * 1.12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Warm melted beeswax collar & pooling puddle fused onto the brass bobeche flange
  // Starts subtle (candle melted into socket) and grows organically across the tray as time elapses!
  {
    const poolGrow = clamp01(0.18 + meltProgress * 0.82);
    const poolRX = lerp(halfW * 1.12, flangeRX * 0.88, Math.pow(poolGrow, 0.85));
    const poolRY = lerp(seatCurveRy * 1.08, flangeRY * 0.78, Math.pow(poolGrow, 0.85));

    // Soft dark contact occlusion beneath the melted wax puddle on the brass surface
    ctx.fillStyle = 'rgba(10, 6, 3, 0.46)';
    ctx.beginPath();
    ctx.ellipse(
      flangeRX * 0.03,
      seatCurveRy * 0.42,
      poolRX * 1.08,
      poolRY * 1.06,
      0.04,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Organic lobed beeswax puddle melted across the brass bobeche
    const pR = Math.round((176 + warmBoost * 42) * envLight);
    const pG = Math.round((148 + warmBoost * 34) * envLight);
    const pB = Math.round((96 + warmBoost * 16) * envLight);
    const puddleGrad = ctx.createRadialGradient(
      -poolRX * 0.14,
      seatCurveRy * 0.14,
      halfW * 0.2,
      0,
      seatCurveRy * 0.26,
      poolRX * 1.12
    );
    puddleGrad.addColorStop(0.0, `rgba(${Math.min(255, pR + 24)}, ${Math.min(255, pG + 20)}, ${Math.min(255, pB + 12)}, 0.94)`);
    puddleGrad.addColorStop(0.62, `rgba(${pR}, ${pG}, ${pB}, 0.90)`);
    puddleGrad.addColorStop(1.0, `rgba(${Math.round(pR * 0.62)}, ${Math.round(pG * 0.58)}, ${Math.round(pB * 0.50)}, 0.78)`);

    ctx.fillStyle = puddleGrad;
    ctx.beginPath();
    ctx.ellipse(0, seatCurveRy * 0.26, poolRX, poolRY, 0.03, 0, Math.PI * 2);
    ctx.fill();

    // Secondary organic wax spillover lobe growing on left/front-right as drips reach the tray
    if (meltProgress > 0.28) {
      const lobeT = clamp01((meltProgress - 0.28) / 0.65);
      ctx.beginPath();
      ctx.ellipse(
        -poolRX * 0.44,
        seatCurveRy * 0.34,
        poolRX * 0.38 * lobeT,
        poolRY * 0.46 * lobeT,
        -0.16,
        0,
        Math.PI * 2
      );
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(
        poolRX * 0.48,
        seatCurveRy * 0.28,
        poolRX * 0.34 * lobeT,
        poolRY * 0.42 * lobeT,
        0.18,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // Subtle warm specular sheen on the pooled melted wax catching candlelight
    if (warmBoost > 0.05) {
      ctx.strokeStyle = `rgba(255, 228, 162, ${(0.34 * warmBoost).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.8, candleW * 0.035);
      ctx.beginPath();
      ctx.ellipse(
        -poolRX * 0.06,
        seatCurveRy * 0.22,
        poolRX * 0.78,
        poolRY * 0.68,
        0,
        Math.PI * 0.14,
        Math.PI * 0.86
      );
      ctx.stroke();
    }
  }

  // =========================================================================
  // 2. SCULPTED ORGANIC BEESWAX BODY (CURVED SEATED BASE + WAVED MELTED RIM)
  // =========================================================================
  const rimWaveAmp = Math.min(candleH * 0.12, Math.max(1.0, topRy * (0.48 + 0.42 * meltProgress)));
  const leftRimY = topY - rimWaveAmp * 0.22;
  const rightRimY = topY + rimWaveAmp * 0.16;
  const midFrontDipY = topY + rimWaveAmp * 0.58;
  // Subtle hand-dipped organic wall contour (barely wider near bottom melt collar)
  const baseFlare = halfW * (1.03 + 0.025 * meltProgress);
  const wobbleL = halfW * 0.022;
  const wobbleR = halfW * 0.02;

  const traceCandleBody = () => {
    ctx.beginPath();
    // Start top-left scalloped rim -> organic left wall curving down into brass socket
    ctx.moveTo(-halfW, leftRimY);
    ctx.bezierCurveTo(
      -halfW - wobbleL,
      lerp(leftRimY, 0, 0.34),
      -halfW + wobbleL * 0.6,
      lerp(leftRimY, 0, 0.68),
      -baseFlare,
      seatCurveRy * 0.18
    );
    // Curved seated bottom tucked INTO the elliptical brass socket cup (never a flat rectangle!)
    ctx.ellipse(0, seatCurveRy * 0.18, baseFlare, seatCurveRy * 0.88, 0, Math.PI, 0, true);
    // Organic right wall rising smoothly up to scalloped top-right rim
    ctx.bezierCurveTo(
      halfW - wobbleR * 0.5,
      lerp(0, rightRimY, 0.32),
      halfW + wobbleR,
      lerp(0, rightRimY, 0.66),
      halfW,
      rightRimY
    );
    // Gently scalloped melted upper outer crest
    ctx.bezierCurveTo(
      halfW * 0.48,
      topY - topRy * 0.65,
      -halfW * 0.48,
      topY - topRy * 0.72,
      -halfW,
      leftRimY
    );
    ctx.closePath();
  };

  // Aged unbleached beeswax cylindrical shading (left-front lit by hearth/candle, right-edge moody shadow)
  const wR = Math.round(212 * envLight);
  const wG = Math.round(186 * envLight);
  const wB = Math.round(132 * envLight);
  const bodyGrad = ctx.createLinearGradient(-baseFlare, topY, baseFlare, topY);
  bodyGrad.addColorStop(0.0, `rgb(${Math.round(wR * 0.58)}, ${Math.round(wG * 0.52)}, ${Math.round(wB * 0.44)})`);
  bodyGrad.addColorStop(0.18, `rgb(${Math.round(wR * 0.88)}, ${Math.round(wG * 0.84)}, ${Math.round(wB * 0.76)})`);
  bodyGrad.addColorStop(0.42, `rgb(${Math.min(255, Math.round(wR * 1.03))}, ${Math.min(255, Math.round(wG * 1.0))}, ${Math.min(255, Math.round(wB * 0.94))})`);
  bodyGrad.addColorStop(0.74, `rgb(${Math.round(wR * 0.76)}, ${Math.round(wG * 0.71)}, ${Math.round(wB * 0.62)})`);
  bodyGrad.addColorStop(1.0, `rgb(${Math.round(wR * 0.42)}, ${Math.round(wG * 0.37)}, ${Math.round(wB * 0.31)})`);

  traceCandleBody();
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Clip interior detail layers strictly inside the beeswax silhouette
  ctx.save();
  traceCandleBody();
  ctx.clip();

  // 2a. Organic Beeswax Micro-Grain Texture (cached offscreen canvas -> 60 FPS!)
  const grainCanvas = getBeeswaxGrainCanvas();
  ctx.save();
  ctx.globalAlpha = 0.72;
  ctx.drawImage(
    grainCanvas,
    -baseFlare - 2,
    topY - topRy - 2,
    baseFlare * 2 + 4,
    candleH + topRy + seatCurveRy * 2 + 4
  );
  ctx.restore();

  // 2b. Vertical Ambient Light Falloff: top receives flame warmth, lower half integrates into room shadow
  const vertShade = ctx.createLinearGradient(0, topY, 0, seatCurveRy * 1.2);
  vertShade.addColorStop(0.0, 'rgba(28, 18, 8, 0)');
  vertShade.addColorStop(0.42, 'rgba(26, 16, 7, 0.14)');
  vertShade.addColorStop(0.82, 'rgba(18, 11, 5, 0.38)');
  vertShade.addColorStop(1.0, 'rgba(10, 6, 3, 0.66)');
  ctx.fillStyle = vertShade;
  ctx.fillRect(-baseFlare - 2, topY - topRy - 4, baseFlare * 2 + 4, candleH + topRy + seatCurveRy * 3 + 6);

  // 2c. SUBSURFACE SCATTERING (Top 18–26% translucent warm honey-amber internal glow!)
  if (warmBoost > 0.02) {
    const sssDepth = Math.min(candleH * 0.72, Math.max(candleW * 1.15, candleH * 0.28));
    // Vertical internal honey-amber transmission gradient
    const sssGrad = ctx.createLinearGradient(0, topY - topRy * 0.6, 0, topY + sssDepth);
    sssGrad.addColorStop(0.0, `rgba(255, 224, 128, ${(0.84 * warmBoost).toFixed(3)})`);
    sssGrad.addColorStop(0.28, `rgba(252, 174, 58, ${(0.56 * warmBoost).toFixed(3)})`);
    sssGrad.addColorStop(0.64, `rgba(222, 112, 26, ${(0.24 * warmBoost).toFixed(3)})`);
    sssGrad.addColorStop(1.0, 'rgba(182, 74, 14, 0)');
    ctx.fillStyle = sssGrad;
    ctx.fillRect(-baseFlare - 2, topY - topRy - 2, baseFlare * 2 + 4, sssDepth + topRy + 4);

    // Focused internal radial subsurface bloom right below the molten wax crater
    const coreSssR = Math.max(candleW * 0.85, sssDepth * 0.72);
    const coreSss = ctx.createRadialGradient(
      0,
      topY + topRy * 0.6,
      candleW * 0.08,
      0,
      topY + topRy * 1.1,
      coreSssR
    );
    coreSss.addColorStop(0.0, `rgba(255, 238, 168, ${(0.52 * warmBoost).toFixed(3)})`);
    coreSss.addColorStop(0.5, `rgba(255, 166, 52, ${(0.28 * warmBoost).toFixed(3)})`);
    coreSss.addColorStop(1.0, 'rgba(216, 98, 20, 0)');
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = coreSss;
    ctx.fillRect(-baseFlare - 2, topY - topRy, baseFlare * 2 + 4, coreSssR * 1.4);
    ctx.restore();
  }

  // 2d. VOLUMETRIC ORGANIC MELTING BEESWAX DRIPS (lengthen & thicken smoothly as meltProgress grows!)
  // Contained strictly inside the clipped candle body; drips reaching the base seamlessly feed the brass pool.
  {
    const dripSpecs = [
      { u: -0.66, startAt: 0.05, reachBaseAt: 0.76, maxFrac: 0.92, baseW: 0.16, bend: -0.04 },
      { u: -0.22, startAt: 0.14, reachBaseAt: 0.88, maxFrac: 0.68, baseW: 0.15, bend: 0.03 },
      { u: 0.24, startAt: 0.08, reachBaseAt: 0.72, maxFrac: 0.96, baseW: 0.17, bend: -0.025 },
      { u: 0.64, startAt: 0.24, reachBaseAt: 0.94, maxFrac: 0.62, baseW: 0.14, bend: 0.035 },
      { u: -0.44, startAt: 0.36, reachBaseAt: 0.96, maxFrac: 0.78, baseW: 0.13, bend: 0.02 },
    ];

    for (const d of dripSpecs) {
      const growT = clamp01((meltProgress - d.startAt) / (d.reachBaseAt - d.startAt));
      // Even at 100% full candle, show tiny natural pre-melted rim beads on the first two drips
      const effectiveT = d.startAt < 0.1 ? Math.max(0.14, growT) : growT;
      if (effectiveT <= 0.02 || candleH < candleW * 0.45) continue;

      const startX = d.u * halfW;
      const startY = topY + topRy * 0.28 + Math.abs(d.u) * rimWaveAmp * 0.15;
      const availableLen = seatCurveRy * 0.9 - startY;
      const rawLen = maxCandleH * d.maxFrac * Math.pow(effectiveT, 0.88);
      const len = Math.min(availableLen, rawLen);
      if (len < 2.2) continue;

      const endY = startY + len;
      const endX = startX + d.bend * candleW * Math.sin(effectiveT * Math.PI * 0.7);
      const midY = lerp(startY, endY, 0.54);
      const midX = lerp(startX, endX, 0.5) + d.bend * candleW * 0.55;
      // Drip thickens gently as it solidifies over time
      const halfDripW = Math.max(0.85, candleW * d.baseW * (0.42 + 0.22 * effectiveT));
      const bulbR = halfDripW * 1.24;
      const reachedPool = rawLen >= availableLen * 0.96;

      // Soft cast shadow on shaded side of drip (gives real 3D raised thickness!)
      ctx.fillStyle = 'rgba(34, 20, 8, 0.28)';
      ctx.beginPath();
      ctx.moveTo(startX - halfDripW * 0.85 + 0.9, startY);
      ctx.quadraticCurveTo(midX - halfDripW * 0.65 + 1.0, midY, endX - bulbR * 0.78 + 1.0, endY - bulbR * 0.4);
      ctx.arc(endX + 1.0, endY - bulbR * 0.1, bulbR * 0.96, Math.PI, 0, true);
      ctx.quadraticCurveTo(midX + halfDripW * 0.78 + 1.0, midY, startX + halfDripW * 0.92 + 0.9, startY);
      ctx.closePath();
      ctx.fill();

      // Volumetric cream-honey wax rivulet with warm top subsurface transmission
      const sideShade = 1 - Math.max(0, d.u) * 0.26;
      const dripGrad = ctx.createLinearGradient(startX, startY, endX, endY);
      dripGrad.addColorStop(
        0.0,
        `rgba(${Math.min(255, Math.round((238 + warmBoost * 16) * envLight * sideShade))}, ${Math.min(255, Math.round((210 + warmBoost * 16) * envLight * sideShade))}, ${Math.min(255, Math.round((152 + warmBoost * 8) * envLight * sideShade))}, 0.95)`
      );
      dripGrad.addColorStop(
        0.55,
        `rgba(${Math.round(212 * envLight * sideShade)}, ${Math.round(186 * envLight * sideShade)}, ${Math.round(134 * envLight * sideShade)}, 0.92)`
      );
      dripGrad.addColorStop(
        1.0,
        `rgba(${Math.round(196 * envLight * sideShade)}, ${Math.round(168 * envLight * sideShade)}, ${Math.round(116 * envLight * sideShade)}, 0.94)`
      );

      ctx.fillStyle = dripGrad;
      ctx.beginPath();
      ctx.moveTo(startX - halfDripW * 1.05, startY);
      ctx.quadraticCurveTo(midX - halfDripW * 0.62, midY, endX - bulbR * 0.72, endY - bulbR * 0.42);
      if (reachedPool) {
        // Flare smoothly into the bottom brass wax collar instead of abruptly stopping
        ctx.quadraticCurveTo(endX - bulbR * 1.15, endY + 0.4, endX, endY + 0.6);
        ctx.quadraticCurveTo(endX + bulbR * 1.15, endY + 0.4, endX + bulbR * 0.72, endY - bulbR * 0.42);
      } else {
        // Rounded bulbous solidified teardrop tip
        ctx.arc(endX, endY - bulbR * 0.2, bulbR * 0.92, Math.PI, 0, true);
      }
      ctx.quadraticCurveTo(midX + halfDripW * 0.68, midY, startX + halfDripW * 1.05, startY);
      ctx.closePath();
      ctx.fill();

      // Delicate bright specular highlight on the lit left/upper cheek of the rounded wax tip
      if (!reachedPool) {
        ctx.fillStyle = `rgba(255, 246, 214, ${(0.34 + 0.28 * warmBoost).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(
          endX - bulbR * 0.26,
          endY - bulbR * 0.36,
          bulbR * 0.28,
          bulbR * 0.42,
          -0.24,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }
  }

  // 2e. Soft Inner-Edge Rim Softening (prevents razor-sharp vector sticker cutout against photo!)
  ctx.strokeStyle = 'rgba(18, 12, 6, 0.34)';
  ctx.lineWidth = Math.max(1.0, candleW * 0.045);
  traceCandleBody();
  ctx.stroke();

  ctx.restore(); // end body clip

  // =========================================================================
  // 3. CONTACT AMBIENT OCCLUSION + FRONT BRASS SOCKET LIP OVERLAP
  //    (Physically sinks & locks the candle base INTO the candlestick cup!)
  // =========================================================================
  // Tight, dark soft contact shadow hugging the lower curved wax-to-brass seam
  ctx.strokeStyle = 'rgba(10, 6, 3, 0.74)';
  ctx.lineWidth = Math.max(1.4, seatCurveRy * 0.56);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(0, seatCurveRy * 0.26, baseFlare * 1.02, seatCurveRy * 0.92, 0, Math.PI * 0.06, Math.PI * 0.94);
  ctx.stroke();

  // Subtle front antique-brass socket rim lip overlapping the very bottom of the wax base
  const lipGrad = ctx.createLinearGradient(-socketRX * 1.08, 0, socketRX * 1.08, 0);
  lipGrad.addColorStop(0.0, 'rgba(56, 40, 18, 0.85)');
  lipGrad.addColorStop(0.32, `rgba(${Math.round((138 + warmBoost * 46) * envLight)}, ${Math.round((106 + warmBoost * 32) * envLight)}, ${Math.round((52 + warmBoost * 12) * envLight)}, 0.86)`);
  lipGrad.addColorStop(0.68, `rgba(${Math.round((104 + warmBoost * 34) * envLight)}, ${Math.round((78 + warmBoost * 24) * envLight)}, ${Math.round((38 + warmBoost * 10) * envLight)}, 0.86)`);
  lipGrad.addColorStop(1.0, 'rgba(42, 30, 14, 0.88)');

  ctx.strokeStyle = lipGrad;
  ctx.lineWidth = Math.max(1.2, seatCurveRy * 0.42);
  ctx.beginPath();
  ctx.ellipse(
    0,
    seatCurveRy * 0.44,
    Math.max(baseFlare * 1.04, socketRX * 1.04),
    seatCurveRy * 0.96,
    0,
    Math.PI * 0.05,
    Math.PI * 0.95
  );
  ctx.stroke();

  // =========================================================================
  // 4. ORGANIC CONCAVE MELTING CRATER & LUMINOUS LIQUID WAX POOL
  // =========================================================================
  const craterCY = topY + rimWaveAmp * 0.22;
  const craterRX = halfW * 0.96;
  const craterRY = topRy * 0.72;

  // Outer sculpted wax crown wall around the recessed melting dish
  const crownGrad = ctx.createLinearGradient(-craterRX, craterCY - craterRY, craterRX, craterCY + craterRY);
  crownGrad.addColorStop(0.0, `rgba(${Math.round(218 * envLight)}, ${Math.round(192 * envLight)}, ${Math.round(138 * envLight)}, 0.96)`);
  crownGrad.addColorStop(0.42, `rgba(${Math.min(255, Math.round((244 + warmBoost * 12) * envLight))}, ${Math.min(255, Math.round((218 + warmBoost * 14) * envLight))}, ${Math.min(255, Math.round((160 + warmBoost * 10) * envLight))}, 0.98)`);
  crownGrad.addColorStop(1.0, `rgba(${Math.round(138 * envLight)}, ${Math.round(112 * envLight)}, ${Math.round(72 * envLight)}, 0.96)`);

  ctx.fillStyle = crownGrad;
  ctx.beginPath();
  ctx.moveTo(-halfW, leftRimY);
  ctx.bezierCurveTo(-halfW * 0.55, topY - topRy * 0.78, halfW * 0.52, topY - topRy * 0.70, halfW, rightRimY);
  ctx.bezierCurveTo(halfW * 0.62, midFrontDipY + topRy * 0.35, -halfW * 0.58, midFrontDipY + topRy * 0.42, -halfW, leftRimY);
  ctx.closePath();
  ctx.fill();

  // Recessed concave molten beeswax crater pool (bright glowing amber-gold liquid at center!)
  const poolRX = halfW * 0.76;
  const poolRY = Math.max(1.2, craterRY * 0.68);
  const poolCY = craterCY + craterRY * 0.08;
  const poolGrad = ctx.createRadialGradient(0, poolCY, poolRX * 0.06, 0, poolCY, poolRX);
  if (warmBoost > 0.04) {
    poolGrad.addColorStop(0.0, `rgba(255, 236, 154, ${(0.88 + 0.12 * warmBoost).toFixed(3)})`);
    poolGrad.addColorStop(0.48, `rgba(248, 178, 66, ${(0.84 + 0.12 * warmBoost).toFixed(3)})`);
    poolGrad.addColorStop(0.84, `rgba(196, 122, 42, 0.88)`);
    poolGrad.addColorStop(1.0, `rgba(126, 78, 30, 0.82)`);
  } else {
    poolGrad.addColorStop(0.0, `rgba(${Math.round(158 * envLight)}, ${Math.round(136 * envLight)}, ${Math.round(96 * envLight)}, 0.94)`);
    poolGrad.addColorStop(1.0, `rgba(${Math.round(112 * envLight)}, ${Math.round(92 * envLight)}, ${Math.round(62 * envLight)}, 0.92)`);
  }

  ctx.fillStyle = poolGrad;
  ctx.beginPath();
  ctx.ellipse(0, poolCY, poolRX, poolRY, 0, 0, Math.PI * 2);
  ctx.fill();

  // Crisp luminous liquid meniscus highlight catching the flame overhead
  if (warmBoost > 0.04) {
    ctx.strokeStyle = `rgba(255, 246, 198, ${(0.56 * warmBoost).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.7, candleW * 0.032);
    ctx.beginPath();
    ctx.ellipse(0, poolCY, poolRX * 0.88, poolRY * 0.82, 0, Math.PI * 0.12, Math.PI * 0.88);
    ctx.stroke();
  }

  // =========================================================================
  // 5. CURVED EMBER-TIPPED WICK & 3-LAYER LIVING FLAME
  // =========================================================================
  const { localFlameX, localFlameY } = drawCurvedWickAndThreeLayerFlame({
    ctx,
    originX: 0,
    originY: poolCY,
    candleW,
    parentTiltRad: tiltRad,
    rem,
    flameLit: litF,
    emberGlow,
    smokeAge,
    isCalmPaused,
    swayNorm,
    windTime,
  });

  ctx.restore();

  // Transform flame & top crater coordinates back into screen space for dynamic wall & room light!
  const cosT = Math.cos(tiltRad);
  const sinT = Math.sin(tiltRad);
  const flameX = socketX + localFlameX * cosT - localFlameY * sinT;
  const flameY = socketY + localFlameX * sinT + localFlameY * cosT;
  const topX = socketX - topY * sinT;
  const topYScreen = socketY + topY * cosT;

  // Synchronized brass candlestick rim glints (bobeche lip, neck collar, mid bulge, saucer)
  if (brassRim && litF > 0.02) {
    drawPhotoBrassRimLight({
      ctx,
      rim: brassRim,
      candleFlick,
      flameLit: litF,
      meltProgress,
      nightF,
    });
  }

  return {
    flameX,
    flameY,
    topX,
    topY: topYScreen,
    stubFactor: clamp01(0.4 + rem * 0.6),
  };
}

/**
 * ============================================================================
 * STANDALONE ANTIQUE BRASS CANDLESTICK + MELTING BEESWAX CANDLE RENDERER
 * (Procedural fallback & non-photo scenes — shares identical wax, crater,
 *  subsurface scattering, volumetric drip & 3-layer flame craftsmanship!)
 * ============================================================================
 */
export function drawDergahBeeswaxCandle(p: CandleDrawParams): CandleLightOutput {
  const { ctx, baseX, baseY, dH, state, windTime, daylightFactor, fireplaceGlow } = p;
  const rem = clamp01(state.remainingRatio);
  const meltProgress = 1 - rem;
  const dl = 0.44 + daylightFactor * 0.56;

  const { intensity: candleGlow, sway, finalMomentScale } = sampleCandleFlicker(state, windTime);
  const roomBoost = 1 - fireplaceGlow * 0.28;
  const warmLit = clamp01(candleGlow * roomBoost + fireplaceGlow * 0.28);

  const saucerRX = Math.max(15, dH * 0.088);
  const saucerRY = Math.max(5.5, dH * 0.028);
  const candleW = Math.max(9.5, dH * 0.048);
  const maxCandleH = Math.max(44, dH * 0.225);
  const cupW = candleW * 1.38;
  const cupH = Math.max(5.5, dH * 0.026);
  const cupTopY = baseY - saucerRY * 1.15;

  ctx.save();

  // 1. Grounded contact shadow & warm surface reflection
  ctx.fillStyle = 'rgba(8, 5, 3, 0.62)';
  ctx.beginPath();
  ctx.ellipse(
    baseX + saucerRX * 0.05,
    baseY + saucerRY * 0.34,
    saucerRX * 1.16,
    saucerRY * 0.92,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  if (candleGlow > 0.02) {
    const warmSprite = getWarmAmbientSprite();
    const lidR = saucerRX * 3.4;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.42 * candleGlow * roomBoost;
    ctx.drawImage(warmSprite, baseX - lidR, baseY - lidR * 0.42, lidR * 2, lidR * 0.92);
    ctx.restore();
  }

  // 2. Antique matte-brass candlestick (pirinç şamdan)
  const bLit = dl + warmLit * 0.52;
  const brassDeep = `rgb(${Math.min(255, Math.round(74 * bLit))}, ${Math.min(255, Math.round(52 * bLit))}, ${Math.min(255, Math.round(22 * bLit))})`;
  const brassMid = `rgb(${Math.min(255, Math.round(138 * bLit))}, ${Math.min(255, Math.round(102 * bLit))}, ${Math.min(255, Math.round(44 * bLit))})`;
  const brassBright = `rgb(${Math.min(255, Math.round(204 * bLit))}, ${Math.min(255, Math.round(162 * bLit))}, ${Math.min(255, Math.round(80 * bLit))})`;

  // Curved brass finger ring handle
  ctx.strokeStyle = brassMid;
  ctx.lineWidth = Math.max(1.8, dH * 0.0085);
  ctx.beginPath();
  ctx.ellipse(
    baseX - saucerRX * 0.96,
    baseY - saucerRY * 0.48,
    saucerRX * 0.28,
    saucerRY * 0.92,
    -0.22,
    0,
    Math.PI * 2
  );
  ctx.stroke();

  // Outer brass dish body
  const saucerGrad = ctx.createLinearGradient(
    baseX - saucerRX,
    baseY - saucerRY,
    baseX + saucerRX,
    baseY + saucerRY
  );
  saucerGrad.addColorStop(0.0, brassDeep);
  saucerGrad.addColorStop(0.32, brassBright);
  saucerGrad.addColorStop(0.68, brassMid);
  saucerGrad.addColorStop(1.0, brassDeep);
  ctx.fillStyle = saucerGrad;
  ctx.beginPath();
  ctx.ellipse(baseX, baseY + saucerRY * 0.08, saucerRX, saucerRY, 0, 0, Math.PI * 2);
  ctx.fill();

  // Recessed inner saucer well
  const innerWellGrad = ctx.createRadialGradient(
    baseX,
    baseY - saucerRY * 0.15,
    saucerRX * 0.08,
    baseX,
    baseY - saucerRY * 0.05,
    saucerRX * 0.88
  );
  innerWellGrad.addColorStop(0.0, brassMid);
  innerWellGrad.addColorStop(0.65, brassDeep);
  innerWellGrad.addColorStop(
    1.0,
    `rgb(${Math.round(50 * bLit)}, ${Math.round(35 * bLit)}, ${Math.round(14 * bLit)})`
  );
  ctx.fillStyle = innerWellGrad;
  ctx.beginPath();
  ctx.ellipse(baseX, baseY - saucerRY * 0.08, saucerRX * 0.86, saucerRY * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();

  // Turned brass socket collar gripping the candle base
  const cupGrad = ctx.createLinearGradient(baseX - cupW * 0.5, cupTopY, baseX + cupW * 0.5, cupTopY);
  cupGrad.addColorStop(0.0, brassDeep);
  cupGrad.addColorStop(0.36, brassBright);
  cupGrad.addColorStop(0.75, brassMid);
  cupGrad.addColorStop(1.0, brassDeep);
  ctx.fillStyle = cupGrad;
  ctx.beginPath();
  ctx.roundRect(baseX - cupW * 0.5, cupTopY, cupW, cupH, 2.5);
  ctx.fill();

  // 3. Draw the unified seated melting beeswax candle centered inside the brass socket cup
  const seated = drawPhotoSeatedBeeswaxCandle({
    ctx,
    socketX: baseX,
    socketY: cupTopY + 1.2,
    candleW,
    socketRX: candleW * 0.54,
    socketRY: Math.max(1.8, candleW * 0.16),
    flangeRX: saucerRX * 0.74,
    flangeRY: saucerRY * 0.56,
    tiltRad: 0,
    maxCandleH,
    minHeightFrac: 0.14,
    remainingRatio: rem,
    flameLit: state.flameLit,
    emberGlow: state.emberGlow,
    smokeAge: state.smokeAge,
    isCalmPaused: false,
    candleFlick: Math.max(0.01, candleGlow),
    swayNorm: sway,
    windTime,
    nightF: 1 - daylightFactor,
  });

  // 4. Multi-layered soft breathing radial halo around flame (offscreen sprite -> 60 FPS!)
  if (state.flameLit > 0.02 && candleGlow > 0.015) {
    const haloSprite = getCandleHaloSprite();
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    const outerR = Math.max(70, dH * 0.58) * (0.94 + 0.06 * candleGlow) * roomBoost;
    ctx.globalAlpha = 0.5 * candleGlow * roomBoost;
    ctx.drawImage(haloSprite, seated.flameX - outerR, seated.flameY - outerR, outerR * 2, outerR * 2);

    const midR = Math.max(28, dH * 0.22) * (0.92 + 0.08 * candleGlow) * finalMomentScale;
    ctx.globalAlpha = 0.64 * candleGlow;
    ctx.drawImage(haloSprite, seated.flameX - midR, seated.flameY - midR, midR * 2, midR * 2);
    ctx.restore();
  }

  // Brass dish specular rim highlight synchronized to flame flicker
  ctx.strokeStyle = `rgba(255, 220, 138, ${(0.24 + warmLit * (0.38 + 0.14 * meltProgress)).toFixed(3)})`;
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.ellipse(
    baseX,
    baseY - saucerRY * 0.06,
    saucerRX * 0.96,
    saucerRY * 0.86,
    0,
    Math.PI * 0.08,
    Math.PI * 0.92
  );
  ctx.stroke();

  ctx.restore();

  return {
    flameX: seated.flameX,
    flameY: seated.flameY,
    candleGlow,
  };
}

/**
 * Casts soft warm golden candle bounce light onto the nearby stone wall & across
 * the dervish's face, hands, and open Risale book pages using cached radial sprites (60 FPS!).
 */
export function drawCandleRoomBounceLight(
  ctx: CanvasRenderingContext2D,
  flameX: number,
  flameY: number,
  targetX: number,
  targetY: number,
  dH: number,
  candleGlow: number,
  fireplaceGlow: number
): void {
  if (candleGlow <= 0.02) return;
  const sprite = getWarmAmbientSprite();
  const strength = candleGlow * (1 - fireplaceGlow * 0.38);

  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  const wallR = Math.max(95, dH * 0.85);
  ctx.globalAlpha = 0.42 * strength;
  ctx.drawImage(sprite, flameX - wallR * 0.72, flameY - wallR * 0.92, wallR * 1.65, wallR * 1.65);

  const dervR = Math.max(80, dH * 0.62);
  ctx.globalAlpha = 0.24 * strength;
  ctx.drawImage(sprite, targetX - dervR * 0.68, targetY - dervR * 0.95, dervR * 1.5, dervR * 1.25);

  ctx.restore();
}
