/**
 * Procedural offscreen textures generated once in memory for authentic
 * 35mm film grain, majestic volumetric cumulus clouds, and hand-woven Anatolian heybe fabric.
 */

export interface ProceduralAssets {
  filmGrain: HTMLCanvasElement;
  heybeCanvas: HTMLCanvasElement;
  meadowMicroTexture: HTMLCanvasElement;
  woolFabricTexture: HTMLCanvasElement;
  cloudSprites: HTMLCanvasElement[];
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createFilmGrainCanvas(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const rand = seededRand(90210);

  for (let i = 0; i < data.length; i += 4) {
    const n = (rand() + rand() + rand() - 1.5) * 90;
    const v = Math.max(0, Math.min(255, Math.round(128 + n)));
    data[i] = v;
    data[i + 1] = Math.max(0, Math.min(255, v - 1));
    data[i + 2] = Math.max(0, Math.min(255, v - 3));
    data[i + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

function createHeybeTexture(): HTMLCanvasElement {
  const w = 160;
  const h = 210;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const rand = seededRand(4417);

  const baseGrad = ctx.createLinearGradient(0, 0, w, h);
  baseGrad.addColorStop(0, '#d8c7ab');
  baseGrad.addColorStop(0.5, '#c7b292');
  baseGrad.addColorStop(1, '#ae9777');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y += 2) {
    const shade = (rand() - 0.5) * 18;
    ctx.fillStyle =
      shade > 0
        ? `rgba(255, 245, 224, ${shade / 240})`
        : `rgba(52, 34, 22, ${-shade / 220})`;
    ctx.fillRect(0, y, w, 1.3);
  }
  for (let x = 0; x < w; x += 3) {
    const shade = (rand() - 0.5) * 14;
    ctx.fillStyle = `rgba(42, 28, 18, ${Math.abs(shade) / 260})`;
    ctx.fillRect(x, 0, 1, h);
  }

  const drawStripe = (y: number, thickness: number, color: string, alpha = 0.88) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(0, y, w, thickness);
    for (let x = 0; x < w; x += 4) {
      if (rand() > 0.35) {
        ctx.fillRect(x, y - 0.7, 2, 0.9);
        ctx.fillRect(x + 1, y + thickness - 0.2, 2, 0.9);
      }
    }
    ctx.restore();
  };

  drawStripe(12, 3, '#4c3224', 0.85);
  drawStripe(18, 6, '#382219', 0.9);
  drawStripe(27, 2.5, '#6d412d', 0.8);
  drawStripe(32, 2, '#3d251b', 0.75);

  const cx = w * 0.5;
  const cy = 68;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(66, 40, 29, 0.86)';
  ctx.beginPath();
  ctx.moveTo(0, -24);
  ctx.lineTo(22, 0);
  ctx.lineTo(0, 24);
  ctx.lineTo(-22, 0);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#cdb899';
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.lineTo(13, 0);
  ctx.lineTo(0, 14);
  ctx.lineTo(-13, 0);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#4e2a1e';
  ctx.beginPath();
  ctx.moveTo(0, -7);
  ctx.lineTo(6.5, 0);
  ctx.lineTo(0, 7);
  ctx.lineTo(-6.5, 0);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(72, 42, 28, 0.85)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-22, 0);
  ctx.lineTo(-30, -7);
  ctx.moveTo(-22, 0);
  ctx.lineTo(-30, 7);
  ctx.moveTo(22, 0);
  ctx.lineTo(30, -7);
  ctx.moveTo(22, 0);
  ctx.lineTo(30, 7);
  ctx.moveTo(0, -24);
  ctx.lineTo(-6, -30);
  ctx.moveTo(0, -24);
  ctx.lineTo(6, -30);
  ctx.moveTo(0, 24);
  ctx.lineTo(-6, 30);
  ctx.moveTo(0, 24);
  ctx.lineTo(6, 30);
  ctx.stroke();

  ctx.fillStyle = 'rgba(92, 52, 34, 0.7)';
  for (const sx of [-48, 48]) {
    ctx.beginPath();
    ctx.moveTo(sx, -8);
    ctx.lineTo(sx + 7, 0);
    ctx.lineTo(sx, 8);
    ctx.lineTo(sx - 7, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  drawStripe(112, 3, '#5c3626', 0.82);
  drawStripe(118, 9, '#3a2319', 0.92);
  drawStripe(131, 3.5, '#734530', 0.82);
  drawStripe(138, 13, '#331e15', 0.94);
  drawStripe(154, 2.5, '#683f2b', 0.8);
  drawStripe(174, 4, '#4b2d20', 0.84);
  drawStripe(182, 8, '#362017', 0.9);
  drawStripe(194, 3, '#5f3928', 0.82);

  const foldGrad = ctx.createLinearGradient(0, 0, w, 0);
  foldGrad.addColorStop(0, 'rgba(20, 12, 8, 0.36)');
  foldGrad.addColorStop(0.22, 'rgba(20, 12, 8, 0.05)');
  foldGrad.addColorStop(0.55, 'rgba(255, 242, 212, 0.08)');
  foldGrad.addColorStop(0.84, 'rgba(20, 12, 8, 0.14)');
  foldGrad.addColorStop(1, 'rgba(18, 10, 6, 0.42)');
  ctx.fillStyle = foldGrad;
  ctx.fillRect(0, 0, w, h);

  return canvas;
}

/**
 * Generates majestic, painterly volumetric cumulus cloud sprites:
 * - Sculpted billowing dome-like upper lobes + softer flattened horizon base
 * - Internal brightness encodes 3D volumetric lighting (bright sunlit top lobes -> shaded base)
 *   so dynamic atmospheric tinting preserves dramatic photorealistic cloud depth!
 */
function createCumulusSprite(seed: number, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const rand = seededRand(seed);

  // 1. Dense flat-bottomed cumulus cloud base (builds opacity along the horizon belly)
  for (let i = 0; i < 20; i++) {
    const t = i / 19;
    const bell = Math.pow(Math.sin(t * Math.PI), 0.65);
    const x = width * (0.08 + 0.84 * t + (rand() - 0.5) * 0.06);
    const y = height * (0.74 + (rand() - 0.5) * 0.08);
    const rx = width * (0.08 + rand() * 0.09) * (0.55 + bell * 0.55);
    const ry = height * (0.14 + rand() * 0.08);

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx);
    const a = 0.42 * (0.45 + bell * 0.6);
    g.addColorStop(0, `rgba(176, 188, 212, ${a.toFixed(3)})`);
    g.addColorStop(0.62, `rgba(154, 168, 198, ${(a * 0.55).toFixed(3)})`);
    g.addColorStop(1, 'rgba(154, 168, 198, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. Sculpted towering cauliflower cumulus turrets (bold, crisp, photo-like billows)
  const domes = 36;
  for (let i = 0; i < domes; i++) {
    const t = i / (domes - 1);
    const bell = Math.pow(Math.sin(t * Math.PI), 0.78);
    const x = width * (0.12 + 0.76 * t + (rand() - 0.5) * 0.1);
    // Add dramatic central anvil/tower swell like the reference photo
    const towerBoost = Math.exp(-Math.pow((t - 0.52) / 0.24, 2)) * 0.26;
    const peakLift = (bell * 0.34 + towerBoost) * (0.65 + rand() * 0.52);
    const y = height * (0.72 - peakLift);
    const r = height * (0.11 + bell * 0.2 + towerBoost * 0.22 + rand() * 0.12);

    const g = ctx.createRadialGradient(x - r * 0.22, y - r * 0.3, r * 0.08, x, y, r);
    const crownAlpha = Math.min(0.84, (0.34 + rand() * 0.22) * (0.55 + bell * 0.65));
    g.addColorStop(0, `rgba(255, 255, 255, ${crownAlpha.toFixed(3)})`);
    g.addColorStop(0.55, `rgba(244, 248, 255, ${(crownAlpha * 0.85).toFixed(3)})`);
    g.addColorStop(0.82, `rgba(202, 214, 232, ${(crownAlpha * 0.42).toFixed(3)})`);
    g.addColorStop(1, 'rgba(202, 214, 232, 0)');

    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Crisp sunlit cauliflower edge highlights along the highest cumulus ridges
  for (let i = 0; i < 18; i++) {
    const t = 0.2 + (i / 17) * 0.6;
    const bell = Math.sin(t * Math.PI);
    const tower = Math.exp(-Math.pow((t - 0.52) / 0.22, 2)) * 0.24;
    const x = width * (t + (rand() - 0.5) * 0.07);
    const y = height * (0.62 - (bell * 0.32 + tower) * (0.78 + rand() * 0.26));
    const r = height * (0.07 + rand() * 0.09);

    const g = ctx.createRadialGradient(x - r * 0.2, y - r * 0.25, 0, x, y, r);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    g.addColorStop(0.58, 'rgba(255, 255, 255, 0.36)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}

/**
 * Generates a tileable, seamless 256x256 organic meadow turf & fine grass micro-texture
 * cached once in memory so rolling hills look photorealistic instead of flat gradients.
 */
function createMeadowMicroTexture(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const rand = seededRand(55109);

  // Neutral mid-grey base for soft overlay blending without shifting hue harshly
  ctx.fillStyle = 'rgb(128, 128, 128)';
  ctx.fillRect(0, 0, size, size);

  // Organic mottled turf patches (sunlit vs shaded micro-clumps)
  for (let i = 0; i < 85; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 10 + rand() * 24;
    const ry = 4 + rand() * 9;
    const bright = rand() > 0.48;
    const col = bright ? 'rgba(182, 198, 142, 0.14)' : 'rgba(68, 86, 58, 0.14)';
    // Tile wrap across edges for seamless repetition
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox + rx < 0 || x + ox - rx > size || y + oy + ry < 0 || y + oy - ry > size) continue;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(x + ox, y + oy, rx, ry, (rand() - 0.5) * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Hundreds of fine, wind-combed diagonal grass blade micro-strokes
  ctx.lineCap = 'round';
  for (let i = 0; i < 620; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3.5 + rand() * 7.5;
    const lean = 1.2 + rand() * 3.2;
    const isHighlight = rand() > 0.44;
    ctx.strokeStyle = isHighlight
      ? `rgba(218, 232, 168, ${(0.1 + rand() * 0.16).toFixed(3)})`
      : `rgba(52, 74, 42, ${(0.1 + rand() * 0.16).toFixed(3)})`;
    ctx.lineWidth = 0.65 + rand() * 0.7;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + lean, y - len);
    ctx.stroke();
  }

  return canvas;
}

/**
 * Generates a tileable 128x128 coarse hand-loomed wool weave texture for the dervish's heavy aba/cübbe.
 */
function createWoolFabricTexture(size = 128): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const rand = seededRand(88321);
  ctx.fillStyle = 'rgb(128, 128, 128)';
  ctx.fillRect(0, 0, size, size);

  // Subtle horizontal weft & vertical warp wool threads
  for (let y = 0; y < size; y += 2) {
    const delta = (rand() - 0.5) * 28;
    ctx.fillStyle =
      delta > 0
        ? `rgba(220, 210, 194, ${(delta / 220).toFixed(3)})`
        : `rgba(34, 28, 22, ${(-delta / 200).toFixed(3)})`;
    ctx.fillRect(0, y, size, 1.1);
  }
  for (let x = 0; x < size; x += 3) {
    const delta = (rand() - 0.5) * 24;
    ctx.fillStyle =
      delta > 0
        ? `rgba(212, 202, 186, ${(delta / 250).toFixed(3)})`
        : `rgba(28, 22, 18, ${(-delta / 220).toFixed(3)})`;
    ctx.fillRect(x, 0, 1.1, size);
  }

  // Organic wool slub fibers
  for (let i = 0; i < 160; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(204, 192, 174, 0.08)' : 'rgba(22, 16, 12, 0.1)';
    ctx.fillRect(x, y, 2 + rand() * 5, 1);
  }

  return canvas;
}

let cachedAssets: ProceduralAssets | null = null;

export function getProceduralAssets(): ProceduralAssets {
  if (cachedAssets) return cachedAssets;

  cachedAssets = {
    filmGrain: createFilmGrainCanvas(256),
    heybeCanvas: createHeybeTexture(),
    meadowMicroTexture: createMeadowMicroTexture(256),
    woolFabricTexture: createWoolFabricTexture(128),
    cloudSprites: [
      createCumulusSprite(101, 640, 250),
      createCumulusSprite(207, 680, 265),
      createCumulusSprite(313, 580, 230),
      createCumulusSprite(419, 700, 275),
    ],
  };

  return cachedAssets;
}
