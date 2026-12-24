import { ActiveRestPose, SittingVenue } from '../types/menzil';
import { AtmospherePalette, rgbStr } from './atmosphere';
import { ProceduralAssets } from './textures';

export type RestPhaseState =
  | 'WALKING'
  | 'TRANSITION_TO_REST'
  | 'RESTING'
  | 'TRANSITION_TO_WALK';

export interface RestSceneRenderParams {
  ctx: CanvasRenderingContext2D;
  centerX: number;
  groundY: number;
  height: number; // reference standing height H for exact scale consistency
  restAnimT: number; // 0 = standing/rear walking, 1 = fully settled on spread aba in side profile
  activePose: ActiveRestPose;
  prevPose: ActiveRestPose;
  poseBlend: number; // 0..1 smooth transition between prevPose and activePose
  tesbihPhase: number;
  tesbihActive: number; // 0..1 smooth pull activity
  pageTurnProgress: number; // 0..1 multi-stage curved parchment page arc
  eatingAction: 'idle' | 'bite' | 'drink';
  eatingProgress: number; // 0..1 smooth arc for bite or drink
  fireWarmBlend?: number; // 0..1 smooth alternation between warming hands at fire vs resting hands on lap
  fireIgniteT?: number; // 0..1 natural ignition transition (sparks -> kindling embers -> steady flames)
  venue?: SittingVenue; // active sanctuary venue (tree shade, cave, or dergah cell)
  facing?: 1 | -1; // 1 = faces right (default), -1 = faces left (e.g. toward back-left stone hearth)
  externalFireGlow?: number; // precomputed flickering firelight intensity from venue hearth/campfire
  sleepTarget?: {
    x: number;
    y: number;
    height: number;
    onBed: boolean;
    tiltAngle?: number; // diagonal perspective angle when lying along a wall floor mattress
    quiltStyle?: 'terracotta' | 'dark_olive';
  };
  windTime: number;
  windStrength: number;
  sunX: number;
  sunY: number;
  palette: AtmospherePalette;
  assets: ProceduralAssets;
}

const woolPatternCache = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();

function getCachedWoolPattern(
  ctx: CanvasRenderingContext2D,
  tex: HTMLCanvasElement
): CanvasPattern | null {
  if (woolPatternCache.has(ctx)) {
    return woolPatternCache.get(ctx) ?? null;
  }
  const pat = ctx.createPattern(tex, 'repeat');
  woolPatternCache.set(ctx, pat);
  return pat;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / Math.max(0.0001, e1 - e0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

interface PaletteTones {
  abaDark: string;
  abaMid: string;
  abaDeep: string;
  entariLit: string;
  entariMid: string;
  entariShade: string;
  entariDeep: string;
  collarTrim: string;
  sashLit: string;
  sashDark: string;
  salvarLit: string;
  salvarDark: string;
  salvarDeep: string;
  skinLit: string;
  skinBase: string;
  skinShade: string;
  skinDeep: string;
  beardLit: string;
  beardMid: string;
  beardShade: string;
  ivoryR: number;
  ivoryG: number;
  ivoryB: number;
  baseR: number;
  baseG: number;
  baseB: number;
}

function buildDervishTones(palette: AtmospherePalette): PaletteTones {
  const liftMix = palette.silhouetteLiftAlpha;
  const baseR = Math.round(22 * (1 - liftMix) + palette.silhouetteLift[0] * liftMix);
  const baseG = Math.round(17 * (1 - liftMix) + palette.silhouetteLift[1] * liftMix);
  const baseB = Math.round(14 * (1 - liftMix) + palette.silhouetteLift[2] * liftMix);

  // Rich, fully opaque, grounded earthy-linen palette that stands out cleanly against sunlit green meadows
  const dl = 0.5 + palette.daylightFactor * 0.5;
  const rim = palette.rimIntensity;

  const entR = Math.round((146 + rim * 44) * dl);
  const entG = Math.round((132 + rim * 38) * dl);
  const entB = Math.round((108 + rim * 28) * dl);

  const skinR = Math.round((154 + rim * 38) * dl);
  const skinG = Math.round((112 + rim * 28) * dl);
  const skinB = Math.round((84 + rim * 20) * dl);

  // Dignified silver-white / salt-and-pepper beard matching the dervish's mature silhouette
  const bR = Math.round((142 + rim * 48) * dl);
  const bG = Math.round((135 + rim * 44) * dl);
  const bB = Math.round((124 + rim * 38) * dl);

  return {
    abaDark: `rgb(${baseR},${baseG},${baseB})`,
    abaMid: `rgb(${Math.min(255, baseR + 24)},${Math.min(255, baseG + 19)},${Math.min(255, baseB + 15)})`,
    abaDeep: `rgb(${Math.max(0, baseR - 9)},${Math.max(0, baseG - 7)},${Math.max(0, baseB - 6)})`,
    entariLit: `rgb(${Math.min(255, entR + 24)},${Math.min(255, entG + 20)},${Math.min(255, entB + 15)})`,
    entariMid: `rgb(${entR},${entG},${entB})`,
    entariShade: `rgb(${Math.round(entR * 0.76)},${Math.round(entG * 0.74)},${Math.round(entB * 0.7)})`,
    entariDeep: `rgb(${Math.round(entR * 0.56)},${Math.round(entG * 0.54)},${Math.round(entB * 0.5)})`,
    collarTrim: `rgb(${Math.round(entR * 0.62)},${Math.round(entG * 0.58)},${Math.round(entB * 0.52)})`,
    sashLit: `rgb(${Math.round(108 * dl)},${Math.round(82 * dl)},${Math.round(58 * dl)})`,
    sashDark: `rgb(${Math.round(64 * dl)},${Math.round(47 * dl)},${Math.round(34 * dl)})`,
    salvarLit: `rgb(${Math.round(74 * dl)},${Math.round(62 * dl)},${Math.round(52 * dl)})`,
    salvarDark: `rgb(${Math.round(50 * dl)},${Math.round(42 * dl)},${Math.round(35 * dl)})`,
    salvarDeep: `rgb(${Math.round(32 * dl)},${Math.round(26 * dl)},${Math.round(22 * dl)})`,
    skinLit: `rgb(${Math.min(255, skinR + 18)},${Math.min(255, skinG + 14)},${Math.min(255, skinB + 10)})`,
    skinBase: `rgb(${skinR},${skinG},${skinB})`,
    skinShade: `rgb(${Math.round(skinR * 0.78)},${Math.round(skinG * 0.74)},${Math.round(skinB * 0.71)})`,
    skinDeep: `rgb(${Math.round(skinR * 0.58)},${Math.round(skinG * 0.54)},${Math.round(skinB * 0.51)})`,
    beardLit: `rgb(${Math.min(255, bR + 34)},${Math.min(255, bG + 32)},${Math.min(255, bB + 28)})`,
    beardMid: `rgb(${bR},${bG},${bB})`,
    beardShade: `rgb(${Math.round(bR * 0.68)},${Math.round(bG * 0.66)},${Math.round(bB * 0.63)})`,
    ivoryR: Math.round(166 + rim * 76),
    ivoryG: Math.round(156 + rim * 70),
    ivoryB: Math.round(140 + rim * 56),
    baseR,
    baseG,
    baseB,
  };
}

/**
 * Draws the dervish's forked wooden staff (asa) animating smoothly from upright hand-held
 * down onto the meadow grass beside the spread dark wool aba.
 */
function drawTransitionStaff(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  groundY: number,
  H: number,
  staffLayT: number,
  tones: PaletteTones,
  palette: AtmospherePalette
): void {
  const staffLen = H * 0.84;
  const startBaseX = centerX + H * 0.14;
  const startBaseY = groundY;
  const startAngle = -0.06;

  const endBaseX = centerX - H * 0.42;
  const endBaseY = groundY + H * 0.048;
  const endAngle = Math.PI * 0.49;

  const bx = lerp(startBaseX, endBaseX, staffLayT);
  const by = lerp(startBaseY, endBaseY, staffLayT);
  const ang = lerp(startAngle, endAngle, staffLayT);

  const tx = bx + Math.sin(ang) * staffLen;
  const ty = by - Math.cos(ang) * staffLen;
  const mx = (bx + tx) * 0.5 + Math.cos(ang) * H * 0.008;
  const my = (by + ty) * 0.5 + Math.sin(ang) * H * 0.008;

  const staffW = Math.max(2.0, H * 0.013);
  const woodBase = `rgb(${Math.min(255, tones.baseR + 30)},${Math.min(255, tones.baseG + 18)},${Math.min(255, tones.baseB + 8)})`;
  const woodGrain = `rgba(${Math.min(255, tones.baseR + 74)},${Math.min(255, tones.baseG + 50)},${Math.min(255, tones.baseB + 26)},0.52)`;

  ctx.save();
  ctx.lineCap = 'round';

  if (staffLayT > 0.35) {
    ctx.strokeStyle = `rgba(6, 18, 6, ${(palette.shadowAlpha * 0.42 * smoothstep(0.35, 1, staffLayT)).toFixed(3)})`;
    ctx.lineWidth = staffW * 1.45;
    ctx.beginPath();
    ctx.moveTo(bx, by + H * 0.006);
    ctx.quadraticCurveTo(mx, my + H * 0.008, tx, ty + H * 0.006);
    ctx.stroke();
  }

  ctx.strokeStyle = woodBase;
  ctx.lineWidth = staffW;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.quadraticCurveTo(mx, my, tx, ty);
  ctx.stroke();

  ctx.strokeStyle = woodGrain;
  ctx.lineWidth = Math.max(0.7, staffW * 0.25);
  ctx.beginPath();
  ctx.moveTo(bx, by - staffW * 0.16);
  ctx.quadraticCurveTo(mx, my - staffW * 0.16, tx, ty - staffW * 0.14);
  ctx.stroke();

  const fu = 0.86;
  const mt = 1 - fu;
  const fx = mt * mt * bx + 2 * mt * fu * mx + fu * fu * tx;
  const fy = mt * mt * by + 2 * mt * fu * my + fu * fu * ty;
  const forkAng = ang - 0.56;
  const forkLen = H * 0.056;
  ctx.strokeStyle = woodBase;
  ctx.lineWidth = staffW * 0.68;
  ctx.beginPath();
  ctx.moveTo(fx, fy);
  ctx.lineTo(fx + Math.sin(forkAng) * forkLen, fy - Math.cos(forkAng) * forkLen);
  ctx.stroke();

  ctx.strokeStyle = rgbStr(palette.rimLight, palette.rimIntensity * 0.52);
  ctx.lineWidth = Math.max(0.7, staffW * 0.24);
  ctx.beginPath();
  ctx.moveTo(bx, by - staffW * 0.35);
  ctx.quadraticCurveTo(mx, my - staffW * 0.35, tx, ty - staffW * 0.35);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws the dark wool aba unfolding organically onto the earth/grass, conforming
 * naturally to the undulating ground contour with soft cloth folds, a tight dark
 * contact shadow hugging beneath every edge, and crisp foreground grass blades
 * peeking up in front of the lower hem.
 */
export function drawSpreadingAbaOnGrass(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  groundY: number,
  H: number,
  spreadT: number,
  fireGlow: number,
  windTime: number,
  windStrength: number,
  tones: PaletteTones,
  palette: AtmospherePalette,
  assets: ProceduralAssets,
  showGrassBlades = true
): void {
  if (spreadT <= 0.01) return;

  const unfold = smoothstep(0.0, 0.92, spreadT);
  const settle = smoothstep(0.35, 1.0, spreadT);

  const halfW = H * lerp(0.11, 0.45, unfold);
  const depthY = H * lerp(0.024, 0.056, settle);
  const dropLift = (1 - settle) * H * 0.22;
  const billow = Math.sin(spreadT * Math.PI) * H * 0.036;
  const matCenterX = centerX + H * 0.01;
  const matY = groundY + H * 0.008 - dropLift;

  const windRipple =
    Math.sin(windTime * (2.0 + windStrength * 0.5)) * H * 0.003 * (1 - settle * 0.78) * windStrength;

  ctx.save();
  ctx.globalAlpha = smoothstep(0.0, 0.16, spreadT);

  const backW = halfW * 0.82;
  const frontW = halfW * 0.98;
  const backY = matY - depthY * 0.52 - billow * 0.35;
  const frontY = matY + depthY * 0.5 + windRipple;

  // Undulating terrain-conforming organic cloth silhouette (never a stiff floating trapezoid!)
  const buildMatPath = (yOffset = 0, expandX = 1.0) => {
    const bw = backW * expandX;
    const fw = frontW * expandX;
    const by = backY + yOffset;
    const fy = frontY + yOffset;
    const my = matY + yOffset;
    ctx.beginPath();
    // Back-left folded corner hugging ground rise
    ctx.moveTo(matCenterX - bw * 0.96, by + H * 0.004);
    ctx.bezierCurveTo(
      matCenterX - bw * 0.42,
      by - H * 0.009 - billow * 0.45,
      matCenterX + bw * 0.36,
      by + H * 0.008 - billow * 0.35,
      matCenterX + bw * 0.95,
      by + H * 0.005
    );
    // Right cloth drape curving softly down onto earth slope
    ctx.bezierCurveTo(
      matCenterX + fw * 0.96,
      my - H * 0.006 - billow * 0.2,
      matCenterX + fw * 1.03,
      fy - H * 0.012,
      matCenterX + fw * 0.92,
      fy + H * 0.004
    );
    // Undulating organic front lower hem following subtle soil ripples
    ctx.bezierCurveTo(
      matCenterX + fw * 0.54,
      fy + depthY * 0.24,
      matCenterX + fw * 0.14,
      fy + depthY * 0.04,
      matCenterX - fw * 0.16,
      fy + depthY * 0.18
    );
    ctx.bezierCurveTo(
      matCenterX - fw * 0.52,
      fy + depthY * 0.28,
      matCenterX - fw * 0.88,
      fy + depthY * 0.12,
      matCenterX - fw * 0.96,
      fy - H * 0.004
    );
    // Left cloth edge draping softly back
    ctx.bezierCurveTo(
      matCenterX - fw * 1.02,
      my + H * 0.008,
      matCenterX - bw * 1.02,
      my - H * 0.012,
      matCenterX - bw * 0.96,
      by + H * 0.004
    );
    ctx.closePath();
  };

  // 1. Tight grounded ambient-occlusion contact shadow hugging directly beneath the cloth edge!
  const snow = palette.snowFactor;
  const sr = Math.round(lerp(5 + palette.daylightFactor * 4, 24, snow));
  const sg = Math.round(lerp(8 + palette.daylightFactor * 18, 36, snow));
  const sb = Math.round(lerp(5 + palette.daylightFactor * 4, 56, snow));

  // Soft outer ambient shadow on earth / snow
  const shGrad = ctx.createRadialGradient(
    matCenterX,
    groundY + H * 0.018,
    halfW * 0.22,
    matCenterX,
    groundY + H * 0.018,
    halfW * 1.14
  );
  shGrad.addColorStop(0, `rgba(${sr},${sg},${sb},${(palette.shadowAlpha * 0.68 * settle).toFixed(3)})`);
  shGrad.addColorStop(0.74, `rgba(${sr},${sg},${sb},${(palette.shadowAlpha * 0.32 * settle).toFixed(3)})`);
  shGrad.addColorStop(1, `rgba(${sr},${sg},${sb},0)`);
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  ctx.ellipse(matCenterX, groundY + H * 0.018, halfW * 1.07, depthY * 0.96, 0, 0, Math.PI * 2);
  ctx.fill();

  // Sharp dark ambient-occlusion contact crevice directly beneath the aba perimeter (eliminates floating look on grass & snow!)
  if (settle > 0.35) {
    ctx.save();
    ctx.fillStyle =
      snow > 0.35
        ? `rgba(18, 28, 44, ${(0.76 * smoothstep(0.35, 1.0, settle)).toFixed(3)})`
        : `rgba(5, 13, 5, ${(0.72 * smoothstep(0.35, 1.0, settle)).toFixed(3)})`;
    buildMatPath(H * 0.006, 1.022);
    ctx.fill();
    ctx.restore();
  }

  // 2. Opaque rich dark wool fabric base
  const matGrad = ctx.createLinearGradient(matCenterX - frontW, backY, matCenterX + frontW, frontY);
  matGrad.addColorStop(0, tones.abaMid);
  matGrad.addColorStop(0.38, tones.abaDark);
  matGrad.addColorStop(0.76, tones.abaDeep);
  matGrad.addColorStop(1, tones.abaDark);
  buildMatPath(0, 1.0);
  ctx.fillStyle = matGrad;
  ctx.fill();

  // 3. Clipped woven wool texture, sculpted soft cloth crease folds, rim highlights & firelight
  ctx.save();
  buildMatPath(0, 1.0);
  ctx.clip();

  const woolPat = getCachedWoolPattern(ctx, assets.woolFabricTexture);
  if (woolPat) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.28;
    ctx.translate(matCenterX, matY);
    ctx.fillStyle = woolPat;
    ctx.fillRect(-frontW * 1.2, -depthY * 1.6, frontW * 2.4, depthY * 3.2);
    ctx.restore();
  }

  // Sculpted organic fabric crease valleys (dark underside of soft cloth ripples)
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(4, 3, 2, 0.44)';
  ctx.lineWidth = Math.max(1.4, H * 0.009);
  ctx.beginPath();
  ctx.moveTo(matCenterX - halfW * 0.78, matY - depthY * 0.08);
  ctx.bezierCurveTo(
    matCenterX - halfW * 0.32,
    matY + depthY * 0.16,
    matCenterX + halfW * 0.18,
    matY - depthY * 0.14,
    matCenterX + halfW * 0.68,
    matY - depthY * 0.02
  );
  ctx.moveTo(matCenterX - halfW * 0.56, matY + depthY * 0.26);
  ctx.bezierCurveTo(
    matCenterX - halfW * 0.08,
    matY + depthY * 0.08,
    matCenterX + halfW * 0.34,
    matY + depthY * 0.28,
    matCenterX + halfW * 0.82,
    matY + depthY * 0.16
  );
  ctx.moveTo(matCenterX - halfW * 0.86, matY + depthY * 0.14);
  ctx.quadraticCurveTo(matCenterX - halfW * 0.6, matY + depthY * 0.32, matCenterX - halfW * 0.34, matY + depthY * 0.38);
  ctx.stroke();

  // Soft sunlit upper ridge highlights right beside the fabric crease valleys
  ctx.strokeStyle = `rgba(${Math.min(255, tones.baseR + 58)},${Math.min(255, tones.baseG + 48)},${Math.min(255, tones.baseB + 38)},0.34)`;
  ctx.lineWidth = Math.max(1.0, H * 0.006);
  ctx.beginPath();
  ctx.moveTo(matCenterX - halfW * 0.74, matY - depthY * 0.13);
  ctx.bezierCurveTo(
    matCenterX - halfW * 0.3,
    matY + depthY * 0.1,
    matCenterX + halfW * 0.18,
    matY - depthY * 0.19,
    matCenterX + halfW * 0.64,
    matY - depthY * 0.08
  );
  ctx.moveTo(matCenterX - halfW * 0.5, matY + depthY * 0.21);
  ctx.quadraticCurveTo(matCenterX + halfW * 0.12, matY + depthY * 0.06, matCenterX + halfW * 0.74, matY + depthY * 0.13);
  ctx.stroke();

  // Subtle sunlit back hem rim
  ctx.strokeStyle = rgbStr(palette.rimLight, palette.rimIntensity * 0.32);
  ctx.lineWidth = Math.max(1.0, H * 0.0055);
  ctx.beginPath();
  ctx.moveTo(matCenterX - backW * 0.86, backY + H * 0.005);
  ctx.quadraticCurveTo(matCenterX, backY - billow * 0.35, matCenterX + backW * 0.86, backY + H * 0.007);
  ctx.stroke();

  // Warm flickering campfire light catching the right cloth edge
  if (fireGlow > 0.02) {
    const fGrad = ctx.createRadialGradient(
      matCenterX + frontW * 0.96,
      matY + depthY * 0.12,
      H * 0.015,
      matCenterX + frontW * 0.58,
      matY,
      frontW * 1.15
    );
    fGrad.addColorStop(0, `rgba(255, 162, 62, ${(0.38 * fireGlow).toFixed(3)})`);
    fGrad.addColorStop(0.52, `rgba(228, 108, 28, ${(0.15 * fireGlow).toFixed(3)})`);
    fGrad.addColorStop(1, 'rgba(200, 80, 18, 0)');
    ctx.fillStyle = fGrad;
    ctx.fillRect(matCenterX - frontW, backY - depthY, frontW * 2, depthY * 3);
  }

  // Grounded seated body & folded-knee weight depression shadow directly on top of the wool cloth
  if (settle > 0.5) {
    ctx.fillStyle = `rgba(4, 3, 2, ${(0.36 * smoothstep(0.5, 1.0, settle)).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(matCenterX + H * 0.01, matY - depthY * 0.06, H * 0.22, depthY * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // 4. Crisp individual foreground grass blades (or frosted winter snow rim) curving up over the aba's front lower hem!
  if (showGrassBlades && settle > 0.55) {
    const bladeAlpha = smoothstep(0.55, 1.0, settle) * (0.94 - snow * 0.32);
    ctx.lineCap = 'round';
    const blades = [
      { pos: -0.94, h: 0.032, lean: -0.012, dark: true },
      { pos: -0.84, h: 0.026, lean: 0.008, dark: false },
      { pos: -0.68, h: 0.036, lean: -0.007, dark: true },
      { pos: -0.52, h: 0.024, lean: 0.01, dark: false },
      { pos: -0.34, h: 0.033, lean: -0.009, dark: true },
      { pos: -0.18, h: 0.025, lean: 0.007, dark: false },
      { pos: -0.02, h: 0.031, lean: -0.006, dark: true },
      { pos: 0.16, h: 0.024, lean: 0.009, dark: false },
      { pos: 0.34, h: 0.035, lean: -0.008, dark: true },
      { pos: 0.54, h: 0.027, lean: 0.011, dark: false },
      { pos: 0.74, h: 0.034, lean: -0.006, dark: true },
      { pos: 0.89, h: 0.028, lean: 0.012, dark: false },
    ];
    for (let i = 0; i < blades.length; i++) {
      const b = blades[i];
      const bx = matCenterX + b.pos * frontW;
      const edgeWave = Math.sin(b.pos * 3.1) * depthY * 0.08;
      const by = frontY + depthY * 0.22 + edgeWave;
      const bh = H * b.h;
      const sway = (Math.sin(windTime * 2.0 + i * 1.15) * H * 0.005 * windStrength) + H * b.lean;
      ctx.strokeStyle = b.dark
        ? rgbStr(palette.treeFoliageDark, bladeAlpha)
        : rgbStr(palette.treeFoliageMid, bladeAlpha * 0.92);
      ctx.lineWidth = Math.max(1.0, H * (b.dark ? 0.0058 : 0.0046));
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + sway * 0.42, by - bh * 0.54, bx + sway, by - bh);
      ctx.stroke();
    }

    // Soft snow-drift rim hugging the front cloth perimeter when spread on winter snow
    if (snow > 0.06) {
      const driftAlpha = smoothstep(0.55, 1.0, settle) * snow * 0.82;
      ctx.fillStyle = rgbStr(palette.grassHighlight, driftAlpha);
      const snowDrifts = [-0.84, -0.46, -0.04, 0.38, 0.8];
      for (let i = 0; i < snowDrifts.length; i++) {
        const pos = snowDrifts[i];
        const sx = matCenterX + pos * frontW;
        const sy = frontY + depthY * 0.24 + Math.sin(pos * 3.1) * depthY * 0.06;
        ctx.beginPath();
        ctx.ellipse(sx, sy, frontW * 0.22, depthY * 0.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}

/**
 * Draws the woven Anatolian heybe resting naturally beside the dervish (closed, open for eating,
 * or tucked flat as a traveler's pillow beneath his head during a nap).
 */
export function drawGroundedHeybe(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  H: number,
  angle: number,
  isOpen: boolean,
  isPillow: boolean,
  fireGlow: number,
  palette: AtmospherePalette,
  assets: ProceduralAssets
): void {
  const w = H * (isPillow ? 0.175 : 0.15);
  const h = H * (isPillow ? 0.082 : 0.118);

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // Outer soft shadow + crisp tight AO contact crevice grounding the heybe onto earth/aba
  ctx.fillStyle = 'rgba(6, 5, 4, 0.38)';
  ctx.beginPath();
  ctx.ellipse(0, h * 0.44, w * 0.58, h * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(4, 3, 2, 0.64)';
  ctx.beginPath();
  ctx.ellipse(0, h * 0.44, w * 0.48, h * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.roundRect(-w * 0.5, -h * 0.5, w, h, H * 0.024);
  ctx.save();
  ctx.clip();
  ctx.drawImage(assets.heybeCanvas, -w * 0.55, -h * 0.55, w * 1.1, h * 1.1);
  const dark = Math.max(0.2, 0.56 - palette.rimIntensity * 0.28);
  ctx.fillStyle = `rgba(24, 17, 11, ${dark.toFixed(3)})`;
  ctx.fillRect(-w * 0.6, -h * 0.6, w * 1.2, h * 1.2);

  if (fireGlow > 0.02) {
    const fg = ctx.createLinearGradient(w * 0.5, 0, -w * 0.5, 0);
    fg.addColorStop(0, `rgba(255, 162, 68, ${(0.32 * fireGlow).toFixed(3)})`);
    fg.addColorStop(1, 'rgba(255, 130, 40, 0)');
    ctx.fillStyle = fg;
    ctx.fillRect(-w * 0.6, -h * 0.6, w * 1.2, h * 1.2);
  }
  ctx.restore();

  if (isOpen) {
    ctx.fillStyle = 'rgba(18, 12, 8, 0.88)';
    ctx.beginPath();
    ctx.ellipse(w * 0.12, -h * 0.42, w * 0.34, h * 0.16, -0.08, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgb(148, 126, 98)';
    ctx.beginPath();
    ctx.moveTo(-w * 0.34, -h * 0.44);
    ctx.quadraticCurveTo(-w * 0.56, -h * 0.68, -w * 0.48, -h * 0.18);
    ctx.lineTo(-w * 0.22, -h * 0.32);
    ctx.closePath();
    ctx.fill();
  }

  ctx.strokeStyle = rgbStr(palette.rimLight, palette.rimIntensity * 0.42);
  ctx.lineWidth = Math.max(0.85, H * 0.0046);
  ctx.beginPath();
  ctx.roundRect(-w * 0.5, -h * 0.5, w, h, H * 0.024);
  ctx.stroke();

  ctx.restore();
}

/**
 * Pre-computes organic flickering firelight intensity so scenes can light walls,
 * tree bark, kilim, aba & dervish BEFORE drawing the foreground campfire cleanly in front!
 */
export function computeFireFlicker(
  firePresence: number,
  fireIgniteT: number,
  windTime: number,
  fireFlameStrength = 1
): number {
  if (firePresence <= 0.01) return 0;
  const fs = clamp01(fireFlameStrength);
  const igniteRamp =
    0.16 * Math.sin(clamp01(fireIgniteT / 0.36) * Math.PI) +
    0.88 * smoothstep(0.18, 0.85, fireIgniteT) +
    0.12 * smoothstep(0.75, 1.0, fireIgniteT);
  const flameFlicker =
    0.85 +
    0.1 * Math.sin(windTime * 7.4) +
    0.06 * Math.sin(windTime * 13.7 + 1.2) +
    0.04 * Math.cos(windTime * 21.1);
  // Calm gently breathing crimson-orange ember radiance during Sakin Kor (pause / sleep)
  const emberBreath = 0.31 * (0.9 + 0.1 * Math.sin(windTime * 1.9 + 0.4));
  const combined = lerp(emberBreath, flameFlicker, fs);
  return clamp01(firePresence) * clamp01(igniteRamp) * combined;
}

/**
 * Draws the realistic stone-ringed hearth campfire (Taşları Çatarak Ateş Yakma):
 *  - Back fieldstones wedged tightly into a natural ring
 *  - Glowing ash/ember bed & criss-crossed split oak logs stacked teepee-style inside
 *  - Natural ignition sequence (fireIgniteT: 0 -> 1): flint sparks catching dry tinder,
 *    glowing red-orange embers building, small flames licking up the crossed sticks,
 *    then settling into a warm cozy steady fire
 *  - Front fieldstones cleanly overlapping the base of the logs for genuine 3D depth!
 */
export function drawMeadowCampfire(
  ctx: CanvasRenderingContext2D,
  fireX: number,
  fireY: number,
  H: number,
  alpha: number,
  windTime: number,
  windStrength: number,
  fireIgniteT = 1,
  fireFlameStrength = 1
): number {
  if (alpha <= 0.01) return 0;

  const ignite = clamp01(fireIgniteT);
  const fs = clamp01(fireFlameStrength);
  const emberMode = 1 - fs;
  const sparkBurst = Math.sin(clamp01(ignite / 0.42) * Math.PI) * (0.25 + 0.75 * fs);
  const emberLevel = smoothstep(0.14, 0.68, ignite);
  const flameLevel = smoothstep(0.26, 0.92, ignite) * fs;
  const fireGlow = computeFireFlicker(alpha, ignite, windTime, fs);
  const emberPulse = 0.88 + 0.12 * Math.sin(windTime * 1.95 + 0.4);
  const flicker = lerp(
    emberPulse,
    0.85 +
      0.1 * Math.sin(windTime * 7.4) +
      0.06 * Math.sin(windTime * 13.7 + 1.2) +
      0.04 * Math.cos(windTime * 21.1),
    fs
  );

  ctx.save();
  ctx.globalAlpha = alpha;

  // 1. Grounded hearth contact shadow beneath stone circle
  ctx.fillStyle = 'rgba(8, 7, 5, 0.42)';
  ctx.beginPath();
  ctx.ellipse(fireX, fireY + H * 0.012, H * 0.125, H * 0.036, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. Warm radiant amber (or calm crimson-amber ember) firelight spilling across surrounding grass/stone
  if (fireGlow > 0.01) {
    const glowR = H * (0.26 + 0.2 * flameLevel + 0.06 * emberMode * emberLevel);
    const grassGlow = ctx.createRadialGradient(fireX, fireY - H * 0.01, H * 0.01, fireX, fireY, glowR);
    const gMidG = Math.round(lerp(168, 112, emberMode));
    const gMidB = Math.round(lerp(62, 30, emberMode));
    grassGlow.addColorStop(0, `rgba(255, ${gMidG}, ${gMidB}, ${(0.36 * fireGlow).toFixed(3)})`);
    grassGlow.addColorStop(0.42, `rgba(232, ${Math.round(lerp(118, 72, emberMode))}, ${Math.round(lerp(32, 18, emberMode))}, ${(0.16 * fireGlow).toFixed(3)})`);
    grassGlow.addColorStop(0.78, `rgba(204, ${Math.round(lerp(88, 50, emberMode))}, 16, ${(0.05 * fireGlow).toFixed(3)})`);
    grassGlow.addColorStop(1, 'rgba(180, 56, 12, 0)');
    ctx.fillStyle = grassGlow;
    ctx.beginPath();
    ctx.ellipse(fireX, fireY + H * 0.004, glowR, glowR * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const drawFieldstone = (ox: number, oy: number, rx: number, ry: number, rot: number, shade: number) => {
    const sx = fireX + ox * H;
    const sy = fireY + oy * H;
    const w = rx * H;
    const h = ry * H;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(rot);
    // Tight grounded AO contact crevice directly beneath each fieldstone
    ctx.fillStyle = 'rgba(4, 4, 3, 0.62)';
    ctx.beginPath();
    ctx.ellipse(0, h * 0.42, w * 1.04, h * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();
    // Stone base
    const sg = ctx.createLinearGradient(0, -h, 0, h);
    sg.addColorStop(0, `rgb(${Math.round(96 * shade)}, ${Math.round(90 * shade)}, ${Math.round(80 * shade)})`);
    sg.addColorStop(0.55, `rgb(${Math.round(68 * shade)}, ${Math.round(64 * shade)}, ${Math.round(56 * shade)})`);
    sg.addColorStop(1, `rgb(${Math.round(40 * shade)}, ${Math.round(37 * shade)}, ${Math.round(33 * shade)})`);
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.ellipse(0, 0, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
    // Subtle sky/rim top edge glint
    ctx.strokeStyle = 'rgba(218, 210, 194, 0.18)';
    ctx.lineWidth = Math.max(0.75, H * 0.003);
    ctx.beginPath();
    ctx.ellipse(0, -h * 0.12, w * 0.82, h * 0.66, 0, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    // Warm firelight glow bouncing off the inner face of each stone
    if (fireGlow > 0.02) {
      ctx.fillStyle = `rgba(255, 154, 58, ${(0.38 * fireGlow).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(-ox * H * 0.14, -h * 0.24, w * 0.64, h * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  // 3. Back-arc weathered fieldstones wedged tightly behind the firewood
  const backStones = [
    [-0.078, -0.008, 0.026, 0.016, 0.16, 0.92],
    [-0.046, -0.02, 0.025, 0.015, -0.1, 0.85],
    [0.0, -0.024, 0.028, 0.015, 0.04, 0.82],
    [0.048, -0.019, 0.025, 0.015, 0.12, 0.86],
    [0.079, -0.007, 0.026, 0.016, -0.14, 0.92],
  ];
  for (const [ox, oy, rx, ry, rot, sh] of backStones) {
    drawFieldstone(ox, oy, rx, ry, rot, sh);
  }

  // 4. Dark ash & dry kindling tinder bed inside the stone ring
  ctx.fillStyle = 'rgb(28, 20, 15)';
  ctx.beginPath();
  ctx.ellipse(fireX, fireY - H * 0.002, H * 0.068, H * 0.022, 0, 0, Math.PI * 2);
  ctx.fill();

  // Glowing coal/ember core — glows lively gold-orange with flames, or serene crimson-orange in Sakin Kor!
  if (emberLevel > 0.02) {
    const coalGrad = ctx.createRadialGradient(
      fireX,
      fireY - H * 0.003,
      H * 0.004,
      fireX,
      fireY,
      H * (0.038 + 0.024 * emberLevel)
    );
    const coreG = Math.round(lerp(232, 134, emberMode));
    const coreB = Math.round(lerp(128, 42, emberMode));
    const midG = Math.round(lerp(118, 66, emberMode));
    coalGrad.addColorStop(0, `rgba(255, ${coreG}, ${coreB}, ${(0.95 * emberLevel * flicker).toFixed(3)})`);
    coalGrad.addColorStop(0.52, `rgba(244, ${midG}, 20, ${(0.88 * emberLevel * flicker).toFixed(3)})`);
    coalGrad.addColorStop(1, 'rgba(156, 32, 8, 0)');
    ctx.fillStyle = coalGrad;
    ctx.beginPath();
    ctx.ellipse(fireX, fireY - H * 0.002, H * 0.058, H * 0.02, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle individual glowing red-orange ember chunks clearly visible during Sakin Kor
    if (emberMode > 0.12) {
      const coalDots = [
        [-0.024, 0.002, 0.007, 0.4],
        [-0.008, -0.004, 0.0085, 1.6],
        [0.011, 0.003, 0.008, 2.9],
        [0.025, -0.001, 0.0065, 4.1],
        [0.0, 0.005, 0.0075, 5.2],
      ];
      for (const [cx, cy, cr, ph] of coalDots) {
        const pulse = 0.65 + 0.35 * Math.sin(windTime * 2.1 + ph);
        ctx.fillStyle = `rgba(255, ${Math.round(88 + 52 * pulse)}, 24, ${(0.85 * emberMode * emberLevel * pulse).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(fireX + cx * H, fireY + cy * H, cr * H * 1.2, cr * H * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 5. Criss-crossed split firewood logs stacked teepee-style cleanly inside the ring
  const logs = [
    [-0.062, 0.006, 0.054, -0.024, 0.015],
    [0.062, 0.007, -0.052, -0.025, 0.015],
    [-0.034, 0.01, 0.034, -0.032, 0.012],
    [0.03, 0.011, -0.022, -0.031, 0.012],
  ];
  ctx.lineCap = 'round';
  for (const [x1, y1, x2, y2, w] of logs) {
    ctx.strokeStyle = 'rgb(44, 27, 16)';
    ctx.lineWidth = Math.max(2.1, H * w);
    ctx.beginPath();
    ctx.moveTo(fireX + x1 * H, fireY + y1 * H);
    ctx.lineTo(fireX + x2 * H, fireY + y2 * H);
    ctx.stroke();

    // Glowing charred amber/crimson underside where logs rest over the embers
    if (emberLevel > 0.1) {
      ctx.strokeStyle = `rgba(255, ${Math.round(lerp(146, 92, emberMode))}, ${Math.round(lerp(48, 22, emberMode))}, ${(0.48 * emberLevel * flicker).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.9, H * w * 0.34);
      ctx.beginPath();
      ctx.moveTo(fireX + lerp(x1, x2, 0.25) * H, fireY + lerp(y1, y2, 0.25) * H);
      ctx.lineTo(fireX + lerp(x1, x2, 0.72) * H, fireY + lerp(y1, y2, 0.72) * H);
      ctx.stroke();
    }
  }

  // 6. Thin curling wood smoke rising softly from kindling, flames & especially calm Sakin Kor embers!
  const windLean = (0.3 + windStrength * 0.42) * H * 0.02;
  const smokeAlpha = Math.max(sparkBurst * 0.22, flameLevel * 0.16, emberLevel * emberMode * 0.27);
  if (smokeAlpha > 0.015) {
    for (let s = 0; s < 2; s++) {
      ctx.strokeStyle = `rgba(232, 228, 220, ${(smokeAlpha * (s === 0 ? 1 : 0.62)).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.6, H * (s === 0 ? 0.014 : 0.021));
      ctx.beginPath();
      ctx.moveTo(fireX + windLean * 0.4, fireY - H * (0.032 + 0.038 * flameLevel));
      ctx.bezierCurveTo(
        fireX + windLean * 1.6 + Math.sin(windTime * 1.25 + s * 2.1) * H * 0.016,
        fireY - H * 0.15,
        fireX + windLean * 2.9 + Math.cos(windTime * 0.98 + s * 1.7) * H * 0.022,
        fireY - H * 0.25,
        fireX + windLean * 4.1 + Math.sin(windTime * 0.76 + s) * H * 0.024,
        fireY - H * 0.35
      );
      ctx.stroke();
    }
  }

  // 7. Organic dancing flames (grow smoothly from small kindling licks into full warm fire)
  if (flameLevel > 0.02) {
    const flames = [
      { ox: -0.022, h: 0.058, w: 0.016, speed: 9.2, phase: 0.5 },
      { ox: 0.0, h: 0.094, w: 0.024, speed: 7.8, phase: 1.9 },
      { ox: 0.021, h: 0.064, w: 0.016, speed: 10.6, phase: 3.4 },
      { ox: -0.007, h: 0.048, w: 0.013, speed: 12.1, phase: 4.8 },
    ];
    for (const fl of flames) {
      const fx = fireX + fl.ox * H;
      const fh = H * fl.h * (0.24 + 0.76 * flameLevel) * (0.82 + 0.24 * Math.sin(windTime * fl.speed + fl.phase));
      const fw = H * fl.w * (0.55 + 0.45 * flameLevel);
      const tipX = fx + windLean * 0.85 + Math.sin(windTime * (fl.speed * 1.15) + fl.phase) * H * 0.01;
      const fGrad = ctx.createLinearGradient(fx, fireY - H * 0.006, tipX, fireY - fh);
      fGrad.addColorStop(0.0, 'rgba(255, 114, 22, 0.94)');
      fGrad.addColorStop(0.45, 'rgba(255, 192, 56, 0.88)');
      fGrad.addColorStop(0.82, 'rgba(255, 242, 162, 0.6)');
      fGrad.addColorStop(1.0, 'rgba(255, 248, 200, 0.05)');
      ctx.fillStyle = fGrad;
      ctx.beginPath();
      ctx.moveTo(fx - fw, fireY - H * 0.004);
      ctx.quadraticCurveTo(fx - fw * 0.5, fireY - fh * 0.54, tipX, fireY - fh);
      ctx.quadraticCurveTo(fx + fw * 0.85, fireY - fh * 0.48, fx + fw, fireY - H * 0.004);
      ctx.closePath();
      ctx.fill();
    }
  }

  // 8. Ignition flint sparks burst (during early fireIgniteT) + steady rising ember sparks
  if (sparkBurst > 0.04) {
    for (let k = 0; k < 12; k++) {
      const ang = -Math.PI * 0.14 - (k / 11) * Math.PI * 0.72 + Math.sin(k * 3.1) * 0.14;
      const dist = H * (0.018 + (0.065 + (k % 3) * 0.028) * clamp01(ignite / 0.44));
      const sx = fireX + Math.cos(ang) * dist;
      const sy = fireY - H * 0.01 + Math.sin(ang) * dist * 0.82;
      ctx.fillStyle = `rgba(255, 238, 150, ${(sparkBurst * 0.95).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(0.95, H * 0.0042), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (flameLevel > 0.1) {
    for (let i = 0; i < 10; i++) {
      const cycle = (windTime * (0.42 + (i % 4) * 0.11) + i * 0.37) % 1;
      const sparkAlpha = Math.sin(cycle * Math.PI) * 0.88 * flameLevel;
      if (sparkAlpha <= 0.05) continue;
      const sx =
        fireX +
        Math.sin(i * 4.3 + cycle * 5.2) * H * 0.028 +
        windLean * cycle * 2.4;
      const sy = fireY - H * 0.03 - cycle * H * (0.18 + (i % 3) * 0.07);
      const sr = Math.max(0.85, H * 0.0042 * (1 - cycle * 0.45));
      ctx.fillStyle = `rgba(255, ${Math.round(215 - cycle * 80)}, 82, ${sparkAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 9. Front-arc fieldstones drawn OVER the lower log ends so the logs nestle inside the ring!
  const frontStones = [
    [-0.068, 0.012, 0.027, 0.016, 0.14, 1.0],
    [-0.026, 0.02, 0.029, 0.016, -0.06, 1.04],
    [0.024, 0.02, 0.028, 0.016, 0.08, 1.02],
    [0.068, 0.011, 0.026, 0.015, -0.12, 0.98],
  ];
  for (const [ox, oy, rx, ry, rot, sh] of frontStones) {
    drawFieldstone(ox, oy, rx, ry, rot, sh);
  }

  ctx.restore();
  return fireGlow;
}

/**
 * Helper: draws a solid, fully opaque, anatomically tapered cloth limb segment (upper arm or forearm)
 * from (x0, y0) to (x1, y1) with rounded joint caps and directional fabric shading.
 */
function drawTaperedSleeveSegment(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r0: number,
  r1: number,
  fillTop: string,
  fillBot: string,
  rimColor?: string,
  rimWidth = 1.0
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return;
  const nx = -dy / len;
  const ny = dx / len;
  const ux = dx / len;
  const uy = dy / len;

  // Slightly bulbous organic drape along lower edge of cloth sleeve
  const midX = (x0 + x1) * 0.5;
  const midY = (y0 + y1) * 0.5;
  const drape = (r0 + r1) * 0.12;

  const grad = ctx.createLinearGradient(
    midX + nx * r0,
    midY + ny * r0,
    midX - nx * r0,
    midY - ny * r0
  );
  grad.addColorStop(0, fillTop);
  grad.addColorStop(1, fillBot);

  ctx.save();
  ctx.fillStyle = grad;
  ctx.beginPath();
  // Top edge from shoulder/elbow to elbow/wrist
  ctx.moveTo(x0 + nx * r0, y0 + ny * r0);
  ctx.quadraticCurveTo(
    midX + nx * ((r0 + r1) * 0.52),
    midY + ny * ((r0 + r1) * 0.52),
    x1 + nx * r1,
    y1 + ny * r1
  );
  // Rounded end cap (elbow or wrist cuff)
  ctx.quadraticCurveTo(
    x1 + ux * r1 * 0.72,
    y1 + uy * r1 * 0.72,
    x1 - nx * r1,
    y1 - ny * r1
  );
  // Bottom hanging cloth edge returning to origin
  ctx.quadraticCurveTo(
    midX - nx * ((r0 + r1) * 0.52 + drape),
    midY - ny * ((r0 + r1) * 0.52 + drape),
    x0 - nx * r0,
    y0 - ny * r0
  );
  // Rounded origin cap (deltoid / elbow joint)
  ctx.quadraticCurveTo(
    x0 - ux * r0 * 0.85,
    y0 - uy * r0 * 0.85,
    x0 + nx * r0,
    y0 + ny * r0
  );
  ctx.closePath();
  ctx.fill();

  if (rimColor) {
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = rimWidth;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0 + nx * r0 * 0.92, y0 + ny * r0 * 0.92);
    ctx.quadraticCurveTo(
      midX + nx * ((r0 + r1) * 0.5),
      midY + ny * ((r0 + r1) * 0.5),
      x1 + nx * r1 * 0.9,
      y1 + ny * r1 * 0.9
    );
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws a natural, anatomically connected side-profile hand (palm, thumb & curled fingers)
 * anchored at wrist (wx, wy) reaching smoothly toward finger tip (fx, fy).
 */
function drawProfileHand(
  ctx: CanvasRenderingContext2D,
  wx: number,
  wy: number,
  angle: number,
  H: number,
  tones: PaletteTones,
  fireGlow: number,
  isFarHand = false
): { fingerX: number; fingerY: number } {
  const palmLen = H * 0.032;
  const palmH = H * 0.0155;

  ctx.save();
  ctx.translate(wx, wy);
  ctx.rotate(angle);

  // Palm & back of hand
  ctx.fillStyle = isFarHand ? tones.skinShade : tones.skinBase;
  ctx.beginPath();
  ctx.moveTo(-H * 0.004, -palmH * 0.62);
  ctx.quadraticCurveTo(palmLen * 0.55, -palmH * 0.72, palmLen * 0.98, -palmH * 0.18);
  ctx.quadraticCurveTo(palmLen * 1.12, palmH * 0.2, palmLen * 0.78, palmH * 0.58);
  ctx.quadraticCurveTo(palmLen * 0.3, palmH * 0.74, -H * 0.004, palmH * 0.56);
  ctx.closePath();
  ctx.fill();

  // Subtle curled thumb & index pinch contour on near hand
  if (!isFarHand) {
    ctx.fillStyle = tones.skinLit;
    ctx.beginPath();
    ctx.ellipse(palmLen * 0.56, -palmH * 0.28, palmLen * 0.34, palmH * 0.28, -0.18, 0, Math.PI * 2);
    ctx.fill();

    // Gentle shadow beneath curled lower fingers
    ctx.fillStyle = tones.skinShade;
    ctx.beginPath();
    ctx.ellipse(palmLen * 0.72, palmH * 0.32, palmLen * 0.28, palmH * 0.24, 0.15, 0, Math.PI * 2);
    ctx.fill();
  }

  if (fireGlow > 0.04) {
    ctx.fillStyle = `rgba(255, 188, 96, ${(0.36 * fireGlow).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(palmLen * 0.65, 0, palmLen * 0.42, palmH * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Exact thumb/index pinch coordinate in world space
  const pinchDist = palmLen * 0.92;
  return {
    fingerX: wx + Math.cos(angle) * pinchDist,
    fingerY: wy + Math.sin(angle) * pinchDist + H * 0.002,
  };
}

/**
 * Draws the dervish's anatomically connected neck, collar-rooted nape, side/3-4 profile face,
 * dignified silver-white beard, sculpted multi-layered white sarık (ZERO flat dark hole on top!),
 * and wind-swaying taylesan — strictly pivoted at (neckPivotX, neckPivotY) right inside the torso collar
 * so the head can NEVER detach or float during breathing, bowing, reading, eating, or sleeping!
 */
function drawConnectedHeadAndNeck(
  ctx: CanvasRenderingContext2D,
  neckPivotX: number,
  neckPivotY: number,
  H: number,
  headTilt: number, // positive = bowed forward/downward toward lap
  collarAngle: number, // torso shoulder axis angle (0 for seated, ~-PI*0.44 for reclining nap)
  collarColor: string,
  collarShade: string,
  fireGlow: number,
  windTime: number,
  windStrength: number,
  tones: PaletteTones,
  palette: AtmospherePalette,
  isSleeping = false
): { mouthX: number; mouthY: number } {
  const rim = palette.rimIntensity;
  // Head center sits directly atop the anatomical neck in local pivot coordinates
  const neckH = H * 0.044;
  const headCX = H * 0.006;
  const headCY = -neckH - H * 0.042;
  const rx = H * 0.05;
  const ry = H * 0.056;

  ctx.save();
  ctx.translate(neckPivotX, neckPivotY);

  // =========================================================================
  // 1. OPAQUE STAND-UP COLLAR BASE (HÂKİM YAKA) FUSED FLUSH INTO SHOULDERS
  // =========================================================================
  ctx.save();
  ctx.rotate(collarAngle);
  ctx.fillStyle = collarColor;
  ctx.beginPath();
  ctx.moveTo(-H * 0.046, H * 0.024);
  ctx.quadraticCurveTo(-H * 0.036, -H * 0.008, -H * 0.024, -H * 0.014);
  ctx.lineTo(H * 0.034, -H * 0.01);
  ctx.quadraticCurveTo(H * 0.046, H * 0.004, H * 0.052, H * 0.028);
  ctx.quadraticCurveTo(H * 0.004, H * 0.042, -H * 0.046, H * 0.024);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Now rotate neck + head together around the exact collar/neck pivot!
  ctx.rotate(headTilt);

  // =========================================================================
  // 2. SOLID ANATOMICAL NECK & NAPE (ROOTED DEEP INSIDE COLLAR — ZERO GAP!)
  // =========================================================================
  const neckGrad = ctx.createLinearGradient(-H * 0.028, 0, H * 0.032, 0);
  neckGrad.addColorStop(0, tones.skinDeep);
  neckGrad.addColorStop(0.55, tones.skinShade);
  neckGrad.addColorStop(1, tones.skinBase);

  ctx.fillStyle = neckGrad;
  ctx.beginPath();
  // Back of nape rising smoothly from well inside the collar up into the skull base
  ctx.moveTo(-H * 0.028, H * 0.016);
  ctx.quadraticCurveTo(-H * 0.03, -neckH * 0.55, -H * 0.022, headCY + ry * 0.32);
  // Across skull base to throat & front neck
  ctx.lineTo(H * 0.03, headCY + ry * 0.45);
  ctx.quadraticCurveTo(H * 0.028, -neckH * 0.4, H * 0.032, H * 0.018);
  ctx.quadraticCurveTo(H * 0.002, H * 0.026, -H * 0.028, H * 0.016);
  ctx.closePath();
  ctx.fill();

  // Subtle jaw shadow cast onto upper throat for crisp 3D depth
  ctx.fillStyle = 'rgba(28, 16, 10, 0.28)';
  ctx.beginPath();
  ctx.ellipse(H * 0.006, headCY + ry * 0.58, H * 0.026, H * 0.013, 0.14, 0, Math.PI * 2);
  ctx.fill();

  // Collar front rim overlapping base of throat cleanly
  ctx.strokeStyle = collarShade;
  ctx.lineWidth = Math.max(1.2, H * 0.0068);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-H * 0.032, H * 0.006);
  ctx.quadraticCurveTo(H * 0.002, H * 0.016, H * 0.036, H * 0.004);
  ctx.stroke();

  // =========================================================================
  // 3. FLOWING WHITE TAYLESAN (TURBAN CLOTH TAIL DRAPED OVER NAPE)
  // =========================================================================
  const taySway = isSleeping
    ? Math.sin(windTime * 1.1) * H * 0.002
    : Math.sin(windTime * (1.8 + windStrength * 0.45)) * H * 0.007 * windStrength;

  const tayGrad = ctx.createLinearGradient(
    headCX - rx * 0.45,
    headCY,
    headCX - rx * 1.25,
    headCY + ry * 1.35
  );
  tayGrad.addColorStop(
    0,
    `rgb(${Math.round(tones.ivoryR * 0.92)}, ${Math.round(tones.ivoryG * 0.89)}, ${Math.round(tones.ivoryB * 0.82)})`
  );
  tayGrad.addColorStop(
    1,
    `rgb(${Math.round(tones.ivoryR * 0.72)}, ${Math.round(tones.ivoryG * 0.68)}, ${Math.round(tones.ivoryB * 0.62)})`
  );

  ctx.fillStyle = tayGrad;
  ctx.beginPath();
  ctx.moveTo(headCX - rx * 0.56, headCY - ry * 0.02);
  ctx.bezierCurveTo(
    headCX - rx * 1.08 + taySway * 0.35,
    headCY + ry * 0.45,
    headCX - rx * 1.28 + taySway * 0.85,
    headCY + ry * 1.04,
    headCX - rx * 1.14 + taySway,
    headCY + ry * 1.42
  );
  ctx.quadraticCurveTo(
    headCX - rx * 0.82 + taySway * 0.65,
    headCY + ry * 1.48,
    headCX - rx * 0.64 + taySway * 0.35,
    headCY + ry * 1.2
  );
  ctx.bezierCurveTo(
    headCX - rx * 0.46,
    headCY + ry * 0.76,
    headCX - rx * 0.34,
    headCY + ry * 0.32,
    headCX - rx * 0.24,
    headCY + ry * 0.06
  );
  ctx.closePath();
  ctx.fill();

  // Delicate taylesan fold crease
  ctx.strokeStyle = 'rgba(56, 44, 34, 0.22)';
  ctx.lineWidth = Math.max(0.7, H * 0.0032);
  ctx.beginPath();
  ctx.moveTo(headCX - rx * 0.55, headCY + ry * 0.22);
  ctx.quadraticCurveTo(
    headCX - rx * 0.9 + taySway * 0.5,
    headCY + ry * 0.82,
    headCX - rx * 0.92 + taySway * 0.8,
    headCY + ry * 1.32
  );
  ctx.stroke();

  // =========================================================================
  // 4. ANATOMICAL SIDE / 3-4 PROFILE CRANIUM, BROW, NOSE, CHEEK & EAR
  // =========================================================================
  const faceGrad = ctx.createLinearGradient(headCX - rx * 0.5, headCY - ry * 0.1, headCX + rx * 0.9, headCY + ry * 0.4);
  faceGrad.addColorStop(0, tones.skinShade);
  faceGrad.addColorStop(0.55, tones.skinBase);
  faceGrad.addColorStop(1, tones.skinLit);

  ctx.fillStyle = faceGrad;
  ctx.beginPath();
  // Temple/forehead emerging naturally below the sarık wrap
  ctx.moveTo(headCX + rx * 0.42, headCY - ry * 0.14);
  // Brow ridge curving gracefully down to nose bridge and tip
  ctx.quadraticCurveTo(headCX + rx * 0.72, headCY - ry * 0.02, headCX + rx * 0.78, headCY + ry * 0.1);
  ctx.quadraticCurveTo(headCX + rx * 0.94, headCY + ry * 0.26, headCX + rx * 0.86, headCY + ry * 0.34);
  // Under-nose philtrum, serene lips & chin
  ctx.quadraticCurveTo(headCX + rx * 0.72, headCY + ry * 0.38, headCX + rx * 0.74, headCY + ry * 0.48);
  ctx.quadraticCurveTo(headCX + rx * 0.72, headCY + ry * 0.64, headCX + rx * 0.52, headCY + ry * 0.72);
  // Jawline back toward ear and skull base
  ctx.quadraticCurveTo(headCX + rx * 0.02, headCY + ry * 0.78, headCX - rx * 0.44, headCY + ry * 0.42);
  ctx.quadraticCurveTo(headCX - rx * 0.62, headCY + ry * 0.08, headCX - rx * 0.46, headCY - ry * 0.22);
  ctx.closePath();
  ctx.fill();

  // Serene closed/downcast contemplative eyelid & brow shadow
  ctx.strokeStyle = tones.skinDeep;
  ctx.lineWidth = Math.max(0.9, H * 0.0046);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(headCX + rx * 0.42, headCY + ry * 0.12);
  ctx.quadraticCurveTo(headCX + rx * 0.56, headCY + ry * 0.16, headCX + rx * 0.66, headCY + ry * 0.13);
  ctx.stroke();

  // Subtle grey eyebrow above eye
  ctx.strokeStyle = tones.beardShade;
  ctx.lineWidth = Math.max(1.0, H * 0.0052);
  ctx.beginPath();
  ctx.moveTo(headCX + rx * 0.38, headCY + ry * 0.03);
  ctx.quadraticCurveTo(headCX + rx * 0.56, headCY + ry * 0.0, headCX + rx * 0.7, headCY + ry * 0.05);
  ctx.stroke();

  // Subtle side-profile ear tucked beside temple
  ctx.fillStyle = tones.skinShade;
  ctx.beginPath();
  ctx.ellipse(headCX - rx * 0.18, headCY + ry * 0.24, rx * 0.12, ry * 0.18, -0.1, 0, Math.PI * 2);
  ctx.fill();

  // Warm campfire illumination along forehead, nose bridge & cheek
  if (fireGlow > 0.02) {
    ctx.strokeStyle = `rgba(255, 184, 92, ${(0.58 * fireGlow).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.2, H * 0.006);
    ctx.beginPath();
    ctx.moveTo(headCX + rx * 0.52, headCY - ry * 0.08);
    ctx.quadraticCurveTo(headCX + rx * 0.76, headCY + ry * 0.08, headCX + rx * 0.87, headCY + ry * 0.28);
    ctx.quadraticCurveTo(headCX + rx * 0.78, headCY + ry * 0.44, headCX + rx * 0.64, headCY + ry * 0.62);
    ctx.stroke();
  }

  // =========================================================================
  // 5. DIGNIFIED SILVER-WHITE / SALT-AND-PEPPER BEARD (AK / KIR SAKAL)
  // =========================================================================
  const beardGrad = ctx.createLinearGradient(
    headCX - rx * 0.15,
    headCY + ry * 0.28,
    headCX + rx * 0.72,
    headCY + ry * 0.95
  );
  beardGrad.addColorStop(0, tones.beardShade);
  beardGrad.addColorStop(0.5, tones.beardMid);
  beardGrad.addColorStop(1, tones.beardLit);

  ctx.fillStyle = beardGrad;
  ctx.beginPath();
  // Starts naturally from sideburn/cheek, wraps moustache & full dignified rounded chin beard
  ctx.moveTo(headCX - rx * 0.14, headCY + ry * 0.26);
  ctx.quadraticCurveTo(headCX + rx * 0.18, headCY + ry * 0.42, headCX + rx * 0.46, headCY + ry * 0.4);
  ctx.quadraticCurveTo(headCX + rx * 0.72, headCY + ry * 0.4, headCX + rx * 0.77, headCY + ry * 0.54);
  ctx.quadraticCurveTo(headCX + rx * 0.76, headCY + ry * 0.84, headCX + rx * 0.46, headCY + ry * 0.96);
  ctx.quadraticCurveTo(headCX + rx * 0.14, headCY + ry * 1.0, headCX - rx * 0.08, headCY + ry * 0.78);
  ctx.quadraticCurveTo(headCX - rx * 0.26, headCY + ry * 0.56, headCX - rx * 0.14, headCY + ry * 0.26);
  ctx.closePath();
  ctx.fill();

  // Subtle fine silver beard contour lines
  ctx.strokeStyle = `rgba(255, 248, 236, ${(0.24 + rim * 0.16).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.75, H * 0.0032);
  ctx.beginPath();
  ctx.moveTo(headCX + rx * 0.48, headCY + ry * 0.56);
  ctx.quadraticCurveTo(headCX + rx * 0.58, headCY + ry * 0.76, headCX + rx * 0.42, headCY + ry * 0.92);
  ctx.moveTo(headCX + rx * 0.22, headCY + ry * 0.54);
  ctx.quadraticCurveTo(headCX + rx * 0.3, headCY + ry * 0.76, headCX + rx * 0.2, headCY + ry * 0.9);
  ctx.stroke();

  // =========================================================================
  // 6. SCULPTED MULTI-LAYERED WHITE SARIK (NATURAL VOLUME — NO TOP DARK HOLE!)
  // =========================================================================
  const iR = tones.ivoryR;
  const iG = tones.ivoryG;
  const iB = tones.ivoryB;

  const sarikBright = `rgb(${Math.min(255, iR + 24)}, ${Math.min(255, iG + 20)}, ${Math.min(255, iB + 14)})`;
  const sarikMid = `rgb(${Math.round(iR * 0.9)}, ${Math.round(iG * 0.87)}, ${Math.round(iB * 0.8)})`;
  const sarikShade = `rgb(${Math.round(iR * 0.68)}, ${Math.round(iG * 0.64)}, ${Math.round(iB * 0.57)})`;

  // 6a. Upper domed crown of wrapped turban (gentle rounded ivory/warm-linen dome, NOT a black hole!)
  const crownGrad = ctx.createRadialGradient(
    headCX + rx * 0.22,
    headCY - ry * 0.72,
    rx * 0.1,
    headCX - rx * 0.06,
    headCY - ry * 0.46,
    rx * 0.92
  );
  crownGrad.addColorStop(0, sarikBright);
  crownGrad.addColorStop(0.55, sarikMid);
  crownGrad.addColorStop(1, sarikShade);

  ctx.fillStyle = crownGrad;
  ctx.beginPath();
  ctx.moveTo(headCX - rx * 0.84, headCY - ry * 0.24);
  ctx.bezierCurveTo(
    headCX - rx * 0.86,
    headCY - ry * 0.88,
    headCX - rx * 0.22,
    headCY - ry * 1.12,
    headCX + rx * 0.28,
    headCY - ry * 0.96
  );
  ctx.bezierCurveTo(
    headCX + rx * 0.74,
    headCY - ry * 0.82,
    headCX + rx * 0.92,
    headCY - ry * 0.44,
    headCX + rx * 0.84,
    headCY - ry * 0.16
  );
  ctx.quadraticCurveTo(headCX, headCY - ry * 0.02, headCX - rx * 0.84, headCY - ry * 0.24);
  ctx.closePath();
  ctx.fill();

  // 6b. Middle sculpted cloth fold band wrapping obliquely across crown
  const midBandGrad = ctx.createLinearGradient(
    headCX - rx * 0.9,
    headCY - ry * 0.1,
    headCX + rx * 0.9,
    headCY - ry * 0.6
  );
  midBandGrad.addColorStop(0, sarikShade);
  midBandGrad.addColorStop(0.45, sarikMid);
  midBandGrad.addColorStop(1, sarikBright);

  ctx.fillStyle = midBandGrad;
  ctx.beginPath();
  ctx.moveTo(headCX - rx * 0.92, headCY - ry * 0.06);
  ctx.bezierCurveTo(
    headCX - rx * 0.52,
    headCY - ry * 0.56,
    headCX + rx * 0.24,
    headCY - ry * 0.72,
    headCX + rx * 0.86,
    headCY - ry * 0.42
  );
  ctx.quadraticCurveTo(
    headCX + rx * 0.94,
    headCY - ry * 0.16,
    headCX + rx * 0.76,
    headCY - ry * 0.04
  );
  ctx.bezierCurveTo(
    headCX + rx * 0.18,
    headCY - ry * 0.26,
    headCX - rx * 0.42,
    headCY - ry * 0.14,
    headCX - rx * 0.84,
    headCY + ry * 0.16
  );
  ctx.quadraticCurveTo(headCX - rx * 1.0, headCY + ry * 0.08, headCX - rx * 0.92, headCY - ry * 0.06);
  ctx.closePath();
  ctx.fill();

  // 6c. Lower brow-hugging turban wrap hugging the forehead & nape snugly
  const lowerBandGrad = ctx.createLinearGradient(
    headCX - rx * 0.88,
    headCY + ry * 0.12,
    headCX + rx * 0.82,
    headCY - ry * 0.18
  );
  lowerBandGrad.addColorStop(0, sarikShade);
  lowerBandGrad.addColorStop(0.55, sarikMid);
  lowerBandGrad.addColorStop(1, sarikBright);

  ctx.fillStyle = lowerBandGrad;
  ctx.beginPath();
  ctx.moveTo(headCX - rx * 0.86, headCY + ry * 0.18);
  ctx.bezierCurveTo(
    headCX - rx * 0.42,
    headCY - ry * 0.12,
    headCX + rx * 0.26,
    headCY - ry * 0.34,
    headCX + rx * 0.84,
    headCY - ry * 0.22
  );
  ctx.quadraticCurveTo(headCX + rx * 0.88, headCY - ry * 0.04, headCX + rx * 0.66, headCY + ry * 0.02);
  ctx.bezierCurveTo(
    headCX + rx * 0.18,
    headCY - ry * 0.1,
    headCX - rx * 0.34,
    headCY + ry * 0.12,
    headCX - rx * 0.74,
    headCY + ry * 0.32
  );
  ctx.quadraticCurveTo(headCX - rx * 0.92, headCY + ry * 0.3, headCX - rx * 0.86, headCY + ry * 0.18);
  ctx.closePath();
  ctx.fill();

  // Crisp subtle shadow creases defining the overlapping linen folds
  ctx.strokeStyle = 'rgba(48, 36, 26, 0.28)';
  ctx.lineWidth = Math.max(0.85, H * 0.004);
  ctx.beginPath();
  ctx.moveTo(headCX - rx * 0.82, headCY - ry * 0.08);
  ctx.quadraticCurveTo(headCX - rx * 0.06, headCY - ry * 0.52, headCX + rx * 0.78, headCY - ry * 0.38);
  ctx.moveTo(headCX - rx * 0.82, headCY + ry * 0.16);
  ctx.quadraticCurveTo(headCX - rx * 0.08, headCY - ry * 0.18, headCX + rx * 0.76, headCY - ry * 0.18);
  ctx.stroke();

  // Sunlit rim & warm firelight catch along the upper-front curve of the sarık
  ctx.strokeStyle =
    fireGlow > 0.08
      ? `rgba(255, 206, 128, ${(0.38 + fireGlow * 0.45).toFixed(3)})`
      : rgbStr(palette.rimLight, rim * 0.78);
  ctx.lineWidth = Math.max(1.0, H * 0.0052);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(headCX - rx * 0.48, headCY - ry * 0.86);
  ctx.quadraticCurveTo(headCX + rx * 0.34, headCY - ry * 0.98, headCX + rx * 0.82, headCY - ry * 0.38);
  ctx.stroke();

  ctx.restore();

  // Compute world-space mouth coordinates from exact neck pivot + headTilt for eating/drinking alignment
  const localMouthX = headCX + rx * 0.74;
  const localMouthY = headCY + ry * 0.5;
  const cosT = Math.cos(headTilt);
  const sinT = Math.sin(headTilt);
  return {
    mouthX: neckPivotX + localMouthX * cosT - localMouthY * sinT,
    mouthY: neckPivotY + localMouthX * sinT + localMouthY * cosT,
  };
}

/**
 * Draws a finely proportioned, gravity-draped walnut wooden tesbih anchored STRICTLY to the
 * dervish's right thumb/index fingertip (fingerX, fingerY).
 * Soft natural teardrop/catenary curve with delicate proportional beads — NEVER a stiff rod!
 */
function drawAnchoredTesbih(
  ctx: CanvasRenderingContext2D,
  fingerX: number,
  fingerY: number,
  H: number,
  tesbihPhase: number,
  tesbihActive: number,
  windTime: number,
  windStrength: number,
  palette: AtmospherePalette,
  fireGlow = 0
): void {
  const rim = palette.rimIntensity;
  // Refined, realistic human-hand proportion (~6.8% of standing height)
  const loopDrop = H * 0.068;
  const loopHalfW = H * 0.017;

  // Natural gentle pendulum curve & breeze sway
  const swayAngle =
    Math.sin(tesbihPhase - 0.7) * 0.14 * tesbihActive +
    Math.sin(windTime * (1.65 + windStrength * 0.4)) * 0.055 * windStrength;
  // Natural soft backward gravity lag from the hand forward reach
  const curveDrift = -H * 0.006 + swayAngle * H * 0.085;

  const botX = fingerX + curveDrift;
  const botY = fingerY + loopDrop;

  ctx.save();

  // Delicate braided cord curving gracefully down from fingertips
  ctx.strokeStyle = 'rgba(58, 36, 18, 0.75)';
  ctx.lineWidth = Math.max(0.65, H * 0.0026);
  ctx.beginPath();
  ctx.moveTo(fingerX - loopHalfW * 0.15, fingerY);
  ctx.bezierCurveTo(
    fingerX - loopHalfW * 1.05 + curveDrift * 0.35,
    fingerY + loopDrop * 0.46,
    fingerX - loopHalfW * 0.62 + curveDrift * 0.82,
    fingerY + loopDrop * 0.94,
    botX,
    botY
  );
  ctx.bezierCurveTo(
    fingerX + loopHalfW * 0.58 + curveDrift * 0.84,
    fingerY + loopDrop * 0.94,
    fingerX + loopHalfW * 0.98 + curveDrift * 0.38,
    fingerY + loopDrop * 0.46,
    fingerX + loopHalfW * 0.15,
    fingerY
  );
  ctx.stroke();

  // Proportional delicate walnut beads spaced organically along the soft catenary curve
  const beadR = Math.max(1.2, H * 0.0046);
  const fg = clamp01(fireGlow);
  const beadWood = `rgb(${Math.min(255, Math.round(92 + rim * 36 + fg * 42))},${Math.min(255, Math.round(52 + rim * 22 + fg * 20))},${Math.min(255, Math.round(28 + rim * 12 + fg * 6))})`;
  const beadGlint =
    fg > 0.06
      ? `rgba(255, 192, 92, ${Math.min(0.95, 0.52 + fg * 0.42).toFixed(3)})`
      : rgbStr(palette.rimLight, 0.58 + rim * 0.32);
  const beadCountPerSide = 6;
  const creep = (tesbihPhase / (Math.PI * 2)) % 1;

  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < beadCountPerSide; i++) {
      const rawU = (i + 0.35 + (side === 1 ? creep : 1 - creep) * 0.55) / beadCountPerSide;
      const u = Math.max(0.08, Math.min(0.94, rawU));
      // Natural teardrop curvature (fuller in lower belly, narrower near finger pinch)
      const belly = Math.sin(Math.pow(u, 0.85) * Math.PI);
      const bx =
        fingerX +
        side * (loopHalfW * (0.14 + belly * 0.82)) +
        curveDrift * Math.pow(u, 1.35);
      const by = fingerY + Math.pow(u, 0.95) * loopDrop;

      ctx.fillStyle = beadWood;
      ctx.beginPath();
      ctx.arc(bx, by, beadR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = beadGlint;
      ctx.beginPath();
      ctx.arc(bx + beadR * 0.28, by - beadR * 0.22, beadR * (0.35 + fg * 0.1), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Refined carved wooden imame at the bottom of the loop
  const imameLen = H * 0.017;
  const imameBotX = botX + Math.sin(swayAngle * 1.35 - 0.08) * imameLen;
  const imameBotY = botY + Math.cos(swayAngle * 1.35 - 0.08) * imameLen;

  ctx.strokeStyle = beadWood;
  ctx.lineWidth = Math.max(1.4, beadR * 1.38);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(botX, botY);
  ctx.lineTo(imameBotX, imameBotY);
  ctx.stroke();

  if (fg > 0.06) {
    ctx.strokeStyle = `rgba(255, 186, 86, ${(0.56 * fg).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.7, beadR * 0.45);
    ctx.beginPath();
    ctx.moveTo(botX + beadR * 0.35, botY + imameLen * 0.14);
    ctx.lineTo(imameBotX + beadR * 0.35, imameBotY - imameLen * 0.14);
    ctx.stroke();
  }

  // Fine soft silk tassel (püskül) swaying gently below imame
  const tasselLen = H * 0.018;
  const tasselTipX = imameBotX + Math.sin(swayAngle * 1.75 - 0.12) * tasselLen;
  const tasselTipY = imameBotY + Math.cos(swayAngle * 1.75 - 0.12) * tasselLen;
  ctx.strokeStyle = `rgba(${Math.round(142 + rim * 38)},${Math.round(104 + rim * 28)},${Math.round(60 + rim * 18)},0.84)`;
  ctx.lineWidth = Math.max(0.85, H * 0.0038);
  ctx.beginPath();
  ctx.moveTo(imameBotX, imameBotY);
  ctx.quadraticCurveTo(
    (imameBotX + tasselTipX) * 0.5 + curveDrift * 0.12,
    (imameBotY + tasselTipY) * 0.5,
    tasselTipX,
    tasselTipY
  );
  ctx.stroke();

  ctx.restore();
}

interface SeatedPoseKinematics {
  headTilt: number;
  rightElbowX: number;
  rightElbowY: number;
  rightWristX: number;
  rightWristY: number;
  rightHandAngle: number;
  leftElbowX: number;
  leftElbowY: number;
  leftWristX: number;
  leftWristY: number;
  leftHandAngle: number;
  showFarArm: boolean;
}

/**
 * Computes natural 2-segment articulated arm & head kinematics for each of the 4 seated poses,
 * anchored relative to (shoulderX, shoulderY) and (hipX, hipY) so elbows bend realistically
 * and hands sit naturally at lap/knee/chest height.
 */
function computeSeatedPoseKinematics(
  pose: ActiveRestPose,
  shoulderX: number,
  shoulderY: number,
  hipX: number,
  hipY: number,
  centerX: number,
  groundY: number,
  H: number,
  breath: number,
  pullPulse: number,
  pageTurnProgress: number,
  biteArc: number,
  drinkArc: number,
  fireWarmBlend: number,
  windTime: number,
  estMouthX: number,
  estMouthY: number
): SeatedPoseKinematics {
  const sArmX = shoulderX + H * 0.002;
  const sArmY = shoulderY + H * 0.045;

  if (pose === 'reading') {
    // Grounded reading posture: woven heybe rests directly on his cross-legged lap as a soft rahle,
    // open leather book sits comfortably atop the heybe, and elbows/forearms rest naturally down
    // onto knees & heybe sides (ZERO floating mid-air arms!).
    const lapX = hipX + H * 0.145;
    const lapY = hipY - H * 0.068 + breath * 0.32;
    const lwX = lapX - H * 0.012;
    const lwY = lapY - H * 0.03;

    // Multi-stage natural page-turn wrist curve rising softly from the grounded right page margin
    const p = pageTurnProgress;
    let handLiftX = 0;
    let handLiftY = 0;
    let handTurnAngle = 0;
    if (p > 0.005 && p < 0.995) {
      const liftPhase = smoothstep(0.0, 0.24, p);
      const sweepPhase = smoothstep(0.22, 0.78, p);
      const returnPhase = smoothstep(0.76, 1.0, p);
      const arcUp = Math.sin(sweepPhase * Math.PI);
      const reachOut = liftPhase * (1 - returnPhase);
      handLiftX = H * (0.028 * reachOut - 0.064 * sweepPhase * (1 - returnPhase));
      handLiftY = -H * (0.016 * reachOut + 0.042 * arcUp);
      handTurnAngle = -0.32 * arcUp;
    }

    // Subtle contemplative line-following head micro-nod tilted gently toward lap book
    const readScan = Math.sin(windTime * 0.68) * 0.018 + Math.sin(windTime * 0.29) * 0.012;

    return {
      headTilt: 0.26 + readScan,
      rightElbowX: sArmX + H * 0.042 + handLiftX * 0.16,
      rightElbowY: hipY - H * 0.072 + breath * 0.35 + handLiftY * 0.25,
      rightWristX: lapX + H * 0.036 + handLiftX,
      rightWristY: lapY - H * 0.022 + handLiftY,
      rightHandAngle: -0.14 + handTurnAngle,
      leftElbowX: sArmX + H * 0.068,
      leftElbowY: hipY - H * 0.082 + breath * 0.35,
      leftWristX: lwX,
      leftWristY: lwY,
      leftHandAngle: -0.16,
      showFarArm: true,
    };
  }

  if (pose === 'eating') {
    const lapWX = shoulderX + H * 0.165;
    const lapWY = hipY - H * 0.078 + breath * 0.4;
    const mataraX = centerX + H * 0.225;
    const mataraY = groundY - H * 0.032;

    let rwX = lapWX;
    let rwY = lapWY;
    let rAngle = -0.14;
    let rElX = sArmX + H * 0.045;
    let rElY = hipY - H * 0.105 + breath * 0.4;

    if (biteArc > 0.01) {
      rwX = lerp(lapWX, estMouthX - H * 0.022, biteArc);
      rwY = lerp(lapWY, estMouthY + H * 0.014, biteArc);
      rElX = lerp(sArmX + H * 0.045, sArmX + H * 0.088, biteArc);
      rElY = lerp(hipY - H * 0.105, shoulderY + H * 0.14, biteArc);
      rAngle = lerp(-0.14, -0.62, biteArc);
    } else if (drinkArc > 0.01) {
      const lift = smoothstep(0, 0.36, drinkArc);
      rwX = lerp(mataraX - H * 0.015, estMouthX - H * 0.01, lift);
      rwY = lerp(mataraY, estMouthY + H * 0.012, lift);
      rElX = lerp(sArmX + H * 0.085, sArmX + H * 0.102, lift);
      rElY = lerp(hipY - H * 0.08, shoulderY + H * 0.135, lift);
      rAngle = lerp(0.18, -0.58, lift);
    }

    return {
      headTilt: 0.09 - drinkArc * 0.19,
      rightElbowX: rElX,
      rightElbowY: rElY,
      rightWristX: rwX,
      rightWristY: rwY,
      rightHandAngle: rAngle,
      leftElbowX: sArmX + H * 0.06,
      leftElbowY: hipY - H * 0.115,
      leftWristX: shoulderX + H * 0.14,
      leftWristY: hipY - H * 0.068,
      leftHandAngle: 0.12,
      showFarArm: false,
    };
  }

  if (pose === 'campfire') {
    // Organic alternation: sometimes holds palms out to warm near embers (fireWarmBlend -> 1),
    // sometimes lowers hands peacefully onto knees/lap to gaze at the glowing coals (fireWarmBlend -> 0)
    const wb = smoothstep(0, 1, fireWarmBlend);
    const warmSway = Math.sin(windTime * 1.45) * H * 0.006 * wb;
    const warmLift = Math.cos(windTime * 1.2) * H * 0.005 * wb;

    const restWX = shoulderX + H * 0.172;
    const restWY = hipY - H * 0.088 + breath * 0.45;
    const warmWX = shoulderX + H * 0.246 + warmSway;
    const warmWY = hipY - H * 0.145 + warmLift + breath * 0.4;

    const rwX = lerp(restWX, warmWX, wb);
    const rwY = lerp(restWY, warmWY, wb);
    return {
      headTilt: lerp(0.11, 0.075, wb),
      rightElbowX: lerp(sArmX + H * 0.044, sArmX + H * 0.082, wb),
      rightElbowY: lerp(hipY - H * 0.11, hipY - H * 0.128, wb) + breath * 0.4,
      rightWristX: rwX,
      rightWristY: rwY,
      rightHandAngle: lerp(0.06, -0.2, wb),
      leftElbowX: lerp(sArmX + H * 0.065, sArmX + H * 0.102, wb),
      leftElbowY: lerp(hipY - H * 0.118, hipY - H * 0.144, wb) + breath * 0.4,
      leftWristX: rwX - H * 0.014,
      leftWristY: rwY - H * (0.008 + 0.01 * wb),
      leftHandAngle: lerp(0.05, -0.24, wb),
      showFarArm: wb > 0.22,
    };
  }

  // Default: 'tesbih' — serene two-segment bent arm with hand resting naturally at lap/knee level
  const rwX = shoulderX + H * 0.182 - pullPulse * H * 0.008;
  const rwY = hipY - H * 0.098 - pullPulse * H * 0.011 + breath * 0.5;
  return {
    headTilt: 0.14 + pullPulse * 0.025,
    rightElbowX: sArmX + H * 0.044,
    rightElbowY: hipY - H * 0.115 + breath * 0.5,
    rightWristX: rwX,
    rightWristY: rwY,
    rightHandAngle: -0.06 - pullPulse * 0.14,
    leftElbowX: sArmX + H * 0.06,
    leftElbowY: hipY - H * 0.115,
    leftWristX: shoulderX + H * 0.145,
    leftWristY: hipY - H * 0.072,
    leftHandAngle: 0.1,
    showFarArm: false,
  };
}

/**
 * Draws the right-facing side/three-quarter profile dervish with:
 *  - 100% opaque layered Anatolian garments (natural rounded shoulders, curved spine, waist kuşak,
 *    volumetric cross-legged şalvar & knees — NO translucent/flat cone!),
 *  - Anatomically fused collar + solid neck + pivoted head/sarık/beard (ZERO floating gap!),
 *  - Two-segment articulated upper-arm + forearm sleeves & sculpted hand,
 *  - Smooth opaque kinematic blending between seated poses (tesbih, reading, eating, campfire).
 */
function drawSideProfileSeatedBody(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  groundY: number,
  H: number,
  sitProgress: number, // 0 = standing side profile, 1 = fully seated cross-legged on aba
  abaRemovedT: number, // 0 = wearing dark aba, 1 = dark aba removed showing opaque linen entari
  activePose: ActiveRestPose,
  prevPose: ActiveRestPose,
  poseBlend: number,
  alpha: number,
  fireGlow: number,
  params: RestSceneRenderParams,
  tones: PaletteTones
): void {
  if (alpha <= 0.01) return;

  const {
    tesbihPhase,
    tesbihActive,
    pageTurnProgress,
    eatingAction,
    eatingProgress,
    fireWarmBlend = 0.65,
    windTime,
    windStrength,
    palette,
    assets,
  } = params;

  const breath = Math.sin(windTime * 1.05) * H * 0.0028;

  // Individual prop weights (for smooth pose-to-pose transition WITHOUT translucent double-body!)
  const wTesbih =
    (activePose === 'tesbih' ? poseBlend : 0) + (prevPose === 'tesbih' ? 1 - poseBlend : 0);
  const wReading =
    (activePose === 'reading' ? poseBlend : 0) + (prevPose === 'reading' ? 1 - poseBlend : 0);
  const wEating =
    (activePose === 'eating' ? poseBlend : 0) + (prevPose === 'eating' ? 1 - poseBlend : 0);

  const pullPulse =
    wTesbih > 0.05 ? Math.pow(Math.max(0, Math.sin(tesbihPhase)), 2.5) * tesbihActive * wTesbih : 0;
  const activePageProgress = wReading > 0.05 ? pageTurnProgress : 0;
  const biteArc =
    wEating > 0.05 && eatingAction === 'bite' ? Math.sin(eatingProgress * Math.PI) * wEating : 0;
  const drinkArc =
    wEating > 0.05 && eatingAction === 'drink' ? Math.sin(eatingProgress * Math.PI) * wEating : 0;

  // =========================================================================
  // ANATOMICAL SKELETON HIERARCHY (HIP -> SPINE -> SHOULDER -> COLLAR/NECK PIVOT)
  // =========================================================================
  const hipX = centerX - H * lerp(0.02, 0.095, sitProgress);
  const hipY = groundY - H * lerp(0.45, 0.036, sitProgress);

  // Subtle forward bend midway while laying down the aba onto grass
  const bendMid = Math.sin(sitProgress * Math.PI) * 0.25;
  const shoulderX = hipX + H * (0.014 + bendMid * 0.13);
  const shoulderY = hipY - H * lerp(0.305, 0.318, sitProgress) + breath;

  // Exact collar/neck pivot fused directly at the top of the trapezius/shoulders!
  const neckPivotX = shoulderX + H * (0.014 + bendMid * 0.035);
  const neckPivotY = shoulderY - H * 0.004;

  // Rough mouth estimate for eating/drinking hand target before exact head transform
  const estMouthX = neckPivotX + H * 0.048;
  const estMouthY = neckPivotY - H * 0.054;

  // Blend kinematics smoothly between prevPose & activePose (if either is 'nap', use 'tesbih' neutral seated)
  const kActive = computeSeatedPoseKinematics(
    activePose === 'nap' ? 'tesbih' : activePose,
    shoulderX,
    shoulderY,
    hipX,
    hipY,
    centerX,
    groundY,
    H,
    breath,
    pullPulse,
    activePageProgress,
    biteArc,
    drinkArc,
    fireWarmBlend,
    windTime,
    estMouthX,
    estMouthY
  );
  const kPrev =
    poseBlend >= 0.995 || prevPose === activePose
      ? kActive
      : computeSeatedPoseKinematics(
          prevPose === 'nap' ? 'tesbih' : prevPose,
          shoulderX,
          shoulderY,
          hipX,
          hipY,
          centerX,
          groundY,
          H,
          breath,
          pullPulse,
          activePageProgress,
          biteArc,
          drinkArc,
          fireWarmBlend,
          windTime,
          estMouthX,
          estMouthY
        );

  const pb = smoothstep(0, 1, poseBlend);
  const seatedHeadTilt = lerp(kPrev.headTilt, kActive.headTilt, pb);
  const headTilt = lerp(0.04, seatedHeadTilt, sitProgress) + bendMid * 0.34;

  // Blend standing-lowering-aba reach into seated 2-segment arm pose
  const reachBlend = smoothstep(0.68, 0.96, sitProgress);
  const reachWristX = shoulderX + H * (0.14 + bendMid * 0.22);
  const reachWristY = lerp(hipY + H * 0.03, groundY - H * 0.045, bendMid * 2.1);
  const reachElbowX = shoulderX + H * (0.05 + bendMid * 0.09);
  const reachElbowY = shoulderY + H * 0.145;

  const rightElbowX = lerp(reachElbowX, lerp(kPrev.rightElbowX, kActive.rightElbowX, pb), reachBlend);
  const rightElbowY = lerp(reachElbowY, lerp(kPrev.rightElbowY, kActive.rightElbowY, pb), reachBlend);
  const rightWristX = lerp(reachWristX, lerp(kPrev.rightWristX, kActive.rightWristX, pb), reachBlend);
  const rightWristY = lerp(reachWristY, lerp(kPrev.rightWristY, kActive.rightWristY, pb), reachBlend);
  const rightHandAngle = lerp(0.32, lerp(kPrev.rightHandAngle, kActive.rightHandAngle, pb), reachBlend);

  const leftElbowX = lerp(kPrev.leftElbowX, kActive.leftElbowX, pb);
  const leftElbowY = lerp(kPrev.leftElbowY, kActive.leftElbowY, pb);
  const leftWristX = lerp(kPrev.leftWristX, kActive.leftWristX, pb);
  const leftWristY = lerp(kPrev.leftWristY, kActive.leftWristY, pb);
  const leftHandAngle = lerp(kPrev.leftHandAngle, kActive.leftHandAngle, pb);
  const showFarArm =
    reachBlend > 0.45 && (kActive.showFarArm || (poseBlend < 0.98 && kPrev.showFarArm));

  const wearingAba = abaRemovedT < 0.35;
  const garmentTop = wearingAba ? tones.abaMid : tones.entariLit;
  const garmentMid = wearingAba ? tones.abaDark : tones.entariMid;
  const garmentShade = wearingAba ? tones.abaDeep : tones.entariShade;
  const garmentDeep = wearingAba ? tones.abaDeep : tones.entariDeep;

  ctx.save();
  ctx.globalAlpha = alpha;

  // =========================================================================
  // 1. GROUNDED CONTACT SHADOW ON THE SPREAD ABA BENEATH SEATED DERVISH
  // =========================================================================
  if (sitProgress > 0.35) {
    const shAlpha = smoothstep(0.35, 0.9, sitProgress) * 0.48;
    ctx.fillStyle = `rgba(6, 5, 4, ${shAlpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(hipX + H * 0.085, groundY + H * 0.012, H * 0.22, H * 0.033, 0, 0, Math.PI * 2);
    ctx.fill();
    // Crisp dark contact AO right along the hip & crossed-shin seam on the aba
    ctx.fillStyle = `rgba(3, 2, 2, ${(shAlpha * 1.25).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(hipX + H * 0.08, groundY + H * 0.011, H * 0.175, H * 0.016, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // =========================================================================
  // 2. FAR-SIDE (LEFT) ARTICULATED ARM & HAND (FOR READING & CAMPFIRE)
  // =========================================================================
  if (showFarArm) {
    const farShX = shoulderX + H * 0.028;
    const farShY = shoulderY + H * 0.048;
    drawTaperedSleeveSegment(
      ctx,
      farShX,
      farShY,
      leftElbowX,
      leftElbowY,
      H * 0.029,
      H * 0.024,
      garmentShade,
      garmentDeep
    );
    drawTaperedSleeveSegment(
      ctx,
      leftElbowX,
      leftElbowY,
      leftWristX,
      leftWristY,
      H * 0.023,
      H * 0.017,
      garmentShade,
      garmentDeep
    );
    drawProfileHand(ctx, leftWristX, leftWristY, leftHandAngle, H, tones, fireGlow * 0.7, true);
  }

  // =========================================================================
  // 3. LOWER BODY: STANDING LEGS -> VOLUMETRIC CROSS-LEGGED ŞALVAR (BAĞDAŞ)
  // =========================================================================
  if (sitProgress < 0.72) {
    const standAlpha = 1 - smoothstep(0.45, 0.72, sitProgress);
    ctx.save();
    ctx.globalAlpha = alpha * standAlpha;
    ctx.fillStyle = tones.salvarDark;
    ctx.beginPath();
    ctx.moveTo(hipX - H * 0.055, hipY - H * 0.03);
    ctx.lineTo(hipX + H * 0.068, hipY - H * 0.02);
    ctx.lineTo(centerX + H * 0.048, groundY - H * 0.025);
    ctx.lineTo(centerX - H * 0.062, groundY - H * 0.025);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = tones.abaDeep;
    ctx.beginPath();
    ctx.ellipse(centerX + H * 0.015, groundY - H * 0.012, H * 0.052, H * 0.02, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (sitProgress > 0.25) {
    const crossAlpha = smoothstep(0.25, 0.78, sitProgress);
    ctx.save();
    ctx.globalAlpha = alpha * crossAlpha;

    // 3a. Far tucked leg & crossed shin behind near knee
    ctx.fillStyle = tones.salvarDeep;
    ctx.beginPath();
    ctx.moveTo(hipX + H * 0.03, hipY - H * 0.025);
    ctx.quadraticCurveTo(hipX + H * 0.19, hipY - H * 0.058, hipX + H * 0.285, hipY - H * 0.008);
    ctx.quadraticCurveTo(hipX + H * 0.305, hipY + H * 0.035, hipX + H * 0.19, hipY + H * 0.044);
    ctx.lineTo(hipX + H * 0.02, hipY + H * 0.042);
    ctx.closePath();
    ctx.fill();

    // 3b. Volumetric near thigh & rounded crossed knee resting firmly on the wool aba
    const legGrad = ctx.createLinearGradient(hipX - H * 0.04, hipY - H * 0.085, hipX + H * 0.14, hipY + H * 0.05);
    legGrad.addColorStop(0, tones.salvarLit);
    legGrad.addColorStop(0.55, tones.salvarDark);
    legGrad.addColorStop(1, tones.salvarDeep);

    ctx.fillStyle = legGrad;
    ctx.beginPath();
    ctx.moveTo(hipX - H * 0.085, hipY - H * 0.045);
    // Natural upper thigh swell forward to rounded bent knee
    ctx.bezierCurveTo(
      hipX + H * 0.04,
      hipY - H * 0.095,
      hipX + H * 0.19,
      hipY - H * 0.095,
      hipX + H * 0.248,
      hipY - H * 0.032
    );
    // Rounded knee curving back under calf to seated hip
    ctx.bezierCurveTo(
      hipX + H * 0.275,
      hipY + H * 0.008,
      hipX + H * 0.235,
      hipY + H * 0.046,
      hipX + H * 0.125,
      hipY + H * 0.048
    );
    ctx.quadraticCurveTo(hipX - H * 0.02, hipY + H * 0.054, hipX - H * 0.105, hipY + H * 0.025);
    ctx.closePath();
    ctx.fill();

    // Soft şalvar drape fold along thigh/knee
    ctx.strokeStyle = 'rgba(12, 9, 7, 0.36)';
    ctx.lineWidth = Math.max(1.0, H * 0.0055);
    ctx.beginPath();
    ctx.moveTo(hipX + H * 0.03, hipY - H * 0.032);
    ctx.quadraticCurveTo(hipX + H * 0.135, hipY - H * 0.012, hipX + H * 0.21, hipY + H * 0.022);
    ctx.stroke();

    // Tucked dark leather mes boot peeking cleanly beneath crossed shin
    ctx.fillStyle = tones.abaDeep;
    ctx.beginPath();
    ctx.ellipse(hipX + H * 0.215, hipY + H * 0.034, H * 0.042, H * 0.017, 0.08, 0, Math.PI * 2);
    ctx.fill();

    // Warm firelight highlight on front knee when campfire is lit
    if (fireGlow > 0.02) {
      ctx.strokeStyle = `rgba(255, 162, 68, ${(0.36 * fireGlow).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.2, H * 0.006);
      ctx.beginPath();
      ctx.moveTo(hipX + H * 0.175, hipY - H * 0.072);
      ctx.quadraticCurveTo(hipX + H * 0.255, hipY - H * 0.045, hipX + H * 0.252, hipY + H * 0.006);
      ctx.stroke();
    }

    ctx.restore();
  }

  // =========================================================================
  // 4. OPAQUE SCULPTED TORSO: ROUNDED SHOULDERS, CURVED SPINE, CHEST & KUŞAK
  //    (Solid anatomically contoured garment — NEVER a flat triangle/cone!)
  // =========================================================================
  const buildTorsoPath = () => {
    ctx.beginPath();
    // Top of trapezius & rounded back shoulder
    ctx.moveTo(neckPivotX - H * 0.036, neckPivotY + H * 0.006);
    // Natural rounded upper shoulder cap descending into curved thoracic back
    ctx.bezierCurveTo(
      shoulderX - H * 0.078,
      shoulderY + H * 0.018,
      shoulderX - H * 0.104,
      shoulderY + H * 0.088,
      shoulderX - H * 0.098,
      shoulderY + H * 0.165
    );
    // Gentle inward lumbar waist curve flaring smoothly to seated lower back & hip
    ctx.bezierCurveTo(
      shoulderX - H * 0.092,
      hipY - H * 0.105,
      hipX - H * 0.108,
      hipY - H * 0.045,
      hipX - H * 0.095,
      hipY + H * 0.024
    );
    // Entari skirt hem draping naturally over the hip and upper thigh (revealing crossed knees ahead!)
    ctx.bezierCurveTo(
      hipX - H * 0.015,
      hipY + H * 0.044,
      hipX + H * 0.075,
      hipY + H * 0.032,
      hipX + H * 0.138,
      hipY - H * 0.008
    );
    // Front lap tuck rising smoothly into waist indentation & natural chest curve
    ctx.bezierCurveTo(
      hipX + H * 0.125,
      hipY - H * 0.072,
      shoulderX + H * 0.094,
      hipY - H * 0.135,
      shoulderX + H * 0.092,
      shoulderY + H * 0.115
    );
    // Upper chest curving gracefully up into front collarbone & collar base
    ctx.bezierCurveTo(
      shoulderX + H * 0.09,
      shoulderY + H * 0.045,
      neckPivotX + H * 0.054,
      neckPivotY + H * 0.014,
      neckPivotX + H * 0.036,
      neckPivotY + H * 0.006
    );
    ctx.closePath();
  };

  const torsoGrad = ctx.createLinearGradient(
    shoulderX - H * 0.11,
    shoulderY,
    shoulderX + H * 0.12,
    hipY
  );
  torsoGrad.addColorStop(0, garmentDeep);
  torsoGrad.addColorStop(0.28, garmentShade);
  torsoGrad.addColorStop(0.7, garmentMid);
  torsoGrad.addColorStop(1, garmentTop);

  buildTorsoPath();
  ctx.fillStyle = torsoGrad;
  ctx.fill();

  // Clipped interior garment details: fabric weave, sculpted waist sash (kuşak), linen folds & firelight
  ctx.save();
  buildTorsoPath();
  ctx.clip();

  // Subtle hand-loomed woven texture across opaque garment
  const woolPat = getCachedWoolPattern(ctx, assets.woolFabricTexture);
  if (woolPat) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = wearingAba ? 0.24 : 0.14;
    ctx.translate(shoulderX, hipY);
    ctx.fillStyle = woolPat;
    ctx.fillRect(-H * 0.25, -H * 0.42, H * 0.5, H * 0.52);
    ctx.restore();
  }

  // Sculpted folded cloth waist sash (kuşak) clearly defining waist & seated posture
  if (!wearingAba) {
    const sashY = hipY - H * 0.075;
    const sashGrad = ctx.createLinearGradient(hipX - H * 0.11, sashY, hipX + H * 0.14, sashY);
    sashGrad.addColorStop(0, tones.sashDark);
    sashGrad.addColorStop(0.55, tones.sashLit);
    sashGrad.addColorStop(1, tones.sashDark);

    ctx.fillStyle = sashGrad;
    ctx.beginPath();
    ctx.moveTo(hipX - H * 0.11, sashY - H * 0.022);
    ctx.quadraticCurveTo(hipX + H * 0.01, sashY - H * 0.006, hipX + H * 0.135, sashY - H * 0.02);
    ctx.lineTo(hipX + H * 0.135, sashY + H * 0.024);
    ctx.quadraticCurveTo(hipX + H * 0.01, sashY + H * 0.038, hipX - H * 0.11, sashY + H * 0.022);
    ctx.closePath();
    ctx.fill();

    // Subtle sash wrap crease
    ctx.strokeStyle = 'rgba(24, 16, 10, 0.34)';
    ctx.lineWidth = Math.max(0.9, H * 0.0045);
    ctx.beginPath();
    ctx.moveTo(hipX - H * 0.1, sashY + H * 0.002);
    ctx.quadraticCurveTo(hipX + H * 0.01, sashY + H * 0.016, hipX + H * 0.128, sashY + H * 0.003);
    ctx.stroke();
  }

  // Natural linen garment folds draping over back & chest (shadow valley + subtle lit ridge)
  ctx.strokeStyle = 'rgba(26, 18, 12, 0.30)';
  ctx.lineWidth = Math.max(1.05, H * 0.0058);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(shoulderX - H * 0.032, shoulderY + H * 0.055);
  ctx.quadraticCurveTo(shoulderX - H * 0.048, hipY - H * 0.14, hipX - H * 0.032, hipY + H * 0.01);
  ctx.moveTo(shoulderX + H * 0.035, shoulderY + H * 0.05);
  ctx.quadraticCurveTo(shoulderX + H * 0.052, hipY - H * 0.13, hipX + H * 0.068, hipY + H * 0.01);
  ctx.stroke();

  ctx.strokeStyle = rgbStr(palette.rimLight, palette.rimIntensity * 0.22);
  ctx.lineWidth = Math.max(0.8, H * 0.0038);
  ctx.beginPath();
  ctx.moveTo(shoulderX - H * 0.025, shoulderY + H * 0.054);
  ctx.quadraticCurveTo(shoulderX - H * 0.041, hipY - H * 0.14, hipX - H * 0.025, hipY + H * 0.008);
  ctx.moveTo(shoulderX + H * 0.042, shoulderY + H * 0.05);
  ctx.quadraticCurveTo(shoulderX + H * 0.059, hipY - H * 0.13, hipX + H * 0.075, hipY + H * 0.008);
  ctx.stroke();

  // Warm flickering orange firelight across chest & lap folds when campfire is active
  if (fireGlow > 0.02) {
    const torsoFire = ctx.createLinearGradient(
      shoulderX + H * 0.12,
      hipY - H * 0.12,
      shoulderX - H * 0.06,
      hipY - H * 0.12
    );
    torsoFire.addColorStop(0, `rgba(255, 170, 74, ${(0.44 * fireGlow).toFixed(3)})`);
    torsoFire.addColorStop(0.55, `rgba(236, 118, 38, ${(0.15 * fireGlow).toFixed(3)})`);
    torsoFire.addColorStop(1, 'rgba(220, 96, 24, 0)');
    ctx.fillStyle = torsoFire;
    ctx.fillRect(hipX - H * 0.2, shoulderY - H * 0.06, H * 0.45, H * 0.5);
  }
  ctx.restore();

  // Subtle sunlit back-spine rim highlight
  ctx.strokeStyle = rgbStr(palette.rimLight, palette.rimIntensity * 0.54);
  ctx.lineWidth = Math.max(1.0, H * 0.0052);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(neckPivotX - H * 0.036, neckPivotY + H * 0.006);
  ctx.bezierCurveTo(
    shoulderX - H * 0.078,
    shoulderY + H * 0.018,
    shoulderX - H * 0.104,
    shoulderY + H * 0.088,
    shoulderX - H * 0.098,
    shoulderY + H * 0.165
  );
  ctx.stroke();

  // =========================================================================
  // 5. ANATOMICALLY FUSED COLLAR, NECK & LAYERED HEAD/SARIK/BEARD
  //    (Strictly rooted at neckPivotX, neckPivotY — ZERO gap in every frame!)
  // =========================================================================
  drawConnectedHeadAndNeck(
    ctx,
    neckPivotX,
    neckPivotY,
    H,
    headTilt,
    bendMid * 0.28,
    garmentMid,
    garmentDeep,
    fireGlow,
    windTime,
    windStrength,
    tones,
    palette,
    false
  );

  // =========================================================================
  // 6. LAP-RESTED HEYBE + OPEN LEATHER RISALE (READING) & PROVISIONS (EATING)
  // =========================================================================
  if (sitProgress > 0.72 && wReading > 0.03) {
    // Place woven Anatolian heybe solidly across his cross-legged lap/thighs as a natural rahle
    const lapX = hipX + H * 0.145;
    const lapY = hipY - H * 0.068 + breath * 0.32;

    ctx.save();
    ctx.globalAlpha = alpha * wReading;

    // Woven heybe resting softly over his crossed knees
    drawGroundedHeybe(
      ctx,
      lapX,
      lapY + H * 0.004,
      H * 0.94,
      -0.08,
      false,
      true,
      fireGlow,
      palette,
      assets
    );

    // Open leather-bound Risale resting comfortably on top of the lap heybe, angled toward his gaze
    const bx = lapX + H * 0.01;
    const by = lapY - H * 0.038;
    const bw = H * 0.118;
    const bh = H * 0.056;

    ctx.translate(bx, by);
    ctx.rotate(-0.18);

    // Soft book contact shadow onto the woven heybe top
    ctx.fillStyle = 'rgba(12, 8, 5, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0, bh * 0.34, bw * 0.52, bh * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rich dark leather binding covers resting firmly on the heybe
    ctx.fillStyle = 'rgb(74, 42, 24)';
    ctx.beginPath();
    ctx.roundRect(-bw * 0.5, bh * 0.08, bw, bh * 0.42, H * 0.008);
    ctx.fill();

    // Open layered parchment pages with central spine fold + warm firelight page reflection
    const pageGrad = ctx.createLinearGradient(-bw * 0.45, -bh * 0.1, bw * 0.48, bh * 0.25);
    if (fireGlow > 0.03) {
      const fg = clamp01(fireGlow);
      pageGrad.addColorStop(0.0, `rgb(${Math.round(lerp(228, 246, fg))}, ${Math.round(lerp(214, 210, fg))}, ${Math.round(lerp(186, 152, fg))})`);
      pageGrad.addColorStop(0.55, `rgb(${Math.round(lerp(238, 255, fg))}, ${Math.round(lerp(226, 218, fg))}, ${Math.round(lerp(198, 146, fg))})`);
      pageGrad.addColorStop(1.0, `rgb(255, ${Math.round(lerp(224, 198, fg))}, ${Math.round(lerp(194, 118, fg))})`);
      ctx.fillStyle = pageGrad;
    } else {
      ctx.fillStyle = 'rgb(238, 226, 198)';
    }
    ctx.beginPath();
    ctx.moveTo(-bw * 0.46, bh * 0.24);
    ctx.quadraticCurveTo(-bw * 0.18, -bh * 0.32, 0, bh * 0.12);
    ctx.quadraticCurveTo(bw * 0.22, -bh * 0.28, bw * 0.47, bh * 0.2);
    ctx.lineTo(0, bh * 0.38);
    ctx.closePath();
    ctx.fill();

    // Subtle dark spine crease & faint handwritten calligraphy lines
    ctx.strokeStyle = 'rgba(84, 62, 42, 0.42)';
    ctx.lineWidth = Math.max(0.7, H * 0.003);
    ctx.beginPath();
    ctx.moveTo(0, bh * 0.12);
    ctx.lineTo(0, bh * 0.36);
    ctx.moveTo(-bw * 0.32, bh * 0.06);
    ctx.lineTo(-bw * 0.1, bh * 0.12);
    ctx.moveTo(bw * 0.1, bh * 0.12);
    ctx.lineTo(bw * 0.34, bh * 0.06);
    ctx.stroke();

    // Smooth curved turning parchment leaf catching firelight on the turn
    if (pageTurnProgress > 0.01 && pageTurnProgress < 0.99) {
      const p = pageTurnProgress;
      const tipX = bw * 0.45 * (1 - p * 2);
      const tipY = -bh * (0.14 + Math.sin(p * Math.PI) * 0.94);
      const fg = clamp01(fireGlow);
      ctx.fillStyle =
        fg > 0.03
          ? `rgba(255, ${Math.round(lerp(236, 212, fg))}, ${Math.round(lerp(206, 146, fg))}, ${(0.95 - Math.abs(p - 0.5) * 0.16).toFixed(3)})`
          : `rgba(248, 238, 212, ${(0.94 - Math.abs(p - 0.5) * 0.18).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(0, bh * 0.14);
      ctx.quadraticCurveTo(tipX * 0.48, tipY - bh * 0.28, tipX, tipY);
      ctx.quadraticCurveTo(tipX * 0.42, bh * 0.04, 0, bh * 0.34);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  if (sitProgress > 0.72 && wEating > 0.03) {
    const clothX = centerX + H * 0.16;
    const clothY = groundY + H * 0.008;
    ctx.save();
    ctx.globalAlpha = alpha * wEating;

    ctx.fillStyle = tones.entariMid;
    ctx.beginPath();
    ctx.ellipse(clothX, clothY, H * 0.068, H * 0.02, 0.04, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgb(168, 128, 76)';
    ctx.beginPath();
    ctx.ellipse(clothX - H * 0.014, clothY - H * 0.008, H * 0.032, H * 0.013, -0.05, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgb(76, 40, 22)';
    ctx.beginPath();
    ctx.ellipse(clothX + H * 0.024, clothY - H * 0.004, H * 0.009, H * 0.006, 0.2, 0, Math.PI * 2);
    ctx.ellipse(clothX + H * 0.036, clothY - H * 0.001, H * 0.008, H * 0.005, -0.1, 0, Math.PI * 2);
    ctx.fill();

    const mataraX = drinkArc > 0.05 ? rightWristX + H * 0.024 : centerX + H * 0.245;
    const mataraY = drinkArc > 0.05 ? rightWristY + H * 0.004 : groundY - H * 0.022;
    const mataraAngle = drinkArc > 0.05 ? -0.9 * smoothstep(0.2, 0.85, drinkArc) : 0.08;
    ctx.translate(mataraX, mataraY);
    ctx.rotate(mataraAngle);
    ctx.fillStyle = 'rgb(108, 66, 36)';
    ctx.beginPath();
    ctx.ellipse(0, 0, H * 0.026, H * 0.032, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgb(84, 50, 26)';
    ctx.fillRect(-H * 0.007, -H * 0.042, H * 0.014, H * 0.015);
    ctx.restore();
  }

  // =========================================================================
  // 7. NEAR-SIDE (RIGHT) TWO-SEGMENT ARTICULATED SLEEVE (SHOULDER->ELBOW->WRIST)
  //    + ANATOMICAL HAND + PROPORTIONAL GRAVITY-CURVED TESBİH
  // =========================================================================
  const nearShoulderX = shoulderX - H * 0.012;
  const nearShoulderY = shoulderY + H * 0.046;
  const armRim =
    fireGlow > 0.05
      ? `rgba(255, 178, 82, ${(0.44 * fireGlow).toFixed(3)})`
      : rgbStr(palette.rimLight, palette.rimIntensity * 0.34);

  // Soft shadow cast by upper arm onto torso flank for true layered depth
  ctx.strokeStyle = 'rgba(20, 14, 10, 0.22)';
  ctx.lineWidth = Math.max(3, H * 0.03);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(nearShoulderX - H * 0.005, nearShoulderY + H * 0.014);
  ctx.lineTo(rightElbowX - H * 0.004, rightElbowY + H * 0.014);
  ctx.stroke();

  // Segment 1: Upper arm (shoulder deltoid -> bent elbow)
  drawTaperedSleeveSegment(
    ctx,
    nearShoulderX,
    nearShoulderY,
    rightElbowX,
    rightElbowY,
    H * 0.034,
    H * 0.028,
    garmentMid,
    garmentShade,
    armRim,
    Math.max(0.85, H * 0.0042)
  );

  // Segment 2: Forearm (elbow -> sleeve cuff at wrist)
  drawTaperedSleeveSegment(
    ctx,
    rightElbowX,
    rightElbowY,
    rightWristX,
    rightWristY,
    H * 0.027,
    H * 0.019,
    garmentTop,
    garmentShade,
    armRim,
    Math.max(0.85, H * 0.0044)
  );

  // Crisp subtle elbow bend crease & wrist cuff band
  ctx.strokeStyle = 'rgba(28, 19, 13, 0.28)';
  ctx.lineWidth = Math.max(0.85, H * 0.0042);
  ctx.beginPath();
  ctx.moveTo(rightElbowX + H * 0.008, rightElbowY - H * 0.014);
  ctx.quadraticCurveTo(rightElbowX + H * 0.018, rightElbowY - H * 0.002, rightElbowX + H * 0.006, rightElbowY + H * 0.014);
  ctx.stroke();

  // Anatomical near right hand returning exact fingertip coordinates
  const { fingerX, fingerY } = drawProfileHand(
    ctx,
    rightWristX,
    rightWristY,
    rightHandAngle,
    H,
    tones,
    fireGlow,
    false
  );

  // Proportional, soft-draped walnut tesbih anchored DIRECTLY to the right fingertips
  if (sitProgress > 0.78 && wTesbih > 0.04) {
    ctx.save();
    ctx.globalAlpha = alpha * wTesbih;
    drawAnchoredTesbih(
      ctx,
      fingerX,
      fingerY,
      H,
      tesbihPhase,
      tesbihActive,
      windTime,
      windStrength,
      palette,
      fireGlow
    );
    ctx.restore();
  }

  // Modest bread morsel held gently in fingertips during eating bite arc
  if (sitProgress > 0.78 && wEating > 0.04 && biteArc > 0.06) {
    ctx.save();
    ctx.globalAlpha = alpha * wEating;
    ctx.fillStyle = 'rgb(176, 134, 80)';
    ctx.beginPath();
    ctx.ellipse(fingerX, fingerY - H * 0.003, H * 0.01, H * 0.007, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Draws the peaceful reclining/curled side-profile napping pose ('nap') with IDENTICAL
 * opaque anatomy, fused neck/collar pivot resting onto the woven heybe pillow, layered
 * white sarık (no top hole), silver-white beard, two-segment sleeping arm, and slow deep breath.
 */
function drawSideProfileNapBody(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  groundY: number,
  H: number,
  alpha: number,
  windTime: number,
  windStrength: number,
  tones: PaletteTones,
  palette: AtmospherePalette,
  assets: ProceduralAssets,
  onBed = false,
  fireGlow = 0,
  tiltAngle = 0,
  quiltStyle: 'terracotta' | 'dark_olive' = 'terracotta'
): void {
  if (alpha <= 0.01) return;

  // Slow, deep, tranquil sleeping breath (~5.3 seconds per cycle)
  const sleepBreath = Math.sin(windTime * 1.18);
  const chestRise = sleepBreath * H * 0.0075;
  const shoulderRise = sleepBreath * H * 0.0045;

  const lieY = groundY + H * 0.004;
  // Collar / neck pivot sits directly at the left end of the reclining shoulder/torso
  const neckPivotX = centerX - H * 0.142;
  const neckPivotY = lieY - H * 0.056 - shoulderRise * 0.55;
  // Pillow positioned directly beneath the reclining head & sarık
  const pillowX = neckPivotX - H * 0.088;
  const pillowY = lieY - H * 0.018;

  ctx.save();
  ctx.globalAlpha = alpha;
  if (Math.abs(tiltAngle) > 0.001) {
    ctx.translate(centerX, groundY);
    ctx.rotate(tiltAngle);
    ctx.translate(-centerX, -groundY);
  }

  // Soft grounded shadow beneath the reclining body on the spread aba or bed mattress
  ctx.fillStyle = onBed ? 'rgba(10, 6, 4, 0.36)' : 'rgba(6, 5, 4, 0.44)';
  ctx.beginPath();
  ctx.ellipse(centerX + H * 0.03, lieY + H * 0.014, H * 0.34, H * 0.03, 0, 0, Math.PI * 2);
  ctx.fill();

  // 1. Outdoor/cave sleep uses woven Anatolian heybe as pillow; Dergâh corner bed already has its linen pillow!
  if (!onBed) {
    drawGroundedHeybe(ctx, pillowX, pillowY, H, -0.05, false, true, fireGlow, palette, assets);
  }

  // 2. Softly drawn-up legs in fully opaque dark şalvar & tucked leather boots
  const legGrad = ctx.createLinearGradient(centerX + H * 0.06, lieY - H * 0.12, centerX + H * 0.18, lieY + H * 0.03);
  legGrad.addColorStop(0, tones.salvarLit);
  legGrad.addColorStop(0.55, tones.salvarDark);
  legGrad.addColorStop(1, tones.salvarDeep);

  ctx.fillStyle = legGrad;
  ctx.beginPath();
  ctx.moveTo(centerX + H * 0.03, lieY - H * 0.068);
  ctx.bezierCurveTo(
    centerX + H * 0.14,
    lieY - H * 0.132,
    centerX + H * 0.23,
    lieY - H * 0.118,
    centerX + H * 0.272,
    lieY - H * 0.048
  );
  ctx.quadraticCurveTo(centerX + H * 0.335, lieY + H * 0.012, centerX + H * 0.258, lieY + H * 0.03);
  ctx.quadraticCurveTo(centerX + H * 0.12, lieY + H * 0.034, centerX + H * 0.008, lieY + H * 0.018);
  ctx.closePath();
  ctx.fill();

  // Subtle folded knee crease on şalvar
  ctx.strokeStyle = 'rgba(12, 9, 7, 0.34)';
  ctx.lineWidth = Math.max(1.0, H * 0.0052);
  ctx.beginPath();
  ctx.moveTo(centerX + H * 0.12, lieY - H * 0.055);
  ctx.quadraticCurveTo(centerX + H * 0.19, lieY - H * 0.035, centerX + H * 0.24, lieY + H * 0.01);
  ctx.stroke();

  // Tucked dark leather boots resting on the far end of the aba
  ctx.fillStyle = tones.abaDeep;
  ctx.beginPath();
  ctx.ellipse(centerX + H * 0.308, lieY + H * 0.01, H * 0.04, H * 0.018, 0.24, 0, Math.PI * 2);
  ctx.fill();

  // 3. Fully opaque reclining torso in linen entari with sculpted shoulder, ribcage & waist kuşak
  const buildNapTorso = () => {
    ctx.beginPath();
    ctx.moveTo(neckPivotX + H * 0.002, neckPivotY - H * 0.022);
    // Rounded upper shoulder rising smoothly into gently breathing ribcage & back
    ctx.bezierCurveTo(
      centerX - H * 0.105,
      lieY - H * 0.138 - chestRise,
      centerX - H * 0.005,
      lieY - H * 0.144 - chestRise * 0.9,
      centerX + H * 0.105,
      lieY - H * 0.078
    );
    // Seated/reclining hip curving down onto aba
    ctx.quadraticCurveTo(centerX + H * 0.128, lieY + H * 0.016, centerX + H * 0.022, lieY + H * 0.024);
    ctx.quadraticCurveTo(centerX - H * 0.088, lieY + H * 0.026, neckPivotX + H * 0.002, neckPivotY + H * 0.032);
    ctx.closePath();
  };

  const bodyGrad = ctx.createLinearGradient(
    centerX - H * 0.14,
    lieY - H * 0.14,
    centerX + H * 0.1,
    lieY + H * 0.025
  );
  bodyGrad.addColorStop(0, tones.entariLit);
  bodyGrad.addColorStop(0.55, tones.entariMid);
  bodyGrad.addColorStop(1, tones.entariShade);

  buildNapTorso();
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  ctx.save();
  buildNapTorso();
  ctx.clip();

  // Woven earth-toned waist sash (kuşak) around reclining waist
  ctx.fillStyle = tones.sashDark;
  ctx.beginPath();
  ctx.moveTo(centerX + H * 0.028, lieY - H * 0.128);
  ctx.quadraticCurveTo(centerX + H * 0.044, lieY - H * 0.045, centerX + H * 0.026, lieY + H * 0.032);
  ctx.lineTo(centerX + H * 0.062, lieY + H * 0.032);
  ctx.quadraticCurveTo(centerX + H * 0.078, lieY - H * 0.045, centerX + H * 0.06, lieY - H * 0.12);
  ctx.closePath();
  ctx.fill();

  // Gentle linen drapery crease along torso
  ctx.strokeStyle = 'rgba(34, 24, 16, 0.22)';
  ctx.lineWidth = Math.max(1.0, H * 0.0055);
  ctx.beginPath();
  ctx.moveTo(centerX - H * 0.1, lieY - H * 0.095 - chestRise * 0.55);
  ctx.quadraticCurveTo(centerX - H * 0.02, lieY - H * 0.052 - chestRise * 0.35, centerX + H * 0.07, lieY - H * 0.02);
  ctx.stroke();

  // Serene warm ember / hearth glow resting softly across the sleeping dervish's upper linen robe
  if (fireGlow > 0.02) {
    const napEmberGrad = ctx.createLinearGradient(
      centerX + H * 0.12,
      lieY - H * 0.15,
      centerX - H * 0.1,
      lieY + H * 0.02
    );
    napEmberGrad.addColorStop(0.0, `rgba(255, 148, 56, ${(0.32 * fireGlow).toFixed(3)})`);
    napEmberGrad.addColorStop(0.55, `rgba(224, 96, 28, ${(0.14 * fireGlow).toFixed(3)})`);
    napEmberGrad.addColorStop(1.0, 'rgba(180, 62, 16, 0)');
    ctx.fillStyle = napEmberGrad;
    ctx.fillRect(centerX - H * 0.2, lieY - H * 0.18, H * 0.36, H * 0.24);
  }
  ctx.restore();

  // 4. Anatomically fused reclining neck & head resting horizontally on the bed pillow / heybe
  //    Rotate by -PI * 0.44 around neckPivot so the neck connects STRAIGHT from collar into head!
  drawConnectedHeadAndNeck(
    ctx,
    neckPivotX,
    neckPivotY,
    H,
    -Math.PI * 0.45,
    -Math.PI * 0.44,
    tones.entariMid,
    tones.entariDeep,
    fireGlow * 0.75,
    windTime,
    windStrength,
    tones,
    palette,
    true
  );

  // 5. Articulated two-segment upper arm & forearm draped comfortably across ribcage toward chin
  const napShX = centerX - H * 0.098;
  const napShY = lieY - H * 0.095 - shoulderRise;
  const napElX = centerX - H * 0.012;
  const napElY = lieY - H * 0.045 - chestRise * 0.45;
  const napWrX = centerX - H * 0.102;
  const napWrY = lieY - H * 0.022 - chestRise * 0.25;

  drawTaperedSleeveSegment(
    ctx,
    napShX,
    napShY,
    napElX,
    napElY,
    H * 0.032,
    H * 0.026,
    tones.entariLit,
    tones.entariShade
  );
  drawTaperedSleeveSegment(
    ctx,
    napElX,
    napElY,
    napWrX,
    napWrY,
    H * 0.025,
    H * 0.018,
    tones.entariLit,
    tones.entariShade
  );
  drawProfileHand(ctx, napWrX, napWrY, Math.PI * 0.92, H, tones, fireGlow * 0.5, false);

  // 5b. When sleeping on the Dergâh mattress/bed, drape the heavy wool yorgan cozily over waist & legs!
  if (onBed) {
    const dl = 0.44 + palette.daylightFactor * 0.56;
    const quiltGrad = ctx.createLinearGradient(
      centerX - H * 0.04,
      lieY - H * 0.155 - chestRise,
      centerX + H * 0.36,
      lieY + H * 0.05
    );
    if (quiltStyle === 'dark_olive') {
      // Reference-faithful heavy dark charcoal-slate / smoked olive wool quilt (koyu füme/yeşilimsi yorgan)
      quiltGrad.addColorStop(0.0, `rgb(${Math.round(74 * dl + 16 * fireGlow)}, ${Math.round(76 * dl + 10 * fireGlow)}, ${Math.round(64 * dl + 4 * fireGlow)})`);
      quiltGrad.addColorStop(0.45, `rgb(${Math.round(48 * dl + 10 * fireGlow)}, ${Math.round(52 * dl + 6 * fireGlow)}, ${Math.round(44 * dl + 2 * fireGlow)})`);
      quiltGrad.addColorStop(1.0, `rgb(${Math.round(24 * dl)}, ${Math.round(26 * dl)}, ${Math.round(23 * dl)})`);
    } else {
      quiltGrad.addColorStop(0.0, `rgb(${Math.round(138 * dl)}, ${Math.round(62 * dl)}, ${Math.round(48 * dl)})`);
      quiltGrad.addColorStop(0.45, `rgb(${Math.round(112 * dl)}, ${Math.round(48 * dl)}, ${Math.round(38 * dl)})`);
      quiltGrad.addColorStop(1.0, `rgb(${Math.round(74 * dl)}, ${Math.round(32 * dl)}, ${Math.round(26 * dl)})`);
    }

    ctx.fillStyle = quiltGrad;
    ctx.beginPath();
    ctx.moveTo(centerX - H * 0.035, lieY - H * 0.122 - chestRise * 0.85);
    ctx.bezierCurveTo(
      centerX + H * 0.095,
      lieY - H * 0.158 - chestRise * 0.65,
      centerX + H * 0.245,
      lieY - H * 0.136,
      centerX + H * 0.355,
      lieY - H * 0.042
    );
    ctx.quadraticCurveTo(centerX + H * 0.395, lieY + H * 0.032, centerX + H * 0.295, lieY + H * 0.052);
    ctx.quadraticCurveTo(centerX + H * 0.11, lieY + H * 0.062, centerX - H * 0.048, lieY + H * 0.038);
    ctx.quadraticCurveTo(centerX - H * 0.062, lieY - H * 0.045, centerX - H * 0.035, lieY - H * 0.122 - chestRise * 0.85);
    ctx.closePath();
    ctx.fill();

    // Subtle crisp white cotton inner sheet fold along top edge of quilt
    ctx.strokeStyle =
      quiltStyle === 'dark_olive'
        ? `rgba(218, 214, 202, ${(0.56 * dl + 0.15 * fireGlow).toFixed(3)})`
        : `rgba(224, 208, 178, ${(0.58 * dl).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.8, H * 0.011);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(centerX - H * 0.035, lieY - H * 0.12 - chestRise * 0.85);
    ctx.quadraticCurveTo(centerX - H * 0.054, lieY - H * 0.042, centerX - H * 0.044, lieY + H * 0.034);
    ctx.stroke();

    // Soft heavy wool drapery creases across quilt
    ctx.strokeStyle = quiltStyle === 'dark_olive' ? 'rgba(10, 12, 10, 0.38)' : 'rgba(32, 14, 10, 0.26)';
    ctx.lineWidth = Math.max(0.9, H * 0.0046);
    ctx.beginPath();
    ctx.moveTo(centerX + H * 0.045, lieY - H * 0.118 - chestRise * 0.5);
    ctx.quadraticCurveTo(centerX + H * 0.135, lieY - H * 0.045, centerX + H * 0.19, lieY + H * 0.04);
    ctx.moveTo(centerX + H * 0.15, lieY - H * 0.124);
    ctx.quadraticCurveTo(centerX + H * 0.235, lieY - H * 0.055, centerX + H * 0.295, lieY + H * 0.03);
    ctx.stroke();

    // Warm fireplace edge glow across quilt
    if (fireGlow > 0.03) {
      ctx.strokeStyle = `rgba(255, 176, 82, ${(0.38 * fireGlow).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.1, H * 0.0055);
      ctx.beginPath();
      ctx.moveTo(centerX + H * 0.05, lieY - H * 0.14 - chestRise * 0.6);
      ctx.quadraticCurveTo(centerX + H * 0.22, lieY - H * 0.128, centerX + H * 0.345, lieY - H * 0.04);
      ctx.stroke();
    }
  }

  // Subtle sunlit or fireplace highlight rim along upper reclining shoulder & ribcage
  ctx.strokeStyle =
    fireGlow > 0.06
      ? `rgba(255, 184, 92, ${(0.42 * fireGlow).toFixed(3)})`
      : rgbStr(palette.rimLight, palette.rimIntensity * 0.54);
  ctx.lineWidth = Math.max(1.0, H * 0.0052);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(neckPivotX + H * 0.004, neckPivotY - H * 0.022);
  ctx.bezierCurveTo(
    centerX - H * 0.105,
    lieY - H * 0.138 - chestRise,
    centerX - H * 0.005,
    lieY - H * 0.144 - chestRise * 0.9,
    centerX + H * 0.105,
    lieY - H * 0.078
  );
  ctx.stroke();

  ctx.restore();
}

/**
 * Master orchestrator for the side-profile rest transition & all 5 contemplative rest scenes.
 * Smoothly animates:
 *   restAnimT 0.00 -> 0.28 : turn from rear walk into side profile
 *   restAnimT 0.20 -> 0.56 : lay down wooden staff & slip off dark wool aba
 *   restAnimT 0.40 -> 0.78 : spread dark wool aba visibly across the green meadow grass
 *   restAnimT 0.66 -> 1.00 : bend and sit (or recline for nap) peacefully on the spread aba
 */
export function drawRestTransitionAndScene(params: RestSceneRenderParams): void {
  const {
    ctx,
    centerX,
    groundY,
    height: H,
    restAnimT,
    activePose,
    prevPose,
    poseBlend,
    windTime,
    windStrength,
    palette,
    assets,
  } = params;

  if (restAnimT <= 0.04) return;

  const tones = buildDervishTones(palette);

  // Smooth sub-stage timings across restAnimT ∈ [0, 1]
  const sideViewAlpha = smoothstep(0.1, 0.34, restAnimT);
  const staffLayT = smoothstep(0.2, 0.56, restAnimT);
  const abaSpreadT = smoothstep(0.4, 0.78, restAnimT);
  const sitProgress = smoothstep(0.66, 1.0, restAnimT);
  const abaRemovedT = smoothstep(0.38, 0.56, restAnimT);

  // Smooth campfire alpha (only lit once settled and either activePose or prevPose is 'campfire')
  const settledAlpha = smoothstep(0.84, 1.0, restAnimT);
  const firePresence =
    (activePose === 'campfire' ? poseBlend : 0) + (prevPose === 'campfire' ? 1 - poseBlend : 0);
  const campfireAlpha = settledAlpha * clamp01(firePresence);
  const fireIgniteT = params.fireIgniteT ?? 1;

  // Pre-compute firelight glow so aba, heybe & dervish catch warm orange light BEFORE fire draws in front!
  const fireX = centerX + H * 0.48;
  const fireY = groundY + H * 0.055;
  const fireGlow = computeFireFlicker(campfireAlpha, fireIgniteT, windTime);

  // 1. Wooden staff (asa) laying smoothly down onto the grass behind the spread aba
  if (sideViewAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = sideViewAlpha;
    drawTransitionStaff(ctx, centerX, groundY, H, staffLayT, tones, palette);
    ctx.restore();
  }

  // 2. Dark wool aba visibly unfolding and conforming cleanly to the green grass
  drawSpreadingAbaOnGrass(
    ctx,
    centerX,
    groundY,
    H,
    abaSpreadT,
    fireGlow,
    windTime,
    windStrength,
    tones,
    palette,
    assets
  );

  // 3. Woven Anatolian heybe resting beside the seated dervish (hidden when 'nap' uses it as pillow OR 'reading' rests it on his lap!)
  const heybeSettleAlpha = smoothstep(0.54, 0.84, restAnimT);
  const napPresence =
    ((activePose === 'nap' ? poseBlend : 0) + (prevPose === 'nap' ? 1 - poseBlend : 0)) *
    smoothstep(0.75, 1.0, restAnimT);
  const readingPresence =
    ((activePose === 'reading' ? poseBlend : 0) + (prevPose === 'reading' ? 1 - poseBlend : 0)) *
    smoothstep(0.72, 1.0, restAnimT);
  const seatedHeybeAlpha = heybeSettleAlpha * (1 - clamp01(napPresence)) * (1 - clamp01(readingPresence));

  if (seatedHeybeAlpha > 0.01) {
    const isEating =
      (activePose === 'eating' && poseBlend > 0.45) || (prevPose === 'eating' && poseBlend < 0.55);
    ctx.save();
    ctx.globalAlpha = seatedHeybeAlpha;
    drawGroundedHeybe(
      ctx,
      centerX - H * 0.255,
      groundY - H * 0.025,
      H,
      -0.14,
      isEating,
      false,
      fireGlow,
      palette,
      assets
    );
    ctx.restore();
  }

  // 4. Render 100% opaque anatomically connected dervish!
  if (sideViewAlpha > 0.01) {
    const napWeight = clamp01(napPresence);
    const seatedWeight = 1 - napWeight;

    if (seatedWeight > 0.01) {
      drawSideProfileSeatedBody(
        ctx,
        centerX,
        groundY,
        H,
        activePose === 'nap' ? Math.min(1, sitProgress * 1.15) : sitProgress,
        abaRemovedT,
        activePose,
        prevPose,
        poseBlend,
        sideViewAlpha * seatedWeight,
        fireGlow,
        params,
        tones
      );
    }

    if (napWeight > 0.01) {
      drawSideProfileNapBody(
        ctx,
        centerX,
        groundY,
        H,
        sideViewAlpha * napWeight,
        windTime,
        windStrength,
        tones,
        palette,
        assets
      );
    }
  }

  // 5. Draw campfire cleanly IN FRONT of the aba & dervish so it is never trapped behind/underneath!
  if (campfireAlpha > 0.01) {
    drawMeadowCampfire(ctx, fireX, fireY, H, campfireAlpha, windTime, windStrength, fireIgniteT);
  }
}

export interface RoadsideRestParams {
  ctx: CanvasRenderingContext2D;
  centerX: number;
  groundY: number;
  height: number;
  restAnimT: number; // 0 = still on path, 1 = fully settled sitting on grassy roadside shoulder
  facing?: 1 | -1; // -1 = resting on right verge looking calmly inward across path & horizon
  windTime: number;
  windStrength: number;
  palette: AtmospherePalette;
  assets: ProceduralAssets;
}

/**
 * Low weathered Anatolian fieldstone & grassy verge mound beside the footpath.
 * Grounded with dark ambient-occlusion contact shadow, soft moss flecks, sunlit/moonlit rim,
 * and winter snow cap when snowing.
 */
function drawRoadsideFieldstone(
  ctx: CanvasRenderingContext2D,
  stoneX: number,
  groundY: number,
  H: number,
  alpha: number,
  palette: AtmospherePalette
): void {
  if (alpha <= 0.01) return;

  const rw = H * 0.21;
  const rh = H * 0.145;
  const snow = palette.snowFactor;
  const day = palette.daylightFactor;
  const night = palette.nightFactor;

  ctx.save();
  ctx.globalAlpha = alpha;

  // 1. Dark grounded ambient-occlusion contact shadow beneath the stone
  const shGrad = ctx.createRadialGradient(
    stoneX + rw * 0.06,
    groundY + H * 0.012,
    rw * 0.16,
    stoneX + rw * 0.06,
    groundY + H * 0.012,
    rw * 1.24
  );
  shGrad.addColorStop(0, `rgba(6, 12, 6, ${(palette.shadowAlpha * 0.72).toFixed(3)})`);
  shGrad.addColorStop(0.68, `rgba(6, 12, 6, ${(palette.shadowAlpha * 0.34).toFixed(3)})`);
  shGrad.addColorStop(1, 'rgba(6, 12, 6, 0)');
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  ctx.ellipse(stoneX + rw * 0.06, groundY + H * 0.014, rw * 1.22, rh * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. Sculpted natural Anatolian fieldstone silhouette
  const buildStonePath = () => {
    ctx.beginPath();
    ctx.moveTo(stoneX - rw * 0.96, groundY + H * 0.008);
    ctx.bezierCurveTo(
      stoneX - rw * 1.04,
      groundY - rh * 0.44,
      stoneX - rw * 0.68,
      groundY - rh * 0.96,
      stoneX - rw * 0.14,
      groundY - rh * 1.02
    );
    ctx.bezierCurveTo(
      stoneX + rw * 0.38,
      groundY - rh * 1.06,
      stoneX + rw * 0.86,
      groundY - rh * 0.72,
      stoneX + rw * 0.98,
      groundY - rh * 0.14
    );
    ctx.quadraticCurveTo(stoneX + rw * 0.96, groundY + H * 0.016, stoneX + rw * 0.48, groundY + H * 0.018);
    ctx.quadraticCurveTo(stoneX - rw * 0.2, groundY + H * 0.022, stoneX - rw * 0.96, groundY + H * 0.008);
    ctx.closePath();
  };

  const baseR = Math.round(lerp(66 + day * 46, 52, night * 0.62));
  const baseG = Math.round(lerp(64 + day * 42, 58, night * 0.56));
  const baseB = Math.round(lerp(56 + day * 32, 72, night * 0.45));

  const stoneGrad = ctx.createLinearGradient(
    stoneX - rw * 0.6,
    groundY - rh * 1.05,
    stoneX + rw * 0.8,
    groundY + H * 0.02
  );
  stoneGrad.addColorStop(
    0,
    `rgb(${Math.min(240, baseR + 34)},${Math.min(238, baseG + 32)},${Math.min(232, baseB + 26)})`
  );
  stoneGrad.addColorStop(0.52, `rgb(${baseR},${baseG},${baseB})`);
  stoneGrad.addColorStop(
    1,
    `rgb(${Math.max(18, baseR - 34)},${Math.max(18, baseG - 32)},${Math.max(16, baseB - 28)})`
  );

  buildStonePath();
  ctx.fillStyle = stoneGrad;
  ctx.fill();

  // Clipped stone facets, natural fracture line, subtle lichen/moss & winter snow cap
  ctx.save();
  buildStonePath();
  ctx.clip();

  // Warm upper bevel plane
  ctx.fillStyle = `rgba(${Math.min(255, baseR + 48)},${Math.min(250, baseG + 42)},${Math.min(240, baseB + 32)},0.28)`;
  ctx.beginPath();
  ctx.ellipse(stoneX - rw * 0.14, groundY - rh * 0.78, rw * 0.72, rh * 0.34, -0.14, 0, Math.PI * 2);
  ctx.fill();

  // Natural hairline mineral crack
  ctx.strokeStyle = 'rgba(18, 16, 14, 0.34)';
  ctx.lineWidth = Math.max(0.85, H * 0.0045);
  ctx.beginPath();
  ctx.moveTo(stoneX - rw * 0.46, groundY - rh * 0.48);
  ctx.quadraticCurveTo(stoneX - rw * 0.08, groundY - rh * 0.34, stoneX + rw * 0.34, groundY - rh * 0.52);
  ctx.stroke();

  // Subtle green meadow moss tuck along the stone's shady lower left edge
  if (snow < 0.45) {
    const mossAlpha = (1 - snow * 1.8) * 0.42;
    ctx.fillStyle = rgbStr(palette.treeFoliageMid, mossAlpha);
    ctx.beginPath();
    ctx.ellipse(stoneX - rw * 0.56, groundY - rh * 0.18, rw * 0.32, rh * 0.19, -0.18, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft snow cap resting on top of the boulder in Winter / Snow mode
  if (snow > 0.06) {
    ctx.fillStyle = rgbStr(palette.grassHighlight, snow * 0.86);
    ctx.beginPath();
    ctx.ellipse(stoneX - rw * 0.06, groundY - rh * 0.9, rw * 0.76, rh * 0.28, -0.06, 0, Math.PI * 2);
    ctx.fill();
  }

  // Lower ground crevice AO inside stone base
  ctx.fillStyle = 'rgba(8, 10, 8, 0.42)';
  ctx.fillRect(stoneX - rw * 1.1, groundY - rh * 0.08, rw * 2.2, rh * 0.32);

  ctx.restore();

  // Sunlit or moonlit top rim highlight
  ctx.strokeStyle =
    night > 0.45
      ? rgbStr(palette.moonLightColor, 0.34 * night)
      : rgbStr(palette.rimLight, palette.rimIntensity * 0.44);
  ctx.lineWidth = Math.max(0.95, H * 0.005);
  ctx.beginPath();
  ctx.moveTo(stoneX - rw * 0.72, groundY - rh * 0.72);
  ctx.quadraticCurveTo(stoneX - rw * 0.12, groundY - rh * 1.04, stoneX + rw * 0.62, groundY - rh * 0.74);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws the traveler's wooden forked staff (asa) smoothly transitioning from upright
 * standing grip to propped naturally beside his shoulder/knee while resting at the roadside.
 */
function drawProppedRoadsideStaff(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  groundY: number,
  H: number,
  propT: number, // 0 = standing upright beside hand, 1 = propped diagonally beside seated shoulder
  tones: PaletteTones,
  palette: AtmospherePalette
): void {
  const staffLen = H * 0.84;
  // Upright standing position -> gently angled propped position right beside shoulder/knee
  const bx = lerp(centerX + H * 0.11, centerX + H * 0.155, propT);
  const by = groundY + H * 0.008;
  const ang = lerp(-0.04, -0.34, propT); // top leans softly back toward shoulder/fieldstone

  const tx = bx + Math.sin(ang) * staffLen;
  const ty = by - Math.cos(ang) * staffLen;
  const mx = (bx + tx) * 0.5 + Math.cos(ang) * H * 0.007;
  const my = (by + ty) * 0.5 + Math.sin(ang) * H * 0.007;

  const staffW = Math.max(2.0, H * 0.013);
  const woodBase = `rgb(${Math.min(255, tones.baseR + 30)},${Math.min(255, tones.baseG + 18)},${Math.min(255, tones.baseB + 8)})`;
  const woodGrain = `rgba(${Math.min(255, tones.baseR + 74)},${Math.min(255, tones.baseG + 50)},${Math.min(255, tones.baseB + 26)},0.52)`;

  ctx.save();
  ctx.lineCap = 'round';

  // Grounded tip shadow anchored directly where staff touches meadow turf
  ctx.fillStyle = `rgba(6, 14, 6, ${(palette.shadowAlpha * 0.56).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(bx + H * 0.014, by + H * 0.004, H * 0.026, H * 0.009, 0, 0, Math.PI * 2);
  ctx.fill();

  // Main wooden shaft
  ctx.strokeStyle = woodBase;
  ctx.lineWidth = staffW;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.quadraticCurveTo(mx, my, tx, ty);
  ctx.stroke();

  // Subtle wood highlight grain
  ctx.strokeStyle = woodGrain;
  ctx.lineWidth = Math.max(0.7, staffW * 0.26);
  ctx.beginPath();
  ctx.moveTo(bx, by - staffW * 0.16);
  ctx.quadraticCurveTo(mx, my - staffW * 0.16, tx, ty - staffW * 0.14);
  ctx.stroke();

  // Characteristic wooden fork near upper end
  const fu = 0.85;
  const mt = 1 - fu;
  const fx = mt * mt * bx + 2 * mt * fu * mx + fu * fu * tx;
  const fy = mt * mt * by + 2 * mt * fu * my + fu * fu * ty;
  const forkAng = ang + 0.52;
  const forkLen = H * 0.056;
  ctx.strokeStyle = woodBase;
  ctx.lineWidth = staffW * 0.68;
  ctx.beginPath();
  ctx.moveTo(fx, fy);
  ctx.lineTo(fx + Math.sin(forkAng) * forkLen, fy - Math.cos(forkAng) * forkLen);
  ctx.stroke();

  // Sunlit/moonlit rim edge along staff
  ctx.strokeStyle = rgbStr(palette.rimLight, palette.rimIntensity * 0.5);
  ctx.lineWidth = Math.max(0.7, staffW * 0.24);
  ctx.beginPath();
  ctx.moveTo(bx, by - staffW * 0.34);
  ctx.quadraticCurveTo(mx, my - staffW * 0.34, tx, ty - staffW * 0.34);
  ctx.stroke();

  ctx.restore();
}

/**
 * Renders the dignified roadside resting traveler (sitting on his spread dark wool aba
 * beside a low fieldstone on the grassy verge — NEVER lying in the middle of the path!).
 * Features:
 *  - Smooth standing -> sitting transition (zero snap/teleport),
 *  - Relaxed drawn-knee / cross-legged roadside posture with back slightly eased,
 *  - One forearm resting calmly on his drawn knee, other hand resting lightly on his propped staff,
 *  - Deep serene breathing rhythm in chest & shoulders,
 *  - Wind-fluttering sarık taylasan & subtle entari hem ripple,
 *  - Periodic unhurried head lift gazing quietly toward the distant hills & horizon.
 */
function drawRoadsideSeatedTraveler(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  groundY: number,
  H: number,
  sitProgress: number, // 0 = standing profile, 1 = fully seated resting on aba
  abaRemovedT: number, // 0 = wearing aba, 1 = aba spread beneath him showing opaque entari
  alpha: number,
  windTime: number,
  windStrength: number,
  tones: PaletteTones,
  palette: AtmospherePalette,
  assets: ProceduralAssets
): void {
  if (alpha <= 0.01) return;

  // Deep, calm resting breath cycle (~6.2s per slow inhale/exhale)
  const breathCycle = Math.sin(windTime * 1.02);
  const breath = breathCycle * H * 0.0042 * (0.4 + 0.6 * sitProgress);
  const shoulderBreath = breathCycle * H * 0.0024 * sitProgress;

  // Occasional unhurried head lift to gaze at the distant mountains & horizon (every ~9-12s)
  const gazeRaw =
    Math.sin(windTime * 0.38 - 0.8) * 0.64 + Math.sin(windTime * 0.19 + 1.7) * 0.36;
  const horizonGaze = smoothstep(0.24, 0.84, gazeRaw) * smoothstep(0.78, 1.0, sitProgress);

  // Subtle wind ripple on lower entari hem
  const hemRipple = Math.sin(windTime * 2.35 + 0.6) * H * 0.0042 * windStrength * sitProgress;

  // =========================================================================
  // ANATOMICAL SKELETON (HIP -> SLIGHTLY RELAXED SPINE -> SHOULDER -> COLLAR/NECK)
  // =========================================================================
  const hipX = centerX - H * lerp(0.02, 0.095, sitProgress);
  const hipY = groundY - H * lerp(0.45, 0.036, sitProgress);

  // Gentle forward lean while spreading aba / lowering down, then eases slightly back in rest!
  const bendMid = Math.sin(sitProgress * Math.PI) * 0.24;
  const restRecline = smoothstep(0.65, 1.0, sitProgress) * 0.026;
  const shoulderX = hipX + H * (0.014 + bendMid * 0.12 - restRecline);
  const shoulderY = hipY - H * lerp(0.308, 0.312, sitProgress) + breath;

  // Collar/neck pivot fused directly at top of shoulders (ZERO floating head gap!)
  const neckPivotX = shoulderX + H * (0.014 + bendMid * 0.032 + horizonGaze * 0.008);
  const neckPivotY = shoulderY - H * 0.004 + shoulderBreath * 0.5;

  // Head tilt: gently bowed during sit-down, calm neutral rest when settled, gently lifts toward horizon!
  const settledHeadTilt = lerp(0.055, -0.155, horizonGaze) + Math.sin(windTime * 0.52) * 0.018;
  const headTilt = lerp(0.04, settledHeadTilt, sitProgress) + bendMid * 0.32;

  const wearingAba = abaRemovedT < 0.36;
  const garmentTop = wearingAba ? tones.abaMid : tones.entariLit;
  const garmentMid = wearingAba ? tones.abaDark : tones.entariMid;
  const garmentShade = wearingAba ? tones.abaDeep : tones.entariShade;
  const garmentDeep = wearingAba ? tones.abaDeep : tones.entariDeep;

  ctx.save();
  ctx.globalAlpha = alpha;

  // 1. Grounded seated contact shadow on top of the spread wool aba
  if (sitProgress > 0.3) {
    const shAlpha = smoothstep(0.3, 0.88, sitProgress) * 0.48;
    ctx.fillStyle = `rgba(6, 5, 4, ${shAlpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(hipX + H * 0.09, groundY + H * 0.012, H * 0.225, H * 0.034, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Far-side (left) arm resting gently forward toward his propped wooden staff / far knee
  const settledArmBlend = smoothstep(0.62, 0.96, sitProgress);
  if (settledArmBlend > 0.08) {
    const farShX = shoulderX + H * 0.026;
    const farShY = shoulderY + H * 0.046 + shoulderBreath;
    // Far hand reaches calmly across to rest lightly on the propped wooden staff shaft!
    const farElbowX = shoulderX + H * 0.078;
    const farElbowY = shoulderY + H * 0.145 + breath * 0.6;
    const farWristX = centerX + H * 0.068;
    const farWristY = groundY - H * 0.225 + breath * 0.45;
    ctx.save();
    ctx.globalAlpha = alpha * settledArmBlend;
    drawTaperedSleeveSegment(
      ctx,
      farShX,
      farShY,
      farElbowX,
      farElbowY,
      H * 0.028,
      H * 0.023,
      garmentShade,
      garmentDeep
    );
    drawTaperedSleeveSegment(
      ctx,
      farElbowX,
      farElbowY,
      farWristX,
      farWristY,
      H * 0.022,
      H * 0.016,
      garmentShade,
      garmentDeep
    );
    drawProfileHand(ctx, farWristX, farWristY, -0.22, H, tones, 0, true);
    ctx.restore();
  }

  // 3. Lower body: smooth standing legs -> relaxed traveler's drawn-knee & tucked-leg seated şalvar
  if (sitProgress < 0.72) {
    const standAlpha = 1 - smoothstep(0.45, 0.72, sitProgress);
    ctx.save();
    ctx.globalAlpha = alpha * standAlpha;
    ctx.fillStyle = tones.salvarDark;
    ctx.beginPath();
    ctx.moveTo(hipX - H * 0.055, hipY - H * 0.03);
    ctx.lineTo(hipX + H * 0.068, hipY - H * 0.02);
    ctx.lineTo(centerX + H * 0.048, groundY - H * 0.025);
    ctx.lineTo(centerX - H * 0.062, groundY - H * 0.025);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = tones.abaDeep;
    ctx.beginPath();
    ctx.ellipse(centerX + H * 0.015, groundY - H * 0.012, H * 0.052, H * 0.02, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Drawn-knee anchor (so near forearm rests right across the relaxed raised knee!)
  const drawnKneeX = hipX + H * 0.195;
  const drawnKneeY = hipY - H * 0.145;

  if (sitProgress > 0.22) {
    const legAlpha = smoothstep(0.22, 0.78, sitProgress);
    ctx.save();
    ctx.globalAlpha = alpha * legAlpha;

    // 3a. Far tucked leg resting cross-legged flat on the spread wool aba
    ctx.fillStyle = tones.salvarDeep;
    ctx.beginPath();
    ctx.moveTo(hipX + H * 0.02, hipY - H * 0.02);
    ctx.quadraticCurveTo(hipX + H * 0.18, hipY - H * 0.052, hipX + H * 0.295, hipY - H * 0.004);
    ctx.quadraticCurveTo(hipX + H * 0.31, hipY + H * 0.036, hipX + H * 0.195, hipY + H * 0.044);
    ctx.lineTo(hipX + H * 0.01, hipY + H * 0.042);
    ctx.closePath();
    ctx.fill();

    // Far dark leather mes boot peeking calmly beneath tucked shin
    ctx.fillStyle = tones.abaDeep;
    ctx.beginPath();
    ctx.ellipse(hipX + H * 0.278, hipY + H * 0.026, H * 0.044, H * 0.018, 0.12, 0, Math.PI * 2);
    ctx.fill();

    // 3b. Near leg: traveler's gently drawn-up knee (classic serene roadside rest!)
    const kneeGrad = ctx.createLinearGradient(
      hipX - H * 0.04,
      drawnKneeY - H * 0.02,
      hipX + H * 0.24,
      hipY + H * 0.05
    );
    kneeGrad.addColorStop(0, tones.salvarLit);
    kneeGrad.addColorStop(0.55, tones.salvarDark);
    kneeGrad.addColorStop(1, tones.salvarDeep);

    ctx.fillStyle = kneeGrad;
    ctx.beginPath();
    ctx.moveTo(hipX - H * 0.078, hipY - H * 0.032);
    // Thigh rising gently to the rounded bent knee
    ctx.bezierCurveTo(
      hipX + H * 0.02,
      hipY - H * 0.115,
      drawnKneeX - H * 0.055,
      drawnKneeY - H * 0.028,
      drawnKneeX + H * 0.012,
      drawnKneeY + H * 0.004
    );
    // Shin descending calmly down to the planted mes boot on the aba
    ctx.bezierCurveTo(
      drawnKneeX + H * 0.058,
      drawnKneeY + H * 0.032,
      hipX + H * 0.258,
      hipY - H * 0.032,
      hipX + H * 0.238,
      hipY + H * 0.028
    );
    ctx.lineTo(hipX + H * 0.145, hipY + H * 0.042);
    ctx.quadraticCurveTo(hipX + H * 0.02, hipY + H * 0.054, hipX - H * 0.098, hipY + H * 0.024);
    ctx.closePath();
    ctx.fill();

    // Soft şalvar drape crease along bent thigh/calf
    ctx.strokeStyle = 'rgba(12, 9, 7, 0.36)';
    ctx.lineWidth = Math.max(1.0, H * 0.0054);
    ctx.beginPath();
    ctx.moveTo(hipX + H * 0.015, hipY - H * 0.03);
    ctx.quadraticCurveTo(drawnKneeX - H * 0.025, drawnKneeY + H * 0.045, hipX + H * 0.16, hipY + H * 0.018);
    ctx.stroke();

    // Near planted dark leather mes boot resting solidly on the wool aba
    ctx.fillStyle = tones.abaDeep;
    ctx.beginPath();
    ctx.ellipse(hipX + H * 0.242, hipY + H * 0.033, H * 0.046, H * 0.018, 0.05, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // 4. Opaque sculpted torso (with subtle breathing expansion & wind-rippled lower hem!)
  const buildTorsoPath = () => {
    ctx.beginPath();
    ctx.moveTo(neckPivotX - H * 0.036, neckPivotY + H * 0.006);
    ctx.bezierCurveTo(
      shoulderX - H * 0.08,
      shoulderY + H * 0.018,
      shoulderX - H * 0.106,
      shoulderY + H * 0.09,
      shoulderX - H * 0.102,
      shoulderY + H * 0.168
    );
    ctx.bezierCurveTo(
      shoulderX - H * 0.096,
      hipY - H * 0.102,
      hipX - H * 0.112 + hemRipple * 0.4,
      hipY - H * 0.042,
      hipX - H * 0.098 + hemRipple,
      hipY + H * 0.026
    );
    ctx.bezierCurveTo(
      hipX - H * 0.018 + hemRipple * 0.5,
      hipY + H * 0.046,
      hipX + H * 0.072,
      hipY + H * 0.032,
      hipX + H * 0.132,
      hipY - H * 0.008
    );
    ctx.bezierCurveTo(
      hipX + H * 0.122,
      hipY - H * 0.074,
      shoulderX + H * 0.095 + breath * 0.35,
      hipY - H * 0.138,
      shoulderX + H * 0.094 + breath * 0.45,
      shoulderY + H * 0.114
    );
    ctx.bezierCurveTo(
      shoulderX + H * 0.091 + breath * 0.3,
      shoulderY + H * 0.045,
      neckPivotX + H * 0.054,
      neckPivotY + H * 0.014,
      neckPivotX + H * 0.036,
      neckPivotY + H * 0.006
    );
    ctx.closePath();
  };

  const torsoGrad = ctx.createLinearGradient(
    shoulderX - H * 0.11,
    shoulderY,
    shoulderX + H * 0.12,
    hipY
  );
  torsoGrad.addColorStop(0, garmentDeep);
  torsoGrad.addColorStop(0.28, garmentShade);
  torsoGrad.addColorStop(0.7, garmentMid);
  torsoGrad.addColorStop(1, garmentTop);

  buildTorsoPath();
  ctx.fillStyle = torsoGrad;
  ctx.fill();

  // Clipped woven texture, kuşak waist sash & natural linen folds
  ctx.save();
  buildTorsoPath();
  ctx.clip();

  const woolPat = getCachedWoolPattern(ctx, assets.woolFabricTexture);
  if (woolPat) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = wearingAba ? 0.24 : 0.14;
    ctx.translate(shoulderX, hipY);
    ctx.fillStyle = woolPat;
    ctx.fillRect(-H * 0.25, -H * 0.42, H * 0.5, H * 0.52);
    ctx.restore();
  }

  if (!wearingAba) {
    const sashY = hipY - H * 0.075;
    const sashGrad = ctx.createLinearGradient(hipX - H * 0.11, sashY, hipX + H * 0.14, sashY);
    sashGrad.addColorStop(0, tones.sashDark);
    sashGrad.addColorStop(0.55, tones.sashLit);
    sashGrad.addColorStop(1, tones.sashDark);

    ctx.fillStyle = sashGrad;
    ctx.beginPath();
    ctx.moveTo(hipX - H * 0.11, sashY - H * 0.022);
    ctx.quadraticCurveTo(hipX + H * 0.01, sashY - H * 0.006, hipX + H * 0.135, sashY - H * 0.02);
    ctx.lineTo(hipX + H * 0.135, sashY + H * 0.024);
    ctx.quadraticCurveTo(hipX + H * 0.01, sashY + H * 0.038, hipX - H * 0.11, sashY + H * 0.022);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(24, 16, 10, 0.34)';
    ctx.lineWidth = Math.max(0.9, H * 0.0045);
    ctx.beginPath();
    ctx.moveTo(hipX - H * 0.1, sashY + H * 0.002);
    ctx.quadraticCurveTo(hipX + H * 0.01, sashY + H * 0.016, hipX + H * 0.128, sashY + H * 0.003);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(32, 22, 15, 0.24)';
  ctx.lineWidth = Math.max(1.0, H * 0.0056);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(shoulderX - H * 0.032, shoulderY + H * 0.055);
  ctx.quadraticCurveTo(shoulderX - H * 0.048, hipY - H * 0.14, hipX - H * 0.032, hipY + H * 0.01);
  ctx.moveTo(shoulderX + H * 0.035, shoulderY + H * 0.05);
  ctx.quadraticCurveTo(shoulderX + H * 0.052, hipY - H * 0.13, hipX + H * 0.068, hipY + H * 0.01);
  ctx.stroke();
  ctx.restore();

  // Sunlit/moonlit back-spine rim highlight
  ctx.strokeStyle = rgbStr(palette.rimLight, palette.rimIntensity * 0.52);
  ctx.lineWidth = Math.max(1.0, H * 0.0052);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(neckPivotX - H * 0.036, neckPivotY + H * 0.006);
  ctx.bezierCurveTo(
    shoulderX - H * 0.08,
    shoulderY + H * 0.018,
    shoulderX - H * 0.106,
    shoulderY + H * 0.09,
    shoulderX - H * 0.102,
    shoulderY + H * 0.168
  );
  ctx.stroke();

  // 5. Anatomically fused collar, solid neck & layered head/sarık/beard with wind taylasan
  drawConnectedHeadAndNeck(
    ctx,
    neckPivotX,
    neckPivotY,
    H,
    headTilt,
    bendMid * 0.26 - restRecline * 1.4,
    garmentMid,
    garmentDeep,
    0,
    windTime,
    windStrength,
    tones,
    palette,
    false
  );

  // 6. Near (right) articulated arm resting calmly over the drawn knee!
  const reachBlend = smoothstep(0.62, 0.96, sitProgress);
  const nearShX = shoulderX - H * 0.018;
  const nearShY = shoulderY + H * 0.052 + shoulderBreath;

  const loweringElbowX = shoulderX + H * (0.045 + bendMid * 0.09);
  const loweringElbowY = shoulderY + H * 0.145;
  const loweringWristX = shoulderX + H * (0.14 + bendMid * 0.2);
  const loweringWristY = lerp(hipY + H * 0.03, groundY - H * 0.05, bendMid * 2.0);

  const restElbowX = shoulderX + H * 0.058;
  const restElbowY = shoulderY + H * 0.168 + breath * 0.7;
  const restWristX = drawnKneeX + H * 0.025;
  const restWristY = drawnKneeY - H * 0.004 + breath * 0.4;

  const nearElbowX = lerp(loweringElbowX, restElbowX, reachBlend);
  const nearElbowY = lerp(loweringElbowY, restElbowY, reachBlend);
  const nearWristX = lerp(loweringWristX, restWristX, reachBlend);
  const nearWristY = lerp(loweringWristY, restWristY, reachBlend);
  const nearHandAng = lerp(0.32, 0.42, reachBlend);

  drawTaperedSleeveSegment(
    ctx,
    nearShX,
    nearShY,
    nearElbowX,
    nearElbowY,
    H * 0.035,
    H * 0.027,
    garmentTop,
    garmentShade,
    rgbStr(palette.rimLight, palette.rimIntensity * 0.34),
    Math.max(0.85, H * 0.0042)
  );
  drawTaperedSleeveSegment(
    ctx,
    nearElbowX,
    nearElbowY,
    nearWristX,
    nearWristY,
    H * 0.026,
    H * 0.019,
    garmentTop,
    garmentShade,
    rgbStr(palette.rimLight, palette.rimIntensity * 0.3),
    Math.max(0.85, H * 0.004)
  );
  drawProfileHand(ctx, nearWristX, nearWristY, nearHandAng, H, tones, 0, false);

  ctx.restore();
}

/**
 * Extra delicate roadside meadow grass blades overlapping the front edge of the stone & heybe
 * so every roadside resting element sits physically embedded into the verge turf.
 */
function drawRoadsideForegroundTufts(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  groundY: number,
  H: number,
  alpha: number,
  windTime: number,
  windStrength: number,
  palette: AtmospherePalette
): void {
  if (alpha <= 0.02) return;
  const snow = palette.snowFactor;
  const bladeAlpha = alpha * (0.9 - snow * 0.32);

  ctx.save();
  ctx.lineCap = 'round';
  const tufts = [
    { dx: -0.52, dy: 0.022, h: 0.036, lean: -0.012, dark: true },
    { dx: -0.44, dy: 0.025, h: 0.028, lean: 0.008, dark: false },
    { dx: -0.35, dy: 0.027, h: 0.033, lean: -0.006, dark: true },
    { dx: 0.28, dy: 0.026, h: 0.034, lean: 0.009, dark: true },
    { dx: 0.39, dy: 0.024, h: 0.027, lean: -0.008, dark: false },
    { dx: 0.49, dy: 0.022, h: 0.035, lean: 0.012, dark: true },
  ];
  for (let i = 0; i < tufts.length; i++) {
    const t = tufts[i];
    const bx = centerX + H * t.dx;
    const by = groundY + H * t.dy;
    const bh = H * t.h;
    const sway = Math.sin(windTime * 2.1 + i * 1.35) * H * 0.0055 * windStrength + H * t.lean;
    ctx.strokeStyle = t.dark
      ? rgbStr(palette.treeFoliageDark, bladeAlpha)
      : rgbStr(palette.treeFoliageMid, bladeAlpha * 0.9);
    ctx.lineWidth = Math.max(1.0, H * (t.dark ? 0.0056 : 0.0044));
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + sway * 0.44, by - bh * 0.56, bx + sway, by - bh);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Master orchestrator for Walking Mode ("Menzil Yolculuğu") roadside pause/rest.
 * Replaces mid-road lying with a serene, dignified roadside sitting rest off the dirt path:
 *  - restAnimT 0.00 -> 0.40 : dervish steps gently off the dirt path onto the right grassy verge
 *  - restAnimT 0.26 -> 0.46 : smooth crossfade from stepping rear view into side profile
 *  - restAnimT 0.34 -> 0.72 : dark wool aba unfolds on the grassy shoulder beside a low fieldstone
 *  - restAnimT 0.36 -> 0.82 : woven heybe set down beside him & forked wooden staff propped nearby
 *  - restAnimT 0.50 -> 1.00 : dervish calmly lowers into a relaxed drawn-knee seated rest,
 *                             breathing peacefully and occasionally lifting his gaze to the horizon.
 */
export function drawRoadsideRestScene(params: RoadsideRestParams): void {
  const {
    ctx,
    centerX,
    groundY,
    height: H,
    restAnimT,
    facing = -1,
    windTime,
    windStrength,
    palette,
    assets,
  } = params;

  if (restAnimT <= 0.04) return;

  const tones = buildDervishTones(palette);

  const stoneAlpha = smoothstep(0.06, 0.36, restAnimT);
  const sideViewAlpha = smoothstep(0.26, 0.46, restAnimT);
  const abaSpreadT = smoothstep(0.34, 0.72, restAnimT);
  const staffPropT = smoothstep(0.36, 0.82, restAnimT);
  const heybeAlpha = smoothstep(0.42, 0.78, restAnimT);
  const sitProgress = smoothstep(0.5, 1.0, restAnimT);
  const abaRemovedT = smoothstep(0.34, 0.54, restAnimT);

  ctx.save();
  if (facing === -1) {
    ctx.translate(centerX, 0);
    ctx.scale(-1, 1);
    ctx.translate(-centerX, 0);
  }

  // 1. Low weathered Anatolian fieldstone resting naturally on the grassy verge just behind him
  if (stoneAlpha > 0.01) {
    drawRoadsideFieldstone(ctx, centerX - H * 0.26, groundY - H * 0.006, H, stoneAlpha, palette);
  }

  // 2. Dark wool aba unfolding on the grassy roadside verge with tight contact shadow & grass blades
  drawSpreadingAbaOnGrass(
    ctx,
    centerX,
    groundY,
    H,
    abaSpreadT,
    0,
    windTime,
    windStrength,
    tones,
    palette,
    assets,
    true
  );

  // 3. Woven Anatolian heybe neatly set down on the grass right beside his hip/fieldstone
  if (heybeAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = heybeAlpha;
    drawGroundedHeybe(
      ctx,
      centerX - H * 0.29,
      groundY + H * 0.004,
      H,
      -0.14,
      false,
      false,
      0,
      palette,
      assets
    );
    ctx.restore();
  }

  // 4. Wooden forked staff (asa) propped right beside his shoulder/knee with grounded tip shadow
  if (sideViewAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = sideViewAlpha;
    drawProppedRoadsideStaff(ctx, centerX, groundY, H, staffPropT, tones, palette);
    ctx.restore();
  }

  // 5. 100% Opaque seated traveler resting peacefully on his spread aba
  if (sideViewAlpha > 0.01) {
    drawRoadsideSeatedTraveler(
      ctx,
      centerX,
      groundY,
      H,
      sitProgress,
      abaRemovedT,
      sideViewAlpha,
      windTime,
      windStrength,
      tones,
      palette,
      assets
    );
  }

  // 6. Extra meadow grass blades rising gently over the front verge perimeter (100% grounded!)
  if (stoneAlpha > 0.25) {
    drawRoadsideForegroundTufts(
      ctx,
      centerX,
      groundY,
      H,
      smoothstep(0.25, 0.8, restAnimT),
      windTime,
      windStrength,
      palette
    );
  }

  ctx.restore();
}

/**
 * Renders the grounded, fully settled anatomical dervish inside one of the 3 contemplative
 * sanctuary venues (Ağaç Gölgesi, Mağara İçi, or Dergâh Hücresi).
 * Uses 100% opaque anatomy, collar-rooted neck pivot, layered sarık, articulated two-segment arms,
 * lap-mounted heybe in reading mode, proportional anchored tesbih, and calm nap pose.
 */
export function drawSanctuaryDervish(params: RestSceneRenderParams): void {
  const {
    ctx,
    centerX,
    groundY,
    height: H,
    activePose,
    prevPose,
    poseBlend,
    venue = 'agac_golgesi',
    externalFireGlow = 0,
    windTime,
    windStrength,
    palette,
    assets,
  } = params;

  const tones = buildDervishTones(palette);
  const pb = smoothstep(0, 1, poseBlend);
  const napPresence = (activePose === 'nap' ? pb : 0) + (prevPose === 'nap' ? 1 - pb : 0);
  const readingPresence = (activePose === 'reading' ? pb : 0) + (prevPose === 'reading' ? 1 - pb : 0);
  const napWeight = clamp01(napPresence);
  const seatedWeight = 1 - napWeight;

  // 1. Ground-conforming dark wool aba on tree-hilltop grass or flat cave stone floor
  //    (Dergâh Hücresi has its own woven kilim/post rendered by sanctuaryRenderer!)
  if (venue !== 'dergah_hucresi') {
    drawSpreadingAbaOnGrass(
      ctx,
      centerX,
      groundY,
      H,
      1.0,
      externalFireGlow,
      windTime,
      windStrength,
      tones,
      palette,
      assets,
      venue === 'agac_golgesi'
    );
  }

  const facing = params.facing ?? 1;

  // 2. Woven Anatolian heybe resting beside the seated dervish
  //    (when sleeping on Dergâh bed, heybe stays neatly resting beside the kilim!)
  const keepHeybeOnFloor = Boolean(params.sleepTarget?.onBed);
  const seatedHeybeAlpha = (keepHeybeOnFloor ? 1 : 1 - napWeight) * (1 - clamp01(readingPresence));
  if (seatedHeybeAlpha > 0.01) {
    const isEating =
      (activePose === 'eating' && pb > 0.45) || (prevPose === 'eating' && pb < 0.55);
    ctx.save();
    ctx.globalAlpha = seatedHeybeAlpha;
    if (facing === -1) {
      ctx.translate(centerX, 0);
      ctx.scale(-1, 1);
      ctx.translate(-centerX, 0);
    }
    drawGroundedHeybe(
      ctx,
      centerX - H * (venue === 'dergah_hucresi' ? 0.265 : 0.255),
      groundY - H * 0.022,
      H,
      -0.12,
      isEating,
      false,
      externalFireGlow,
      palette,
      assets
    );
    ctx.restore();
  }

  // 3. 100% Opaque seated dervish (tesbih, reading, campfire, eating)
  if (seatedWeight > 0.01) {
    ctx.save();
    if (facing === -1) {
      ctx.translate(centerX, 0);
      ctx.scale(-1, 1);
      ctx.translate(-centerX, 0);
    }
    drawSideProfileSeatedBody(
      ctx,
      centerX,
      groundY,
      H,
      1.0,
      1.0,
      activePose,
      prevPose,
      poseBlend,
      seatedWeight,
      externalFireGlow,
      params,
      tones
    );
    ctx.restore();
  }

  // 4. 100% Opaque reclining nap pose:
  //    - On right-wall floor mattress with dark charcoal-olive quilt inside Dergâh Hücresi
  //    - Or on aba with heybe pillow in Ağaç Gölgesi / Mağara
  if (napWeight > 0.01) {
    const st = params.sleepTarget;
    drawSideProfileNapBody(
      ctx,
      st ? st.x : centerX,
      st ? st.y : groundY,
      st ? st.height : H,
      napWeight,
      windTime,
      windStrength,
      tones,
      palette,
      assets,
      Boolean(st?.onBed),
      externalFireGlow,
      st?.tiltAngle ?? 0,
      st?.quiltStyle ?? 'terracotta'
    );
  }
}
