import { ActiveRestPose } from '../types/menzil';
import { AtmospherePalette, rgbStr } from './atmosphere';
import { getCachedImage, MAGARA_1P_BG_URL } from './imageCache';
import {
  drawCaveValleyMountainCloudShadow,
  renderCave1PLivingAtmosphere,
} from './caveAtmosphere';
import { drawDriftingSkyClouds, prefersReducedMotion } from './natureLifeRenderer';
import { drawMountainValleyVista } from './sanctuaryRenderer';
import { computePanoramicCoverStageRect, drawCroppedCoverImage } from './sceneStageMath';
import { readAudioReactivity, stepAudioReactivity } from '../utils/audioReactivity';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

// ============================================================================
// SHARED 100% OPAQUE ANATOMICAL FIRST-PERSON ARM, CÜBBE SLEEVE & HAND RENDERER
// Zero floating hands, zero disconnected wrists, zero transparency bleed!
// ============================================================================

export type FirstPersonHandGrip =
  | 'rest'
  | 'hold_book'
  | 'hold_edge'
  | 'trace'
  | 'pinch'
  | 'pen'
  | 'tesbih'
  | 'warm'
  | 'staff';

export interface OpaqueFirstPersonArmParams {
  ctx: CanvasRenderingContext2D;
  side: -1 | 1; // -1 = left hand/arm, +1 = right hand/arm
  hx: number; // world palm center X
  hy: number; // world palm center Y
  angle: number; // hand rotation in radians
  scale: number; // visual scale (~0.7..1.4)
  lift?: number; // 0..1 elevation off surface (softens contact shadow)
  grip: FirstPersonHandGrip;
  sleeveAnchorX: number; // far offscreen bottom-left / bottom-right shoulder-elbow anchor X
  sleeveAnchorY: number; // far offscreen bottom-left / bottom-right shoulder-elbow anchor Y
  warmGlow: number; // 0..1.5 combined candle + fireplace warmth
  daylight: number; // 0..1 ambient daylight brightness
  tesbihPullPulse?: number; // 0..1 animated pinching slide of thumb & index during tesbih bead pull
  castShadow?: boolean;
  /** Optional callback invoked inside hand-local space AFTER back fingers & palm, BEFORE front index & thumb */
  drawHeldObjectBetweenFingers?: (ctx: CanvasRenderingContext2D) => void;
}

/**
 * Renders a 100% opaque, anatomically continuous first-person forearm in a dark wool cübbe sleeve (yen),
 * cream cotton inner cuff (gömlek manşeti), solid wrist locked geometrically to the rotated palm,
 * articulated two-segment fingers with nails, opposable thumb, warm rim lighting, and contact shadow.
 */
export function drawOpaqueFirstPersonArmAndHand(p: OpaqueFirstPersonArmParams): void {
  const {
    ctx,
    side,
    hx,
    hy,
    angle,
    scale,
    grip,
    sleeveAnchorX,
    sleeveAnchorY,
    warmGlow,
    daylight,
    castShadow = true,
  } = p;
  const lift = clamp01(p.lift ?? 0);
  const pullPulse = clamp01(p.tesbihPullPulse ?? 0);

  // Compute exact world-space wrist-cuff junction by transforming hand-local (0, 26) through rotation & scale!
  // This guarantees ZERO gap or disconnect at ANY hand rotation angle!
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const localCuffX = 2 * side * scale;
  const localCuffY = 25 * scale;
  const cuffX = hx + localCuffX * cosA - localCuffY * sinA;
  const cuffY = hy + localCuffX * sinA + localCuffY * cosA;

  // Slightly deeper overlap point inside palm base so dark wool yen & cream cuff seamlessly hug the wrist
  const localOverlapX = 1 * side * scale;
  const localOverlapY = 18 * scale;
  const overlapX = hx + localOverlapX * cosA - localOverlapY * sinA;
  const overlapY = hy + localOverlapX * sinA + localOverlapY * cosA;

  // Ambient + warm candle/fire skin lighting (always 100% opaque rgb!)
  const baseLight = clamp(0.42 + daylight * 0.48 + warmGlow * 0.34, 0.38, 1.15);
  const warmTint = clamp(warmGlow * 0.24, 0, 0.28);

  const skinHi = `rgb(${clamp(Math.round((230 + warmTint * 30) * baseLight), 65, 255)}, ${clamp(
    Math.round((184 + warmTint * 12) * baseLight),
    50,
    236
  )}, ${clamp(Math.round((146 - warmTint * 14) * baseLight), 38, 204)})`;
  const skinMid = `rgb(${clamp(Math.round((204 + warmTint * 24) * baseLight), 56, 242)}, ${clamp(
    Math.round((154 + warmTint * 8) * baseLight),
    42,
    208
  )}, ${clamp(Math.round((118 - warmTint * 12) * baseLight), 32, 174)})`;
  const skinDeep = `rgb(${clamp(Math.round((148 + warmTint * 14) * baseLight), 38, 198)}, ${clamp(
    Math.round((104 + warmTint * 4) * baseLight),
    28,
    154
  )}, ${clamp(Math.round((78 - warmTint * 10) * baseLight), 20, 124)})`;
  const nailCol = `rgb(${clamp(Math.round(238 * baseLight), 82, 252)}, ${clamp(
    Math.round(202 * baseLight),
    68,
    232
  )}, ${clamp(Math.round(174 * baseLight), 56, 210)})`;
  const creaseCol = `rgba(${clamp(Math.round(112 * baseLight), 24, 132)}, ${clamp(
    Math.round(68 * baseLight),
    16,
    84
  )}, ${clamp(Math.round(46 * baseLight), 12, 62)}, 0.42)`;

  const woolLight = clamp(0.46 + daylight * 0.42 + warmGlow * 0.28, 0.42, 1.1);
  const woolDark = `rgb(${Math.round(20 * woolLight)}, ${Math.round(17 * woolLight)}, ${Math.round(14 * woolLight)})`;
  const woolMid = `rgb(${Math.round(44 * woolLight)}, ${Math.round(38 * woolLight)}, ${Math.round(31 * woolLight)})`;
  const woolHi = `rgb(${Math.round(62 * woolLight)}, ${Math.round(54 * woolLight)}, ${Math.round(44 * woolLight)})`;
  const woolDeep = `rgb(${Math.round(13 * woolLight)}, ${Math.round(11 * woolLight)}, ${Math.round(9 * woolLight)})`;

  const rimStrength = clamp01(warmGlow * 0.85 + daylight * 0.32);

  ctx.save();
  ctx.globalAlpha = 1; // STRICT 100% opacity guarantee — no ghost hands ever!

  // 1. Soft grounded contact shadow cast by forearm, palm & fingers onto surface below
  if (castShadow) {
    const shOffX = (-side * 6 - 3 + lift * 9) * scale;
    const shOffY = (9 + lift * 14) * scale;
    ctx.fillStyle = `rgba(6, 4, 2, ${(0.34 - lift * 0.14).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(hx + shOffX, hy + shOffY, 42 * scale, 26 * scale, angle, 0, Math.PI * 2);
    ctx.fill();

    if (lift < 0.35) {
      const contactA = (1 - lift / 0.35) * 0.26;
      ctx.fillStyle = `rgba(5, 3, 1, ${contactA.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(
        hx - side * 8 * scale,
        hy - 10 * scale + 5 * scale,
        24 * scale,
        12 * scale,
        angle,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }

  // 2. 100% OPAQUE Draped Dark Wool Cübbe Forearm Sleeve (yen) anchored solidly offscreen
  const sdx = sleeveAnchorX - cuffX;
  const sdy = sleeveAnchorY - cuffY;
  const sLen = Math.max(60, Math.hypot(sdx, sdy));
  const ux = sdx / sLen;
  const uy = sdy / sLen;
  const nx = -uy;
  const ny = ux;

  // Start sleeve slightly past cuffX toward overlapX so wrist NEVER detaches
  const slStartX = lerp(cuffX, overlapX, 0.35);
  const slStartY = lerp(cuffY, overlapY, 0.35);
  const cuffHW = 33 * scale;
  const baseHW = 88 * scale;
  const midX = lerp(slStartX, sleeveAnchorX, 0.46);
  const midY = lerp(slStartY, sleeveAnchorY, 0.46);
  const midHW = lerp(cuffHW, baseHW, 0.56);

  // Subtle drop shadow cast by billowing wool sleeve
  if (castShadow) {
    ctx.fillStyle = 'rgba(5, 3, 2, 0.30)';
    ctx.beginPath();
    ctx.moveTo(slStartX - nx * cuffHW + 8 * scale, slStartY - ny * cuffHW + 14 * scale);
    ctx.lineTo(sleeveAnchorX - nx * baseHW + 12 * scale, sleeveAnchorY - ny * baseHW + 18 * scale);
    ctx.lineTo(sleeveAnchorX + nx * baseHW + 12 * scale, sleeveAnchorY + ny * baseHW + 18 * scale);
    ctx.lineTo(slStartX + nx * cuffHW + 8 * scale, slStartY + ny * cuffHW + 14 * scale);
    ctx.closePath();
    ctx.fill();
  }

  const sleeveGrad = ctx.createLinearGradient(
    slStartX - nx * cuffHW,
    slStartY - ny * cuffHW,
    slStartX + nx * cuffHW,
    slStartY + ny * cuffHW
  );
  sleeveGrad.addColorStop(0.0, woolDark);
  sleeveGrad.addColorStop(0.28, woolHi);
  sleeveGrad.addColorStop(0.64, woolMid);
  sleeveGrad.addColorStop(1.0, woolDeep);

  ctx.fillStyle = sleeveGrad;
  ctx.beginPath();
  ctx.moveTo(slStartX - nx * cuffHW, slStartY - ny * cuffHW);
  ctx.quadraticCurveTo(
    midX - nx * (midHW * 1.07),
    midY - ny * (midHW * 1.07),
    sleeveAnchorX - nx * baseHW,
    sleeveAnchorY - ny * baseHW
  );
  ctx.lineTo(sleeveAnchorX + nx * baseHW, sleeveAnchorY + ny * baseHW);
  ctx.quadraticCurveTo(
    midX + nx * (midHW * 1.09),
    midY + ny * (midHW * 1.09),
    slStartX + nx * cuffHW,
    slStartY + ny * cuffHW
  );
  ctx.closePath();
  ctx.fill();

  // Sculpted wool drapery folds along forearm
  ctx.strokeStyle = 'rgba(6, 4, 3, 0.54)';
  ctx.lineWidth = 3.0 * scale;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(slStartX - nx * cuffHW * 0.34, slStartY - ny * cuffHW * 0.34);
  ctx.quadraticCurveTo(
    midX - nx * midHW * 0.28,
    midY - ny * midHW * 0.28,
    sleeveAnchorX - nx * baseHW * 0.24,
    sleeveAnchorY - ny * baseHW * 0.24
  );
  ctx.moveTo(slStartX + nx * cuffHW * 0.28, slStartY + ny * cuffHW * 0.28);
  ctx.quadraticCurveTo(
    midX + nx * midHW * 0.38,
    midY + ny * midHW * 0.38,
    sleeveAnchorX + nx * baseHW * 0.32,
    sleeveAnchorY + ny * baseHW * 0.32
  );
  ctx.stroke();

  // Faint woven wool highlight thread
  ctx.strokeStyle = `rgba(146, 128, 104, ${(0.15 * woolLight).toFixed(3)})`;
  ctx.lineWidth = 1.6 * scale;
  ctx.beginPath();
  ctx.moveTo(slStartX - nx * cuffHW * 0.1, slStartY - ny * cuffHW * 0.1);
  ctx.lineTo(sleeveAnchorX - nx * baseHW * 0.08, sleeveAnchorY - ny * baseHW * 0.08);
  ctx.stroke();

  // Warm amber candle/fire/sun rim light catching upper flank of dark wool sleeve
  if (rimStrength > 0.05) {
    const litSide = side === 1 ? -1 : 1;
    ctx.strokeStyle = `rgba(255, 206, 128, ${(0.34 * rimStrength).toFixed(3)})`;
    ctx.lineWidth = 2.3 * scale;
    ctx.beginPath();
    ctx.moveTo(slStartX + nx * cuffHW * litSide * 0.94, slStartY + ny * cuffHW * litSide * 0.94);
    ctx.quadraticCurveTo(
      midX + nx * midHW * litSide * 1.02,
      midY + ny * midHW * litSide * 1.02,
      lerp(slStartX, sleeveAnchorX, 0.72) + nx * lerp(cuffHW, baseHW, 0.72) * litSide * 0.96,
      lerp(slStartY, sleeveAnchorY, 0.72) + ny * lerp(cuffHW, baseHW, 0.72) * litSide * 0.96
    );
    ctx.stroke();
  }

  // Dark recessed sleeve-mouth shadow rim
  ctx.fillStyle = 'rgb(11, 8, 6)';
  ctx.beginPath();
  ctx.ellipse(
    slStartX + ux * 2.5 * scale,
    slStartY + uy * 2.5 * scale,
    cuffHW * 0.96,
    9.5 * scale,
    Math.atan2(ny, nx),
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Crisp folded cream cotton inner shirt cuff (gömlek manşeti) emerging seamlessly from yen
  const cuffGrad = ctx.createLinearGradient(
    cuffX - nx * cuffHW * 0.82,
    cuffY - ny * cuffHW * 0.82,
    cuffX + nx * cuffHW * 0.82,
    cuffY + ny * cuffHW * 0.82
  );
  cuffGrad.addColorStop(
    0.0,
    `rgb(${clamp(Math.round(168 * baseLight), 58, 224)}, ${clamp(Math.round(156 * baseLight), 54, 212)}, ${clamp(
      Math.round(134 * baseLight),
      46,
      190
    )})`
  );
  cuffGrad.addColorStop(
    0.45,
    `rgb(${clamp(Math.round(236 * baseLight), 86, 255)}, ${clamp(Math.round(224 * baseLight), 80, 248)}, ${clamp(
      Math.round(200 * baseLight),
      70,
      230
    )})`
  );
  cuffGrad.addColorStop(
    1.0,
    `rgb(${clamp(Math.round(152 * baseLight), 52, 210)}, ${clamp(Math.round(140 * baseLight), 48, 198)}, ${clamp(
      Math.round(120 * baseLight),
      40,
      176
    )})`
  );

  ctx.strokeStyle = cuffGrad;
  ctx.lineWidth = 8.4 * scale;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cuffX - nx * cuffHW * 0.78, cuffY - ny * cuffHW * 0.78);
  ctx.lineTo(cuffX + nx * cuffHW * 0.78, cuffY + ny * cuffHW * 0.78);
  ctx.stroke();

  // Thin shadow crease directly behind cream cuff
  ctx.strokeStyle = 'rgba(10, 7, 5, 0.65)';
  ctx.lineWidth = 2.0 * scale;
  ctx.beginPath();
  ctx.moveTo(cuffX - nx * cuffHW * 0.82 + ux * 4.5 * scale, cuffY - ny * cuffHW * 0.82 + uy * 4.5 * scale);
  ctx.lineTo(cuffX + nx * cuffHW * 0.82 + ux * 4.5 * scale, cuffY + ny * cuffHW * 0.82 + uy * 4.5 * scale);
  ctx.stroke();

  // 3. 100% OPAQUE SCULPTED ANATOMICAL HAND (Local canonical space: -X = radial/thumb side!)
  ctx.translate(hx, hy);
  ctx.rotate(angle);
  ctx.scale(side * scale, scale);

  const drawArticulatedFinger = (
    bx: number,
    by: number,
    len1: number,
    len2: number,
    w: number,
    ang1: number,
    ang2: number,
    showNail: boolean
  ) => {
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(ang1);

    // Subtle inter-finger shadow
    ctx.fillStyle = 'rgba(64, 36, 22, 0.26)';
    ctx.beginPath();
    ctx.roundRect(-w * 0.42, -len1 - 1, w * 1.02, len1 + 6, w * 0.46);
    ctx.fill();

    // Proximal phalanx (100% opaque)
    const fg1 = ctx.createLinearGradient(-w * 0.5, 0, w * 0.5, 0);
    fg1.addColorStop(0.0, skinHi);
    fg1.addColorStop(0.58, skinMid);
    fg1.addColorStop(1.0, skinDeep);
    ctx.fillStyle = fg1;
    ctx.beginPath();
    ctx.roundRect(-w * 0.5, -len1, w, len1 + 5, w * 0.46);
    ctx.fill();

    // PIP knuckle crease
    ctx.strokeStyle = creaseCol;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(-w * 0.34, -len1 + 1.5);
    ctx.quadraticCurveTo(0, -len1 + 0.2, w * 0.34, -len1 + 1.5);
    ctx.stroke();

    // Distal phalanx
    ctx.translate(0, -len1 + 1.5);
    ctx.rotate(ang2);
    const dw = w * 0.86;
    const fg2 = ctx.createLinearGradient(-dw * 0.5, 0, dw * 0.5, 0);
    fg2.addColorStop(0.0, skinHi);
    fg2.addColorStop(0.6, skinMid);
    fg2.addColorStop(1.0, skinDeep);
    ctx.fillStyle = fg2;
    ctx.beginPath();
    ctx.moveTo(-dw * 0.5, 2);
    ctx.lineTo(-dw * 0.42, -len2 + dw * 0.42);
    ctx.quadraticCurveTo(0, -len2 - 1.5, dw * 0.42, -len2 + dw * 0.42);
    ctx.lineTo(dw * 0.5, 2);
    ctx.closePath();
    ctx.fill();

    if (showNail && len2 > 8) {
      ctx.fillStyle = nailCol;
      ctx.beginPath();
      ctx.ellipse(0, -len2 + 4.2, dw * 0.33, 3.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(136, 92, 68, 0.28)';
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }

    if (rimStrength > 0.05) {
      ctx.strokeStyle = `rgba(255, 224, 166, ${(0.32 * rimStrength).toFixed(3)})`;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(-dw * 0.46, 0);
      ctx.lineTo(-dw * 0.38, -len2 + 4);
      ctx.stroke();
    }

    ctx.restore();
  };

  // Solid Wrist rooted deeply inside the cream cuff (local y = 12..30 matches localCuffY = 25!)
  const wristGrad = ctx.createLinearGradient(-17, 12, 19, 30);
  wristGrad.addColorStop(0, skinHi);
  wristGrad.addColorStop(0.58, skinMid);
  wristGrad.addColorStop(1, skinDeep);
  ctx.fillStyle = wristGrad;
  ctx.beginPath();
  ctx.moveTo(-17, 10);
  ctx.lineTo(18, 10);
  ctx.lineTo(20, 29);
  ctx.lineTo(-16, 29);
  ctx.closePath();
  ctx.fill();

  // Anatomical Dorsal Metacarpal Palm
  const palmGrad = ctx.createRadialGradient(-10, -4, 4, 2, 6, 36);
  palmGrad.addColorStop(0.0, skinHi);
  palmGrad.addColorStop(0.62, skinMid);
  palmGrad.addColorStop(1.0, skinDeep);
  ctx.fillStyle = palmGrad;
  ctx.beginPath();
  ctx.moveTo(-17, 18);
  ctx.quadraticCurveTo(-24, 4, -22, -11);
  ctx.quadraticCurveTo(-8, -19, 8, -16);
  ctx.quadraticCurveTo(22, -12, 23, 2);
  ctx.quadraticCurveTo(22, 16, 16, 22);
  ctx.closePath();
  ctx.fill();

  // Subtle dorsal extensor tendons & knuckle mounds
  ctx.strokeStyle = 'rgba(255, 232, 206, 0.16)';
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-10, 12);
  ctx.lineTo(-14, -10);
  ctx.moveTo(-2, 13);
  ctx.lineTo(-3, -12);
  ctx.moveTo(6, 13);
  ctx.lineTo(8, -10);
  ctx.stroke();

  ctx.fillStyle = 'rgba(116, 72, 46, 0.20)';
  for (const kx of [-15, -5, 6, 15]) {
    ctx.beginPath();
    ctx.ellipse(kx, -11 + Math.abs(kx) * 0.12, 3.6, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  type FingerSpec = {
    x: number;
    y: number;
    l1: number;
    l2: number;
    w: number;
    a1: number;
    a2: number;
    nail: boolean;
  };

  let fingers: FingerSpec[];
  if (grip === 'trace') {
    fingers = [
      { x: -16, y: -12, l1: 21, l2: 18, w: 8.6, a1: -0.18, a2: -0.06, nail: true },
      { x: -5, y: -13, l1: 15, l2: 10, w: 8.4, a1: -0.04, a2: 0.24, nail: false },
      { x: 6, y: -11, l1: 13, l2: 8, w: 7.8, a1: 0.08, a2: 0.30, nail: false },
      { x: 15, y: -7, l1: 11, l2: 7, w: 6.9, a1: 0.20, a2: 0.34, nail: false },
    ];
  } else if (grip === 'pen') {
    fingers = [
      { x: -16, y: -11, l1: 17, l2: 15, w: 8.5, a1: -0.32, a2: -0.22, nail: true },
      { x: -6, y: -12, l1: 16, l2: 13, w: 8.3, a1: -0.20, a2: -0.14, nail: true },
      { x: 5, y: -10, l1: 13, l2: 9, w: 7.6, a1: -0.02, a2: 0.22, nail: false },
      { x: 14, y: -6, l1: 11, l2: 7, w: 6.8, a1: 0.14, a2: 0.28, nail: false },
    ];
  } else if (grip === 'tesbih') {
    // Active animated pinching pull on index finger!
    const indexCurl = -0.34 - pullPulse * 0.22;
    const indexTipCurl = -0.24 - pullPulse * 0.26;
    fingers = [
      { x: -16, y: -11, l1: 18, l2: 14.5, w: 8.5, a1: indexCurl, a2: indexTipCurl, nail: true },
      { x: -5, y: -13, l1: 16, l2: 12, w: 8.3, a1: -0.12, a2: 0.06, nail: true },
      { x: 5, y: -11, l1: 13.5, l2: 9.5, w: 7.6, a1: 0.06, a2: 0.20, nail: false },
      { x: 14, y: -7, l1: 11.5, l2: 8, w: 6.8, a1: 0.18, a2: 0.26, nail: false },
    ];
  } else if (grip === 'pinch') {
    fingers = [
      { x: -16, y: -11, l1: 18, l2: 14, w: 8.5, a1: -0.34, a2: -0.24, nail: true },
      { x: -5, y: -13, l1: 17, l2: 13, w: 8.3, a1: -0.14, a2: -0.06, nail: true },
      { x: 5, y: -11, l1: 14, l2: 10, w: 7.6, a1: 0.04, a2: 0.16, nail: false },
      { x: 14, y: -7, l1: 12, l2: 8, w: 6.8, a1: 0.18, a2: 0.24, nail: false },
    ];
  } else if (grip === 'staff') {
    // Firm wrapped walking-staff grip (knuckles curled firmly around wooden shaft)
    fingers = [
      { x: -16, y: -10, l1: 15, l2: 11, w: 8.8, a1: -0.18, a2: 0.34, nail: false },
      { x: -5, y: -12, l1: 16, l2: 11, w: 8.8, a1: -0.06, a2: 0.36, nail: false },
      { x: 6, y: -10, l1: 15, l2: 10, w: 8.2, a1: 0.04, a2: 0.36, nail: false },
      { x: 15, y: -6, l1: 12, l2: 8, w: 7.2, a1: 0.14, a2: 0.34, nail: false },
    ];
  } else if (grip === 'hold_edge') {
    fingers = [
      { x: -16, y: -12, l1: 18, l2: 14, w: 8.6, a1: -0.22, a2: -0.12, nail: true },
      { x: -5, y: -14, l1: 20, l2: 15, w: 8.6, a1: -0.06, a2: -0.04, nail: true },
      { x: 6, y: -12, l1: 18, l2: 13, w: 8.0, a1: 0.06, a2: 0.06, nail: true },
      { x: 15, y: -8, l1: 14, l2: 10, w: 7.0, a1: 0.18, a2: 0.14, nail: true },
    ];
  } else {
    fingers = [
      { x: -16, y: -12, l1: 19, l2: 15, w: 8.6, a1: -0.12, a2: -0.04, nail: true },
      { x: -5, y: -14, l1: 21, l2: 16, w: 8.7, a1: -0.02, a2: 0.02, nail: true },
      { x: 6, y: -12, l1: 19, l2: 14, w: 8.0, a1: 0.08, a2: 0.08, nail: true },
      { x: 15, y: -8, l1: 15, l2: 11, w: 7.0, a1: 0.18, a2: 0.14, nail: true },
    ];
  }

  if (p.drawHeldObjectBetweenFingers) {
    // 1) Supporting lower fingers behind held object
    for (let i = 3; i >= 1; i--) {
      const f = fingers[i];
      drawArticulatedFinger(f.x, f.y, f.l1, f.l2, f.w, f.a1, f.a2, f.nail);
    }
    // 2) Held object (reed pen or active tesbih strand) layered authentically between fingers
    p.drawHeldObjectBetweenFingers(ctx);
    // 3) Index finger gripping cleanly over the held object
    const idxF = fingers[0];
    drawArticulatedFinger(idxF.x, idxF.y, idxF.l1, idxF.l2, idxF.w, idxF.a1, idxF.a2, idxF.nail);
  } else {
    for (let i = 3; i >= 0; i--) {
      const f = fingers[i];
      drawArticulatedFinger(f.x, f.y, f.l1, f.l2, f.w, f.a1, f.a2, f.nail);
    }
  }

  // 4. Opposable Sculpted Thumb (animates a real downward-inward pull during tesbih bead slide!)
  ctx.save();
  ctx.translate(-19, 5);
  const thumbRot =
    grip === 'pen'
      ? -0.52
      : grip === 'tesbih'
        ? -0.36 + pullPulse * 0.24
        : grip === 'pinch'
          ? -0.46
          : grip === 'staff'
            ? -0.32
            : -0.74;
  ctx.rotate(thumbRot);

  const thumbGrad = ctx.createLinearGradient(-5, 0, 5, 0);
  thumbGrad.addColorStop(0.0, skinHi);
  thumbGrad.addColorStop(0.65, skinMid);
  thumbGrad.addColorStop(1.0, skinDeep);
  ctx.fillStyle = thumbGrad;
  ctx.beginPath();
  ctx.moveTo(-5.5, 4);
  ctx.quadraticCurveTo(-6.2, -12, -4.6, -24);
  ctx.quadraticCurveTo(0, -28, 4.6, -24);
  ctx.quadraticCurveTo(5.8, -11, 5.2, 4);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = creaseCol;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-3.8, -12);
  ctx.lineTo(3.6, -11.5);
  ctx.stroke();

  ctx.fillStyle = nailCol;
  ctx.beginPath();
  ctx.ellipse(-0.5, -22, 3.0, 3.8, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 5. Warm rim light along dorsal arch of hand
  if (rimStrength > 0.05) {
    ctx.strokeStyle = `rgba(255, 226, 168, ${(0.38 * rimStrength).toFixed(3)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-21, -8);
    ctx.quadraticCurveTo(-8, -19, 10, -15);
    ctx.stroke();
  }

  ctx.restore();
}

// ============================================================================
// SHARED REALISTIC BEAD-BY-BEAD SLIDING FIRST-PERSON TESBİH RENDERER
// ============================================================================

export interface AnimatedTesbihParams {
  ctx: CanvasRenderingContext2D;
  pinchX: number; // world X right between thumb & index finger
  pinchY: number; // world Y right between thumb & index finger
  scale: number;
  beadProgress: number; // monotonically advances +1.0 per bead pull!
  pullPulse: number; // 0..1 active finger slide impulse
  pendulumAngle: number; // damped natural gravity swing
  windTime: number;
  warmGlow: number;
  daylight: number;
}

/**
 * Draws a closed circular loop of 22 glossy dark walnut/amber wooden beads anchored directly
 * to the right hand's pinching thumb & index finger. Each pull visibly slides EVERY bead one
 * step around the loop along the taut braided cord, with a carved imame and silk tassel
 * hanging naturally by gravity!
 */
export function drawAnimatedFirstPersonTesbih(p: AnimatedTesbihParams): void {
  const { ctx, pinchX, pinchY, scale, beadProgress, pullPulse, pendulumAngle, windTime, warmGlow, daylight } = p;

  const swing = pendulumAngle + Math.sin(windTime * 1.45) * 0.035;
  const totalBeads = 22;
  const loopDrop = 114 * scale;
  const loopHalfW = 34 * scale;
  const beadR = 4.9 * scale;
  const light = clamp(0.45 + daylight * 0.45 + warmGlow * 0.35, 0.42, 1.15);

  // Sample a natural gravity-draped teardrop loop parameterized by u in [0, 1)
  // u = 0 is the exact bead pinched between thumb & index finger!
  // u advances clockwise: down the outer-right strand, around the bottom apex, and up the left strand!
  const sampleLoop = (uRaw: number): { x: number; y: number; depth: number } => {
    const u = ((uRaw % 1) + 1) % 1;
    const theta = u * Math.PI * 2;
    const dropFactor = 0.5 - 0.5 * Math.cos(theta); // 0 at pinch (u=0), 1 at bottom apex (u=0.5)
    const widthEnvelope = Math.sin(theta) * (0.42 + 0.62 * Math.sin(dropFactor * Math.PI * 0.86));
    const swayShift = swing * dropFactor * 52 * scale;
    // Slight tug downward when thumb slides the active bead
    const tugY = pullPulse * 3.2 * scale * Math.sin(dropFactor * Math.PI);

    return {
      x: pinchX + widthEnvelope * loopHalfW + swayShift,
      y: pinchY + dropFactor * loopDrop + tugY,
      depth: Math.cos(theta * 0.5), // subtle front/back layering cue
    };
  };

  ctx.save();
  ctx.globalAlpha = 1;

  // 1. Braided dark silk cord tracing the closed teardrop loop
  ctx.strokeStyle = `rgba(${Math.round(78 * light)}, ${Math.round(52 * light)}, ${Math.round(30 * light)}, 0.88)`;
  ctx.lineWidth = 1.7 * scale;
  ctx.beginPath();
  const cordSteps = 44;
  for (let s = 0; s <= cordSteps; s++) {
    const pt = sampleLoop(s / cordSteps);
    if (s === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  }
  ctx.closePath();
  ctx.stroke();

  // 2. Smoothly advancing bead offset around the loop!
  // Fractional part uses smooth easing so each bead glides briskly then clicks cleanly into place!
  const wholeBeads = Math.floor(beadProgress);
  const rawFrac = beadProgress - wholeBeads;
  const smoothFrac = easeInOutCubic(rawFrac);
  const loopShift = (wholeBeads + smoothFrac) / totalBeads;

  // 3. Draw every wooden bead sliding cleanly along the cord!
  const imameBeadIndex = 11; // opposite half of loop (moves around the circle naturally as you count!)
  let imamePos = { x: pinchX, y: pinchY + loopDrop };
  let imameTangentAngle = 0;

  for (let i = 0; i < totalBeads; i++) {
    const u = (i / totalBeads + loopShift) % 1;
    const pt = sampleLoop(u);
    if (i === imameBeadIndex) {
      const ptNext = sampleLoop(u + 0.02);
      imamePos = pt;
      imameTangentAngle = Math.atan2(ptNext.y - pt.y, ptNext.x - pt.x);
      continue;
    }

    // Slightly larger polished glow on the active bead right under the thumb/index pinch!
    const distFromPinch = Math.min(u, 1 - u);
    const isNearPinch = distFromPinch < 0.05;
    const r = beadR * (isNearPinch ? 1.07 : 1.0);

    // Subtle soft bead shadow
    ctx.fillStyle = 'rgba(8, 5, 2, 0.34)';
    ctx.beginPath();
    ctx.arc(pt.x + 1.4 * scale, pt.y + 2.0 * scale, r, 0, Math.PI * 2);
    ctx.fill();

    // Rich turned walnut / kehribar wooden bead with specular highlight
    const bg = ctx.createRadialGradient(pt.x - r * 0.34, pt.y - r * 0.34, 0.5, pt.x, pt.y, r);
    bg.addColorStop(
      0.0,
      `rgb(${clamp(Math.round(218 * light), 70, 255)}, ${clamp(Math.round(162 * light), 52, 224)}, ${clamp(
        Math.round(98 * light),
        34,
        166
      )})`
    );
    bg.addColorStop(
      0.42,
      `rgb(${clamp(Math.round(112 * light), 36, 178)}, ${clamp(Math.round(64 * light), 22, 118)}, ${clamp(
        Math.round(32 * light),
        12,
        74
      )})`
    );
    bg.addColorStop(1.0, `rgb(${Math.round(36 * light)}, ${Math.round(19 * light)}, ${Math.round(9 * light)})`);

    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fill();

    // Tiny glossy wood varnish glint
    ctx.fillStyle = `rgba(255, 232, 188, ${(0.45 * clamp01(0.45 + warmGlow * 0.55)).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(pt.x - r * 0.32, pt.y - r * 0.32, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Carved elongated Imame + Crimson-Burgundy Silk Tassel hanging naturally by gravity from the imame!
  ctx.save();
  ctx.translate(imamePos.x, imamePos.y);
  // Imame aligns slightly with the cord, while silk tassel always hangs straight down by gravity + swing!
  ctx.save();
  ctx.rotate(imameTangentAngle * 0.22 - swing * 0.75);
  const imGrad = ctx.createLinearGradient(-4 * scale, 0, 4 * scale, 0);
  imGrad.addColorStop(0.0, `rgb(${Math.round(54 * light)}, ${Math.round(30 * light)}, ${Math.round(15 * light)})`);
  imGrad.addColorStop(0.42, `rgb(${Math.round(146 * light)}, ${Math.round(88 * light)}, ${Math.round(44 * light)})`);
  imGrad.addColorStop(1.0, `rgb(${Math.round(38 * light)}, ${Math.round(20 * light)}, ${Math.round(10 * light)})`);
  ctx.fillStyle = imGrad;
  ctx.beginPath();
  ctx.ellipse(0, 4 * scale, 4.4 * scale, 11.5 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  // Tiny brass collar ring
  ctx.fillStyle = `rgb(${Math.round(188 * light)}, ${Math.round(152 * light)}, ${Math.round(78 * light)})`;
  ctx.fillRect(-3.6 * scale, 13 * scale, 7.2 * scale, 2.4 * scale);
  ctx.restore();

  // Flowing silk tassel strands hanging downward under gravity
  ctx.rotate(-swing * 0.92);
  ctx.lineCap = 'round';
  for (let s = -3; s <= 3; s++) {
    const spread = s * 1.45 * scale;
    const len = (30 + (3 - Math.abs(s)) * 2.2) * scale;
    ctx.strokeStyle =
      s % 2 === 0
        ? `rgb(${Math.round(126 * light)}, ${Math.round(42 * light)}, ${Math.round(34 * light)})`
        : `rgb(${Math.round(92 * light)}, ${Math.round(28 * light)}, ${Math.round(24 * light)})`;
    ctx.lineWidth = 1.35 * scale;
    ctx.beginPath();
    ctx.moveTo(s * 0.9 * scale, 14.5 * scale);
    ctx.quadraticCurveTo(spread * 1.15, 14.5 * scale + len * 0.55, spread * 1.45, 14.5 * scale + len);
    ctx.stroke();
  }
  ctx.restore();

  ctx.restore();
}

// ============================================================================
// SHARED FIRST-PERSON LAP ABA + OPEN ANTIQUE BOOK (For Ağaç Gölgesi & Mağara)
// ============================================================================

function drawFirstPersonLapAba(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  warmGlow: number,
  daylight: number
): void {
  const light = clamp(0.38 + daylight * 0.44 + warmGlow * 0.34, 0.34, 1.05);
  const lapTopY = H * 0.815;

  ctx.save();
  ctx.globalAlpha = 1;

  // Soft cast shadow behind knees
  const shGrad = ctx.createLinearGradient(0, lapTopY - 24, 0, lapTopY + 14);
  shGrad.addColorStop(0, 'rgba(4, 3, 2, 0)');
  shGrad.addColorStop(1, 'rgba(4, 3, 2, 0.45)');
  ctx.fillStyle = shGrad;
  ctx.fillRect(0, lapTopY - 24, W, 40);

  // Broad crossed-knee wool cübbe / aba silhouette across lower viewport
  const abaGrad = ctx.createLinearGradient(0, lapTopY, 0, H);
  abaGrad.addColorStop(0.0, `rgb(${Math.round(46 * light)}, ${Math.round(40 * light)}, ${Math.round(33 * light)})`);
  abaGrad.addColorStop(0.42, `rgb(${Math.round(30 * light)}, ${Math.round(26 * light)}, ${Math.round(21 * light)})`);
  abaGrad.addColorStop(1.0, `rgb(${Math.round(16 * light)}, ${Math.round(13 * light)}, ${Math.round(11 * light)})`);

  ctx.fillStyle = abaGrad;
  ctx.beginPath();
  ctx.moveTo(-20, H + 10);
  ctx.lineTo(-20, H * 0.87);
  ctx.quadraticCurveTo(W * 0.22, lapTopY - H * 0.02, W * 0.5, lapTopY + H * 0.015);
  ctx.quadraticCurveTo(W * 0.78, lapTopY - H * 0.02, W + 20, H * 0.87);
  ctx.lineTo(W + 20, H + 10);
  ctx.closePath();
  ctx.fill();

  // Subtle folded wool cloth creases across lap
  ctx.strokeStyle = 'rgba(6, 5, 4, 0.48)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(W * 0.14, H * 0.96);
  ctx.quadraticCurveTo(W * 0.34, lapTopY + H * 0.06, W * 0.52, lapTopY + H * 0.04);
  ctx.moveTo(W * 0.86, H * 0.96);
  ctx.quadraticCurveTo(W * 0.66, lapTopY + H * 0.06, W * 0.48, lapTopY + H * 0.05);
  ctx.stroke();

  // Warm rim light kissing top edge of wool knees from campfire / sunlight
  if (warmGlow > 0.06 || daylight > 0.2) {
    ctx.strokeStyle =
      warmGlow > 0.14
        ? `rgba(255, 186, 98, ${(0.34 * clamp01(warmGlow)).toFixed(3)})`
        : `rgba(224, 214, 192, ${(0.18 * daylight).toFixed(3)})`;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(W * 0.04, H * 0.865);
    ctx.quadraticCurveTo(W * 0.24, lapTopY - H * 0.018, W * 0.5, lapTopY + H * 0.015);
    ctx.quadraticCurveTo(W * 0.76, lapTopY - H * 0.018, W * 0.96, H * 0.865);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws an authentic open leather-bound Ottoman manuscript resting on the dervish's knees
 * with curved cream âharlı pages, crimson-gold cetvel, organic cursive calligraphy, and live page turn.
 */
function drawFirstPersonLapOpenBook(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  bookW: number,
  bookH: number,
  pageTurnProgress: number,
  warmGlow: number,
  daylight: number
): void {
  const light = clamp(0.46 + daylight * 0.46 + warmGlow * 0.34, 0.42, 1.12);
  const hw = bookW * 0.5;
  const hh = bookH * 0.5;
  const topHW = hw * 0.84;

  ctx.save();
  ctx.globalAlpha = 1;

  // Grounded contact shadow on wool aba
  ctx.fillStyle = 'rgba(6, 4, 2, 0.52)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + hh * 0.78, hw * 1.06, hh * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();

  // Dark maroon-walnut leather cover boards protruding slightly behind pages
  ctx.fillStyle = `rgb(${Math.round(68 * light)}, ${Math.round(30 * light)}, ${Math.round(24 * light)})`;
  ctx.beginPath();
  ctx.moveTo(cx - topHW - 8, cy - hh - 4);
  ctx.lineTo(cx + topHW + 8, cy - hh - 4);
  ctx.lineTo(cx + hw + 10, cy + hh + 6);
  ctx.lineTo(cx - hw - 10, cy + hh + 6);
  ctx.closePath();
  ctx.fill();

  // Puffy cream page-block edge thickness along bottom
  ctx.fillStyle = `rgb(${Math.round(186 * light)}, ${Math.round(166 * light)}, ${Math.round(132 * light)})`;
  ctx.beginPath();
  ctx.moveTo(cx - hw - 3, cy + hh - 2);
  ctx.quadraticCurveTo(cx - hw * 0.5, cy + hh + 6, cx, cy + hh + 1);
  ctx.quadraticCurveTo(cx + hw * 0.5, cy + hh + 6, cx + hw + 3, cy + hh - 2);
  ctx.lineTo(cx + hw, cy + hh - 9);
  ctx.lineTo(cx - hw, cy + hh - 9);
  ctx.closePath();
  ctx.fill();

  // Left & Right arched âharlı cream pages
  const drawHalfPage = (isRight: boolean) => {
    const dir = isRight ? 1 : -1;
    const pGrad = ctx.createLinearGradient(cx, cy, cx + dir * hw, cy);
    pGrad.addColorStop(
      0.0,
      `rgb(${Math.round(176 * light)}, ${Math.round(156 * light)}, ${Math.round(122 * light)})`
    );
    pGrad.addColorStop(
      0.18,
      `rgb(${clamp(Math.round(236 * light), 80, 252)}, ${clamp(Math.round(218 * light), 72, 240)}, ${clamp(
        Math.round(182 * light),
        58,
        214
      )})`
    );
    pGrad.addColorStop(
      0.78,
      `rgb(${clamp(Math.round(228 * light), 76, 248)}, ${clamp(Math.round(210 * light), 68, 234)}, ${clamp(
        Math.round(174 * light),
        54,
        206
      )})`
    );
    pGrad.addColorStop(
      1.0,
      `rgb(${Math.round(196 * light)}, ${Math.round(176 * light)}, ${Math.round(140 * light)})`
    );

    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy - hh + 3);
    ctx.quadraticCurveTo(cx + dir * topHW * 0.52, cy - hh - 7, cx + dir * topHW, cy - hh + 2);
    ctx.lineTo(cx + dir * hw, cy + hh - 4);
    ctx.quadraticCurveTo(cx + dir * hw * 0.52, cy + hh - 12, cx, cy + hh - 2);
    ctx.closePath();
    ctx.fill();

    // Delicate crimson-gold cetvel frame
    ctx.strokeStyle = `rgba(${Math.round(142 * light)}, ${Math.round(52 * light)}, ${Math.round(40 * light)}, 0.56)`;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(cx + dir * 10, cy - hh + 12);
    ctx.lineTo(cx + dir * (topHW - 11), cy - hh + 12);
    ctx.lineTo(cx + dir * (hw - 12), cy + hh - 14);
    ctx.lineTo(cx + dir * 10, cy + hh - 14);
    ctx.closePath();
    ctx.stroke();

    // Flowing organic cursive calligraphy lines (connected sinuous curves, NEVER mechanical dashes!)
    ctx.strokeStyle = `rgba(${Math.round(46 * light)}, ${Math.round(32 * light)}, ${Math.round(20 * light)}, 0.72)`;
    ctx.lineWidth = 1.15;
    ctx.lineCap = 'round';
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      const v = (r + 0.8) / (rows + 0.6);
      const y = lerp(cy - hh + 16, cy + hh - 18, v);
      const maxX = lerp(topHW, hw, v) - 18;
      const startX = cx + dir * 15;
      const endX = cx + dir * maxX;
      ctx.beginPath();
      const segs = 5;
      for (let s = 0; s < segs; s++) {
        const t0 = s / segs;
        const t1 = (s + 0.82) / segs;
        const x0 = lerp(startX, endX, t0);
        const x1 = lerp(startX, endX, t1);
        const xm = (x0 + x1) * 0.5;
        const wave = Math.sin(r * 2.3 + s * 3.1 + (isRight ? 1.4 : 0)) * 2.1;
        ctx.moveTo(x0, y);
        ctx.quadraticCurveTo(xm, y + wave, x1, y - wave * 0.35);
      }
      ctx.stroke();
    }
  };

  drawHalfPage(false);
  drawHalfPage(true);

  // Spine crease shadow
  ctx.strokeStyle = 'rgba(28, 18, 10, 0.58)';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(cx, cy - hh + 2);
  ctx.lineTo(cx, cy + hh - 2);
  ctx.stroke();

  // Curved 3D turning leaf when pageTurnProgress > 0
  if (pageTurnProgress > 0.01 && pageTurnProgress < 0.99) {
    const t = easeInOutCubic(pageTurnProgress);
    const liftArc = Math.sin(t * Math.PI);
    const leafTopX = lerp(cx + topHW, cx - topHW, t);
    const leafBotX = lerp(cx + hw, cx - hw, t);
    const curlLift = liftArc * bookH * 0.24;

    ctx.fillStyle = `rgb(${clamp(Math.round(238 * light), 85, 255)}, ${clamp(Math.round(220 * light), 76, 244)}, ${clamp(
      Math.round(184 * light),
      62,
      216
    )})`;
    ctx.beginPath();
    ctx.moveTo(cx, cy - hh + 3);
    ctx.quadraticCurveTo(lerp(cx, leafTopX, 0.55), cy - hh - curlLift, leafTopX, cy - hh + 2 - curlLift * 0.35);
    ctx.lineTo(leafBotX, cy + hh - 4 - curlLift * 0.25);
    ctx.quadraticCurveTo(lerp(cx, leafBotX, 0.55), cy + hh - 4 - curlLift * 0.72, cx, cy + hh - 2);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(92, 64, 38, 0.35)';
    ctx.lineWidth = 1.0;
    ctx.stroke();
  }

  ctx.restore();
}

// ============================================================================
// 2. FIRST-PERSON AĞAÇ GÖLGESİ (SEATED LEANING AGAINST ANCIENT OAK OVER VALLEY)
// ============================================================================

export interface FirstPersonOutdoorSanctuaryParams {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  isPortrait: boolean;
  sidebarOffsetPx: number;
  cameraPanX?: number;
  windTime: number;
  windStrength: number;
  activePose: ActiveRestPose;
  tesbihBeadProgress: number;
  tesbihPullPulse: number;
  tesbihPendulumAngle: number;
  pageTurnProgress: number;
  rainIntensity: number;
  snowIntensity: number;
  sessionProgress?: number;
  caveHandsState?: CaveFirstPersonHandsRenderState;
  palette: AtmospherePalette;
  drawSkyBackdrop: () => void;
  drawExteriorWildlife?: (horizonY: number) => void;
  drawExteriorDust?: (horizonY: number) => void;
  drawFireflies?: () => void;
  drawExteriorRain: () => void;
  drawExteriorSnow: () => void;
  onPhotoBounds?: (
    imgX: number,
    imgY: number,
    drawW: number,
    drawH: number,
    nightF: number,
    goldenF: number
  ) => void;
}

/**
 * Shared foreground pose renderer (open book on lap / sliding tesbih in right hand / warming hands / calm tefekkür)
 * used by both 1st-Person Ağaç Gölgesi and 1st-Person Dağ İnzivası.
 */
function drawFirstPersonSeatedHandsAndProps(
  p: FirstPersonOutdoorSanctuaryParams,
  centerX: number,
  fireGlow: number
): void {
  const { ctx, W, H, isPortrait, windTime, activePose, palette } = p;
  const scale = clamp(Math.min(W, H) / 680, 0.74, 1.18);
  const breathe = Math.sin(windTime * 1.45) * 2.4 * scale;
  const daylight = palette.daylightFactor;
  const warmGlow = fireGlow * 0.95 + palette.rimIntensity * 0.22;

  // 1. Dark wool aba lap across bottom of viewport
  drawFirstPersonLapAba(ctx, W, H, warmGlow, daylight);

  const leftAnchorX = -W * 0.08;
  const leftAnchorY = H + 150 * scale;
  const rightAnchorX = W * 1.08;
  const rightAnchorY = H + 150 * scale;

  if (activePose === 'reading') {
    const bookW = Math.min(W * (isPortrait ? 0.72 : 0.44), 390 * scale);
    const bookH = bookW * 0.56;
    const bookY = H * (isPortrait ? 0.84 : 0.835) + breathe * 0.4;

    drawFirstPersonLapOpenBook(ctx, centerX, bookY, bookW, bookH, p.pageTurnProgress, warmGlow, daylight);

    // Left opaque sleeved hand steadying left book margin
    drawOpaqueFirstPersonArmAndHand({
      ctx,
      side: -1,
      hx: centerX - bookW * 0.44,
      hy: bookY + bookH * 0.22 + breathe,
      angle: 0.34,
      scale: scale * 0.98,
      lift: 0.06,
      grip: 'hold_edge',
      sleeveAnchorX: leftAnchorX,
      sleeveAnchorY: leftAnchorY,
      warmGlow,
      daylight,
    });

    // Right opaque sleeved hand resting gently on right margin (lifts smoothly during page turn!)
    const pt = p.pageTurnProgress;
    const turnLift = pt > 0.01 && pt < 0.99 ? Math.sin(pt * Math.PI) : 0;
    const rightHX =
      pt > 0.01 && pt < 0.99
        ? lerp(centerX + bookW * 0.42, centerX - bookW * 0.14, easeInOutCubic(pt))
        : centerX + bookW * 0.44;
    const rightHY = bookY + bookH * 0.22 - turnLift * 36 * scale + breathe;

    drawOpaqueFirstPersonArmAndHand({
      ctx,
      side: 1,
      hx: rightHX,
      hy: rightHY,
      angle: -0.34 - turnLift * 0.2,
      scale: scale * 0.98,
      lift: 0.06 + turnLift * 0.55,
      grip: turnLift > 0.12 ? 'pinch' : 'hold_edge',
      sleeveAnchorX: rightAnchorX,
      sleeveAnchorY: rightAnchorY,
      warmGlow,
      daylight,
    });
  } else if (activePose === 'tesbih') {
    // Left sleeved forearm resting serenely on left knee
    drawOpaqueFirstPersonArmAndHand({
      ctx,
      side: -1,
      hx: centerX - (isPortrait ? W * 0.26 : 165 * scale),
      hy: H * 0.885 + breathe,
      angle: 0.42,
      scale: scale * 0.98,
      lift: 0.05,
      grip: 'rest',
      sleeveAnchorX: leftAnchorX,
      sleeveAnchorY: leftAnchorY,
      warmGlow,
      daylight,
    });

    // Right sleeved forearm lifted slightly, fingers actively sliding wooden beads one by one!
    const pullY = p.tesbihPullPulse * 5 * scale;
    const rhx = centerX + (isPortrait ? W * 0.14 : 112 * scale);
    const rhy = H * (isPortrait ? 0.74 : 0.735) + breathe + pullY;
    const handAngle = -0.32;
    const handScale = scale * 1.04;

    // Exact world pinch coordinates matching thumb/index tip of right hand
    const localPinchX = -24 * handScale;
    const localPinchY = -22 * handScale;
    const cosA = Math.cos(handAngle);
    const sinA = Math.sin(handAngle);
    const pinchX = rhx + localPinchX * cosA - localPinchY * sinA;
    const pinchY = rhy + localPinchX * sinA + localPinchY * cosA;

    // Draw hanging lower loop behind/anchored to pinching thumb & index finger
    drawAnimatedFirstPersonTesbih({
      ctx,
      pinchX,
      pinchY,
      scale: handScale,
      beadProgress: p.tesbihBeadProgress,
      pullPulse: p.tesbihPullPulse,
      pendulumAngle: p.tesbihPendulumAngle,
      windTime,
      warmGlow,
      daylight,
    });

    drawOpaqueFirstPersonArmAndHand({
      ctx,
      side: 1,
      hx: rhx,
      hy: rhy,
      angle: handAngle,
      scale: handScale,
      lift: 0.42,
      grip: 'tesbih',
      sleeveAnchorX: rightAnchorX,
      sleeveAnchorY: rightAnchorY,
      warmGlow,
      daylight,
      tesbihPullPulse: p.tesbihPullPulse,
      castShadow: false,
    });
  } else if (activePose === 'campfire') {
    // Both opaque sleeved hands gently outstretched toward the warm flickering campfire!
    const rub = Math.sin(windTime * 1.8) * 4 * scale;
    drawOpaqueFirstPersonArmAndHand({
      ctx,
      side: -1,
      hx: centerX - 68 * scale + rub,
      hy: H * 0.79 + breathe,
      angle: 0.24,
      scale: scale * 1.0,
      lift: 0.55,
      grip: 'warm',
      sleeveAnchorX: leftAnchorX,
      sleeveAnchorY: leftAnchorY,
      warmGlow: warmGlow * 1.25,
      daylight,
      castShadow: false,
    });
    drawOpaqueFirstPersonArmAndHand({
      ctx,
      side: 1,
      hx: centerX + 68 * scale - rub,
      hy: H * 0.79 - breathe * 0.5,
      angle: -0.24,
      scale: scale * 1.0,
      lift: 0.55,
      grip: 'warm',
      sleeveAnchorX: rightAnchorX,
      sleeveAnchorY: rightAnchorY,
      warmGlow: warmGlow * 1.25,
      daylight,
      castShadow: false,
    });
  } else {
    // Calm Tefekkür / Soluklanma: both sleeved forearms resting serenely on knees leaving open vista clear
    drawOpaqueFirstPersonArmAndHand({
      ctx,
      side: -1,
      hx: centerX - (isPortrait ? W * 0.26 : 185 * scale),
      hy: H * 0.895 + breathe,
      angle: 0.44,
      scale: scale * 0.96,
      lift: 0.05,
      grip: 'rest',
      sleeveAnchorX: leftAnchorX,
      sleeveAnchorY: leftAnchorY,
      warmGlow,
      daylight,
    });
    drawOpaqueFirstPersonArmAndHand({
      ctx,
      side: 1,
      hx: centerX + (isPortrait ? W * 0.26 : 185 * scale),
      hy: H * 0.895 + breathe,
      angle: -0.44,
      scale: scale * 0.96,
      lift: 0.05,
      grip: 'rest',
      sleeveAnchorX: rightAnchorX,
      sleeveAnchorY: rightAnchorY,
      warmGlow,
      daylight,
    });
  }
}

export function renderFirstPersonTreeShadeScene(p: FirstPersonOutdoorSanctuaryParams): void {
  const { ctx, W, H, isPortrait, sidebarOffsetPx, windTime, windStrength, palette } = p;
  const horizonY = Math.round(H * (isPortrait ? 0.42 : 0.44));
  const centerX = W * 0.5 + sidebarOffsetPx * 0.42;
  const snow = palette.snowFactor;
  const dl = 0.44 + palette.daylightFactor * 0.56;

  // 1. Live sky, sun/moon, clouds, god rays & birds
  p.drawSkyBackdrop();

  // 2. Layered misty mountains & sweeping valley hills
  drawMountainValleyVista(ctx, W, H, horizonY, palette);

  // 3. Elevated hilltop meadow / winter snow terrace sloping downward from the tree toward the valley
  const hillTopY = H * 0.60;
  const hillGrad = ctx.createLinearGradient(0, hillTopY, 0, H);
  hillGrad.addColorStop(0.0, rgbStr(palette.groundMid));
  hillGrad.addColorStop(0.5, rgbStr(palette.groundNear));
  hillGrad.addColorStop(1.0, snow > 0.25 ? rgbStr(palette.grassBase) : rgbStr(palette.treeFoliageDark));
  ctx.fillStyle = hillGrad;
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, hillTopY + H * 0.02);
  ctx.bezierCurveTo(W * 0.28, hillTopY - H * 0.04, W * 0.68, hillTopY - H * 0.015, W, hillTopY + H * 0.055);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();

  // Rare outdoor wildlife moving peacefully across distant valley slope
  p.drawExteriorWildlife?.(horizonY);

  // 4. Overhanging ancient oak canopy boughs & swaying leaves framing upper viewport edges (intimate tree-shade feel!)
  const sway = Math.sin(windTime * 1.45) * 10 * windStrength;
  ctx.save();
  // Gnarled oak bark shoulder right at far-left periphery (where the dervish leans!)
  const barkGrad = ctx.createLinearGradient(0, 0, W * 0.12, 0);
  barkGrad.addColorStop(0, `rgb(${Math.round(32 * dl)}, ${Math.round(23 * dl)}, ${Math.round(16 * dl)})`);
  barkGrad.addColorStop(0.75, `rgb(${Math.round(76 * dl)}, ${Math.round(56 * dl)}, ${Math.round(39 * dl)})`);
  barkGrad.addColorStop(1, `rgb(${Math.round(54 * dl)}, ${Math.round(40 * dl)}, ${Math.round(28 * dl)})`);
  ctx.fillStyle = barkGrad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W * (isPortrait ? 0.075 : 0.055), 0);
  ctx.quadraticCurveTo(W * (isPortrait ? 0.095 : 0.068), H * 0.48, W * (isPortrait ? 0.11 : 0.08), H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  // Overhead spreading oak branches & foliage clusters swaying softly across top border
  ctx.strokeStyle = `rgb(${Math.round(48 * dl)}, ${Math.round(35 * dl)}, ${Math.round(24 * dl)})`;
  ctx.lineWidth = Math.max(8, W * 0.016);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, H * 0.06);
  ctx.quadraticCurveTo(W * 0.24, H * 0.03 + sway * 0.3, W * 0.48, -H * 0.02 + sway * 0.5);
  ctx.moveTo(W * 0.12, H * 0.04);
  ctx.quadraticCurveTo(W * 0.36, H * 0.07 + sway * 0.4, W * 0.64, H * 0.01 + sway * 0.6);
  ctx.stroke();

  const leafClusters = [
    { x: 0.08, y: 0.02, rx: 0.16, ry: 0.075 },
    { x: 0.24, y: 0.01, rx: 0.15, ry: 0.065 },
    { x: 0.42, y: 0.0, rx: 0.14, ry: 0.055 },
    { x: 0.62, y: -0.01, rx: 0.12, ry: 0.048 },
    { x: 0.88, y: 0.01, rx: 0.14, ry: 0.058 },
  ];
  for (let i = 0; i < leafClusters.length; i++) {
    const cl = leafClusters[i];
    const lx = cl.x * W + sway * (0.7 + (i % 2) * 0.4);
    const ly = cl.y * H + Math.cos(windTime * 1.1 + i) * 3;
    ctx.fillStyle = rgbStr(palette.treeFoliageDark, 0.92);
    ctx.beginPath();
    ctx.ellipse(lx, ly, cl.rx * W, cl.ry * H, 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = rgbStr(palette.treeFoliageMid, 0.78);
    ctx.beginPath();
    ctx.ellipse(lx + 10, ly + 4, cl.rx * W * 0.76, cl.ry * H * 0.72, 0.06, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 6. Mid-foreground meadow grass blades (strictly frosted dry stalks in winter — ZERO flowers in winter!)
  ctx.save();
  ctx.lineCap = 'round';
  const blades = isPortrait ? 18 : 28;
  for (let i = 0; i < blades; i++) {
    const bx = (i / (blades - 1)) * W;
    const by = H * 0.84 + Math.sin(i * 4.7) * 14;
    const bh = 22 + (i % 4) * 8;
    const bs = Math.sin(windTime * 2.1 + i * 1.2) * 7 * windStrength;
    ctx.strokeStyle =
      snow > 0.12
        ? i % 3 === 0
          ? `rgba(${Math.round(196 * dl)}, ${Math.round(202 * dl)}, ${Math.round(212 * dl)}, 0.72)`
          : `rgba(${Math.round(112 * dl)}, ${Math.round(98 * dl)}, ${Math.round(82 * dl)}, 0.78)`
        : rgbStr(palette.treeFoliageDark, 0.85);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + bs * 0.4, by - bh * 0.55, bx + bs, by - bh);
    ctx.stroke();
  }
  ctx.restore();

  // 7. Exterior dry dust, fireflies, rain & snow across open valley
  p.drawExteriorDust?.(horizonY);
  p.drawFireflies?.();
  if (p.rainIntensity > 0.015) p.drawExteriorRain();
  if (p.snowIntensity > 0.015) p.drawExteriorSnow();

  // 8. Foreground dark wool aba lap + 100% opaque sleeved hands + book / sliding tesbih!
  drawFirstPersonSeatedHandsAndProps(p, centerX, 0);
}

// ============================================================================
// 3. FIRST-PERSON DAĞ İNZİVASI (MAGARA 1. SAHIS — RAHLE BEHIND VALLEY VISTA)
// ============================================================================

/**
 * Pixel-verified normalized polygon tracing the wide cave mouth opening in /magara-1p-bg.jpg
 * (2688x1512): hugs the top/side thin limestone arches, left rock wall, terracotta jug & stone
 * ledge, the close-up carved wooden rahle + open book + both hands silhouette, and right rock
 * overhang. Keeps gliding valley birds, stars, rain, and snow 100% OUTSIDE the cave & off hands/rahle.
 */
const CAVE_1P_MOUTH_POLYGON: ReadonlyArray<readonly [number, number]> = [
  // Top wide cave ceiling arch (left -> right)
  [0.008, 0.368],
  [0.022, 0.336],
  [0.042, 0.288],
  [0.062, 0.248],
  [0.084, 0.198],
  [0.118, 0.175],
  [0.168, 0.164],
  [0.222, 0.138],
  [0.262, 0.104],
  [0.305, 0.086],
  [0.355, 0.066],
  [0.404, 0.048],
  [0.442, 0.022],
  [0.482, 0.002],
  [0.505, 0.0],
  [0.728, 0.0],
  [0.762, 0.024],
  [0.802, 0.036],
  [0.842, 0.064],
  [0.874, 0.088],
  [0.902, 0.156],
  [0.942, 0.194],
  [0.976, 0.238],
  [0.996, 0.295],
  [1.0, 0.335],
  // Right thin rock overhang & foreground rock shelf descending toward right hand
  [1.0, 0.562],
  [0.988, 0.612],
  [0.975, 0.676],
  [0.955, 0.722],
  [0.916, 0.772],
  [0.872, 0.814],
  [0.818, 0.832],
  [0.748, 0.852],
  [0.706, 0.848],
  // Close-up right hand, carved rahle wings, open book & left hand silhouette (keeps rain/snow strictly BEHIND them!)
  [0.688, 0.786],
  [0.668, 0.718],
  [0.635, 0.665],
  [0.588, 0.671],
  [0.542, 0.702],
  [0.5, 0.74],
  [0.458, 0.701],
  [0.414, 0.671],
  [0.365, 0.665],
  [0.336, 0.714],
  [0.32, 0.788],
  [0.3, 0.834],
  // Gap between left hand & left stone ledge -> terracotta jug -> kandil -> left cave wall
  [0.272, 0.784],
  [0.232, 0.78],
  [0.224, 0.722],
  [0.215, 0.693],
  [0.17, 0.693],
  [0.163, 0.746],
  [0.154, 0.75],
  [0.138, 0.754],
  [0.1, 0.776],
  [0.072, 0.762],
  [0.054, 0.662],
  [0.036, 0.582],
  [0.014, 0.512],
  [0.004, 0.432],
];

function traceCave1pMouthOpening(
  ctx: CanvasRenderingContext2D,
  drawX: number,
  drawY: number,
  drawW: number,
  drawH: number
): void {
  ctx.beginPath();
  for (let i = 0; i < CAVE_1P_MOUTH_POLYGON.length; i++) {
    const pt = CAVE_1P_MOUTH_POLYGON[i];
    const x = drawX + pt[0] * drawW;
    const y = drawY + pt[1] * drawH;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

interface CaveValleyBirdSpec {
  depth: number; // 0 = far distant haze, 1 = mid, 2 = closer soaring glider
  centerX: number; // Normalized orbit center X in photo space
  centerY: number; // Normalized orbit center Y in photo space
  radiusX: number; // Horizontal sweep amplitude
  radiusY: number; // Vertical gentle arc amplitude
  speed: number; // Angular orbit speed (rad/sec)
  phase: number; // Initial phase offset
  figureEight: number; // Subtle secondary harmonic for organic figure-8 drift
  flapSpeed: number; // Wingbeat frequency
  flapPhase: number; // Wingbeat phase offset
  scale: number; // Relative wingspan scale
}

/**
 * 12 harmonious valley birds counting down with remaining session time:
 * - Progress 0%: All 12 birds glide serenely across the mountain valley.
 * - As time elapses: `Math.ceil(Math.max(0, 1 - progress) * 12)` birds remain,
 *   with departing birds shrinking smoothly into the distant horizon haze (index 11 -> 0).
 * - Progress 100%: 0 birds remain in the tranquil sky.
 */
const CAVE_VALLEY_BIRDS: ReadonlyArray<CaveValleyBirdSpec> = [
  // 0: Final remaining glider (departs last as progress reaches 100%)
  { depth: 2, centerX: 0.52, centerY: 0.255, radiusX: 0.27, radiusY: 0.048, speed: 0.145, phase: 0.4, figureEight: 0.35, flapSpeed: 3.1, flapPhase: 0.0, scale: 1.08 },
  // 1
  { depth: 0, centerX: 0.42, centerY: 0.325, radiusX: 0.21, radiusY: 0.032, speed: 0.115, phase: 2.3, figureEight: 0.28, flapSpeed: 3.6, flapPhase: 1.2, scale: 0.56 },
  // 2
  { depth: 1, centerX: 0.61, centerY: 0.215, radiusX: 0.24, radiusY: 0.042, speed: 0.132, phase: 4.1, figureEight: 0.32, flapSpeed: 3.3, flapPhase: 2.4, scale: 0.82 },
  // 3
  { depth: 0, centerX: 0.54, centerY: 0.155, radiusX: 0.23, radiusY: 0.028, speed: 0.105, phase: 1.1, figureEight: 0.22, flapSpeed: 3.8, flapPhase: 3.5, scale: 0.52 },
  // 4
  { depth: 1, centerX: 0.38, centerY: 0.235, radiusX: 0.22, radiusY: 0.038, speed: 0.128, phase: 5.0, figureEight: 0.38, flapSpeed: 3.25, flapPhase: 0.7, scale: 0.78 },
  // 5
  { depth: 2, centerX: 0.47, centerY: 0.185, radiusX: 0.29, radiusY: 0.045, speed: 0.138, phase: 3.05, figureEight: 0.3, flapSpeed: 2.95, flapPhase: 4.1, scale: 1.0 },
  // 6
  { depth: 0, centerX: 0.57, centerY: 0.355, radiusX: 0.19, radiusY: 0.026, speed: 0.108, phase: 0.85, figureEight: 0.25, flapSpeed: 3.7, flapPhase: 1.9, scale: 0.5 },
  // 7
  { depth: 1, centerX: 0.67, centerY: 0.275, radiusX: 0.21, radiusY: 0.036, speed: 0.125, phase: 2.75, figureEight: 0.34, flapSpeed: 3.4, flapPhase: 5.2, scale: 0.74 },
  // 8
  { depth: 0, centerX: 0.48, centerY: 0.125, radiusX: 0.2, radiusY: 0.024, speed: 0.098, phase: 4.8, figureEight: 0.2, flapSpeed: 3.9, flapPhase: 2.8, scale: 0.48 },
  // 9
  { depth: 1, centerX: 0.34, centerY: 0.285, radiusX: 0.2, radiusY: 0.035, speed: 0.122, phase: 1.65, figureEight: 0.36, flapSpeed: 3.35, flapPhase: 0.4, scale: 0.76 },
  // 10
  { depth: 0, centerX: 0.63, centerY: 0.335, radiusX: 0.18, radiusY: 0.028, speed: 0.112, phase: 3.7, figureEight: 0.27, flapSpeed: 3.65, flapPhase: 4.6, scale: 0.54 },
  // 11: First bird to glide gently into the distant horizon as focus begins
  { depth: 2, centerX: 0.56, centerY: 0.225, radiusX: 0.28, radiusY: 0.044, speed: 0.142, phase: 5.65, figureEight: 0.33, flapSpeed: 3.05, flapPhase: 1.5, scale: 1.04 },
];

// Deterministic twinkling night star positions strictly within the upper cave mouth sky
const CAVE_1P_NIGHT_STARS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.24, 0.18, 1.1, 0.4],
  [0.31, 0.13, 1.35, 1.7],
  [0.37, 0.22, 0.95, 2.9],
  [0.42, 0.09, 1.25, 0.9],
  [0.47, 0.17, 1.05, 4.1],
  [0.51, 0.06, 1.4, 2.2],
  [0.56, 0.14, 1.15, 5.3],
  [0.6, 0.05, 1.3, 1.1],
  [0.64, 0.2, 0.95, 3.6],
  [0.68, 0.08, 1.45, 0.3],
  [0.73, 0.16, 1.1, 4.8],
  [0.78, 0.11, 1.25, 2.6],
  [0.83, 0.19, 1.0, 5.8],
  [0.87, 0.25, 0.9, 1.4],
  [0.17, 0.24, 1.0, 3.3],
  [0.29, 0.28, 0.9, 4.4],
  [0.54, 0.25, 0.85, 2.1],
  [0.75, 0.27, 0.9, 0.8],
];

/**
 * Draws an organic soaring/flapping bird silhouette (curved primary wings + tapered body & tail)
 * with realistic glide pauses between gentle wingbeats. Zero allocations, 60 FPS safe.
 */
function drawValleyGlidingBird(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  wingspanPx: number,
  headingDir: number, // +1 rightward, -1 leftward
  bankAngle: number,
  wingLift: number, // [-1..1] wingbeat deflection
  color: string,
  alpha: number
): void {
  if (alpha <= 0.015 || wingspanPx < 3) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(bankAngle);
  if (headingDir < 0) {
    ctx.scale(-1, 1);
  }
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;

  const halfSpan = wingspanPx * 0.5;
  const thick = Math.max(1.15, wingspanPx * 0.105);
  const tipY = -wingLift * halfSpan * 0.42;
  const elbowY = -wingLift * halfSpan * 0.2 - thick * 0.35;
  const nearSpan = halfSpan * 0.94;
  const farSpan = halfSpan * 0.84;

  // Tapered slender bird body + forked tail silhouette
  ctx.beginPath();
  ctx.moveTo(halfSpan * 0.24, -thick * 0.18); // head/beak tip
  ctx.quadraticCurveTo(halfSpan * 0.05, -thick * 0.52, -halfSpan * 0.16, -thick * 0.22);
  ctx.lineTo(-halfSpan * 0.34, -thick * 0.38); // upper tail corner
  ctx.lineTo(-halfSpan * 0.27, thick * 0.02);
  ctx.lineTo(-halfSpan * 0.34, thick * 0.34); // lower tail corner
  ctx.lineTo(-halfSpan * 0.14, thick * 0.26);
  ctx.quadraticCurveTo(halfSpan * 0.06, thick * 0.46, halfSpan * 0.24, -thick * 0.18);
  ctx.closePath();
  ctx.fill();

  // Leading (forward-swept) wing
  ctx.beginPath();
  ctx.moveTo(halfSpan * 0.06, -thick * 0.15);
  ctx.quadraticCurveTo(nearSpan * 0.44, elbowY - thick * 0.45, nearSpan, tipY);
  ctx.quadraticCurveTo(nearSpan * 0.48, elbowY + thick * 0.58, -halfSpan * 0.12, thick * 0.18);
  ctx.closePath();
  ctx.fill();

  // Trailing (far-side) wing — slightly foreshortened for natural 3D perspective
  ctx.beginPath();
  ctx.moveTo(halfSpan * 0.04, -thick * 0.12);
  ctx.quadraticCurveTo(-farSpan * 0.42, elbowY * 0.92 - thick * 0.38, -farSpan, tipY * 0.88 - thick * 0.28);
  ctx.quadraticCurveTo(-farSpan * 0.44, elbowY * 0.92 + thick * 0.52, -halfSpan * 0.1, thick * 0.16);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

// ============================================================================
// 4. FIRST-PERSON MAĞARA (CAVE) ORGANIC READING HANDS & PAGE-TURN CONTROLLER
// Zero writing / zero pen: strictly calm reading posture, subtle 4–5s breathing,
// independent 8–18s human micro-movements, and serene 25–45s 4-stage page turns.
// ============================================================================

export interface CaveHandRenderPose {
  /** Normalized photo X [0..1] for fingertip pivot (0.56, 0.31) */
  nx: number;
  /** Normalized photo Y [0..1] for fingertip pivot (0.56, 0.31) */
  ny: number;
  /** Hand rotation in radians */
  rot: number;
  /** 0..1 elevation off page surface (controls contact shadow offset & softness) */
  lift: number;
  /** Subtle organic horizontal scale factor around 1.0 (finger splay / curl) */
  scaleX: number;
  /** Subtle organic vertical scale factor around 1.0 (finger relax / press) */
  scaleY: number;
  /** 0..1 thumb contact press intensity (deepens localized thumb-margin shadow) */
  thumbPress: number;
}

export interface CaveValleyBirdRenderPose {
  nx: number;
  ny: number;
  headingDir: number;
  bankAngle: number;
  wingLift: number;
  scaleMul: number;
  depthHazeMix: number; // 0 = foreground/cruising silhouette, 1 = fully blended into horizon haze
  alphaMul: number;
  depth: number;
  baseScale: number;
}

export interface CaveFirstPersonHandsRenderState {
  left: CaveHandRenderPose;
  right: CaveHandRenderPose;
  /** -1 when flat; 0..1 while the 3D parchment page arcs from right -> left */
  pageTurnT: number;
  /** Monotonically incrementing page seed so calligraphy tint varies subtly across turns */
  pageSeed: number;
  /** Smooth stateful valley birds with cubic-Bezier horizon departure (never pop or snap) */
  valleyBirds: ReadonlyArray<CaveValleyBirdRenderPose>;
}

type CaveMicroType =
  | 'thumb_press'
  | 'finger_reposition'
  | 'corner_hesitate'
  | 'margin_settle';

interface CaveHandMicroState {
  active: CaveMicroType | null;
  age: number;
  duration: number;
  sign: number;
  /** Slow bounded organic resting drift so the hand never freezes on one exact pixel during active focus */
  wanderX: number;
  wanderY: number;
  wanderRot: number;
  targetWanderX: number;
  targetWanderY: number;
  targetWanderRot: number;
}

type CavePageTurnStage = 'idle' | 'prepare' | 'turn' | 'settle';

function randCaveRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function easeOutQuadCave(t: number): number {
  const x = clamp01(t);
  return 1 - (1 - x) * (1 - x);
}

// Resting fingertip pivot anchors in 16:9 /magara-1p-bg.jpg coordinates
// Intentionally asymmetric (height, angle, scale) so left & right hands feel naturally human
const CAVE_LEFT_REST = { nx: 0.398, ny: 0.778, rot: 0.085 };
const CAVE_RIGHT_REST = { nx: 0.606, ny: 0.794, rot: -0.145 };

type CaveBirdLifecycle = 'entering' | 'cruising' | 'departing' | 'gone';

interface CaveValleyBirdRuntime {
  lifecycle: CaveBirdLifecycle;
  orbitT: number;
  wingPhase: number;
  cyclePhase: number;
  enterU: number;
  departU: number;
  departDuration: number;
  // Cubic Bezier control points captured smoothly at moment of departure (zero snap!)
  p0x: number;
  p0y: number;
  p1x: number;
  p1y: number;
  p2x: number;
  p2y: number;
  p3x: number;
  p3y: number;
  // Last computed pose for seamless continuity across pause/resume
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  headingDir: number;
  bankAngle: number;
  wingLift: number;
  scaleMul: number;
  depthHazeMix: number;
  alphaMul: number;
}

function evalCubicBezier(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

function evalCubicBezierDeriv(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return 3 * u * u * (p1 - p0) + 6 * u * t * (p2 - p1) + 3 * t * t * (p3 - p2);
}

function easeInOutSineCave(t: number): number {
  const x = clamp01(t);
  return 0.5 - 0.5 * Math.cos(x * Math.PI);
}

export class FirstPersonCaveReadingController {
  private breathTime = Math.random() * 12;
  /** Smoothly eases between 1 (active reading) and 0 (paused/completed) so hands settle serenely without snapping */
  private activeBreathMix = 0;

  private leftMicro: CaveHandMicroState = this.createInitialMicro();
  private rightMicro: CaveHandMicroState = this.createInitialMicro();
  /** Shared intermittent micro-movement scheduler (every 14–26s, one hand at a time for natural human rhythm) */
  private nextMicroCooldown = randCaveRange(10, 18);
  private lastMicroSide: -1 | 1 = Math.random() < 0.5 ? -1 : 1;

  /** Active-focus periodic page-turn scheduler (strictly every 45–80s) */
  private pageTurnCooldown = randCaveRange(45, 72);
  private pageStage: CavePageTurnStage = 'idle';
  private pageStageAge = 0;
  private pageStageDur = 0.52;
  private pageSoundFired = false;
  private pageTurnT = -1;
  private pageSeed = 1;

  private birdRuntimes: CaveValleyBirdRuntime[] = CAVE_VALLEY_BIRDS.map((spec) =>
    this.createInitialBirdRuntime(spec)
  );
  private birdPosesBuffer: CaveValleyBirdRenderPose[] = CAVE_VALLEY_BIRDS.map((spec) => ({
    nx: spec.centerX,
    ny: spec.centerY,
    headingDir: 1,
    bankAngle: 0,
    wingLift: 0.2,
    scaleMul: 1,
    depthHazeMix: 0,
    alphaMul: 1,
    depth: spec.depth,
    baseScale: spec.scale,
  }));

  private createInitialBirdRuntime(spec: CaveValleyBirdSpec): CaveValleyBirdRuntime {
    const t = spec.phase;
    const nx = spec.centerX + Math.cos(t) * spec.radiusX;
    const ny =
      spec.centerY + Math.sin(t) * spec.radiusY + Math.sin(t * 2 + spec.phase * 0.5) * spec.radiusY * spec.figureEight;
    return {
      lifecycle: 'cruising',
      orbitT: t,
      wingPhase: spec.flapPhase,
      cyclePhase: (spec.flapPhase * 0.37) % 1,
      enterU: 1,
      departU: 0,
      departDuration: 8.6 + (spec.depth === 0 ? 1.8 : spec.depth === 1 ? 0.9 : 0),
      p0x: nx,
      p0y: ny,
      p1x: nx,
      p1y: ny,
      p2x: 0.52,
      p2y: 0.42,
      p3x: 0.52,
      p3y: 0.455,
      nx,
      ny,
      vx: -Math.sin(t) * spec.radiusX * spec.speed,
      vy: Math.cos(t) * spec.radiusY * spec.speed,
      headingDir: -Math.sin(t) >= 0 ? 1 : -1,
      bankAngle: 0,
      wingLift: 0.22,
      scaleMul: 1,
      depthHazeMix: 0,
      alphaMul: 1,
    };
  }

  // Smoothly damped live hand poses (eliminates any snapping across transitions)
  private leftPose: CaveHandRenderPose = {
    nx: CAVE_LEFT_REST.nx,
    ny: CAVE_LEFT_REST.ny,
    rot: CAVE_LEFT_REST.rot,
    lift: 0.02,
    scaleX: 1,
    scaleY: 1,
    thumbPress: 0,
  };
  private rightPose: CaveHandRenderPose = {
    nx: CAVE_RIGHT_REST.nx,
    ny: CAVE_RIGHT_REST.ny,
    rot: CAVE_RIGHT_REST.rot,
    lift: 0.02,
    scaleX: 1,
    scaleY: 1,
    thumbPress: 0,
  };

  private createInitialMicro(): CaveHandMicroState {
    return {
      active: null,
      age: 0,
      duration: 1.5,
      sign: Math.random() < 0.5 ? -1 : 1,
      wanderX: 0,
      wanderY: 0,
      wanderRot: 0,
      targetWanderX: 0,
      targetWanderY: 0,
      targetWanderRot: 0,
    };
  }

  public resetOnEnter(): void {
    this.pageStage = 'idle';
    this.pageStageAge = 0;
    this.pageTurnT = -1;
    this.pageSoundFired = false;
    this.pageTurnCooldown = randCaveRange(45, 72);
    this.nextMicroCooldown = randCaveRange(10, 18);
    this.activeBreathMix = 0;
    this.leftMicro = this.createInitialMicro();
    this.rightMicro = this.createInitialMicro();
    this.leftPose = {
      nx: CAVE_LEFT_REST.nx,
      ny: CAVE_LEFT_REST.ny,
      rot: CAVE_LEFT_REST.rot,
      lift: 0.02,
      scaleX: 1,
      scaleY: 1,
      thumbPress: 0,
    };
    this.rightPose = {
      nx: CAVE_RIGHT_REST.nx,
      ny: CAVE_RIGHT_REST.ny,
      rot: CAVE_RIGHT_REST.rot,
      lift: 0.02,
      scaleX: 1,
      scaleY: 1,
      thumbPress: 0,
    };
  }

  private pickMicroType(side: -1 | 1): CaveMicroType {
    const r = Math.random();
    if (side === 1) {
      if (r < 0.30) return 'corner_hesitate';
      if (r < 0.62) return 'thumb_press';
      if (r < 0.86) return 'finger_reposition';
      return 'margin_settle';
    }
    if (r < 0.42) return 'thumb_press';
    if (r < 0.78) return 'finger_reposition';
    return 'margin_settle';
  }

  private triggerMicro(m: CaveHandMicroState, side: -1 | 1): void {
    m.active = this.pickMicroType(side);
    m.age = 0;
    m.duration =
      m.active === 'corner_hesitate'
        ? randCaveRange(1.45, 1.95)
        : m.active === 'finger_reposition'
          ? randCaveRange(1.25, 1.80)
          : randCaveRange(1.10, 1.65);
    m.sign = Math.random() < 0.5 ? -1 : 1;
    if (m.active === 'margin_settle' || m.active === 'finger_reposition') {
      m.targetWanderX = randCaveRange(-0.0042, 0.0042);
      m.targetWanderY = randCaveRange(-0.0065, 0.0065);
      m.targetWanderRot = randCaveRange(-0.014, 0.014);
    }
  }

  private stepMicro(
    m: CaveHandMicroState,
    dt: number,
    canActivelyRead: boolean,
    side: -1 | 1,
    motionScale: number
  ): {
    dx: number;
    dy: number;
    dRot: number;
    dLift: number;
    dScaleX: number;
    dScaleY: number;
    thumbPress: number;
  } {
    // When paused or completed, settle resting drift gently back to zero (calm, serene posture)
    if (!canActivelyRead) {
      m.targetWanderX = 0;
      m.targetWanderY = 0;
      m.targetWanderRot = 0;
    }

    const wRate = Math.min(1, dt * (canActivelyRead ? 0.65 : 1.6));
    m.wanderX += (m.targetWanderX - m.wanderX) * wRate;
    m.wanderY += (m.targetWanderY - m.wanderY) * wRate;
    m.wanderRot += (m.targetWanderRot - m.wanderRot) * wRate;

    if (!m.active) {
      return {
        dx: m.wanderX * motionScale,
        dy: m.wanderY * motionScale,
        dRot: m.wanderRot * motionScale,
        dLift: 0,
        dScaleX: 0,
        dScaleY: 0,
        thumbPress: 0,
      };
    }

    // Finish any already-running micro-gesture cleanly (never snaps abruptly)
    m.age += dt;
    const rawU = clamp01(m.age / Math.max(0.1, m.duration));
    // Short silky ease-in-out curve (smooth lift -> natural hold -> smooth settle)
    const rise = easeInOutCubic(clamp01(rawU / 0.34));
    const fall = 1 - easeInOutCubic(clamp01((rawU - 0.56) / 0.44));
    const env = (rawU < 0.34 ? rise : rawU <= 0.56 ? 1 : fall) * motionScale;

    let dx = m.wanderX * motionScale;
    let dy = m.wanderY * motionScale;
    let dRot = m.wanderRot * motionScale;
    let dLift = 0;
    let dScaleX = 0;
    let dScaleY = 0;
    let thumbPress = 0;

    switch (m.active) {
      case 'thumb_press':
        // Thumb gently presses and steadies the curled parchment edge
        dx += -side * 0.0058 * env;
        dy += 0.0032 * env;
        dRot += side * 0.036 * env;
        dLift += -0.014 * env;
        dScaleX += -0.012 * env;
        dScaleY += -0.022 * env;
        thumbPress = env;
        break;
      case 'finger_reposition':
        // Fingers subtly lift off the margin, adjust a few millimeters along the page edge, and settle
        dx += -side * 0.0046 * env;
        dy += -0.0074 * env;
        dRot += -side * 0.042 * env;
        dLift += 0.19 * env;
        dScaleX += 0.016 * env;
        dScaleY += 0.028 * env;
        break;
      case 'corner_hesitate': {
        // Right hand subtly reaches toward lower-outer page corner, pauses a beat, then calmly pulls back
        const cornerArc = Math.sin(rawU * Math.PI) * motionScale;
        dx += 0.0095 * env;
        dy += 0.0145 * env - 0.0045 * cornerArc;
        dRot += -0.068 * env;
        dLift += 0.16 * cornerArc + 0.06 * env;
        dScaleX += -0.016 * env;
        dScaleY += -0.012 * env;
        break;
      }
      case 'margin_settle':
        // Calm subtle palm/wrist angle adjustment along the edge of the rahle
        dx += m.sign * 0.0052 * env;
        dy += m.sign * 0.0040 * env;
        dRot += m.sign * 0.038 * env;
        dLift += 0.085 * Math.sin(rawU * Math.PI) * motionScale;
        break;
    }

    if (rawU >= 1) {
      m.active = null;
      m.age = 0;
    }

    return { dx, dy, dRot, dLift, dScaleX, dScaleY, thumbPress };
  }

  private stepValleyBirds(
    dt: number,
    sessionProgress: number,
    isActivityRunning: boolean,
    nightFactor: number
  ): void {
    const progress = clamp01(sessionProgress);
    const desiredCount = Math.ceil(Math.max(0, 1 - progress) * CAVE_VALLEY_BIRDS.length);
    const nightSlow = lerp(1.0, 0.65, clamp01(nightFactor));
    // On pause, birds keep soaring softly at calmer speed without jumping or disappearing!
    const pauseSlow = isActivityRunning ? 1.0 : 0.46;

    // Count currently departing birds so re-entries after reset never crowd a departing bird
    let activeDepartingCount = 0;
    for (let i = 0; i < this.birdRuntimes.length; i++) {
      if (this.birdRuntimes[i].lifecycle === 'departing') activeDepartingCount++;
    }

    for (let i = 0; i < CAVE_VALLEY_BIRDS.length; i++) {
      const spec = CAVE_VALLEY_BIRDS[i];
      const rt = this.birdRuntimes[i];
      const shouldBePresent = i < desiredCount;

      // Transition cruising/entering -> departing smoothly along tangent-matched cubic Bezier curve
      if (!shouldBePresent && (rt.lifecycle === 'cruising' || rt.lifecycle === 'entering')) {
        rt.lifecycle = 'departing';
        rt.departU = 0;
        rt.departDuration = 7.8 + (i % 4) * 0.85 + (spec.depth === 0 ? 1.4 : 0);
        rt.p0x = rt.nx;
        rt.p0y = rt.ny;

        // Horizon vanishing point nestled gently into the distant mountain valley mist
        const vanishX = clamp(0.51 + (spec.centerX - 0.51) * 0.42 + (i % 2 === 0 ? 0.04 : -0.04), 0.34, 0.68);
        const vanishY = 0.448 + (spec.depth === 0 ? 0.014 : 0);
        rt.p3x = vanishX;
        rt.p3y = vanishY;

        // Tangent-aligned P1 continues current flight direction smoothly (zero angle snap!)
        const velMag = Math.max(0.012, Math.hypot(rt.vx, rt.vy));
        const leadScale = clamp(0.085 / velMag, 1.2, 4.2);
        rt.p1x = clamp(rt.p0x + rt.vx * leadScale, 0.16, 0.84);
        rt.p1y = clamp(rt.p0y + rt.vy * leadScale - 0.018, 0.08, 0.44);

        // Serene wide glide curve sweeping inward toward distant valley depth
        const arcSide = rt.p0x < vanishX ? -0.06 : 0.06;
        rt.p2x = clamp(lerp(rt.p1x, vanishX, 0.62) + arcSide, 0.24, 0.76);
        rt.p2y = clamp(lerp(rt.p1y, vanishY, 0.58) - 0.025, 0.14, 0.445);
        activeDepartingCount++;
      } else if (shouldBePresent && rt.lifecycle === 'gone' && activeDepartingCount === 0) {
        // Re-enter gently from distant horizon mist on session reset (never pop in!)
        rt.lifecycle = 'entering';
        rt.enterU = 0;
        rt.departU = 0;
      }

      const cruiseSpeed = spec.speed * nightSlow * pauseSlow;
      if (rt.lifecycle === 'cruising' || rt.lifecycle === 'entering') {
        rt.orbitT += dt * cruiseSpeed;
        const cosT = Math.cos(rt.orbitT);
        const sinT = Math.sin(rt.orbitT);
        const sin2T = Math.sin(rt.orbitT * 2.0 + spec.phase * 0.5);
        const cruiseNx = spec.centerX + cosT * spec.radiusX;
        const cruiseNy = spec.centerY + sinT * spec.radiusY + sin2T * spec.radiusY * spec.figureEight;

        const cruiseVx = -sinT * spec.radiusX * cruiseSpeed;
        const cruiseVy =
          (cosT * spec.radiusY + Math.cos(rt.orbitT * 2.0 + spec.phase * 0.5) * 2.0 * spec.radiusY * spec.figureEight) *
          cruiseSpeed;

        if (rt.lifecycle === 'entering') {
          rt.enterU = Math.min(1, rt.enterU + dt / 4.2);
          const e = easeInOutSineCave(rt.enterU);
          const originX = 0.51 + (spec.centerX - 0.51) * 0.38;
          const originY = 0.445;
          rt.nx = lerp(originX, cruiseNx, e);
          rt.ny = lerp(originY, cruiseNy, e);
          rt.vx = cruiseVx;
          rt.vy = cruiseVy;
          rt.scaleMul = lerp(0.24, 1.0, e) * (1 + sinT * 0.09);
          rt.depthHazeMix = 1 - e;
          rt.alphaMul = Math.pow(e, 1.2);
          if (rt.enterU >= 1) {
            rt.lifecycle = 'cruising';
          }
        } else {
          rt.nx = cruiseNx;
          rt.ny = cruiseNy;
          rt.vx = cruiseVx;
          rt.vy = cruiseVy;
          rt.scaleMul = 1 + sinT * 0.09;
          rt.depthHazeMix = 0;
          rt.alphaMul = 1;
        }

        // Natural alternating flap-and-glide rhythm
        rt.cyclePhase = (rt.cyclePhase + dt * 0.22 * pauseSlow) % 1;
        const flapEnv = rt.cyclePhase < 0.4 ? Math.sin((rt.cyclePhase / 0.4) * Math.PI) : 0;
        rt.wingPhase += dt * spec.flapSpeed * nightSlow * (0.72 + 0.28 * pauseSlow);
        const glideArch = 0.22 + Math.sin(rt.orbitT * 1.4 + spec.flapPhase) * 0.07;
        rt.wingLift = glideArch * (1 - flapEnv * 0.48) + Math.sin(rt.wingPhase) * 0.84 * flapEnv;
        rt.headingDir = rt.vx >= 0 ? 1 : -1;
        rt.bankAngle = clamp((rt.vy / Math.max(0.015, Math.abs(rt.vx) + 0.02)) * 0.28 * rt.headingDir + cosT * 0.08, -0.24, 0.24);
      } else if (rt.lifecycle === 'departing') {
        // Smooth horizon departure: depth slows apparent speed, wingbeats calm into long serene glide
        rt.departU = Math.min(1, rt.departU + (dt * (isActivityRunning ? 1.0 : 0.55)) / rt.departDuration);
        // Depth-aware progress: starts smoothly, slows gently as perspective distance increases
        const curveT = easeInOutSineCave(rt.departU);
        const depthFade = Math.pow(curveT, 0.92);

        const nextNx = evalCubicBezier(rt.p0x, rt.p1x, rt.p2x, rt.p3x, curveT);
        const nextNy = evalCubicBezier(rt.p0y, rt.p1y, rt.p2y, rt.p3y, curveT);
        const dBx = evalCubicBezierDeriv(rt.p0x, rt.p1x, rt.p2x, rt.p3x, curveT);
        const dBy = evalCubicBezierDeriv(rt.p0y, rt.p1y, rt.p2y, rt.p3y, curveT);

        rt.nx = nextNx;
        rt.ny = nextNy;
        rt.vx = dBx / Math.max(1, rt.departDuration);
        rt.vy = dBy / Math.max(1, rt.departDuration);

        // Wingbeat frequency slows down gradually and transitions into serene gliding
        const glideBlend = easeInOutCubic(clamp01(rt.departU / 0.52));
        const flapSlowMul = lerp(1.0, 0.22, glideBlend);
        rt.wingPhase += dt * spec.flapSpeed * nightSlow * flapSlowMul;
        const gentleGlideWing = 0.26 + Math.sin(rt.wingPhase * 0.65) * 0.055;
        const residualFlap = Math.sin(rt.wingPhase) * 0.62 * (1 - glideBlend);
        rt.wingLift = lerp(rt.wingLift, gentleGlideWing + residualFlap, Math.min(1, dt * 3.8));

        if (Math.abs(dBx) > 0.001) {
          rt.headingDir = dBx >= 0 ? 1 : -1;
        }
        const targetBank = clamp((dBy / (Math.abs(dBx) + 0.09)) * 0.26 * rt.headingDir, -0.22, 0.22) * (1 - depthFade * 0.55);
        rt.bankAngle = lerp(rt.bankAngle, targetBank, Math.min(1, dt * 3.5));

        // Perspective shrink + atmospheric horizon haze color blend + long gentle opacity fade-out
        rt.scaleMul = lerp(1.0, 0.18, Math.pow(depthFade, 0.85));
        rt.depthHazeMix = clamp01(Math.pow(depthFade, 0.82));
        rt.alphaMul = clamp01(Math.pow(1 - depthFade, 1.65));

        if (rt.departU >= 1) {
          rt.lifecycle = 'gone';
          rt.alphaMul = 0;
        }
      } else {
        rt.alphaMul = 0;
      }

      const out = this.birdPosesBuffer[i];
      out.nx = rt.nx;
      out.ny = rt.ny;
      out.headingDir = rt.headingDir;
      out.bankAngle = rt.bankAngle;
      out.wingLift = rt.wingLift;
      out.scaleMul = rt.scaleMul;
      out.depthHazeMix = rt.depthHazeMix;
      out.alphaMul = rt.alphaMul;
    }
  }

  public step(
    dt: number,
    _windTime: number,
    isSleeping: boolean,
    onPageTurn?: () => void,
    sessionProgress = 0,
    isActivityRunning = true,
    nightFactor = 0
  ): void {
    const safeDt = Math.min(0.08, Math.max(0.001, dt));
    this.breathTime += safeDt;

    // Step stateful cubic-Bezier valley birds with zero snap across pause/reset/progress (UNTOUCHED!)
    this.stepValleyBirds(safeDt, sessionProgress, isActivityRunning && !isSleeping, nightFactor);

    // Active focus gate: hands breathe, micro-move, and turn pages ONLY during active focus
    // (paused, idle, Break rest, or 100% completed -> hands settle serenely in resting pose while timer birds & firelight stay intact)
    const relaxF = readAudioReactivity().relaxFactor;
    const canActivelyRead =
      isActivityRunning && !isSleeping && sessionProgress < 0.999 && relaxF < 0.22;
    const reduced = prefersReducedMotion();
    const motionScale = reduced ? 0.28 : 1.0;

    // Smoothly fade breathing amplitude to zero when paused/completed so hands never snap
    const targetBreathMix = canActivelyRead ? 1 : 0;
    this.activeBreathMix += (targetBreathMix - this.activeBreathMix) * Math.min(1, safeDt * 1.85);

    // 1. Calm human breathing (~5.2s asymmetric inhale/exhale, ~1.5–2px lift; cave background stays 100% fixed)
    const breathOmega = (Math.PI * 2) / 5.2;
    const mod = 1 + 0.08 * Math.sin(this.breathTime * 0.29);
    const phaseL = this.breathTime * breathOmega;
    const phaseR = phaseL - 0.72;

    const breathL =
      ((Math.sin(phaseL) - 0.14 * Math.sin(2 * phaseL - 0.4)) * mod +
        0.14 * Math.sin(phaseL * 0.5 + 1.1)) *
      this.activeBreathMix *
      motionScale;
    const breathR =
      ((Math.sin(phaseR) - 0.14 * Math.sin(2 * phaseR - 0.4)) * mod +
        0.14 * Math.sin(phaseR * 0.5 + 2.4)) *
      this.activeBreathMix *
      motionScale;

    const leftBreathX = -0.0007 * breathL;
    const leftBreathY = -0.0020 * breathL;
    const leftBreathRot = -0.0064 * breathL;
    const leftBreathLift = 0.018 + 0.012 * clamp01(breathL * 0.45 + 0.5) * this.activeBreathMix;

    const rightBreathX = 0.0007 * breathR;
    const rightBreathY = -0.0020 * breathR;
    const rightBreathRot = 0.0062 * breathR;
    const rightBreathLift = 0.018 + 0.012 * clamp01(breathR * 0.45 + 0.5) * this.activeBreathMix;

    // 2. Intermittent natural micro-movements every 14–26s (active focus only, one hand at a time)
    if (
      canActivelyRead &&
      this.pageStage === 'idle' &&
      !this.leftMicro.active &&
      !this.rightMicro.active
    ) {
      this.nextMicroCooldown -= safeDt;
      if (this.nextMicroCooldown <= 0) {
        // Alternate naturally with slight randomness so left/right hands feel human, never robotic
        const chooseSide: -1 | 1 =
          Math.random() < 0.72 ? (this.lastMicroSide === -1 ? 1 : -1) : this.lastMicroSide;
        this.lastMicroSide = chooseSide;
        if (chooseSide === -1) {
          this.triggerMicro(this.leftMicro, -1);
        } else {
          this.triggerMicro(this.rightMicro, 1);
        }
        this.nextMicroCooldown = randCaveRange(14, 26);
      }
    }

    const lMic = this.stepMicro(this.leftMicro, safeDt, canActivelyRead, -1, motionScale);
    const rMic = this.stepMicro(this.rightMicro, safeDt, canActivelyRead, 1, motionScale);

    // Default calm reading targets (breathing + subtle independent micro-movements)
    let targetL: CaveHandRenderPose = {
      nx: CAVE_LEFT_REST.nx + leftBreathX + lMic.dx,
      ny: CAVE_LEFT_REST.ny + leftBreathY + lMic.dy,
      rot: CAVE_LEFT_REST.rot + leftBreathRot + lMic.dRot,
      lift: clamp01(leftBreathLift + lMic.dLift),
      scaleX: 1 + lMic.dScaleX + 0.0024 * breathL,
      scaleY: 1 + lMic.dScaleY + 0.0032 * breathL,
      thumbPress: lMic.thumbPress,
    };

    let targetR: CaveHandRenderPose = {
      nx: CAVE_RIGHT_REST.nx + rightBreathX + rMic.dx,
      ny: CAVE_RIGHT_REST.ny + rightBreathY + rMic.dy,
      rot: CAVE_RIGHT_REST.rot + rightBreathRot + rMic.dRot,
      lift: clamp01(rightBreathLift + rMic.dLift),
      scaleX: 1 + rMic.dScaleX + 0.0024 * breathR,
      scaleY: 1 + rMic.dScaleY + 0.0032 * breathR,
      thumbPress: rMic.thumbPress,
    };

    // 3. Periodic Calm 3-Stage Book Page-Turn Sequence (strictly active focus only, every 45–80s)
    // Stage 1: prepare (~0.5s) -> Stage 2: turn (1.45–1.95s curved arc) -> Stage 3: settle (~0.6s)
    if (this.pageStage === 'idle') {
      this.pageTurnT = -1;
      if (canActivelyRead) {
        this.pageTurnCooldown -= safeDt;
        if (this.pageTurnCooldown <= 0) {
          this.pageStage = 'prepare';
          this.pageStageAge = 0;
          this.pageStageDur = 0.50;
          this.pageSoundFired = false;
          this.pageTurnT = -1;
        }
      }
    } else if (!canActivelyRead && this.pageStage === 'prepare') {
      // If paused/completed during pre-lift preparation, quietly return to rest without starting a turn
      this.pageStage = 'idle';
      this.pageStageAge = 0;
      this.pageTurnT = -1;
      this.pageSoundFired = false;
    } else {
      // If already mid-turn or settling when paused, allow the page to finish settling smoothly (zero mid-air freeze!)
      this.pageStageAge += safeDt;
      const u = clamp01(this.pageStageAge / Math.max(0.1, this.pageStageDur));
      const e = easeInOutCubic(u);

      if (this.pageStage === 'prepare') {
        // Stage 1 (~0.5s): Right hand shifts & tenses gently toward lower-outer corner of right page
        const arc = Math.sin(e * Math.PI);
        targetR = {
          nx: lerp(CAVE_RIGHT_REST.nx + rMic.dx, 0.620, e),
          ny: lerp(CAVE_RIGHT_REST.ny + rMic.dy, 0.822, e) - arc * 0.012 * motionScale,
          rot: lerp(CAVE_RIGHT_REST.rot + rMic.dRot, -0.25, e),
          lift: lerp(0.03, 0.22, e) + arc * 0.16 * motionScale,
          scaleX: lerp(1, 0.96, e),
          scaleY: lerp(1, 0.97, e),
          thumbPress: 0,
        };
        if (u >= 1) {
          this.pageStage = 'turn';
          this.pageStageAge = 0;
          this.pageStageDur = reduced ? 1.45 : randCaveRange(1.45, 1.95);
          this.pageTurnT = 0;
          this.pageSoundFired = false;
        }
      } else if (this.pageStage === 'turn') {
        // Stage 2 (1.45–1.95s): Smooth 3D curved parchment arcs from right -> left across V-shaped spine
        this.pageTurnT = u;
        if (!this.pageSoundFired && u >= 0.08) {
          this.pageSoundFired = true;
          onPageTurn?.();
        }
        const liftArc = Math.sin(e * Math.PI);
        const carryX = lerp(0.620, 0.434, e);
        const carryY = lerp(0.822, 0.768, e) - liftArc * (reduced ? 0.036 : 0.068);
        targetR = {
          nx: carryX,
          ny: carryY,
          rot: lerp(-0.25, 0.15, e) - liftArc * 0.05 * motionScale,
          lift: 0.20 + liftArc * (reduced ? 0.28 : 0.54),
          scaleX: 0.95 - liftArc * 0.035 * motionScale,
          scaleY: 0.96 - liftArc * 0.028 * motionScale,
          thumbPress: 0,
        };

        // Left hand softly yields outward/upward so the turning parchment settles cleanly beneath it
        const yieldBell = Math.sin(clamp01((u - 0.14) / 0.82) * Math.PI) * (reduced ? 0.45 : 1.0);
        targetL = {
          nx: CAVE_LEFT_REST.nx - 0.022 * yieldBell + leftBreathX,
          ny: CAVE_LEFT_REST.ny + 0.010 * yieldBell + leftBreathY,
          rot: CAVE_LEFT_REST.rot - 0.072 * yieldBell,
          lift: clamp01(0.03 + 0.26 * yieldBell),
          scaleX: 1 + 0.014 * yieldBell,
          scaleY: 1 + 0.018 * yieldBell,
          thumbPress: 0,
        };

        if (u >= 1) {
          this.pageTurnT = -1;
          this.pageSeed += 1;
          this.pageStage = 'settle';
          this.pageStageAge = 0;
          this.pageStageDur = 0.62;
        }
      } else if (this.pageStage === 'settle') {
        // Stage 3 (~0.6s): Right hand gently smooths the newly opened page & glides back to calm rest
        const smoothU = easeOutQuadCave(u);
        const touchBell = Math.sin(clamp01(u / 0.55) * Math.PI);
        const returnArc = Math.sin(e * Math.PI);
        targetR = {
          nx: lerp(0.478, CAVE_RIGHT_REST.nx + rightBreathX + rMic.dx, e),
          ny: lerp(0.772, CAVE_RIGHT_REST.ny + rightBreathY + rMic.dy, e) - returnArc * 0.010 * motionScale,
          rot: lerp(0.06, CAVE_RIGHT_REST.rot + rightBreathRot + rMic.dRot, e),
          lift: lerp(0.14, rightBreathLift, smoothU) + returnArc * 0.06 * motionScale,
          scaleX: lerp(0.97, 1 + rMic.dScaleX, e),
          scaleY: lerp(0.98, 1 + rMic.dScaleY, e),
          thumbPress: touchBell * 0.42 * motionScale,
        };
        if (u >= 1) {
          this.pageStage = 'idle';
          this.pageStageAge = 0;
          this.pageTurnT = -1;
          this.pageSoundFired = false;
          this.pageTurnCooldown = randCaveRange(45, 80);
        }
      }
    }

    // Smooth exponential damping (responsive during active page-turn tracking, silky calm while resting)
    const dampL = Math.min(1, safeDt * (this.pageStage === 'turn' ? 8.5 : 5.4));
    const dampR = Math.min(1, safeDt * (this.pageStage !== 'idle' ? 9.5 : 5.4));

    this.leftPose.nx += (targetL.nx - this.leftPose.nx) * dampL;
    this.leftPose.ny += (targetL.ny - this.leftPose.ny) * dampL;
    this.leftPose.rot += (targetL.rot - this.leftPose.rot) * dampL;
    this.leftPose.lift += (targetL.lift - this.leftPose.lift) * dampL;
    this.leftPose.scaleX += (targetL.scaleX - this.leftPose.scaleX) * dampL;
    this.leftPose.scaleY += (targetL.scaleY - this.leftPose.scaleY) * dampL;
    this.leftPose.thumbPress += (targetL.thumbPress - this.leftPose.thumbPress) * dampL;

    this.rightPose.nx += (targetR.nx - this.rightPose.nx) * dampR;
    this.rightPose.ny += (targetR.ny - this.rightPose.ny) * dampR;
    this.rightPose.rot += (targetR.rot - this.rightPose.rot) * dampR;
    this.rightPose.lift += (targetR.lift - this.rightPose.lift) * dampR;
    this.rightPose.scaleX += (targetR.scaleX - this.rightPose.scaleX) * dampR;
    this.rightPose.scaleY += (targetR.scaleY - this.rightPose.scaleY) * dampR;
    this.rightPose.thumbPress += (targetR.thumbPress - this.rightPose.thumbPress) * dampR;
  }

  public getRenderState(): CaveFirstPersonHandsRenderState {
    return {
      left: this.leftPose,
      right: this.rightPose,
      pageTurnT: this.pageTurnT,
      pageSeed: this.pageSeed,
      valleyBirds: this.birdPosesBuffer,
    };
  }
}

// Offscreen cached radial sprites for cave contact shadows & warm terracotta kandil glow (0 ctx.filter!)
let cachedCaveSoftShadow: HTMLCanvasElement | null = null;
let cachedCaveWarmKandilGlow: HTMLCanvasElement | null = null;

function getCaveSoftShadowSprite(): HTMLCanvasElement {
  if (cachedCaveSoftShadow) return cachedCaveSoftShadow;
  const s = 192;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, h * 0.08, h, h, h);
    grad.addColorStop(0.0, 'rgba(12, 8, 4, 0.58)');
    grad.addColorStop(0.45, 'rgba(14, 9, 5, 0.34)');
    grad.addColorStop(0.78, 'rgba(16, 11, 6, 0.10)');
    grad.addColorStop(1.0, 'rgba(16, 11, 6, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedCaveSoftShadow = c;
  return c;
}

function getCaveWarmKandilGlowSprite(): HTMLCanvasElement {
  if (cachedCaveWarmKandilGlow) return cachedCaveWarmKandilGlow;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 4, h, h, h);
    grad.addColorStop(0.0, 'rgba(255, 206, 120, 0.72)');
    grad.addColorStop(0.32, 'rgba(246, 152, 54, 0.34)');
    grad.addColorStop(0.68, 'rgba(202, 92, 22, 0.11)');
    grad.addColorStop(1.0, 'rgba(140, 48, 8, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedCaveWarmKandilGlow = c;
  return c;
}

/**
 * Computes an organic, non-periodic warm flame flicker factor for the cave terracotta kandil.
 */
function sampleCaveKandilFlicker(t: number): number {
  const wave =
    0.55 * Math.sin(t * 5.2 + 0.4) +
    0.28 * Math.sin(t * 11.7 + 1.9) +
    0.17 * Math.sin(t * 18.3 + 4.1);
  const slowBreath = 0.05 * Math.sin(t * 1.45 + 0.8);
  return clamp(0.86 + wave * 0.11 + slowBreath, 0.68, 1.06);
}

/**
 * Draws a photorealistic 16-strip 3D curved turning parchment leaf aligned precisely to the
 * V-shaped open Ottoman manuscript in /magara-1p-bg.jpg, complete with sliding cast shadows
 * and dynamic kandil flicker warmth on the curved paper surface.
 */
function drawCaveCurvedPageTurn(p: {
  ctx: CanvasRenderingContext2D;
  t: number;
  pageSeed: number;
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
  kandilFlicker: number;
  nightF: number;
  overcastF: number;
}): void {
  const { ctx, t, pageSeed, drawX, drawY, drawW, drawH, kandilFlicker, nightF, overcastF } = p;
  const u = easeInOutCubic(clamp01(t));
  if (u <= 0.002 || u >= 0.998) return;

  const toX = (nx: number) => drawX + nx * drawW;
  const toY = (ny: number) => drawY + ny * drawH;

  // Pixel-verified 6 perspective corners of the open Ottoman manuscript on the V-shaped cave rahle
  const TL = { x: toX(0.415), y: toY(0.676) };
  const TM = { x: toX(0.500), y: toY(0.742) };
  const TR = { x: toX(0.586), y: toY(0.675) };
  const BL = { x: toX(0.365), y: toY(0.832) };
  const BM = { x: toX(0.500), y: toY(0.938) };
  const BR = { x: toX(0.637), y: toY(0.832) };

  const pageSpanTop = Math.hypot(TR.x - TM.x, TR.y - TM.y);
  const pageSpanBot = Math.hypot(BR.x - BM.x, BR.y - BM.y);

  // 1. Perspective moving multiply cast shadow strictly clipped to the open manuscript pages (zero edge bleed!)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(TL.x, TL.y);
  ctx.lineTo(TM.x, TM.y);
  ctx.lineTo(TR.x, TR.y);
  ctx.lineTo(BR.x, BR.y);
  ctx.lineTo(BM.x, BM.y);
  ctx.lineTo(BL.x, BL.y);
  ctx.closePath();
  ctx.clip();
  ctx.globalCompositeOperation = 'multiply';

  const sinArc = Math.sin(u * Math.PI);
  if (u < 0.66) {
    const rightShadFrac = clamp01(1 - u / 0.66);
    const reach = clamp01(0.18 + rightShadFrac * 0.84);
    const sxTop = lerp(TM.x, TR.x, reach);
    const syTop = lerp(TM.y, TR.y, reach);
    const sxBot = lerp(BM.x, BR.x, reach);
    const syBot = lerp(BM.y, BR.y, reach);
    const sGrad = ctx.createLinearGradient(TM.x, TM.y, sxBot, syBot);
    const peakA = 0.50 * sinArc;
    sGrad.addColorStop(0.0, `rgba(26, 17, 9, ${(peakA * 0.92).toFixed(3)})`);
    sGrad.addColorStop(0.54, `rgba(32, 21, 11, ${(peakA * 0.52).toFixed(3)})`);
    sGrad.addColorStop(1.0, 'rgba(34, 22, 12, 0)');
    ctx.fillStyle = sGrad;
    ctx.beginPath();
    ctx.moveTo(TM.x, TM.y - 3);
    ctx.lineTo(sxTop, syTop - 3);
    ctx.lineTo(sxBot, syBot + 3);
    ctx.lineTo(BM.x, BM.y + 3);
    ctx.closePath();
    ctx.fill();
  }
  if (u > 0.32) {
    const leftShadFrac = clamp01((u - 0.32) / 0.68);
    const reach = clamp01(0.18 + leftShadFrac * 0.84);
    const sxTop = lerp(TM.x, TL.x, reach);
    const syTop = lerp(TM.y, TL.y, reach);
    const sxBot = lerp(BM.x, BL.x, reach);
    const syBot = lerp(BM.y, BL.y, reach);
    const sGrad = ctx.createLinearGradient(TM.x, TM.y, sxBot, syBot);
    const peakA = 0.46 * sinArc;
    sGrad.addColorStop(0.0, `rgba(24, 16, 8, ${(peakA * 0.88).toFixed(3)})`);
    sGrad.addColorStop(0.56, `rgba(30, 20, 10, ${(peakA * 0.46).toFixed(3)})`);
    sGrad.addColorStop(1.0, 'rgba(32, 21, 11, 0)');
    ctx.fillStyle = sGrad;
    ctx.beginPath();
    ctx.moveTo(TM.x, TM.y - 3);
    ctx.lineTo(sxTop, syTop - 3);
    ctx.lineTo(sxBot, syBot + 3);
    ctx.lineTo(BM.x, BM.y + 3);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 2. 18-strip 3D curved parchment sheet with natural bottom-corner lead & zero hairline strip gaps
  const strips = 18;
  const topPts: Array<{ x: number; y: number; shade: number; kandilFace: number }> = [];
  const botPts: Array<{ x: number; y: number; shade: number; kandilFace: number }> = [];

  for (let i = 0; i <= strips; i++) {
    const s = i / strips;
    const flexLag = Math.sin(u * Math.PI) * 0.16 * Math.pow(s, 1.22);
    const localU = clamp01(u - flexLag);
    const theta = localU * Math.PI;
    const sweepMix = 0.5 - 0.5 * Math.cos(theta);
    const arch = Math.sin(theta);

    const liftTop = arch * pageSpanTop * 0.30 * Math.pow(s, 0.86);
    const liftBot = arch * pageSpanBot * 0.35 * Math.pow(s, 0.84);
    const botLead = Math.sin(theta) * 0.046 * s;
    const sweepBot = clamp01(sweepMix + botLead);

    const rTopX = lerp(TM.x, TR.x, s);
    const rTopY = lerp(TM.y, TR.y, s);
    const lTopX = lerp(TM.x, TL.x, s);
    const lTopY = lerp(TM.y, TL.y, s);

    const rBotX = lerp(BM.x, BR.x, s);
    const rBotY = lerp(BM.y, BR.y, s);
    const lBotX = lerp(BM.x, BL.x, s);
    const lBotY = lerp(BM.y, BL.y, s);

    const midPullTop = arch * pageSpanTop * 0.036 * Math.sin(s * Math.PI);
    const midPullBot = arch * pageSpanBot * 0.044 * Math.sin(s * Math.PI);

    const tx = lerp(rTopX, lTopX, sweepMix) + (sweepMix < 0.5 ? -midPullTop : midPullTop) * 0.32;
    const ty = lerp(rTopY, lTopY, sweepMix) - liftTop;

    const bx = lerp(rBotX, lBotX, sweepBot) + (sweepBot < 0.5 ? -midPullBot : midPullBot) * 0.32;
    const by = lerp(rBotY, lBotY, sweepBot) - liftBot;

    // Facing towards the left terracotta kandil flame: catches warm golden flicker as the page arches upright
    const facingLeft = clamp01(0.46 + 0.54 * Math.sin(theta) * (1 - localU * 0.32));
    const facing = Math.cos(theta);
    const spineCreaseShadow = 1 - 0.26 * Math.exp(-s * 7.2);
    const archHighlight = 0.105 * Math.sin(s * Math.PI) * arch;
    const shade = clamp((0.85 + facing * 0.13 + archHighlight) * spineCreaseShadow, 0.54, 1.13);

    topPts.push({ x: tx, y: ty, shade, kandilFace: facingLeft });
    botPts.push({ x: bx, y: by, shade, kandilFace: facingLeft });
  }

  const envTint = (1 - overcastF * 0.06) * (1 - nightF * 0.12);
  const warmBoost = 1 + (kandilFlicker - 0.82) * 0.18;
  const pageHueJitter = ((pageSeed % 3) - 1) * 3;
  const baseR = (218 + pageHueJitter) * envTint * warmBoost;
  const baseG = (200 + pageHueJitter * 0.5) * envTint * (0.98 + (kandilFlicker - 0.82) * 0.10);
  const baseB = 164 * envTint;

  ctx.save();
  const edgeAlpha = clamp01(Math.min(u / 0.055, (1 - u) / 0.055));
  ctx.globalAlpha = edgeAlpha;

  for (let i = 0; i < strips; i++) {
    const t0 = topPts[i];
    const t1 = topPts[i + 1];
    const b0 = botPts[i];
    const b1 = botPts[i + 1];
    const sh = (t0.shade + t1.shade) * 0.5;
    const kf = (t0.kandilFace + t1.kandilFace) * 0.5;
    const warmAddR = kf * kandilFlicker * (16 + nightF * 22);
    const warmAddG = kf * kandilFlicker * (8 + nightF * 11);

    const r = Math.round(clamp(baseR * sh + warmAddR, 30, 252));
    const g = Math.round(clamp(baseG * sh + warmAddG, 26, 236));
    const b = Math.round(clamp(baseB * sh, 20, 202));

    // Tiny 0.65px overlap along strip seam prevents subpixel hairline gaps on HiDPI/mobile
    let t1x = t1.x;
    let t1y = t1.y;
    let b1x = b1.x;
    let b1y = b1.y;
    if (i < strips - 1) {
      const td = Math.hypot(t1.x - t0.x, t1.y - t0.y) || 1;
      const bd = Math.hypot(b1.x - b0.x, b1.y - b0.y) || 1;
      t1x += ((t1.x - t0.x) / td) * 0.65;
      t1y += ((t1.y - t0.y) / td) * 0.65;
      b1x += ((b1.x - b0.x) / bd) * 0.65;
      b1y += ((b1.y - b0.y) / bd) * 0.65;
    }

    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.beginPath();
    ctx.moveTo(t0.x, t0.y);
    ctx.lineTo(t1x, t1y);
    ctx.lineTo(b1x, b1y);
    ctx.lineTo(b0.x, b0.y);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle manuscript margin rule & aged calligraphic text rows curving organically along the turning leaf
  const inkVis = 0.23 * clamp01(Math.abs(Math.cos(u * Math.PI)) * 1.35 + 0.15);
  ctx.strokeStyle = `rgba(68, 52, 34, ${inkVis.toFixed(3)})`;
  ctx.lineWidth = Math.max(0.75, drawH * 0.0011);
  const rowCount = 11;
  for (let rIdx = 0; rIdx < rowCount; rIdx++) {
    const vFrac = 0.13 + (rIdx / (rowCount - 1)) * 0.72;
    ctx.beginPath();
    for (let i = 2; i <= strips - 2; i++) {
      const px = lerp(topPts[i].x, botPts[i].x, vFrac);
      const py = lerp(topPts[i].y, botPts[i].y, vFrac);
      if (i === 2) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // Soft warm kandil firelight rim catch along the leading arched parchment edge (feathered, non-cartoon)
  const rimEdgeAlpha = clamp01(sinArc * (0.28 + 0.12 * kandilFlicker));
  if (rimEdgeAlpha > 0.02) {
    const outerTop = topPts[strips];
    const outerBot = botPts[strips];
    ctx.strokeStyle = `rgba(255, 228, 174, ${rimEdgeAlpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(1.0, drawH * 0.0015);
    ctx.beginPath();
    ctx.moveTo(outerTop.x, outerTop.y);
    ctx.lineTo(outerBot.x, outerBot.y);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws the animated photorealistic reading hands (/sol-el.png normal for left hand,
 * horizontally mirrored for open right hand — ZERO pen!) grounded with directional
 * kandil-aware moving contact shadows and feathered warm firelight reflections.
 */
function drawCaveAnimatedReadingHands(p: {
  ctx: CanvasRenderingContext2D;
  hands: CaveFirstPersonHandsRenderState;
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
  kandilFlicker: number;
}): void {
  const { ctx, hands, drawX, drawY, drawW, drawH, kandilFlicker } = p;
  const handImg = getCachedImage('/sol-el.png');
  if (!handImg || !handImg.complete || handImg.naturalWidth === 0) return;

  const shadowSprite = getCaveSoftShadowSprite();
  const warmSprite = getCaveWarmKandilGlowSprite();
  const imgScale = drawH / 1080;
  const toX = (nx: number) => drawX + nx * drawW;
  const toY = (ny: number) => drawY + ny * drawH;

  // Helper to render one reading hand (mirror = false -> left, mirror = true -> open right)
  const renderOneHand = (
    pose: CaveHandRenderPose,
    mirror: boolean,
    sizeFrac: number
  ): void => {
    const handSize = drawH * sizeFrac;
    const hx = toX(pose.nx);
    const hy = toY(pose.ny);
    const liftPx = pose.lift * 28 * imgScale;

    // Directional shadow cast gently rightward & down away from the terracotta kandil on the left (0.148, 0.763)
    const kandilShadowBiasX = (mirror ? 12 : 16) * imgScale;
    ctx.save();
    ctx.globalAlpha = clamp01((0.54 - pose.lift * 0.25) * (0.94 + kandilFlicker * 0.08));
    const sW = handSize * (0.33 + pose.lift * 0.09);
    const sH = handSize * (0.18 + pose.lift * 0.05);
    const sX =
      hx +
      (mirror ? -sW * 0.42 : -sW * 0.56) +
      kandilShadowBiasX +
      liftPx * (mirror ? 0.34 : 0.22);
    const sY = hy + 14 * imgScale + liftPx * 0.54 - sH * 0.36;
    ctx.drawImage(shadowSprite, sX, sY, sW, sH);

    // Localized soft contact shadow accent right beneath the thumb when gently pressing the page margin
    if (pose.thumbPress > 0.03) {
      const thumbOffsetX = (mirror ? -0.10 : 0.10) * handSize;
      const thumbOffsetY = 0.14 * handSize;
      const tW = handSize * 0.15;
      const tH = handSize * 0.09;
      ctx.globalAlpha = clamp01(0.30 * pose.thumbPress * (1 - pose.lift * 0.6));
      ctx.drawImage(
        shadowSprite,
        hx + thumbOffsetX - tW * 0.5,
        hy + thumbOffsetY - tH * 0.5,
        tW,
        tH
      );
    }
    ctx.restore();

    // Draw the photorealistic hand pivoted cleanly at the fingertip cluster (0.56, 0.31)
    ctx.save();
    ctx.translate(hx, hy - liftPx);
    ctx.rotate(pose.rot);
    ctx.scale(mirror ? -pose.scaleX : pose.scaleX, pose.scaleY);
    ctx.drawImage(
      handImg,
      -0.56 * handSize,
      -0.31 * handSize,
      handSize,
      handSize
    );

    // Synchronized warm amber kandil light catch across the upper back/knuckles of the hand (feathered radial, zero hard edge!)
    ctx.globalCompositeOperation = 'screen';
    const handGlowR = handSize * 0.38;
    const handGlowAlpha = (mirror ? 0.075 : 0.125) * kandilFlicker;
    ctx.globalAlpha = clamp01(handGlowAlpha);
    ctx.drawImage(
      warmSprite,
      (mirror ? 0.12 : -0.16) * handSize - handGlowR,
      0.16 * handSize - handGlowR,
      handGlowR * 2,
      handGlowR * 2
    );
    ctx.restore();
  };

  // Left hand (normal /sol-el.png resting on left page edge)
  renderOneHand(hands.left, false, 0.565);
  // Right hand (horizontally mirrored /sol-el.png — open, calm reading hand with zero pen)
  renderOneHand(hands.right, true, 0.58);
}

let lastCave1pWindTime = -1;

function renderFirstPersonCavePhotoScene(
  p: FirstPersonOutdoorSanctuaryParams,
  bgImg: HTMLImageElement
): void {
  const { ctx, W, H, windTime, palette } = p;
  let frameDt = 0.016;
  if (lastCave1pWindTime >= 0) {
    const rawDt = windTime - lastCave1pWindTime;
    if (rawDt > 0 && rawDt < 0.25) {
      frameDt = Math.max(0.001, Math.min(0.05, rawDt));
    }
  }
  lastCave1pWindTime = windTime;
  const imgW = bgImg.naturalWidth || 2688;
  const imgH = bgImg.naturalHeight || 1512;

  // Full-bleed locked panoramic object-cover geometry so every normalized (nx, ny) stays 100% pixel-locked
  const stageRect = computePanoramicCoverStageRect(W, H, imgW, imgH, 0.5, 0.5, p.cameraPanX ?? 0);
  const drawW = stageRect.renderWidth;
  const drawH = stageRect.renderHeight;
  const drawX = stageRect.offsetX;
  const drawY = stageRect.offsetY;
  const imgScale = drawH / 1080;

  const nightF = clamp01(palette.nightFactor);
  const rainF = clamp01(p.rainIntensity);
  const snowF = clamp01(p.snowIntensity);
  const overcastF = clamp01(rainF * 0.72 + snowF * 0.58 + palette.snowFactor * 0.28);
  const goldenF =
    clamp01(1 - Math.abs(palette.daylightFactor - 0.42) * 2.35) *
    (1 - nightF * 0.88) *
    (1 - overcastF * 0.65);

  const kandilFlicker = sampleCaveKandilFlicker(windTime);

  p.onPhotoBounds?.(drawX, drawY, drawW, drawH, nightF, goldenF);

  // 1. Draw the clean hands-free photographed 1st-person cave, kandil & open manuscript vista
  drawCroppedCoverImage(ctx, bgImg, drawX, drawY, drawW, drawH, W, H);

  // =========================================================================
  // 2. STRICTLY CLIPPED WIDE CAVE MOUTH OPENING (SKY, VALLEY BIRDS, RAIN & SNOW)
  // Rendered behind the book & animated reading hands so weather never crosses foreground!
  // =========================================================================
  ctx.save();
  traceCave1pMouthOpening(ctx, drawX, drawY, drawW, drawH);
  ctx.clip();

  // 2a. Exterior valley/sky atmosphere refinements (night indigo sky + twinkling stars / overcast mist)
  if (nightF > 0.08) {
    const skyNight = ctx.createLinearGradient(0, drawY, 0, drawY + drawH * 0.55);
    skyNight.addColorStop(0.0, `rgba(7, 12, 28, ${(0.56 * nightF).toFixed(3)})`);
    skyNight.addColorStop(0.52, `rgba(14, 24, 48, ${(0.34 * nightF).toFixed(3)})`);
    skyNight.addColorStop(1.0, `rgba(18, 28, 46, ${(0.14 * nightF).toFixed(3)})`);
    ctx.fillStyle = skyNight;
    ctx.fillRect(drawX, drawY, drawW, drawH * 0.86);

    // Subtle serene stars twinkling over the dark mountain skyline
    const starVis = clamp01((nightF - 0.25) / 0.55) * (1 - overcastF * 0.85);
    if (starVis > 0.03) {
      for (let i = 0; i < CAVE_1P_NIGHT_STARS.length; i++) {
        const s = CAVE_1P_NIGHT_STARS[i];
        const sx = drawX + s[0] * drawW;
        const sy = drawY + s[1] * drawH;
        const twinkle = 0.55 + 0.45 * Math.sin(windTime * (1.2 + (i % 3) * 0.45) + s[3]);
        const alpha = starVis * twinkle * 0.78;
        ctx.fillStyle = `rgba(226, 238, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, s[2], 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (overcastF > 0.12) {
    // Cool misty cloud veil across the distant valley sky during rain/snow
    const mist = ctx.createLinearGradient(0, drawY, 0, drawY + drawH * 0.72);
    mist.addColorStop(0.0, `rgba(148, 164, 182, ${(0.28 * overcastF).toFixed(3)})`);
    mist.addColorStop(0.55, `rgba(136, 152, 168, ${(0.18 * overcastF).toFixed(3)})`);
    mist.addColorStop(1.0, 'rgba(136, 152, 168, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(drawX, drawY, drawW, drawH * 0.84);
  }

  // 2a-ii. Ultra-slow drifting clouds floating gently across the open mountain valley sky
  drawDriftingSkyClouds({
    ctx,
    regionX: drawX + drawW * 0.16,
    regionY: drawY + drawH * 0.02,
    regionW: drawW * 0.68,
    regionH: drawH * 0.30,
    windTime,
    windStrength: p.windStrength,
    nightF,
    goldenF,
    overcastF,
    opacityScale: 0.46,
    reducedMotion: prefersReducedMotion(),
  });

  // 2a-iii. RARE NATURE MOMENT (every 4–6 min, or Shift+Alt+N): Slow mountain cloud shadow
  //         gliding strictly over the distant rocky/wooded valley slopes outside the cave mouth
  //         (10–14s, strictly behind timer birds, open manuscript, kandil & foreground hands!)
  drawCaveValleyMountainCloudShadow({
    ctx,
    regionX: drawX + drawW * 0.14,
    regionY: drawY + drawH * 0.22,
    regionW: drawW * 0.72,
    regionH: drawH * 0.42,
    dt: frameDt,
    nightF,
    overcastF,
    reducedMotion: prefersReducedMotion(),
    useFeatheredOffscreenMask: false,
  });

  // 2b. Stateful valley bird flock with smooth cubic-Bezier horizon departure (zero abrupt pop-out or overlap!)
  const valleyBirds = p.caveHandsState?.valleyBirds;
  const baseSpan = Math.max(10, Math.min(drawW, drawH) * 0.023);
  // Distant horizon mist/sky color that departing birds blend seamlessly into as they recede
  const hazeR = nightF > 0.35 ? 24 : goldenF > 0.25 ? 222 : overcastF > 0.2 ? 156 : 194;
  const hazeG = nightF > 0.35 ? 34 : goldenF > 0.25 ? 176 : overcastF > 0.2 ? 168 : 208;
  const hazeB = nightF > 0.35 ? 58 : goldenF > 0.25 ? 138 : overcastF > 0.2 ? 182 : 220;

  if (valleyBirds) {
    for (let i = 0; i < valleyBirds.length; i++) {
      const vb = valleyBirds[i];
      if (vb.alphaMul <= 0.005) continue;

      const nightVisibility =
        vb.depth === 0
          ? lerp(1.0, 0.14, nightF)
          : vb.depth === 1
            ? lerp(1.0, 0.36, nightF)
            : lerp(1.0, 0.64, nightF);
      if (nightVisibility <= 0.04) continue;

      const wingspanPx = baseSpan * vb.baseScale * vb.scaleMul;

      let rC: number;
      let gC: number;
      let bC: number;
      let baseAlpha: number;
      if (nightF > 0.35) {
        rC = 14;
        gC = 19;
        bC = 32;
        baseAlpha = vb.depth === 2 ? 0.68 : vb.depth === 1 ? 0.52 : 0.36;
      } else if (goldenF > 0.25) {
        rC = vb.depth === 0 ? 102 : vb.depth === 1 ? 66 : 44;
        gC = vb.depth === 0 ? 84 : vb.depth === 1 ? 52 : 34;
        bC = vb.depth === 0 ? 74 : vb.depth === 1 ? 46 : 30;
        baseAlpha = vb.depth === 0 ? 0.56 : vb.depth === 1 ? 0.74 : 0.86;
      } else {
        rC = vb.depth === 0 ? 96 : vb.depth === 1 ? 62 : 38;
        gC = vb.depth === 0 ? 104 : vb.depth === 1 ? 69 : 43;
        bC = vb.depth === 0 ? 114 : vb.depth === 1 ? 78 : 50;
        baseAlpha = vb.depth === 0 ? 0.52 : vb.depth === 1 ? 0.72 : 0.85;
      }

      // Blend silhouette hue smoothly into distant horizon sky/mist tone as depth increases
      const mix = clamp01(vb.depthHazeMix * 0.86);
      const outR = Math.round(lerp(rC, hazeR, mix));
      const outG = Math.round(lerp(gC, hazeG, mix));
      const outB = Math.round(lerp(bC, hazeB, mix));

      const finalAlpha =
        baseAlpha * vb.alphaMul * nightVisibility * (1 - Math.max(rainF, snowF) * 0.28);

      drawValleyGlidingBird(
        ctx,
        drawX + vb.nx * drawW,
        drawY + vb.ny * drawH,
        wingspanPx,
        vb.headingDir,
        vb.bankAngle,
        vb.wingLift,
        `rgb(${outR}, ${outG}, ${outB})`,
        finalAlpha
      );
    }
  }

  // 2c. Exterior valley rain strictly clipped outside the cave mouth (zero snow)
  if (rainF > 0.04) {
    p.drawExteriorRain();
  }

  ctx.restore(); // END CAVE MOUTH CLIP

  // =========================================================================
  // 3. 3D CURVED PAGE TURN & ANIMATED PHOTOREALISTIC READING HANDS (ZERO PEN)
  // Rendered BEFORE unified cave grading so hands & page belong physically in the scene!
  // =========================================================================
  const handsState = p.caveHandsState;
  if (handsState) {
    if (handsState.pageTurnT >= 0 && handsState.pageTurnT <= 1) {
      drawCaveCurvedPageTurn({
        ctx,
        t: handsState.pageTurnT,
        pageSeed: handsState.pageSeed,
        drawX,
        drawY,
        drawW,
        drawH,
        kandilFlicker,
        nightF,
        overcastF,
      });
    }

    drawCaveAnimatedReadingHands({
      ctx,
      hands: handsState,
      drawX,
      drawY,
      drawW,
      drawH,
      kandilFlicker,
    });
  }

  // =========================================================================
  // 4. UNIFIED FULL-SCREEN ATMOSPHERIC COLOR GRADING (INCLUDES HANDS & BOOK!)
  // Guarantees hands never look brighter than the cave or "pasted on" in night/dusk/rain.
  // =========================================================================
  // 4a. Overcast / Rain / Snow slate cooling across entire view
  if (overcastF > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgb(${Math.round(lerp(255, 192, overcastF))}, ${Math.round(
      lerp(255, 204, overcastF)
    )}, ${Math.round(lerp(255, 218, overcastF))})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // 4b. Sunrise / Sunset warm amber balance
  if (goldenF > 0.03) {
    ctx.save();
    const gGrad = ctx.createLinearGradient(0, 0, 0, H);
    gGrad.addColorStop(0.0, `rgba(252, 168, 86, ${(0.18 * goldenF).toFixed(3)})`);
    gGrad.addColorStop(0.48, `rgba(242, 134, 62, ${(0.14 * goldenF).toFixed(3)})`);
    gGrad.addColorStop(1.0, `rgba(62, 34, 18, ${(0.12 * goldenF).toFixed(3)})`);
    ctx.fillStyle = gGrad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // 4c. Deep nocturnal transformation (makes cave interior & hands genuinely dark so kandil shines!)
  if (nightF > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    const rMul = Math.round(lerp(255, 42, nightF));
    const gMul = Math.round(lerp(255, 52, nightF));
    const bMul = Math.round(lerp(255, 84, nightF));
    ctx.fillStyle = `rgb(${rMul}, ${gMul}, ${bMul})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    ctx.save();
    const vig = ctx.createRadialGradient(
      drawX + drawW * 0.52,
      drawY + drawH * 0.34,
      Math.min(drawW, drawH) * 0.16,
      drawX + drawW * 0.5,
      drawY + drawH * 0.52,
      Math.max(drawW, drawH) * 0.72
    );
    vig.addColorStop(0.0, `rgba(8, 13, 28, ${(0.18 * nightF).toFixed(3)})`);
    vig.addColorStop(0.55, `rgba(7, 11, 22, ${(0.42 * nightF).toFixed(3)})`);
    vig.addColorStop(1.0, `rgba(4, 6, 13, ${(0.66 * nightF).toFixed(3)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // =========================================================================
  // 5. BREATHING CAVE-MOUTH DAYLIGHT & LIVE TERRACOTTA KANDIL STONE/HAND BOUNCE
  // =========================================================================
  {
    const warmSprite = getCaveWarmKandilGlowSprite();
    const nightBoost = 1 + nightF * 1.15;
    const leftHandNx = handsState ? handsState.left.nx : CAVE_LEFT_REST.nx;
    const leftHandNy = handsState ? handsState.left.ny : CAVE_LEFT_REST.ny;
    const rightHandNx = handsState ? handsState.right.nx : CAVE_RIGHT_REST.nx;
    const rightHandNy = handsState ? handsState.right.ny : CAVE_RIGHT_REST.ny;

    // 5a. Subtle breathing natural daylight streaming gently inward from the cave mouth opening
    const dayStreamStrength = clamp01((1 - nightF * 1.15) * (1 - overcastF * 0.45));
    if (dayStreamStrength > 0.03) {
      const breath = 0.84 + 0.16 * Math.sin(windTime * 0.68 + 0.4);
      const dayStreamGrad = ctx.createRadialGradient(
        drawX + drawW * 0.52,
        drawY + drawH * 0.28,
        drawH * 0.04,
        drawX + drawW * 0.52,
        drawY + drawH * 0.36,
        drawW * 0.42
      );
      const dR = Math.round(lerp(226, 255, goldenF));
      const dG = Math.round(lerp(236, 218, goldenF));
      const dB = Math.round(lerp(248, 174, goldenF));
      const dA = dayStreamStrength * breath * 0.095;
      dayStreamGrad.addColorStop(0.0, `rgba(${dR}, ${dG}, ${dB}, ${dA.toFixed(3)})`);
      dayStreamGrad.addColorStop(0.55, `rgba(${dR}, ${dG}, ${dB}, ${(dA * 0.42).toFixed(3)})`);
      dayStreamGrad.addColorStop(1.0, `rgba(${dR}, ${dG}, ${dB}, 0)`);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = dayStreamGrad;
      ctx.fillRect(drawX, drawY, drawW, drawH * 0.78);
      ctx.restore();
    }

    const audioReact = stepAudioReactivity(frameDt);
    const relaxF = audioReact.relaxFactor;
    const fireReactMul = audioReact.activeVenue === 'magara' ? audioReact.fireLightMul : 1.0;
    const fireSpreadMul =
      1 + (audioReact.activeVenue === 'magara' ? audioReact.fireSurge * 0.45 : 0);
    const reactiveKandil = kandilFlicker * fireReactMul;

    // 5a-ii. Procedural clay oil-lamp (kandil) flame & feathered warm halo on cleaned /magara-1p-bg.jpg
    // Pixel-verified wick tip on 2636x1472 cleaned photo: (nx = 0.1476, ny = 0.8125)
    {
      const reducedMotion = prefersReducedMotion();
      const wickX = drawX + 0.1476 * drawW;
      const wickY = drawY + 0.8125 * drawH;
      const calmSpeed = 1 - relaxF * 0.30;
      const kt = reducedMotion ? 0 : windTime * calmSpeed;
      const swayAmp = (reducedMotion ? 0 : 1 - relaxF * 0.38) * drawH * 0.0028;
      const tipSway =
        Math.sin(kt * 2.6 + 0.4) * swayAmp + Math.cos(kt * 5.1 + 1.7) * swayAmp * 0.42;
      const midSway = tipSway * 0.44;
      const flameBreath =
        0.93 +
        (reducedMotion ? 0 : 0.055 * Math.sin(kt * 4.3 + 0.8) + 0.03 * Math.cos(kt * 7.8 + 2.1)) *
          (1 - relaxF * 0.34);
      const flameLevelScale = clamp(fireReactMul, 0.72, 1.18) * (1 - relaxF * 0.06);
      const fh = drawH * 0.056 * flameBreath * flameLevelScale;
      const fw = drawH * 0.0092 * (0.94 + 0.06 * flameBreath);

      ctx.save();
      // 1) Broad feathered outer warm halo around the clay oil-lamp wick (edgeless screen glow)
      ctx.globalCompositeOperation = 'screen';
      const outerHaloR = 96 * imgScale * fireSpreadMul * (0.95 + 0.05 * flameBreath);
      ctx.globalAlpha = clamp01((0.36 + nightF * 0.42) * reactiveKandil);
      ctx.drawImage(
        warmSprite,
        wickX - outerHaloR,
        wickY - fh * 0.52 - outerHaloR,
        outerHaloR * 2,
        outerHaloR * 2
      );

      // 2) Tight inner amber glow & terracotta spout lip reflection right under the wick
      const spoutR = 26 * imgScale * fireSpreadMul;
      ctx.globalAlpha = clamp01((0.52 + nightF * 0.32) * reactiveKandil);
      ctx.drawImage(
        warmSprite,
        wickX - spoutR,
        wickY - fh * 0.18 - spoutR * 0.85,
        spoutR * 2,
        spoutR * 1.7
      );

      // 3) Subtle blue-violet combustion whisper at the charred cotton wick tip
      const blueR = Math.max(2.2, fw * 0.72);
      const blueGrad = ctx.createRadialGradient(wickX, wickY - fh * 0.06, 0.3, wickX, wickY - fh * 0.06, blueR);
      blueGrad.addColorStop(0.0, 'rgba(132, 168, 255, 0.48)');
      blueGrad.addColorStop(0.55, 'rgba(98, 128, 224, 0.18)');
      blueGrad.addColorStop(1.0, 'rgba(72, 98, 188, 0)');
      ctx.fillStyle = blueGrad;
      ctx.beginPath();
      ctx.ellipse(wickX, wickY - fh * 0.06, blueR * 0.9, blueR * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();

      // 4) Soft feathered outer amber-orange flame sheath (zero sharp contour)
      const sheathGrad = ctx.createLinearGradient(
        wickX,
        wickY + fh * 0.06,
        wickX + tipSway,
        wickY - fh * 1.08
      );
      sheathGrad.addColorStop(0.0, 'rgba(235, 118, 28, 0)');
      sheathGrad.addColorStop(0.16, 'rgba(255, 164, 52, 0.72)');
      sheathGrad.addColorStop(0.52, 'rgba(255, 206, 98, 0.78)');
      sheathGrad.addColorStop(0.84, 'rgba(240, 118, 24, 0.34)');
      sheathGrad.addColorStop(1.0, 'rgba(200, 62, 10, 0)');
      ctx.fillStyle = sheathGrad;
      ctx.beginPath();
      ctx.moveTo(wickX, wickY + fh * 0.04);
      ctx.bezierCurveTo(
        wickX - fw * 1.28,
        wickY - fh * 0.16,
        wickX - fw * 0.96 + midSway,
        wickY - fh * 0.64,
        wickX + tipSway,
        wickY - fh * 1.06
      );
      ctx.bezierCurveTo(
        wickX + fw * 0.96 + midSway,
        wickY - fh * 0.64,
        wickX + fw * 1.28,
        wickY - fh * 0.16,
        wickX,
        wickY + fh * 0.04
      );
      ctx.closePath();
      ctx.fill();

      // 5) Luminous honey-cream inner flame core (screen blend)
      ctx.globalCompositeOperation = 'screen';
      const coreH = fh * 0.68;
      const coreW = fw * 0.56;
      const coreGrad = ctx.createLinearGradient(
        wickX,
        wickY - fh * 0.06,
        wickX + tipSway * 0.55,
        wickY - fh * 0.06 - coreH
      );
      coreGrad.addColorStop(0.0, 'rgba(255, 244, 194, 0.25)');
      coreGrad.addColorStop(0.28, 'rgba(255, 253, 232, 0.94)');
      coreGrad.addColorStop(0.68, 'rgba(255, 224, 134, 0.72)');
      coreGrad.addColorStop(1.0, 'rgba(255, 164, 52, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.moveTo(wickX, wickY - fh * 0.05);
      ctx.bezierCurveTo(
        wickX - coreW,
        wickY - fh * 0.20,
        wickX - coreW * 0.72 + midSway * 0.6,
        wickY - fh * 0.54,
        wickX + tipSway * 0.52,
        wickY - fh * 0.08 - coreH
      );
      ctx.bezierCurveTo(
        wickX + coreW * 0.72 + midSway * 0.6,
        wickY - fh * 0.54,
        wickX + coreW,
        wickY - fh * 0.20,
        wickX,
        wickY - fh * 0.05
      );
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // 5b. Warm amber kandil firelight spill across left hand & left manuscript page (continues calmly even on pause)
    const leftGlowRx = 278 * imgScale * fireSpreadMul;
    const leftGlowRy = 202 * imgScale * fireSpreadMul;
    ctx.globalAlpha = clamp01(0.145 * reactiveKandil * nightBoost);
    ctx.drawImage(
      warmSprite,
      drawX + (leftHandNx - 0.025) * drawW - leftGlowRx,
      drawY + (leftHandNy + 0.035) * drawH - leftGlowRy,
      leftGlowRx * 2,
      leftGlowRy * 2
    );

    // 5c. Cohesive warm kandil flicker bouncing softly over the left & right cave stone walls
    const wallLeftR = 240 * imgScale * fireSpreadMul;
    ctx.globalAlpha = clamp01(0.088 * reactiveKandil * nightBoost);
    ctx.drawImage(
      warmSprite,
      drawX + drawW * 0.09 - wallLeftR,
      drawY + drawH * 0.54 - wallLeftR,
      wallLeftR * 2,
      wallLeftR * 2
    );

    const wallRightR = 220 * imgScale * fireSpreadMul;
    ctx.globalAlpha = clamp01(0.055 * reactiveKandil * nightBoost);
    ctx.drawImage(
      warmSprite,
      drawX + drawW * 0.88 - wallRightR,
      drawY + drawH * 0.58 - wallRightR,
      wallRightR * 2,
      wallRightR * 2
    );

    // 5d. Live warm amber kandil reflection dancing across the open manuscript pages & inner right hand
    const bookGlowRx = 315 * imgScale * fireSpreadMul;
    const bookGlowRy = 205 * imgScale * fireSpreadMul;
    const pageLiftBoost =
      handsState && handsState.pageTurnT >= 0
        ? 1 + 0.30 * Math.sin(clamp01(handsState.pageTurnT) * Math.PI)
        : 1;
    ctx.globalAlpha = clamp01(0.112 * reactiveKandil * nightBoost * pageLiftBoost);
    ctx.drawImage(
      warmSprite,
      drawX + lerp(0.495, rightHandNx, 0.22) * drawW - bookGlowRx,
      drawY + lerp(0.795, rightHandNy, 0.22) * drawH - bookGlowRy,
      bookGlowRx * 2,
      bookGlowRy * 2
    );

    // 5d-ii. Focused subtle firelight kiss on the right hand knuckles so both hands belong physically in the warm cave light
    const rightGlowRx = 185 * imgScale * fireSpreadMul;
    const rightGlowRy = 145 * imgScale * fireSpreadMul;
    ctx.globalAlpha = clamp01(0.072 * reactiveKandil * nightBoost);
    ctx.drawImage(
      warmSprite,
      drawX + (rightHandNx - 0.01) * drawW - rightGlowRx,
      drawY + (rightHandNy + 0.04) * drawH - rightGlowRy,
      rightGlowRx * 2,
      rightGlowRy * 2
    );

    ctx.restore();

    // 5e. Living Mağara 1P atmosphere (valley mist, progress daylight warmth, 8 sunlit dust motes,
    //     rare moth near kandil edge, audio-synced dry water droplet) — timer birds & hands 100% untouched!
    renderCave1PLivingAtmosphere({
      ctx,
      W,
      H,
      drawX,
      drawY,
      drawW,
      drawH,
      imgScale,
      dt: frameDt,
      windTime,
      nightF,
      goldenF,
      overcastF,
      sessionProgress: p.sessionProgress ?? 0,
      reducedMotion: prefersReducedMotion(),
    });
  }
}

export function renderFirstPersonCaveScene(p: FirstPersonOutdoorSanctuaryParams): void {
  // Primary 2.5D photo-backed Mağara 1st-person view (/magara-1p-bg.jpg via singleton cache)
  const bgImg = getCachedImage(MAGARA_1P_BG_URL);
  if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
    renderFirstPersonCavePhotoScene(p, bgImg);
  }
}
