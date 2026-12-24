import { AtmospherePalette, RGB, rgbStr } from './atmosphere';

export type RoadsidePropKind =
  | 'wildflower_daisy'
  | 'wildflower_poppy'
  | 'wildflower_yellow'
  | 'mossy_rock'
  | 'tall_grass_wheat'
  | 'meadow_shrub'
  | 'stone_fountain'
  | 'wooden_fence'
  | 'stone_wall'
  | 'milestone';

export interface RoadsideProp {
  id: number;
  kind: RoadsidePropKind;
  x: number; // lateral world offset relative to footpath center
  worldZ: number; // permanent world distance along the journey
  scale: number;
  seed: number;
  phase: number;
  flip: -1 | 1;
}

function blendRGB(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Renders crisp, high-DPI natural roadside elements & rare Anatolian waymarks in true 3D perspective:
 * - Wildflowers (white daisies, crimson poppies, warm yellow blossoms) swaying gently in wind
 * - Mossy field stones & natural limestone outcrops
 * - Tall seed-head meadow grasses & low shrubs
 * - Rare Anatolian waymarks (old stone fountain/pınar, weathered wooden fence, low dry-stone wall, milestone)
 * Zero shadowBlur, zero ctx.filter, zero per-frame image allocations -> guaranteed 60 FPS!
 */
export function drawRoadsideProp(
  ctx: CanvasRenderingContext2D,
  prop: RoadsideProp,
  relZ: number,
  screenX: number,
  groundY: number,
  unitScale: number,
  sunX: number,
  windTime: number,
  windStrength: number,
  palette: AtmospherePalette
): void {
  const pxScale = unitScale * prop.scale;
  if (pxScale < 2.2) return;

  const maxVisibleZ =
    prop.kind === 'stone_fountain' ||
    prop.kind === 'wooden_fence' ||
    prop.kind === 'stone_wall' ||
    prop.kind === 'milestone'
      ? 48
      : 32;

  const distNorm = Math.max(0, Math.min(1, (relZ - 1.5) / maxVisibleZ));
  const hazeMix = Math.pow(distNorm, 0.88) * (0.44 + palette.mistAlpha * 0.34);
  const horizonFade = Math.min(1, Math.max(0, (maxVisibleZ - relZ) / 6.5));
  const nearFade = Math.min(1, Math.max(0, (relZ - 0.5) / 0.38));
  const alpha = horizonFade * nearFade;
  if (alpha <= 0.015) return;

  const sunSide = sunX >= screenX ? 1 : -1;
  const gust =
    Math.sin(windTime * (1.6 + windStrength * 0.55) + prop.phase) * windStrength * 0.24 +
    Math.cos(windTime * 2.7 + prop.phase * 1.3) * windStrength * 0.08;

  ctx.save();
  ctx.globalAlpha = alpha;

  switch (prop.kind) {
    case 'wildflower_daisy':
      drawWildflowerCluster(ctx, screenX, groundY, pxScale, prop.seed, gust, 'daisy', hazeMix, palette);
      break;
    case 'wildflower_poppy':
      drawWildflowerCluster(ctx, screenX, groundY, pxScale, prop.seed, gust, 'poppy', hazeMix, palette);
      break;
    case 'wildflower_yellow':
      drawWildflowerCluster(ctx, screenX, groundY, pxScale, prop.seed, gust, 'yellow', hazeMix, palette);
      break;
    case 'mossy_rock':
      drawMossyRock(ctx, screenX, groundY, pxScale, prop.seed, prop.flip, sunSide, hazeMix, palette);
      break;
    case 'tall_grass_wheat':
      drawTallWheatGrass(ctx, screenX, groundY, pxScale, prop.seed, gust, hazeMix, palette);
      break;
    case 'meadow_shrub':
      drawMeadowShrub(ctx, screenX, groundY, pxScale, prop.seed, gust, sunSide, hazeMix, palette);
      break;
    case 'stone_fountain':
      drawStoneFountain(ctx, screenX, groundY, pxScale, prop.flip, sunSide, windTime, hazeMix, palette);
      break;
    case 'wooden_fence':
      drawWoodenFence(ctx, screenX, groundY, pxScale, prop.seed, prop.flip, sunSide, hazeMix, palette);
      break;
    case 'stone_wall':
      drawStoneWall(ctx, screenX, groundY, pxScale, prop.seed, prop.flip, sunSide, hazeMix, palette);
      break;
    case 'milestone':
      drawMilestone(ctx, screenX, groundY, pxScale, prop.flip, sunSide, hazeMix, palette);
      break;
  }

  ctx.restore();
}

/** Crisp swaying meadow wildflowers — in winter (snowFactor > 0.08), renders ONLY frosted dry winter stalks & thin snow drifts (zero flowers!) */
function drawWildflowerCluster(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  seed: number,
  gust: number,
  variant: 'daisy' | 'poppy' | 'yellow',
  hazeMix: number,
  palette: AtmospherePalette
): void {
  const rand = createRng(seed);
  const dl = 0.58 + palette.daylightFactor * 0.42;

  // STRICT ZERO-FLOWER WINTER RULE: No blooms or fresh spring green grass on snow!
  if (palette.snowFactor > 0.08) {
    const dryStalkRGB = blendRGB(
      [Math.round(118 * dl), Math.round(104 * dl), Math.round(86 * dl)],
      palette.mistColor,
      hazeMix
    );
    const frostTipRGB = blendRGB(
      [Math.round(218 * dl), Math.round(226 * dl), Math.round(234 * dl)],
      palette.mistColor,
      hazeMix * 0.75
    );

    // Small sculpted snow drift cushion around base of dried stalks
    ctx.fillStyle = rgbStr(palette.grassHighlight, 0.68 * Math.min(1, palette.snowFactor * 1.3) * (1 - hazeMix * 0.4));
    ctx.beginPath();
    ctx.ellipse(x + scale * 0.06, y + 0.8, scale * 0.54, Math.max(1.4, scale * 0.15), 0, 0, Math.PI * 2);
    ctx.fill();

    // Sparse brittle dried brown-grey winter grass stalks poking through snow with delicate frost tips
    const dryCount = scale > 16 ? 5 : 3;
    ctx.lineCap = 'round';
    for (let i = 0; i < dryCount; i++) {
      const ox = (rand() - 0.5) * scale * 0.68;
      const sh = scale * (0.28 + rand() * 0.34);
      const bend = ((rand() - 0.5) * 0.45 + gust * 0.95) * sh;
      const tx = x + ox + bend;
      const ty = y - sh;
      ctx.strokeStyle = rgbStr(dryStalkRGB, 0.84);
      ctx.lineWidth = Math.max(0.7, scale * 0.032);
      ctx.beginPath();
      ctx.moveTo(x + ox, y);
      ctx.quadraticCurveTo(x + ox + bend * 0.38, y - sh * 0.55, tx, ty);
      ctx.stroke();

      // Tiny frost rime glinting near stalk tip
      if (scale > 9) {
        ctx.strokeStyle = rgbStr(frostTipRGB, 0.68);
        ctx.lineWidth = Math.max(0.65, scale * 0.025);
        ctx.beginPath();
        ctx.moveTo(x + ox + bend * 0.72, y - sh * 0.78);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }
    }
    return;
  }

  const count = scale > 18 ? 6 : 4;
  const stemRGB = blendRGB(
    [Math.round(palette.grassBase[0] * 0.85), Math.round(palette.grassBase[1] * 0.92), Math.round(palette.grassBase[2] * 0.85)],
    palette.mistColor,
    hazeMix
  );
  const leafRGB = blendRGB(palette.treeFoliageMid, palette.mistColor, hazeMix);

  // Subtle base turf shadow
  ctx.fillStyle = `rgba(14, 42, 12, ${(0.22 * (1 - hazeMix)).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(x, y + 1, scale * 0.52, Math.max(1.2, scale * 0.12), 0, 0, Math.PI * 2);
  ctx.fill();

  // Small crisp basal grass blades
  ctx.strokeStyle = rgbStr(leafRGB, 0.88);
  ctx.lineWidth = Math.max(0.75, scale * 0.036);
  ctx.lineCap = 'round';
  for (let b = 0; b < 5; b++) {
    const ox = (rand() - 0.5) * scale * 0.72;
    const bh = scale * (0.28 + rand() * 0.28);
    const lean = ((rand() - 0.5) * 0.55 + gust * 0.7) * bh;
    ctx.beginPath();
    ctx.moveTo(x + ox, y);
    ctx.quadraticCurveTo(x + ox + lean * 0.4, y - bh * 0.55, x + ox + lean, y - bh);
    ctx.stroke();
  }

  // Individual flower stems & crisp blooms
  for (let i = 0; i < count; i++) {
    const ox = (rand() - 0.5) * scale * 0.82;
    const stemH = scale * (0.42 + rand() * 0.44);
    const bend = ((rand() - 0.5) * 0.28 + gust * 0.85) * stemH;
    const fx = x + ox + bend;
    const fy = y - stemH;

    // Stem
    ctx.strokeStyle = rgbStr(stemRGB, 0.92);
    ctx.lineWidth = Math.max(0.75, scale * 0.032);
    ctx.beginPath();
    ctx.moveTo(x + ox, y);
    ctx.quadraticCurveTo(x + ox + bend * 0.35, y - stemH * 0.52, fx, fy);
    ctx.stroke();

    const bloomR = Math.max(1.4, scale * (variant === 'poppy' ? 0.145 : 0.125) * (0.8 + rand() * 0.38));

    if (variant === 'daisy') {
      const petalCol = blendRGB([Math.round(252 * dl), Math.round(250 * dl), Math.round(244 * dl)], palette.mistColor, hazeMix * 0.75);
      const centerCol = blendRGB([Math.round(242 * dl), Math.round(196 * dl), Math.round(44 * dl)], palette.mistColor, hazeMix * 0.7);
      ctx.fillStyle = rgbStr(petalCol);
      if (bloomR >= 2.6) {
        // 6 crisp radiating daisy petals
        for (let p = 0; p < 6; p++) {
          const ang = (p / 6) * Math.PI * 2 + seed * 0.1;
          ctx.beginPath();
          ctx.ellipse(
            fx + Math.cos(ang) * bloomR * 0.58,
            fy + Math.sin(ang) * bloomR * 0.42,
            bloomR * 0.52,
            bloomR * 0.24,
            ang,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
      } else {
        ctx.beginPath();
        ctx.arc(fx, fy, bloomR * 0.95, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = rgbStr(centerCol);
      ctx.beginPath();
      ctx.arc(fx, fy, bloomR * 0.38, 0, Math.PI * 2);
      ctx.fill();
    } else if (variant === 'poppy') {
      const crimsonDark = blendRGB([Math.round(182 * dl), Math.round(28 * dl), Math.round(24 * dl)], palette.mistColor, hazeMix * 0.75);
      const crimsonBright = blendRGB([Math.round(234 * dl), Math.round(52 * dl), Math.round(38 * dl)], palette.mistColor, hazeMix * 0.7);
      ctx.fillStyle = rgbStr(crimsonDark);
      ctx.beginPath();
      ctx.ellipse(fx, fy, bloomR * 1.05, bloomR * 0.78, (rand() - 0.5) * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgbStr(crimsonBright);
      ctx.beginPath();
      ctx.ellipse(fx - bloomR * 0.16, fy - bloomR * 0.14, bloomR * 0.72, bloomR * 0.56, 0, 0, Math.PI * 2);
      ctx.fill();
      if (bloomR >= 2.4) {
        ctx.fillStyle = 'rgba(28, 12, 12, 0.85)';
        ctx.beginPath();
        ctx.arc(fx, fy + bloomR * 0.04, bloomR * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const goldBase = blendRGB([Math.round(244 * dl), Math.round(202 * dl), Math.round(46 * dl)], palette.mistColor, hazeMix * 0.75);
      const goldBright = blendRGB([Math.round(255 * dl), Math.round(236 * dl), Math.round(112 * dl)], palette.mistColor, hazeMix * 0.7);
      ctx.fillStyle = rgbStr(goldBase);
      ctx.beginPath();
      ctx.arc(fx, fy, bloomR * 0.92, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgbStr(goldBright);
      ctx.beginPath();
      ctx.arc(fx - bloomR * 0.2, fy - bloomR * 0.2, bloomR * 0.46, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Faceted mossy Anatolian field rock / limestone outcrop with ground contact shadow & grass blades */
function drawMossyRock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  seed: number,
  flip: -1 | 1,
  sunSide: number,
  hazeMix: number,
  palette: AtmospherePalette
): void {
  const rand = createRng(seed);
  const w = scale * (0.95 + rand() * 0.45);
  const h = scale * (0.48 + rand() * 0.28);
  const dl = 0.46 + palette.daylightFactor * 0.54;

  const stoneLit = blendRGB([Math.round(176 * dl), Math.round(170 * dl), Math.round(154 * dl)], palette.mistColor, hazeMix);
  const stoneMid = blendRGB([Math.round(126 * dl), Math.round(122 * dl), Math.round(112 * dl)], palette.mistColor, hazeMix);
  const stoneDark = blendRGB([Math.round(78 * dl), Math.round(78 * dl), Math.round(72 * dl)], palette.mistColor, hazeMix);
  const mossCol = blendRGB([Math.round(92 * dl), Math.round(138 * dl), Math.round(52 * dl)], palette.mistColor, hazeMix);

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flip, 1);

  // Ground shadow
  ctx.fillStyle = `rgba(10, 28, 10, ${(palette.shadowAlpha * 0.44 * (1 - hazeMix * 0.7)).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(-sunSide * flip * w * 0.14, h * 0.06, w * 0.68, Math.max(1.5, h * 0.2), 0, 0, Math.PI * 2);
  ctx.fill();

  // Main faceted limestone body
  ctx.fillStyle = rgbStr(stoneMid);
  ctx.beginPath();
  ctx.moveTo(-w * 0.54, 0);
  ctx.lineTo(-w * 0.44, -h * 0.58);
  ctx.lineTo(-w * 0.12, -h * 0.96);
  ctx.lineTo(w * 0.28, -h * 0.84);
  ctx.lineTo(w * 0.52, -h * 0.36);
  ctx.lineTo(w * 0.48, 0);
  ctx.closePath();
  ctx.fill();

  // Sunlit upper plane facet
  ctx.fillStyle = rgbStr(stoneLit);
  ctx.beginPath();
  ctx.moveTo(-w * 0.44, -h * 0.58);
  ctx.lineTo(-w * 0.12, -h * 0.96);
  ctx.lineTo(w * 0.28, -h * 0.84);
  ctx.lineTo(w * 0.12, -h * 0.46);
  ctx.lineTo(-w * 0.24, -h * 0.38);
  ctx.closePath();
  ctx.fill();

  // Shaded lower-right fracture plane
  ctx.fillStyle = rgbStr(stoneDark, 0.72);
  ctx.beginPath();
  ctx.moveTo(w * 0.12, -h * 0.46);
  ctx.lineTo(w * 0.28, -h * 0.84);
  ctx.lineTo(w * 0.52, -h * 0.36);
  ctx.lineTo(w * 0.48, 0);
  ctx.lineTo(w * 0.04, 0);
  ctx.closePath();
  ctx.fill();

  // Natural olive-green moss cushion in lush seasons -> soft snow cap in winter!
  if (palette.snowFactor > 0.15) {
    ctx.fillStyle = rgbStr(palette.grassHighlight, 0.82 * Math.min(1, palette.snowFactor * 1.2));
    ctx.beginPath();
    ctx.ellipse(-w * 0.08, -h * 0.68, w * 0.34, h * 0.19, -0.15, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = rgbStr(mossCol, 0.84);
    ctx.beginPath();
    ctx.ellipse(-w * 0.18, -h * 0.62, w * 0.24, h * 0.18, -0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // Companion smaller pebble at base
  ctx.fillStyle = rgbStr(stoneMid);
  ctx.beginPath();
  ctx.ellipse(w * 0.58, -h * 0.1, w * 0.18, h * 0.15, 0, 0, Math.PI * 2);
  ctx.fill();

  // Nestling base grass blades (frosted dried brown-grey twigs in winter!)
  const grassCol =
    palette.snowFactor > 0.12
      ? blendRGB([Math.round(112 * dl), Math.round(98 * dl), Math.round(82 * dl)], palette.mistColor, hazeMix)
      : blendRGB(palette.treeFoliageDark, palette.mistColor, hazeMix);
  ctx.strokeStyle = rgbStr(grassCol, 0.85);
  ctx.lineWidth = Math.max(0.75, scale * 0.036);
  ctx.lineCap = 'round';
  for (let i = -2; i <= 2; i++) {
    const gx = i * w * 0.2;
    ctx.beginPath();
    ctx.moveTo(gx, 1);
    ctx.lineTo(gx + (i < 0 ? -w * 0.06 : w * 0.06), -h * (0.22 + (Math.abs(i) % 2) * 0.1));
    ctx.stroke();
  }

  ctx.restore();
}

/** Graceful tall wind-bent meadow grass (transforms into frosted dry beige-grey winter reeds on snow!) */
function drawTallWheatGrass(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  seed: number,
  gust: number,
  hazeMix: number,
  palette: AtmospherePalette
): void {
  const rand = createRng(seed);
  const isWinter = palette.snowFactor > 0.12;
  const stalks = scale > 18 ? (isWinter ? 6 : 8) : isWinter ? 4 : 5;
  const dl = 0.52 + palette.daylightFactor * 0.48;

  const baseGreen = isWinter
    ? blendRGB([Math.round(116 * dl), Math.round(100 * dl), Math.round(82 * dl)], palette.mistColor, hazeMix)
    : blendRGB(palette.treeFoliageMid, palette.mistColor, hazeMix);
  const litGreen = isWinter
    ? blendRGB([Math.round(176 * dl), Math.round(166 * dl), Math.round(154 * dl)], palette.mistColor, hazeMix * 0.85)
    : blendRGB(palette.grassHighlight, palette.mistColor, hazeMix * 0.85);
  const seedGold = isWinter
    ? blendRGB([Math.round(196 * dl), Math.round(192 * dl), Math.round(186 * dl)], palette.mistColor, hazeMix * 0.8)
    : blendRGB([Math.round(226 * dl), Math.round(196 * dl), Math.round(112 * dl)], palette.mistColor, hazeMix * 0.8);

  if (isWinter) {
    ctx.fillStyle = rgbStr(palette.grassHighlight, 0.58 * Math.min(1, palette.snowFactor * 1.2) * (1 - hazeMix * 0.4));
    ctx.beginPath();
    ctx.ellipse(x, y + 0.8, scale * 0.46, Math.max(1.2, scale * 0.12), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.lineCap = 'round';
  for (let i = 0; i < stalks; i++) {
    const u = stalks > 1 ? i / (stalks - 1) - 0.5 : 0;
    const bx = x + u * scale * 0.65;
    const h = scale * (0.72 + rand() * 0.55) * (isWinter ? 0.82 : 1.0);
    const bend = (u * 0.45 + (rand() - 0.5) * 0.2 + gust * 1.15) * h * 0.62;
    const tx = bx + bend;
    const ty = y - h;
    const cx = bx + bend * 0.32;
    const cy = y - h * 0.55;

    ctx.strokeStyle = rgbStr(i % 2 === 0 ? baseGreen : litGreen, 0.90);
    ctx.lineWidth = Math.max(0.75, scale * 0.032);
    ctx.beginPath();
    ctx.moveTo(bx, y);
    ctx.quadraticCurveTo(cx, cy, tx, ty);
    ctx.stroke();

    // Slender wild-oat / frosted seed head on taller stalks
    if (h > scale * (isWinter ? 0.72 : 0.85) && scale > 7) {
      const ang = Math.atan2(ty - cy, tx - cx);
      ctx.fillStyle = rgbStr(seedGold, 0.86);
      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.max(1.8, scale * 0.14), Math.max(0.85, scale * 0.042), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

/** Compact natural meadow bush / wild thyme shrub clump */
function drawMeadowShrub(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  seed: number,
  gust: number,
  sunSide: number,
  hazeMix: number,
  palette: AtmospherePalette
): void {
  const rand = createRng(seed);
  const darkCol = blendRGB(palette.treeFoliageDark, palette.mistColor, hazeMix);
  const midCol = blendRGB(palette.treeFoliageMid, palette.mistColor, hazeMix);
  const litCol = blendRGB(palette.treeFoliageLit, palette.mistColor, hazeMix * 0.85);
  const sway = gust * scale * 0.08;

  ctx.fillStyle = `rgba(10, 30, 10, ${(palette.shadowAlpha * 0.36 * (1 - hazeMix * 0.7)).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(x - sunSide * scale * 0.12, y + 1, scale * 0.78, Math.max(1.5, scale * 0.16), 0, 0, Math.PI * 2);
  ctx.fill();

  const lobes = 5;
  for (let i = 0; i < lobes; i++) {
    const u = i / (lobes - 1) - 0.5;
    const lx = x + u * scale * 0.9 + sway;
    const ly = y - scale * (0.26 + (1 - Math.abs(u) * 1.4) * 0.22 + rand() * 0.08);
    const rx = scale * (0.28 + rand() * 0.12);
    const ry = rx * 0.76;

    ctx.fillStyle = rgbStr(darkCol);
    ctx.beginPath();
    ctx.ellipse(lx, ly + ry * 0.15, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = rgbStr(midCol);
    ctx.beginPath();
    ctx.ellipse(lx + sunSide * rx * 0.1, ly - ry * 0.05, rx * 0.84, ry * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = rgbStr(litCol, 0.82);
    ctx.beginPath();
    ctx.ellipse(lx + sunSide * rx * 0.22, ly - ry * 0.24, rx * 0.5, ry * 0.46, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Rare Anatolian roadside stone fountain (Eski Taş Çeşme / Pınar)
 * Arched cut-stone wall, stone trough (yalak), delicate shimmering water stream & mossy apron.
 */
function drawStoneFountain(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  flip: -1 | 1,
  sunSide: number,
  windTime: number,
  hazeMix: number,
  palette: AtmospherePalette
): void {
  const h = scale * 2.15;
  const w = h * 0.84;
  const dl = 0.45 + palette.daylightFactor * 0.55;

  const stoneLit = blendRGB([Math.round(196 * dl), Math.round(188 * dl), Math.round(168 * dl)], palette.mistColor, hazeMix);
  const stoneMid = blendRGB([Math.round(154 * dl), Math.round(146 * dl), Math.round(130 * dl)], palette.mistColor, hazeMix);
  const stoneDark = blendRGB([Math.round(92 * dl), Math.round(88 * dl), Math.round(78 * dl)], palette.mistColor, hazeMix);
  const archShadow = blendRGB([Math.round(44 * dl), Math.round(42 * dl), Math.round(38 * dl)], palette.mistColor, hazeMix);
  const mossCol = blendRGB([Math.round(86 * dl), Math.round(132 * dl), Math.round(48 * dl)], palette.mistColor, hazeMix);
  const waterCol = blendRGB([Math.round(176 * dl), Math.round(218 * dl), Math.round(236 * dl)], palette.mistColor, hazeMix * 0.5);

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flip, 1);

  // Ground shadow
  ctx.fillStyle = `rgba(10, 28, 10, ${(palette.shadowAlpha * 0.46 * (1 - hazeMix * 0.7)).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(-sunSide * flip * w * 0.18, h * 0.03, w * 0.72, Math.max(2, h * 0.09), 0, 0, Math.PI * 2);
  ctx.fill();

  // Main cut-stone monument body
  ctx.fillStyle = rgbStr(stoneMid);
  ctx.beginPath();
  ctx.moveTo(-w * 0.48, 0);
  ctx.lineTo(-w * 0.46, -h * 0.84);
  ctx.lineTo(0, -h * 1.0);
  ctx.lineTo(w * 0.46, -h * 0.84);
  ctx.lineTo(w * 0.48, 0);
  ctx.closePath();
  ctx.fill();

  // Sunlit stone pediment cap & side highlight
  ctx.fillStyle = rgbStr(stoneLit);
  ctx.beginPath();
  ctx.moveTo(-w * 0.52, -h * 0.82);
  ctx.lineTo(0, -h * 1.02);
  ctx.lineTo(w * 0.52, -h * 0.82);
  ctx.lineTo(w * 0.48, -h * 0.76);
  ctx.lineTo(0, -h * 0.94);
  ctx.lineTo(-w * 0.48, -h * 0.76);
  ctx.closePath();
  ctx.fill();

  // Shaded side thickness (3D depth)
  ctx.fillStyle = rgbStr(stoneDark);
  ctx.fillRect(w * 0.36, -h * 0.82, w * 0.14, h * 0.82);

  // Subtle cut-stone block mortar courses
  if (h > 22) {
    ctx.strokeStyle = rgbStr(stoneDark, 0.35);
    ctx.lineWidth = Math.max(0.6, h * 0.012);
    for (let row = 1; row <= 4; row++) {
      const ry = -h * (row * 0.18);
      ctx.beginPath();
      ctx.moveTo(-w * 0.46, ry);
      ctx.lineTo(w * 0.36, ry);
      ctx.stroke();
    }
  }

  // Pointed Seljuk/Ottoman arch niche
  ctx.fillStyle = rgbStr(archShadow);
  ctx.beginPath();
  ctx.moveTo(-w * 0.24, -h * 0.22);
  ctx.lineTo(-w * 0.24, -h * 0.52);
  ctx.quadraticCurveTo(-w * 0.2, -h * 0.72, 0, -h * 0.76);
  ctx.quadraticCurveTo(w * 0.2, -h * 0.72, w * 0.24, -h * 0.52);
  ctx.lineTo(w * 0.24, -h * 0.22);
  ctx.closePath();
  ctx.fill();

  // Bronze spout & gentle glistening water arc into stone trough (yalak)
  ctx.fillStyle = rgbStr(stoneDark);
  ctx.fillRect(-w * 0.04, -h * 0.48, w * 0.08, h * 0.04);

  const shimmer = 0.65 + 0.35 * Math.sin(windTime * 7.5);
  ctx.strokeStyle = rgbStr(waterCol, 0.78 * shimmer);
  ctx.lineWidth = Math.max(0.85, w * 0.04);
  ctx.beginPath();
  ctx.moveTo(0, -h * 0.45);
  ctx.quadraticCurveTo(w * 0.02, -h * 0.34, 0, -h * 0.22);
  ctx.stroke();

  // Carved stone water trough (yalak)
  ctx.fillStyle = rgbStr(stoneLit);
  ctx.fillRect(-w * 0.36, -h * 0.24, w * 0.72, h * 0.24);
  ctx.fillStyle = rgbStr(waterCol, 0.62);
  ctx.fillRect(-w * 0.3, -h * 0.22, w * 0.6, h * 0.055);
  ctx.fillStyle = rgbStr(stoneDark, 0.48);
  ctx.fillRect(-w * 0.36, -h * 0.08, w * 0.72, h * 0.08);

  // Mossy damp patches near trough & roof corner
  ctx.fillStyle = rgbStr(mossCol, 0.78);
  ctx.beginPath();
  ctx.ellipse(-w * 0.36, -h * 0.03, w * 0.14, h * 0.055, 0, 0, Math.PI * 2);
  ctx.ellipse(w * 0.22, -h * 0.88, w * 0.12, h * 0.045, 0.25, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/** Rare weathered Anatolian wooden pasture fence & boundary posts */
function drawWoodenFence(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  seed: number,
  flip: -1 | 1,
  sunSide: number,
  hazeMix: number,
  palette: AtmospherePalette
): void {
  const rand = createRng(seed);
  const h = scale * 1.18;
  const span = scale * 2.25;
  const dl = 0.42 + palette.daylightFactor * 0.58;

  const woodLit = blendRGB([Math.round(142 * dl), Math.round(112 * dl), Math.round(78 * dl)], palette.mistColor, hazeMix);
  const woodDark = blendRGB([Math.round(82 * dl), Math.round(62 * dl), Math.round(42 * dl)], palette.mistColor, hazeMix);

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flip, 1);

  // Ground shadow
  ctx.fillStyle = `rgba(10, 26, 10, ${(palette.shadowAlpha * 0.36 * (1 - hazeMix * 0.7)).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(-sunSide * flip * span * 0.08, 2, span * 0.56, Math.max(1.5, h * 0.12), 0, 0, Math.PI * 2);
  ctx.fill();

  const postOffsets = [-span * 0.44, 0, span * 0.44];
  const postTops: { x: number; y: number }[] = [];
  const postW = Math.max(1.5, scale * 0.13);

  // Draw 3 weathered slightly leaning wooden posts
  for (let i = 0; i < postOffsets.length; i++) {
    const px = postOffsets[i];
    const lean = (rand() - 0.5) * h * 0.14;
    const ph = h * (0.88 + rand() * 0.2);
    postTops.push({ x: px + lean, y: -ph });

    ctx.fillStyle = rgbStr(woodDark);
    ctx.beginPath();
    ctx.moveTo(px - postW * 0.55, 1);
    ctx.lineTo(px + lean - postW * 0.45, -ph);
    ctx.lineTo(px + lean + postW * 0.45, -ph);
    ctx.lineTo(px + postW * 0.55, 1);
    ctx.closePath();
    ctx.fill();

    // Sunlit timber grain face
    ctx.fillStyle = rgbStr(woodLit);
    ctx.beginPath();
    ctx.moveTo(px - postW * 0.48, 1);
    ctx.lineTo(px + lean - postW * 0.4, -ph);
    ctx.lineTo(px + lean, -ph);
    ctx.lineTo(px, 1);
    ctx.closePath();
    ctx.fill();
  }

  // Two rustic horizontal wooden rails connecting the posts
  ctx.lineCap = 'round';
  for (const frac of [0.34, 0.72]) {
    ctx.strokeStyle = rgbStr(woodDark);
    ctx.lineWidth = Math.max(1.2, postW * 0.75);
    ctx.beginPath();
    ctx.moveTo(postOffsets[0] + (postTops[0].x - postOffsets[0]) * frac, postTops[0].y * frac);
    ctx.lineTo(postOffsets[1] + (postTops[1].x - postOffsets[1]) * frac, postTops[1].y * frac);
    ctx.lineTo(postOffsets[2] + (postTops[2].x - postOffsets[2]) * frac, postTops[2].y * frac);
    ctx.stroke();

    ctx.strokeStyle = rgbStr(woodLit, 0.85);
    ctx.lineWidth = Math.max(0.7, postW * 0.34);
    ctx.beginPath();
    ctx.moveTo(postOffsets[0] + (postTops[0].x - postOffsets[0]) * frac, postTops[0].y * frac - postW * 0.16);
    ctx.lineTo(postOffsets[1] + (postTops[1].x - postOffsets[1]) * frac, postTops[1].y * frac - postW * 0.16);
    ctx.lineTo(postOffsets[2] + (postTops[2].x - postOffsets[2]) * frac, postTops[2].y * frac - postW * 0.16);
    ctx.stroke();
  }

  ctx.restore();
}

/** Rare low dry-stone wall ruin (Alçak Taş Duvar Kalıntısı) */
function drawStoneWall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  seed: number,
  flip: -1 | 1,
  sunSide: number,
  hazeMix: number,
  palette: AtmospherePalette
): void {
  const rand = createRng(seed);
  const w = scale * 2.4;
  const h = scale * 0.76;
  const dl = 0.45 + palette.daylightFactor * 0.55;

  const stoneLit = blendRGB([Math.round(182 * dl), Math.round(176 * dl), Math.round(158 * dl)], palette.mistColor, hazeMix);
  const stoneMid = blendRGB([Math.round(134 * dl), Math.round(130 * dl), Math.round(118 * dl)], palette.mistColor, hazeMix);
  const stoneDark = blendRGB([Math.round(82 * dl), Math.round(80 * dl), Math.round(72 * dl)], palette.mistColor, hazeMix);
  const mossCol = blendRGB([Math.round(88 * dl), Math.round(136 * dl), Math.round(48 * dl)], palette.mistColor, hazeMix);

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flip, 1);

  ctx.fillStyle = `rgba(10, 26, 10, ${(palette.shadowAlpha * 0.42 * (1 - hazeMix * 0.7)).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(-sunSide * flip * w * 0.08, 2, w * 0.56, Math.max(1.5, h * 0.2), 0, 0, Math.PI * 2);
  ctx.fill();

  // Stacked dry-stone courses tapering down naturally at one weathered end
  const cols = 6;
  const rows = 3;
  for (let r = 0; r < rows; r++) {
    const colCount = r === 2 ? cols - 2 : cols;
    for (let c = 0; c < colCount; c++) {
      const sw = (w / cols) * (0.86 + rand() * 0.22);
      const sh = (h / rows) * (0.82 + rand() * 0.24);
      const sx = -w * 0.48 + (c + (r % 2) * 0.28) * (w / cols);
      const sy = -(r + 1) * (h / rows);
      const col = rand() > 0.55 ? stoneLit : rand() > 0.35 ? stoneMid : stoneDark;
      ctx.fillStyle = rgbStr(col);
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, sh, Math.max(1, sh * 0.24));
      ctx.fill();
      ctx.strokeStyle = rgbStr(stoneDark, 0.45);
      ctx.lineWidth = Math.max(0.6, scale * 0.025);
      ctx.stroke();
    }
  }

  // Mossy crown tuft
  ctx.fillStyle = rgbStr(mossCol, 0.8);
  ctx.beginPath();
  ctx.ellipse(-w * 0.12, -h * 0.92, w * 0.16, h * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/** Rare weathered carved roadside milestone / Menzil marker stone */
function drawMilestone(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  flip: -1 | 1,
  sunSide: number,
  hazeMix: number,
  palette: AtmospherePalette
): void {
  const h = scale * 1.15;
  const w = h * 0.46;
  const dl = 0.46 + palette.daylightFactor * 0.54;

  const stoneLit = blendRGB([Math.round(196 * dl), Math.round(190 * dl), Math.round(172 * dl)], palette.mistColor, hazeMix);
  const stoneMid = blendRGB([Math.round(148 * dl), Math.round(142 * dl), Math.round(128 * dl)], palette.mistColor, hazeMix);
  const stoneDark = blendRGB([Math.round(88 * dl), Math.round(84 * dl), Math.round(74 * dl)], palette.mistColor, hazeMix);
  const mossCol = blendRGB([Math.round(92 * dl), Math.round(138 * dl), Math.round(52 * dl)], palette.mistColor, hazeMix);

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flip, 1);

  ctx.fillStyle = `rgba(10, 26, 10, ${(palette.shadowAlpha * 0.42 * (1 - hazeMix * 0.7)).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(-sunSide * flip * w * 0.35, 1.5, w * 0.95, Math.max(1.5, h * 0.12), 0, 0, Math.PI * 2);
  ctx.fill();

  // Slightly tilted ancient limestone marker post with arched dome top
  ctx.rotate(0.045);
  ctx.fillStyle = rgbStr(stoneMid);
  ctx.beginPath();
  ctx.moveTo(-w * 0.52, 0);
  ctx.lineTo(-w * 0.46, -h * 0.72);
  ctx.quadraticCurveTo(-w * 0.42, -h, 0, -h);
  ctx.quadraticCurveTo(w * 0.42, -h, w * 0.46, -h * 0.72);
  ctx.lineTo(w * 0.52, 0);
  ctx.closePath();
  ctx.fill();

  // Sunlit face
  ctx.fillStyle = rgbStr(stoneLit);
  ctx.beginPath();
  ctx.moveTo(-w * 0.46, 0);
  ctx.lineTo(-w * 0.41, -h * 0.72);
  ctx.quadraticCurveTo(-w * 0.36, -h * 0.96, 0, -h * 0.97);
  ctx.lineTo(w * 0.12, -h * 0.94);
  ctx.lineTo(w * 0.16, 0);
  ctx.closePath();
  ctx.fill();

  // Carved horizontal inscription groove
  if (h > 14) {
    ctx.strokeStyle = rgbStr(stoneDark, 0.52);
    ctx.lineWidth = Math.max(0.7, w * 0.06);
    ctx.beginPath();
    ctx.moveTo(-w * 0.24, -h * 0.62);
    ctx.lineTo(w * 0.16, -h * 0.62);
    ctx.moveTo(-w * 0.18, -h * 0.48);
    ctx.lineTo(w * 0.1, -h * 0.48);
    ctx.stroke();
  }

  // Lichen / moss spot at bottom corner
  ctx.fillStyle = rgbStr(mossCol, 0.78);
  ctx.beginPath();
  ctx.ellipse(-w * 0.32, -h * 0.12, w * 0.18, h * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}
