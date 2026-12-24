import { HorizonLandmarkType } from '../types/menzil';
import { AtmospherePalette, RGB, rgbStr } from './atmosphere';

export interface LandmarkDrawParams {
  ctx: CanvasRenderingContext2D;
  landmark: HorizonLandmarkType;
  approach: number; // 0 at 75% progress -> 1 at 100% (00:00 right at entrance!)
  centerX: number; // aligned with eastern footpath vanishing point & dervish
  horizonY: number;
  dervishGroundY: number;
  dervishHeight: number;
  viewportW: number;
  viewportH: number;
  windTime: number;
  palette: AtmospherePalette;
}

function mixRGB(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

/**
 * Renders the destination Tasavvuf Dergâh approaching progressively along the final 25%
 * of the focus walk (75% -> 100%):
 * - 75%: small atmospheric silhouette directly on the eastern horizon at path's end
 * - 75% -> 99%: grows steadily in perspective, descending toward the meadow ground plane
 *   as stone masonry, arches, domes, courtyards, and the welcoming entrance portal clarify
 * - 100%: dervish comes to a gentle halt right before the central arched dergâh entrance
 */
export function drawApproachingDergah(params: LandmarkDrawParams): void {
  const {
    ctx,
    landmark,
    approach,
    centerX,
    horizonY,
    dervishGroundY,
    dervishHeight,
    viewportW,
    viewportH,
    windTime,
    palette,
  } = params;

  if (approach <= 0.004) return;

  // Monumental true-perspective approach curve: majestic & distant at 75%, towering & grand by 95%–100%
  const zFar = 52;
  const zNear = 3.5;
  const zCurr = zFar - Math.pow(approach, 0.78) * (zFar - zNear);
  const perspFactor = zNear / zCurr; // ~0.067 at 75% -> 1.0 at 100%

  // Fade softly in during first 14% of approach (75% -> 79%)
  const opacity = Math.min(1, approach / 0.14);
  // Detail clarity increases smoothly as dervish approaches
  const detail = Math.max(0, Math.min(1, (perspFactor - 0.12) / 0.68));

  // Anchor descends smoothly from horizonY down to just behind the dervish's feet at arrival
  const arrivalGroundY = dervishGroundY - dervishHeight * 0.032;
  const anchorY = horizonY + (arrivalGroundY - horizonY) * Math.pow(perspFactor, 1.05);

  // Real architectural scale: at 100% arrival the stone portal arch (~36 local units) stands ~2.1–2.4× dervishHeight!
  const targetPortalScale = (dervishHeight * 2.22) / 36;
  const maxViewportScale = Math.max(5.4, (Math.max(viewportH, 560) * 0.96) / 62);
  const fullArrivalScale = Math.max(4.6, Math.min(maxViewportScale, targetPortalScale));
  const scale = fullArrivalScale * (0.095 + perspFactor * 0.905);

  // Atmospheric distance haze lifts away as we get close
  const hazeMix = Math.max(0.03, (1 - perspFactor) * (0.68 + palette.mistAlpha * 0.25));
  const day = palette.daylightFactor;

  // Warm cut stone / sandstone masonry palette adapted to daylight vs dawn
  const warmStoneBase: RGB = [
    Math.round(92 + day * 102),
    Math.round(80 + day * 92),
    Math.round(66 + day * 74),
  ];
  const stoneShadowBase: RGB = [
    Math.round(52 + day * 66),
    Math.round(46 + day * 60),
    Math.round(40 + day * 52),
  ];
  const stoneLitBase: RGB = [
    Math.round(136 + day * 102),
    Math.round(118 + day * 96),
    Math.round(94 + day * 82),
  ];
  const foliageBase: RGB = palette.treeFoliageMid;

  const stoneMain = rgbStr(mixRGB(warmStoneBase, palette.mistColor, hazeMix), opacity);
  const stoneShadow = rgbStr(mixRGB(stoneShadowBase, palette.mistColor, hazeMix), opacity);
  const stoneLit = rgbStr(mixRGB(stoneLitBase, palette.mistColor, hazeMix * 0.8), opacity);
  const treeTone = rgbStr(mixRGB(foliageBase, palette.mistColor, hazeMix), opacity);
  const rim = rgbStr(palette.rimLight, opacity * palette.rimIntensity * (0.28 + detail * 0.3));

  ctx.save();
  ctx.translate(centerX, anchorY);
  ctx.scale(scale, scale);

  // Ground contact shadow & paved stone courtyard apron emerging as we approach
  if (detail > 0.15) {
    const apronAlpha = detail * opacity;
    const apronGrad = ctx.createRadialGradient(0, 2, 10, 0, 2, 115);
    apronGrad.addColorStop(0, `rgba(18, 22, 14, ${(0.34 * apronAlpha).toFixed(3)})`);
    apronGrad.addColorStop(0.65, `rgba(16, 26, 12, ${(0.18 * apronAlpha).toFixed(3)})`);
    apronGrad.addColorStop(1, 'rgba(16, 26, 12, 0)');
    ctx.fillStyle = apronGrad;
    ctx.beginPath();
    ctx.ellipse(0, 3, 115, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    // Stone courtyard threshold steps meeting the footpath directly in front of the main gate
    ctx.fillStyle = stoneShadow;
    ctx.fillRect(-26, -1.5, 52, 4.5);
    ctx.fillStyle = stoneLit;
    ctx.fillRect(-22, 1.5, 44, 3);
  }

  switch (landmark) {
    case 'yesi':
      drawYesiComplex(ctx, stoneMain, stoneShadow, stoneLit, rim, detail, opacity, windTime, palette, hazeMix);
      break;
    case 'bagdat':
      drawBagdatComplex(ctx, stoneMain, stoneShadow, stoneLit, treeTone, rim, detail, opacity, windTime);
      break;
    case 'konya':
      drawKonyaComplex(ctx, stoneMain, stoneShadow, stoneLit, rim, detail, opacity, palette, hazeMix);
      break;
    case 'buhara':
      drawBuharaComplex(ctx, stoneMain, stoneShadow, stoneLit, rim, detail, opacity, palette, hazeMix);
      break;
    case 'nallihan':
      drawNallihanComplex(ctx, stoneMain, stoneShadow, stoneLit, treeTone, rim, detail, opacity, windTime);
      break;
    case 'hacibektas':
      drawHacibektasComplex(ctx, stoneMain, stoneShadow, stoneLit, treeTone, rim, detail, opacity, windTime);
      break;
  }

  // Subtle horizon mist softening base while far away, disappearing completely on arrival
  if (hazeMix > 0.12) {
    const mistGrad = ctx.createLinearGradient(0, -24, 0, 10);
    mistGrad.addColorStop(0, rgbStr(palette.mistColor, 0));
    mistGrad.addColorStop(0.7, rgbStr(palette.mistColor, hazeMix * 0.65 * opacity));
    mistGrad.addColorStop(1, rgbStr(palette.groundFar, hazeMix * 0.5 * opacity));
    ctx.fillStyle = mistGrad;
    ctx.fillRect(-165, -24, 330, 34);
  }

  ctx.restore();

  void viewportW;
  void viewportH;
}

/** Shared welcoming arched stone entrance doorway (Cümle Kapısı) with warm interior kandil glow */
function drawWelcomingPortal(
  ctx: CanvasRenderingContext2D,
  x: number,
  w: number,
  h: number,
  detail: number,
  opacity: number,
  windTime: number,
  stoneLit: string
): void {
  // Deep recessed pointed arch niche
  ctx.fillStyle = `rgba(24, 18, 14, ${(0.88 * opacity).toFixed(3)})`;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.5, 0);
  ctx.lineTo(x - w * 0.5, -h * 0.66);
  ctx.quadraticCurveTo(x, -h * 1.08, x + w * 0.5, -h * 0.66);
  ctx.lineTo(x + w * 0.5, 0);
  ctx.closePath();
  ctx.fill();

  // Warm inviting candle/kandil interior glow visible as dervish approaches the entrance
  const flicker = 0.88 + 0.12 * Math.sin(windTime * 5.2);
  const glowR = w * 1.15;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const g = ctx.createRadialGradient(x, -h * 0.36, 1, x, -h * 0.36, glowR);
  g.addColorStop(0, `rgba(255, 224, 152, ${(opacity * (0.28 + detail * 0.42) * flicker).toFixed(3)})`);
  g.addColorStop(0.5, `rgba(238, 154, 68, ${(opacity * (0.14 + detail * 0.2) * flicker).toFixed(3)})`);
  g.addColorStop(1, 'rgba(238, 154, 68, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, -h * 0.36, glowR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Carved stone arch trim, radial voussoir joints, hanging brass kandil & open heavy timber doors on close approach
  if (detail > 0.22) {
    // Cut-stone arch surround with alternating light/shadow voussoir blocks
    ctx.strokeStyle = stoneLit;
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(x - w * 0.56, 0);
    ctx.lineTo(x - w * 0.56, -h * 0.67);
    ctx.quadraticCurveTo(x, -h * 1.15, x + w * 0.56, -h * 0.67);
    ctx.lineTo(x + w * 0.56, 0);
    ctx.stroke();

    // Fine radial stone voussoir mortar lines along pointed arch crown
    if (detail > 0.48) {
      ctx.strokeStyle = `rgba(28, 22, 16, ${(0.34 * detail * opacity).toFixed(3)})`;
      ctx.lineWidth = 0.55;
      for (let v = 1; v <= 7; v++) {
        const u = v / 8;
        const ax = x + (u - 0.5) * w * 1.04;
        const archLift = Math.sin(u * Math.PI);
        const ay = -h * (0.67 + archLift * 0.25);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(ax + (u - 0.5) * 3.5, ay - 3.2);
        ctx.stroke();
      }

      // Subtle cut-stone ashlar horizontal courses flanking the portal jambs
      ctx.strokeStyle = `rgba(34, 26, 18, ${(0.22 * detail * opacity).toFixed(3)})`;
      ctx.lineWidth = 0.45;
      for (let row = 1; row <= 5; row++) {
        const ry = -(row / 6) * h * 0.92;
        ctx.beginPath();
        ctx.moveTo(x - w * 1.02, ry);
        ctx.lineTo(x - w * 0.56, ry);
        ctx.moveTo(x + w * 0.56, ry);
        ctx.lineTo(x + w * 1.02, ry);
        ctx.stroke();
      }
    }

    // Open heavy iron-studded walnut timber door leaves flanking the warm threshold
    ctx.fillStyle = `rgba(58, 37, 22, ${(detail * opacity * 0.9).toFixed(3)})`;
    ctx.fillRect(x - w * 0.46, -h * 0.62, w * 0.17, h * 0.62);
    ctx.fillRect(x + w * 0.29, -h * 0.62, w * 0.17, h * 0.62);

    // Subtle brass door hinge straps
    if (detail > 0.52) {
      ctx.strokeStyle = `rgba(176, 138, 76, ${(0.52 * detail * opacity).toFixed(3)})`;
      ctx.lineWidth = 0.65;
      for (const hy of [-h * 0.46, -h * 0.22]) {
        ctx.beginPath();
        ctx.moveTo(x - w * 0.45, hy);
        ctx.lineTo(x - w * 0.31, hy);
        ctx.moveTo(x + w * 0.31, hy);
        ctx.lineTo(x + w * 0.45, hy);
        ctx.stroke();
      }
    }

    // Warm suspended brass kandil lantern hanging gently beneath the archway crown
    const lanternSway = Math.sin(windTime * 1.35) * 0.8;
    const lx = x + lanternSway;
    const ly = -h * 0.62;
    ctx.strokeStyle = `rgba(36, 26, 18, ${(0.72 * detail * opacity).toFixed(3)})`;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(x, -h * 0.88);
    ctx.lineTo(lx, ly - 2.4);
    ctx.stroke();
    ctx.fillStyle = `rgba(255, 224, 136, ${(0.92 * detail * opacity * flicker).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(lx, ly, 1.9, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** 1. Yesi — Hoca Ahmet Yesevi Ocağı */
function drawYesiComplex(
  ctx: CanvasRenderingContext2D,
  stoneMain: string,
  stoneShadow: string,
  stoneLit: string,
  rim: string,
  detail: number,
  opacity: number,
  windTime: number,
  palette: AtmospherePalette,
  hazeMix: number
): void {
  // Subtle morning hearth smoke rising gently above side chimney
  ctx.save();
  for (let i = 0; i < 6; i++) {
    const t = (windTime * 0.16 + i / 6) % 1;
    const sx = -54 + Math.sin(windTime * 0.7 + i * 1.3) * (5 + t * 12) + t * 15;
    const sy = -36 - t * 55;
    const sr = 5 + t * 15;
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
    g.addColorStop(0, rgbStr(palette.cloudLit, Math.sin(t * Math.PI) * opacity * 0.18));
    g.addColorStop(1, rgbStr(palette.cloudLit, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Flanking outer mudbrick/brick walls & vaulted wings
  ctx.fillStyle = stoneShadow;
  ctx.fillRect(-88, -26, 176, 27);
  ctx.fillStyle = stoneMain;
  ctx.fillRect(-62, -40, 124, 41);

  // Arched wing alcoves on close approach
  if (detail > 0.25) {
    ctx.fillStyle = stoneShadow;
    for (const ax of [-74, -46, 46, 74]) {
      ctx.beginPath();
      ctx.arc(ax, -12, 5.5, Math.PI, 0);
      ctx.lineTo(ax + 5.5, 0);
      ctx.lineTo(ax - 5.5, 0);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Twin corner minarets
  ctx.fillStyle = stoneShadow;
  ctx.fillRect(-66, -64, 8, 65);
  ctx.fillRect(58, -64, 8, 65);
  ctx.fillStyle = stoneLit;
  ctx.fillRect(-66, -64, 2.5, 65);
  ctx.fillRect(58, -64, 2.5, 65);
  ctx.beginPath();
  ctx.arc(-62, -64, 4.2, Math.PI, 0);
  ctx.arc(62, -64, 4.2, Math.PI, 0);
  ctx.fill();

  // Grand ribbed turquoise dome behind the portal
  const turqLit = mixRGB([74, 172, 168], palette.mistColor, hazeMix * 0.75);
  const turqDark = mixRGB([34, 98, 102], palette.mistColor, hazeMix * 0.85);
  ctx.fillStyle = stoneShadow;
  ctx.fillRect(-23, -64, 46, 24);

  const domeGrad = ctx.createLinearGradient(-24, -104, 24, -62);
  domeGrad.addColorStop(0, rgbStr(turqLit, opacity));
  domeGrad.addColorStop(0.55, rgbStr(turqDark, opacity));
  domeGrad.addColorStop(1, stoneShadow);
  ctx.fillStyle = domeGrad;
  ctx.beginPath();
  ctx.moveTo(-24, -62);
  ctx.bezierCurveTo(-27, -84, -11, -100, 0, -105);
  ctx.bezierCurveTo(11, -100, 27, -84, 24, -62);
  ctx.closePath();
  ctx.fill();

  // Ribbed dome flutes when clear
  if (detail > 0.3) {
    ctx.strokeStyle = rgbStr(turqLit, opacity * detail * 0.45);
    ctx.lineWidth = 0.85;
    for (const rx of [-14, -7, 0, 7, 14]) {
      ctx.beginPath();
      ctx.moveTo(rx, -62);
      ctx.quadraticCurveTo(rx * 0.7, -85, 0, -105);
      ctx.stroke();
    }
  }

  // Finial (alem)
  ctx.strokeStyle = stoneLit;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -105);
  ctx.lineTo(0, -116);
  ctx.stroke();

  // Monumental central Pishtaq entrance frame
  ctx.fillStyle = stoneMain;
  ctx.fillRect(-30, -64, 60, 65);
  ctx.strokeStyle = stoneLit;
  ctx.lineWidth = 1.1;
  ctx.strokeRect(-27, -61, 54, 61);

  // Turquoise tile epigraphy band above gateway
  if (detail > 0.25) {
    ctx.fillStyle = rgbStr(turqDark, opacity * detail * 0.85);
    ctx.fillRect(-24, -56, 48, 4.5);
  }

  // Centered arched entrance portal right in front of the dervish
  drawWelcomingPortal(ctx, 0, 28, 44, detail, opacity, windTime, stoneLit);

  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-23, -64);
  ctx.bezierCurveTo(-26, -84, -10, -100, 0, -105);
  ctx.stroke();
}

/** 2. Bağdat — Abdülkadir Geylani Dergâhı */
function drawBagdatComplex(
  ctx: CanvasRenderingContext2D,
  stoneMain: string,
  stoneShadow: string,
  stoneLit: string,
  treeTone: string,
  rim: string,
  detail: number,
  opacity: number,
  windTime: number
): void {
  // Arched madrasa courtyard facade
  ctx.fillStyle = stoneShadow;
  ctx.fillRect(-86, -26, 172, 27);
  ctx.fillStyle = stoneMain;
  ctx.fillRect(-76, -28, 152, 29);

  if (detail > 0.25) {
    ctx.fillStyle = stoneShadow;
    for (const ax of [-60, -44, 44, 60]) {
      ctx.beginPath();
      ctx.arc(ax, -12, 5.5, Math.PI, 0);
      ctx.lineTo(ax + 5.5, 0);
      ctx.lineTo(ax - 5.5, 0);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Main central high dome & sanctuary
  ctx.fillStyle = stoneMain;
  ctx.fillRect(-28, -46, 56, 47);
  ctx.fillStyle = stoneLit;
  ctx.beginPath();
  ctx.moveTo(-24, -46);
  ctx.bezierCurveTo(-24, -70, -9, -82, 0, -86);
  ctx.bezierCurveTo(9, -82, 24, -70, 24, -46);
  ctx.closePath();
  ctx.fill();

  // Secondary flanking dome
  ctx.fillStyle = stoneMain;
  ctx.beginPath();
  ctx.arc(40, -28, 14, Math.PI, 0);
  ctx.fill();

  // Tall Baghdad minaret with balcony
  ctx.fillStyle = stoneShadow;
  ctx.fillRect(-48, -88, 7.5, 89);
  ctx.fillStyle = stoneLit;
  ctx.fillRect(-48, -88, 2.5, 89);
  ctx.fillRect(-51, -70, 13.5, 3.2);
  ctx.beginPath();
  ctx.arc(-44.25, -88, 4.4, Math.PI, 0);
  ctx.fill();

  // Finial
  ctx.strokeStyle = stoneLit;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -86);
  ctx.lineTo(0, -96);
  ctx.stroke();

  // Flanking swaying date palms
  const drawPalm = (px: number, h: number, curve: number, phase: number) => {
    const sway = Math.sin(windTime * 1.15 + phase) * 2.6;
    const topX = px + curve + sway;
    const topY = -h;
    ctx.strokeStyle = stoneShadow;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(px, 1);
    ctx.quadraticCurveTo(px + curve * 0.45, -h * 0.55, topX, topY);
    ctx.stroke();

    ctx.strokeStyle = treeTone;
    ctx.lineWidth = 1.5;
    for (const a of [-2.5, -1.9, -1.2, -0.5, 0.2, 0.9, 1.7]) {
      const len = 13;
      const fx = topX + Math.cos(a) * len;
      const fy = topY + Math.sin(a) * len * 0.55 + Math.abs(Math.cos(a)) * 4.8;
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.quadraticCurveTo(topX + Math.cos(a) * len * 0.55, topY - 4, fx, fy);
      ctx.stroke();
    }
  };

  drawPalm(-76, 56, -7, 0.3);
  drawPalm(-92, 42, -5, 1.4);
  drawPalm(74, 58, 7, 2.1);
  drawPalm(90, 44, 5, 3.0);

  // Welcoming central entrance gate
  drawWelcomingPortal(ctx, 0, 26, 36, detail, opacity, windTime, stoneLit);

  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-23, -48);
  ctx.bezierCurveTo(-23, -70, -8, -82, 0, -86);
  ctx.stroke();
}

/** 3. Konya — Mevlana Dergâhı (Kubbe-i Hadra) */
function drawKonyaComplex(
  ctx: CanvasRenderingContext2D,
  stoneMain: string,
  stoneShadow: string,
  stoneLit: string,
  rim: string,
  detail: number,
  opacity: number,
  palette: AtmospherePalette,
  hazeMix: number
): void {
  // Vaulted dervish cells & courtyard facade
  ctx.fillStyle = stoneMain;
  ctx.fillRect(-94, -22, 188, 23);
  ctx.fillStyle = stoneShadow;
  for (const dx of [-72, -52, -32, 34, 54, 74]) {
    ctx.beginPath();
    ctx.arc(dx, -22, 9, Math.PI, 0);
    ctx.fill();
  }

  // Central Semahane & entrance wall
  ctx.fillStyle = stoneMain;
  ctx.fillRect(-26, -38, 52, 39);
  ctx.beginPath();
  ctx.arc(-8, -38, 15, Math.PI, 0);
  ctx.fill();

  // Iconic fluted Kubbe-i Hadra (emerald-turquoise Seljuk spire) rising majestically behind gate
  const kx = 16;
  const hadraLit = mixRGB([56, 158, 128], palette.mistColor, hazeMix * 0.72);
  const hadraDark = mixRGB([26, 92, 74], palette.mistColor, hazeMix * 0.82);
  ctx.fillStyle = stoneShadow;
  ctx.fillRect(kx - 11, -56, 22, 56);

  const hadraGrad = ctx.createLinearGradient(kx - 12, -98, kx + 12, -54);
  hadraGrad.addColorStop(0, rgbStr(hadraLit, opacity));
  hadraGrad.addColorStop(0.6, rgbStr(hadraDark, opacity));
  hadraGrad.addColorStop(1, stoneShadow);
  ctx.fillStyle = hadraGrad;
  ctx.beginPath();
  ctx.moveTo(kx - 12, -55);
  ctx.lineTo(kx - 10.5, -67);
  ctx.lineTo(kx, -100);
  ctx.lineTo(kx + 10.5, -67);
  ctx.lineTo(kx + 12, -55);
  ctx.closePath();
  ctx.fill();

  // Alem finial
  ctx.strokeStyle = stoneLit;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(kx, -100);
  ctx.lineTo(kx, -112);
  ctx.stroke();

  // Slender Seljuk minaret
  const mx = -32;
  ctx.fillStyle = stoneShadow;
  ctx.fillRect(mx - 3, -92, 6, 93);
  ctx.fillStyle = stoneLit;
  ctx.fillRect(mx - 3, -92, 2, 93);
  ctx.fillRect(mx - 5.2, -75, 10.4, 2.8);
  ctx.beginPath();
  ctx.moveTo(mx - 3, -92);
  ctx.lineTo(mx, -110);
  ctx.lineTo(mx + 3, -92);
  ctx.closePath();
  ctx.fill();

  // Welcoming central stone entrance archway
  drawWelcomingPortal(ctx, 0, 24, 34, detail, opacity, 0, stoneLit);

  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(kx - 11, -56);
  ctx.lineTo(kx - 10, -67);
  ctx.lineTo(kx, -100);
  ctx.stroke();
}

/** 4. Buhara — Şah-ı Nakşibend Dergâhı */
function drawBuharaComplex(
  ctx: CanvasRenderingContext2D,
  stoneMain: string,
  stoneShadow: string,
  stoneLit: string,
  rim: string,
  detail: number,
  opacity: number,
  palette: AtmospherePalette,
  hazeMix: number
): void {
  const adobe = rgbStr(mixRGB([176, 144, 106], palette.mistColor, hazeMix * 0.78), opacity);
  const adobeDark = rgbStr(mixRGB([118, 92, 64], palette.mistColor, hazeMix * 0.82), opacity);

  // Stepped Silk Road mudbrick courtyard walls
  ctx.fillStyle = adobeDark;
  ctx.fillRect(-100, -20, 200, 21);
  ctx.fillStyle = adobe;
  ctx.fillRect(-74, -32, 148, 33);

  // Cluster of mudbrick domes
  const domes = [
    { x: -50, y: -32, rx: 16, ry: 14 },
    { x: -20, y: -38, rx: 18, ry: 17 },
    { x: 16, y: -40, rx: 24, ry: 24 },
    { x: 52, y: -32, rx: 16, ry: 14 },
  ];
  for (const d of domes) {
    ctx.fillStyle = adobe;
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, d.rx, d.ry, 0, Math.PI, 0);
    ctx.fill();
  }

  // Bukharan tapering brick minaret
  ctx.fillStyle = adobeDark;
  ctx.beginPath();
  ctx.moveTo(-72, 1);
  ctx.lineTo(-68.5, -78);
  ctx.lineTo(-62.5, -78);
  ctx.lineTo(-59, 1);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(-69.5, -86, 8, 8);
  ctx.beginPath();
  ctx.arc(-65.5, -86, 4.2, Math.PI, 0);
  ctx.fill();

  // Central carved iwan gateway
  ctx.fillStyle = adobe;
  ctx.fillRect(-24, -52, 48, 53);
  drawWelcomingPortal(ctx, 0, 26, 40, detail, opacity, 0, stoneLit);

  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.ellipse(16, -40, 24, 24, 0, Math.PI, Math.PI * 1.55);
  ctx.stroke();

  void stoneMain;
  void stoneShadow;
}

/** 5. Nallıhan — Tapduk Emre Dergâhı */
function drawNallihanComplex(
  ctx: CanvasRenderingContext2D,
  stoneMain: string,
  stoneShadow: string,
  stoneLit: string,
  treeTone: string,
  rim: string,
  detail: number,
  opacity: number,
  windTime: number
): void {
  // Humble Anatolian stone dergâh with warm pitched terracotta/timber roof
  ctx.fillStyle = stoneMain;
  ctx.fillRect(-44, -34, 88, 35);
  ctx.fillStyle = stoneShadow;
  ctx.beginPath();
  ctx.moveTo(-50, -34);
  ctx.lineTo(-30, -52);
  ctx.lineTo(30, -52);
  ctx.lineTo(50, -34);
  ctx.closePath();
  ctx.fill();

  // Humble chimney & adjacent domed türbe
  ctx.fillRect(18, -62, 6, 14);
  ctx.fillStyle = stoneMain;
  ctx.fillRect(42, -28, 26, 29);
  ctx.fillStyle = stoneShadow;
  ctx.beginPath();
  ctx.arc(55, -28, 12, Math.PI, 0);
  ctx.fill();

  // Tall Anatolian cypresses (selvi) framing the lodge
  const drawCypress = (cx: number, h: number, w: number, phase: number) => {
    const sway = Math.sin(windTime * 1.0 + phase) * 2.0;
    ctx.fillStyle = treeTone;
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.45, 0);
    ctx.bezierCurveTo(cx - w, -h * 0.35, cx - w * 0.65, -h * 0.75, cx + sway, -h);
    ctx.bezierCurveTo(cx + w * 0.65, -h * 0.75, cx + w, -h * 0.35, cx + w * 0.45, 0);
    ctx.closePath();
    ctx.fill();
  };

  drawCypress(-66, 74, 8.5, 0.2);
  drawCypress(-52, 60, 7.0, 1.1);
  drawCypress(-80, 52, 6.2, 2.3);
  drawCypress(76, 70, 8.0, 0.7);
  drawCypress(90, 54, 6.4, 1.9);

  // Welcoming central wooden & stone dergâh doorway
  drawWelcomingPortal(ctx, 0, 22, 28, detail, opacity, windTime, stoneLit);

  // Warm flickering kandil light inside flanking arched window
  const flicker = 0.85 + 0.15 * Math.sin(windTime * 6.2);
  const wx = -24;
  const wy = -18;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const g = ctx.createRadialGradient(wx, wy, 1, wx, wy, 18);
  g.addColorStop(0, `rgba(255, 224, 142, ${(opacity * 0.85 * flicker).toFixed(3)})`);
  g.addColorStop(1, 'rgba(246, 158, 62, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(wx, wy, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgba(255, 240, 192, ${(opacity * 0.9 * flicker).toFixed(3)})`;
  ctx.fillRect(wx - 2.4, wy - 3.5, 4.8, 6);
  ctx.restore();

  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-50, -34);
  ctx.lineTo(-30, -52);
  ctx.lineTo(30, -52);
  ctx.stroke();
}

/** 6. Hacıbektaş — Hacı Bektaş-ı Veli Dergâhı */
function drawHacibektasComplex(
  ctx: CanvasRenderingContext2D,
  stoneMain: string,
  stoneShadow: string,
  stoneLit: string,
  treeTone: string,
  rim: string,
  detail: number,
  opacity: number,
  windTime: number
): void {
  // Bozok cut-stone courtyard walls
  ctx.fillStyle = stoneMain;
  ctx.fillRect(-96, -20, 192, 21);

  // Central stone courtyard portal (Üçler Kapısı)
  ctx.fillStyle = stoneLit;
  ctx.fillRect(-24, -40, 48, 41);

  // Pir Evi Seljuk conical türbe roof rising behind the portal
  ctx.fillStyle = stoneMain;
  ctx.fillRect(18, -46, 30, 47);
  ctx.fillStyle = stoneShadow;
  ctx.beginPath();
  ctx.moveTo(15, -46);
  ctx.lineTo(33, -76);
  ctx.lineTo(51, -46);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = stoneLit;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(33, -76);
  ctx.lineTo(33, -86);
  ctx.stroke();

  // Meydan Evi domes on left wing
  ctx.fillStyle = stoneMain;
  ctx.fillRect(-66, -30, 40, 31);
  ctx.fillStyle = stoneShadow;
  ctx.beginPath();
  ctx.arc(-54, -30, 10, Math.PI, 0);
  ctx.arc(-36, -30, 9, Math.PI, 0);
  ctx.fill();

  // Graceful Bozok poplars (kavak) swaying in clear morning air
  const drawPoplar = (px: number, h: number, w: number, phase: number) => {
    const sway = Math.sin(windTime * 1.45 + phase) * 2.8;
    ctx.fillStyle = stoneShadow;
    ctx.fillRect(px - 1, -h * 0.35, 2, h * 0.36);
    ctx.fillStyle = treeTone;
    for (let i = 0; i < 4; i++) {
      const f = i / 3;
      ctx.beginPath();
      ctx.ellipse(
        px + sway * f,
        -h * (0.38 + f * 0.52),
        w * (1 - f * 0.48),
        h * 0.19,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  };

  drawPoplar(-82, 82, 7.6, 0.4);
  drawPoplar(-68, 66, 6.2, 1.3);
  drawPoplar(74, 84, 7.8, 0.9);
  drawPoplar(88, 68, 6.4, 2.2);

  // Welcoming arched stone courtyard entrance gate
  drawWelcomingPortal(ctx, 0, 24, 32, detail, opacity, windTime, stoneLit);

  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(15, -46);
  ctx.lineTo(33, -76);
  ctx.stroke();
}
