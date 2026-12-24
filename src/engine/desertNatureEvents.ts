// ============================================================================
// ÇÖL İNZİVASI — BELIEVABLE INTERMITTENT DESERT NATURE EVENTS
// Timer-independent, calm, photorealistic desert wildlife & dune atmosphere:
// 1. Distant Dune-Crest Sand Plume (every 20–40s, 4–6s golden veil right -> left)
// 2. Soaring Desert Birds — Hawk / 2–3 distant birds (every 30–60s, cloudless sky)
// 3. Perching Sand-Colored Desert Bird (every 50–90s, rests 6–12s on stone/sand)
// 4. Camouflaged Desert Sand Lizard — Stop / Freeze / Dart (every 70–130s, zero-slip,
//    strictly on clear open foreground sand, faint fading sand tracks, wind/pause aware)
// Zero ctx.filter = 'blur'; zero per-frame garbage; honors prefers-reduced-motion.
// ============================================================================

import { VisibleBounds } from './sceneStageMath';
import { readAudioReactivity } from '../utils/audioReactivity';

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

// Cached soft radial golden plume sprite
let cachedPlumeSprite: HTMLCanvasElement | null = null;
function getPlumeSprite(): HTMLCanvasElement {
  if (!cachedPlumeSprite) {
    const w = 256;
    const h = 64;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (g) {
      g.save();
      g.translate(w * 0.5, h * 0.5);
      g.scale(1, h / w);
      const rad = w * 0.5;
      const grad = g.createRadialGradient(0, 0, 4, 0, 0, rad);
      grad.addColorStop(0.0, 'rgba(248, 214, 148, 0.52)');
      grad.addColorStop(0.38, 'rgba(236, 194, 126, 0.28)');
      grad.addColorStop(0.74, 'rgba(222, 176, 110, 0.08)');
      grad.addColorStop(1.0, 'rgba(216, 168, 102, 0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, rad, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    cachedPlumeSprite = c;
  }
  return cachedPlumeSprite;
}

// ============================================================================
// 1. DISTANT DUNE-CREST SAND PLUME (Every 20–40s, lasts 4–6s, glides right -> left)
// ============================================================================

const DUNE_CRESTS: ReadonlyArray<{ startX: number; endX: number; crestY: number; spanW: number }> = [
  // Tall sunlit right distant dune ridge
  { startX: 0.91, endX: 0.72, crestY: 0.402, spanW: 0.16 },
  // Mid-distant rolling dune crest left of the dervish
  { startX: 0.54, endX: 0.35, crestY: 0.415, spanW: 0.14 },
  // Far-right crest
  { startX: 0.96, endX: 0.78, crestY: 0.406, spanW: 0.15 },
];

export class DuneSandPlumeController {
  private seed = 0x24a791c3;
  private cooldown = 7.5; // First gentle dune plume arrives within ~8s
  private active = false;
  private age = 0;
  private dur = 5.0;
  private crestIdx = 0;

  private rand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private randRange(lo: number, hi: number): number {
    return lo + this.rand() * (hi - lo);
  }

  public stepAndDraw(
    ctx: CanvasRenderingContext2D,
    toScreenX: (nx: number) => number,
    toScreenY: (ny: number) => number,
    drawW: number,
    drawH: number,
    dt: number,
    windIntensity: number,
    nightF: number,
    sunsetF: number,
    reducedMotion: boolean
  ): void {
    if (reducedMotion || nightF > 0.6) return;

    if (!this.active) {
      // Wind surges slightly accelerate the next dune-crest blowoff naturally
      this.cooldown -= dt * (0.85 + windIntensity * 0.45);
      if (this.cooldown <= 0) {
        this.active = true;
        this.age = 0;
        this.dur = this.randRange(4.2, 6.0);
        this.crestIdx = Math.floor(this.rand() * DUNE_CRESTS.length);
      }
      return;
    }

    this.age += dt;
    const u = this.age / this.dur;
    if (u >= 1) {
      this.active = false;
      this.cooldown = this.randRange(20, 40);
      return;
    }

    const crest = DUNE_CRESTS[this.crestIdx];
    const sprite = getPlumeSprite();
    const dayVis = clamp01(1 - nightF * 1.6);
    const masterEnv = smoothstep(0.0, 0.22, u) * (1 - smoothstep(0.62, 1.0, u));

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    // 3 overlapping wispy golden ribbons streaming off the dune crest right -> left
    for (let i = 0; i < 3; i++) {
      const localU = clamp01((u - i * 0.08) / 0.84);
      if (localU <= 0 || localU >= 1) continue;
      const env = smoothstep(0.0, 0.24, localU) * (1 - smoothstep(0.58, 1.0, localU));
      const nx = lerp(crest.startX, crest.endX, localU) - i * 0.015;
      const ny = crest.crestY - localU * (0.012 + i * 0.004) + Math.sin(localU * Math.PI * 2 + i) * 0.002;
      const pw = drawW * crest.spanW * (0.72 + localU * 0.65);
      const ph = drawH * (0.018 + localU * 0.024);
      const alpha = clamp01((0.34 - i * 0.06) * env * masterEnv * dayVis * (0.78 + windIntensity * 0.35 + sunsetF * 0.15));
      if (alpha <= 0.008) continue;

      ctx.globalAlpha = alpha;
      ctx.drawImage(sprite, toScreenX(nx) - pw * 0.5, toScreenY(ny) - ph * 0.5, pw, ph);
    }
    ctx.restore();
  }
}

// ============================================================================
// 2. SOARING DESERT BIRDS (Every 30–60s — Solitary Hawk OR 2–3 Distant Birds)
// Strictly cloudless blue desert sky preserved; long smooth opacity fades.
// ============================================================================

interface SkyBirdMember {
  ox: number;
  oy: number;
  scaleMul: number;
  flapPhase: number;
}

export class DesertSkyBirdsController {
  private seed = 0x71b4e29a;
  private cooldown = 6.5; // First calm desert hawk glides across within ~7s
  private active = false;
  private age = 0;
  private dur = 24;
  private isFlock = false;
  private dir: -1 | 1 = 1;
  private startY = 0.15;
  private midY1 = 0.10;
  private midY2 = 0.14;
  private endY = 0.21;
  private members: SkyBirdMember[] = [];

  private rand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private randRange(lo: number, hi: number): number {
    return lo + this.rand() * (hi - lo);
  }

  private spawnEvent(): void {
    this.active = true;
    this.age = 0;
    this.isFlock = this.rand() < 0.45; // Mix of solitary desert hawk & 2–3 distant birds
    this.dir = this.rand() < 0.55 ? 1 : -1;
    this.dur = this.isFlock ? this.randRange(20, 27) : this.randRange(24, 32);

    this.startY = this.randRange(0.14, 0.24);
    this.midY1 = this.randRange(0.08, 0.16);
    this.midY2 = this.randRange(0.10, 0.19);
    this.endY = this.randRange(0.18, 0.28);

    this.members = [];
    if (!this.isFlock) {
      this.members.push({ ox: 0, oy: 0, scaleMul: 1.0, flapPhase: 0 });
    } else {
      const count = this.rand() < 0.5 ? 2 : 3;
      for (let i = 0; i < count; i++) {
        this.members.push({
          ox: -i * this.dir * this.randRange(0.022, 0.036),
          oy: (i === 1 ? -1 : 1) * i * this.randRange(0.008, 0.015),
          scaleMul: this.randRange(0.68, 0.86),
          flapPhase: i * 1.45,
        });
      }
    }
  }

  private drawSoaringSilhouette(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    span: number,
    dir: -1 | 1,
    bank: number,
    wingLift: number,
    isHawk: boolean,
    color: string,
    alpha: number
  ): void {
    if (alpha <= 0.01 || span < 2.2) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(dir, 1);
    ctx.rotate(bank);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const half = span * 0.5;
    const tipY = -wingLift * span * (isHawk ? 0.24 : 0.34);

    if (isHawk) {
      // Broad graceful soaring hawk wings + subtle fanned tail
      ctx.beginPath();
      ctx.moveTo(0, -span * 0.03);
      ctx.quadraticCurveTo(half * 0.42, -span * 0.14 + tipY * 0.5, half, tipY);
      ctx.quadraticCurveTo(half * 0.56, span * 0.04 + tipY * 0.3, span * 0.07, span * 0.05);
      ctx.lineTo(-span * 0.07, span * 0.05);
      ctx.quadraticCurveTo(-half * 0.56, span * 0.04 + tipY * 0.3, -half, tipY);
      ctx.quadraticCurveTo(-half * 0.42, -span * 0.14 + tipY * 0.5, 0, -span * 0.03);
      ctx.closePath();
      ctx.fill();

      // Short soaring tail & slender forward head
      ctx.beginPath();
      ctx.moveTo(-span * 0.04, span * 0.04);
      ctx.lineTo(-span * 0.15, span * 0.14);
      ctx.lineTo(-span * 0.06, span * 0.16);
      ctx.lineTo(span * 0.04, span * 0.05);
      ctx.closePath();
      ctx.fill();
    } else {
      // Crisp distant gull/desert-bird curved M-wing stroke
      ctx.lineWidth = Math.max(1.15, span * 0.095);
      ctx.beginPath();
      ctx.moveTo(-half, tipY);
      ctx.quadraticCurveTo(-half * 0.45, -span * 0.14 + tipY * 0.3, 0, span * 0.02);
      ctx.quadraticCurveTo(half * 0.45, -span * 0.14 + tipY * 0.3, half, tipY);
      ctx.stroke();
    }

    ctx.restore();
  }

  public stepAndDraw(
    ctx: CanvasRenderingContext2D,
    toScreenX: (nx: number) => number,
    toScreenY: (ny: number) => number,
    drawH: number,
    dt: number,
    windTime: number,
    nightF: number,
    sunsetF: number,
    reducedMotion: boolean,
    visibleBounds?: VisibleBounds
  ): void {
    if (reducedMotion || nightF > 0.55) return;

    if (!this.active) {
      // Sky birds pass noticeably more sparsely during Break (Mola)
      const relaxF = readAudioReactivity().relaxFactor;
      this.cooldown -= dt * (1 - relaxF * 0.65);
      if (this.cooldown <= 0) {
        this.spawnEvent();
      }
      return;
    }

    this.age += dt;
    const u = this.age / this.dur;
    if (u >= 1) {
      this.active = false;
      this.cooldown = this.randRange(30, 60);
      return;
    }

    const visW = visibleBounds ? visibleBounds.visibleMaxX - visibleBounds.visibleMinX : 1;
    const isNarrow = Boolean(visibleBounds && visW < 0.72);
    const leftEdge = isNarrow && visibleBounds ? Math.max(0.04, visibleBounds.visibleMinX - 0.03) : 0.10;
    const rightEdge = isNarrow && visibleBounds ? Math.min(0.96, visibleBounds.visibleMaxX + 0.03) : 0.90;

    const startX = this.dir === 1 ? leftEdge : rightEdge;
    const endX = this.dir === 1 ? rightEdge : leftEdge;
    const c1X = lerp(startX, endX, 0.32);
    const c2X = lerp(startX, endX, 0.68);

    const baseNX = cubicBezier(startX, c1X, c2X, endX, u);
    const baseNY =
      cubicBezier(this.startY, this.midY1, this.midY2, this.endY, u) +
      Math.sin(u * Math.PI * 2.2) * 0.008;

    // Long, silky entry & atmospheric horizon fade-out (never cuts off abruptly!)
    const entryA = smoothstep(0.0, 0.22, u);
    const departA = Math.pow(1 - smoothstep(0.56, 1.0, u), 1.75);
    const shrink = lerp(1.0, 0.36, smoothstep(0.32, 1.0, u));
    const dayVis = clamp01(1 - nightF * 1.65);

    const hazeMix = smoothstep(0.36, 1.0, u) * 0.82;
    const skyR = sunsetF > 0.2 ? 228 : 96;
    const skyG = sunsetF > 0.2 ? 158 : 152;
    const skyB = sunsetF > 0.2 ? 114 : 210;
    const r = Math.round(lerp(56, skyR, hazeMix));
    const g = Math.round(lerp(48, skyG, hazeMix));
    const b = Math.round(lerp(42, skyB, hazeMix));
    const col = `rgb(${r}, ${g}, ${b})`;

    const baseSpan = (this.isFlock ? clamp(drawH * 0.015, 7.5, 16) : clamp(drawH * 0.022, 11, 23)) * shrink;

    for (let i = 0; i < this.members.length; i++) {
      const m = this.members[i];
      const thermalWave = Math.sin(windTime * 0.48 + m.flapPhase);
      const wingLift = this.isFlock
        ? Math.sin(windTime * 4.4 + m.flapPhase) * 0.68 + 0.12
        : 0.18 + 0.06 * Math.sin(windTime * 0.85) + (thermalWave > 0.72 ? Math.sin(windTime * 3.8) * 0.45 : 0);
      const bank = Math.sin(u * Math.PI * 2 + m.flapPhase * 0.4) * (this.isFlock ? 0.10 : 0.16);

      this.drawSoaringSilhouette(
        ctx,
        toScreenX(baseNX + m.ox * shrink),
        toScreenY(baseNY + m.oy * shrink),
        baseSpan * m.scaleMul,
        this.dir,
        bank,
        wingLift,
        !this.isFlock,
        col,
        clamp01(0.68 * entryA * departA * dayVis)
      );
    }
  }
}

// ============================================================================
// 3. PERCHING SAND-COLORED DESERT BIRD (Every 50–90s, rests 6–12s on stone/sand)
// ============================================================================

interface DesertPerchSpot {
  perchX: number;
  perchY: number;
  facing: -1 | 1;
  approachX: number;
  approachY: number;
  departX: number;
  departY: number;
  sizeFrac: number;
}

// Verified clear sunlit spots on col-inzivasi.webp (never on dervish/book/fire!)
const DESERT_PERCH_SPOTS: ReadonlyArray<DesertPerchSpot> = [
  // Tent guy-rope anchor stone in the sunlit clearing
  {
    perchX: 0.382,
    perchY: 0.566,
    facing: 1,
    approachX: 0.72,
    approachY: 0.19,
    departX: 0.14,
    departY: 0.16,
    sizeFrac: 0.0175,
  },
  // Open warm sand beside the lower-left tent rope stone
  {
    perchX: 0.178,
    perchY: 0.706,
    facing: 1,
    approachX: 0.52,
    approachY: 0.22,
    departX: 0.84,
    departY: 0.18,
    sizeFrac: 0.0195,
  },
  // Top of the wooden tent front-right pole
  {
    perchX: 0.266,
    perchY: 0.386,
    facing: 1,
    approachX: 0.08,
    approachY: 0.18,
    departX: 0.64,
    departY: 0.14,
    sizeFrac: 0.0165,
  },
];

export class DesertPerchingBirdController {
  private seed = 0x91e347ab;
  private phase: 'cooldown' | 'approach' | 'perched' | 'takeoff' = 'cooldown';
  private age = 0;
  private dur = 18; // First calm visit after ~18s, then every 50–90s
  private spotIdx = 0;
  private headLook = 0;
  private headTarget = 0;
  private headTimer = 1.6;
  private hopPhase = 0;
  private hopOffset = 0;
  private peckTimer = 2.8;
  private peckAge = -1;

  private rand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private randRange(lo: number, hi: number): number {
    return lo + this.rand() * (hi - lo);
  }

  public stepAndDraw(
    ctx: CanvasRenderingContext2D,
    toScreenX: (nx: number) => number,
    toScreenY: (ny: number) => number,
    drawH: number,
    dt: number,
    nightF: number,
    sunsetF: number,
    reducedMotion: boolean,
    visibleBounds?: VisibleBounds
  ): void {
    if (reducedMotion || nightF > 0.58) return;

    this.age += dt;
    const u = clamp01(this.age / Math.max(0.01, this.dur));
    const rawSpot = DESERT_PERCH_SPOTS[this.spotIdx];
    const visW = visibleBounds ? visibleBounds.visibleMaxX - visibleBounds.visibleMinX : 1;
    const isNarrow = Boolean(visibleBounds && visW < 0.72);
    const spot: DesertPerchSpot =
      isNarrow && visibleBounds
        ? {
            ...rawSpot,
            approachX: clamp(rawSpot.approachX, visibleBounds.visibleMinX - 0.03, visibleBounds.visibleMaxX + 0.03),
            departX: clamp(rawSpot.departX, visibleBounds.visibleMinX - 0.03, visibleBounds.visibleMaxX + 0.03),
          }
        : rawSpot;

    if (this.phase === 'cooldown') {
      if (this.age >= this.dur) {
        if (isNarrow && visibleBounds) {
          const visibleIndices: number[] = [];
          for (let i = 0; i < DESERT_PERCH_SPOTS.length; i++) {
            const px = DESERT_PERCH_SPOTS[i].perchX;
            if (px >= visibleBounds.visibleMinX + 0.015 && px <= visibleBounds.visibleMaxX - 0.015) {
              visibleIndices.push(i);
            }
          }
          this.spotIdx =
            visibleIndices.length > 0
              ? visibleIndices[Math.floor(this.rand() * visibleIndices.length)]
              : 0;
        } else {
          this.spotIdx = Math.floor(this.rand() * DESERT_PERCH_SPOTS.length);
        }
        this.phase = 'approach';
        this.age = 0;
        this.dur = this.randRange(3.2, 4.1);
        this.hopOffset = 0;
        this.peckAge = -1;
      }
      return;
    }

    const dim = clamp(1 - nightF * 0.62, 0.3, 1.0);
    const warm = sunsetF * 18;
    // Realistic sand-colored desert wheatear / lark plumage (never bright/cartoon)
    const backCol = `rgb(${Math.round((176 + warm) * dim)}, ${Math.round((148 + warm * 0.4) * dim)}, ${Math.round(112 * dim)})`;
    const wingCol = `rgb(${Math.round((118 + warm * 0.4) * dim)}, ${Math.round((96 + warm * 0.2) * dim)}, ${Math.round(70 * dim)})`;
    const breastCol = `rgb(${Math.round((226 + warm * 0.5) * dim)}, ${Math.round((208 + warm * 0.2) * dim)}, ${Math.round(178 * dim)})`;
    const darkCol = `rgb(${Math.round(46 * dim)}, ${Math.round(38 * dim)}, ${Math.round(30 * dim)})`;

    if (this.phase === 'approach') {
      if (u >= 1) {
        this.phase = 'perched';
        this.age = 0;
        this.dur = this.randRange(6.5, 11.8); // Rests calmly 6–12 seconds
        this.headTimer = this.randRange(1.0, 2.2);
        this.peckTimer = this.randRange(2.0, 4.2);
        return;
      }
      const easeU = 1 - Math.pow(1 - u, 1.7);
      const nx = cubicBezier(spot.approachX, lerp(spot.approachX, spot.perchX, 0.45), lerp(spot.approachX, spot.perchX, 0.85), spot.perchX, easeU);
      const ny = cubicBezier(spot.approachY, lerp(spot.approachY, spot.perchY, 0.38) - 0.04, spot.perchY - 0.05, spot.perchY, easeU);
      const dir = spot.perchX >= spot.approachX ? 1 : -1;
      const scale = lerp(0.32, 1.0, smoothstep(0.0, 0.85, u));
      const alpha = smoothstep(0.0, 0.26, u) * clamp01(1 - nightF * 1.4);
      const wingLift = u < 0.72 ? Math.sin(this.age * 13.5) * 0.8 : Math.sin(this.age * 16.5) * 0.95;

      this.drawFlying(ctx, toScreenX(nx), toScreenY(ny), drawH * spot.sizeFrac * scale, dir, lerp(0.14, -0.18, u), wingLift, alpha, backCol, wingCol, darkCol);
      return;
    }

    if (this.phase === 'perched') {
      if (u >= 1) {
        this.phase = 'takeoff';
        this.age = 0;
        this.dur = this.randRange(3.2, 4.2);
        return;
      }

      // Curious head turns
      this.headTimer -= dt;
      if (this.headTimer <= 0) {
        this.headTimer = this.randRange(1.4, 3.2);
        const r = this.rand();
        this.headTarget = r < 0.35 ? -0.9 : r < 0.7 ? 0.85 : 0;
      }
      this.headLook += (this.headTarget - this.headLook) * Math.min(1, dt * 6.0);

      // Occasional tiny curious sand peck or brief little hop
      this.peckTimer -= dt;
      if (this.peckTimer <= 0 && this.peckAge < 0 && u < 0.84) {
        this.peckAge = 0;
        this.peckTimer = this.randRange(2.4, 4.4);
      }
      let peckDip = 0;
      let hopY = 0;
      if (this.peckAge >= 0) {
        this.peckAge += dt;
        const pu = this.peckAge / 0.52;
        if (pu >= 1) {
          this.peckAge = -1;
        } else {
          peckDip = Math.sin(pu * Math.PI) * 0.45;
          if (this.spotIdx === 1) {
            // Brief tiny hop along the sunlit sand
            hopY = -Math.sin(pu * Math.PI) * 0.22;
            this.hopOffset += dt * 0.004 * spot.facing;
            this.hopPhase += dt * 4;
          }
        }
      }

      const preTakeoff = smoothstep(0.90, 1.0, u);
      const px = toScreenX(spot.perchX + this.hopOffset);
      const py = toScreenY(spot.perchY);
      const size = clamp(drawH * spot.sizeFrac, 11, 24);

      this.drawPerched(ctx, px, py, size, spot.facing, this.headLook, peckDip, hopY, preTakeoff, backCol, wingCol, breastCol, darkCol, nightF);
      return;
    }

    // Takeoff & smooth dissolve into blue sky
    if (u >= 1) {
      this.phase = 'cooldown';
      this.age = 0;
      this.dur = this.randRange(50, 90);
      return;
    }

    const startX = spot.perchX + this.hopOffset;
    const easeU = Math.pow(u, 1.15);
    const nx = cubicBezier(startX, lerp(startX, spot.departX, 0.25), lerp(startX, spot.departX, 0.68), spot.departX, easeU);
    const ny = cubicBezier(spot.perchY, spot.perchY - 0.10, lerp(spot.perchY - 0.08, spot.departY, 0.62), spot.departY, easeU);
    const dir = spot.departX >= startX ? 1 : -1;
    const scale = lerp(1.0, 0.24, smoothstep(0.10, 1.0, u));
    const alpha = Math.pow(1 - smoothstep(0.45, 0.98, u), 1.6) * clamp01(1 - nightF * 1.4);
    const wingLift = u < 0.48 ? Math.sin(this.age * 15.5) * 0.92 : Math.sin(this.age * 9.0) * 0.55 + 0.18;

    this.drawFlying(ctx, toScreenX(nx), toScreenY(ny), drawH * spot.sizeFrac * scale, dir, lerp(-0.24, 0.04, u), wingLift, alpha, backCol, wingCol, darkCol);
  }

  private drawPerched(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    u: number,
    facing: -1 | 1,
    headLook: number,
    peckDip: number,
    hopY: number,
    crouch: number,
    backCol: string,
    wingCol: string,
    breastCol: string,
    darkCol: string,
    nightF: number
  ): void {
    const bodyY = hopY * u + crouch * u * 0.10;
    ctx.save();
    ctx.translate(x, y);

    // Sun-accurate leftward soft ground shadow right on stone/sand
    ctx.fillStyle = `rgba(42, 30, 18, ${(0.34 * (1 - nightF * 0.5)).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(-u * 0.18, u * 0.04, u * 0.52, u * 0.10, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.scale(facing, 1);

    // Slender planted legs
    ctx.strokeStyle = darkCol;
    ctx.lineWidth = Math.max(0.9, u * 0.062);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-u * 0.08, -u * 0.34 + bodyY);
    ctx.lineTo(-u * 0.10, hopY * u * 0.4);
    ctx.moveTo(u * 0.08, -u * 0.34 + bodyY);
    ctx.lineTo(u * 0.10, hopY * u * 0.4);
    ctx.stroke();

    ctx.translate(0, -u * 0.36 + bodyY);
    ctx.rotate(peckDip * 0.65 + crouch * 0.24);

    // Tail
    ctx.fillStyle = wingCol;
    ctx.beginPath();
    ctx.moveTo(-u * 0.34, -u * 0.05);
    ctx.lineTo(-u * 0.88, u * 0.16);
    ctx.lineTo(-u * 0.82, u * 0.26);
    ctx.lineTo(-u * 0.28, u * 0.06);
    ctx.closePath();
    ctx.fill();

    // Sand-colored torso & warm buff breast
    ctx.fillStyle = breastCol;
    ctx.beginPath();
    ctx.ellipse(u * 0.02, -u * 0.07, u * 0.44, u * 0.28, -0.20, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = backCol;
    ctx.beginPath();
    ctx.ellipse(-u * 0.04, -u * 0.14, u * 0.41, u * 0.21, -0.22, Math.PI * 0.9, Math.PI * 2.1);
    ctx.closePath();
    ctx.fill();

    // Folded dusty wing
    ctx.fillStyle = wingCol;
    ctx.beginPath();
    ctx.moveTo(u * 0.14, -u * 0.20);
    ctx.quadraticCurveTo(-u * 0.18, -u * 0.24, -u * 0.44, 0.02 * u);
    ctx.quadraticCurveTo(-u * 0.14, u * 0.05, u * 0.16, -u * 0.08);
    ctx.closePath();
    ctx.fill();

    // Head, beak & tiny dark eye
    ctx.save();
    ctx.translate(u * 0.34, -u * 0.34);
    ctx.rotate(headLook * 0.24);
    ctx.fillStyle = backCol;
    ctx.beginPath();
    ctx.arc(0, 0, u * 0.21, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = darkCol;
    ctx.beginPath();
    ctx.moveTo(u * 0.16, -u * 0.04);
    ctx.lineTo(u * 0.42, u * 0.01);
    ctx.lineTo(u * 0.15, u * 0.06);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#18130e';
    ctx.beginPath();
    ctx.arc(u * 0.07, -u * 0.04, Math.max(0.85, u * 0.052), 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    ctx.restore();
  }

  private drawFlying(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    dir: -1 | 1,
    pitch: number,
    wingLift: number,
    alpha: number,
    backCol: string,
    wingCol: string,
    darkCol: string
  ): void {
    if (alpha <= 0.01) return;
    const u = clamp(size, 4.5, 24);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(dir, 1);
    ctx.rotate(pitch);
    ctx.globalAlpha = alpha;

    ctx.fillStyle = backCol;
    ctx.beginPath();
    ctx.moveTo(u * 0.08, -u * 0.05);
    ctx.quadraticCurveTo(-u * 0.08, -u * (0.34 + wingLift * 0.65), -u * 0.48, -u * (0.16 + wingLift * 0.70));
    ctx.quadraticCurveTo(-u * 0.22, -u * 0.02, -u * 0.14, u * 0.04);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(0, 0, u * 0.38, u * 0.15, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = wingCol;
    ctx.beginPath();
    ctx.moveTo(u * 0.15, 0);
    ctx.quadraticCurveTo(u * 0.02, -u * (0.12 + wingLift * 0.84), -u * 0.42, -u * (0.04 + wingLift * 0.90));
    ctx.quadraticCurveTo(-u * 0.14, u * 0.08, -u * 0.08, u * 0.08);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = darkCol;
    ctx.beginPath();
    ctx.moveTo(u * 0.38, -u * 0.06);
    ctx.lineTo(u * 0.54, -u * 0.02);
    ctx.lineTo(u * 0.38, u * 0.02);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }
}

// ============================================================================
// 4. CAMOUFLAGED DESERT SAND LIZARD (Küçük Kum Kertenkelesi — Dur / Don / Atıl)
// - Appears randomly every 70–130s (first gentle visit ~24s)
// - Pale desert sand-earth camouflage (NEVER green, NEVER cartoonish!)
// - Strictly confined to clear open foreground sand (never kilim, book, fire, sky!)
// - Zero-slip agile dart (0.8–1.5s) -> complete freeze (3–7s, legs locked, micro
//   head turn / tail tip twitch) -> agile dart -> retreat behind stone/edge
// - Faint sand track dimples erased by the desert breeze in 2.5–3s
// - Freezes or shelters calmly on high wind gusts or timer pause
// ============================================================================

interface LizardWaypoint {
  nx: number;
  ny: number;
}

interface LizardTrackDot {
  nx: number;
  ny: number;
  age: number;
  maxAge: number;
}

// Strictly clear open foreground sand paths verified against col-inzivasi.webp
const LIZARD_ROUTES: ReadonlyArray<ReadonlyArray<LizardWaypoint>> = [
  // Route A: Lower-left open sand around the sunlit tent anchor stone (below campfire stones, left of pitcher)
  [
    { nx: 0.158, ny: 0.718 }, // Emerge softly from behind tent rope stone
    { nx: 0.238, ny: 0.792 }, // Open sunlit sand pause 1
    { nx: 0.312, ny: 0.872 }, // Open sunlit sand pause 2
    { nx: 0.195, ny: 0.985 }, // Scurry off lower-left sandy edge
  ],
  // Route B: Mid-right / lower-right open sand cleanly outside the dervish's kilim
  [
    { nx: 0.992, ny: 0.618 }, // Emerge from right sandy margin
    { nx: 0.916, ny: 0.654 }, // Open sunlit sand pause 1
    { nx: 0.884, ny: 0.716 }, // Open sunlit sand pause 2 (right of kilim border)
    { nx: 0.994, ny: 0.748 }, // Scurry back out right edge
  ],
  // Route C: Far-left open foreground sand near the corner stone
  [
    { nx: 0.052, ny: 0.692 }, // Emerge from behind left tent corner stone
    { nx: 0.128, ny: 0.778 }, // Open sunlit sand pause 1
    { nx: 0.218, ny: 0.848 }, // Open sunlit sand pause 2
    { nx: 0.048, ny: 0.895 }, // Retreat to lower-left cover
  ],
];

export class DesertSandLizardController {
  private seed = 0x3b81f2c5;
  private phase: 'cooldown' | 'dart' | 'freeze' = 'cooldown';
  private age = 0;
  private dur = 24; // First calm appearance ~24s after opening, then 70–130s
  private routeIdx = 0;
  private segIdx = 0;

  private curNX = 0.158;
  private curNY = 0.718;
  private heading = 0.6;
  private gaitPhase = 0;
  private lastScreenX = -1;
  private lastScreenY = -1;

  // Freeze micro-behavior (head turn / subtle whip-tail tip twitch)
  private headTurn = 0;
  private headTarget = 0;
  private headTimer = 1.4;
  private tailTwitch = 0;
  private tailTimer = 2.1;

  // Faint wind-erased sand tracks (max 16 pooled entries)
  private tracks: LizardTrackDot[] = [];
  private trackDistAccum = 0;

  private rand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private randRange(lo: number, hi: number): number {
    return lo + this.rand() * (hi - lo);
  }

  private resolveActiveRoute(visibleBounds?: VisibleBounds): ReadonlyArray<LizardWaypoint> {
    if (!visibleBounds || visibleBounds.visibleMaxX - visibleBounds.visibleMinX >= 0.72) {
      return LIZARD_ROUTES[this.routeIdx];
    }
    // Portrait / narrow crop: clear sunlit foreground sand below campfire & left of clay pitcher/kilim
    const minX = clamp(visibleBounds.visibleMinX + 0.025, 0.255, 0.36);
    const maxX = clamp(Math.min(0.445, visibleBounds.visibleMaxX - 0.03), minX + 0.08, 0.455);
    return [
      { nx: minX, ny: 0.752 },
      { nx: lerp(minX, maxX, 0.38), ny: 0.808 },
      { nx: lerp(minX, maxX, 0.78), ny: 0.864 },
      { nx: lerp(minX, maxX, 0.18), ny: 0.955 },
    ];
  }

  public getDebugCorridor(visibleBounds?: VisibleBounds): Array<{ nx: number; ny: number }> {
    return this.resolveActiveRoute(visibleBounds).map((wp) => ({ nx: wp.nx, ny: wp.ny }));
  }

  public stepAndDraw(
    ctx: CanvasRenderingContext2D,
    toScreenX: (nx: number) => number,
    toScreenY: (ny: number) => number,
    drawH: number,
    dt: number,
    windIntensity: number,
    isCalmPaused: boolean,
    nightF: number,
    sunsetF: number,
    reducedMotion: boolean,
    visibleBounds?: VisibleBounds
  ): void {
    // Always age out existing sand tracks smoothly
    const windEraseRate = 1.0 + windIntensity * 1.1;
    for (let i = this.tracks.length - 1; i >= 0; i--) {
      this.tracks[i].age += dt * windEraseRate;
      if (this.tracks[i].age >= this.tracks[i].maxAge) {
        this.tracks.splice(i, 1);
      }
    }

    // Draw remaining ultra-faint sand dimple tracks before lizard
    if (this.tracks.length > 0 && !reducedMotion && nightF < 0.65) {
      const tScale = drawH / 900;
      ctx.save();
      for (let i = 0; i < this.tracks.length; i++) {
        const tr = this.tracks[i];
        const fade = Math.pow(1 - clamp01(tr.age / tr.maxAge), 1.4);
        const a = clamp01(0.16 * fade * (1 - nightF * 1.2));
        if (a <= 0.01) continue;
        ctx.fillStyle = `rgba(116, 86, 52, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(
          toScreenX(tr.nx),
          toScreenY(tr.ny),
          2.2 * tScale,
          1.15 * tScale,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      ctx.restore();
    }

    if (reducedMotion || nightF > 0.62) return;

    const relaxF = readAudioReactivity().relaxFactor;
    const isBreakCalm = relaxF > 0.22;

    if (this.phase === 'cooldown') {
      if (!isCalmPaused && !isBreakCalm) {
        this.age += dt;
        if (this.age >= this.dur) {
          this.routeIdx = Math.floor(this.rand() * LIZARD_ROUTES.length);
          this.segIdx = 0;
          const activeRoute = this.resolveActiveRoute(visibleBounds);
          const wp0 = activeRoute[0];
          const wp1 = activeRoute[1];
          this.curNX = wp0.nx;
          this.curNY = wp0.ny;
          this.heading = Math.atan2(wp1.ny - wp0.ny, wp1.nx - wp0.nx);
          this.phase = 'dart';
          this.age = 0;
          this.dur = this.randRange(0.85, 1.35);
          this.lastScreenX = -1;
          this.lastScreenY = -1;
          this.headTurn = 0;
          this.headTarget = 0;
          this.tailTwitch = 0;
        }
      }
      return;
    }

    const route = this.resolveActiveRoute(visibleBounds);
    const fromWp = route[this.segIdx];
    const toWp = route[Math.min(route.length - 1, this.segIdx + 1)];
    const isFinalRetreat = this.segIdx >= route.length - 2;

    // On pause, Break rest, OR intense wind gust peak (> 0.80), lizard freezes calmly low on the sand
    const windFreeze = windIntensity > 0.80 && !isFinalRetreat;
    const isMoving = this.phase === 'dart' && !isCalmPaused && !isBreakCalm && !windFreeze;

    let edgeAlpha = 1.0;

    if (this.phase === 'dart') {
      if (isMoving) {
        this.age += dt;
      }
      const u = clamp01(this.age / Math.max(0.01, this.dur));
      // Brisk agile lizard dart ease-in-out
      const easeU = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) * 0.5;
      this.curNX = lerp(fromWp.nx, toWp.nx, easeU);
      this.curNY = lerp(fromWp.ny, toWp.ny, easeU);
      this.heading = Math.atan2(toWp.ny - fromWp.ny, toWp.nx - fromWp.nx);

      // Soft emergence on first leg & soft vanish into cover on final retreat
      if (this.segIdx === 0) {
        edgeAlpha = smoothstep(0.0, 0.24, u);
      } else if (isFinalRetreat) {
        edgeAlpha = 1 - smoothstep(0.68, 1.0, u);
      }

      if (u >= 1) {
        this.segIdx += 1;
        if (this.segIdx >= route.length - 1) {
          this.phase = 'cooldown';
          this.age = 0;
          this.dur = this.randRange(70, 130); // Natural 70–130s interval
          return;
        }
        // Abruptly freeze statue-still on the warm desert sand (3–7 seconds)!
        this.phase = 'freeze';
        this.age = 0;
        this.dur = this.randRange(3.2, 6.8);
        this.headTimer = this.randRange(1.0, 2.4);
        this.tailTimer = this.randRange(1.6, 3.4);
      }
    } else if (this.phase === 'freeze') {
      if (!isCalmPaused) {
        this.age += dt;
        // Occasional subtle curious head turn while legs remain 100% locked
        this.headTimer -= dt;
        if (this.headTimer <= 0) {
          this.headTimer = this.randRange(1.4, 3.0);
          const r = this.rand();
          this.headTarget = r < 0.36 ? -0.22 : r < 0.72 ? 0.22 : 0;
        }
        this.headTurn += (this.headTarget - this.headTurn) * Math.min(1, dt * 8.0);

        // Occasional delicate whip-tail tip twitch
        this.tailTimer -= dt;
        if (this.tailTimer <= 0) {
          this.tailTimer = this.randRange(2.0, 4.2);
          this.tailTwitch = (this.rand() < 0.5 ? -1 : 1) * 0.28;
        }
        this.tailTwitch *= Math.max(0, 1 - dt * 5.2);

        if (this.age >= this.dur && !windFreeze) {
          this.phase = 'dart';
          this.age = 0;
          this.dur = this.randRange(0.85, 1.42);
          this.headTarget = 0;
          this.headTurn = 0;
        }
      }
    }

    const sx = toScreenX(this.curNX);
    const sy = toScreenY(this.curNY);

    // Zero-slip leg & body gait strictly coupled to real pixel displacement!
    if (this.lastScreenX >= 0 && isMoving) {
      const stepPx = Math.hypot(sx - this.lastScreenX, sy - this.lastScreenY);
      if (stepPx > 0.01 && stepPx < 25) {
        this.gaitPhase += stepPx * 0.72;
        this.trackDistAccum += stepPx;
        if (this.trackDistAccum >= 9 && this.tracks.length < 18) {
          this.trackDistAccum = 0;
          this.tracks.push({
            nx: this.curNX,
            ny: this.curNY,
            age: 0,
            maxAge: this.randRange(2.4, 3.4),
          });
        }
      }
    }
    this.lastScreenX = sx;
    this.lastScreenY = sy;

    // Perspective scale: slightly smaller further back (y≈0.62), slightly larger in foreground (y≈0.88)
    const depthScale = lerp(0.72, 1.16, smoothstep(0.58, 0.90, this.curNY));
    const unit = clamp(drawH * 0.0145, 7.5, 16.5) * depthScale;

    this.drawSandLizard(
      ctx,
      sx,
      sy,
      unit,
      this.heading,
      isMoving ? 1 : 0,
      this.gaitPhase,
      this.headTurn,
      this.tailTwitch,
      edgeAlpha * clamp01(1 - nightF * 1.3),
      sunsetF,
      nightF
    );
  }

  private drawSandLizard(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    u: number,
    heading: number,
    moveBlend: number,
    gaitPhase: number,
    headTurn: number,
    tailTwitch: number,
    alpha: number,
    sunsetF: number,
    nightF: number
  ): void {
    if (alpha <= 0.02) return;

    // Photorealistic desert sand-earth camouflage palette (zero cartoon green!)
    const dim = clamp(1 - nightF * 0.62, 0.35, 1.0);
    const warm = sunsetF * 16;
    const bodyCol = `rgb(${Math.round((176 + warm) * dim)}, ${Math.round((145 + warm * 0.35) * dim)}, ${Math.round(100 * dim)})`;
    const mottleCol = `rgb(${Math.round((128 + warm * 0.3) * dim)}, ${Math.round((100 + warm * 0.15) * dim)}, ${Math.round(66 * dim)})`;
    const highlightCol = `rgb(${Math.round((212 + warm * 0.4) * dim)}, ${Math.round((186 + warm * 0.2) * dim)}, ${Math.round(142 * dim)})`;
    const shadowCol = `rgba(54, 36, 18, ${(0.36 * alpha * (1 - nightF * 0.5)).toFixed(3)})`;

    // Sinuous lateral undulation strictly while moving (0 when frozen!)
    const wave = Math.sin(gaitPhase) * moveBlend;
    const strideA = Math.sin(gaitPhase) * moveBlend;
    const strideB = Math.sin(gaitPhase + Math.PI) * moveBlend;

    // Helper to draw the full articulated silhouette (reused cleanly for shadow + body!)
    const traceAndFill = (isShadow: boolean) => {
      ctx.save();
      if (isShadow) {
        // Sun from upper-right casts soft shadow slightly leftward & downward onto sand
        ctx.translate(x - u * 0.22, y + u * 0.14);
      } else {
        ctx.translate(x, y);
      }
      ctx.rotate(heading);

      const strokeCol = isShadow ? shadowCol : mottleCol;
      const fillCol = isShadow ? shadowCol : bodyCol;

      // 1. Long slender tapering whip tail (curves gently with movement or micro-twitch when frozen)
      const tailMidY = -wave * u * 0.24 + tailTwitch * u * 0.12;
      const tailTipY = wave * u * 0.38 + tailTwitch * u * 0.44;
      ctx.strokeStyle = fillCol;
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.1, u * 0.14);
      ctx.beginPath();
      ctx.moveTo(-u * 0.42, 0);
      ctx.quadraticCurveTo(-u * 0.95, tailMidY, -u * 1.65, tailTipY);
      ctx.stroke();

      ctx.lineWidth = Math.max(0.75, u * 0.07);
      ctx.beginPath();
      ctx.moveTo(-u * 1.45, tailTipY * 0.85);
      ctx.lineTo(-u * 2.15, tailTipY * 1.15);
      ctx.stroke();

      // 2. 4 Tiny splayed articulated desert lizard legs (100% locked still during freeze!)
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = Math.max(0.85, u * 0.095);
      const drawSplayedLeg = (ax: number, side: -1 | 1, stride: number) => {
        const kneeX = ax + stride * u * 0.16;
        const kneeY = side * u * 0.32;
        const footX = ax + stride * u * 0.26 + (ax > 0 ? u * 0.12 : -u * 0.08);
        const footY = side * u * 0.48;
        ctx.beginPath();
        ctx.moveTo(ax, side * u * 0.10);
        ctx.lineTo(kneeX, kneeY);
        ctx.lineTo(footX, footY);
        ctx.stroke();
      };
      drawSplayedLeg(u * 0.24, -1, strideA);
      drawSplayedLeg(u * 0.24, 1, strideB);
      drawSplayedLeg(-u * 0.32, -1, strideB);
      drawSplayedLeg(-u * 0.32, 1, strideA);

      // 3. Slender fusiform desert lizard torso
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.moveTo(u * 0.44, wave * u * 0.04);
      ctx.bezierCurveTo(u * 0.22, -u * 0.22 + wave * u * 0.06, -u * 0.18, -u * 0.20 - wave * u * 0.06, -u * 0.48, 0);
      ctx.bezierCurveTo(-u * 0.18, u * 0.20 - wave * u * 0.06, u * 0.22, u * 0.22 + wave * u * 0.06, u * 0.44, wave * u * 0.04);
      ctx.closePath();
      ctx.fill();

      // 4. Subtle sandy-taupe dorsal camouflage bands & sunlit spine highlight (body pass only)
      if (!isShadow) {
        ctx.fillStyle = mottleCol;
        for (let b = -1; b <= 1; b++) {
          ctx.beginPath();
          ctx.ellipse(b * u * 0.20, 0, u * 0.065, u * 0.13, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = highlightCol;
        ctx.lineWidth = Math.max(0.65, u * 0.055);
        ctx.beginPath();
        ctx.moveTo(u * 0.36, -u * 0.03);
        ctx.lineTo(-u * 0.38, -u * 0.02);
        ctx.stroke();
      }

      // 5. Pointed triangular desert lizard head (turns subtly during freeze!)
      ctx.save();
      ctx.translate(u * 0.42, wave * u * 0.04);
      ctx.rotate(headTurn);
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.moveTo(u * 0.40, 0);
      ctx.quadraticCurveTo(u * 0.16, -u * 0.18, -u * 0.04, -u * 0.12);
      ctx.lineTo(-u * 0.04, u * 0.12);
      ctx.quadraticCurveTo(u * 0.16, u * 0.18, u * 0.40, 0);
      ctx.closePath();
      ctx.fill();

      if (!isShadow) {
        // Tiny glistening dark eyes
        ctx.fillStyle = 'rgba(34, 24, 16, 0.9)';
        const eyeR = Math.max(0.6, u * 0.036);
        ctx.beginPath();
        ctx.arc(u * 0.15, -u * 0.085, eyeR, 0, Math.PI * 2);
        ctx.arc(u * 0.15, u * 0.085, eyeR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      ctx.restore();
    };

    ctx.save();
    ctx.globalAlpha = alpha;
    traceAndFill(true); // Leftward sun-angled ground contact shadow first
    traceAndFill(false); // Camouflaged sand lizard directly above
    ctx.restore();
  }
}
