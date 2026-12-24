import { ActiveRestPose, SittingVenue } from '../types/menzil';
import { AtmospherePalette, rgbStr } from './atmosphere';
import { CandleRenderState } from './candleRenderer';
import { renderDetailedCaveSanctuary } from './caveRenderer';
import { renderDergahCellSanctuary } from './dergahCellRenderer';
import { tryRenderDesertRetreat } from './desertRetreatRenderer';
import { computeFireFlicker, drawMeadowCampfire, drawSanctuaryDervish } from './restSceneRenderer';
import { ProceduralAssets } from './textures';
import { tryRenderTreeShade25D } from './treeShade25DRenderer';

export interface SanctuaryRenderParams {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  dpr?: number;
  sidebarOffsetPx?: number;
  cameraPanX?: number;
  venue: SittingVenue;
  dervishCenterX: number;
  dervishGroundY: number;
  dervishHeight: number;
  isPortrait: boolean;
  sunX: number;
  sunY: number;
  sunLightProgress: number; // 0 = dawn, 1 = clear bright daylight
  rainIntensity: number;
  snowIntensity: number;
  windTime: number;
  windStrength: number;
  activePose: ActiveRestPose;
  prevPose: ActiveRestPose;
  poseBlend: number;
  tesbihPhase: number;
  tesbihActive: number;
  pageTurnProgress: number;
  eatingAction: 'idle' | 'bite' | 'drink';
  eatingProgress: number;
  fireWarmBlend: number;
  isActivityRunning?: boolean;
  isSleeping?: boolean;
  onPageTurn?: () => void;
  onCaveWaterDrop?: (fillRatio: number) => void;
  sessionProgress?: number; // 0..1 continuous linear session progress (elapsed / total)
  sessionTotalSeconds?: number; // total configured session length in seconds
  candleState?: CandleRenderState;
  palette: AtmospherePalette;
  assets: ProceduralAssets;
  drawSkyBackdrop: () => void; // renders live sky, stars, sun/moon, cached cumulus clouds, god rays & birds
  drawExteriorRain: () => void; // renders live angled rain streaks
  drawExteriorSnow: () => void; // renders live 2-layer wind-drifting snow & spindrift strictly outside interiors
  drawFireflies?: () => void; // renders rare serene night fireflies in open meadows
  drawExteriorWildlife?: (horizonY: number) => void; // rare painterly outdoor wildlife behind foreground sanctuary
  drawExteriorDust?: (horizonY: number) => void; // rare dry-weather wind-lifted earth dust wisps
  onPhotoBounds?: (
    imgX: number,
    imgY: number,
    drawW: number,
    drawH: number,
    nightF: number,
    goldenF: number
  ) => void;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Draws the dervish's forked wooden staff (asa) leaning naturally against a tree trunk,
 * cave rock wall, or dergâh cell corner.
 */
function drawLeaningStaff(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  topX: number,
  topY: number,
  dH: number,
  fireGlow: number,
  palette: AtmospherePalette
): void {
  const mx = (baseX + topX) * 0.5 - dH * 0.008;
  const my = (baseY + topY) * 0.5;
  const staffW = Math.max(2.0, dH * 0.013);
  const dl = 0.45 + palette.daylightFactor * 0.55;

  ctx.save();
  ctx.lineCap = 'round';

  // Soft resting contact shadow
  ctx.strokeStyle = 'rgba(6, 5, 4, 0.34)';
  ctx.lineWidth = staffW * 1.35;
  ctx.beginPath();
  ctx.moveTo(baseX + dH * 0.008, baseY + dH * 0.006);
  ctx.quadraticCurveTo(mx + dH * 0.008, my + dH * 0.005, topX + dH * 0.006, topY + dH * 0.005);
  ctx.stroke();

  // Seasoned dark oak shaft
  ctx.strokeStyle = `rgb(${Math.round(78 * dl)}, ${Math.round(54 * dl)}, ${Math.round(35 * dl)})`;
  ctx.lineWidth = staffW;
  ctx.beginPath();
  ctx.moveTo(baseX, baseY);
  ctx.quadraticCurveTo(mx, my, topX, topY);
  ctx.stroke();

  // Characteristic natural fork prong near upper end
  const fu = 0.86;
  const mt = 1 - fu;
  const fx = mt * mt * baseX + 2 * mt * fu * mx + fu * fu * topX;
  const fy = mt * mt * baseY + 2 * mt * fu * my + fu * fu * topY;
  const dx = topX - baseX;
  const dy = topY - baseY;
  const ang = Math.atan2(dy, dx);
  const forkAng = ang - 0.52;
  const forkLen = dH * 0.058;

  ctx.lineWidth = staffW * 0.68;
  ctx.beginPath();
  ctx.moveTo(fx, fy);
  ctx.lineTo(fx + Math.cos(forkAng) * forkLen, fy + Math.sin(forkAng) * forkLen);
  ctx.stroke();

  // Warm sunlit or firelight rim along staff edge
  ctx.strokeStyle =
    fireGlow > 0.08
      ? `rgba(255, 178, 86, ${(0.45 * fireGlow).toFixed(3)})`
      : rgbStr(palette.rimLight, palette.rimIntensity * 0.45);
  ctx.lineWidth = Math.max(0.75, staffW * 0.25);
  ctx.beginPath();
  ctx.moveTo(baseX + staffW * 0.25, baseY);
  ctx.quadraticCurveTo(mx + staffW * 0.25, my, topX + staffW * 0.22, topY);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws layered distant misty mountain ridges and sweeping emerald valley hills
 * used behind both Ağaç Gölgesi (hilltop vista) and Mağara İçi (cave mouth vista).
 */
export function drawMountainValleyVista(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  horizonY: number,
  palette: AtmospherePalette
): void {
  const dl = 0.48 + palette.daylightFactor * 0.52;
  const snow = palette.snowFactor;
  const night = palette.nightFactor;

  // 1. Ultra-distant hazy mountain silhouette (softest aerial-perspective blue-shift into sky!)
  const ultraR = Math.round(lerp(palette.mistColor[0] * 0.86, 118 * dl, 0.28));
  const ultraG = Math.round(lerp(palette.mistColor[1] * 0.9, 146 * dl, 0.28));
  const ultraB = Math.round(lerp(palette.mistColor[2] * 0.96, 178 * dl, 0.34));
  const ultraGrad = ctx.createLinearGradient(0, horizonY - H * 0.19, 0, horizonY + H * 0.04);
  ultraGrad.addColorStop(
    0,
    snow > 0.1
      ? rgbStr(palette.skyHorizon, 0.78)
      : `rgba(${ultraR}, ${ultraG}, ${ultraB}, 0.74)`
  );
  ultraGrad.addColorStop(1, rgbStr(palette.mistColor, 0.88));

  ctx.fillStyle = ultraGrad;
  ctx.beginPath();
  ctx.moveTo(0, horizonY + H * 0.06);
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    const x = u * W;
    const ridge =
      Math.sin(u * 4.1 - 1.2) * H * 0.056 +
      Math.cos(u * 8.9 + 0.7) * H * 0.022 +
      Math.sin(u * 2.1 + 0.4) * H * 0.032;
    ctx.lineTo(x, horizonY - H * 0.068 - ridge);
  }
  ctx.lineTo(W, horizonY + H * 0.06);
  ctx.closePath();
  ctx.fill();

  // Inter-layer aerial valley mist #1 (between ultra-far & far ranges)
  const veil1 = ctx.createLinearGradient(0, horizonY - H * 0.12, 0, horizonY + H * 0.02);
  veil1.addColorStop(0, rgbStr(palette.mistColor, 0));
  veil1.addColorStop(0.55, rgbStr(palette.mistColor, Math.min(0.56, 0.24 + palette.mistAlpha * 0.44)));
  veil1.addColorStop(1, rgbStr(palette.mistColor, 0));
  ctx.fillStyle = veil1;
  ctx.fillRect(0, horizonY - H * 0.12, W, H * 0.14);

  // 2. Far hazy blue-slate (or snow-draped winter / moonlit) mountain range
  const baseFarR = Math.round(lerp(palette.mistColor[0] * 0.72, 92, 0.45) * dl);
  const baseFarG = Math.round(lerp(palette.mistColor[1] * 0.78, 128, 0.45) * dl);
  const baseFarB = Math.round(lerp(palette.mistColor[2] * 0.88, 152, 0.45) * dl);
  const farR = Math.round(lerp(baseFarR, palette.hillFar[0], snow * 0.82));
  const farG = Math.round(lerp(baseFarG, palette.hillFar[1], snow * 0.82));
  const farB = Math.round(lerp(baseFarB, palette.hillFar[2], snow * 0.82));

  const farGrad = ctx.createLinearGradient(0, horizonY - H * 0.14, 0, horizonY + H * 0.08);
  if (snow > 0.08) {
    farGrad.addColorStop(0, rgbStr(palette.grassHighlight, 0.92 * snow + (1 - snow) * 0.6));
    farGrad.addColorStop(0.36, `rgb(${farR}, ${farG}, ${farB})`);
    farGrad.addColorStop(1, rgbStr(palette.mistColor, 0.92));
  } else {
    farGrad.addColorStop(0, `rgb(${farR}, ${farG}, ${farB})`);
    farGrad.addColorStop(1, rgbStr(palette.mistColor, 0.92));
  }

  const farPts: { x: number; y: number }[] = [];
  ctx.fillStyle = farGrad;
  ctx.beginPath();
  ctx.moveTo(0, horizonY + H * 0.08);
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    const x = u * W;
    const ridge =
      Math.sin(u * 5.2 + 0.6) * H * 0.048 +
      Math.sin(u * 11.4 - 1.1) * H * 0.018 +
      Math.cos(u * 2.8) * H * 0.032;
    const py = horizonY - H * 0.035 - ridge;
    farPts.push({ x, y: py });
    ctx.lineTo(x, py);
  }
  ctx.lineTo(W, horizonY + H * 0.08);
  ctx.closePath();
  ctx.fill();

  // Silver-blue moonlight ridge highlight along distant mountain peaks at night
  if (night > 0.06) {
    ctx.save();
    ctx.strokeStyle = rgbStr(palette.moonLightColor, 0.36 * night);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < farPts.length; i++) {
      if (i === 0) ctx.moveTo(farPts[i].x, farPts[i].y);
      else ctx.lineTo(farPts[i].x, farPts[i].y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Inter-layer aerial valley mist #2 (separating far slate peaks from mid rolling emerald hills)
  const veil2 = ctx.createLinearGradient(0, horizonY - H * 0.06, 0, horizonY + H * 0.07);
  veil2.addColorStop(0, rgbStr(palette.mistColor, 0));
  veil2.addColorStop(0.5, rgbStr(palette.mistColor, Math.min(0.62, 0.22 + palette.mistAlpha * 0.52)));
  veil2.addColorStop(1, rgbStr(palette.mistColor, 0));
  ctx.fillStyle = veil2;
  ctx.fillRect(0, horizonY - H * 0.06, W, H * 0.13);

  // 3. Mid-distance lush green or snow-covered Anatolian hills fading into valley mist
  const midGrad = ctx.createLinearGradient(0, horizonY - H * 0.04, 0, horizonY + H * 0.22);
  midGrad.addColorStop(0, rgbStr(palette.groundFar, 0.96));
  midGrad.addColorStop(0.6, rgbStr(palette.groundMid, 0.98));
  midGrad.addColorStop(1, rgbStr(palette.groundNear, 1));

  const midPts: { x: number; y: number }[] = [];
  ctx.fillStyle = midGrad;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    const x = u * W;
    const hill =
      Math.sin(u * 3.8 - 0.9) * H * 0.036 +
      Math.cos(u * 7.6 + 0.5) * H * 0.016 -
      u * H * 0.025;
    const py = horizonY + H * 0.028 - hill;
    midPts.push({ x, y: py });
    ctx.lineTo(x, py);
  }
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();

  // Cool silver-blue moonlight rim on valley hill contour at night
  if (night > 0.06) {
    ctx.save();
    ctx.strokeStyle = rgbStr(palette.moonLightColor, 0.25 * night);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let i = 0; i < midPts.length; i++) {
      if (i === 0) ctx.moveTo(midPts[i].x, midPts[i].y);
      else ctx.lineTo(midPts[i].x, midPts[i].y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Soft foreground valley aerial perspective mist ribbon
  const mistGrad = ctx.createLinearGradient(0, horizonY - H * 0.02, 0, horizonY + H * 0.14);
  mistGrad.addColorStop(0, rgbStr(palette.mistColor, 0));
  mistGrad.addColorStop(0.45, rgbStr(palette.mistColor, palette.mistAlpha * 0.58));
  mistGrad.addColorStop(1, rgbStr(palette.mistColor, 0));
  ctx.fillStyle = mistGrad;
  ctx.fillRect(0, horizonY - H * 0.02, W, H * 0.16);
}

/**
 * ============================================================================
 * SCENE A: AĞAÇ GÖLGESİ (AĞACA YASLANMA)
 * Closer, intimate natural framing: monumental gnarled oak/plane trunk rising
 * right behind the dervish's leaning back with deep bark furrows and spreading
 * roots gripping the sloped green earth (canopy stays mostly above frame,
 * casting soft swaying dappled leaf shadows onto grass & bark — NEVER blurring
 * or washing out the dervish's lower body!). Stone-ringed campfire renders
 * cleanly IN FRONT of the aba & dervish when active.
 * ============================================================================
 */
function renderTreeShadeSanctuary(p: SanctuaryRenderParams, firePresence: number): void {
  const { ctx, W, H, dervishCenterX, dervishGroundY, dervishHeight: dH, windTime, windStrength, palette } = p;
  const horizonY = Math.round(H * (p.isPortrait ? 0.41 : 0.44));

  // 1. Live sky, volumetric sun, cumulus clouds, god rays & soaring birds
  p.drawSkyBackdrop();

  // 2. Layered misty mountains & sweeping green valleys behind the hill crest
  drawMountainValleyVista(ctx, W, H, horizonY, palette);

  // 3. Elevated foreground hilltop meadow / winter snow terrace where the ancient tree stands
  const hillTopY = dervishGroundY - dH * 0.19;
  const snow = palette.snowFactor;
  const hillGrad = ctx.createLinearGradient(0, hillTopY, 0, H);
  hillGrad.addColorStop(0.0, rgbStr(palette.groundMid));
  hillGrad.addColorStop(0.45, rgbStr(palette.groundNear));
  hillGrad.addColorStop(
    1.0,
    snow > 0.25 ? rgbStr(palette.grassBase) : rgbStr(palette.treeFoliageDark)
  );

  ctx.fillStyle = hillGrad;
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, hillTopY + dH * 0.01);
  ctx.bezierCurveTo(
    dervishCenterX - dH * 0.44,
    hillTopY - dH * 0.07,
    dervishCenterX + dH * 0.46,
    hillTopY - dH * 0.02,
    W,
    hillTopY + dH * 0.16
  );
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();

  // Soft winter snow crest sheen & cool moonlight hill rim
  if (snow > 0.05) {
    ctx.save();
    ctx.strokeStyle = rgbStr(palette.grassHighlight, 0.42 * snow);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, hillTopY + dH * 0.01);
    ctx.bezierCurveTo(
      dervishCenterX - dH * 0.44,
      hillTopY - dH * 0.07,
      dervishCenterX + dH * 0.46,
      hillTopY - dH * 0.02,
      W,
      hillTopY + dH * 0.16
    );
    ctx.stroke();
    ctx.restore();
  }

  // Rare painterly steppe wildlife passing across the open hillside behind the tree & dervish
  p.drawExteriorWildlife?.(horizonY);

  const fireGlow = 0;

  // 4. Deep cool shade pool beneath the off-frame ancient tree canopy + swaying dappled sunlight patches
  //    (Drawn strictly on the grass/snow BEFORE the aba & dervish so the dervish stays 100% crisp & opaque!)
  const shadeR = Math.round(lerp(8, 52, snow));
  const shadeG = Math.round(lerp(22, 68, snow));
  const shadeB = Math.round(lerp(10, 96, snow));
  const shadeGrad = ctx.createRadialGradient(
    dervishCenterX - dH * 0.1,
    dervishGroundY + dH * 0.03,
    dH * 0.1,
    dervishCenterX - dH * 0.02,
    dervishGroundY + dH * 0.04,
    dH * 0.94
  );
  shadeGrad.addColorStop(
    0,
    `rgba(${shadeR}, ${shadeG}, ${shadeB}, ${(0.4 * (0.5 + palette.daylightFactor * 0.5)).toFixed(3)})`
  );
  shadeGrad.addColorStop(
    0.65,
    `rgba(${shadeR}, ${shadeG}, ${shadeB}, ${(0.2 * (0.5 + palette.daylightFactor * 0.5)).toFixed(3)})`
  );
  shadeGrad.addColorStop(1, `rgba(${shadeR}, ${shadeG}, ${shadeB}, 0)`);
  ctx.fillStyle = shadeGrad;
  ctx.beginPath();
  ctx.ellipse(dervishCenterX - dH * 0.05, dervishGroundY + dH * 0.04, dH * 0.92, dH * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  // Dappled golden sunlight spots filtering through high off-frame leaves onto surrounding hilltop grass
  const dappleAlpha =
    (0.15 + palette.rimIntensity * 0.11) *
    (1 - p.rainIntensity * 0.75) *
    (1 - palette.nightFactor * 0.82) *
    (1 - snow * 0.7);
  if (dappleAlpha > 0.02) {
    ctx.save();
    const grassSpots = [
      { ox: 0.46, oy: -0.05, rx: 0.14, ry: 0.042, ph: 0.5 },
      { ox: 0.68, oy: 0.06, rx: 0.16, ry: 0.046, ph: 1.9 },
      { ox: -0.58, oy: 0.08, rx: 0.13, ry: 0.038, ph: 3.2 },
      { ox: 0.28, oy: 0.17, rx: 0.15, ry: 0.042, ph: 4.6 },
      { ox: -0.26, oy: 0.18, rx: 0.12, ry: 0.036, ph: 5.4 },
    ];
    for (const sp of grassSpots) {
      const dx = Math.sin(windTime * 1.4 + sp.ph) * dH * 0.016 * windStrength;
      const dy = Math.cos(windTime * 1.15 + sp.ph) * dH * 0.007 * windStrength;
      const sx = dervishCenterX + sp.ox * dH + dx;
      const sy = dervishGroundY + sp.oy * dH + dy;
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, sp.rx * dH);
      g.addColorStop(0, rgbStr(palette.sunHaloInner, dappleAlpha));
      g.addColorStop(1, rgbStr(palette.sunHaloInner, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(sx, sy, sp.rx * dH, sp.ry * dH, -0.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Subtle angled sunlight shafts filtering gently down through high canopy leaves (painterly, non-glaring)
    const canopyRayAlpha = dappleAlpha * 0.42 * palette.sunAlpha;
    if (canopyRayAlpha > 0.015) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const shafts = [
        { topX: dervishCenterX + dH * 0.08, botX: dervishCenterX + dH * 0.44, topW: dH * 0.12, botW: dH * 0.24, ph: 0.4 },
        { topX: dervishCenterX + dH * 0.34, botX: dervishCenterX + dH * 0.72, topW: dH * 0.14, botW: dH * 0.28, ph: 1.9 },
        { topX: dervishCenterX - dH * 0.58, botX: dervishCenterX - dH * 0.26, topW: dH * 0.1, botW: dH * 0.2, ph: 3.1 },
      ];
      for (const sh of shafts) {
        const sway = Math.sin(windTime * 0.52 + sh.ph) * dH * 0.03 * windStrength;
        const breathe = 0.72 + 0.28 * Math.sin(windTime * 0.38 + sh.ph * 1.4);
        const a = Math.min(0.085, canopyRayAlpha * breathe);
        const g = ctx.createLinearGradient(sh.topX, 0, sh.botX + sway, dervishGroundY + dH * 0.1);
        g.addColorStop(0, rgbStr(palette.sunCore, a));
        g.addColorStop(0.55, rgbStr(palette.sunHaloInner, a * 0.48));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(sh.topX - sh.topW * 0.5, 0);
        ctx.lineTo(sh.topX + sh.topW * 0.5, 0);
        ctx.lineTo(sh.botX + sway + sh.botW * 0.5, dervishGroundY + dH * 0.12);
        ctx.lineTo(sh.botX + sway - sh.botW * 0.5, dervishGroundY + dH * 0.12);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // 5. Monumental thick ancient oak/plane trunk rising FLUSH against the dervish's leaning back
  //    (Closer framing: upper canopy stays above viewport, roots locked directly onto the same ground plane as the aba!)
  const trunkX = dervishCenterX - dH * 0.275;
  const trunkBaseY = dervishGroundY + dH * 0.014;
  const trunkW = dH * 0.44;
  const barkDl = 0.42 + palette.daylightFactor * 0.58;

  const barkDeep = `rgb(${Math.round(38 * barkDl)}, ${Math.round(28 * barkDl)}, ${Math.round(20 * barkDl)})`;
  const barkDark = `rgb(${Math.round(56 * barkDl)}, ${Math.round(42 * barkDl)}, ${Math.round(30 * barkDl)})`;
  const barkMid = `rgb(${Math.round(86 * barkDl)}, ${Math.round(65 * barkDl)}, ${Math.round(46 * barkDl)})`;
  const barkLit = `rgb(${Math.round(122 * barkDl)}, ${Math.round(95 * barkDl)}, ${Math.round(68 * barkDl)})`;

  // Ground contact shadow hugging the spreading ancient roots and merging seamlessly under the aba
  ctx.fillStyle = 'rgba(7, 16, 7, 0.50)';
  ctx.beginPath();
  ctx.ellipse(trunkX - trunkW * 0.02, trunkBaseY + dH * 0.018, trunkW * 1.02, dH * 0.068, -0.03, 0, Math.PI * 2);
  ctx.fill();

  const trunkGrad = ctx.createLinearGradient(trunkX - trunkW * 0.65, 0, trunkX + trunkW * 0.56, 0);
  trunkGrad.addColorStop(0.0, barkDeep);
  trunkGrad.addColorStop(0.32, barkDark);
  trunkGrad.addColorStop(0.72, barkMid);
  trunkGrad.addColorStop(0.95, barkLit);
  trunkGrad.addColorStop(1.0, barkMid);

  const buildTrunkPath = () => {
    ctx.beginPath();
    // Wide left gnarled root buttress gripping the green earth
    ctx.moveTo(trunkX - trunkW * 1.04, trunkBaseY + dH * 0.035);
    ctx.bezierCurveTo(
      trunkX - trunkW * 0.7,
      trunkBaseY - dH * 0.06,
      trunkX - trunkW * 0.56,
      trunkBaseY - dH * 0.32,
      trunkX - trunkW * 0.52,
      -dH * 0.25
    );
    // Right trunk face descending snugly past the dervish's leaning back into curved root flare
    ctx.lineTo(trunkX + trunkW * 0.48, -dH * 0.25);
    ctx.bezierCurveTo(
      trunkX + trunkW * 0.42,
      trunkBaseY - dH * 0.56,
      trunkX + trunkW * 0.43,
      trunkBaseY - dH * 0.16,
      trunkX + trunkW * 0.68,
      trunkBaseY + dH * 0.02
    );
    // Undulating foreground root contour hugging the grass
    ctx.bezierCurveTo(
      trunkX + trunkW * 0.28,
      trunkBaseY + dH * 0.065,
      trunkX - trunkW * 0.26,
      trunkBaseY + dH * 0.055,
      trunkX - trunkW * 1.04,
      trunkBaseY + dH * 0.035
    );
    ctx.closePath();
  };

  buildTrunkPath();
  ctx.fillStyle = trunkGrad;
  ctx.fill();

  // Clipped rich vertical furrowed bark ridges, knot hollows, mossy roots & firelight bounce
  ctx.save();
  buildTrunkPath();
  ctx.clip();

  // Deep gnarled bark furrows
  ctx.lineCap = 'round';
  for (let i = -5; i <= 4; i++) {
    const gx = trunkX + i * trunkW * 0.11;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(20, 14, 9, 0.44)' : 'rgba(28, 19, 12, 0.32)';
    ctx.lineWidth = Math.max(1.4, dH * (i % 2 === 0 ? 0.01 : 0.0065));
    ctx.beginPath();
    ctx.moveTo(gx, -dH * 0.15);
    ctx.bezierCurveTo(
      gx + Math.sin(i * 1.7) * dH * 0.02,
      trunkBaseY - dH * 0.65,
      gx - Math.cos(i * 1.3) * dH * 0.022,
      trunkBaseY - dH * 0.28,
      gx + i * dH * 0.024,
      trunkBaseY + dH * 0.06
    );
    ctx.stroke();

    // Sunlit warm ridge edge right beside dark bark crevices
    if (i > -2) {
      ctx.strokeStyle = `rgba(156, 124, 90, ${(0.22 * barkDl).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.8, dH * 0.004);
      ctx.beginPath();
      ctx.moveTo(gx + dH * 0.007, -dH * 0.12);
      ctx.bezierCurveTo(
        gx + dH * 0.007 + Math.sin(i * 1.7) * dH * 0.02,
        trunkBaseY - dH * 0.65,
        gx + dH * 0.007 - Math.cos(i * 1.3) * dH * 0.022,
        trunkBaseY - dH * 0.28,
        gx + dH * 0.007 + i * dH * 0.024,
        trunkBaseY + dH * 0.05
      );
      ctx.stroke();
    }
  }

  // Organic gnarled root moss (summer) or clinging winter snow pocket (winter) near ground
  ctx.fillStyle =
    snow > 0.35
      ? rgbStr(palette.grassHighlight, 0.52 * snow)
      : `rgba(54, 92, 42, ${(0.34 * barkDl).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(trunkX - trunkW * 0.34, trunkBaseY - dH * 0.015, trunkW * 0.32, dH * 0.085, -0.18, 0, Math.PI * 2);
  ctx.fill();

  // Subtle swaying dappled leaf-shadow bands across the upper bark
  if (dappleAlpha > 0.02) {
    const barkDapple = Math.sin(windTime * 1.35) * dH * 0.014 * windStrength;
    ctx.fillStyle = rgbStr(palette.sunHaloInner, dappleAlpha * 0.55);
    ctx.beginPath();
    ctx.ellipse(trunkX + trunkW * 0.2 + barkDapple, trunkBaseY - dH * 0.68, trunkW * 0.26, dH * 0.06, -0.25, 0, Math.PI * 2);
    ctx.ellipse(trunkX + trunkW * 0.24 - barkDapple * 0.7, trunkBaseY - dH * 0.42, trunkW * 0.2, dH * 0.05, -0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Grounded vertical contact shadow right along the right bark edge where the dervish leans his back
  ctx.fillStyle = 'rgba(10, 8, 5, 0.42)';
  ctx.beginPath();
  ctx.ellipse(
    trunkX + trunkW * 0.42,
    dervishGroundY - dH * 0.17,
    trunkW * 0.14,
    dH * 0.16,
    0.04,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.restore();

  // Subtle high-frame corner hint of an ancient bough & a few sunlit leaves only at the very top edge
  // (keeps full open sky & valley vista uncluttered — NO zoomed-out giant ovals!)
  const topSway = Math.sin(windTime * 1.4) * dH * 0.01 * windStrength;
  ctx.save();
  ctx.fillStyle = rgbStr(palette.treeFoliageDark, 0.88);
  ctx.beginPath();
  ctx.ellipse(trunkX + trunkW * 0.65 + topSway, -dH * 0.05, dH * 0.34, dH * 0.11, 0.12, 0, Math.PI * 2);
  ctx.ellipse(trunkX + trunkW * 1.25 + topSway * 1.2, -dH * 0.06, dH * 0.28, dH * 0.09, 0.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = rgbStr(palette.treeFoliageMid, 0.82);
  ctx.beginPath();
  ctx.ellipse(trunkX + trunkW * 0.8 + topSway, -dH * 0.06, dH * 0.26, dH * 0.08, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 6. Wooden forked staff leaning naturally against the thick tree trunk
  drawLeaningStaff(
    ctx,
    trunkX + trunkW * 0.52,
    dervishGroundY + dH * 0.015,
    trunkX + trunkW * 0.3,
    dervishGroundY - dH * 0.82,
    dH,
    fireGlow,
    palette
  );

  // 7. 100% Opaque, razor-sharp dervish leaning his back naturally against the tree trunk!
  drawSanctuaryDervish({
    ctx,
    centerX: dervishCenterX,
    groundY: dervishGroundY,
    height: dH,
    restAnimT: 1,
    activePose: p.activePose,
    prevPose: p.prevPose,
    poseBlend: p.poseBlend,
    tesbihPhase: p.tesbihPhase,
    tesbihActive: p.tesbihActive,
    pageTurnProgress: p.pageTurnProgress,
    eatingAction: p.eatingAction,
    eatingProgress: p.eatingProgress,
    fireWarmBlend: p.fireWarmBlend,
    fireIgniteT: 0,
    venue: 'agac_golgesi',
    externalFireGlow: 0,
    windTime,
    windStrength,
    sunX: p.sunX,
    sunY: p.sunY,
    palette,
    assets: p.assets,
  });

  // 7b. Lush foreground hilltop grass tufts & tiny wildflowers curving UP OVER the aba's front & side rims!
  //     (Drawn strictly AFTER drawSanctuaryDervish so the wool cloth sits organically nestled inside the meadow grass!)
  {
    const abaCenterX = dervishCenterX + dH * 0.01;
    const abaFrontY = dervishGroundY + dH * 0.036;
    const abaHalfW = dH * 0.44;
    const grassDl = 0.48 + palette.daylightFactor * 0.52;

    const rimTufts = [
      { ox: -1.03, oy: -0.014, h: 0.056, lean: -0.016, tone: 0 },
      { ox: -0.94, oy: -0.002, h: 0.044, lean: 0.011, tone: 1 },
      { ox: -0.84, oy: 0.008, h: 0.052, lean: -0.009, tone: 2 },
      { ox: -0.74, oy: 0.012, h: 0.038, lean: 0.012, tone: 0 },
      { ox: -0.62, oy: 0.016, h: 0.048, lean: -0.010, tone: 1 },
      { ox: -0.50, oy: 0.018, h: 0.034, lean: 0.009, tone: 2 },
      { ox: -0.38, oy: 0.016, h: 0.042, lean: -0.008, tone: 0 },
      { ox: -0.26, oy: 0.015, h: 0.032, lean: 0.010, tone: 1 },
      { ox: -0.14, oy: 0.017, h: 0.039, lean: -0.007, tone: 0 },
      { ox: -0.02, oy: 0.015, h: 0.030, lean: 0.008, tone: 2 },
      { ox: 0.11, oy: 0.014, h: 0.036, lean: -0.009, tone: 1 },
      { ox: 0.24, oy: 0.017, h: 0.044, lean: 0.011, tone: 0 },
      { ox: 0.36, oy: 0.019, h: 0.035, lean: -0.008, tone: 2 },
      { ox: 0.48, oy: 0.016, h: 0.047, lean: 0.010, tone: 1 },
      { ox: 0.60, oy: 0.014, h: 0.038, lean: -0.011, tone: 0 },
      { ox: 0.72, oy: 0.010, h: 0.050, lean: 0.013, tone: 2 },
      { ox: 0.84, oy: 0.004, h: 0.042, lean: -0.009, tone: 1 },
      { ox: 0.94, oy: -0.004, h: 0.054, lean: 0.014, tone: 0 },
      { ox: 1.03, oy: -0.012, h: 0.046, lean: 0.018, tone: 1 },
      // Extra cluster right where the ancient oak root meets the left cloth fold
      { ox: -1.12, oy: -0.020, h: 0.062, lean: -0.012, tone: 0 },
      { ox: -1.07, oy: -0.006, h: 0.048, lean: 0.010, tone: 2 },
      { ox: 0.99, oy: 0.006, h: 0.039, lean: -0.010, tone: 2 },
    ];

    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < rimTufts.length; i++) {
      const t = rimTufts[i];
      const bx = abaCenterX + t.ox * abaHalfW;
      const by = abaFrontY + t.oy * dH;
      const bh = dH * t.h;
      const sway = Math.sin(windTime * (2.1 + windStrength * 0.5) + i * 1.37) * dH * 0.012 * windStrength;
      const tx = bx + t.lean * dH + sway;
      const ty = by - bh;

      if (snow > 0.12) {
        const dryDl = 0.48 + palette.daylightFactor * 0.48;
        ctx.strokeStyle =
          t.tone === 0
            ? `rgba(${Math.round(108 * dryDl)}, ${Math.round(94 * dryDl)}, ${Math.round(78 * dryDl)}, 0.86)`
            : t.tone === 1
              ? `rgba(${Math.round(138 * dryDl)}, ${Math.round(124 * dryDl)}, ${Math.round(104 * dryDl)}, 0.84)`
              : `rgba(${Math.round(196 * dryDl)}, ${Math.round(202 * dryDl)}, ${Math.round(210 * dryDl)}, 0.72)`;
      } else if (t.tone === 0) {
        ctx.strokeStyle = rgbStr(palette.treeFoliageDark, 0.92);
      } else if (t.tone === 1) {
        ctx.strokeStyle = rgbStr(palette.groundNear, 0.94);
      } else {
        ctx.strokeStyle = rgbStr(palette.treeFoliageMid, 0.9);
      }
      ctx.lineWidth = Math.max(1.25, dH * 0.0072);
      ctx.beginPath();
      ctx.moveTo(bx, by + dH * 0.004);
      ctx.quadraticCurveTo(bx + sway * 0.35 + t.lean * dH * 0.3, by - bh * 0.52, tx, ty);
      ctx.stroke();

      // Secondary thinner sister blade sprouting from same root clump
      if (i % 2 === 0) {
        ctx.lineWidth = Math.max(0.95, dH * 0.005);
        ctx.beginPath();
        ctx.moveTo(bx + dH * 0.005, by + dH * 0.005);
        ctx.quadraticCurveTo(
          bx + sway * 0.25 - t.lean * dH * 0.4,
          by - bh * 0.44,
          bx - t.lean * dH * 0.85 + sway * 0.85,
          by - bh * 0.78
        );
        ctx.stroke();
      }
    }

    // Soft snow-drift rim hugging the aba front & left root edges in winter (aba stays nestled in snow, never floating!)
    if (snow > 0.05) {
      const snowDriftAlpha = snow * 0.88;
      ctx.fillStyle = rgbStr(palette.grassHighlight, snowDriftAlpha);
      const drifts = [
        { ox: -1.04, oy: -0.002, rx: 0.18, ry: 0.022 },
        { ox: -0.78, oy: 0.012, rx: 0.21, ry: 0.019 },
        { ox: -0.44, oy: 0.018, rx: 0.24, ry: 0.017 },
        { ox: -0.06, oy: 0.016, rx: 0.22, ry: 0.016 },
        { ox: 0.34, oy: 0.017, rx: 0.24, ry: 0.018 },
        { ox: 0.74, oy: 0.011, rx: 0.21, ry: 0.019 },
        { ox: 0.99, oy: -0.004, rx: 0.16, ry: 0.021 },
      ];
      for (const dr of drifts) {
        ctx.beginPath();
        ctx.ellipse(
          abaCenterX + dr.ox * abaHalfW,
          abaFrontY + dr.oy * dH,
          abaHalfW * dr.rx,
          dH * dr.ry,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }

    // STRICT ZERO-FLOWER WINTER RULE: 4 delicate meadow wildflowers ONLY when snow <= 0.08!
    if (snow <= 0.08) {
      ctx.globalAlpha = Math.max(0, 1 - snow * 12);
      const wildflowers = [
        { ox: -0.88, oy: 0.006, h: 0.044, color: `rgb(${Math.round(244 * grassDl)}, ${Math.round(238 * grassDl)}, ${Math.round(212 * grassDl)})` },
        { ox: -0.44, oy: 0.017, h: 0.036, color: `rgb(${Math.round(238 * grassDl)}, ${Math.round(202 * grassDl)}, ${Math.round(86 * grassDl)})` },
        { ox: 0.32, oy: 0.018, h: 0.038, color: `rgb(${Math.round(244 * grassDl)}, ${Math.round(238 * grassDl)}, ${Math.round(212 * grassDl)})` },
        { ox: 0.78, oy: 0.008, h: 0.045, color: `rgb(${Math.round(238 * grassDl)}, ${Math.round(202 * grassDl)}, ${Math.round(86 * grassDl)})` },
      ];
      for (let f = 0; f < wildflowers.length; f++) {
        const fl = wildflowers[f];
        const fx = abaCenterX + fl.ox * abaHalfW;
        const fy = abaFrontY + fl.oy * dH;
        const sway = Math.sin(windTime * 2.2 + f * 2.4) * dH * 0.01 * windStrength;
        const headX = fx + sway;
        const headY = fy - dH * fl.h;

        ctx.strokeStyle = rgbStr(palette.treeFoliageDark, 0.86);
        ctx.lineWidth = Math.max(0.9, dH * 0.0042);
        ctx.beginPath();
        ctx.moveTo(fx, fy + dH * 0.003);
        ctx.quadraticCurveTo(fx + sway * 0.4, fy - dH * fl.h * 0.5, headX, headY);
        ctx.stroke();

        ctx.fillStyle = fl.color;
        ctx.beginPath();
        ctx.arc(headX, headY, Math.max(1.5, dH * 0.0075), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 8. Foreground wind-swaying hilltop grass tufts (dry frosted winter stalks in snow!) strictly along very bottom edge of viewport
  ctx.save();
  ctx.lineCap = 'round';
  const tuftCount = p.isPortrait ? 14 : 22;
  const winterDl = 0.48 + palette.daylightFactor * 0.48;
  for (let i = 0; i < tuftCount; i++) {
    const bx = (i / (tuftCount - 1)) * W + Math.sin(i * 7.3) * 18;
    const by = H + 6;
    const bh = dH * (0.11 + (i % 4) * 0.032) * (snow > 0.12 ? 0.78 : 1.0);
    const sway = Math.sin(windTime * (1.8 + windStrength * 0.45) + i * 1.1) * dH * 0.03 * windStrength;
    ctx.strokeStyle =
      snow > 0.12
        ? i % 3 === 0
          ? `rgba(${Math.round(188 * winterDl)}, ${Math.round(196 * winterDl)}, ${Math.round(206 * winterDl)}, 0.72)`
          : `rgba(${Math.round(112 * winterDl)}, ${Math.round(98 * winterDl)}, ${Math.round(82 * winterDl)}, 0.78)`
        : rgbStr(palette.treeFoliageDark, 0.82);
    ctx.lineWidth = Math.max(1.4, dH * 0.009);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + sway * 0.45, by - bh * 0.55, bx + sway, by - bh);
    ctx.stroke();
  }
  ctx.restore();

  // Rare dry-weather wind-lifted earth dust wisps across open hilltop
  p.drawExteriorDust?.(horizonY);

  // Rare gentle night fireflies drifting around the open hilltop (non-winter nights only)
  p.drawFireflies?.();

  // Exterior rain & snow fall naturally across the open hilltop
  if (p.rainIntensity > 0.015) {
    p.drawExteriorRain();
  }
  if (p.snowIntensity > 0.015) {
    p.drawExteriorSnow();
  }
}

/**
 * Master entry point rendering the chosen contemplative sanctuary scene
 * (Ağaç Gölgesi, Mağara İçi, or Dergâh Hücresi) with the anatomically seated/reclining dervish.
 */
export function renderSanctuaryScene(params: SanctuaryRenderParams): void {
  switch (params.venue) {
    case 'magara':
      renderDetailedCaveSanctuary(params, drawMountainValleyVista, drawLeaningStaff);
      break;
    case 'dergah_hucresi':
      renderDergahCellSanctuary(params, drawLeaningStaff);
      break;
    case 'col_inzivasi':
      tryRenderDesertRetreat(params);
      break;
    case 'agac_golgesi':
    default:
      // Never draw procedural vector fallback while photo background is loading/decoding
      tryRenderTreeShade25D(params);
      break;
  }
}
