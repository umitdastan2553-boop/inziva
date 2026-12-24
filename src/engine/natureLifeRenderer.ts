// ============================================================================
// SHARED ORGANIC NATURE LIFE RENDERER (GPU-FRIENDLY, ZERO ctx.filter = 'blur')
// Timer-independent, calm, realistic living nature layers across all Menzil scenes:
// - Ultra-slow drifting upper-sky clouds & gentle sunlight brightness breath
// - Distant horizon-fading gliding birds (smoothly shrink & dissolve to opacity 0)
// - Realistic Perching Bird state machine (approach -> land -> fold wings -> head turns/tail bob -> takeoff & fade)
// - Ağaç Gölgesi meadow butterfly + strictly 4 slow sunlit pollen motes
// - Çöl İnzivası wind-synced fine sand drift wisps, campfire smoke curl & rare high soaring desert bird
// ============================================================================

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(0.0001, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function cubicBezier(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Cached offscreen sprites (zero per-frame allocations, zero ctx.filter)
let cachedCloudSpriteWarm: HTMLCanvasElement | null = null;
let cachedCloudSpriteCool: HTMLCanvasElement | null = null;
let cachedCloudSpriteNight: HTMLCanvasElement | null = null;
let cachedPollenSprite: HTMLCanvasElement | null = null;
let cachedSandWispSprite: HTMLCanvasElement | null = null;
let cachedSmokePuffSprite: HTMLCanvasElement | null = null;

function makeCloudSprite(r: number, g: number, b: number, peakAlpha: number): HTMLCanvasElement {
  const w = 320;
  const h = 112;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) {
    // Soft multi-lobe natural cloud silhouette (layered radial gradients, zero hard edges)
    const lobes = [
      { cx: 0.50, cy: 0.54, rx: 0.40, ry: 0.34, a: peakAlpha },
      { cx: 0.30, cy: 0.60, rx: 0.28, ry: 0.26, a: peakAlpha * 0.78 },
      { cx: 0.71, cy: 0.58, rx: 0.27, ry: 0.25, a: peakAlpha * 0.74 },
      { cx: 0.42, cy: 0.42, rx: 0.24, ry: 0.24, a: peakAlpha * 0.66 },
      { cx: 0.60, cy: 0.45, rx: 0.22, ry: 0.22, a: peakAlpha * 0.58 },
    ];
    for (const lb of lobes) {
      ctx.save();
      ctx.translate(lb.cx * w, lb.cy * h);
      ctx.scale(1, lb.ry / lb.rx);
      const rad = lb.rx * w;
      const grad = ctx.createRadialGradient(0, 0, rad * 0.08, 0, 0, rad);
      grad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, ${lb.a.toFixed(3)})`);
      grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(lb.a * 0.56).toFixed(3)})`);
      grad.addColorStop(0.78, `rgba(${r}, ${g}, ${b}, ${(lb.a * 0.16).toFixed(3)})`);
      grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  return c;
}

function getCloudSprite(kind: 'warm' | 'cool' | 'night'): HTMLCanvasElement {
  if (kind === 'warm') {
    if (!cachedCloudSpriteWarm) cachedCloudSpriteWarm = makeCloudSprite(248, 232, 206, 0.38);
    return cachedCloudSpriteWarm;
  }
  if (kind === 'night') {
    if (!cachedCloudSpriteNight) cachedCloudSpriteNight = makeCloudSprite(142, 162, 198, 0.22);
    return cachedCloudSpriteNight;
  }
  if (!cachedCloudSpriteCool) cachedCloudSpriteCool = makeCloudSprite(234, 240, 246, 0.34);
  return cachedCloudSpriteCool;
}

function getPollenSprite(): HTMLCanvasElement {
  if (!cachedPollenSprite) {
    const s = 32;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const g = c.getContext('2d');
    if (g) {
      const h = s * 0.5;
      const grad = g.createRadialGradient(h, h, 0.4, h, h, h);
      grad.addColorStop(0.0, 'rgba(255, 248, 214, 0.92)');
      grad.addColorStop(0.36, 'rgba(246, 224, 152, 0.46)');
      grad.addColorStop(0.76, 'rgba(232, 198, 114, 0.10)');
      grad.addColorStop(1.0, 'rgba(220, 184, 96, 0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    }
    cachedPollenSprite = c;
  }
  return cachedPollenSprite;
}

function getSandWispSprite(): HTMLCanvasElement {
  if (!cachedSandWispSprite) {
    const w = 256;
    const h = 40;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (g) {
      g.save();
      g.translate(w * 0.5, h * 0.5);
      g.scale(1, h / w);
      const rad = w * 0.5;
      const grad = g.createRadialGradient(0, 0, 3, 0, 0, rad);
      grad.addColorStop(0.0, 'rgba(244, 206, 138, 0.42)');
      grad.addColorStop(0.45, 'rgba(230, 186, 118, 0.21)');
      grad.addColorStop(0.80, 'rgba(214, 168, 102, 0.05)');
      grad.addColorStop(1.0, 'rgba(214, 168, 102, 0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, rad, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    cachedSandWispSprite = c;
  }
  return cachedSandWispSprite;
}

function getSmokePuffSprite(): HTMLCanvasElement {
  if (!cachedSmokePuffSprite) {
    const s = 96;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const g = c.getContext('2d');
    if (g) {
      const h = s * 0.5;
      const grad = g.createRadialGradient(h, h, 2, h, h, h);
      // Translucent pale cool gray-blue daytime woodsmoke
      grad.addColorStop(0.0, 'rgba(196, 208, 220, 0.34)');
      grad.addColorStop(0.42, 'rgba(182, 196, 210, 0.17)');
      grad.addColorStop(0.76, 'rgba(168, 182, 198, 0.045)');
      grad.addColorStop(1.0, 'rgba(160, 174, 192, 0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    }
    cachedSmokePuffSprite = c;
  }
  return cachedSmokePuffSprite;
}

// ============================================================================
// 1. ULTRA-SLOW DRIFTING UPPER-SKY CLOUDS & SUBTLE SUNLIGHT BREATH
// (Used in Ağaç Gölgesi, Mağara sky opening, Yürüyüş — NEVER in Çöl İnzivası!)
// ============================================================================

export interface DriftingSkyCloudsParams {
  ctx: CanvasRenderingContext2D;
  regionX: number;
  regionY: number;
  regionW: number;
  regionH: number;
  windTime: number;
  windStrength?: number;
  nightF: number;
  goldenF: number;
  overcastF?: number;
  opacityScale?: number;
  reducedMotion?: boolean;
}

const SKY_CLOUD_LAYERS: ReadonlyArray<{
  yFrac: number;
  wFrac: number;
  hFrac: number;
  speed: number;
  phase: number;
  alpha: number;
}> = [
  { yFrac: 0.14, wFrac: 0.44, hFrac: 0.42, speed: 0.0028, phase: 0.12, alpha: 0.34 },
  { yFrac: 0.34, wFrac: 0.38, hFrac: 0.34, speed: 0.0020, phase: 0.56, alpha: 0.28 },
  { yFrac: 0.52, wFrac: 0.34, hFrac: 0.28, speed: 0.0015, phase: 0.84, alpha: 0.22 },
  { yFrac: 0.22, wFrac: 0.30, hFrac: 0.28, speed: 0.0034, phase: 0.38, alpha: 0.24 },
];

export function drawDriftingSkyClouds(p: DriftingSkyCloudsParams): void {
  const {
    ctx,
    regionX,
    regionY,
    regionW,
    regionH,
    windTime,
    windStrength = 0.5,
    nightF,
    goldenF,
    overcastF = 0,
    opacityScale = 1,
    reducedMotion = false,
  } = p;

  if (regionW <= 4 || regionH <= 4 || opacityScale <= 0.01) return;

  const sprite =
    nightF > 0.45
      ? getCloudSprite('night')
      : goldenF > 0.28
        ? getCloudSprite('warm')
        : getCloudSprite('cool');

  const speedMul = reducedMotion ? 0 : 0.72 + clamp01(windStrength) * 0.55;
  const nightDim = lerp(1.0, 0.38, clamp01(nightF));
  const overcastBoost = 1 + clamp01(overcastF) * 0.25;

  ctx.save();
  ctx.globalCompositeOperation = nightF > 0.45 ? 'source-over' : 'screen';

  for (let i = 0; i < SKY_CLOUD_LAYERS.length; i++) {
    const cl = SKY_CLOUD_LAYERS[i];
    const cw = regionW * cl.wFrac;
    const ch = regionH * cl.hFrac;
    const span = regionW + cw * 1.4;
    const rawU = ((cl.phase + windTime * cl.speed * speedMul) % 1 + 1) % 1;
    const cx = regionX - cw * 0.7 + rawU * span;
    const cy = regionY + cl.yFrac * regionH + Math.sin(windTime * 0.08 + i * 1.7) * regionH * 0.015;

    // Gentle fade at left/right corridor boundaries so clouds never pop in or out
    const edgeFade = smoothstep(0.0, 0.14, rawU) * (1 - smoothstep(0.86, 1.0, rawU));
    const alpha = clamp01(cl.alpha * edgeFade * nightDim * overcastBoost * opacityScale);
    if (alpha <= 0.008) continue;

    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, cx - cw * 0.5, cy - ch * 0.5, cw, ch);
  }

  ctx.restore();
}

/**
 * Ultra-subtle natural cloud-passing sunlight brightness breath (16–24s gentle wave).
 */
export function drawSubtleSunlightBreath(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  radius: number,
  windTime: number,
  nightF: number,
  goldenF: number,
  overcastF: number,
  strength = 1,
  reducedMotion = false
): void {
  if (reducedMotion || nightF > 0.65 || overcastF > 0.75) return;
  const vis = clamp01((1 - nightF * 1.45) * (1 - overcastF * 1.15)) * strength;
  if (vis <= 0.02) return;

  // Slow organic cloud-shadow sunlight breathing (~19s cycle)
  const wave =
    0.5 +
    0.34 * Math.sin(windTime * 0.33 + 0.5) +
    0.16 * Math.sin(windTime * 0.19 + 2.1);
  const alpha = clamp01(wave * 0.075 * vis);
  if (alpha <= 0.004) return;

  const r = Math.round(lerp(248, 255, goldenF));
  const g = Math.round(lerp(242, 218, goldenF));
  const b = Math.round(lerp(222, 168, goldenF));

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const grad = ctx.createRadialGradient(centerX, centerY, radius * 0.06, centerX, centerY, radius);
  grad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
  grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.42).toFixed(3)})`);
  grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ============================================================================
// 2. DISTANT HORIZON-FADING GLIDING BIRDS (NEVER CLIP OFF-SCREEN)
// ============================================================================

export function drawGlidingBirdSilhouette(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  spanPx: number,
  headingDir: number,
  bankAngle: number,
  wingLift: number,
  color: string,
  alpha: number
): void {
  if (alpha <= 0.008 || spanPx < 2.2) return;

  const half = spanPx * 0.5;
  const innerY = -wingLift * half * 0.44;
  const tipY = -wingLift * half * 0.64 + half * 0.07;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(bankAngle);
  if (headingDir < 0) ctx.scale(-1, 1);
  ctx.globalAlpha = clamp01(alpha);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(0.85, spanPx * 0.085);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Slender gliding gull/swallow wings with curved camber
  ctx.beginPath();
  ctx.moveTo(-half, tipY);
  ctx.quadraticCurveTo(-half * 0.45, innerY - half * 0.14, 0, 0);
  ctx.quadraticCurveTo(half * 0.45, innerY - half * 0.14, half, tipY);
  ctx.stroke();

  // Tiny streamlined body dot
  ctx.beginPath();
  ctx.ellipse(0, half * 0.02, Math.max(0.8, spanPx * 0.08), Math.max(0.45, spanPx * 0.042), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export interface HorizonGlidingBirdsParams {
  ctx: CanvasRenderingContext2D;
  toScreenX: (nx: number) => number;
  toScreenY: (ny: number) => number;
  scalePx: number; // reference height (e.g. drawH)
  windTime: number;
  nightF: number;
  goldenF: number;
  overcastF?: number;
  skyCorridor: {
    startX: number;
    endX: number;
    minY: number;
    maxY: number;
    horizonX: number;
    horizonY: number;
  };
  seedOffset?: number;
  birdCount?: 1 | 2;
  reducedMotion?: boolean;
}

/**
 * Draws 1–2 calm distant outdoor gliding birds that enter softly, glide smoothly across
 * the upper sky, curve gracefully toward the distant horizon, shrink, blend into haze,
 * and dissolve completely to opacity 0 (never clipping abruptly off screen edges).
 */
export function drawHorizonGlidingBirds(p: HorizonGlidingBirdsParams): void {
  const {
    ctx,
    toScreenX,
    toScreenY,
    scalePx,
    windTime,
    nightF,
    goldenF,
    overcastF = 0,
    skyCorridor,
    seedOffset = 0,
    birdCount = 2,
    reducedMotion = false,
  } = p;

  if (reducedMotion || nightF > 0.72) return;
  const vis = clamp01((1 - nightF * 1.25) * (1 - overcastF * 0.55));
  if (vis <= 0.04) return;

  const baseSpan = clamp(scalePx * 0.017, 7.5, 19);
  const hazeR = goldenF > 0.25 ? 230 : 210;
  const hazeG = goldenF > 0.25 ? 192 : 218;
  const hazeB = goldenF > 0.25 ? 156 : 226;

  for (let i = 0; i < birdCount; i++) {
    const cycleSec = 42 + i * 19 + seedOffset * 3.7;
    const activeSec = 17 + i * 3.5;
    const offset = 6 + i * 21 + seedOffset * 5.3;
    const cycT = ((windTime + offset) % cycleSec + cycleSec) % cycleSec;
    if (cycT > activeSec) continue;

    const u = cycT / activeSec; // 0..1 active flight
    const dir = (i + Math.floor(seedOffset)) % 2 === 0 ? 1 : -1;

    const x0 = dir > 0 ? skyCorridor.startX : skyCorridor.endX;
    const y0 = lerp(skyCorridor.minY, skyCorridor.maxY, i === 0 ? 0.25 : 0.62);
    const x1 = lerp(x0, skyCorridor.horizonX, 0.38);
    const y1 = lerp(skyCorridor.minY, skyCorridor.maxY, i === 0 ? 0.08 : 0.44);
    const x2 = lerp(x0, skyCorridor.horizonX, 0.78);
    const y2 = lerp(skyCorridor.minY, skyCorridor.horizonY, 0.66);
    const x3 = skyCorridor.horizonX;
    const y3 = skyCorridor.horizonY;

    const nx = cubicBezier(x0, x1, x2, x3, u);
    const ny = cubicBezier(y0, y1, y2, y3, u) + Math.sin(u * Math.PI * 3 + i) * 0.005;

    const uNext = Math.min(1, u + 0.02);
    const dx = cubicBezier(x0, x1, x2, x3, uNext) - nx;
    const dy = cubicBezier(y0, y1, y2, y3, uNext) - ny;
    const headingDir = dx >= 0 ? 1 : -1;
    const bankAngle = clamp((dy / Math.max(0.002, Math.abs(dx))) * 0.35 * headingDir, -0.24, 0.24);

    // Smooth perspective shrink & haze dissolve as bird flies into the far horizon
    const shrink = lerp(1.0, 0.30, smoothstep(0.32, 1.0, u));
    const entryA = smoothstep(0.0, 0.14, u);
    const departA = Math.pow(1 - smoothstep(0.62, 1.0, u), 1.5);
    const hazeMix = smoothstep(0.40, 0.98, u) * 0.85;

    const r = Math.round(lerp(56, hazeR, hazeMix));
    const g = Math.round(lerp(60, hazeG, hazeMix));
    const b = Math.round(lerp(66, hazeB, hazeMix));

    // Organic flap-then-glide wing rhythm (2–3 slow wingbeats then peaceful outstretched glide)
    const flapEnvelope = 0.28 + 0.72 * clamp01(Math.sin(windTime * 0.65 + i * 2.2) * 1.4);
    const wingLift =
      Math.sin(windTime * (4.2 + i * 0.4) + i * 1.7) * 0.72 * flapEnvelope +
      0.16 * (1 - flapEnvelope);

    const alpha = 0.62 * entryA * departA * vis;
    drawGlidingBirdSilhouette(
      ctx,
      toScreenX(nx),
      toScreenY(ny),
      baseSpan * (i === 0 ? 1.0 : 0.82) * shrink,
      headingDir,
      bankAngle,
      wingLift,
      `rgb(${r}, ${g}, ${b})`,
      alpha
    );
  }
}

/**
 * Rare, solitary high-soaring desert bird (hawk/falcon silhouette) gliding calmly on
 * high desert thermals in Çöl İnzivası and fading smoothly into the sunlit sky.
 */
export function drawDesertThermalBird(
  ctx: CanvasRenderingContext2D,
  toScreenX: (nx: number) => number,
  toScreenY: (ny: number) => number,
  drawH: number,
  windTime: number,
  nightF: number,
  sunsetF: number,
  reducedMotion: boolean
): void {
  if (reducedMotion || nightF > 0.55) return;
  // Rare solitary high soaring desert bird: appears once every ~2.5 minutes (152s)
  // and glides lazily for 32s across a wide, graceful high-sky arc before melting into blue sky.
  const cycleSec = 152;
  const activeSec = 32;
  const cycT = ((windTime + 26) % cycleSec + cycleSec) % cycleSec;
  if (cycT > activeSec) return;

  const u = cycT / activeSec;
  // Wide sweeping arc high in the cloudless blue sky
  const nx = cubicBezier(0.14, 0.36, 0.64, 0.87, u);
  const ny = cubicBezier(0.165, 0.082, 0.095, 0.185, u) + Math.sin(u * Math.PI * 2.0) * 0.006;

  // Long silky fade-in & fade-out so the bird never enters or exits abruptly
  const entryA = smoothstep(0.0, 0.25, u);
  const departA = Math.pow(1 - smoothstep(0.56, 1.0, u), 1.85);
  const shrink = lerp(0.92, 0.34, smoothstep(0.32, 1.0, u));
  const vis = clamp01(1 - nightF * 1.65);

  // Lazy high thermal soaring (mostly long still glides with rare gentle wingtip lift)
  const thermalWave = Math.sin(windTime * 0.36);
  const flapBurst = thermalWave > 0.82 ? Math.sin(windTime * 3.4) * 0.45 : 0;
  const wingLift = 0.20 + 0.07 * Math.sin(windTime * 0.78) + flapBurst;
  const bankAngle = Math.sin(u * Math.PI * 2) * 0.14;

  const hazeMix = smoothstep(0.38, 1.0, u) * 0.86;
  const skyR = sunsetF > 0.2 ? 228 : 98;
  const skyG = sunsetF > 0.2 ? 158 : 148;
  const skyB = sunsetF > 0.2 ? 114 : 204;
  const r = Math.round(lerp(48, skyR, hazeMix));
  const g = Math.round(lerp(52, skyG, hazeMix));
  const b = Math.round(lerp(62, skyB, hazeMix));

  const span = clamp(drawH * 0.0125, 6.2, 13.0) * shrink;
  drawGlidingBirdSilhouette(
    ctx,
    toScreenX(nx),
    toScreenY(ny),
    span,
    1,
    bankAngle,
    wingLift,
    `rgb(${r}, ${g}, ${b})`,
    0.52 * entryA * departA * vis
  );
}

// ============================================================================
// 3. REALISTIC PERCHING BIRD CONTROLLER & RENDERER
// Every 40–90s: flies in along a soft curve -> lands solidly -> folds wings ->
// rests calmly 10–20s (gentle head turns, blinks & micro tail bob) -> spreads
// wings & glides gracefully away into the horizon fading cleanly to opacity 0.
// ============================================================================

type PerchPhase = 'cooldown' | 'approach' | 'perched' | 'takeoff';

export interface PerchingBirdConfig {
  /** Exact normalized perch contact point where the bird's feet grip the stone/branch */
  perchX: number;
  perchY: number;
  /** Facing direction while perched: -1 = looking left (e.g. toward tree/fire), +1 = looking right */
  perchFacing: -1 | 1;
  /** Approach start point in distant sky */
  approachStartX: number;
  approachStartY: number;
  /** Departure vanishing point in distant sky/horizon */
  departEndX: number;
  departEndY: number;
  /** Size multiplier relative to drawH (~0.017–0.022) */
  sizeFrac: number;
  /** Initial calm delay before first visit (seconds) */
  initialDelaySec?: number;
}

export class PerchingBirdController {
  private phase: PerchPhase = 'cooldown';
  private phaseAge = 0;
  private phaseDur: number;
  private lastWindTime = -1;

  // Seated perched micro-behavior (head turn, blink, gentle tail bob)
  private headLookTarget = 0; // -1..+1 subtle turn/tilt
  private headLookCur = 0;
  private headLookTimer = 2.4;
  private tailBobPhase = 0;
  private blinkTimer = 3.1;
  private blinkDur = 0;

  private seed: number;

  constructor(seed = 1, initialDelaySec = 16) {
    this.seed = seed;
    this.phaseDur = initialDelaySec;
  }

  private nextRand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private randRange(lo: number, hi: number): number {
    return lo + this.nextRand() * (hi - lo);
  }

  public stepAndDraw(
    ctx: CanvasRenderingContext2D,
    toScreenX: (nx: number) => number,
    toScreenY: (ny: number) => number,
    drawH: number,
    windTime: number,
    nightF: number,
    goldenF: number,
    overcastF: number,
    cfg: PerchingBirdConfig,
    reducedMotion = false
  ): void {
    if (reducedMotion || nightF > 0.78) return;

    let dt = 0.016;
    if (this.lastWindTime >= 0) {
      const rawDt = windTime - this.lastWindTime;
      if (rawDt > 0 && rawDt < 0.25) dt = Math.min(0.05, Math.max(0.001, rawDt));
    }
    this.lastWindTime = windTime;

    this.phaseAge += dt;

    if (this.phase === 'cooldown') {
      if (this.phaseAge >= this.phaseDur) {
        this.phase = 'approach';
        this.phaseAge = 0;
        this.phaseDur = this.randRange(2.9, 3.6);
      }
      return;
    }

    const u = clamp01(this.phaseAge / Math.max(0.1, this.phaseDur));

    if (this.phase === 'approach') {
      if (u >= 1) {
        this.phase = 'perched';
        this.phaseAge = 0;
        this.phaseDur = this.randRange(11.5, 18.5);
        this.headLookTarget = 0;
        this.headLookCur = 0;
        this.headLookTimer = this.randRange(1.8, 3.6);
        this.tailBobPhase = 0;
        return;
      }

      // Smooth cubic deceleration into exact landing point (flares wings softly at end)
      const easeU = 1 - Math.pow(1 - u, 2.15);
      const cx1 = lerp(cfg.approachStartX, cfg.perchX, 0.34);
      const cy1 = Math.min(cfg.approachStartY, cfg.perchY) - 0.065;
      const cx2 = lerp(cfg.approachStartX, cfg.perchX, 0.78);
      const cy2 = cfg.perchY - 0.055;

      const nx = cubicBezier(cfg.approachStartX, cx1, cx2, cfg.perchX, easeU);
      const ny = cubicBezier(cfg.approachStartY, cy1, cy2, cfg.perchY, easeU);

      const dir = cfg.perchX >= cfg.approachStartX ? 1 : -1;
      const entryAlpha = smoothstep(0.0, 0.22, u) * clamp01(1 - nightF * 1.15);
      const approachScale = lerp(0.44, 1.0, smoothstep(0.0, 0.86, easeU));
      const flare = smoothstep(0.74, 0.98, u);
      const wingFreq = lerp(12.5, 16.5, flare);
      const wingLift = Math.sin(this.phaseAge * wingFreq) * lerp(0.75, 0.95, flare);
      const pitch = lerp(0.14, -0.32, flare);

      this.drawFlyingSongbird(
        ctx,
        toScreenX(nx),
        toScreenY(ny),
        drawH * cfg.sizeFrac * approachScale,
        dir,
        pitch,
        wingLift,
        entryAlpha,
        nightF,
        goldenF,
        overcastF,
        1 - approachScale
      );
      return;
    }

    if (this.phase === 'perched') {
      if (u >= 1) {
        this.phase = 'takeoff';
        this.phaseAge = 0;
        this.phaseDur = this.randRange(3.4, 4.3);
        return;
      }

      // Subtle, natural head look-around & occasional blink & tiny tail settle
      this.headLookTimer -= dt;
      if (this.headLookTimer <= 0) {
        this.headLookTimer = this.randRange(2.2, 4.8);
        const r = this.nextRand();
        this.headLookTarget = r < 0.34 ? -0.85 : r < 0.68 ? 0.75 : 0.0;
      }
      this.headLookCur += (this.headLookTarget - this.headLookCur) * Math.min(1, dt * 4.5);

      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) {
        this.blinkDur = 0.14;
        this.blinkTimer = this.randRange(3.0, 6.2);
      }
      if (this.blinkDur > 0) this.blinkDur = Math.max(0, this.blinkDur - dt);

      this.tailBobPhase += dt;
      // Gentle landing settle bob right after touchdown, then subtle calm occasional tail dip
      const landSettle = Math.exp(-this.phaseAge * 2.4) * Math.sin(this.phaseAge * 8.5) * 0.14;
      const idleTail = Math.sin(this.tailBobPhase * 0.9) > 0.88 ? Math.sin(this.tailBobPhase * 5.2) * 0.06 : 0;
      const crouchPreTakeoff = smoothstep(0.93, 1.0, u);

      this.drawPerchedSongbird(
        ctx,
        toScreenX(cfg.perchX),
        toScreenY(cfg.perchY),
        drawH * cfg.sizeFrac,
        cfg.perchFacing,
        this.headLookCur,
        landSettle + idleTail,
        this.blinkDur > 0,
        crouchPreTakeoff,
        nightF,
        goldenF,
        overcastF
      );
      return;
    }

    if (this.phase === 'takeoff') {
      if (u >= 1) {
        this.phase = 'cooldown';
        this.phaseAge = 0;
        // 42–86 seconds before next calm visit
        this.phaseDur = this.randRange(42, 86);
        return;
      }

      const easeU = Math.pow(u, 1.18);
      const cx1 = lerp(cfg.perchX, cfg.departEndX, 0.24);
      const cy1 = cfg.perchY - 0.095;
      const cx2 = lerp(cfg.perchX, cfg.departEndX, 0.68);
      const cy2 = lerp(cfg.perchY - 0.08, cfg.departEndY, 0.62);

      const nx = cubicBezier(cfg.perchX, cx1, cx2, cfg.departEndX, easeU);
      const ny = cubicBezier(cfg.perchY, cy1, cy2, cfg.departEndY, easeU);

      const dir = cfg.departEndX >= cfg.perchX ? 1 : -1;
      // Smooth shrink & atmospheric fade-out to opacity 0 before reaching end point
      const departScale = lerp(1.0, 0.26, smoothstep(0.10, 1.0, u));
      const departAlpha = Math.pow(1 - smoothstep(0.46, 0.98, u), 1.55) * clamp01(1 - nightF * 1.15);
      const wingLift =
        u < 0.42
          ? Math.sin(this.phaseAge * 15.0) * 0.92
          : Math.sin(this.phaseAge * 8.5) * 0.55 + 0.18;
      const pitch = lerp(-0.24, 0.04, smoothstep(0.0, 0.55, u));

      this.drawFlyingSongbird(
        ctx,
        toScreenX(nx),
        toScreenY(ny),
        drawH * cfg.sizeFrac * departScale,
        dir,
        pitch,
        wingLift,
        departAlpha,
        nightF,
        goldenF,
        overcastF,
        smoothstep(0.25, 0.95, u)
      );
    }
  }

  private getPlumageColors(nightF: number, goldenF: number, overcastF: number) {
    const dim = clamp(1 - nightF * 0.66 - overcastF * 0.14, 0.26, 1.0);
    const warmR = goldenF * 18;
    const warmG = goldenF * 8;
    return {
      back: `rgb(${Math.round(clamp((104 + warmR) * dim, 22, 220))}, ${Math.round(
        clamp((86 + warmG) * dim, 20, 196)
      )}, ${Math.round(clamp(70 * dim, 18, 170))})`,
      wing: `rgb(${Math.round(clamp((72 + warmR * 0.6) * dim, 16, 180))}, ${Math.round(
        clamp((60 + warmG * 0.5) * dim, 15, 160)
      )}, ${Math.round(clamp(50 * dim, 14, 140))})`,
      breast: `rgb(${Math.round(clamp((188 + warmR) * dim, 42, 236))}, ${Math.round(
        clamp((174 + warmG) * dim, 38, 224)
      )}, ${Math.round(clamp(152 * dim, 34, 206))})`,
      dark: `rgb(${Math.round(clamp(34 * dim, 10, 80))}, ${Math.round(
        clamp(30 * dim, 10, 74)
      )}, ${Math.round(clamp(28 * dim, 10, 68))})`,
    };
  }

  private drawPerchedSongbird(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    facing: -1 | 1,
    headLook: number,
    tailBob: number,
    isBlinking: boolean,
    crouch: number,
    nightF: number,
    goldenF: number,
    overcastF: number
  ): void {
    const u = Math.max(9.5, Math.min(26, size));
    const col = this.getPlumageColors(nightF, goldenF, overcastF);
    const bodyDrop = crouch * u * 0.12;
    const bodyLean = crouch * 0.26;

    ctx.save();
    ctx.translate(x, y);

    // 1. Soft grounded contact shadow right on the stone/branch surface (never floating!)
    ctx.fillStyle = `rgba(22, 17, 12, ${(0.34 * (1 - nightF * 0.45)).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, u * 0.04, u * 0.42, u * 0.10, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.scale(facing, 1);

    // 2. Thin dark legs firmly planted at y = 0
    ctx.strokeStyle = col.dark;
    ctx.lineWidth = Math.max(0.9, u * 0.065);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-u * 0.10, -u * 0.34 + bodyDrop);
    ctx.lineTo(-u * 0.12, 0);
    ctx.moveTo(u * 0.08, -u * 0.34 + bodyDrop);
    ctx.lineTo(u * 0.10, 0);
    // Tiny gripping toes flush on surface
    ctx.moveTo(-u * 0.18, 0);
    ctx.lineTo(u * 0.02, 0);
    ctx.moveTo(u * 0.02, 0);
    ctx.lineTo(u * 0.20, 0);
    ctx.stroke();

    // Rotate upper body gently only during tiny pre-takeoff lean
    ctx.translate(0, -u * 0.36 + bodyDrop);
    ctx.rotate(bodyLean);

    // 3. Slender tapered tail feathers (with subtle organic landing settle / tail bob)
    ctx.save();
    ctx.translate(-u * 0.36, -u * 0.04);
    ctx.rotate(-0.22 + tailBob);
    ctx.fillStyle = col.wing;
    ctx.beginPath();
    ctx.moveTo(0, -u * 0.07);
    ctx.lineTo(-u * 0.62, u * 0.18);
    ctx.lineTo(-u * 0.56, u * 0.28);
    ctx.lineTo(u * 0.04, u * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 4. Plump realistic songbird torso (soft buff breast + warm taupe-brown back)
    ctx.fillStyle = col.breast;
    ctx.beginPath();
    ctx.ellipse(u * 0.02, -u * 0.08, u * 0.46, u * 0.30, -0.22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = col.back;
    ctx.beginPath();
    ctx.ellipse(-u * 0.05, -u * 0.16, u * 0.43, u * 0.22, -0.24, Math.PI * 0.92, Math.PI * 2.08);
    ctx.closePath();
    ctx.fill();

    // 5. Neatly folded wing resting snugly along flank
    ctx.fillStyle = col.wing;
    ctx.beginPath();
    ctx.moveTo(u * 0.14, -u * 0.22);
    ctx.quadraticCurveTo(-u * 0.18, -u * 0.26, -u * 0.46, 0.02 * u);
    ctx.quadraticCurveTo(-u * 0.14, u * 0.06, u * 0.18, -u * 0.10);
    ctx.closePath();
    ctx.fill();

    // Subtle light feather edge on folded wing
    ctx.strokeStyle = `rgba(226, 212, 190, ${(0.28 * (1 - nightF * 0.5)).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.65, u * 0.042);
    ctx.beginPath();
    ctx.moveTo(u * 0.06, -u * 0.16);
    ctx.quadraticCurveTo(-u * 0.16, -u * 0.14, -u * 0.38, -u * 0.01);
    ctx.stroke();

    // 6. Head with gentle natural curious turns & occasional blink
    ctx.save();
    ctx.translate(u * 0.36, -u * 0.36);
    ctx.rotate(headLook * 0.22);

    // Rounded head
    ctx.fillStyle = col.back;
    ctx.beginPath();
    ctx.arc(0, 0, u * 0.22, 0, Math.PI * 2);
    ctx.fill();

    // Softer cheek patch
    ctx.fillStyle = col.breast;
    ctx.beginPath();
    ctx.ellipse(u * 0.05, u * 0.07, u * 0.14, u * 0.10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Delicate pointed beak (shifts length slightly as head turns!)
    const beakReach = u * (0.28 + Math.abs(headLook) * 0.04);
    const beakY = headLook * u * 0.05;
    ctx.fillStyle = col.dark;
    ctx.beginPath();
    ctx.moveTo(u * 0.17, -u * 0.05 + beakY * 0.4);
    ctx.lineTo(u * 0.17 + beakReach, u * 0.01 + beakY);
    ctx.lineTo(u * 0.16, u * 0.07 + beakY * 0.4);
    ctx.closePath();
    ctx.fill();

    // Tiny glossy dark eye (blinks gently)
    if (!isBlinking) {
      ctx.fillStyle = '#14110f';
      ctx.beginPath();
      ctx.arc(u * 0.08, -u * 0.04, Math.max(0.85, u * 0.052), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    ctx.restore();
  }

  private drawFlyingSongbird(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    dir: -1 | 1,
    pitch: number,
    wingLift: number,
    alpha: number,
    nightF: number,
    goldenF: number,
    overcastF: number,
    hazeMix: number
  ): void {
    if (alpha <= 0.01) return;
    const u = Math.max(4.5, Math.min(26, size));
    const col = this.getPlumageColors(nightF, goldenF, overcastF);

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(dir, 1);
    ctx.rotate(pitch);
    ctx.globalAlpha = clamp01(alpha * (1 - hazeMix * 0.35));

    // Back wing (slightly softer)
    ctx.fillStyle = col.back;
    ctx.beginPath();
    ctx.moveTo(u * 0.08, -u * 0.06);
    ctx.quadraticCurveTo(
      -u * 0.08,
      -u * (0.34 + wingLift * 0.65),
      -u * 0.48,
      -u * (0.16 + wingLift * 0.72)
    );
    ctx.quadraticCurveTo(-u * 0.22, -u * 0.02, -u * 0.14, u * 0.04);
    ctx.closePath();
    ctx.fill();

    // Streamlined flying body + tail + head
    ctx.fillStyle = col.back;
    ctx.beginPath();
    ctx.ellipse(0, 0, u * 0.40, u * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();

    // Tail fan
    ctx.beginPath();
    ctx.moveTo(-u * 0.34, -u * 0.05);
    ctx.lineTo(-u * 0.78, -u * 0.12);
    ctx.lineTo(-u * 0.74, u * 0.12);
    ctx.lineTo(-u * 0.34, u * 0.06);
    ctx.closePath();
    ctx.fill();

    // Front active wing
    ctx.fillStyle = col.wing;
    ctx.beginPath();
    ctx.moveTo(u * 0.16, 0);
    ctx.quadraticCurveTo(
      u * 0.02,
      -u * (0.12 + wingLift * 0.85),
      -u * 0.42,
      -u * (0.04 + wingLift * 0.92)
    );
    ctx.quadraticCurveTo(-u * 0.14, u * 0.08, -u * 0.08, u * 0.08);
    ctx.closePath();
    ctx.fill();

    // Small head & beak
    ctx.fillStyle = col.back;
    ctx.beginPath();
    ctx.arc(u * 0.38, -u * 0.06, u * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = col.dark;
    ctx.beginPath();
    ctx.moveTo(u * 0.48, -u * 0.09);
    ctx.lineTo(u * 0.64, -u * 0.05);
    ctx.lineTo(u * 0.48, -u * 0.02);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }
}

// ============================================================================
// 4. AĞAÇ GÖLGESİ MEADOW LIFE (SINGLE DELICATE BUTTERFLY + 4 SUNLIT POLLEN MOTES)
// ============================================================================

const SUNLIT_POLLEN_SEEDS: ReadonlyArray<{
  baseX: number;
  baseY: number;
  ampX: number;
  ampY: number;
  spdX: number;
  spdY: number;
  ph: number;
  size: number;
}> = [
  { baseX: 0.46, baseY: 0.56, ampX: 0.036, ampY: 0.022, spdX: 0.17, spdY: 0.23, ph: 0.4, size: 6.2 },
  { baseX: 0.64, baseY: 0.63, ampX: 0.042, ampY: 0.019, spdX: 0.14, spdY: 0.21, ph: 2.1, size: 5.4 },
  { baseX: 0.77, baseY: 0.78, ampX: 0.032, ampY: 0.024, spdX: 0.19, spdY: 0.18, ph: 3.8, size: 6.6 },
  { baseX: 0.54, baseY: 0.74, ampX: 0.038, ampY: 0.020, spdX: 0.16, spdY: 0.25, ph: 5.1, size: 5.2 },
];

export function drawMeadowButterflyAndPollen(
  ctx: CanvasRenderingContext2D,
  toScreenX: (nx: number) => number,
  toScreenY: (ny: number) => number,
  drawH: number,
  windTime: number,
  nightF: number,
  overcastF: number,
  rainF: number,
  reducedMotion: boolean
): void {
  if (reducedMotion || nightF > 0.55 || rainF > 0.25) return;
  const dayVis = clamp01((1 - nightF * 1.8) * (1 - overcastF * 0.75) * (1 - rainF * 3.0));
  if (dayVis <= 0.04) return;

  const scale = drawH / 900;

  // A. Strictly 4 slow-drifting sunlit pollen motes (calm & sparse, NEVER snow-like!)
  const pollenSprite = getPollenSprite();
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < SUNLIT_POLLEN_SEEDS.length; i++) {
    const m = SUNLIT_POLLEN_SEEDS[i];
    const nx = m.baseX + Math.sin(windTime * m.spdX + m.ph) * m.ampX;
    const ny = m.baseY + Math.cos(windTime * m.spdY + m.ph * 1.3) * m.ampY;
    const twinkle = 0.48 + 0.52 * Math.sin(windTime * 0.52 + m.ph * 2.0);
    const alpha = clamp01(0.28 * twinkle * dayVis);
    if (alpha <= 0.02) continue;
    const d = m.size * scale;
    ctx.globalAlpha = alpha;
    ctx.drawImage(pollenSprite, toScreenX(nx) - d * 0.5, toScreenY(ny) - d * 0.5, d, d);
  }
  ctx.restore();

  // B. Occasional single calm cream/pale-ochre meadow butterfly fluttering near lower-right daisies
  const cycleSec = 38;
  const activeSec = 15;
  const cycT = ((windTime + 9) % cycleSec + cycleSec) % cycleSec;
  if (cycT > activeSec) return;

  const u = cycT / activeSec;
  const entryA = smoothstep(0.0, 0.14, u);
  const departA = 1 - smoothstep(0.84, 1.0, u);
  const alpha = clamp01(0.78 * entryA * departA * dayVis);
  if (alpha <= 0.02) return;

  const nx =
    cubicBezier(0.96, 0.89, 0.82, 0.93, u) +
    Math.sin(windTime * 1.35) * 0.008;
  const ny =
    cubicBezier(0.84, 0.77, 0.85, 0.75, u) +
    Math.cos(windTime * 2.1) * 0.009;

  // Natural flutter + brief gentle glide pauses
  const flapFold = 0.25 + 0.75 * Math.abs(Math.sin(windTime * 6.8 + Math.sin(windTime * 1.4)));
  const bSize = Math.max(4.5, 6.2 * scale);

  ctx.save();
  ctx.translate(toScreenX(nx), toScreenY(ny));
  ctx.rotate(Math.sin(windTime * 1.8) * 0.22 - 0.15);
  ctx.globalAlpha = alpha;

  // Left & right delicate cream-ochre forewings & hindwings
  ctx.fillStyle = 'rgba(246, 234, 198, 0.92)';
  // Upper-right wing
  ctx.beginPath();
  ctx.ellipse(bSize * 0.38 * flapFold, -bSize * 0.18, bSize * 0.56 * flapFold, bSize * 0.36, -0.35, 0, Math.PI * 2);
  ctx.fill();
  // Upper-left wing
  ctx.beginPath();
  ctx.ellipse(-bSize * 0.38 * flapFold, -bSize * 0.18, bSize * 0.56 * flapFold, bSize * 0.36, 0.35, 0, Math.PI * 2);
  ctx.fill();

  // Slightly warmer lower hindwings
  ctx.fillStyle = 'rgba(232, 206, 148, 0.86)';
  ctx.beginPath();
  ctx.ellipse(bSize * 0.28 * flapFold, bSize * 0.22, bSize * 0.36 * flapFold, bSize * 0.26, 0.3, 0, Math.PI * 2);
  ctx.ellipse(-bSize * 0.28 * flapFold, bSize * 0.22, bSize * 0.36 * flapFold, bSize * 0.26, -0.3, 0, Math.PI * 2);
  ctx.fill();

  // Tiny dark slender body
  ctx.fillStyle = 'rgba(64, 52, 38, 0.85)';
  ctx.beginPath();
  ctx.ellipse(0, 0, bSize * 0.08, bSize * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// ============================================================================
// 5. ÇÖL İNZİVASI — RIGHT-TO-LEFT GROUND SAND WHISPER & DAYTIME CAMPFIRE SMOKE
// Synced in lockstep with the shared 10–15s desert wind bus (windIntensity 0->1->0):
// - Strictly 2 low ground-skimming golden sand waves in the clearing between the
//   tent and distant dunes (ZERO full-screen particles!), gliding right -> left.
// - Translucent pale cool gray-blue daytime campfire smoke ribbon bending softly
//   to the LEFT whenever the breeze swells.
// ============================================================================

const DESERT_GROUND_SAND_WAVES: ReadonlyArray<{
  yFrac: number;
  startX: number;
  endX: number;
  wFrac: number;
  hFrac: number;
  delay: number;
  span: number;
  alpha: number;
}> = [
  // Strictly confined to the open sandy floor between tent & distant dunes (y ≈ 0.54–0.62)
  { yFrac: 0.548, startX: 0.72, endX: 0.26, wFrac: 0.24, hFrac: 0.013, delay: 0.0, span: 0.86, alpha: 0.24 },
  { yFrac: 0.608, startX: 0.66, endX: 0.23, wFrac: 0.28, hFrac: 0.015, delay: 0.14, span: 0.84, alpha: 0.21 },
];

export function drawDesertSandDriftAndSmoke(
  ctx: CanvasRenderingContext2D,
  toScreenX: (nx: number) => number,
  toScreenY: (ny: number) => number,
  drawW: number,
  drawH: number,
  windTime: number,
  gustIntensity: number,
  gustProgress: number,
  gustActive: boolean,
  campfireNX: number,
  campfireTopNY: number,
  nightF: number,
  sunsetF: number,
  reducedMotion: boolean
): void {
  if (reducedMotion) return;

  const w = clamp01(gustIntensity);

  // A. Strictly 1–2 delicate translucent golden sand whispers skimming a few cm above the floor (RIGHT -> LEFT)
  const sandVis = clamp01(1 - nightF * 0.75);
  if (gustActive && w > 0.015 && sandVis > 0.05) {
    const wispSprite = getSandWispSprite();
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < DESERT_GROUND_SAND_WAVES.length; i++) {
      const wave = DESERT_GROUND_SAND_WAVES[i];
      const localU = (gustProgress - wave.delay) / Math.max(0.01, wave.span);
      if (localU <= 0 || localU >= 1) continue;

      const env = smoothstep(0.0, 0.24, localU) * (1 - smoothstep(0.68, 1.0, localU));
      const alpha = clamp01(wave.alpha * env * (0.45 + 0.55 * w) * sandVis * (0.85 + sunsetF * 0.2));
      if (alpha <= 0.008) continue;

      // Glide smoothly RIGHT -> LEFT just above the desert clearing floor
      const nx = lerp(wave.startX, wave.endX, localU);
      const ny = wave.yFrac + Math.sin(localU * Math.PI * 2.2 + i * 1.4) * 0.0032;
      const sw = drawW * wave.wFrac * (0.86 + 0.22 * w);
      const sh = drawH * wave.hFrac;

      ctx.globalAlpha = alpha;
      ctx.drawImage(wispSprite, toScreenX(nx) - sw * 0.5, toScreenY(ny) - sh * 0.5, sw, sh);
    }
    ctx.restore();
  }

  // B. Thin, translucent pale gray-blue daytime campfire smoke ribbon bending gently LEFT with the breeze
  const smokeSprite = getSmokePuffSprite();
  const baseX = toScreenX(campfireNX);
  const baseY = toScreenY(campfireTopNY);
  const smokeDim = lerp(1.0, 0.36, nightF);

  ctx.save();

  // 1. Delicate sinuous thin smoke filament right above the flame tips leaning LEFT on wind gusts
  const leftBendPx = -(0.006 + w * 0.054) * drawW;
  const ribbonH = drawH * (0.125 - w * 0.018);
  const curl1 = Math.sin(windTime * 1.15) * 4.5 * (drawH / 900);
  const curl2 = Math.cos(windTime * 0.85 + 1.2) * 6.5 * (drawH / 900);
  const ribbonGrad = ctx.createLinearGradient(baseX, baseY, baseX + leftBendPx, baseY - ribbonH);
  ribbonGrad.addColorStop(0.0, `rgba(196, 208, 222, ${(0.04 * smokeDim).toFixed(3)})`);
  ribbonGrad.addColorStop(0.28, `rgba(190, 204, 218, ${(0.13 * smokeDim).toFixed(3)})`);
  ribbonGrad.addColorStop(0.68, `rgba(178, 194, 210, ${(0.065 * smokeDim).toFixed(3)})`);
  ribbonGrad.addColorStop(1.0, 'rgba(172, 188, 206, 0)');
  ctx.strokeStyle = ribbonGrad;
  ctx.lineWidth = Math.max(2.2, drawH * 0.0075);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(baseX, baseY);
  ctx.bezierCurveTo(
    baseX + leftBendPx * 0.22 + curl1,
    baseY - ribbonH * 0.34,
    baseX + leftBendPx * 0.64 + curl2,
    baseY - ribbonH * 0.68,
    baseX + leftBendPx,
    baseY - ribbonH
  );
  ctx.stroke();

  // 2. Soft rising translucent cool gray-blue wisps drifting gracefully leftward in the breeze
  const puffCount = 5;
  for (let i = 0; i < puffCount; i++) {
    const cycle = 7.6;
    const u = ((windTime / cycle + i / puffCount) % 1 + 1) % 1;
    const fadeIn = smoothstep(0.0, 0.16, u);
    const fadeOut = Math.pow(1 - smoothstep(0.30, 1.0, u), 1.5);
    const alpha = clamp01(0.22 * fadeIn * fadeOut * smokeDim);
    if (alpha <= 0.006) continue;

    // Right-to-left breeze leans the rising smoke plume smoothly to the LEFT (negative X)
    const driftX =
      leftBendPx * Math.pow(u, 1.32) +
      Math.sin(u * 4.0 + i * 1.5 + windTime * 0.45) * 0.0045 * drawW;
    const riseY = -u * (0.138 - w * 0.015) * drawH;
    const puffSize = drawH * lerp(0.018, 0.064, Math.pow(u, 0.88));

    ctx.globalAlpha = alpha;
    ctx.drawImage(smokeSprite, baseX + driftX - puffSize * 0.5, baseY + riseY - puffSize * 0.5, puffSize, puffSize);
  }
  ctx.restore();
}

// ============================================================================
// 6. NATURAL 6-SECOND HUMAN BREATHING ENVELOPE (FOR SOFT-MASKED UPPER BACK/SHOULDERS)
//    - 0% -> 42%: smooth inhale (0 -> 1) via cubic-bezier(0.37, 0, 0.63, 1)
//    - 42% -> 50%: brief tranquil pause at inhale crest (1.0)
//    - 50% -> 92%: slow gentle exhale (1 -> 0) via cubic-bezier(0.37, 0, 0.63, 1)
//    - 92% -> 100%: calm resting stillness (0.0)
//    - Strictly returns 0 when prefers-reduced-motion: reduce is active
// ============================================================================

function solveCubicBezier037_063(x: number): number {
  const cx = clamp01(x);
  // Solve B_x(u) = x for P1=(0.37, 0), P2=(0.63, 1) using 5 Newton-Raphson iterations
  let u = cx;
  for (let i = 0; i < 5; i++) {
    const inv = 1 - u;
    const bx = 3 * inv * inv * u * 0.37 + 3 * inv * u * u * 0.63 + u * u * u;
    const dbx = 3 * inv * inv * 0.37 + 6 * inv * u * (0.63 - 0.37) + 3 * u * u * (1 - 0.63);
    if (Math.abs(dbx) < 1e-6) break;
    u = clamp01(u - (bx - cx) / dbx);
  }
  // Evaluate B_y(u) for y1=0, y2=1 -> 3*(1-u)*u^2 + u^3
  return 3 * (1 - u) * u * u + u * u * u;
}

export function sampleCalmBreathingEnvelope(timeSec: number, reducedMotion = false): number {
  if (reducedMotion) return 0;
  const phase = (((timeSec / 6.0) % 1) + 1) % 1;
  if (phase < 0.42) {
    return solveCubicBezier037_063(phase / 0.42);
  }
  if (phase < 0.50) {
    return 1.0;
  }
  if (phase < 0.92) {
    return 1.0 - solveCubicBezier037_063((phase - 0.50) / 0.42);
  }
  return 0.0;
}

