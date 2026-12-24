import { ActiveRestPose } from '../types/menzil';
import { AtmospherePalette, rgbStr } from './atmosphere';
import { ProceduralAssets } from './textures';

export interface DervishDrawParams {
  ctx: CanvasRenderingContext2D;
  centerX: number;
  groundY: number;
  height: number;
  stridePhase: number;
  walkBlend: number;
  windTime: number;
  windStrength: number;
  sunX: number;
  sunY: number;
  palette: AtmospherePalette;
  assets: ProceduralAssets;
}

export interface DervishContactPoints {
  leftFootX: number;
  leftFootY: number;
  rightFootX: number;
  rightFootY: number;
  staffTipX: number;
  staffTipY: number;
}

const woolPatternCache = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();

function getCachedWoolPattern(
  ctx: CanvasRenderingContext2D,
  texture: HTMLCanvasElement
): CanvasPattern | null {
  if (woolPatternCache.has(ctx)) {
    return woolPatternCache.get(ctx) ?? null;
  }
  const pattern = ctx.createPattern(texture, 'repeat');
  woolPatternCache.set(ctx, pattern);
  return pattern;
}

/**
 * Draws a physically grounded, long backlit perspective cast shadow for the dervish
 * and his wooden staff, stretching toward the camera across the steppe earth.
 */
export function drawDervishShadow(params: DervishDrawParams): void {
  const { ctx, centerX, groundY, height: H, stridePhase, walkBlend, sunX, sunY, palette } = params;

  const dx = centerX - sunX;
  const dy = Math.max(24, groundY - sunY);
  // Low sunrise sun casts a dramatic long shadow straight toward camera; climbs higher -> softens & shortens
  const elevationFactor = Math.max(0.38, Math.min(1.85, 1.55 - palette.sunElevation * 2.5));
  const shadowLen = H * (1.15 + elevationFactor * 1.15);
  const skewX = (dx / dy) * shadowLen * 0.44;

  const sinP = Math.sin(stridePhase);
  const sway = sinP * H * 0.014 * walkBlend;
  const baseStrength = Math.min(0.86, palette.shadowAlpha * 1.15 + 0.08);
  // Natural shadow tint: deep shadowed meadow-green in daylight, warm earth-charcoal at dawn
  const sr = Math.round(7 + palette.daylightFactor * 4);
  const sg = Math.round(5 + palette.daylightFactor * 22);
  const sb = Math.round(4 + palette.daylightFactor * 4);

  ctx.save();

  // 1. Primary elongated human-proportioned cast shadow (narrower at ankles, broader at cloak/shoulders, tapered at head)
  const bodyGrad = ctx.createLinearGradient(
    centerX + sway,
    groundY,
    centerX + sway + skewX,
    groundY + shadowLen
  );
  bodyGrad.addColorStop(0.0, `rgba(${sr}, ${sg}, ${sb}, ${(baseStrength * 0.78).toFixed(3)})`);
  bodyGrad.addColorStop(0.28, `rgba(${sr}, ${sg}, ${sb}, ${(baseStrength * 0.52).toFixed(3)})`);
  bodyGrad.addColorStop(0.68, `rgba(${sr}, ${sg}, ${sb}, ${(baseStrength * 0.2).toFixed(3)})`);
  bodyGrad.addColorStop(1.0, `rgba(${sr}, ${sg}, ${sb}, 0)`);

  const ankleW = H * 0.132;
  const cloakMidW = H * (0.235 + elevationFactor * 0.055);
  const headTipW = H * (0.095 + elevationFactor * 0.03);

  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(centerX - ankleW * 0.8 + sway, groundY - H * 0.004);
  ctx.lineTo(centerX + ankleW * 0.85 + sway, groundY - H * 0.004);
  ctx.bezierCurveTo(
    centerX + skewX * 0.35 + cloakMidW * 1.02,
    groundY + shadowLen * 0.32,
    centerX + skewX * 0.78 + cloakMidW * 0.88,
    groundY + shadowLen * 0.74,
    centerX + skewX + headTipW * 0.5,
    groundY + shadowLen
  );
  ctx.quadraticCurveTo(
    centerX + skewX,
    groundY + shadowLen + H * 0.045,
    centerX + skewX - headTipW * 0.5,
    groundY + shadowLen
  );
  ctx.bezierCurveTo(
    centerX + skewX * 0.78 - cloakMidW * 0.88,
    groundY + shadowLen * 0.74,
    centerX + skewX * 0.35 - cloakMidW * 1.02,
    groundY + shadowLen * 0.32,
    centerX - ankleW * 0.8 + sway,
    groundY - H * 0.004
  );
  ctx.closePath();
  ctx.fill();

  // 2. Soft feathered penumbra bloom around the main shadow so edges sit naturally in lush meadow grass
  const penumbraGrad = ctx.createLinearGradient(
    centerX + sway,
    groundY,
    centerX + sway + skewX * 1.06,
    groundY + shadowLen * 1.08
  );
  penumbraGrad.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, ${(baseStrength * 0.28).toFixed(3)})`);
  penumbraGrad.addColorStop(0.55, `rgba(${sr}, ${sg}, ${sb}, ${(baseStrength * 0.12).toFixed(3)})`);
  penumbraGrad.addColorStop(1, `rgba(${sr}, ${sg}, ${sb}, 0)`);
  ctx.fillStyle = penumbraGrad;
  ctx.beginPath();
  ctx.moveTo(centerX - ankleW * 1.2 + sway, groundY);
  ctx.lineTo(centerX + ankleW * 1.25 + sway, groundY);
  ctx.lineTo(centerX + skewX * 1.05 + cloakMidW * 1.32, groundY + shadowLen * 1.06);
  ctx.lineTo(centerX + skewX * 1.05 - cloakMidW * 1.32, groundY + shadowLen * 1.06);
  ctx.closePath();
  ctx.fill();

  // 3. Dedicated slender cast shadow of the wooden staff (asa) extending alongside right flank
  const staffForward = Math.cos(stridePhase - 0.55) * walkBlend;
  const staffGroundX = centerX + H * (0.168 + staffForward * 0.016) + sway * 0.5;
  const staffShadowLen = shadowLen * 0.94;
  const staffGrad = ctx.createLinearGradient(
    staffGroundX,
    groundY,
    staffGroundX + skewX * 1.06 + H * 0.04,
    groundY + staffShadowLen
  );
  staffGrad.addColorStop(0, `rgba(6, 4, 3, ${(baseStrength * 0.65).toFixed(3)})`);
  staffGrad.addColorStop(0.5, `rgba(8, 6, 4, ${(baseStrength * 0.25).toFixed(3)})`);
  staffGrad.addColorStop(1, 'rgba(8, 6, 4, 0)');
  ctx.strokeStyle = staffGrad;
  ctx.lineWidth = Math.max(2, H * 0.018);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(staffGroundX, groundY + H * 0.004);
  ctx.lineTo(staffGroundX + skewX * 1.05 + H * 0.045, groundY + staffShadowLen);
  ctx.stroke();

  // 4. Crisp ambient occlusion pools directly beneath each foot & staff contact point
  const drawFootAO = (fx: number, lift: number) => {
    const aoAlpha = (0.58 + baseStrength * 0.26) * (1 - lift * 0.45);
    const rx = H * (0.044 + lift * 0.018);
    const ry = H * 0.014;
    const g = ctx.createRadialGradient(fx, groundY + H * 0.004, 1, fx, groundY + H * 0.004, rx);
    g.addColorStop(0, `rgba(4, 3, 2, ${aoAlpha.toFixed(3)})`);
    g.addColorStop(1, 'rgba(4, 3, 2, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(fx, groundY + H * 0.004, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  };

  drawFootAO(centerX - H * 0.048 + sway * 0.35, Math.max(0, sinP) * walkBlend);
  drawFootAO(centerX + H * 0.046 + sway * 0.35, Math.max(0, -sinP) * walkBlend);

  // Staff tip tiny contact occlusion
  const staffAO = ctx.createRadialGradient(staffGroundX, groundY + H * 0.005, 0.5, staffGroundX, groundY + H * 0.005, H * 0.024);
  staffAO.addColorStop(0, `rgba(4, 3, 2, ${(0.5 * baseStrength).toFixed(3)})`);
  staffAO.addColorStop(1, 'rgba(4, 3, 2, 0)');
  ctx.fillStyle = staffAO;
  ctx.beginPath();
  ctx.ellipse(staffGroundX, groundY + H * 0.005, H * 0.024, H * 0.009, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Renders the anatomically proportioned back-view dervish silhouette with natural
 * shoulder/neck slope, sculpted heavy wool aba/cübbe drapery folds, restrained
 * under-hem shin/boot gait, woven Anatolian heybe, white sarık & taylesan,
 * hand-gripped forked wooden asa, and directional contre-jour rim lighting.
 */
export function drawDervish(params: DervishDrawParams): DervishContactPoints {
  const {
    ctx,
    centerX,
    groundY,
    height: H,
    stridePhase,
    walkBlend,
    windTime,
    windStrength,
    sunX,
    sunY,
    palette,
    assets,
  } = params;

  // --- Restrained, Dignified Biomechanics ---
  const sinP = Math.sin(stridePhase);
  const cosP = Math.cos(stridePhase);
  const absCosP = Math.abs(cosP);

  const weightSway = sinP * H * 0.0135 * walkBlend;
  const breath = Math.sin(windTime * 1.1) * H * 0.0022;
  const verticalBob = (1 - absCosP) * H * 0.0145 * walkBlend;
  const idleLean = (1 - walkBlend) * H * 0.0065;
  const shoulderTilt = -sinP * 0.024 * walkBlend + (1 - walkBlend) * 0.011;
  const headCounterTilt = -shoulderTilt * 0.65;

  const sunDirX = Math.max(-1, Math.min(1, (sunX - centerX) / Math.max(80, H * 1.1)));
  const rimIntensity = palette.rimIntensity;

  // Atmospheric black-level lift for cinema realism
  const liftMix = palette.silhouetteLiftAlpha;
  const baseR = Math.round(21 * (1 - liftMix) + palette.silhouetteLift[0] * liftMix);
  const baseG = Math.round(16 * (1 - liftMix) + palette.silhouetteLift[1] * liftMix);
  const baseB = Math.round(13 * (1 - liftMix) + palette.silhouetteLift[2] * liftMix);
  const cloakDark = `rgb(${baseR},${baseG},${baseB})`;
  const cloakMid = `rgb(${Math.min(255, baseR + 19)},${Math.min(255, baseG + 15)},${Math.min(255, baseB + 11)})`;
  const cloakDeep = `rgb(${Math.max(0, baseR - 9)},${Math.max(0, baseG - 7)},${Math.max(0, baseB - 6)})`;
  const innerTunicShade = `rgb(${Math.min(255, baseR + 28)},${Math.min(255, baseG + 23)},${Math.min(255, baseB + 18)})`;

  // Measured, anatomically subtle under-hem foot kinematics
  const leftSwing = Math.max(0, sinP) * walkBlend;
  const rightSwing = Math.max(0, -sinP) * walkBlend;
  // Smooth toe-off heel lift curve (only peaks briefly during mid-push-off)
  const leftHeelLift = Math.pow(leftSwing, 1.25);
  const rightHeelLift = Math.pow(rightSwing, 1.25);

  const leftFootX = centerX - H * 0.048 + weightSway * 0.35;
  const leftFootY = groundY - leftHeelLift * H * 0.022;
  const rightFootX = centerX + H * 0.046 + weightSway * 0.35;
  const rightFootY = groundY - rightHeelLift * H * 0.022;

  // Torso & Shoulder landmarks (refined human 7.5-head natural ratio)
  const bodyCenterX = centerX + weightSway + idleLean * 0.45;
  const neckBaseY = groundY - H * 0.835 - verticalBob + breath;
  const shoulderY = groundY - H * 0.788 - verticalBob + breath;
  const shoulderHalfW = H * 0.132;
  const waistY = groundY - H * 0.545 - verticalBob * 0.75 + breath * 0.6;
  const hemYBase = groundY - H * 0.046 - verticalBob * 0.25;

  const leftShoulderX = bodyCenterX - shoulderHalfW;
  const leftShoulderY = shoulderY - Math.sin(shoulderTilt) * shoulderHalfW;
  const rightShoulderX = bodyCenterX + shoulderHalfW;
  const rightShoulderY = shoulderY + Math.sin(shoulderTilt) * shoulderHalfW;

  // Staff (Asa) & Right Hand Kinematics
  const staffSwing = Math.max(0, Math.sin(stridePhase - 0.55)) * walkBlend;
  const staffForwardReach = Math.cos(stridePhase - 0.55) * walkBlend;
  const staffTipX =
    centerX +
    H * (0.168 + (idleLean / H) * 0.7 + staffForwardReach * 0.015) +
    weightSway * 0.45;
  const staffTipY = groundY + H * 0.005 - staffSwing * H * 0.036;

  const rightElbowX = rightShoulderX + H * 0.032;
  const rightElbowY = shoulderY + H * 0.155;
  const rightHandX =
    centerX +
    H * (0.158 + staffForwardReach * 0.013) +
    weightSway +
    idleLean * 0.65;
  const rightHandY =
    groundY - H * (0.515 - staffSwing * 0.022) - verticalBob + breath;

  const staffAngle = Math.atan2(rightHandY - staffTipY, rightHandX - staffTipX);
  const staffTotalLen = H * 0.89;
  const staffTopX = staffTipX + Math.cos(staffAngle) * staffTotalLen;
  const staffTopY = staffTipY + Math.sin(staffAngle) * staffTotalLen;

  // Left Arm & Hanging Sleeve (natural anatomical upper-arm & forearm pendulum)
  const leftArmSwing = -sinP * H * 0.013 * walkBlend;
  const leftElbowX = leftShoulderX - H * 0.026 + leftArmSwing * 0.35;
  const leftElbowY = leftShoulderY + H * 0.165;
  const leftCuffX = leftShoulderX - H * 0.032 + leftArmSwing;
  const leftCuffY = leftShoulderY + H * 0.315;

  ctx.save();

  // =========================================================================
  // 1. MEASURED UNDER-HEM ANKLES, INNER TUNIC SHADOW & LEATHER BOOTS
  // =========================================================================
  // Subtle inner robe/şalvar recess visible only in the tiny shadow gap at ankle level
  ctx.fillStyle = innerTunicShade;
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.moveTo(bodyCenterX - H * 0.078, hemYBase - H * 0.04);
  ctx.lineTo(bodyCenterX + H * 0.078, hemYBase - H * 0.04);
  ctx.lineTo(bodyCenterX + H * 0.068, groundY - H * 0.016);
  ctx.lineTo(bodyCenterX - H * 0.068, groundY - H * 0.016);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  const drawAnatomicalBoot = (bx: number, by: number, heelLift: number, isLeft: boolean) => {
    ctx.save();
    ctx.translate(bx, by);

    // Lower gathered şalvar ankle cuff peeking barely above boot
    ctx.fillStyle = cloakDark;
    ctx.beginPath();
    ctx.ellipse(0, -H * 0.036, H * 0.026, H * 0.02, 0, 0, Math.PI * 2);
    ctx.fill();

    // Anatomical leather boot heel (çarık/mes): subtle & grounded when planted, tilted oval sole on rear push-off
    const tilt = (isLeft ? -0.06 : 0.06) * (1 + heelLift * 1.15);
    ctx.rotate(tilt);

    const soleH = H * (0.015 + heelLift * 0.014);
    const soleW = H * (0.023 + heelLift * 0.003);

    ctx.fillStyle = cloakDeep;
    ctx.beginPath();
    ctx.ellipse(0, -soleH * 0.82, soleW, soleH, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle sunlit dusty sole contour when trailing heel lifts slightly
    if (heelLift > 0.18) {
      ctx.strokeStyle = rgbStr(palette.rimLight, heelLift * rimIntensity * 0.34);
      ctx.lineWidth = Math.max(0.8, H * 0.0042);
      ctx.beginPath();
      ctx.arc(0, -soleH * 0.65, soleW * 0.85, Math.PI * 0.18, Math.PI * 0.82);
      ctx.stroke();
    }

    ctx.restore();
  };

  drawAnatomicalBoot(leftFootX, leftFootY, leftHeelLift, true);
  drawAnatomicalBoot(rightFootX, rightFootY, rightHeelLift, false);

  // =========================================================================
  // 2. LOWER WOODEN STAFF SHAFT (below hand) & UPPER FORKED SHAFT
  // =========================================================================
  const midStaffX = (staffTipX + staffTopX) * 0.5 + H * 0.0055;
  const midStaffY = (staffTipY + staffTopY) * 0.5;
  const staffPointAt = (t: number) => {
    const mt = 1 - t;
    return {
      x: mt * mt * staffTipX + 2 * mt * t * midStaffX + t * t * staffTopX,
      y: mt * mt * staffTipY + 2 * mt * t * midStaffY + t * t * staffTopY,
    };
  };

  const drawOrganicStaff = () => {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const baseW = Math.max(2.0, H * 0.0135);

    // Draw slightly tapered natural aged hardwood staff with rich bark tone & wood-grain highlight
    const woodBase = `rgb(${Math.min(255, baseR + 26)},${Math.min(255, baseG + 14)},${Math.min(255, baseB + 6)})`;
    const woodHighlight = `rgba(${Math.min(255, baseR + 68)},${Math.min(255, baseG + 46)},${Math.min(255, baseB + 26)},0.58)`;
    const segs: [number, number, number][] = [
      [0.0, 0.38, baseW * 0.82],
      [0.36, 0.72, baseW * 1.05],
      [0.7, 1.0, baseW * 0.88],
    ];
    for (const [t0, t1, w] of segs) {
      const p0 = staffPointAt(t0);
      const pm = staffPointAt((t0 + t1) * 0.5);
      const p1 = staffPointAt(t1);
      ctx.strokeStyle = woodBase;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(pm.x, pm.y, p1.x, p1.y);
      ctx.stroke();
    }

    // Fine warm wood grain streak along center shaft
    ctx.strokeStyle = woodHighlight;
    ctx.lineWidth = Math.max(0.7, baseW * 0.24);
    ctx.beginPath();
    ctx.moveTo(staffTipX + baseW * 0.1, staffTipY - H * 0.04);
    ctx.quadraticCurveTo(midStaffX + baseW * 0.12, midStaffY, staffTopX + baseW * 0.08, staffTopY + H * 0.02);
    ctx.stroke();

    // Natural upper branch fork / prong (authentic detail from reference photos)
    const forkBase = staffPointAt(0.865);
    const forkTipX = forkBase.x + H * 0.034;
    const forkTipY = forkBase.y - H * 0.044;
    ctx.strokeStyle = woodBase;
    ctx.lineWidth = baseW * 0.68;
    ctx.beginPath();
    ctx.moveTo(forkBase.x, forkBase.y);
    ctx.quadraticCurveTo(forkBase.x + H * 0.02, forkBase.y - H * 0.012, forkTipX, forkTipY);
    ctx.stroke();

    // Subtle wooden knot bumps along natural gnarled staff
    for (const kt of [0.28, 0.68]) {
      const kp = staffPointAt(kt);
      ctx.fillStyle = cloakDeep;
      ctx.beginPath();
      ctx.arc(kp.x + H * 0.002, kp.y, baseW * 0.56, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp golden rim highlight along the sun-facing edge of the wooden staff
    const rimOff = sunDirX < 0 ? -baseW * 0.34 : baseW * 0.34;
    ctx.strokeStyle = rgbStr(palette.rimLight, rimIntensity * 0.78);
    ctx.lineWidth = Math.max(0.85, baseW * 0.27);
    ctx.beginPath();
    ctx.moveTo(staffTipX + rimOff, staffTipY - H * 0.018);
    ctx.quadraticCurveTo(midStaffX + rimOff, midStaffY, staffTopX + rimOff, staffTopY);
    ctx.stroke();

    ctx.strokeStyle = rgbStr(palette.rimLight, rimIntensity * 0.6);
    ctx.lineWidth = Math.max(0.75, baseW * 0.22);
    ctx.beginPath();
    ctx.moveTo(forkBase.x, forkBase.y - 1);
    ctx.quadraticCurveTo(forkBase.x + H * 0.019, forkBase.y - H * 0.014, forkTipX, forkTipY);
    ctx.stroke();

    ctx.restore();
  };

  drawOrganicStaff();

  // =========================================================================
  // 3. ANATOMICAL HEAVY WOOL ABA / CÜBBE WITH SCULPTED DRAPERY FOLDS
  // =========================================================================
  const hemNodes: { x: number; y: number }[] = [];
  const hemCount = 11;
  const hemHalfW = H * 0.182;

  for (let i = 0; i < hemCount; i++) {
    const u = i / (hemCount - 1);
    const norm = u * 2 - 1;

    // Traveling multi-harmonic heavy wool cloth waves in steppe wind
    const wave1 =
      Math.sin(windTime * (1.75 + windStrength * 0.72) - u * 4.4) * H * 0.009 * windStrength;
    const wave2 =
      Math.cos(windTime * (2.65 + windStrength * 0.48) - u * 7.2) * H * 0.0038 * windStrength;

    // Measured leg-driven cloak billow (subtle, never cartoonish!)
    const legPushLeft = leftSwing * Math.max(0, -norm) * H * 0.014;
    const legPushRight = rightSwing * Math.max(0, norm) * H * 0.014;

    // Subtle hem arch parting gently over the lifted trailing boot
    const bootArch =
      leftHeelLift * Math.exp(-Math.pow((u - 0.35) * 5.8, 2)) * H * 0.019 +
      rightHeelLift * Math.exp(-Math.pow((u - 0.65) * 5.8, 2)) * H * 0.019;

    const windDriftX =
      (0.32 + windStrength * 0.55) * H * 0.011 * (0.5 + 0.5 * Math.sin(windTime * 1.35));

    const x =
      bodyCenterX +
      norm * hemHalfW +
      wave1 * 0.55 +
      windDriftX -
      legPushLeft * 0.5 +
      legPushRight * 0.5;
    const y = hemYBase + Math.abs(norm) * H * 0.007 - bootArch + wave2;
    hemNodes.push({ x, y });
  }

  // Sculpted anatomical cloak silhouette (natural trapezius slope, distinct sleeves, subtle waist taper)
  const buildCloakPath = () => {
    ctx.beginPath();
    // Back of collar / trapezius curve
    ctx.moveTo(bodyCenterX - H * 0.048, neckBaseY);
    // Natural anatomical left trapezius-to-deltoid slope
    ctx.bezierCurveTo(
      bodyCenterX - H * 0.088,
      neckBaseY + H * 0.016,
      leftShoulderX + H * 0.012,
      leftShoulderY - H * 0.006,
      leftShoulderX - H * 0.014,
      leftShoulderY + H * 0.042
    );
    // Left draped upper arm & heavy hanging sleeve
    ctx.bezierCurveTo(
      leftElbowX - H * 0.018,
      leftElbowY - H * 0.045,
      leftCuffX - H * 0.02,
      leftCuffY - H * 0.048,
      leftCuffX,
      leftCuffY
    );
    // Natural heavy sleeve cuff tucking gracefully into left flank waist
    ctx.quadraticCurveTo(
      leftCuffX + H * 0.026,
      leftCuffY + H * 0.016,
      bodyCenterX - H * 0.126,
      waistY + H * 0.075
    );
    // Flowing left skirt line flaring gracefully down to ankles
    ctx.bezierCurveTo(
      bodyCenterX - H * 0.148,
      waistY + H * 0.22,
      hemNodes[0].x - H * 0.01,
      hemNodes[0].y - H * 0.13,
      hemNodes[0].x,
      hemNodes[0].y
    );

    // Undulating heavy wool hem
    for (let i = 0; i < hemNodes.length - 1; i++) {
      const curr = hemNodes[i];
      const next = hemNodes[i + 1];
      ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
    }
    const lastHem = hemNodes[hemNodes.length - 1];
    ctx.lineTo(lastHem.x, lastHem.y);

    // Flowing right skirt edge rising to waist
    ctx.bezierCurveTo(
      lastHem.x - H * 0.008,
      lastHem.y - H * 0.14,
      bodyCenterX + H * 0.142,
      waistY + H * 0.2,
      bodyCenterX + H * 0.128,
      waistY + H * 0.065
    );

    // Right arm sleeve curving naturally from elbow to staff-holding cuff
    ctx.quadraticCurveTo(
      rightHandX + H * 0.022,
      rightHandY + H * 0.036,
      rightHandX + H * 0.016,
      rightHandY - H * 0.018
    );
    ctx.bezierCurveTo(
      rightElbowX + H * 0.028,
      rightElbowY + H * 0.04,
      rightShoulderX + H * 0.026,
      rightShoulderY + H * 0.085,
      rightShoulderX + H * 0.014,
      rightShoulderY + H * 0.038
    );

    // Right deltoid-to-trapezius slope back to collar
    ctx.bezierCurveTo(
      rightShoulderX - H * 0.01,
      rightShoulderY - H * 0.006,
      bodyCenterX + H * 0.088,
      neckBaseY + H * 0.016,
      bodyCenterX + H * 0.048,
      neckBaseY
    );
    ctx.closePath();
  };

  // Cloak directional wool shading
  const cloakGrad = ctx.createLinearGradient(
    bodyCenterX - hemHalfW,
    shoulderY,
    bodyCenterX + hemHalfW,
    hemYBase
  );
  if (sunDirX <= 0) {
    cloakGrad.addColorStop(0, cloakMid);
    cloakGrad.addColorStop(0.24, cloakDark);
    cloakGrad.addColorStop(0.75, cloakDeep);
    cloakGrad.addColorStop(1, cloakDark);
  } else {
    cloakGrad.addColorStop(0, cloakDark);
    cloakGrad.addColorStop(0.28, cloakDeep);
    cloakGrad.addColorStop(0.76, cloakDark);
    cloakGrad.addColorStop(1, cloakMid);
  }

  buildCloakPath();
  ctx.fillStyle = cloakGrad;
  ctx.fill();

  // Interior sculpted drapery folds, shoulder-blade contour & backlit light-wrap
  ctx.save();
  buildCloakPath();
  ctx.clip();

  // Subtle anatomical sleeve-seam shadow separating left hanging sleeve from main cloak torso
  ctx.strokeStyle = 'rgba(5, 3, 2, 0.42)';
  ctx.lineWidth = Math.max(1.2, H * 0.008);
  ctx.beginPath();
  ctx.moveTo(leftShoulderX + H * 0.014, leftShoulderY + H * 0.07);
  ctx.quadraticCurveTo(
    bodyCenterX - H * 0.118,
    waistY - H * 0.02,
    bodyCenterX - H * 0.125,
    waistY + H * 0.075
  );
  ctx.stroke();

  // Sculpted catenary heavy wool vertical pleats flowing from upper back to swaying hem
  const folds = [
    { topX: -0.092, botIdx: 1, depth: 0.34, width: 0.026 },
    { topX: -0.048, botIdx: 3, depth: 0.42, width: 0.032 },
    { topX: 0.008, botIdx: 5, depth: 0.36, width: 0.03 },
    { topX: 0.062, botIdx: 7, depth: 0.38, width: 0.028 },
    { topX: 0.105, botIdx: 9, depth: 0.3, width: 0.024 },
  ];

  for (let i = 0; i < folds.length; i++) {
    const f = folds[i];
    const targetNode = hemNodes[f.botIdx];
    const topX = bodyCenterX + f.topX * H;
    const topY = shoulderY + H * 0.12;
    const ctrlX = (topX + targetNode.x) * 0.5 + Math.sin(windTime * 1.45 + i * 1.2) * H * 0.007 * windStrength;
    const ctrlY = (topY + targetNode.y) * 0.54;
    const fw = f.width * H;

    const foldGrad = ctx.createLinearGradient(targetNode.x - fw, 0, targetNode.x + fw, 0);
    foldGrad.addColorStop(0, 'rgba(0,0,0,0)');
    foldGrad.addColorStop(0.38, `rgba(4, 2, 1, ${(f.depth * 1.16).toFixed(3)})`);
    foldGrad.addColorStop(
      0.7,
      `rgba(${palette.silhouetteLift[0]}, ${palette.silhouetteLift[1]}, ${palette.silhouetteLift[2]}, ${(0.11 + rimIntensity * 0.095).toFixed(3)})`
    );
    foldGrad.addColorStop(
      0.86,
      rgbStr(palette.rimLight, rimIntensity * 0.14)
    );
    foldGrad.addColorStop(1, 'rgba(0,0,0,0)');

    ctx.fillStyle = foldGrad;
    ctx.beginPath();
    ctx.moveTo(topX - fw * 0.42, topY);
    ctx.lineTo(topX + fw * 0.42, topY);
    ctx.quadraticCurveTo(ctrlX + fw * 0.72, ctrlY, targetNode.x + fw, targetNode.y + H * 0.015);
    ctx.lineTo(targetNode.x - fw, targetNode.y + H * 0.015);
    ctx.quadraticCurveTo(ctrlX - fw * 0.72, ctrlY, topX - fw * 0.42, topY);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle cached coarse hand-loomed wool weave overlay inside cloak silhouette
  const woolPat = getCachedWoolPattern(ctx, assets.woolFabricTexture);
  if (woolPat) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.26;
    ctx.translate(bodyCenterX, shoulderY);
    ctx.fillStyle = woolPat;
    ctx.fillRect(-H * 0.35, -H * 0.1, H * 0.7, H * 0.95);
    ctx.restore();
  }

  // Subtle anatomical shoulder-blade / upper-back sculpted shading reacting to stride sway
  const scapulaGrad = ctx.createRadialGradient(
    bodyCenterX + sinP * H * 0.018 * walkBlend,
    shoulderY + H * 0.09,
    H * 0.015,
    bodyCenterX,
    shoulderY + H * 0.11,
    H * 0.15
  );
  scapulaGrad.addColorStop(0, `rgba(${Math.min(255, baseR + 34)},${Math.min(255, baseG + 28)},${Math.min(255, baseB + 22)},0.22)`);
  scapulaGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = scapulaGrad;
  ctx.fillRect(bodyCenterX - H * 0.2, shoulderY - H * 0.04, H * 0.4, H * 0.3);

  // Subtle horizontal hem weight crease near bottom of heavy wool aba
  const hemShade = ctx.createLinearGradient(0, hemYBase - H * 0.08, 0, hemYBase + H * 0.02);
  hemShade.addColorStop(0, 'rgba(0,0,0,0)');
  hemShade.addColorStop(0.75, 'rgba(6, 4, 2, 0.25)');
  hemShade.addColorStop(1, rgbStr(palette.rimLight, rimIntensity * 0.16));
  ctx.fillStyle = hemShade;
  ctx.fillRect(bodyCenterX - H * 0.25, hemYBase - H * 0.08, H * 0.5, H * 0.11);

  // Optical contre-jour light-wrap bleeding warmly onto the sun-facing flank
  const wrapSideX = sunDirX <= 0 ? bodyCenterX - hemHalfW : bodyCenterX + hemHalfW;
  const wrapGrad = ctx.createRadialGradient(
    sunX,
    sunY,
    H * 0.04,
    wrapSideX,
    shoulderY + H * 0.32,
    H * 0.44
  );
  wrapGrad.addColorStop(0, rgbStr(palette.rimLight, rimIntensity * palette.halationStrength * 0.38));
  wrapGrad.addColorStop(0.55, rgbStr(palette.sunHaloInner, rimIntensity * palette.halationStrength * 0.15));
  wrapGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = wrapGrad;
  ctx.fillRect(bodyCenterX - H * 0.36, shoulderY - H * 0.1, H * 0.72, H * 0.92);

  ctx.restore();

  // Right hand wrapping naturally around the staff shaft so staff & grip interlock convincingly
  ctx.save();
  ctx.fillStyle = cloakDeep;
  ctx.beginPath();
  ctx.ellipse(rightHandX + H * 0.004, rightHandY + H * 0.002, H * 0.017, H * 0.015, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgbStr(palette.rimLight, rimIntensity * 0.48);
  ctx.lineWidth = Math.max(0.8, H * 0.0042);
  ctx.beginPath();
  ctx.arc(rightHandX + H * 0.004, rightHandY + H * 0.002, H * 0.016, -Math.PI * 0.65, Math.PI * 0.3);
  ctx.stroke();
  ctx.restore();

  // =========================================================================
  // 4. DIAGONAL WOVEN HEYBE / SECCADE (ACROSS BACK — RIGHT SHOULDER TO LEFT WAIST)
  // =========================================================================
  // Woven shoulder strap hugging right trapezius down to heybe top corner
  ctx.save();
  ctx.strokeStyle = `rgba(${Math.round(132 + rimIntensity * 46)},${Math.round(112 + rimIntensity * 38)},${Math.round(88 + rimIntensity * 28)},0.85)`;
  ctx.lineWidth = Math.max(2.2, H * 0.017);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(rightShoulderX - H * 0.048, rightShoulderY - H * 0.004);
  ctx.quadraticCurveTo(
    rightShoulderX - H * 0.018,
    rightShoulderY + H * 0.042,
    bodyCenterX + H * 0.075,
    shoulderY + H * 0.095
  );
  ctx.stroke();
  ctx.restore();

  ctx.save();
  const heybePivotX = bodyCenterX + H * 0.04;
  const heybePivotY = shoulderY + H * 0.178;
  const heybeW = H * 0.168;
  const heybeH = H * 0.265;
  const heybeAngle = 0.56 + shoulderTilt * 1.15 + Math.sin(windTime * 1.85) * 0.011 * windStrength;

  ctx.translate(heybePivotX, heybePivotY);
  ctx.rotate(heybeAngle);

  // Soft cloth shadow onto cloak back
  ctx.fillStyle = 'rgba(8, 5, 3, 0.38)';
  ctx.beginPath();
  ctx.roundRect(-heybeW * 0.47, -heybeH * 0.48 + H * 0.01, heybeW * 0.98, heybeH * 0.98, H * 0.016);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-heybeW * 0.48, -heybeH * 0.48);
  ctx.quadraticCurveTo(0, -heybeH * 0.52, heybeW * 0.48, -heybeH * 0.46);
  ctx.quadraticCurveTo(heybeW * 0.53, 0, heybeW * 0.45, heybeH * 0.48);
  ctx.quadraticCurveTo(0, heybeH * 0.52, -heybeW * 0.47, heybeH * 0.46);
  ctx.quadraticCurveTo(-heybeW * 0.52, 0, -heybeW * 0.48, -heybeH * 0.48);
  ctx.closePath();

  ctx.save();
  ctx.clip();
  ctx.drawImage(assets.heybeCanvas, -heybeW * 0.52, -heybeH * 0.52, heybeW * 1.04, heybeH * 1.04);

  const heybeDarkness = Math.max(0.26, 0.66 - palette.rimIntensity * 0.34);
  const heybeShade = ctx.createLinearGradient(-heybeW * 0.5, -heybeH * 0.5, heybeW * 0.5, heybeH * 0.5);
  heybeShade.addColorStop(0, `rgba(22, 16, 12, ${(heybeDarkness * 0.72).toFixed(3)})`);
  heybeShade.addColorStop(0.55, `rgba(34, 24, 16, ${(heybeDarkness * 0.85).toFixed(3)})`);
  heybeShade.addColorStop(1, `rgba(18, 12, 8, ${(heybeDarkness * 1.05).toFixed(3)})`);
  ctx.fillStyle = heybeShade;
  ctx.fillRect(-heybeW * 0.6, -heybeH * 0.6, heybeW * 1.2, heybeH * 1.2);

  ctx.globalCompositeOperation = 'screen';
  const woolGlow = ctx.createLinearGradient(-heybeW * 0.5, 0, heybeW * 0.5, 0);
  woolGlow.addColorStop(0, rgbStr(palette.rimLight, rimIntensity * 0.16));
  woolGlow.addColorStop(0.45, 'rgba(0,0,0,0)');
  woolGlow.addColorStop(1, rgbStr(palette.rimLight, rimIntensity * 0.24));
  ctx.fillStyle = woolGlow;
  ctx.fillRect(-heybeW * 0.6, -heybeH * 0.6, heybeW * 1.2, heybeH * 1.2);
  ctx.restore();

  // Delicate woven fringe tassels
  ctx.strokeStyle = `rgba(182, 158, 126, ${(0.3 + rimIntensity * 0.22).toFixed(2)})`;
  ctx.lineWidth = Math.max(0.7, H * 0.003);
  for (let f = -4; f <= 4; f++) {
    const fx = (f / 4.5) * heybeW * 0.44;
    const flutter = Math.sin(windTime * 3.1 + f) * H * 0.004 * windStrength;
    ctx.beginPath();
    ctx.moveTo(fx, heybeH * 0.47);
    ctx.lineTo(fx + flutter, heybeH * 0.53);
    ctx.stroke();
  }

  ctx.strokeStyle = rgbStr(palette.rimLight, rimIntensity * 0.62);
  ctx.lineWidth = Math.max(1.0, H * 0.0058);
  ctx.beginPath();
  ctx.moveTo(-heybeW * 0.45, -heybeH * 0.47);
  ctx.quadraticCurveTo(0, -heybeH * 0.51, heybeW * 0.46, -heybeH * 0.45);
  ctx.quadraticCurveTo(heybeW * 0.51, -heybeH * 0.15, heybeW * 0.48, heybeH * 0.24);
  ctx.stroke();

  ctx.restore();

  // =========================================================================
  // 5. WHITE SARIK (TURBAN) & TAYLESAN (NATURAL HEAD PROPORTIONS)
  // =========================================================================
  const headCenterX = bodyCenterX + headCounterTilt * H * 0.11;
  const headCenterY = neckBaseY - H * 0.068;
  const sarikRx = H * 0.052;
  const sarikRy = H * 0.064;

  ctx.save();
  ctx.translate(headCenterX, headCenterY);
  ctx.rotate(headCounterTilt);

  // Subtle shadowed nape connecting head naturally to collar
  ctx.fillStyle = cloakDeep;
  ctx.fillRect(-sarikRx * 0.46, sarikRy * 0.42, sarikRx * 0.92, sarikRy * 0.52);

  // Taylesan hanging softly over left nape/shoulder
  const taylesanSway = Math.sin(windTime * (2.2 + windStrength * 0.6)) * H * 0.0085 * windStrength;
  const taylesanBounce = walkBlend * Math.sin(stridePhase * 2 - 0.5) * H * 0.0035;

  const ivoryR = Math.round(146 + rimIntensity * 88);
  const ivoryG = Math.round(134 + rimIntensity * 78);
  const ivoryB = Math.round(118 + rimIntensity * 58);

  const taylesanGrad = ctx.createLinearGradient(-sarikRx * 1.4, 0, 0, sarikRy * 1.5);
  taylesanGrad.addColorStop(0, `rgb(${ivoryR}, ${ivoryG}, ${ivoryB})`);
  taylesanGrad.addColorStop(0.65, `rgb(${Math.round(ivoryR * 0.78)}, ${Math.round(ivoryG * 0.74)}, ${Math.round(ivoryB * 0.68)})`);
  taylesanGrad.addColorStop(1, `rgb(${Math.round(ivoryR * 0.62)}, ${Math.round(ivoryG * 0.58)}, ${Math.round(ivoryB * 0.52)})`);

  ctx.fillStyle = taylesanGrad;
  ctx.beginPath();
  ctx.moveTo(-sarikRx * 0.48, sarikRy * 0.45);
  ctx.quadraticCurveTo(
    -sarikRx * 1.28 + taylesanSway * 0.4,
    sarikRy * 0.78,
    -sarikRx * 1.56 + taylesanSway,
    sarikRy * 1.24 + taylesanBounce
  );
  ctx.quadraticCurveTo(
    -sarikRx * 1.14 + taylesanSway * 0.85,
    sarikRy * 1.46 + taylesanBounce,
    -sarikRx * 0.72 + taylesanSway * 0.4,
    sarikRy * 1.26 + taylesanBounce
  );
  ctx.quadraticCurveTo(-sarikRx * 0.36, sarikRy * 0.96, -sarikRx * 0.14, sarikRy * 0.62);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = rgbStr(palette.rimLight, rimIntensity * 0.68);
  ctx.lineWidth = Math.max(0.85, H * 0.0046);
  ctx.beginPath();
  ctx.moveTo(-sarikRx * 0.55, sarikRy * 0.48);
  ctx.quadraticCurveTo(
    -sarikRx * 1.28 + taylesanSway * 0.4,
    sarikRy * 0.78,
    -sarikRx * 1.53 + taylesanSway,
    sarikRy * 1.22 + taylesanBounce
  );
  ctx.stroke();

  // Wrapped white sarık
  const sarikGrad = ctx.createRadialGradient(
    sunDirX * sarikRx * 0.75,
    -sarikRy * 0.35,
    sarikRx * 0.15,
    0,
    0,
    sarikRy * 1.25
  );
  sarikGrad.addColorStop(0, `rgb(${Math.min(255, ivoryR + 18)}, ${Math.min(255, ivoryG + 14)}, ${Math.min(255, ivoryB + 8)})`);
  sarikGrad.addColorStop(0.55, `rgb(${Math.round(ivoryR * 0.84)}, ${Math.round(ivoryG * 0.8)}, ${Math.round(ivoryB * 0.72)})`);
  sarikGrad.addColorStop(1, `rgb(${Math.round(ivoryR * 0.58)}, ${Math.round(ivoryG * 0.53)}, ${Math.round(ivoryB * 0.46)})`);

  ctx.fillStyle = sarikGrad;
  ctx.beginPath();
  ctx.moveTo(0, -sarikRy);
  ctx.bezierCurveTo(sarikRx * 0.95, -sarikRy * 0.92, sarikRx * 1.1, -sarikRy * 0.08, sarikRx * 0.82, sarikRy * 0.62);
  ctx.quadraticCurveTo(0, sarikRy * 0.92, -sarikRx * 0.82, sarikRy * 0.62);
  ctx.bezierCurveTo(-sarikRx * 1.1, -sarikRy * 0.08, -sarikRx * 0.95, -sarikRy * 0.92, 0, -sarikRy);
  ctx.closePath();
  ctx.fill();

  // Dark felt takke crown peek
  ctx.fillStyle = `rgba(${Math.round(baseR * 1.65)}, ${Math.round(baseG * 1.4)}, ${Math.round(baseB * 1.25)}, 0.82)`;
  ctx.beginPath();
  ctx.ellipse(0, -sarikRy * 0.62, sarikRx * 0.48, sarikRy * 0.33, 0, 0, Math.PI * 2);
  ctx.fill();

  // Diagonal cloth wrap folds (shadow groove + subtle sunlit upper ridge)
  ctx.strokeStyle = 'rgba(46, 34, 24, 0.30)';
  ctx.lineWidth = Math.max(0.85, H * 0.004);
  ctx.beginPath();
  ctx.moveTo(-sarikRx * 0.8, -sarikRy * 0.05);
  ctx.quadraticCurveTo(0, sarikRy * 0.28, sarikRx * 0.86, -sarikRy * 0.14);
  ctx.moveTo(-sarikRx * 0.74, sarikRy * 0.34);
  ctx.quadraticCurveTo(0, sarikRy * 0.58, sarikRx * 0.74, sarikRy * 0.28);
  ctx.stroke();

  ctx.strokeStyle = rgbStr(palette.rimLight, rimIntensity * 0.34);
  ctx.lineWidth = Math.max(0.75, H * 0.0032);
  ctx.beginPath();
  ctx.moveTo(-sarikRx * 0.74, -sarikRy * 0.12);
  ctx.quadraticCurveTo(0, sarikRy * 0.2, sarikRx * 0.8, -sarikRy * 0.21);
  ctx.stroke();

  // Luminous backlit halo rim around sarık
  ctx.strokeStyle = rgbStr(palette.rimLight, rimIntensity * 0.94);
  ctx.lineWidth = Math.max(1.2, H * 0.0072);
  ctx.beginPath();
  ctx.moveTo(-sarikRx * 0.84, sarikRy * 0.56);
  ctx.bezierCurveTo(-sarikRx * 1.1, -sarikRy * 0.08, -sarikRx * 0.95, -sarikRy * 0.92, 0, -sarikRy);
  ctx.bezierCurveTo(sarikRx * 0.78, -sarikRy * 0.94, sarikRx * 1.02, -sarikRy * 0.3, sarikRx * 0.88, sarikRy * 0.32);
  ctx.stroke();

  ctx.restore();

  // =========================================================================
  // 6. CRISP CONTRE-JOUR RIM LIGHTING & HALATION ALONG ANATOMICAL CONTOURS
  // =========================================================================
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  const leftRimAlpha = rimIntensity * (sunDirX <= 0.1 ? 0.86 : 0.5);
  const rightRimAlpha = rimIntensity * (sunDirX >= -0.1 ? 0.8 : 0.46);

  // Left silhouette rim (soft atmospheric glow pass + sharp edge pass)
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = rgbStr(
      palette.rimLight,
      pass === 0 ? leftRimAlpha * 0.34 : leftRimAlpha * 0.88
    );
    ctx.lineWidth = pass === 0 ? Math.max(3.5, H * 0.022) : Math.max(1.05, H * 0.0064);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bodyCenterX - H * 0.052, neckBaseY + H * 0.004);
    ctx.bezierCurveTo(
      bodyCenterX - H * 0.088,
      neckBaseY + H * 0.016,
      leftShoulderX + H * 0.012,
      leftShoulderY - H * 0.006,
      leftShoulderX - H * 0.014,
      leftShoulderY + H * 0.042
    );
    ctx.bezierCurveTo(
      leftElbowX - H * 0.018,
      leftElbowY - H * 0.045,
      leftCuffX - H * 0.02,
      leftCuffY - H * 0.048,
      leftCuffX,
      leftCuffY
    );
    ctx.moveTo(bodyCenterX - H * 0.128, waistY + H * 0.082);
    ctx.bezierCurveTo(
      bodyCenterX - H * 0.148,
      waistY + H * 0.22,
      hemNodes[0].x - H * 0.01,
      hemNodes[0].y - H * 0.13,
      hemNodes[0].x,
      hemNodes[0].y
    );
    ctx.stroke();
  }

  // Right silhouette rim
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = rgbStr(
      palette.rimLight,
      pass === 0 ? rightRimAlpha * 0.26 : rightRimAlpha * 0.72
    );
    ctx.lineWidth = pass === 0 ? Math.max(3.0, H * 0.018) : Math.max(0.95, H * 0.0055);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bodyCenterX + H * 0.052, neckBaseY + H * 0.004);
    ctx.bezierCurveTo(
      bodyCenterX + H * 0.088,
      neckBaseY + H * 0.016,
      rightShoulderX - H * 0.01,
      rightShoulderY - H * 0.006,
      rightShoulderX + H * 0.014,
      rightShoulderY + H * 0.038
    );
    ctx.bezierCurveTo(
      rightShoulderX + H * 0.026,
      rightShoulderY + H * 0.085,
      rightElbowX + H * 0.028,
      rightElbowY + H * 0.04,
      rightHandX + H * 0.016,
      rightHandY - H * 0.018
    );
    ctx.moveTo(bodyCenterX + H * 0.13, waistY + H * 0.07);
    ctx.bezierCurveTo(
      bodyCenterX + H * 0.142,
      waistY + H * 0.2,
      hemNodes[hemNodes.length - 1].x - H * 0.008,
      hemNodes[hemNodes.length - 1].y - H * 0.14,
      hemNodes[hemNodes.length - 1].x,
      hemNodes[hemNodes.length - 1].y
    );
    ctx.stroke();
  }

  ctx.restore();
  ctx.restore();

  return {
    leftFootX,
    leftFootY: groundY,
    rightFootX,
    rightFootY: groundY,
    staffTipX,
    staffTipY: groundY,
  };
}

export interface SeatedDervishParams {
  ctx: CanvasRenderingContext2D;
  seatX: number;
  groundY: number;
  height: number; // reference standing height H for exact scale consistency
  alpha: number; // 0..1 smooth sit/stand blend
  restActivity: ActiveRestPose;
  tesbihPhase: number;
  tesbihActive: number; // 0..1 smooth blend for bead counting motion
  pageTurnProgress: number; // 0..1 smooth page turn arc when reading
  windTime: number;
  windStrength: number;
  sunX: number;
  sunY: number;
  palette: AtmospherePalette;
  assets: ProceduralAssets;
}

/**
 * Draws the natural, flat-topped weathered Anatolian roadside limestone seat & meadow shadow
 * resting on the right grassy verge of the footpath.
 */
export function drawRoadsideRestingStone(
  ctx: CanvasRenderingContext2D,
  seatX: number,
  groundY: number,
  H: number,
  alpha: number,
  sunX: number,
  palette: AtmospherePalette
): void {
  if (alpha <= 0.01) return;

  const w = H * 0.56;
  const h = H * 0.145;
  const dl = 0.46 + palette.daylightFactor * 0.54;
  const sunSide = sunX >= seatX ? 1 : -1;

  const stoneLit = `rgb(${Math.round(186 * dl)},${Math.round(180 * dl)},${Math.round(162 * dl)})`;
  const stoneMid = `rgb(${Math.round(134 * dl)},${Math.round(129 * dl)},${Math.round(116 * dl)})`;
  const stoneDark = `rgb(${Math.round(78 * dl)},${Math.round(76 * dl)},${Math.round(68 * dl)})`;
  const mossCol = `rgba(${Math.round(88 * dl)},${Math.round(138 * dl)},${Math.round(48 * dl)},0.85)`;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(seatX, groundY);

  // Soft grounded meadow shadow cast behind stone toward camera
  const sr = Math.round(7 + palette.daylightFactor * 5);
  const sg = Math.round(6 + palette.daylightFactor * 24);
  const sb = Math.round(5 + palette.daylightFactor * 5);
  const shadowGrad = ctx.createRadialGradient(
    -sunSide * w * 0.14,
    h * 0.25,
    w * 0.08,
    -sunSide * w * 0.14,
    h * 0.25,
    w * 0.92
  );
  shadowGrad.addColorStop(0, `rgba(${sr},${sg},${sb},${(palette.shadowAlpha * 0.65).toFixed(3)})`);
  shadowGrad.addColorStop(0.6, `rgba(${sr},${sg},${sb},${(palette.shadowAlpha * 0.28).toFixed(3)})`);
  shadowGrad.addColorStop(1, `rgba(${sr},${sg},${sb},0)`);
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(-sunSide * w * 0.14, h * 0.22, w * 0.9, h * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();

  // Main faceted flat-topped limestone boulder body
  ctx.fillStyle = stoneMid;
  ctx.beginPath();
  ctx.moveTo(-w * 0.52, h * 0.14);
  ctx.lineTo(-w * 0.48, -h * 0.52);
  ctx.lineTo(-w * 0.34, -h * 0.92);
  ctx.lineTo(w * 0.32, -h * 0.96);
  ctx.lineTo(w * 0.5, -h * 0.58);
  ctx.lineTo(w * 0.54, h * 0.14);
  ctx.quadraticCurveTo(0, h * 0.24, -w * 0.52, h * 0.14);
  ctx.closePath();
  ctx.fill();

  // Sunlit flat top seat plane
  ctx.fillStyle = stoneLit;
  ctx.beginPath();
  ctx.moveTo(-w * 0.44, -h * 0.62);
  ctx.lineTo(-w * 0.34, -h * 0.92);
  ctx.lineTo(w * 0.32, -h * 0.96);
  ctx.lineTo(w * 0.46, -h * 0.64);
  ctx.quadraticCurveTo(0, -h * 0.44, -w * 0.44, -h * 0.62);
  ctx.closePath();
  ctx.fill();

  // Shaded vertical rear rock face facing viewer
  ctx.fillStyle = stoneDark;
  ctx.beginPath();
  ctx.moveTo(-w * 0.46, -h * 0.5);
  ctx.quadraticCurveTo(0, -h * 0.38, w * 0.48, -h * 0.54);
  ctx.lineTo(w * 0.54, h * 0.14);
  ctx.quadraticCurveTo(0, h * 0.24, -w * 0.52, h * 0.14);
  ctx.closePath();
  ctx.fill();

  // Subtle natural horizontal strata lines on weathered stone
  ctx.strokeStyle = 'rgba(20, 18, 14, 0.24)';
  ctx.lineWidth = Math.max(0.8, H * 0.004);
  ctx.beginPath();
  ctx.moveTo(-w * 0.38, -h * 0.2);
  ctx.quadraticCurveTo(0, -h * 0.12, w * 0.4, -h * 0.24);
  ctx.stroke();

  // Mossy cushions hugging left and right stone edges
  ctx.fillStyle = mossCol;
  ctx.beginPath();
  ctx.ellipse(-w * 0.36, -h * 0.54, w * 0.14, h * 0.18, -0.18, 0, Math.PI * 2);
  ctx.ellipse(w * 0.38, -h * 0.22, w * 0.11, h * 0.15, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Nestling meadow grass blades along base of rock so it sits naturally in the turf
  ctx.strokeStyle = rgbStr(palette.treeFoliageDark, 0.85);
  ctx.lineWidth = Math.max(0.9, H * 0.006);
  ctx.lineCap = 'round';
  const blades = [-0.46, -0.32, -0.16, 0.08, 0.26, 0.44];
  for (let i = 0; i < blades.length; i++) {
    const bx = blades[i] * w;
    const bh = h * (0.34 + (i % 3) * 0.12);
    ctx.beginPath();
    ctx.moveTo(bx, h * 0.18);
    ctx.quadraticCurveTo(bx + (i % 2 === 0 ? -3 : 3), h * 0.18 - bh * 0.5, bx + (i % 2 === 0 ? -5 : 5), h * 0.18 - bh);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Renders the serene seated dervish resting cross-legged / kneeling on the flat roadside stone
 * in a slight 3/4 back angle, with heavy wool aba folds draped over his lap, hand-woven heybe,
 * white sarık & wind-stirred taylesan, wooden asa leaning peacefully beside him, and his right hand
 * calmly counting a walnut wooden tesbih with swaying imame & tassel.
 */
export function drawSeatedRestingDervish(params: SeatedDervishParams): void {
  const {
    ctx,
    seatX,
    groundY,
    height: H,
    alpha,
    restActivity,
    tesbihPhase,
    tesbihActive,
    pageTurnProgress,
    windTime,
    windStrength,
    sunX,
    sunY,
    palette,
    assets,
  } = params;

  if (alpha <= 0.01) return;

  const sunDirX = Math.max(-1, Math.min(1, (sunX - seatX) / Math.max(80, H * 1.1)));
  const rimIntensity = palette.rimIntensity;

  // Same cinema-accurate atmospheric wool palette as standing dervish
  const liftMix = palette.silhouetteLiftAlpha;
  const baseR = Math.round(21 * (1 - liftMix) + palette.silhouetteLift[0] * liftMix);
  const baseG = Math.round(16 * (1 - liftMix) + palette.silhouetteLift[1] * liftMix);
  const baseB = Math.round(13 * (1 - liftMix) + palette.silhouetteLift[2] * liftMix);
  const cloakDark = `rgb(${baseR},${baseG},${baseB})`;
  const cloakMid = `rgb(${Math.min(255, baseR + 20)},${Math.min(255, baseG + 16)},${Math.min(255, baseB + 12)})`;
  const cloakDeep = `rgb(${Math.max(0, baseR - 9)},${Math.max(0, baseG - 7)},${Math.max(0, baseB - 6)})`;

  // Calm meditative breathing & activity-matched hand kinematics
  const breath = Math.sin(windTime * 1.05) * H * 0.0026;
  const pullSin = Math.sin(tesbihPhase);
  const pageLift = restActivity === 'reading' ? Math.sin(pageTurnProgress * Math.PI) : 0;
  // Restrained, dignified thumb/wrist draw pulse (only during tesbih activity)
  const pullPulse =
    restActivity === 'tesbih'
      ? Math.pow(Math.max(0, pullSin), 2.6) * tesbihActive
      : pageLift * 0.72;
  const beadSway =
    Math.sin(tesbihPhase - 0.8) * 0.095 * tesbihActive +
    Math.sin(windTime * (1.7 + windStrength * 0.4)) * 0.045 * windStrength;

  // Seat top surface anchor
  const seatTopY = groundY - H * 0.115;
  const torsoCenterX = seatX - H * 0.012;
  const shoulderY = seatTopY - H * 0.415 + breath;
  const neckBaseY = seatTopY - H * 0.462 + breath;
  const shoulderHalfW = H * 0.128;

  // Slight 3/4 back-right contemplative posture
  const leftShoulderX = torsoCenterX - shoulderHalfW * 1.04;
  const leftShoulderY = shoulderY + H * 0.006;
  const rightShoulderX = torsoCenterX + shoulderHalfW * 0.96;
  const rightShoulderY = shoulderY - H * 0.004 - pullPulse * H * 0.0055;

  // Right arm & hand resting calmly at lap/side
  const rightElbowX = rightShoulderX + H * 0.046 + pullPulse * H * 0.004;
  const rightElbowY = shoulderY + H * 0.175 - pullPulse * H * 0.006;
  const rightHandX = rightShoulderX + H * 0.068 - pullPulse * H * 0.006;
  const rightHandY = seatTopY - H * 0.145 - pullPulse * H * 0.013 + breath * 0.5;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Small natural meadow campfire beside the resting stone when 'campfire' activity is active
  if (restActivity === 'campfire') {
    const fireX = seatX - H * 0.34;
    const fireY = groundY + H * 0.032;
    const flicker =
      0.86 +
      0.1 * Math.sin(windTime * 7.3) +
      0.06 * Math.sin(windTime * 13.1 + 1.4) +
      0.04 * Math.cos(windTime * 19.4);

    ctx.save();
    // Subtle warm ember ground glow radiating gently onto grass & cloak edge
    const emberGlow = ctx.createRadialGradient(fireX, fireY - H * 0.02, H * 0.01, fireX, fireY, H * 0.32);
    emberGlow.addColorStop(0, `rgba(255, 168, 64, ${(0.24 * flicker).toFixed(3)})`);
    emberGlow.addColorStop(0.45, `rgba(235, 118, 36, ${(0.1 * flicker).toFixed(3)})`);
    emberGlow.addColorStop(1, 'rgba(220, 96, 24, 0)');
    ctx.fillStyle = emberGlow;
    ctx.beginPath();
    ctx.ellipse(fireX, fireY, H * 0.32, H * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Small ring of weathered meadow stones cradling the embers
    const stoneOffsets = [
      [-0.068, 0.004, 0.022, 0.013],
      [-0.038, 0.014, 0.024, 0.013],
      [0.0, 0.018, 0.025, 0.013],
      [0.04, 0.013, 0.023, 0.013],
      [0.066, 0.002, 0.021, 0.012],
      [-0.046, -0.012, 0.02, 0.011],
      [0.046, -0.012, 0.02, 0.011],
    ];
    for (const [ox, oy, rx, ry] of stoneOffsets) {
      ctx.fillStyle = 'rgb(74, 70, 62)';
      ctx.beginPath();
      ctx.ellipse(fireX + ox * H, fireY + oy * H, rx * H, ry * H, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crossed charred oak kindling sticks
    ctx.strokeStyle = 'rgb(42, 26, 18)';
    ctx.lineWidth = Math.max(1.8, H * 0.012);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(fireX - H * 0.048, fireY + H * 0.005);
    ctx.lineTo(fireX + H * 0.044, fireY - H * 0.012);
    ctx.moveTo(fireX + H * 0.048, fireY + H * 0.006);
    ctx.lineTo(fireX - H * 0.04, fireY - H * 0.014);
    ctx.stroke();

    // Glowing coal bed
    ctx.fillStyle = `rgba(255, 118, 32, ${(0.82 * flicker).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(fireX, fireY - H * 0.002, H * 0.038, H * 0.012, 0, 0, Math.PI * 2);
    ctx.fill();

    // Soft organic flame wisps bending gently with the meadow breeze
    const windLean = (0.4 + windStrength * 0.4) * H * 0.018;
    for (let f = 0; f < 3; f++) {
      const fx = fireX + (f - 1) * H * 0.016;
      const fh = H * (f === 1 ? 0.072 : 0.05) * (0.85 + 0.2 * Math.sin(windTime * (8 + f * 3.1) + f));
      const fw = H * (f === 1 ? 0.02 : 0.014);
      const tipX = fx + windLean + Math.sin(windTime * (9.5 + f * 2.4) + f * 2) * H * 0.008;
      const flameGrad = ctx.createLinearGradient(fx, fireY, tipX, fireY - fh);
      flameGrad.addColorStop(0, 'rgba(255, 130, 32, 0.85)');
      flameGrad.addColorStop(0.55, 'rgba(255, 198, 72, 0.78)');
      flameGrad.addColorStop(1, 'rgba(255, 242, 168, 0.15)');
      ctx.fillStyle = flameGrad;
      ctx.beginPath();
      ctx.moveTo(fx - fw, fireY);
      ctx.quadraticCurveTo(fx - fw * 0.4, fireY - fh * 0.55, tipX, fireY - fh);
      ctx.quadraticCurveTo(fx + fw * 0.8, fireY - fh * 0.5, fx + fw, fireY);
      ctx.closePath();
      ctx.fill();
    }

    // Thin translucent sunlit woodsmoke curling gently upward into the breeze
    ctx.strokeStyle = 'rgba(232, 232, 224, 0.16)';
    ctx.lineWidth = Math.max(2.2, H * 0.016);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(fireX + windLean * 0.6, fireY - H * 0.068);
    ctx.bezierCurveTo(
      fireX + windLean * 1.9 + Math.sin(windTime * 1.4) * H * 0.016,
      fireY - H * 0.16,
      fireX + windLean * 3.0 + Math.cos(windTime * 1.1) * H * 0.022,
      fireY - H * 0.25,
      fireX + windLean * 4.2,
      fireY - H * 0.34
    );
    ctx.stroke();
    ctx.restore();
  }

  // =========================================================================
  // 1. WOODEN STAFF (ASA) LEANING PEACEFULLY AGAINST THE RIGHT SIDE OF THE STONE
  // =========================================================================
  const staffBaseX = seatX + H * 0.255;
  const staffBaseY = groundY + H * 0.018;
  const staffTopX = seatX + H * 0.118;
  const staffTopY = seatTopY - H * 0.56;
  const midStaffX = (staffBaseX + staffTopX) * 0.5 + H * 0.006;
  const midStaffY = (staffBaseY + staffTopY) * 0.5;
  const staffAt = (t: number) => {
    const mt = 1 - t;
    return {
      x: mt * mt * staffBaseX + 2 * mt * t * midStaffX + t * t * staffTopX,
      y: mt * mt * staffBaseY + 2 * mt * t * midStaffY + t * t * staffTopY,
    };
  };

  ctx.save();
  ctx.lineCap = 'round';
  const staffW = Math.max(2.0, H * 0.0135);
  const woodBase = `rgb(${Math.min(255, baseR + 28)},${Math.min(255, baseG + 16)},${Math.min(255, baseB + 7)})`;
  const woodGrain = `rgba(${Math.min(255, baseR + 72)},${Math.min(255, baseG + 48)},${Math.min(255, baseB + 26)},0.55)`;

  // Subtle staff ground shadow
  ctx.strokeStyle = `rgba(8, 22, 8, ${(palette.shadowAlpha * 0.42).toFixed(3)})`;
  ctx.lineWidth = staffW * 1.1;
  ctx.beginPath();
  ctx.moveTo(staffBaseX, staffBaseY);
  ctx.lineTo(staffBaseX + H * 0.16, staffBaseY + H * 0.06);
  ctx.stroke();

  // Main gnarled staff shaft
  ctx.strokeStyle = woodBase;
  ctx.lineWidth = staffW;
  ctx.beginPath();
  ctx.moveTo(staffBaseX, staffBaseY);
  ctx.quadraticCurveTo(midStaffX, midStaffY, staffTopX, staffTopY);
  ctx.stroke();

  // Wood grain highlight
  ctx.strokeStyle = woodGrain;
  ctx.lineWidth = Math.max(0.7, staffW * 0.24);
  ctx.beginPath();
  ctx.moveTo(staffBaseX + staffW * 0.12, staffBaseY - H * 0.03);
  ctx.quadraticCurveTo(midStaffX + staffW * 0.12, midStaffY, staffTopX + staffW * 0.08, staffTopY + H * 0.02);
  ctx.stroke();

  // Characteristic natural upper fork prong
  const forkBase = staffAt(0.86);
  const forkTipX = forkBase.x + H * 0.032;
  const forkTipY = forkBase.y - H * 0.042;
  ctx.strokeStyle = woodBase;
  ctx.lineWidth = staffW * 0.68;
  ctx.beginPath();
  ctx.moveTo(forkBase.x, forkBase.y);
  ctx.quadraticCurveTo(forkBase.x + H * 0.018, forkBase.y - H * 0.012, forkTipX, forkTipY);
  ctx.stroke();

  // Sunlit golden rim on staff edge
  ctx.strokeStyle = rgbStr(palette.rimLight, rimIntensity * 0.72);
  ctx.lineWidth = Math.max(0.8, staffW * 0.26);
  ctx.beginPath();
  ctx.moveTo(staffBaseX - staffW * 0.32, staffBaseY - H * 0.02);
  ctx.quadraticCurveTo(midStaffX - staffW * 0.32, midStaffY, staffTopX - staffW * 0.32, staffTopY);
  ctx.stroke();
  ctx.restore();

  // =========================================================================
  // 2. SEATED HEAVY WOOL ABA / CÜBBE DRAPED OVER CROSS-LEGGED LAP
  // =========================================================================
  // Subtle contact shadow directly beneath seated cloak onto flat stone top
  ctx.fillStyle = 'rgba(6, 5, 4, 0.45)';
  ctx.beginPath();
  ctx.ellipse(torsoCenterX, seatTopY + H * 0.012, H * 0.22, H * 0.036, 0, 0, Math.PI * 2);
  ctx.fill();

  const buildSeatedCloakPath = () => {
    ctx.beginPath();
    // Back of collar
    ctx.moveTo(torsoCenterX - H * 0.048, neckBaseY);
    // Natural left trapezius & rounded shoulder slope
    ctx.bezierCurveTo(
      torsoCenterX - H * 0.09,
      neckBaseY + H * 0.016,
      leftShoulderX + H * 0.01,
      leftShoulderY - H * 0.005,
      leftShoulderX - H * 0.014,
      leftShoulderY + H * 0.046
    );
    // Left draped upper arm curving softly down onto left knee/lap
    ctx.bezierCurveTo(
      leftShoulderX - H * 0.038,
      shoulderY + H * 0.16,
      torsoCenterX - H * 0.195,
      seatTopY - H * 0.12,
      torsoCenterX - H * 0.215,
      seatTopY - H * 0.015
    );
    // Cross-legged heavy wool hem resting organically across the flat stone surface
    ctx.quadraticCurveTo(
      torsoCenterX - H * 0.185,
      seatTopY + H * 0.036,
      torsoCenterX - H * 0.05,
      seatTopY + H * 0.034
    );
    ctx.quadraticCurveTo(
      torsoCenterX + H * 0.085,
      seatTopY + H * 0.038,
      torsoCenterX + H * 0.195,
      seatTopY + H * 0.015
    );
    // Right folded knee & cloak sweep rising gently toward right elbow
    ctx.bezierCurveTo(
      torsoCenterX + H * 0.215,
      seatTopY - H * 0.065,
      rightElbowX + H * 0.022,
      rightElbowY + H * 0.075,
      rightElbowX + H * 0.016,
      rightElbowY
    );
    // Right outer upper arm & deltoid curving smoothly back to collar
    ctx.bezierCurveTo(
      rightShoulderX + H * 0.036,
      rightShoulderY + H * 0.09,
      rightShoulderX + H * 0.022,
      rightShoulderY + H * 0.03,
      rightShoulderX - H * 0.005,
      rightShoulderY - H * 0.005
    );
    ctx.bezierCurveTo(
      torsoCenterX + H * 0.084,
      neckBaseY + H * 0.016,
      torsoCenterX + H * 0.046,
      neckBaseY,
      torsoCenterX + H * 0.046,
      neckBaseY
    );
    ctx.closePath();
  };

  // Directional wool shading
  const cloakGrad = ctx.createLinearGradient(
    torsoCenterX - H * 0.21,
    shoulderY,
    torsoCenterX + H * 0.21,
    seatTopY
  );
  if (sunDirX <= 0) {
    cloakGrad.addColorStop(0, cloakMid);
    cloakGrad.addColorStop(0.28, cloakDark);
    cloakGrad.addColorStop(0.76, cloakDeep);
    cloakGrad.addColorStop(1, cloakDark);
  } else {
    cloakGrad.addColorStop(0, cloakDark);
    cloakGrad.addColorStop(0.32, cloakDeep);
    cloakGrad.addColorStop(0.74, cloakDark);
    cloakGrad.addColorStop(1, cloakMid);
  }

  buildSeatedCloakPath();
  ctx.fillStyle = cloakGrad;
  ctx.fill();

  // Interior seated drapery folds, lap creases & cached hand-loomed wool texture
  ctx.save();
  buildSeatedCloakPath();
  ctx.clip();

  // Cached wool weave overlay
  const woolPat = getCachedWoolPattern(ctx, assets.woolFabricTexture);
  if (woolPat) {
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.26;
    ctx.translate(torsoCenterX, shoulderY);
    ctx.fillStyle = woolPat;
    ctx.fillRect(-H * 0.3, -H * 0.1, H * 0.6, H * 0.65);
    ctx.restore();
  }

  // Natural vertical back pleats gathering softly into horizontal seated lap folds
  ctx.strokeStyle = 'rgba(5, 3, 2, 0.36)';
  ctx.lineWidth = Math.max(1.4, H * 0.011);
  ctx.lineCap = 'round';
  for (const fx of [-0.085, -0.025, 0.045, 0.105]) {
    ctx.beginPath();
    ctx.moveTo(torsoCenterX + fx * H, shoulderY + H * 0.11);
    ctx.quadraticCurveTo(
      torsoCenterX + fx * H * 1.15,
      seatTopY - H * 0.15,
      torsoCenterX + fx * H * 1.38,
      seatTopY + H * 0.02
    );
    ctx.stroke();
  }

  // Horizontal seated lap fold crease across lower cloak resting on knees
  ctx.strokeStyle = 'rgba(4, 3, 2, 0.42)';
  ctx.lineWidth = Math.max(1.8, H * 0.015);
  ctx.beginPath();
  ctx.moveTo(torsoCenterX - H * 0.19, seatTopY - H * 0.04);
  ctx.quadraticCurveTo(torsoCenterX, seatTopY - H * 0.01, torsoCenterX + H * 0.18, seatTopY - H * 0.045);
  ctx.stroke();

  // Subtle sunlit upper-back highlight
  const backLight = ctx.createRadialGradient(
    torsoCenterX + sunDirX * H * 0.06,
    shoulderY + H * 0.08,
    H * 0.015,
    torsoCenterX,
    shoulderY + H * 0.12,
    H * 0.18
  );
  backLight.addColorStop(0, `rgba(${Math.min(255, baseR + 36)},${Math.min(255, baseG + 30)},${Math.min(255, baseB + 22)},0.22)`);
  backLight.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = backLight;
  ctx.fillRect(torsoCenterX - H * 0.25, shoulderY - H * 0.04, H * 0.5, H * 0.35);

  // Optical contre-jour light-wrap on sun-facing flank
  const wrapGrad = ctx.createRadialGradient(
    sunX,
    sunY,
    H * 0.04,
    torsoCenterX + (sunDirX <= 0 ? -H * 0.15 : H * 0.15),
    shoulderY + H * 0.2,
    H * 0.38
  );
  wrapGrad.addColorStop(0, rgbStr(palette.rimLight, rimIntensity * palette.halationStrength * 0.32));
  wrapGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = wrapGrad;
  ctx.fillRect(torsoCenterX - H * 0.3, shoulderY - H * 0.08, H * 0.6, H * 0.62);

  ctx.restore();

  // Subtle dark leather boot edge peeking calmly underneath crossed left hem
  ctx.fillStyle = cloakDeep;
  ctx.beginPath();
  ctx.ellipse(torsoCenterX - H * 0.12, seatTopY + H * 0.032, H * 0.036, H * 0.015, -0.1, 0, Math.PI * 2);
  ctx.fill();

  // =========================================================================
  // 3. RIGHT FOREARM, HAND & ACTIVITY PROP (TESBİH / OPEN MANUSCRIPT BOOK / WARMING BY FIRE)
  // =========================================================================
  ctx.save();
  ctx.fillStyle = cloakDark;
  ctx.beginPath();
  ctx.moveTo(rightElbowX - H * 0.02, rightElbowY - H * 0.025);
  ctx.quadraticCurveTo(rightElbowX + H * 0.028, rightElbowY + H * 0.03, rightHandX + H * 0.008, rightHandY + H * 0.012);
  ctx.lineTo(rightHandX - H * 0.018, rightHandY - H * 0.018);
  ctx.quadraticCurveTo(rightElbowX - H * 0.018, rightElbowY + H * 0.01, rightElbowX - H * 0.02, rightElbowY - H * 0.025);
  ctx.closePath();
  ctx.fill();

  const handR = Math.round(132 + rimIntensity * 42);
  const handG = Math.round(98 + rimIntensity * 32);
  const handB = Math.round(74 + rimIntensity * 22);
  ctx.fillStyle = `rgb(${handR},${handG},${handB})`;
  ctx.beginPath();
  ctx.ellipse(rightHandX + H * 0.008, rightHandY, H * 0.018, H * 0.013, 0.25 - pullPulse * 0.18, 0, Math.PI * 2);
  ctx.fill();

  if (restActivity === 'tesbih') {
    // Hanging walnut wooden tesbih bead loop & carved imame gently swaying in sunlight
    const tesbihOriginX = rightHandX + H * 0.012;
    const tesbihOriginY = rightHandY + H * 0.006;
    const loopLen = H * 0.118;
    const loopSpread = H * 0.026;
    const swayPx = beadSway * H * 0.14;

    ctx.strokeStyle = 'rgba(72, 46, 26, 0.72)';
    ctx.lineWidth = Math.max(0.7, H * 0.0032);
    ctx.beginPath();
    ctx.moveTo(tesbihOriginX - loopSpread * 0.32, tesbihOriginY);
    ctx.bezierCurveTo(
      tesbihOriginX - loopSpread + swayPx * 0.45,
      tesbihOriginY + loopLen * 0.55,
      tesbihOriginX - loopSpread * 0.4 + swayPx * 0.9,
      tesbihOriginY + loopLen,
      tesbihOriginX + swayPx,
      tesbihOriginY + loopLen
    );
    ctx.bezierCurveTo(
      tesbihOriginX + loopSpread * 0.4 + swayPx * 0.9,
      tesbihOriginY + loopLen,
      tesbihOriginX + loopSpread + swayPx * 0.45,
      tesbihOriginY + loopLen * 0.55,
      tesbihOriginX + loopSpread * 0.32,
      tesbihOriginY
    );
    ctx.stroke();

    const beadR = Math.max(1.35, H * 0.0076);
    const beadWood = `rgb(${Math.round(96 + rimIntensity * 38)},${Math.round(58 + rimIntensity * 24)},${Math.round(32 + rimIntensity * 14)})`;
    const beadGlint = rgbStr(palette.rimLight, 0.65 + rimIntensity * 0.3);

    const beadCountPerSide = 7;
    const beadCreep = (tesbihPhase / (Math.PI * 2)) % 1;
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < beadCountPerSide; i++) {
        const rawU = (i + (side === 1 ? beadCreep : 1 - beadCreep) * 0.55) / beadCountPerSide;
        const u = Math.max(0.06, Math.min(0.95, rawU));
        const arch = Math.sin(u * Math.PI);
        const bx = tesbihOriginX + side * (loopSpread * (0.28 + arch * 0.66)) + swayPx * Math.pow(u, 1.3);
        const by = tesbihOriginY + u * loopLen;

        ctx.fillStyle = beadWood;
        ctx.beginPath();
        ctx.arc(bx, by, beadR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = beadGlint;
        ctx.beginPath();
        ctx.arc(bx + sunDirX * beadR * 0.32, by - beadR * 0.28, beadR * 0.38, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const imameTopX = tesbihOriginX + swayPx;
    const imameTopY = tesbihOriginY + loopLen;
    const imameAngle = beadSway * 1.45;
    const imameLen = H * 0.032;
    const imameBotX = imameTopX + Math.sin(imameAngle) * imameLen;
    const imameBotY = imameTopY + Math.cos(imameAngle) * imameLen;

    ctx.strokeStyle = beadWood;
    ctx.lineWidth = Math.max(1.8, beadR * 1.55);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(imameTopX, imameTopY);
    ctx.lineTo(imameBotX, imameBotY);
    ctx.stroke();

    ctx.strokeStyle = beadGlint;
    ctx.lineWidth = Math.max(0.7, beadR * 0.5);
    ctx.beginPath();
    ctx.moveTo(imameTopX + sunDirX * 0.6, imameTopY);
    ctx.lineTo(imameBotX + sunDirX * 0.6, imameBotY);
    ctx.stroke();

    const tasselLen = H * 0.034;
    const tasselTipX = imameBotX + Math.sin(imameAngle * 1.35) * tasselLen;
    const tasselTipY = imameBotY + Math.cos(imameAngle * 1.35) * tasselLen;
    ctx.strokeStyle = `rgba(${Math.round(146 + rimIntensity * 42)},${Math.round(108 + rimIntensity * 30)},${Math.round(62 + rimIntensity * 20)},0.78)`;
    ctx.lineWidth = Math.max(1.0, H * 0.0055);
    ctx.beginPath();
    ctx.moveTo(imameBotX, imameBotY);
    ctx.quadraticCurveTo(
      (imameBotX + tasselTipX) * 0.5 + swayPx * 0.18,
      (imameBotY + tasselTipY) * 0.5,
      tasselTipX,
      tasselTipY
    );
    ctx.stroke();
  } else if (restActivity === 'reading') {
    // Open leather-bound aged manuscript resting peacefully beside right knee/hand
    const bookX = rightHandX + H * 0.022;
    const bookY = rightHandY + H * 0.015;
    const bw = H * 0.095;
    const bh = H * 0.044;

    ctx.save();
    ctx.translate(bookX, bookY);
    ctx.rotate(-0.18);

    // Dark chestnut leather cover
    ctx.fillStyle = 'rgb(64, 38, 22)';
    ctx.beginPath();
    ctx.roundRect(-bw * 0.52, -bh * 0.12, bw * 1.04, bh * 0.62, H * 0.008);
    ctx.fill();

    // Open cream parchment leaves
    const pageCol = `rgb(${Math.round(218 + rimIntensity * 26)},${Math.round(202 + rimIntensity * 24)},${Math.round(168 + rimIntensity * 20)})`;
    ctx.fillStyle = pageCol;
    ctx.beginPath();
    ctx.moveTo(-bw * 0.46, bh * 0.32);
    ctx.quadraticCurveTo(-bw * 0.22, -bh * 0.24, 0, bh * 0.18);
    ctx.quadraticCurveTo(bw * 0.24, -bh * 0.22, bw * 0.48, bh * 0.32);
    ctx.lineTo(0, bh * 0.42);
    ctx.closePath();
    ctx.fill();

    // Animated lifting parchment page leaf when turning a page!
    if (pageTurnProgress > 0.01 && pageTurnProgress < 0.99) {
      const p = pageTurnProgress;
      const tipX = bw * 0.44 * (1 - p * 2);
      const tipY = -bh * (0.12 + Math.sin(p * Math.PI) * 0.95);
      ctx.fillStyle = `rgba(246, 234, 206, ${(0.88 - Math.abs(p - 0.5) * 0.25).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(0, bh * 0.2);
      ctx.quadraticCurveTo(tipX * 0.5, tipY - bh * 0.25, tipX, tipY);
      ctx.quadraticCurveTo(tipX * 0.45, bh * 0.05, 0, bh * 0.36);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();

  // =========================================================================
  // 4. WOVEN ANATOLIAN HEYBE RESTING NATURALLY ACROSS SEATED BACK
  // =========================================================================
  ctx.save();
  ctx.strokeStyle = `rgba(${Math.round(132 + rimIntensity * 46)},${Math.round(112 + rimIntensity * 38)},${Math.round(88 + rimIntensity * 28)},0.85)`;
  ctx.lineWidth = Math.max(2.0, H * 0.016);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(rightShoulderX - H * 0.04, rightShoulderY);
  ctx.quadraticCurveTo(
    rightShoulderX - H * 0.015,
    rightShoulderY + H * 0.04,
    torsoCenterX + H * 0.06,
    shoulderY + H * 0.088
  );
  ctx.stroke();
  ctx.restore();

  ctx.save();
  const heybePivotX = torsoCenterX + H * 0.025;
  const heybePivotY = shoulderY + H * 0.165;
  const heybeW = H * 0.162;
  const heybeH = H * 0.238;
  const heybeAngle = 0.52 + Math.sin(windTime * 1.45) * 0.007 * windStrength;

  ctx.translate(heybePivotX, heybePivotY);
  ctx.rotate(heybeAngle);

  ctx.fillStyle = 'rgba(8, 5, 3, 0.36)';
  ctx.beginPath();
  ctx.roundRect(-heybeW * 0.47, -heybeH * 0.48 + H * 0.009, heybeW * 0.98, heybeH * 0.98, H * 0.015);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-heybeW * 0.48, -heybeH * 0.48);
  ctx.quadraticCurveTo(0, -heybeH * 0.52, heybeW * 0.48, -heybeH * 0.46);
  ctx.quadraticCurveTo(heybeW * 0.52, 0, heybeW * 0.45, heybeH * 0.48);
  ctx.quadraticCurveTo(0, heybeH * 0.52, -heybeW * 0.47, heybeH * 0.46);
  ctx.quadraticCurveTo(-heybeW * 0.52, 0, -heybeW * 0.48, -heybeH * 0.48);
  ctx.closePath();

  ctx.save();
  ctx.clip();
  ctx.drawImage(assets.heybeCanvas, -heybeW * 0.52, -heybeH * 0.52, heybeW * 1.04, heybeH * 1.04);
  const heybeDarkness = Math.max(0.26, 0.64 - rimIntensity * 0.32);
  ctx.fillStyle = `rgba(26, 18, 12, ${heybeDarkness.toFixed(3)})`;
  ctx.fillRect(-heybeW * 0.6, -heybeH * 0.6, heybeW * 1.2, heybeH * 1.2);
  ctx.restore();

  ctx.strokeStyle = rgbStr(palette.rimLight, rimIntensity * 0.44);
  ctx.lineWidth = Math.max(0.85, H * 0.005);
  ctx.beginPath();
  ctx.moveTo(-heybeW * 0.45, -heybeH * 0.47);
  ctx.quadraticCurveTo(0, -heybeH * 0.51, heybeW * 0.46, -heybeH * 0.45);
  ctx.stroke();
  ctx.restore();

  // =========================================================================
  // 5. WHITE SARIK & TAYLESAN (GENTLY BOWED IN CONTEMPLATIVE DHIKR)
  // =========================================================================
  const headCenterX = torsoCenterX + H * 0.008;
  const headCenterY = neckBaseY - H * 0.062 + pullPulse * H * 0.003;
  const sarikRx = H * 0.052;
  const sarikRy = H * 0.064;
  const headBowTilt = 0.045 + pullPulse * 0.015;

  ctx.save();
  ctx.translate(headCenterX, headCenterY);
  ctx.rotate(headBowTilt);

  ctx.fillStyle = cloakDeep;
  ctx.fillRect(-sarikRx * 0.44, sarikRy * 0.42, sarikRx * 0.88, sarikRy * 0.5);

  const taylesanSway = Math.sin(windTime * (2.0 + windStrength * 0.55)) * H * 0.008 * windStrength;
  const ivoryR = Math.round(148 + rimIntensity * 86);
  const ivoryG = Math.round(136 + rimIntensity * 76);
  const ivoryB = Math.round(120 + rimIntensity * 56);

  ctx.fillStyle = `rgb(${Math.round(ivoryR * 0.86)}, ${Math.round(ivoryG * 0.82)}, ${Math.round(ivoryB * 0.75)})`;
  ctx.beginPath();
  ctx.moveTo(-sarikRx * 0.48, sarikRy * 0.44);
  ctx.quadraticCurveTo(
    -sarikRx * 1.25 + taylesanSway * 0.4,
    sarikRy * 0.78,
    -sarikRx * 1.5 + taylesanSway,
    sarikRy * 1.24
  );
  ctx.quadraticCurveTo(
    -sarikRx * 1.08 + taylesanSway * 0.8,
    sarikRy * 1.44,
    -sarikRx * 0.68 + taylesanSway * 0.35,
    sarikRy * 1.24
  );
  ctx.quadraticCurveTo(-sarikRx * 0.34, sarikRy * 0.94, -sarikRx * 0.14, sarikRy * 0.62);
  ctx.closePath();
  ctx.fill();

  const sarikGrad = ctx.createRadialGradient(
    sunDirX * sarikRx * 0.75,
    -sarikRy * 0.35,
    sarikRx * 0.15,
    0,
    0,
    sarikRy * 1.25
  );
  sarikGrad.addColorStop(0, `rgb(${Math.min(255, ivoryR + 18)}, ${Math.min(255, ivoryG + 14)}, ${Math.min(255, ivoryB + 8)})`);
  sarikGrad.addColorStop(0.55, `rgb(${Math.round(ivoryR * 0.84)}, ${Math.round(ivoryG * 0.8)}, ${Math.round(ivoryB * 0.72)})`);
  sarikGrad.addColorStop(1, `rgb(${Math.round(ivoryR * 0.58)}, ${Math.round(ivoryG * 0.53)}, ${Math.round(ivoryB * 0.46)})`);

  ctx.fillStyle = sarikGrad;
  ctx.beginPath();
  ctx.moveTo(0, -sarikRy);
  ctx.bezierCurveTo(sarikRx * 0.95, -sarikRy * 0.92, sarikRx * 1.1, -sarikRy * 0.08, sarikRx * 0.82, sarikRy * 0.62);
  ctx.quadraticCurveTo(0, sarikRy * 0.92, -sarikRx * 0.82, sarikRy * 0.62);
  ctx.bezierCurveTo(-sarikRx * 1.1, -sarikRy * 0.08, -sarikRx * 0.95, -sarikRy * 0.92, 0, -sarikRy);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = `rgba(${Math.round(baseR * 1.65)}, ${Math.round(baseG * 1.4)}, ${Math.round(baseB * 1.25)}, 0.82)`;
  ctx.beginPath();
  ctx.ellipse(0, -sarikRy * 0.62, sarikRx * 0.48, sarikRy * 0.33, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(58, 42, 30, 0.24)';
  ctx.lineWidth = Math.max(0.8, H * 0.0038);
  ctx.beginPath();
  ctx.moveTo(-sarikRx * 0.8, -sarikRy * 0.05);
  ctx.quadraticCurveTo(0, sarikRy * 0.28, sarikRx * 0.86, -sarikRy * 0.14);
  ctx.stroke();

  ctx.strokeStyle = rgbStr(palette.rimLight, rimIntensity * 0.86);
  ctx.lineWidth = Math.max(1.1, H * 0.0064);
  ctx.beginPath();
  ctx.moveTo(-sarikRx * 0.84, sarikRy * 0.56);
  ctx.bezierCurveTo(-sarikRx * 1.1, -sarikRy * 0.08, -sarikRx * 0.95, -sarikRy * 0.92, 0, -sarikRy);
  ctx.bezierCurveTo(sarikRx * 0.78, -sarikRy * 0.94, sarikRx * 1.02, -sarikRy * 0.3, sarikRx * 0.88, sarikRy * 0.32);
  ctx.stroke();

  ctx.restore();

  // =========================================================================
  // 6. SUBTLE GOLDEN BACKLIT RIM ALONG SEATED SHOULDERS
  // =========================================================================
  ctx.save();
  ctx.strokeStyle = rgbStr(palette.rimLight, rimIntensity * 0.64);
  ctx.lineWidth = Math.max(1.0, H * 0.0056);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(torsoCenterX - H * 0.05, neckBaseY + H * 0.004);
  ctx.bezierCurveTo(
    torsoCenterX - H * 0.09,
    neckBaseY + H * 0.016,
    leftShoulderX + H * 0.01,
    leftShoulderY - H * 0.005,
    leftShoulderX - H * 0.014,
    leftShoulderY + H * 0.046
  );
  ctx.moveTo(torsoCenterX + H * 0.048, neckBaseY + H * 0.004);
  ctx.bezierCurveTo(
    torsoCenterX + H * 0.084,
    neckBaseY + H * 0.016,
    rightShoulderX - H * 0.005,
    rightShoulderY - H * 0.005,
    rightShoulderX + H * 0.022,
    rightShoulderY + H * 0.036
  );
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}
