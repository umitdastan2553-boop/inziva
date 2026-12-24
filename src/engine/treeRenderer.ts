import { AtmospherePalette, RGB, rgbStr } from './atmosphere';

export type TreeSpecies = 'oak' | 'cypress' | 'poplar' | 'willow';

export interface ParallaxTree {
  id: number;
  x: number; // lateral offset relative to footpath center (negative = left, positive = right)
  worldZ: number; // permanent world distance along the journey (never wraps!)
  species: TreeSpecies;
  heightScale: number; // 0.85..1.35
  canopySeed: number;
  lean: number;
  swayPhase: number;
}

function blendRGB(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function pseudoRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Renders a crisp botanical tree (Anatolian Oak/Plane, Slender Cypress, Graceful Willow, or Poplar)
 * in perspective along the green meadow path with gnarled bark, branching limbs, layered foliage
 * lighting, grounded shadow, and smooth atmospheric distance perspective fade.
 */
export function drawParallaxTree(
  ctx: CanvasRenderingContext2D,
  tree: ParallaxTree,
  relZ: number,
  screenX: number,
  groundY: number,
  pixelHeight: number,
  sunX: number,
  windTime: number,
  windStrength: number,
  palette: AtmospherePalette
): void {
  if (pixelHeight < 3.5) return;

  // Smooth aerial perspective fade as tree emerges from distant horizon
  const distNorm = Math.max(0, Math.min(1, (relZ - 2.4) / 48));
  const hazeMix = Math.pow(distNorm, 0.85) * (0.42 + palette.mistAlpha * 0.34);
  const horizonFade = Math.min(1, Math.max(0, (56 - relZ) / 10));
  const nearFade = Math.min(1, Math.max(0, (relZ - 0.52) / 0.45));
  const alphaFade = horizonFade * nearFade;
  if (alphaFade <= 0.01) return;

  const darkLeaf = blendRGB(palette.treeFoliageDark, palette.mistColor, hazeMix);
  const midLeaf = blendRGB(palette.treeFoliageMid, palette.mistColor, hazeMix);
  const litLeaf = blendRGB(palette.treeFoliageLit, palette.mistColor, hazeMix * 0.82);
  const trunkColor = blendRGB(
    [
      Math.round(36 + palette.daylightFactor * 28),
      Math.round(26 + palette.daylightFactor * 21),
      Math.round(18 + palette.daylightFactor * 14),
    ],
    palette.mistColor,
    hazeMix
  );

  const sunSide = sunX >= screenX ? 1 : -1;
  const sway =
    Math.sin(windTime * (1.1 + windStrength * 0.34) + tree.swayPhase) *
    pixelHeight *
    0.014 *
    windStrength;

  ctx.save();
  ctx.globalAlpha = alphaFade;

  // Soft directional meadow/snow ground shadow (lightweight crisp fill, zero shadowBlur)
  const shadowDir = -sunSide * (0.38 + (1 - palette.sunElevation) * 0.48);
  const shadowRx = pixelHeight * (tree.species === 'oak' || tree.species === 'willow' ? 0.46 : 0.22);
  const shadowRy = Math.max(1.5, pixelHeight * 0.085);
  const shadowCx = screenX + shadowDir * pixelHeight * 0.24;
  const sR = Math.round(10 + palette.snowFactor * 48);
  const sG = Math.round(26 + palette.snowFactor * 48);
  const sB = Math.round(10 + palette.snowFactor * 94);
  ctx.fillStyle = `rgba(${sR}, ${sG}, ${sB}, ${(palette.shadowAlpha * 0.34 * (1 - hazeMix * 0.72)).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(shadowCx, groundY + shadowRy * 0.16, shadowRx, shadowRy, 0, 0, Math.PI * 2);
  ctx.fill();

  if (tree.species === 'oak') {
    drawOakTree(
      ctx,
      screenX,
      groundY,
      pixelHeight,
      sway,
      tree.lean,
      tree.canopySeed,
      sunSide,
      trunkColor,
      darkLeaf,
      midLeaf,
      litLeaf,
      palette
    );
  } else if (tree.species === 'cypress') {
    drawCypressTree(
      ctx,
      screenX,
      groundY,
      pixelHeight,
      sway,
      tree.lean,
      sunSide,
      trunkColor,
      darkLeaf,
      midLeaf,
      litLeaf
    );
  } else if (tree.species === 'willow') {
    drawWillowTree(
      ctx,
      screenX,
      groundY,
      pixelHeight,
      sway,
      tree.lean,
      tree.canopySeed,
      sunSide,
      windTime,
      windStrength,
      trunkColor,
      darkLeaf,
      midLeaf,
      litLeaf
    );
  } else {
    drawPoplarTree(
      ctx,
      screenX,
      groundY,
      pixelHeight,
      sway,
      tree.lean,
      tree.canopySeed,
      sunSide,
      trunkColor,
      darkLeaf,
      midLeaf,
      litLeaf
    );
  }

  ctx.restore();
}

/** Broad spreading Anatolian oak / plane tree with organic limbs & dappled multi-tone foliage */
function drawOakTree(
  ctx: CanvasRenderingContext2D,
  x: number,
  groundY: number,
  H: number,
  sway: number,
  lean: number,
  seed: number,
  sunSide: number,
  trunkRGB: RGB,
  darkLeaf: RGB,
  midLeaf: RGB,
  litLeaf: RGB,
  palette: AtmospherePalette
): void {
  const rand = pseudoRand(seed);
  const trunkW = Math.max(1.2, H * 0.068);
  const trunkTopY = groundY - H * 0.44;
  const trunkTopX = x + lean * H * 0.06 + sway * 0.25;

  // Tapered gnarled trunk with subtle root flare
  ctx.fillStyle = rgbStr(trunkRGB);
  ctx.beginPath();
  ctx.moveTo(x - trunkW * 0.78, groundY + 1);
  ctx.quadraticCurveTo(x - trunkW * 0.42, groundY - H * 0.22, trunkTopX - trunkW * 0.34, trunkTopY);
  ctx.lineTo(trunkTopX + trunkW * 0.34, trunkTopY);
  ctx.quadraticCurveTo(x + trunkW * 0.42, groundY - H * 0.22, x + trunkW * 0.78, groundY + 1);
  ctx.closePath();
  ctx.fill();

  // Main upper structural limbs forking into canopy
  if (H > 18) {
    ctx.strokeStyle = rgbStr(trunkRGB);
    ctx.lineCap = 'round';
    const limbs = [
      { dx: -0.22, dy: -0.24, w: 0.48 },
      { dx: 0.02, dy: -0.32, w: 0.44 },
      { dx: 0.24, dy: -0.22, w: 0.46 },
    ];
    for (const l of limbs) {
      ctx.lineWidth = Math.max(1, trunkW * l.w);
      ctx.beginPath();
      ctx.moveTo(trunkTopX, trunkTopY + H * 0.04);
      ctx.quadraticCurveTo(
        trunkTopX + l.dx * H * 0.45 + sway * 0.4,
        trunkTopY + l.dy * H * 0.45,
        trunkTopX + l.dx * H + sway * 0.7,
        trunkTopY + l.dy * H
      );
      ctx.stroke();
    }
  }

  // Organic multi-cluster botanical canopy (deep interior -> rich mid -> sunlit crown leaves)
  const canopyCy = groundY - H * 0.66;
  const canopyRx = H * 0.42;
  const canopyRy = H * 0.34;
  const clusters: { ox: number; oy: number; rx: number; ry: number }[] = [];
  const count = H > 26 ? 15 : 8;

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.5;
    const dist = i < 4 ? rand() * 0.34 : 0.42 + rand() * 0.48;
    const ox = Math.cos(angle) * canopyRx * dist;
    const oy = Math.sin(angle) * canopyRy * dist * (Math.sin(angle) > 0 ? 0.72 : 1.05);
    const rx = H * (0.12 + rand() * 0.11);
    const ry = rx * (0.72 + rand() * 0.28);
    clusters.push({ ox, oy, rx, ry });
  }

  // Pass 1: Deep underside & interior shadow foliage
  ctx.fillStyle = rgbStr(darkLeaf);
  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i];
    ctx.beginPath();
    ctx.ellipse(
      trunkTopX + c.ox + sway * 0.8,
      canopyCy + c.oy + H * 0.035,
      c.rx * 1.04,
      c.ry * 1.02,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  // Pass 2: Mid-canopy lush emerald/olive clusters
  ctx.fillStyle = rgbStr(midLeaf);
  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i];
    ctx.beginPath();
    ctx.ellipse(
      trunkTopX + c.ox + sunSide * H * 0.018 + sway * 0.9,
      canopyCy + c.oy - H * 0.01,
      c.rx * 0.9,
      c.ry * 0.86,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  // Pass 3: Sunlit upper-crown botanical leaf highlights
  ctx.fillStyle = rgbStr(litLeaf, 0.85);
  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i];
    if (c.oy > canopyRy * 0.22) continue;
    ctx.beginPath();
    ctx.ellipse(
      trunkTopX + c.ox + sunSide * H * 0.04 + sway,
      canopyCy + c.oy - H * 0.042,
      c.rx * 0.62,
      c.ry * 0.56,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  // Subtle rim glint on crown edge during sunrise/daylight
  if (H > 22 && palette.rimIntensity > 0.35) {
    ctx.fillStyle = rgbStr(palette.rimLight, 0.16 * palette.rimIntensity);
    ctx.beginPath();
    ctx.ellipse(
      trunkTopX + sunSide * canopyRx * 0.25 + sway,
      canopyCy - canopyRy * 0.55,
      canopyRx * 0.55,
      canopyRy * 0.28,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }
}

/** Slender Anatolian cypress (selvi) swaying gracefully at its flame-shaped apex */
function drawCypressTree(
  ctx: CanvasRenderingContext2D,
  x: number,
  groundY: number,
  H: number,
  sway: number,
  lean: number,
  sunSide: number,
  trunkRGB: RGB,
  darkLeaf: RGB,
  midLeaf: RGB,
  litLeaf: RGB
): void {
  const w = Math.max(2.2, H * 0.125);
  const tipX = x + lean * H * 0.06 + sway * 1.15;
  const tipY = groundY - H;

  // Short sturdy trunk base
  ctx.fillStyle = rgbStr(trunkRGB);
  ctx.fillRect(x - w * 0.16, groundY - H * 0.14, w * 0.32, H * 0.15);

  // Dark deep-emerald core spire
  ctx.fillStyle = rgbStr(darkLeaf);
  ctx.beginPath();
  ctx.moveTo(x - w * 0.52, groundY - H * 0.09);
  ctx.bezierCurveTo(
    x - w * 1.08,
    groundY - H * 0.36,
    x - w * 0.72 + sway * 0.55,
    groundY - H * 0.74,
    tipX,
    tipY
  );
  ctx.bezierCurveTo(
    x + w * 0.72 + sway * 0.55,
    groundY - H * 0.74,
    x + w * 1.08,
    groundY - H * 0.36,
    x + w * 0.52,
    groundY - H * 0.09
  );
  ctx.closePath();
  ctx.fill();

  // Sun-facing vertical textured foliage side
  ctx.fillStyle = rgbStr(midLeaf, 0.82);
  ctx.beginPath();
  ctx.moveTo(x + sunSide * w * 0.05, groundY - H * 0.12);
  ctx.bezierCurveTo(
    x + sunSide * w * 0.85,
    groundY - H * 0.38,
    x + sunSide * w * 0.58 + sway * 0.6,
    groundY - H * 0.74,
    tipX,
    tipY
  );
  ctx.quadraticCurveTo(
    x + sunSide * w * 0.12 + sway * 0.45,
    groundY - H * 0.52,
    x + sunSide * w * 0.05,
    groundY - H * 0.12
  );
  ctx.closePath();
  ctx.fill();

  // Sunlit edge highlight
  ctx.strokeStyle = rgbStr(litLeaf, 0.55);
  ctx.lineWidth = Math.max(0.8, w * 0.16);
  ctx.beginPath();
  ctx.moveTo(x + sunSide * w * 0.55, groundY - H * 0.2);
  ctx.quadraticCurveTo(
    x + sunSide * w * 0.66 + sway * 0.5,
    groundY - H * 0.62,
    tipX,
    tipY
  );
  ctx.stroke();
}

/** Graceful Anatolian poplar (kavak) with airy vertical shimmering sunlit clusters */
function drawPoplarTree(
  ctx: CanvasRenderingContext2D,
  x: number,
  groundY: number,
  H: number,
  sway: number,
  lean: number,
  seed: number,
  sunSide: number,
  trunkRGB: RGB,
  darkLeaf: RGB,
  midLeaf: RGB,
  litLeaf: RGB
): void {
  const rand = pseudoRand(seed + 19);
  const w = Math.max(2.6, H * 0.175);
  const trunkW = Math.max(1, H * 0.036);

  // Slender pale-bark poplar trunk
  ctx.fillStyle = rgbStr(trunkRGB);
  ctx.beginPath();
  ctx.moveTo(x - trunkW * 0.6, groundY + 1);
  ctx.lineTo(x + lean * H * 0.04 + sway * 0.35 - trunkW * 0.2, groundY - H * 0.65);
  ctx.lineTo(x + lean * H * 0.04 + sway * 0.35 + trunkW * 0.2, groundY - H * 0.65);
  ctx.lineTo(x + trunkW * 0.6, groundY + 1);
  ctx.closePath();
  ctx.fill();

  // Layered airy ascending leaf clusters
  const tiers = 7;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const cy = groundY - H * (0.24 + t * 0.68);
    const tierW = w * (0.55 + Math.sin(t * Math.PI * 0.88 + 0.25) * 0.65);
    const tierH = H * (0.12 + (1 - t) * 0.05);
    const ox = (rand() - 0.5) * tierW * 0.35 + lean * H * 0.05 * t + sway * (0.35 + t * 0.85);

    ctx.fillStyle = rgbStr(darkLeaf);
    ctx.beginPath();
    ctx.ellipse(x + ox - sunSide * tierW * 0.1, cy + tierH * 0.14, tierW, tierH, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = rgbStr(midLeaf);
    ctx.beginPath();
    ctx.ellipse(x + ox, cy, tierW * 0.88, tierH * 0.88, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = rgbStr(litLeaf, 0.82);
    ctx.beginPath();
    ctx.ellipse(
      x + ox + sunSide * tierW * 0.24,
      cy - tierH * 0.22,
      tierW * 0.54,
      tierH * 0.56,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }
}

/** Solitary weeping willow (söğüt) with arched boughs and gently swaying emerald leaf curtains */
function drawWillowTree(
  ctx: CanvasRenderingContext2D,
  x: number,
  groundY: number,
  H: number,
  sway: number,
  lean: number,
  seed: number,
  sunSide: number,
  windTime: number,
  windStrength: number,
  trunkRGB: RGB,
  darkLeaf: RGB,
  midLeaf: RGB,
  litLeaf: RGB
): void {
  const rand = pseudoRand(seed + 41);
  const trunkW = Math.max(1.2, H * 0.062);
  const crownX = x + lean * H * 0.08 + sway * 0.35;
  const crownY = groundY - H * 0.64;

  // Gently curving weathered willow trunk
  ctx.fillStyle = rgbStr(trunkRGB);
  ctx.beginPath();
  ctx.moveTo(x - trunkW * 0.82, groundY + 1);
  ctx.quadraticCurveTo(x - trunkW * 0.35, groundY - H * 0.3, crownX - trunkW * 0.36, crownY + H * 0.14);
  ctx.lineTo(crownX + trunkW * 0.36, crownY + H * 0.14);
  ctx.quadraticCurveTo(x + trunkW * 0.4, groundY - H * 0.3, x + trunkW * 0.82, groundY + 1);
  ctx.closePath();
  ctx.fill();

  // Layered domed crown base
  const rx = H * 0.44;
  const ry = H * 0.27;
  ctx.fillStyle = rgbStr(darkLeaf);
  ctx.beginPath();
  ctx.ellipse(crownX + sway * 0.6, crownY + ry * 0.14, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = rgbStr(midLeaf);
  ctx.beginPath();
  ctx.ellipse(crownX + sunSide * rx * 0.08 + sway * 0.75, crownY - ry * 0.08, rx * 0.92, ry * 0.86, 0, 0, Math.PI * 2);
  ctx.fill();

  // Graceful trailing weeping willow leaf strands cascading downward & swaying softly in breeze
  const strands = H > 26 ? 14 : 8;
  ctx.lineCap = 'round';
  for (let i = 0; i < strands; i++) {
    const u = strands > 1 ? i / (strands - 1) - 0.5 : 0;
    const arch = Math.cos(u * Math.PI * 0.92);
    const sx = crownX + u * rx * 1.9 + sway * 0.7;
    const sy = crownY - ry * 0.35 * arch + rand() * ry * 0.25;
    const len = H * (0.38 + arch * 0.24 + rand() * 0.12);
    const strandGust =
      sway * 1.35 + Math.sin(windTime * (1.8 + windStrength * 0.45) + i * 0.85) * H * 0.025 * windStrength;
    const isLitSide = u * sunSide > -0.1;

    ctx.strokeStyle = rgbStr(i % 3 === 0 ? darkLeaf : isLitSide ? litLeaf : midLeaf, isLitSide ? 0.86 : 0.88);
    ctx.lineWidth = Math.max(0.9, H * 0.026 * (0.75 + rand() * 0.45));
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + strandGust * 0.35, sy + len * 0.55, sx + strandGust, sy + len);
    ctx.stroke();
  }

  // Sunlit willow dome highlight
  ctx.fillStyle = rgbStr(litLeaf, 0.82);
  ctx.beginPath();
  ctx.ellipse(crownX + sunSide * rx * 0.2 + sway * 0.85, crownY - ry * 0.36, rx * 0.56, ry * 0.44, 0, 0, Math.PI * 2);
  ctx.fill();
}
