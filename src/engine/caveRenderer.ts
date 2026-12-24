import { AtmospherePalette, rgbStr } from './atmosphere';
import { getCachedImage, MAGARA_3P_BG_URL } from './imageCache';
import {
  drawDriftingSkyClouds,
  PerchingBirdController,
  prefersReducedMotion,
  sampleCalmBreathingEnvelope,
} from './natureLifeRenderer';
import {
  drawCave3PBushWindRustle,
  drawCaveValleyMountainCloudShadow,
  renderCave3PLivingFireAndAtmosphere,
} from './caveAtmosphere';
import { computeFireFlicker, drawMeadowCampfire, drawSanctuaryDervish } from './restSceneRenderer';
import { SanctuaryRenderParams } from './sanctuaryRenderer';
import {
  computePanoramicCoverStageRect,
  drawCroppedCoverImage,
  resolveVenueFocalPoint,
} from './sceneStageMath';
import { isMobileOrNativePlatform } from '../utils/nativeBridge';

const cavePerchingBird = new PerchingBirdController(2027, 19);

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function createSeededRand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Point2D {
  x: number;
  y: number;
}

interface CaveGeometry {
  mouthPts: Point2D[];
  mouthLeftX: number;
  mouthRightX: number;
  mouthTopY: number;
  floorTopY: number;
  dripSourceX: number;
  dripSourceY: number;
  puddleX: number;
  puddleY: number;
  puddleRX: number;
  puddleRY: number;
}

interface CaveCache {
  canvas: HTMLCanvasElement;
  key: string;
  geom: CaveGeometry;
}

let cachedCave: CaveCache | null = null;
let cachedCaveFireSprite: HTMLCanvasElement | null = null;

function getCaveFireSprite(): HTMLCanvasElement {
  if (cachedCaveFireSprite) return cachedCaveFireSprite;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 3, h, h, h);
    grad.addColorStop(0.0, 'rgba(255, 206, 108, 0.92)');
    grad.addColorStop(0.25, 'rgba(255, 142, 44, 0.54)');
    grad.addColorStop(0.58, 'rgba(214, 88, 18, 0.22)');
    grad.addColorStop(1.0, 'rgba(140, 42, 8, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedCaveFireSprite = c;
  return c;
}

/** Builds an organic jagged fractured limestone cave mouth polygon */
function buildMouthPolygon(
  W: number,
  H: number,
  dervishCenterX: number,
  dervishGroundY: number,
  dH: number,
  isPortrait: boolean
): CaveGeometry {
  const mouthLeftX = Math.max(W * 0.06, dervishCenterX - dH * (isPortrait ? 0.22 : 0.24));
  const mouthRightX = Math.min(W * 0.95, dervishCenterX + dH * (isPortrait ? 0.68 : 1.06));
  const mouthTopY = Math.max(H * 0.09, dervishGroundY - dH * (isPortrait ? 1.02 : 0.96));
  const floorTopY = dervishGroundY - dH * 0.115;

  const mw = mouthRightX - mouthLeftX;
  const mh = floorTopY - mouthTopY;

  // Hand-sculpted craggy fractured stone arch silhouette (NOT a smooth artificial oval!)
  const raw: Array<[number, number]> = [
    [0.02, 1.02],
    [-0.03, 0.84],
    [-0.01, 0.65],
    [0.03, 0.48],
    [0.08, 0.31],
    [0.16, 0.18],
    [0.25, 0.11],
    [0.35, 0.04],
    [0.46, 0.02],
    [0.55, 0.06], // slight natural rock overhang ledge
    [0.64, 0.01],
    [0.75, 0.07],
    [0.85, 0.17],
    [0.93, 0.32],
    [0.98, 0.49],
    [1.02, 0.68],
    [0.99, 0.88],
    [0.94, 1.05],
    [0.72, 1.04],
    [0.48, 1.01],
    [0.24, 1.04],
  ];

  const mouthPts: Point2D[] = raw.map(([u, v]) => ({
    x: mouthLeftX + u * mw,
    y: mouthTopY + v * mh,
  }));

  // Shaded water puddle tucked into a rocky hollow on the right-side cavern floor + stalactite directly above it!
  const puddleX = Math.min(W - dH * 0.18, mouthRightX - mw * 0.08);
  const puddleY = Math.min(H - dH * 0.08, dervishGroundY + dH * 0.045);
  const puddleRX = Math.max(24, dH * 0.155);
  const puddleRY = Math.max(8, dH * 0.038);

  const dripSourceX = puddleX - dH * 0.01;
  const dripSourceY = mouthTopY + mh * 0.28;

  return {
    mouthPts,
    mouthLeftX,
    mouthRightX,
    mouthTopY,
    floorTopY,
    dripSourceX,
    dripSourceY,
    puddleX,
    puddleY,
    puddleRX,
    puddleRY,
  };
}

function tracePolygon(ctx: CanvasRenderingContext2D, pts: Point2D[]): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
}

function traceCaveFrameCutout(ctx: CanvasRenderingContext2D, W: number, H: number, pts: Point2D[]): void {
  ctx.beginPath();
  // Outer viewport clockwise
  ctx.moveTo(0, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  // Inner cave mouth counter-clockwise
  if (pts.length > 0) {
    ctx.moveTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    for (let i = pts.length - 2; i >= 0; i--) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();
  }
}

/**
 * Draws realistic natural cave stalactites hanging from the upper fractured vault
 * with mineral striations and damp tip sheen.
 */
function drawCeilingStalactites(
  ctx: CanvasRenderingContext2D,
  geom: CaveGeometry,
  dH: number,
  dl: number
): void {
  const { mouthLeftX, mouthRightX, mouthTopY, dripSourceX, dripSourceY } = geom;
  const mw = mouthRightX - mouthLeftX;

  const stalactites: Array<{ x: number; topY: number; len: number; baseW: number; damp: boolean }> = [
    { x: mouthLeftX + mw * 0.14, topY: mouthTopY + dH * 0.06, len: dH * 0.15, baseW: dH * 0.042, damp: false },
    { x: mouthLeftX + mw * 0.21, topY: mouthTopY + dH * 0.03, len: dH * 0.11, baseW: dH * 0.028, damp: true },
    { x: mouthLeftX + mw * 0.44, topY: mouthTopY - dH * 0.01, len: dH * 0.14, baseW: dH * 0.038, damp: true },
    { x: mouthLeftX + mw * 0.56, topY: mouthTopY + dH * 0.02, len: dH * 0.19, baseW: dH * 0.046, damp: true },
    { x: mouthLeftX + mw * 0.74, topY: mouthTopY + dH * 0.03, len: dH * 0.13, baseW: dH * 0.035, damp: false },
    // Primary dripping stalactite positioned directly above the shaded floor puddle!
    {
      x: dripSourceX,
      topY: dripSourceY - dH * 0.21,
      len: dH * 0.21,
      baseW: dH * 0.052,
      damp: true,
    },
    { x: dripSourceX + dH * 0.075, topY: dripSourceY - dH * 0.24, len: dH * 0.14, baseW: dH * 0.034, damp: false },
  ];

  ctx.save();
  for (const st of stalactites) {
    const grad = ctx.createLinearGradient(st.x - st.baseW * 0.5, st.topY, st.x + st.baseW * 0.5, st.topY + st.len);
    grad.addColorStop(0.0, `rgb(${Math.round(34 * dl)}, ${Math.round(32 * dl)}, ${Math.round(29 * dl)})`);
    grad.addColorStop(0.55, `rgb(${Math.round(62 * dl)}, ${Math.round(58 * dl)}, ${Math.round(51 * dl)})`);
    grad.addColorStop(1.0, `rgb(${Math.round(84 * dl)}, ${Math.round(78 * dl)}, ${Math.round(68 * dl)})`);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(st.x - st.baseW * 0.62, st.topY);
    ctx.lineTo(st.x + st.baseW * 0.58, st.topY);
    ctx.quadraticCurveTo(st.x + st.baseW * 0.24, st.topY + st.len * 0.48, st.x + st.baseW * 0.08, st.topY + st.len * 0.85);
    ctx.quadraticCurveTo(st.x + 1, st.topY + st.len * 1.02, st.x - st.baseW * 0.07, st.topY + st.len * 0.84);
    ctx.quadraticCurveTo(st.x - st.baseW * 0.28, st.topY + st.len * 0.45, st.x - st.baseW * 0.62, st.topY);
    ctx.closePath();
    ctx.fill();

    // Subtle dark shadow crease on cavern-facing side
    ctx.strokeStyle = 'rgba(10, 9, 8, 0.52)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(st.x - st.baseW * 0.28, st.topY + st.len * 0.12);
    ctx.lineTo(st.x - st.baseW * 0.04, st.topY + st.len * 0.88);
    ctx.stroke();

    // Glistening wet mineral sheen along damp stalactite edge
    if (st.damp) {
      ctx.strokeStyle = `rgba(218, 224, 212, ${(0.24 * dl).toFixed(3)})`;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(st.x + st.baseW * 0.16, st.topY + st.len * 0.22);
      ctx.lineTo(st.x + st.baseW * 0.03, st.topY + st.len * 0.92);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Builds the entire static multi-layered natural limestone cave (stratified stone walls,
 * damp mineral glints, hanging stalactites, mouth moss, uneven rocky-earth floor, scattered pebbles,
 * and shaded puddle basin) into an offscreen cache canvas -> steady 60 FPS!
 */
function ensureCachedCave(
  W: number,
  H: number,
  dpr: number,
  dervishCenterX: number,
  dervishGroundY: number,
  dH: number,
  isPortrait: boolean,
  dlQuantized: number
): CaveCache {
  const key = `${Math.round(W)}x${Math.round(H)}@${dpr.toFixed(2)}|${Math.round(dervishCenterX)}|${Math.round(dervishGroundY)}|${Math.round(dH)}|${isPortrait ? 'P' : 'L'}|${dlQuantized}`;
  if (cachedCave && cachedCave.key === key) {
    return cachedCave;
  }

  const dl = 0.34 + (dlQuantized / 6) * 0.48;
  const geom = buildMouthPolygon(W, H, dervishCenterX, dervishGroundY, dH, isPortrait);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(W * dpr));
  c.height = Math.max(1, Math.round(H * dpr));

  const ctx = c.getContext('2d');
  if (!ctx) {
    cachedCave = { canvas: c, key, geom };
    return cachedCave;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const rand = createSeededRand(99317);

  // =========================================================================
  // 1. UNEVEN NATURAL STONE & PACKED-EARTH CAVE FLOOR (NEVER A FLAT LINE!)
  // =========================================================================
  const floorTopY = geom.floorTopY;
  const floorPts: Point2D[] = [
    { x: 0, y: H },
    { x: 0, y: floorTopY - dH * 0.055 },
    { x: W * 0.14, y: floorTopY - dH * 0.03 },
    { x: dervishCenterX - dH * 0.28, y: floorTopY - dH * 0.012 },
    { x: dervishCenterX + dH * 0.12, y: floorTopY - dH * 0.026 },
    { x: dervishCenterX + dH * 0.46, y: floorTopY + dH * 0.008 },
    { x: W * 0.84, y: floorTopY + dH * 0.042 },
    { x: W, y: floorTopY + dH * 0.068 },
    { x: W, y: H },
  ];

  const floorGrad = ctx.createLinearGradient(0, floorTopY - dH * 0.06, 0, H);
  floorGrad.addColorStop(0.0, `rgb(${Math.round(108 * dl)}, ${Math.round(98 * dl)}, ${Math.round(85 * dl)})`);
  floorGrad.addColorStop(0.24, `rgb(${Math.round(74 * dl)}, ${Math.round(67 * dl)}, ${Math.round(58 * dl)})`);
  floorGrad.addColorStop(0.62, `rgb(${Math.round(44 * dl)}, ${Math.round(40 * dl)}, ${Math.round(36 * dl)})`);
  floorGrad.addColorStop(1.0, `rgb(${Math.round(20 * dl)}, ${Math.round(18 * dl)}, ${Math.round(16 * dl)})`);

  ctx.save();
  tracePolygon(ctx, floorPts);
  ctx.fillStyle = floorGrad;
  ctx.fill();
  ctx.clip();

  // Layered geological stone floor slabs, dust undulations & cracked earth veins
  for (let i = 0; i < 18; i++) {
    const sx = rand() * W;
    const sy = floorTopY + rand() * (H - floorTopY);
    const rx = 28 + rand() * 95;
    const ry = 6 + rand() * 18;
    const shade = rand() > 0.5 ? 1 : -1;
    ctx.fillStyle =
      shade > 0
        ? `rgba(${Math.round(118 * dl)}, ${Math.round(106 * dl)}, ${Math.round(92 * dl)}, 0.18)`
        : 'rgba(10, 9, 8, 0.24)';
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx, ry, (rand() - 0.5) * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle floor rock fracture cracks
  ctx.strokeStyle = 'rgba(10, 9, 8, 0.36)';
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 10; i++) {
    const cx = rand() * W;
    const cy = floorTopY + 10 + rand() * (H - floorTopY - 24);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + (rand() - 0.5) * 58, cy + (rand() - 0.5) * 14);
    ctx.lineTo(cx + (rand() - 0.5) * 95, cy + (rand() - 0.5) * 22);
    ctx.stroke();
  }

  // Scattered angular cave fieldstones & gravel pebbles (clear of dervish seat center!)
  for (let i = 0; i < 42; i++) {
    const px = rand() * W;
    const py = floorTopY + 4 + Math.pow(rand(), 0.85) * (H - floorTopY - 12);
    // Leave packed-earth seat clear right beneath the dervish's aba
    if (Math.abs(px - dervishCenterX) < dH * 0.36 && Math.abs(py - dervishGroundY) < dH * 0.08) {
      continue;
    }
    const depthScale = 0.55 + ((py - floorTopY) / Math.max(40, H - floorTopY)) * 1.15;
    const isCorner = px < W * 0.24 || px > W * 0.72 || py > dervishGroundY + dH * 0.1;
    const r = (isCorner ? 4.5 + rand() * 12 : 1.8 + rand() * 4.5) * depthScale;
    const ry = r * (0.42 + rand() * 0.22);

    // Pebble contact shadow
    ctx.fillStyle = 'rgba(6, 5, 4, 0.48)';
    ctx.beginPath();
    ctx.ellipse(px + 1.5, py + ry * 0.55, r * 1.12, ry * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();

    // Angular faceted stone body
    const v = 0.65 + rand() * 0.45;
    const g = ctx.createLinearGradient(px - r, py - ry, px + r, py + ry);
    g.addColorStop(0, `rgb(${Math.round(104 * dl * v)}, ${Math.round(96 * dl * v)}, ${Math.round(85 * dl * v)})`);
    g.addColorStop(1, `rgb(${Math.round(34 * dl * v)}, ${Math.round(32 * dl * v)}, ${Math.round(29 * dl * v)})`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(px - r, py + ry * 0.2);
    ctx.lineTo(px - r * 0.52, py - ry * 0.92);
    ctx.lineTo(px + r * 0.42, py - ry * 0.78);
    ctx.lineTo(px + r, py + ry * 0.14);
    ctx.lineTo(px + r * 0.36, py + ry * 0.75);
    ctx.lineTo(px - r * 0.48, py + ry * 0.68);
    ctx.closePath();
    ctx.fill();
  }

  // Shadowy rocky hollow water puddle basin (collects ceiling stalactite drips!)
  {
    const { puddleX, puddleY, puddleRX, puddleRY } = geom;
    // Recessed wet dark stone rim around hollow
    ctx.fillStyle = 'rgba(8, 9, 10, 0.68)';
    ctx.beginPath();
    ctx.ellipse(puddleX, puddleY + 1, puddleRX * 1.24, puddleRY * 1.38, -0.05, 0, Math.PI * 2);
    ctx.fill();

    // Calm dark reflective mineral cave water
    const poolGrad = ctx.createRadialGradient(
      puddleX - puddleRX * 0.2,
      puddleY - puddleRY * 0.2,
      2,
      puddleX,
      puddleY,
      puddleRX * 1.05
    );
    poolGrad.addColorStop(0.0, `rgba(${Math.round(118 * dl)}, ${Math.round(132 * dl)}, ${Math.round(138 * dl)}, 0.72)`);
    poolGrad.addColorStop(0.55, `rgba(${Math.round(42 * dl)}, ${Math.round(50 * dl)}, ${Math.round(54 * dl)}, 0.84)`);
    poolGrad.addColorStop(1.0, 'rgba(12, 14, 15, 0.92)');
    ctx.fillStyle = poolGrad;
    ctx.beginPath();
    ctx.ellipse(puddleX, puddleY, puddleRX, puddleRY, -0.04, 0, Math.PI * 2);
    ctx.fill();

    // Subtle specular water surface sheen
    ctx.strokeStyle = `rgba(216, 228, 232, ${(0.22 * dl).toFixed(3)})`;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.ellipse(puddleX - puddleRX * 0.12, puddleY - puddleRY * 0.12, puddleRX * 0.62, puddleRY * 0.45, -0.04, Math.PI * 1.1, Math.PI * 1.85);
    ctx.stroke();
  }
  ctx.restore();

  // =========================================================================
  // 2. MID-PLANE STRATIFIED NATURAL STONE CAVE WALLS & VAULT
  // =========================================================================
  const midCX = lerp(geom.mouthLeftX, geom.mouthRightX, 0.5);
  const midCY = lerp(geom.mouthTopY, geom.floorTopY, 0.5);

  const rockGrad = ctx.createRadialGradient(
    midCX,
    midCY,
    dH * 0.34,
    midCX,
    midCY,
    Math.max(W, H) * 0.92
  );
  rockGrad.addColorStop(0.0, `rgb(${Math.round(104 * dl)}, ${Math.round(96 * dl)}, ${Math.round(84 * dl)})`);
  rockGrad.addColorStop(0.28, `rgb(${Math.round(68 * dl)}, ${Math.round(62 * dl)}, ${Math.round(55 * dl)})`);
  rockGrad.addColorStop(0.68, `rgb(${Math.round(34 * dl)}, ${Math.round(31 * dl)}, ${Math.round(28 * dl)})`);
  rockGrad.addColorStop(1.0, 'rgb(12, 11, 10)');

  ctx.save();
  traceCaveFrameCutout(ctx, W, H, geom.mouthPts);
  ctx.fillStyle = rockGrad;
  ctx.fill('evenodd');
  ctx.clip('evenodd');

  // Stratified sedimentary limestone bands & fractured rock facets across the cave walls!
  const strataCount = 15;
  for (let s = 0; s < strataCount; s++) {
    const baseY = (s / strataCount) * H;
    const bandH = (H / strataCount) * (0.75 + rand() * 0.55);
    const v = 0.72 + rand() * 0.48;
    ctx.fillStyle = `rgba(${Math.round(78 * dl * v)}, ${Math.round(72 * dl * v)}, ${Math.round(63 * dl * v)}, 0.24)`;
    ctx.beginPath();
    ctx.moveTo(0, baseY);
    for (let k = 1; k <= 8; k++) {
      const kx = (k / 8) * W;
      const ky = baseY + Math.sin(k * 1.7 + s * 2.1) * 18 + (rand() - 0.5) * 12;
      ctx.lineTo(kx, ky);
    }
    ctx.lineTo(W, baseY + bandH);
    for (let k = 8; k >= 0; k--) {
      const kx = (k / 8) * W;
      const ky = baseY + bandH + Math.cos(k * 1.4 + s * 1.9) * 16;
      ctx.lineTo(kx, ky);
    }
    ctx.closePath();
    ctx.fill();

    // Deep geological fracture fissure between rock layers
    ctx.strokeStyle = 'rgba(9, 8, 7, 0.52)';
    ctx.lineWidth = 1.3 + rand() * 1.6;
    ctx.beginPath();
    ctx.moveTo(0, baseY);
    for (let k = 1; k <= 8; k++) {
      const kx = (k / 8) * W;
      const ky = baseY + Math.sin(k * 1.7 + s * 2.1) * 18;
      ctx.lineTo(kx, ky);
    }
    ctx.stroke();

    // Subtle sunlit/damp upper ledge highlight right below dark fracture
    ctx.strokeStyle = `rgba(${Math.round(154 * dl)}, ${Math.round(145 * dl)}, ${Math.round(130 * dl)}, 0.16)`;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(0, baseY + 2.2);
    for (let k = 1; k <= 8; k++) {
      const kx = (k / 8) * W;
      const ky = baseY + 2.2 + Math.sin(k * 1.7 + s * 2.1) * 18;
      ctx.lineTo(kx, ky);
    }
    ctx.stroke();
  }

  // Faceted angular rock planes & vertical cleavage cracks
  for (let i = 0; i < 24; i++) {
    const rx = rand() * W;
    const ry = rand() * H;
    const rw = 26 + rand() * 88;
    const rh = 18 + rand() * 64;
    ctx.fillStyle = rand() > 0.45 ? 'rgba(10, 9, 8, 0.22)' : `rgba(${Math.round(126 * dl)}, ${Math.round(118 * dl)}, ${Math.round(104 * dl)}, 0.12)`;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + rw * 0.65, ry - rh * 0.28);
    ctx.lineTo(rx + rw, ry + rh * 0.32);
    ctx.lineTo(rx + rw * 0.32, ry + rh * 0.78);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle damp mineral seepage streaks glistening vertically down stone walls
  for (let i = 0; i < 12; i++) {
    const sx = rand() * W;
    const sy = rand() * H * 0.55;
    const slen = 35 + rand() * 110;
    const dampGrad = ctx.createLinearGradient(sx, sy, sx, sy + slen);
    dampGrad.addColorStop(0.0, 'rgba(195, 208, 210, 0)');
    dampGrad.addColorStop(0.45, `rgba(195, 208, 210, ${(0.11 * dl).toFixed(3)})`);
    dampGrad.addColorStop(1.0, 'rgba(195, 208, 210, 0)');
    ctx.strokeStyle = dampGrad;
    ctx.lineWidth = 1.6 + rand() * 2.4;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + (rand() - 0.5) * 12, sy + slen * 0.5, sx + (rand() - 0.5) * 8, sy + slen);
    ctx.stroke();
  }

  // Fine natural olive-emerald moss patches clinging to the sunlit rock rim near the cave mouth!
  for (let i = 1; i < geom.mouthPts.length - 4; i++) {
    if (rand() > 0.58) continue;
    const pt = geom.mouthPts[i];
    const mossR = Math.max(8, dH * (0.045 + rand() * 0.055));
    const mg = ctx.createRadialGradient(pt.x, pt.y, 1, pt.x, pt.y, mossR);
    mg.addColorStop(0.0, `rgba(${Math.round(58 * dl)}, ${Math.round(92 * dl)}, ${Math.round(44 * dl)}, 0.58)`);
    mg.addColorStop(0.65, `rgba(${Math.round(42 * dl)}, ${Math.round(68 * dl)}, ${Math.round(32 * dl)}, 0.28)`);
    mg.addColorStop(1.0, 'rgba(34, 54, 26, 0)');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.ellipse(pt.x + (rand() - 0.5) * 8, pt.y + (rand() - 0.5) * 6, mossR * 1.25, mossR * 0.72, (rand() - 0.5) * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // =========================================================================
  // 3. HANGING NATURAL LIMESTONE STALACTITES FROM CAVE VAULT
  // =========================================================================
  drawCeilingStalactites(ctx, geom, dH, dl);

  // =========================================================================
  // 4. NEAR-FOREGROUND DARK FRACTURED ROCK ARCH SILHOUETTE (3D TUNNEL DEPTH!)
  // =========================================================================
  ctx.save();
  ctx.fillStyle = 'rgb(11, 10, 9)';
  // Top-left craggy overhanging foreground rock mass
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W * 0.34, 0);
  ctx.lineTo(W * 0.24, H * 0.08);
  ctx.lineTo(W * 0.14, H * 0.15);
  ctx.lineTo(W * 0.09, H * 0.32);
  ctx.lineTo(W * 0.05, H * 0.58);
  ctx.lineTo(W * 0.08, H * 0.82);
  ctx.lineTo(W * 0.12, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  // Top-right craggy overhanging foreground rock mass
  ctx.beginPath();
  ctx.moveTo(W, 0);
  ctx.lineTo(W * 0.68, 0);
  ctx.lineTo(W * 0.79, H * 0.06);
  ctx.lineTo(W * 0.89, H * 0.15);
  ctx.lineTo(W * 0.94, H * 0.34);
  ctx.lineTo(W * 0.97, H * 0.62);
  ctx.lineTo(W * 0.92, H * 0.88);
  ctx.lineTo(W * 0.86, H);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();

  // Subtle rim edge along foreground rock fractures
  ctx.strokeStyle = `rgba(${Math.round(92 * dl)}, ${Math.round(86 * dl)}, ${Math.round(76 * dl)}, 0.18)`;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(W * 0.34, 0);
  ctx.lineTo(W * 0.24, H * 0.08);
  ctx.lineTo(W * 0.14, H * 0.15);
  ctx.lineTo(W * 0.09, H * 0.32);
  ctx.moveTo(W * 0.68, 0);
  ctx.lineTo(W * 0.79, H * 0.06);
  ctx.lineTo(W * 0.89, H * 0.15);
  ctx.stroke();
  ctx.restore();

  cachedCave = { canvas: c, key, geom };
  return cachedCave;
}

/**
 * Renders the rare (every ~4.5–6.8s) natural cave ceiling water drop falling from a
 * stalactite tip into the shaded rock hollow puddle with expanding concentric water ripples!
 */
function drawRareCaveWaterDrip(
  ctx: CanvasRenderingContext2D,
  geom: CaveGeometry,
  dH: number,
  windTime: number,
  daylightFactor: number,
  fireGlow: number
): void {
  // Deterministic irregular period (4.5s–6.6s) without any mutable per-frame React state
  const cycleDur = 5.65;
  const cycleIdx = Math.floor(windTime / cycleDur);
  const jitterOffset = (Math.sin(cycleIdx * 12.9898) * 0.5 + 0.5) * 1.45; // varies timing organically
  const localT = windTime - cycleIdx * cycleDur - jitterOffset;
  if (localT < 0) return;

  const { dripSourceX, dripSourceY, puddleX, puddleY, puddleRX, puddleRY } = geom;
  const swellDur = 0.65;
  const fallDur = 0.52;
  const rippleDur = 1.85;

  const dropR = Math.max(1.8, dH * 0.0095);
  const sheenColor =
    fireGlow > 0.25
      ? `rgba(255, 212, 152, ${(0.72 + fireGlow * 0.2).toFixed(3)})`
      : `rgba(218, 234, 240, ${(0.52 + daylightFactor * 0.35).toFixed(3)})`;

  ctx.save();
  // Stage 1: Glistening water bead slowly swelling on the stalactite tip
  if (localT < swellDur) {
    const u = localT / swellDur;
    const r = dropR * (0.35 + 0.72 * Math.pow(u, 0.7));
    ctx.fillStyle = sheenColor;
    ctx.beginPath();
    ctx.ellipse(dripSourceX, dripSourceY + r * 0.7, r * 0.75, r * 1.25, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Stage 2: Gravity-accelerated drop streaking down to the dark water puddle
  else if (localT < swellDur + fallDur) {
    const u = (localT - swellDur) / fallDur;
    const fallFrac = u * u;
    const dy = lerp(dripSourceY, puddleY, fallFrac);
    const dx = lerp(dripSourceX, puddleX, fallFrac);
    const stretch = 1.3 + u * 2.4;

    ctx.fillStyle = sheenColor;
    ctx.beginPath();
    ctx.ellipse(dx, dy, dropR * 0.65, dropR * stretch, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Stage 3: Tiny vertical impact crown + 2 delicate expanding concentric ripples across the puddle!
  else if (localT < swellDur + fallDur + rippleDur) {
    const u = (localT - swellDur - fallDur) / rippleDur;
    if (u < 0.14) {
      const sp = 1 - u / 0.14;
      ctx.fillStyle = sheenColor;
      ctx.beginPath();
      ctx.arc(puddleX, puddleY - sp * 4.5, dropR * 0.75 * sp, 0, Math.PI * 2);
      ctx.fill();
    }

    // Primary & secondary concentric rings clipped strictly inside the puddle surface
    ctx.beginPath();
    ctx.ellipse(puddleX, puddleY, puddleRX * 0.96, puddleRY * 0.94, -0.04, 0, Math.PI * 2);
    ctx.clip();

    const rings = [u, Math.max(0, u - 0.18)];
    for (let i = 0; i < rings.length; i++) {
      const ru = rings[i];
      if (ru <= 0 || ru >= 1) continue;
      const alpha = (1 - ru) * (1 - ru) * (i === 0 ? 0.56 : 0.34);
      const rx = lerp(3, puddleRX * 0.92, Math.pow(ru, 0.75));
      const ry = lerp(1.2, puddleRY * 0.88, Math.pow(ru, 0.75));

      ctx.strokeStyle =
        fireGlow > 0.25
          ? `rgba(255, 204, 134, ${alpha.toFixed(3)})`
          : `rgba(214, 232, 238, ${alpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.75, 1.45 * (1 - ru * 0.55));
      ctx.beginPath();
      ctx.ellipse(puddleX, puddleY, rx, ry, -0.04, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ============================================================================
// 2.5D LIVE INTERACTIVE CAVE SCENE (/magara-bg.jpg + /dervis-oturan.png)
// - Strictly lazy-loaded ONLY when Mağara renders (prevents initial 429 bursts)
// - Zero ctx.filter = 'blur' (all glows/shadows/smoke use cached radial sprites)
// - Living dervish breathing, writing micro-motion, posture shift, valley gaze
//   pause, and choreographed page-turn reach synced with parchment & audio
// - Dripping stalactite water clock filling the glass cup 1:1 with session progress
// - Interactive Ateş/Ocak campfire & exterior cave-mouth mountain climate/time
// ============================================================================

interface CaveRipple {
  age: number;
  life: number;
  maxScale: number;
}

interface CaveSplashDrop {
  x: number; // normalized offset from 0.812
  y: number; // normalized offset from waterNormY
  vx: number;
  vy: number;
  age: number;
  life: number;
}

interface Cave25DState {
  lastWindTime: number;
  smoothActiveBlend: number;
  // Living dervish organic cycle timers (seconds)
  postureCooldown: number;
  postureAge: number;
  postureDur: number;
  postureDir: number;
  pageTurnCooldown: number;
  pageTurnAge: number;
  pageTurnDur: number;
  pageTurnSoundFired: boolean;
  gazeCooldown: number;
  gazeAge: number;
  gazeDur: number;
  // Dripping stalactite natural stone hollow water clock state
  dropPhase: 'wait' | 'swell' | 'fall';
  dropTimer: number;
  dropWaitDur: number;
  dropY: number;
  dropVel: number;
  leafRippleBoost: number;
  ripples: CaveRipple[];
  splashes: CaveSplashDrop[];
}

const cave25DState: Cave25DState = {
  lastWindTime: -1,
  smoothActiveBlend: 1,
  postureCooldown: 14.5,
  postureAge: -1,
  postureDur: 2.6,
  postureDir: 1,
  pageTurnCooldown: 28.0,
  pageTurnAge: -1,
  pageTurnDur: 2.55,
  pageTurnSoundFired: false,
  gazeCooldown: 19.5,
  gazeAge: -1,
  gazeDur: 5.2,
  dropPhase: 'wait',
  dropTimer: 1.4,
  dropWaitDur: 3.35,
  dropY: 0.305,
  dropVel: 0,
  leafRippleBoost: 0,
  ripples: [],
  splashes: [],
};

let cachedCave25DContactShadow: HTMLCanvasElement | null = null;
let cachedCave25DSmokeWisp: HTMLCanvasElement | null = null;
let cachedCave25DMoonGlow: HTMLCanvasElement | null = null;
let cachedCave25DDawnGlow: HTMLCanvasElement | null = null;
let cachedCave25DSunsetGlow: HTMLCanvasElement | null = null;
let cachedCave25DFirefly: HTMLCanvasElement | null = null;
let cachedCave25DPauseVignette: HTMLCanvasElement | null = null;
let cachedCaveDervishBreathSrc: HTMLImageElement | null = null;
let cachedCaveDervishBreathPatch: HTMLCanvasElement | null = null;

/**
 * Builds a feather-soft radial-masked copy of `/dervis-agac.png` strictly isolating
 * the seated dervish's upper back, ribcage, and shoulders (0% alpha at waist, hips,
 * sheepskin, rock floor, and turban edges).
 */
function getCaveDervishUpperBackBreathPatch(dervishImg: HTMLImageElement): HTMLCanvasElement {
  if (cachedCaveDervishBreathSrc === dervishImg && cachedCaveDervishBreathPatch) {
    return cachedCaveDervishBreathPatch;
  }
  cachedCaveDervishBreathSrc = dervishImg;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    g.drawImage(dervishImg, 0, 0, size, size);
    g.globalCompositeOperation = 'destination-in';
    g.save();
    const cx = 0.445 * size;
    const cy = 0.465 * size;
    const rx = 0.245 * size;
    const ry = 0.168 * size;
    g.translate(cx, cy);
    g.scale(1, ry / rx);
    const maskGrad = g.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
    maskGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    maskGrad.addColorStop(0.42, 'rgba(255, 255, 255, 0.92)');
    maskGrad.addColorStop(0.72, 'rgba(255, 255, 255, 0.34)');
    maskGrad.addColorStop(0.90, 'rgba(255, 255, 255, 0.06)');
    maskGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    g.fillStyle = maskGrad;
    g.beginPath();
    g.arc(0, 0, rx, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  cachedCaveDervishBreathPatch = c;
  return c;
}

function makeCaveRadialSprite(
  size: number,
  stops: Array<[number, string]>
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const h = size * 0.5;
    const grad = g.createRadialGradient(h, h, 1, h, h, h);
    for (const [offset, color] of stops) {
      grad.addColorStop(offset, color);
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  return c;
}

function getCave25DContactShadow(): HTMLCanvasElement {
  if (!cachedCave25DContactShadow) {
    cachedCave25DContactShadow = makeCaveRadialSprite(192, [
      [0.0, 'rgba(8, 6, 5, 0.84)'],
      [0.44, 'rgba(10, 8, 7, 0.52)'],
      [0.76, 'rgba(12, 9, 8, 0.16)'],
      [1.0, 'rgba(12, 9, 8, 0)'],
    ]);
  }
  return cachedCave25DContactShadow;
}

function getCave25DSmokeWisp(): HTMLCanvasElement {
  if (!cachedCave25DSmokeWisp) {
    cachedCave25DSmokeWisp = makeCaveRadialSprite(128, [
      [0.0, 'rgba(218, 212, 206, 0.52)'],
      [0.40, 'rgba(192, 186, 182, 0.24)'],
      [0.72, 'rgba(164, 160, 158, 0.06)'],
      [0.92, 'rgba(140, 138, 138, 0.01)'],
      [1.0, 'rgba(140, 138, 138, 0)'],
    ]);
  }
  return cachedCave25DSmokeWisp;
}

function getCave25DMoonGlow(): HTMLCanvasElement {
  if (!cachedCave25DMoonGlow) {
    cachedCave25DMoonGlow = makeCaveRadialSprite(256, [
      [0.0, 'rgba(196, 218, 255, 0.62)'],
      [0.28, 'rgba(136, 168, 226, 0.28)'],
      [0.58, 'rgba(78, 108, 174, 0.09)'],
      [0.84, 'rgba(42, 64, 118, 0.015)'],
      [1.0, 'rgba(32, 48, 92, 0)'],
    ]);
  }
  return cachedCave25DMoonGlow;
}

function getCave25DDawnGlow(): HTMLCanvasElement {
  if (!cachedCave25DDawnGlow) {
    cachedCave25DDawnGlow = makeCaveRadialSprite(256, [
      [0.0, 'rgba(255, 222, 168, 0.72)'],
      [0.28, 'rgba(255, 176, 118, 0.36)'],
      [0.58, 'rgba(228, 132, 88, 0.12)'],
      [0.84, 'rgba(184, 92, 68, 0.02)'],
      [1.0, 'rgba(156, 74, 58, 0)'],
    ]);
  }
  return cachedCave25DDawnGlow;
}

function getCave25DSunsetGlow(): HTMLCanvasElement {
  if (!cachedCave25DSunsetGlow) {
    cachedCave25DSunsetGlow = makeCaveRadialSprite(256, [
      [0.0, 'rgba(255, 184, 96, 0.76)'],
      [0.28, 'rgba(236, 108, 48, 0.38)'],
      [0.58, 'rgba(176, 62, 36, 0.13)'],
      [0.84, 'rgba(116, 36, 32, 0.02)'],
      [1.0, 'rgba(86, 24, 28, 0)'],
    ]);
  }
  return cachedCave25DSunsetGlow;
}

function getCave25DFirefly(): HTMLCanvasElement {
  if (!cachedCave25DFirefly) {
    cachedCave25DFirefly = makeCaveRadialSprite(56, [
      [0.0, 'rgba(254, 255, 214, 1.0)'],
      [0.24, 'rgba(230, 246, 126, 0.74)'],
      [0.58, 'rgba(180, 214, 66, 0.24)'],
      [1.0, 'rgba(140, 182, 42, 0)'],
    ]);
  }
  return cachedCave25DFirefly;
}

function getCave25DPauseVignette(): HTMLCanvasElement {
  if (!cachedCave25DPauseVignette) {
    const s = 256;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const g = c.getContext('2d');
    if (g) {
      const h = s * 0.5;
      const grad = g.createRadialGradient(h, h, s * 0.22, h, h, s * 0.68);
      grad.addColorStop(0, 'rgba(6, 7, 12, 0)');
      grad.addColorStop(0.62, 'rgba(6, 7, 12, 0.22)');
      grad.addColorStop(1, 'rgba(4, 5, 10, 0.74)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    }
    cachedCave25DPauseVignette = c;
  }
  return cachedCave25DPauseVignette;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Smooth edge-faded alpha envelope strictly inside the upper cave sky band
 * (x: 0.36–0.74, y: 0.08–0.28) so stars never touch mountains, valley, or rocks.
 */
function caveSkyBandSoftAlpha(nx: number, ny: number): number {
  const fx = smoothstep(0.36, 0.45, nx) * (1 - smoothstep(0.65, 0.74, nx));
  const fy = smoothstep(0.08, 0.135, ny) * (1 - smoothstep(0.225, 0.28, ny));
  // Subtle natural arch roll-off matching the upper limestone vault
  const archCeilingY = 0.095 + Math.pow((nx - 0.545) / 0.21, 2) * 0.115;
  const fArch = smoothstep(archCeilingY, archCeilingY + 0.045, ny);
  return fx * fy * fArch;
}

/**
 * Smooth edge-faded alpha envelope for exterior valley rain/snow & morning mist
 * without ANY hard ctx.clip() boundary!
 */
function caveValleyPrecipSoftAlpha(nx: number, ny: number): number {
  const fx = smoothstep(0.35, 0.46, nx) * (1 - smoothstep(0.69, 0.81, nx));
  const fy = smoothstep(0.06, 0.16, ny) * (1 - smoothstep(0.48, 0.64, ny));
  const dx = (nx - 0.575) / 0.23;
  const dy = (ny - 0.355) / 0.295;
  const rad = Math.hypot(dx, dy);
  const fRad = 1 - smoothstep(0.58, 1.04, rad);
  return fx * fy * fRad;
}

/**
 * Pixel-verified organic contour of the carved natural stone hollow in /magara-bg.jpg
 * (x: 0.736..0.880, y: 0.766..0.852). Gently irregular limestone rim instead of a rigid oval.
 */
const CAVE_STONE_BASIN_CONTOUR: ReadonlyArray<readonly [number, number]> = [
  // Back inner wall rim (left -> right)
  [0.736, 0.795],
  [0.742, 0.781],
  [0.754, 0.772],
  [0.771, 0.768],
  [0.791, 0.766],
  [0.811, 0.768],
  [0.831, 0.773],
  [0.85, 0.78],
  [0.867, 0.79],
  [0.879, 0.803],
  // Front inner wall rim (right -> left)
  [0.88, 0.816],
  [0.871, 0.829],
  [0.855, 0.84],
  [0.834, 0.848],
  [0.809, 0.852],
  [0.784, 0.847],
  [0.763, 0.838],
  [0.748, 0.826],
  [0.739, 0.812],
];

function traceCaveStoneBasinClip(
  ctx: CanvasRenderingContext2D,
  toScreenX: (nx: number) => number,
  toScreenY: (ny: number) => number
): void {
  const pts = CAVE_STONE_BASIN_CONTOUR;
  const n = pts.length;
  ctx.beginPath();
  const firstMidX = toScreenX((pts[n - 1][0] + pts[0][0]) * 0.5);
  const firstMidY = toScreenY((pts[n - 1][1] + pts[0][1]) * 0.5);
  ctx.moveTo(firstMidX, firstMidY);
  for (let i = 0; i < n; i++) {
    const cur = pts[i];
    const next = pts[(i + 1) % n];
    ctx.quadraticCurveTo(
      toScreenX(cur[0]),
      toScreenY(cur[1]),
      toScreenX((cur[0] + next[0]) * 0.5),
      toScreenY((cur[1] + next[1]) * 0.5)
    );
  }
  ctx.closePath();
}

/**
 * Traces the organic active water boundary expanding from the deepest hollow floor
 * upward AND forward along the front inner slope so no dry gap ever appears beneath the water.
 */
function traceCaveActiveWaterPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  expandScale = 1.0
): void {
  const steps = 28;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const organic =
      1 +
      0.026 * Math.sin(a * 3 + 0.55) +
      0.016 * Math.cos(a * 5 - 0.35) +
      0.01 * Math.sin(a * 7 + 1.1);
    const px = cx + Math.cos(a) * rx * expandScale * organic;
    const py = cy + Math.sin(a) * ry * expandScale * organic;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function easeInOutSine(t: number): number {
  const c = clamp01(t);
  return -(Math.cos(Math.PI * c) - 1) * 0.5;
}

// Sparse delicate stars strictly within the upper sky opening band (x: 0.36–0.74, y: 0.08–0.28)
const CAVE_VALLEY_STARS: Array<{ x: number; y: number; r: number; ph: number }> = [
  { x: 0.422, y: 0.218, r: 0.95, ph: 0.4 },
  { x: 0.456, y: 0.184, r: 1.05, ph: 1.6 },
  { x: 0.488, y: 0.152, r: 1.15, ph: 2.3 },
  { x: 0.514, y: 0.212, r: 0.95, ph: 3.1 },
  { x: 0.538, y: 0.128, r: 1.25, ph: 0.8 },
  { x: 0.562, y: 0.176, r: 1.05, ph: 4.2 },
  { x: 0.586, y: 0.142, r: 1.15, ph: 5.0 },
  { x: 0.608, y: 0.216, r: 0.90, ph: 1.9 },
  { x: 0.626, y: 0.168, r: 1.20, ph: 2.8 },
  { x: 0.654, y: 0.196, r: 1.00, ph: 3.9 },
  { x: 0.684, y: 0.228, r: 0.95, ph: 0.2 },
  { x: 0.548, y: 0.244, r: 0.85, ph: 4.7 },
  { x: 0.474, y: 0.242, r: 0.85, ph: 2.1 },
  { x: 0.642, y: 0.246, r: 0.90, ph: 5.4 },
];

function renderCave25DPhotoScene(
  p: SanctuaryRenderParams,
  bgImg: HTMLImageElement
): void {
  const { ctx, W, H, isPortrait, windTime, palette } = p;
  const natW = bgImg.naturalWidth;
  const natH = bgImg.naturalHeight;

  // Frame dt (clamped for tab-switch safety)
  let dt = 0.016;
  if (cave25DState.lastWindTime >= 0) {
    const rawDt = windTime - cave25DState.lastWindTime;
    if (rawDt > 0 && rawDt < 0.25) {
      dt = Math.max(0.001, Math.min(0.05, rawDt));
    }
  }
  cave25DState.lastWindTime = windTime;

  // 1. FULL-BLEED LOCKED PANORAMIC OBJECT-COVER BACKGROUND (1:1 synced with all cave layers)
  const focal = resolveVenueFocalPoint('magara', W, H, natW, natH);
  const stageRect = computePanoramicCoverStageRect(
    W,
    H,
    natW,
    natH,
    focal.focalX,
    focal.focalY,
    p.cameraPanX ?? 0
  );
  const drawW = stageRect.renderWidth;
  const drawH = stageRect.renderHeight;
  const imgScale = drawH / 900;

  const imgX = stageRect.offsetX;
  const imgY = stageRect.offsetY;

  const toScreenX = (nx: number) => imgX + nx * drawW;
  const toScreenY = (ny: number) => imgY + ny * drawH;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = isMobileOrNativePlatform() ? 'medium' : 'high';
  drawCroppedCoverImage(ctx, bgImg, imgX, imgY, drawW, drawH, W, H);

  // Subtle soft-masked wind rustle strictly on the upper-right green bush leaves (rocks & floor 100% locked!)
  drawCave3PBushWindRustle(
    ctx,
    bgImg,
    drawW,
    drawH,
    toScreenX,
    toScreenY,
    windTime,
    prefersReducedMotion()
  );

  // Activity, time-of-day & climate factors
  const isSleeping = Boolean(p.isSleeping);
  const isActivityRunning = p.isActivityRunning ?? !isSleeping;
  const isCalmPaused = !isActivityRunning || isSleeping;
  const targetActive = isCalmPaused ? 0 : 1;
  cave25DState.smoothActiveBlend +=
    (targetActive - cave25DState.smoothActiveBlend) * Math.min(1, dt * 3.8);
  const activeF = cave25DState.smoothActiveBlend;

  const nightF = clamp01(palette.nightFactor);
  const wetColdF = clamp01(Math.max(p.rainIntensity, p.snowIntensity));

  // RARE NATURE MOMENT (every 4–6 min, or Shift+Alt+N): Slow mountain cloud shadow gliding
  // strictly across the distant rocky/wooded valley outside the cave opening (10–14s).
  // Drawn BEFORE dervish, cave campfire & water basin with wide feathered 0-edge mask!
  drawCaveValleyMountainCloudShadow({
    ctx,
    regionX: toScreenX(0.365),
    regionY: toScreenY(0.225),
    regionW: drawW * 0.39,
    regionH: drawH * 0.34,
    dt,
    nightF,
    overcastF: wetColdF,
    reducedMotion: prefersReducedMotion(),
    useFeatheredOffscreenMask: true,
  });

  const warmHorizonCue = clamp01((palette.skyHorizon[0] - palette.skyHorizon[2] - 22) / 92);
  const lowSunCue =
    clamp01(1 - Math.abs(palette.sunElevation - 0.12) / 0.22) * clamp01(palette.sunAlpha);
  const goldenCue = clamp01(
    Math.max(warmHorizonCue * 0.88, lowSunCue) * (1 - nightF * 0.85) * (1 - wetColdF * 0.65)
  );
  p.onPhotoBounds?.(imgX, imgY, drawW, drawH, nightF, goldenCue);
  const eveningBias = clamp01(
    clamp01((palette.sunOffsetX + 0.01) * 5.5) * 0.65 +
      clamp01((palette.skyHorizon[0] - palette.skyHorizon[1] - 46) / 68) * 0.35
  );
  const sunsetF = clamp01(goldenCue * clamp01(eveningBias * 1.18));
  const sunriseF = clamp01(goldenCue * (1 - eveningBias * 0.78));

  // 2. PHOTOREALISTIC NATURAL STONE HOLLOW WATER CLOCK & FLOATING DRY LEAF (/yaprak.png)
  //    Stalactite tip: (0.812, 0.305) | Basin contour: x 0.736..0.880, y 0.766..0.852
  //    Fills organically from the deepest floor (0.808, 0.834) upward AND forward to the full rim.
  const fillRatio = clamp01(
    p.sessionProgress ?? 1 - clamp01(p.candleState?.remainingRatio ?? 1)
  );
  const backExpand = Math.pow(fillRatio, 0.86);
  const frontExpand = Math.pow(fillRatio, 0.54);
  const sideExpand = Math.pow(fillRatio, 0.66);

  const waterTopNormY = lerp(0.826, 0.766, backExpand);
  const waterBotNormY = lerp(0.841, 0.854, frontExpand);
  const waterCenterNormY = (waterTopNormY + waterBotNormY) * 0.5;
  // Active impact / floating surface level rises naturally from deep floor (0.833) to near-full plane (0.805)
  const surfaceNormY = lerp(0.833, 0.805, backExpand);

  const basinCX = toScreenX(0.808);
  const dripCX = toScreenX(0.812);
  const waterCenterY = toScreenY(waterCenterNormY);
  const surfaceScreenY = toScreenY(surfaceNormY);
  const waterRX = drawW * lerp(0.022, 0.076, sideExpand);
  const waterRY = Math.max(drawH * 0.007, (toScreenY(waterBotNormY) - toScreenY(waterTopNormY)) * 0.5);

  {
    // Decay floating leaf ripple wobble smoothly
    if (cave25DState.leafRippleBoost > 0.001) {
      cave25DState.leafRippleBoost *= Math.exp(-dt * 2.15);
      if (cave25DState.leafRippleBoost < 0.002) {
        cave25DState.leafRippleBoost = 0;
      }
    }

    // Update stalactite droplet state machine (3.0–4.0s interval)
    if (cave25DState.dropPhase === 'wait') {
      cave25DState.dropTimer += dt;
      if (cave25DState.dropTimer >= cave25DState.dropWaitDur) {
        cave25DState.dropPhase = 'swell';
        cave25DState.dropTimer = 0;
      }
    } else if (cave25DState.dropPhase === 'swell') {
      cave25DState.dropTimer += dt;
      if (cave25DState.dropTimer >= 0.56) {
        cave25DState.dropPhase = 'fall';
        cave25DState.dropTimer = 0;
        cave25DState.dropY = 0.308;
        cave25DState.dropVel = 0.08;
      }
    } else {
      // Gravity-accelerated fall from stalactite tip (0.812, 0.305) strictly down to active water surfaceY
      cave25DState.dropVel += 1.98 * dt;
      cave25DState.dropY += cave25DState.dropVel * dt;
      if (cave25DState.dropY >= surfaceNormY) {
        p.onCaveWaterDrop?.(fillRatio);
        cave25DState.dropPhase = 'wait';
        cave25DState.dropTimer = 0;
        // Irregular, natural 3.4–8.6s stalactite interval (never metronomic!)
        const irr =
          (Math.sin(windTime * 3.71) * 0.5 + 0.5) * 0.58 +
          (Math.cos(windTime * 1.83 + 1.1) * 0.5 + 0.5) * 0.42;
        cave25DState.dropWaitDur = 3.4 + irr * 5.2;
        // Trigger gentle floating leaf ripple rock
        if (fillRatio > 0.015) {
          cave25DState.leafRippleBoost = 1.0;
        }

        // Spawn 3 perspective-flattened dual-stroke elliptical concentric ripples
        cave25DState.ripples.push(
          { age: 0.0, life: 1.12, maxScale: 0.94 },
          { age: -0.15, life: 0.98, maxScale: 0.74 },
          { age: -0.30, life: 0.86, maxScale: 0.54 }
        );
        if (cave25DState.ripples.length > 9) {
          cave25DState.ripples.splice(0, cave25DState.ripples.length - 9);
        }

        // Spawn 4 tiny micro splash droplets arcing up from impact point
        const splashAngles = [-0.009, -0.0038, 0.0042, 0.0095];
        const splashVy = [-0.118, -0.158, -0.152, -0.114];
        for (let k = 0; k < 4; k++) {
          cave25DState.splashes.push({
            x: 0,
            y: 0,
            vx: splashAngles[k],
            vy: splashVy[k],
            age: 0,
            life: 0.34 + (k % 2) * 0.06,
          });
        }
        if (cave25DState.splashes.length > 10) {
          cave25DState.splashes.splice(0, cave25DState.splashes.length - 10);
        }
      }
    }

    // Advance active ripples & splash droplets
    for (let i = cave25DState.ripples.length - 1; i >= 0; i--) {
      cave25DState.ripples[i].age += dt;
      if (cave25DState.ripples[i].age >= cave25DState.ripples[i].life) {
        cave25DState.ripples.splice(i, 1);
      }
    }
    for (let i = cave25DState.splashes.length - 1; i >= 0; i--) {
      const sp = cave25DState.splashes[i];
      sp.age += dt;
      sp.x += sp.vx * dt;
      sp.vy += 0.94 * dt;
      sp.y += sp.vy * dt;
      if (sp.age >= sp.life || sp.y > 0.004) {
        cave25DState.splashes.splice(i, 1);
      }
    }

    // 3a. 4-LAYER PHOTOREALISTIC OPTICAL WATER STRICTLY CLIPPED INSIDE THE STONE HOLLOW CONTOUR
    //     Always keeps real underlying rock grain visible through clear depth (NO opaque gray disc!)
    {
      const waveY = Math.sin(windTime * 2.0) * 0.45 * imgScale * (0.25 + 0.75 * fillRatio);
      const wCY = waterCenterY + waveY;

      ctx.save();
      traceCaveStoneBasinClip(ctx, toScreenX, toScreenY);
      ctx.clip();

      // Subtle capillary damp-stone wicking band just outside the active waterline (multiply)
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      const dampGrad = ctx.createRadialGradient(
        basinCX,
        wCY,
        Math.max(2, waterRX * 0.65),
        basinCX,
        wCY,
        Math.max(4, waterRX * 1.12)
      );
      dampGrad.addColorStop(0.0, 'rgba(26, 20, 12, 0)');
      dampGrad.addColorStop(0.76, `rgba(26, 20, 12, ${lerp(0.18, 0.30, fillRatio).toFixed(3)})`);
      dampGrad.addColorStop(1.0, 'rgba(26, 20, 12, 0)');
      ctx.fillStyle = dampGrad;
      traceCaveActiveWaterPath(ctx, basinCX, wCY, waterRX, waterRY, 1.09);
      ctx.fill();
      ctx.restore();

      // Clip all water optical layers cleanly to the active water area inside the stone bowl
      ctx.save();
      traceCaveActiveWaterPath(ctx, basinCX, wCY, waterRX, waterRY, 1.0);
      ctx.clip();

      // LAYER 1: UNDERWATER WET ROCK DEPTH (multiply) — preserves 100% of real stone grain beneath!
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      const depthStrength = lerp(0.36, 0.64, fillRatio);
      const wetDepthGrad = ctx.createRadialGradient(
        basinCX + waterRX * 0.06,
        wCY + waterRY * 0.14,
        Math.max(2, waterRX * 0.12),
        basinCX,
        wCY,
        Math.max(4, waterRX * 1.05)
      );
      wetDepthGrad.addColorStop(0.0, `rgba(26, 20, 12, ${depthStrength.toFixed(3)})`);
      wetDepthGrad.addColorStop(0.62, `rgba(34, 27, 16, ${(depthStrength * 0.72).toFixed(3)})`);
      wetDepthGrad.addColorStop(1.0, `rgba(48, 38, 24, ${(depthStrength * 0.32).toFixed(3)})`);
      ctx.fillStyle = wetDepthGrad;
      ctx.fillRect(basinCX - waterRX * 1.2, wCY - waterRY * 1.2, waterRX * 2.4, waterRY * 2.4);
      ctx.restore();

      // LAYER 2: DIRECTIONAL SKY REFLECTION (FRESNEL EFFECT)
      // Bright silver-blue sky sheen on the upper-left half fading to 0 toward the lower-right
      // so the right half stays crystal-clear over the wet stone floor!
      const reflPulse = 0.90 + 0.10 * Math.sin(windTime * 2.15);
      const fresnelVis = lerp(0.38, 1.0, clamp01(fillRatio / 0.18)) * reflPulse;
      const fresnelGrad = ctx.createLinearGradient(
        basinCX - waterRX * 0.92,
        wCY - waterRY * 0.88,
        basinCX + waterRX * 0.72,
        wCY + waterRY * 0.74
      );
      const warmShift = clamp01(sunsetF * 0.95 + sunriseF * 0.55);
      const skyR = Math.round(lerp(215, 248, warmShift));
      const skyG = Math.round(lerp(230, 198, warmShift));
      const skyB = Math.round(lerp(245, 146, warmShift));
      const peakA = 0.68 * fresnelVis * (1 - nightF * 0.75);
      fresnelGrad.addColorStop(0.0, `rgba(${skyR}, ${skyG}, ${skyB}, ${peakA.toFixed(3)})`);
      fresnelGrad.addColorStop(0.36, `rgba(${skyR}, ${skyG}, ${skyB}, ${(peakA * 0.54).toFixed(3)})`);
      fresnelGrad.addColorStop(0.66, `rgba(${skyR}, ${skyG}, ${skyB}, ${(peakA * 0.14).toFixed(3)})`);
      fresnelGrad.addColorStop(1.0, `rgba(${skyR}, ${skyG}, ${skyB}, 0)`);
      ctx.fillStyle = fresnelGrad;
      ctx.fillRect(basinCX - waterRX * 1.2, wCY - waterRY * 1.2, waterRX * 2.4, waterRY * 2.4);

      // Subtle living micro-shimmer on the bright Fresnel half
      if (fillRatio > 0.05 && nightF < 0.75) {
        const shX = basinCX - waterRX * (0.28 + Math.sin(windTime * 1.1) * 0.08);
        const shY = wCY - waterRY * (0.18 + Math.cos(windTime * 0.9) * 0.06);
        const shGrad = ctx.createRadialGradient(shX, shY, 1, shX, shY, waterRX * 0.42);
        shGrad.addColorStop(0.0, `rgba(240, 248, 255, ${(0.22 * fresnelVis * (1 - nightF)).toFixed(3)})`);
        shGrad.addColorStop(1.0, 'rgba(240, 248, 255, 0)');
        ctx.fillStyle = shGrad;
        ctx.beginPath();
        ctx.ellipse(shX, shY, waterRX * 0.42, waterRY * 0.32, -0.14, 0, Math.PI * 2);
        ctx.fill();
      }

      // LAYER 3: WET RIM MENISCUS (thin dark rock-contact crease + delicate broken surface-tension highlight)
      ctx.strokeStyle = `rgba(18, 13, 8, ${lerp(0.28, 0.44, fillRatio).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.0, 1.55 * imgScale);
      traceCaveActiveWaterPath(ctx, basinCX, wCY, waterRX, waterRY, 0.992);
      ctx.stroke();

      ctx.save();
      ctx.setLineDash([7 * imgScale, 5.5 * imgScale, 3.5 * imgScale, 6.5 * imgScale]);
      ctx.lineDashOffset = -windTime * 1.6 * imgScale;
      const menA = lerp(0.20, 0.46, fillRatio) * reflPulse * (1 - nightF * 0.65);
      ctx.strokeStyle = `rgba(${skyR}, ${skyG}, ${skyB}, ${menA.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.75, 1.05 * imgScale);
      traceCaveActiveWaterPath(ctx, basinCX, wCY, waterRX, waterRY, 0.968);
      ctx.stroke();
      ctx.restore();

      ctx.restore(); // end active water clip
      ctx.restore(); // end stone basin clip
    }

    // 3b. Floating dry leaf (/yaprak.png) — grounded with soft underwater shadow & delicate
    //     surface-tension meniscus rings where leaf edges kiss the water, rising with water level!
    const leafImg = getCachedImage('/yaprak.png');
    if (leafImg) {
      const floatF = clamp01(fillRatio / 0.06);
      const leafScale = lerp(0.86, 1.06, fillRatio);
      // Leaf sits slightly left-front of drip center so concentric ripples sweep gently beneath it
      const leafBaseX = toScreenX(0.799);
      const leafBaseY = toScreenY(lerp(0.834, surfaceNormY + 0.002, clamp01(fillRatio / 0.05)));

      // Gentle 60 FPS slow floating sway, drift & slow organic rotation
      const maxDriftX = Math.min(4.2 * imgScale, waterRX * 0.22);
      const maxDriftY = Math.min(2.0 * imgScale, waterRY * 0.18);
      const floatDriftX = Math.sin(windTime * 0.29 + 0.6) * maxDriftX * floatF;
      const floatDriftY = Math.cos(windTime * 0.24 + 1.9) * maxDriftY * floatF;
      const floatRotDeg =
        (Math.sin(windTime * 0.36) * 7.2 + Math.sin(windTime * 0.19 + 1.3) * 3.2) * floatF;

      // Brief gentle ripple bob when a stalactite droplet lands
      const imp = cave25DState.leafRippleBoost * floatF;
      const rippleRotDeg = Math.sin(windTime * 9.8) * 5.4 * imp;
      const rippleBobY = Math.cos(windTime * 8.6) * 1.35 * imgScale * imp;
      const rippleScale = 1 + Math.sin(windTime * 9.8) * 0.022 * imp;

      const lx = leafBaseX + floatDriftX;
      const ly = leafBaseY + floatDriftY + rippleBobY;
      const leafPngSize = ((0.036 / 0.68) * drawW) * leafScale * rippleScale;
      const totalRotRad = ((-14 + floatRotDeg + rippleRotDeg) * Math.PI) / 180;

      // Soft slightly-offset blurred underwater shadow on the submerged rock floor beneath the leaf
      const shadowSprite = getCave25DContactShadow();
      ctx.save();
      traceCaveStoneBasinClip(ctx, toScreenX, toScreenY);
      ctx.clip();

      const depthOffsetPx = lerp(1.6, 5.2, fillRatio) * imgScale;
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = lerp(0.54, 0.42, floatF);
      const shW = leafPngSize * 0.68;
      const shH = leafPngSize * 0.30;
      ctx.drawImage(
        shadowSprite,
        lx - shW * 0.5 + depthOffsetPx * 0.65,
        ly - shH * 0.5 + depthOffsetPx,
        shW,
        shH
      );

      // 1–2 delicate surface-tension meniscus ripples hugging where the leaf touches the water
      if (floatF > 0.15) {
        const tensPulse = 0.85 + 0.15 * Math.sin(windTime * 1.8);
        const rxLeaf = leafPngSize * 0.34;
        const ryLeaf = leafPngSize * 0.14;
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = `rgba(22, 18, 12, ${(0.24 * floatF).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.7, 0.9 * imgScale);
        ctx.beginPath();
        ctx.ellipse(lx, ly + 0.8 * imgScale, rxLeaf * 1.06, ryLeaf * 1.08, totalRotRad * 0.25, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(224, 238, 250, ${(0.34 * floatF * tensPulse * (1 - nightF * 0.65)).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.65, 0.85 * imgScale);
        ctx.beginPath();
        ctx.ellipse(lx, ly, rxLeaf * 1.14, ryLeaf * 1.16, totalRotRad * 0.25, 0.2, Math.PI * 1.65);
        ctx.stroke();
      }
      ctx.restore();

      // Draw plane-foreshortened dry leaf lying naturally flat on the floor / water surface
      ctx.save();
      ctx.translate(lx, ly);
      ctx.scale(1, 0.62);
      ctx.rotate(totalRotRad);
      ctx.drawImage(
        leafImg,
        -leafPngSize * 0.5,
        -leafPngSize * 0.5,
        leafPngSize,
        leafPngSize
      );
      ctx.restore();
    }
  }

  // 4. LIVING ANIMATED SEATED DERVISH ON SHEEPSKIN (mirrored /dervis-agac.png: centerX: 0.405, bottom y: 0.928, height: 0.405 * drawH)
  //    Matched to the cross-scene human scale reference, angled diagonally front-left toward the 0.74x-scaled rahle & open book.
  let liveDervishX = toScreenX(0.405);
  let liveDervishY = toScreenY(0.928);
  let liveDervishH = drawH * 0.405;
  let hasDervish = false;

  const dervishImg = getCachedImage('/dervis-agac.png');
  if (dervishImg) {
    hasDervish = true;
    const runDt = dt * (0.12 + 0.88 * activeF);

    // 4a. Posture Shift cycle (every 18–25s, duration ~2.6s)
    if (cave25DState.postureAge >= 0) {
      cave25DState.postureAge += dt;
      if (cave25DState.postureAge >= cave25DState.postureDur) {
        cave25DState.postureAge = -1;
        cave25DState.postureDir = -cave25DState.postureDir;
        cave25DState.postureCooldown = 18.0 + ((Math.sin(windTime * 3.17) * 0.5 + 0.5) * 7.0);
      }
    } else if (activeF > 0.35 && cave25DState.pageTurnAge < 0 && cave25DState.gazeAge < 0) {
      cave25DState.postureCooldown -= runDt;
      if (cave25DState.postureCooldown <= 0) {
        cave25DState.postureAge = 0;
        cave25DState.postureDur = 2.55;
      }
    }

    // 4b. Page-Turn Reach cycle (every 35–50s, duration ~2.55s, synced with onPageTurn audio + parchment sheen)
    if (cave25DState.pageTurnAge >= 0) {
      cave25DState.pageTurnAge += dt;
      const pNorm = clamp01(cave25DState.pageTurnAge / cave25DState.pageTurnDur);
      if (!cave25DState.pageTurnSoundFired && pNorm >= 0.36) {
        cave25DState.pageTurnSoundFired = true;
        if (isActivityRunning && !isSleeping) {
          p.onPageTurn?.();
        }
      }
      if (cave25DState.pageTurnAge >= cave25DState.pageTurnDur) {
        cave25DState.pageTurnAge = -1;
        cave25DState.pageTurnSoundFired = false;
        cave25DState.pageTurnCooldown = 35.0 + ((Math.cos(windTime * 2.13) * 0.5 + 0.5) * 15.0);
      }
    } else if (activeF > 0.45 && cave25DState.gazeAge < 0) {
      cave25DState.pageTurnCooldown -= runDt;
      if (cave25DState.pageTurnCooldown <= 0) {
        cave25DState.pageTurnAge = 0;
        cave25DState.pageTurnDur = 2.55;
        cave25DState.pageTurnSoundFired = false;
      }
    }

    // 4c. Contemplative Valley Gaze Pause (every 22–36s, duration 4–7s)
    if (cave25DState.gazeAge >= 0) {
      cave25DState.gazeAge += dt;
      if (cave25DState.gazeAge >= cave25DState.gazeDur) {
        cave25DState.gazeAge = -1;
        cave25DState.gazeCooldown = 22.0 + ((Math.sin(windTime * 1.91 + 1.4) * 0.5 + 0.5) * 14.0);
      }
    } else if (activeF > 0.40 && cave25DState.pageTurnAge < 0 && cave25DState.postureAge < 0) {
      cave25DState.gazeCooldown -= runDt;
      if (cave25DState.gazeCooldown <= 0) {
        cave25DState.gazeAge = 0;
        cave25DState.gazeDur = 4.0 + ((Math.cos(windTime * 4.21) * 0.5 + 0.5) * 3.0);
      }
    }

    let postureEnv = 0;
    if (cave25DState.postureAge >= 0) {
      const u = clamp01(cave25DState.postureAge / cave25DState.postureDur);
      postureEnv = Math.sin(u * Math.PI);
    }

    let pageReachEnv = 0;
    let pageFlipPhase = -1;
    if (cave25DState.pageTurnAge >= 0) {
      const u = clamp01(cave25DState.pageTurnAge / cave25DState.pageTurnDur);
      if (u < 0.42) {
        pageReachEnv = easeInOutSine(u / 0.42);
      } else if (u < 0.65) {
        pageReachEnv = 1 - 0.12 * Math.sin(((u - 0.42) / 0.23) * Math.PI);
      } else {
        pageReachEnv = 1 - easeInOutSine((u - 0.65) / 0.35);
      }
      if (u >= 0.30 && u <= 0.78) {
        pageFlipPhase = clamp01((u - 0.30) / 0.48);
      }
    }

    let gazeEnv = 0;
    if (cave25DState.gazeAge >= 0) {
      const u = clamp01(cave25DState.gazeAge / cave25DState.gazeDur);
      if (u < 0.22) {
        gazeEnv = easeInOutSine(u / 0.22);
      } else if (u > 0.78) {
        gazeEnv = 1 - easeInOutSine((u - 0.78) / 0.22);
      } else {
        gazeEnv = 1;
      }
    }

    // 4d. Subtle curved parchment page turn shimmer on the 0.74x-scaled open rahle manuscript (x: 0.208..0.326, y: 0.640..0.716)
    if (pageFlipPhase >= 0) {
      const bookLeft = toScreenX(0.208);
      const bookRight = toScreenX(0.326);
      const bookTop = toScreenY(0.640);
      const bookBot = toScreenY(0.716);
      const turnX = lerp(bookRight - drawW * 0.008, bookLeft + drawW * 0.008, easeInOutSine(pageFlipPhase));
      const archLift = Math.sin(pageFlipPhase * Math.PI) * drawH * 0.022;
      const pageW = drawW * (0.013 + 0.020 * Math.sin(pageFlipPhase * Math.PI));
      const pageAlpha = Math.sin(pageFlipPhase * Math.PI) * 0.64;

      ctx.save();
      const pgGrad = ctx.createLinearGradient(turnX - pageW, bookTop, turnX + pageW, bookBot);
      pgGrad.addColorStop(0.0, 'rgba(246, 232, 198, 0)');
      pgGrad.addColorStop(0.42, `rgba(252, 240, 210, ${pageAlpha.toFixed(3)})`);
      pgGrad.addColorStop(0.72, `rgba(222, 198, 158, ${(pageAlpha * 0.72).toFixed(3)})`);
      pgGrad.addColorStop(1.0, 'rgba(130, 102, 72, 0)');
      ctx.fillStyle = pgGrad;
      ctx.beginPath();
      ctx.moveTo(turnX - pageW * 0.5, bookBot);
      ctx.quadraticCurveTo(turnX - pageW * 0.2, bookTop - archLift, turnX + pageW * 0.55, bookTop - archLift * 0.65);
      ctx.lineTo(turnX + pageW * 0.35, bookBot - drawH * 0.005);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    const dervishX = toScreenX(0.405);
    const anchorY = toScreenY(0.928);
    const visualH = drawH * 0.405;
    // Visible seated figure occupies 0.837 of the square 2048x2048 transparent /dervis-agac.png (bottom at 0.937)
    const pngSize = visualH / 0.837;

    // Grounded soft contact shadow blending seamlessly into the white sheepskin (100% stationary)
    const shadowSprite = getCave25DContactShadow();
    ctx.save();
    ctx.globalAlpha = 0.74;
    const shW = pngSize * 0.86;
    const shH = pngSize * 0.21;
    ctx.drawImage(
      shadowSprite,
      dervishX - shW * 0.5,
      anchorY - shH * 0.54,
      shW,
      shH
    );
    ctx.restore();

    // Planted 100% solidly on the sheepskin — waist, hips, legs & rock floor stay 100% stationary!
    liveDervishX = dervishX;
    liveDervishY = anchorY;
    liveDervishH = visualH;

    const breathEnv = sampleCalmBreathingEnvelope(windTime, prefersReducedMotion());
    const breathPatch = getCaveDervishUpperBackBreathPatch(dervishImg);

    ctx.save();
    ctx.translate(liveDervishX, liveDervishY);
    // Horizontal mirror so dervish faces diagonally front-left toward the open book (0.25, 0.68)
    ctx.scale(-1, 1);

    // Layer 1: 100% stationary seated dervish base
    ctx.drawImage(
      dervishImg,
      -0.488 * pngSize,
      -0.937 * pngSize,
      pngSize,
      pngSize
    );

    // Layer 2: Soft radial-masked localized upper-back & shoulder 6s breathing (pivoted strictly at waist!)
    if (breathEnv > 0.0005) {
      const waistPivotX = (-0.488 + 0.455) * pngSize;
      const waistPivotY = (-0.937 + 0.635) * pngSize;
      const scaleX = 1 + breathEnv * 0.006;
      const scaleY = 1 + breathEnv * 0.014;
      const liftY = -breathEnv * 1.5 * imgScale;

      ctx.save();
      ctx.translate(waistPivotX, waistPivotY + liftY);
      ctx.scale(scaleX, scaleY);
      ctx.drawImage(
        breathPatch,
        -0.488 * pngSize - waistPivotX,
        -0.937 * pngSize - waistPivotY,
        pngSize,
        pngSize
      );
      ctx.restore();
    }

    ctx.restore();
  }

  // 5. SEAMLESS FULL-SCREEN ATMOSPHERIC COLOR GRADING (0, 0, W, H) — ZERO OVAL/ARC/BOX/CLIP MASKS!
  // 5a. Overcast / Rain / Snow full-screen cool atmospheric veil
  if (wetColdF > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgba(126, 148, 174, ${(wetColdF * 0.36).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    ctx.save();
    const coldGrad = ctx.createLinearGradient(0, 0, 0, H);
    coldGrad.addColorStop(0.0, `rgba(28, 42, 58, ${(wetColdF * 0.18).toFixed(3)})`);
    coldGrad.addColorStop(0.55, `rgba(22, 34, 48, ${(wetColdF * 0.12).toFixed(3)})`);
    coldGrad.addColorStop(1.0, `rgba(14, 22, 34, ${(wetColdF * 0.16).toFixed(3)})`);
    ctx.fillStyle = coldGrad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // 5b. Gün Doğumu: seamless full-screen warm golden-amber grade + edgeless radial sun glow
  if (sunriseF > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgba(255, 204, 152, ${(sunriseF * 0.28).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    ctx.save();
    const dawnFullGrad = ctx.createLinearGradient(0, 0, 0, H);
    dawnFullGrad.addColorStop(0.0, `rgba(255, 176, 132, ${(sunriseF * 0.16).toFixed(3)})`);
    dawnFullGrad.addColorStop(0.42, `rgba(255, 206, 142, ${(sunriseF * 0.12).toFixed(3)})`);
    dawnFullGrad.addColorStop(1.0, `rgba(82, 46, 36, ${(sunriseF * 0.12).toFixed(3)})`);
    ctx.fillStyle = dawnFullGrad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    const dawnSprite = getCave25DDawnGlow();
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const dawnR = drawW * 0.56;
    ctx.globalAlpha = clamp01(sunriseF * 0.34);
    ctx.drawImage(dawnSprite, toScreenX(0.64) - dawnR, toScreenY(0.28) - dawnR, dawnR * 2, dawnR * 2);

    // Soft drifting morning valley mist wisps (edge-faded alpha, zero clip)
    const mistSprite = getCave25DSmokeWisp();
    for (let i = 0; i < 4; i++) {
      const drift = ((windTime * (0.008 + i * 0.0025) + i * 0.27) % 1) * 0.44;
      const mxN = 0.37 + drift;
      const myN = 0.42 + (i % 2) * 0.075 + Math.sin(windTime * 0.35 + i) * 0.012;
      const softA = caveValleyPrecipSoftAlpha(mxN, myN);
      if (softA <= 0.02) continue;
      const mw = drawW * (0.20 + (i % 3) * 0.045);
      const mh = drawH * (0.075 + (i % 2) * 0.022);
      ctx.globalAlpha = clamp01(sunriseF * softA * (0.22 + (i % 2) * 0.06));
      ctx.drawImage(mistSprite, toScreenX(mxN) - mw * 0.5, toScreenY(myN) - mh * 0.5, mw, mh);
    }
    ctx.restore();
  }

  // 5c. Gün Batımı: seamless full-screen warm copper-amber grade + edgeless radial sun glow
  if (sunsetF > 0.02) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgba(222, 114, 64, ${(sunsetF * 0.44).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    ctx.save();
    const sunsetFullGrad = ctx.createLinearGradient(0, 0, 0, H);
    sunsetFullGrad.addColorStop(0.0, `rgba(118, 46, 62, ${(sunsetF * 0.18).toFixed(3)})`);
    sunsetFullGrad.addColorStop(0.42, `rgba(232, 108, 48, ${(sunsetF * 0.16).toFixed(3)})`);
    sunsetFullGrad.addColorStop(0.76, `rgba(156, 66, 36, ${(sunsetF * 0.14).toFixed(3)})`);
    sunsetFullGrad.addColorStop(1.0, `rgba(42, 18, 28, ${(sunsetF * 0.26).toFixed(3)})`);
    ctx.fillStyle = sunsetFullGrad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    const sunsetSprite = getCave25DSunsetGlow();
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const sunR = drawW * 0.58;
    ctx.globalAlpha = clamp01(sunsetF * 0.34);
    ctx.drawImage(sunsetSprite, toScreenX(0.66) - sunR, toScreenY(0.30) - sunR, sunR * 2, sunR * 2);
    ctx.restore();
  }

  // 5d. Gece / Mehtap: full-screen deep cool night navy multiply + seamless upper moonlight + edge vignette
  if (nightF > 0.02) {
    // Multiply entire canvas (outer valley, sky, cave rock walls, dervish, floor, glass) into deep cool night navy
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgba(16, 28, 58, ${(nightF * 0.78).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // Soft full-screen night depth balance
    ctx.save();
    const nightDepthGrad = ctx.createLinearGradient(0, 0, 0, H);
    nightDepthGrad.addColorStop(0.0, `rgba(10, 20, 48, ${(nightF * 0.26).toFixed(3)})`);
    nightDepthGrad.addColorStop(0.42, `rgba(12, 22, 46, ${(nightF * 0.14).toFixed(3)})`);
    nightDepthGrad.addColorStop(0.76, `rgba(7, 13, 28, ${(nightF * 0.24).toFixed(3)})`);
    nightDepthGrad.addColorStop(1.0, `rgba(5, 9, 20, ${(nightF * 0.36).toFixed(3)})`);
    ctx.fillStyle = nightDepthGrad;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // Very soft, seamless upper-sky cool silver moonlight vertical tone (fades completely to 0)
    const clearMoon = clamp01(nightF * (1 - wetColdF * 0.65));
    if (clearMoon > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const moonSkyGrad = ctx.createLinearGradient(0, 0, 0, H * 0.68);
      moonSkyGrad.addColorStop(0.0, `rgba(128, 164, 232, ${(clearMoon * 0.22).toFixed(3)})`);
      moonSkyGrad.addColorStop(0.40, `rgba(98, 134, 204, ${(clearMoon * 0.11).toFixed(3)})`);
      moonSkyGrad.addColorStop(0.78, `rgba(64, 96, 162, ${(clearMoon * 0.025).toFixed(3)})`);
      moonSkyGrad.addColorStop(1.0, 'rgba(42, 66, 120, 0)');
      ctx.fillStyle = moonSkyGrad;
      ctx.fillRect(0, 0, W, H * 0.68);

      // Gentle edgeless radial moonlight breath over the upper opening
      const moonSprite = getCave25DMoonGlow();
      const moonR = drawW * 0.44;
      ctx.globalAlpha = clamp01(clearMoon * 0.24);
      ctx.drawImage(
        moonSprite,
        toScreenX(0.58) - moonR,
        toScreenY(0.18) - moonR,
        moonR * 2,
        moonR * 2
      );
      ctx.restore();
    }

    // Subtle soft cave-edge & lower-floor vignette (zero hard boundary)
    const nightVig = getCave25DPauseVignette();
    ctx.save();
    ctx.globalAlpha = clamp01(nightF * 0.34);
    ctx.drawImage(nightVig, 0, 0, W, H);
    ctx.restore();
  }

  // 6. UPPER-SKY STARS, SOFT-FADED PRECIPITATION & NIGHT VALLEY FIREFLIES (ZERO HARD CLIP!)
  if (nightF > 0.05) {
    // 6a. Sparse twinkling stars strictly inside the upper sky band (x: 0.36–0.74, y: 0.08–0.28)
    const starVis = clamp01(nightF * (1 - wetColdF * 0.80));
    if (starVis > 0.03) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < CAVE_VALLEY_STARS.length; i++) {
        const st = CAVE_VALLEY_STARS[i];
        const edgeFade = caveSkyBandSoftAlpha(st.x, st.y);
        if (edgeFade <= 0.02) continue;
        const tw = 0.46 + 0.54 * Math.sin(windTime * (1.15 + (i % 4) * 0.32) + st.ph);
        const alpha = clamp01(starVis * edgeFade * tw * 0.85);
        if (alpha <= 0.025) continue;
        const sx = toScreenX(st.x);
        const sy = toScreenY(st.y);
        const sr = st.r * imgScale;

        // Delicate outer pinpoint halo
        ctx.fillStyle = `rgba(196, 222, 255, ${(alpha * 0.28).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sr * 2.3, 0, Math.PI * 2);
        ctx.fill();

        // Crisp star core
        ctx.fillStyle = `rgba(236, 244, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

  }

  // 6a-ii. SEAMLESS EDGELESS CAVE CAMPFIRE (20 soft radial flame tongues, zero clip seams,
  //        synced hearth-stone/floor/wall/dervish light bounce, heat shimmer, 0.8–2.0s sparks,
  //        valley-leaning smoke) + LIVING CAVE ATMOSPHERE (valley mist, 8 sunlit dust motes,
  //        progress-maturing valley warmth & final-quarter ember tone, rare moth, audio-synced dry droplet)
  renderCave3PLivingFireAndAtmosphere({
    ctx,
    bgImg,
    W,
    H,
    drawW,
    drawH,
    imgScale,
    toScreenX,
    toScreenY,
    dt,
    windTime,
    nightF,
    sunriseF,
    sunsetF,
    wetColdF,
    sessionProgress: fillRatio,
    hasDervish,
    liveDervishX,
    liveDervishY,
    liveDervishH,
    reducedMotion: prefersReducedMotion(),
  });

  // 6a-iii. Ultra-slow drifting clouds clipped softly to the cave mouth sky opening
  {
    const reducedMotion = prefersReducedMotion();
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(toScreenX(0.35), toScreenY(0.31));
    ctx.quadraticCurveTo(toScreenX(0.39), toScreenY(0.17), toScreenX(0.55), toScreenY(0.105));
    ctx.quadraticCurveTo(toScreenX(0.71), toScreenY(0.14), toScreenX(0.76), toScreenY(0.31));
    ctx.lineTo(toScreenX(0.35), toScreenY(0.31));
    ctx.closePath();
    ctx.clip();
    drawDriftingSkyClouds({
      ctx,
      regionX: toScreenX(0.35),
      regionY: toScreenY(0.10),
      regionW: drawW * 0.41,
      regionH: drawH * 0.21,
      windTime,
      windStrength: p.windStrength,
      nightF,
      goldenF: clamp01(sunriseF + sunsetF + 0.35),
      overcastF: wetColdF,
      opacityScale: 0.42,
      reducedMotion,
    });
    ctx.restore();
  }

  // 6a-iv. Serene distant valley glider bird (single bird per calm cycle, cubic-Bezier horizon departure with slow glide & long fade)
  if (nightF < 0.72 && wetColdF < 0.65) {
    const cycleDur = 24.0;
    const rawCycle = (windTime % cycleDur) / cycleDur;
    // Active for 68% of cycle, resting calmly 32% so a new bird never overlaps a departing bird!
    if (rawCycle < 0.68) {
      const u = rawCycle / 0.68;
      // Cubic Bezier curving gently across the sunlit valley and receding into the distant horizon mist
      const t = 0.5 - 0.5 * Math.cos(u * Math.PI);
      const omt = 1 - t;
      const p0x = 0.38;
      const p0y = 0.22;
      const p1x = 0.49;
      const p1y = 0.16;
      const p2x = 0.62;
      const p2y = 0.25;
      const p3x = 0.56;
      const p3y = 0.345;
      const nx = omt * omt * omt * p0x + 3 * omt * omt * t * p1x + 3 * omt * t * t * p2x + t * t * t * p3x;
      const ny = omt * omt * omt * p0y + 3 * omt * omt * t * p1y + 3 * omt * t * t * p2y + t * t * t * p3y;
      const dx = 3 * omt * omt * (p1x - p0x) + 6 * omt * t * (p2x - p1x) + 3 * t * t * (p3x - p2x);
      const dy = 3 * omt * omt * (p1y - p0y) + 6 * omt * t * (p2y - p1y) + 3 * t * t * (p3y - p2y);

      const softEdge = caveSkyBandSoftAlpha(nx, ny);
      const enterFade = clamp01(u / 0.18);
      const departU = clamp01((u - 0.42) / 0.58);
      const departFade = Math.pow(1 - departU, 1.7);
      const birdAlpha =
        softEdge * enterFade * departFade * (1 - nightF * 1.15) * (1 - wetColdF * 0.9) * 0.68;

      if (birdAlpha > 0.015) {
        const bx = toScreenX(nx);
        const by = toScreenY(ny);
        const span = Math.max(4.5, drawH * 0.0165 * lerp(1.0, 0.22, Math.pow(departU, 0.85)));
        // Wingbeats gradually slow down and settle into a serene horizon glide
        const glideBlend = clamp01(departU / 0.55);
        const wingWave = Math.sin(windTime * lerp(3.4, 1.1, glideBlend) + 0.7) * (1 - glideBlend * 0.82);
        const tipY = (-0.22 - wingWave * 0.55) * span * 0.52;
        const bank = Math.max(-0.22, Math.min(0.22, (dy / (Math.abs(dx) + 0.08)) * 0.25));

        const hazeMix = clamp01(departU * 0.88);
        const br = Math.round(lerp(56, sunriseF + sunsetF > 0.2 ? 222 : 196, hazeMix));
        const bg = Math.round(lerp(62, sunriseF + sunsetF > 0.2 ? 174 : 208, hazeMix));
        const bb = Math.round(lerp(72, sunriseF + sunsetF > 0.2 ? 138 : 220, hazeMix));

        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(bank);
        ctx.strokeStyle = `rgba(${br}, ${bg}, ${bb}, ${birdAlpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(0.85, span * 0.12);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-span, tipY);
        ctx.quadraticCurveTo(-span * 0.42, -span * 0.22 + tipY * 0.35, 0, 0);
        ctx.quadraticCurveTo(span * 0.42, -span * 0.22 + tipY * 0.35, span, tipY);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // 6a-v. Realistic Perching Bird landing calmly on the sunlit cave-mouth rock ledge (0.715, 0.637) every 40–90s
  cavePerchingBird.stepAndDraw(
    ctx,
    toScreenX,
    toScreenY,
    drawH,
    windTime,
    nightF,
    clamp01(sunriseF + sunsetF + 0.28),
    wetColdF,
    {
      perchX: 0.715,
      perchY: 0.637,
      perchFacing: -1,
      approachStartX: 0.50,
      approachStartY: 0.27,
      departEndX: 0.45,
      departEndY: 0.25,
      sizeFrac: 0.0195,
      initialDelaySec: 19,
    },
    prefersReducedMotion()
  );

  // 6b. Soft edge-faded distant valley mist & exterior valley rain (strictly outside cave mouth; zero snow/fireflies)
  if (wetColdF > 0.03) {
    const mistSprite = getCave25DSmokeWisp();
    ctx.save();
    ctx.globalAlpha = clamp01(wetColdF * (0.24 - nightF * 0.08));
    const mW = drawW * 0.48;
    const mH = drawH * 0.24;
    const mShift = Math.sin(windTime * 0.22) * drawW * 0.032;
    ctx.drawImage(mistSprite, toScreenX(0.57) + mShift - mW * 0.5, toScreenY(0.47) - mH * 0.5, mW, mH);
    ctx.restore();
  }
  if (p.rainIntensity > 0.04) {
    const rainF = clamp01(p.rainIntensity);
    ctx.save();
    ctx.lineCap = 'round';
    const rainCount = Math.round(54 * clamp01(rainF * 1.1));
    const slant = (0.11 + p.windStrength * 0.07) * drawH * 0.035;
    for (let i = 0; i < rainCount; i++) {
      const layer = i % 2;
      const speed = layer === 0 ? 0.52 + (i % 5) * 0.05 : 0.82 + (i % 4) * 0.07;
      const nx = 0.27 + (((i * 0.137 + windTime * (0.04 + layer * 0.02)) % 0.56) + 0.56) % 0.56;
      const ny = 0.05 + (((i * 0.219 + windTime * speed) % 0.58) + 0.58) % 0.58;
      const edgeFade = caveValleyPrecipSoftAlpha(nx, ny);
      if (edgeFade <= 0.02) continue;

      const rx = toScreenX(nx);
      const ry = toScreenY(ny);
      const len = (layer === 0 ? 13 : 20) * imgScale;
      const alpha = clamp01(rainF * edgeFade * (layer === 0 ? 0.22 : 0.34) * (1 - nightF * 0.28));
      ctx.strokeStyle = `rgba(208, 224, 240, ${alpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.65, (layer === 0 ? 0.72 : 1.0) * imgScale);
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - slant * (layer === 0 ? 0.75 : 1.1), ry + len);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 7. POST-GRADE NIGHT/FIRE WATER FRESNEL, DUAL-STROKE ELLIPTICAL RIPPLES & STALACTITE DROPLET
  //    (Zero stray vertical overflow lines; droplet stops cleanly at active surfaceScreenY!)
  {
    const waveY = Math.sin(windTime * 2.0) * 0.45 * imgScale * (0.25 + 0.75 * fillRatio);
    const wCY = waterCenterY + waveY;

    // 7a. Post-grade nocturnal/fire Fresnel sheen + dual-stroke perspective ripples strictly inside active water
    ctx.save();
    traceCaveStoneBasinClip(ctx, toScreenX, toScreenY);
    ctx.clip();
    traceCaveActiveWaterPath(ctx, basinCX, wCY, waterRX, waterRY, 1.0);
    ctx.clip();

    // Directional nocturnal moonlight Fresnel reflection (upper-left cool indigo-silver fading to 0 on right)
    if (nightF > 0.08) {
      const moonPulse = 0.88 + 0.12 * Math.sin(windTime * 2.1 + 0.7);
      const nightFresnel = ctx.createLinearGradient(
        basinCX - waterRX * 0.92,
        wCY - waterRY * 0.86,
        basinCX + waterRX * 0.72,
        wCY + waterRY * 0.72
      );
      const moonA = 0.44 * nightF * (1 - wetColdF * 0.45) * lerp(0.4, 1.0, clamp01(fillRatio / 0.16)) * moonPulse;
      nightFresnel.addColorStop(0.0, `rgba(148, 178, 232, ${moonA.toFixed(3)})`);
      nightFresnel.addColorStop(0.40, `rgba(110, 142, 204, ${(moonA * 0.46).toFixed(3)})`);
      nightFresnel.addColorStop(0.75, `rgba(76, 108, 172, ${(moonA * 0.10).toFixed(3)})`);
      nightFresnel.addColorStop(1.0, 'rgba(60, 88, 148, 0)');
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = nightFresnel;
      ctx.fillRect(basinCX - waterRX * 1.2, wCY - waterRY * 1.2, waterRX * 2.4, waterRY * 2.4);
      ctx.restore();
    }

    // Perspective-flattened DUAL-STROKE ripples (thin bright crest + thin soft dark trough)
    if (cave25DState.ripples.length > 0) {
      const warmTint = clamp01(sunsetF * 0.55);
      const crR = Math.round(lerp(228, 255, warmTint));
      const crG = Math.round(lerp(242, 224, warmTint));
      const crB = Math.round(lerp(255, 186, warmTint));

      for (let i = 0; i < cave25DState.ripples.length; i++) {
        const rp = cave25DState.ripples[i];
        if (rp.age < 0) continue;
        const t = clamp01(rp.age / rp.life);
        const easeOut = 1 - Math.pow(1 - t, 2.15);
        const maxRipRX = Math.max(drawW * 0.020, waterRX * 0.92);
        const rx = Math.max(2.5, maxRipRX * lerp(0.06, rp.maxScale, easeOut));
        const ry = Math.max(1.1, rx * 0.38);
        const fade = (1 - t) * (1 - t);
        const brightA = fade * (0.68 - nightF * 0.16);
        const darkA = fade * (0.36 - nightF * 0.10);
        if (brightA <= 0.02) continue;

        // Subtle dark lower wave trough
        ctx.strokeStyle = `rgba(18, 16, 12, ${darkA.toFixed(3)})`;
        ctx.lineWidth = Math.max(0.75, (1.25 - t * 0.5) * imgScale);
        ctx.beginPath();
        ctx.ellipse(dripCX, surfaceScreenY + 1.0 * imgScale, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Crisp luminous upper wave crest
        ctx.strokeStyle = `rgba(${crR}, ${crG}, ${crB}, ${brightA.toFixed(3)})`;
        ctx.lineWidth = Math.max(0.75, (1.2 - t * 0.55) * imgScale);
        ctx.beginPath();
        ctx.ellipse(dripCX, surfaceScreenY, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore(); // end active water + stone basin clip

    // 7b. Tiny airborne micro splash droplets strictly ABOVE active water surfaceY
    if (cave25DState.splashes.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < cave25DState.splashes.length; i++) {
        const sp = cave25DState.splashes[i];
        const sy = toScreenY(surfaceNormY + sp.y);
        if (sy > surfaceScreenY) continue;
        const alpha = clamp01((1 - sp.age / sp.life) * (0.86 - nightF * 0.20));
        const sx = toScreenX(0.812 + sp.x);
        const sr = (1.25 + (1 - sp.age / sp.life) * 0.65) * imgScale;
        ctx.fillStyle = `rgba(232, 246, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 7c. Swelling & gravity-falling translucent droplet from stalactite tip (0.812, 0.305)
    //     Strictly clamped so it NEVER passes below surfaceScreenY or over the front rock rim!
    const dropBright = clamp01(1 - nightF * 0.32);
    if (cave25DState.dropPhase === 'swell') {
      const t = clamp01(cave25DState.dropTimer / 0.56);
      const r = lerp(1.1, 3.2, easeInOutSine(t)) * imgScale;
      const dx = dripCX;
      const dy = toScreenY(0.305) + r * 0.9;
      ctx.save();
      const dg = ctx.createRadialGradient(dx - r * 0.3, dy - r * 0.3, 0.4, dx, dy, r * 1.25);
      dg.addColorStop(0.0, `rgba(255, 255, 255, ${(0.96 * dropBright).toFixed(3)})`);
      dg.addColorStop(0.5, `rgba(196, 232, 252, ${(0.68 * dropBright).toFixed(3)})`);
      dg.addColorStop(1.0, 'rgba(120, 178, 212, 0.10)');
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.moveTo(dx, toScreenY(0.303));
      ctx.bezierCurveTo(dx + r * 0.95, dy - r * 0.25, dx + r, dy + r * 1.1, dx, dy + r * 1.25);
      ctx.bezierCurveTo(dx - r, dy + r * 1.1, dx - r * 0.95, dy - r * 0.25, dx, toScreenY(0.303));
      ctx.fill();
      ctx.restore();
    } else if (cave25DState.dropPhase === 'fall' && cave25DState.dropY < surfaceNormY) {
      const dx = dripCX;
      const dy = Math.min(toScreenY(cave25DState.dropY), surfaceScreenY - 1);
      const speedStretch = clamp01(cave25DState.dropVel / 1.25);
      const dropW = lerp(2.5, 1.8, speedStretch) * imgScale;
      const dropH = lerp(5.6, 13.8, speedStretch) * imgScale;

      ctx.save();
      // Hard horizontal clip right at active water surfaceScreenY so droplet never pokes below surface!
      ctx.beginPath();
      ctx.rect(dx - dropW * 4, toScreenY(0.30), dropW * 8, Math.max(0, surfaceScreenY - toScreenY(0.30)));
      ctx.clip();

      const fg = ctx.createLinearGradient(dx, dy - dropH, dx, dy + dropW);
      fg.addColorStop(0.0, 'rgba(204, 234, 252, 0.10)');
      fg.addColorStop(0.55, `rgba(220, 242, 255, ${(0.74 * dropBright).toFixed(3)})`);
      fg.addColorStop(1.0, `rgba(255, 255, 255, ${(0.96 * dropBright).toFixed(3)})`);
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(dx, dy - dropH);
      ctx.quadraticCurveTo(dx + dropW, dy - dropH * 0.18, dx, dy + dropW * 1.15);
      ctx.quadraticCurveTo(dx - dropW, dy - dropH * 0.18, dx, dy - dropH);
      ctx.fill();

      ctx.fillStyle = `rgba(255, 255, 255, ${(0.94 * dropBright).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(dx - dropW * 0.28, dy - dropW * 0.15, Math.max(0.8, 0.92 * imgScale), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // 8. Subtle serenity vignette when paused/sleeping
  if (isCalmPaused) {
    const vig = getCave25DPauseVignette();
    ctx.save();
    ctx.globalAlpha = isSleeping ? 0.38 : 0.14;
    ctx.drawImage(vig, 0, 0, W, H);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * ============================================================================
 * REBUILT LAYERED NATURAL STONE CAVE SANCTUARY (MAĞARA İÇİ — UZLET)
 * - Uses 2.5D live photo/sprite cave experience (/magara-bg.jpg + /dervis-oturan.png)
 * ============================================================================
 */
export function renderDetailedCaveSanctuary(
  p: SanctuaryRenderParams,
  _drawMountainValleyVista: (
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    horizonY: number,
    palette: AtmospherePalette
  ) => void,
  _drawLeaningStaff: (
    ctx: CanvasRenderingContext2D,
    baseX: number,
    baseY: number,
    topX: number,
    topY: number,
    dH: number,
    fireGlow: number,
    palette: AtmospherePalette
  ) => void
): void {
  // Read Mağara 2.5D background strictly from the global singleton image cache
  const caveBgImg = getCachedImage(MAGARA_3P_BG_URL);
  if (caveBgImg) {
    renderCave25DPhotoScene(p, caveBgImg);
  }
}
