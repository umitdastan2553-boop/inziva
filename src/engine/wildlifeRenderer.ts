import { AtmospherePalette, RGB, rgbStr } from './atmosphere';

export type WildlifeSpecies = 'tavsan' | 'tilki' | 'kaplumbaga';

export interface WildlifeEncounter {
  species: WildlifeSpecies;
  /** Normalized horizontal screen/meadow progress (0..1 or 1..0 depending on dir) */
  xNorm: number;
  /** Vertical depth band fraction inside ground plane (0 = near horizon, 1 = near foreground) */
  depthFrac: number;
  /** Movement direction: +1 left-to-right, -1 right-to-left */
  dir: -1 | 1;
  /** Current normalized horizontal speed (screen-widths / sec) */
  speed: number;
  /** Active gait / behavioral phase */
  phase: 'moving' | 'pause' | 'exiting';
  phaseTimer: number;
  phaseDuration: number;
  /** Continuous locomotion cycle clock */
  gaitClock: number;
  /** 0..1 smooth head-turn glance during fox/hare pause */
  lookBackT: number;
  /** 0..1 hop height for hare bounding */
  hopHeight: number;
  /** Subtle seed for natural size/color variation */
  seed: number;
  /** Which outdoor scene spawned this encounter so scene switches fade cleanly */
  sceneKind: 'walking' | 'agac_golgesi' | 'magara';
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function blendRGB(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/**
 * Self-contained rare outdoor wildlife controller & painterly renderer.
 * Encounters occur strictly at authentic wilderness frequency (3 to 7 minutes apart):
 * - Tavşan (Anatolian Steppe Hare): mid-ground hop -> alert listen pause -> hop away (winter pale grey-white)
 * - Tilki (Anatolian Red Fox): mid-distant ridge graceful trot -> subtle glance back -> slip away
 * - Kaplumbağa (Anatolian Tortoise): STRICTLY warm/dry non-winter weather, unhurried roadside crawl
 * Zero ctx.filter / zero shadowBlur -> 60 FPS guaranteed.
 */
export class SteppeWildlifeSystem {
  private active: WildlifeEncounter | null = null;
  // Rare wilderness cadence: 3 to 7 minutes (180–420s) between encounters
  private nextSpawnTimer = randRange(165, 340);

  public resetOnSceneChange(newScene: string): void {
    if (this.active && this.active.sceneKind !== newScene) {
      this.active = null;
    }
  }

  public step(
    dt: number,
    sceneKind: 'walking' | 'agac_golgesi' | 'magara' | 'interior',
    snowFactor: number,
    rainIntensity: number,
    nightFactor: number
  ): void {
    if (sceneKind === 'interior') {
      this.active = null;
      return;
    }

    if (this.active) {
      if (this.active.sceneKind !== sceneKind) {
        this.active = null;
        return;
      }
      this.stepActiveEncounter(dt, this.active);
      return;
    }

    // Count down silently toward next rare natural encounter
    this.nextSpawnTimer -= dt;
    if (this.nextSpawnTimer <= 0) {
      this.spawnRareEncounter(sceneKind, snowFactor, rainIntensity, nightFactor);
      // Schedule next encounter 3 to 7 minutes later (180–420s)
      this.nextSpawnTimer = randRange(180, 420);
    }
  }

  private spawnRareEncounter(
    sceneKind: 'walking' | 'agac_golgesi' | 'magara',
    snowFactor: number,
    rainIntensity: number,
    nightFactor: number
  ): void {
    const isWinter = snowFactor > 0.08;
    const isWarmDry = !isWinter && rainIntensity < 0.14 && nightFactor < 0.55;

    // Choose species realistically based on weather & scene
    let species: WildlifeSpecies;
    const r = Math.random();
    if (sceneKind === 'magara') {
      // Outside the mountain cave mouth: hare or fox across the distant valley ridge
      species = r < 0.55 ? 'tilki' : 'tavsan';
    } else if (isWarmDry) {
      // Warm dry weather: hare (45%), fox (30%), tortoise (25%)
      species = r < 0.45 ? 'tavsan' : r < 0.75 ? 'tilki' : 'kaplumbaga';
    } else {
      // Winter / rainy / night: NEVER tortoise! Only hare (58%) or fox (42%)
      species = r < 0.58 ? 'tavsan' : 'tilki';
    }

    const dir: -1 | 1 = Math.random() < 0.5 ? 1 : -1;
    const startX = dir === 1 ? -0.04 : 1.04;

    if (species === 'tavsan') {
      this.active = {
        species: 'tavsan',
        xNorm: startX,
        depthFrac: sceneKind === 'magara' ? randRange(0.16, 0.24) : randRange(0.17, 0.30),
        dir,
        speed: randRange(0.068, 0.088),
        phase: 'moving',
        phaseTimer: 0,
        phaseDuration: randRange(2.2, 3.8),
        gaitClock: 0,
        lookBackT: 0,
        hopHeight: 0,
        seed: Math.random() * 1000,
        sceneKind,
      };
    } else if (species === 'tilki') {
      this.active = {
        species: 'tilki',
        xNorm: startX,
        depthFrac: sceneKind === 'magara' ? randRange(0.10, 0.17) : randRange(0.06, 0.15),
        dir,
        speed: randRange(0.036, 0.048),
        phase: 'moving',
        phaseTimer: 0,
        phaseDuration: randRange(5.8, 8.8),
        gaitClock: 0,
        lookBackT: 0,
        hopHeight: 0,
        seed: Math.random() * 1000,
        sceneKind,
      };
    } else {
      // Kaplumbağa: unhurried roadside grassy margin crawl (short visible border span)
      this.active = {
        species: 'kaplumbaga',
        xNorm: dir === 1 ? 0.02 : 0.98,
        depthFrac: randRange(0.34, 0.48),
        dir,
        speed: randRange(0.0085, 0.0125),
        phase: 'moving',
        phaseTimer: 0,
        phaseDuration: randRange(9.0, 14.0),
        gaitClock: 0,
        lookBackT: 0,
        hopHeight: 0,
        seed: Math.random() * 1000,
        sceneKind,
      };
    }
  }

  private stepActiveEncounter(dt: number, e: WildlifeEncounter): void {
    e.phaseTimer += dt;

    if (e.species === 'tavsan') {
      if (e.phase === 'moving' || e.phase === 'exiting') {
        const hopFreq = 2.65; // natural rhythmic steppe hare bounds (~2.6 hops/sec)
        e.gaitClock += dt * hopFreq;
        const hopFrac = e.gaitClock % 1;
        const airborne = hopFrac < 0.68 ? Math.sin((hopFrac / 0.68) * Math.PI) : 0;
        e.hopHeight = airborne;
        const burstFactor = hopFrac < 0.7 ? 1.25 : 0.22;
        e.xNorm += e.dir * e.speed * burstFactor * dt;
        e.lookBackT = Math.max(0, e.lookBackT - dt * 3.0);

        if (e.phase === 'moving' && e.phaseTimer >= e.phaseDuration && airborne < 0.08) {
          e.phase = 'pause';
          e.phaseTimer = 0;
          e.phaseDuration = randRange(1.8, 3.1);
          e.hopHeight = 0;
        }
      } else {
        // Alert upright listen pause (ears perked, subtle breathing)
        e.hopHeight = 0;
        e.gaitClock += dt * 0.5;
        e.lookBackT = Math.min(1, e.lookBackT + dt * 2.2);
        if (e.phaseTimer >= e.phaseDuration) {
          e.phase = 'exiting';
          e.phaseTimer = 0;
          e.phaseDuration = 12;
          e.speed *= 1.12;
        }
      }
    } else if (e.species === 'tilki') {
      if (e.phase === 'moving' || e.phase === 'exiting') {
        e.gaitClock += dt * 5.2;
        e.xNorm += e.dir * e.speed * dt;
        e.lookBackT = Math.max(0, e.lookBackT - dt * 2.2);

        if (e.phase === 'moving' && e.phaseTimer >= e.phaseDuration) {
          e.phase = 'pause';
          e.phaseTimer = 0;
          e.phaseDuration = randRange(2.4, 3.8);
        }
      } else {
        // Poised stop on ridge, gently turning head to look over shoulder before slipping away
        const u = clamp01(e.phaseTimer / e.phaseDuration);
        e.lookBackT = Math.sin(u * Math.PI);
        e.gaitClock += dt * 0.4;
        if (e.phaseTimer >= e.phaseDuration) {
          e.phase = 'exiting';
          e.phaseTimer = 0;
          e.phaseDuration = 20;
        }
      }
    } else {
      // Kaplumbağa: slow steady steps with occasional brief unhurried rest
      if (e.phase === 'moving' || e.phase === 'exiting') {
        e.gaitClock += dt * 1.45;
        e.xNorm += e.dir * e.speed * dt;
        if (e.phase === 'moving' && e.phaseTimer >= e.phaseDuration) {
          e.phase = 'pause';
          e.phaseTimer = 0;
          e.phaseDuration = randRange(2.5, 4.2);
        }
      } else {
        if (e.phaseTimer >= e.phaseDuration) {
          e.phase = 'exiting';
          e.phaseTimer = 0;
          e.phaseDuration = 24;
        }
      }
    }

    // Remove cleanly once fully departed off-screen
    if ((e.dir === 1 && e.xNorm > 1.08) || (e.dir === -1 && e.xNorm < -0.08)) {
      this.active = null;
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    horizonY: number,
    sunX: number,
    palette: AtmospherePalette,
    sceneKind: 'walking' | 'agac_golgesi' | 'magara'
  ): void {
    const e = this.active;
    if (!e || e.sceneKind !== sceneKind) return;

    // Soft edge fade when entering / leaving viewport margins
    const edgeFade =
      clamp01((e.xNorm + 0.04) / 0.09) * clamp01((1.04 - e.xNorm) / 0.09);
    if (edgeFade <= 0.01) return;

    const groundH = H - horizonY;
    const x = e.xNorm * W;
    // Gentle terrain contour follow
    const hillUndulation = Math.sin(e.xNorm * Math.PI * 2.4 + e.seed) * groundH * 0.015;
    const y = horizonY + groundH * e.depthFrac + hillUndulation;

    // Perspective scale matched strictly to mid/far meadow depth (never oversized or cartoonish!)
    const baseUnit = Math.min(W, H) * (sceneKind === 'magara' ? 0.036 : 0.048);
    const depthScale = lerp(0.54, 1.18, clamp01((e.depthFrac - 0.05) / 0.45));
    const s = baseUnit * depthScale;
    const hazeMix = clamp01((1 - e.depthFrac * 1.9) * (0.38 + palette.mistAlpha * 0.36));
    const sunSide = sunX >= x ? 1 : -1;

    ctx.save();
    ctx.globalAlpha = edgeFade;

    if (e.species === 'tavsan') {
      this.drawPainterlyHare(ctx, x, y, s, e, sunSide, hazeMix, palette);
    } else if (e.species === 'tilki') {
      this.drawPainterlyFox(ctx, x, y, s, e, sunSide, hazeMix, palette);
    } else {
      this.drawPainterlyTortoise(ctx, x, y, s, e, sunSide, hazeMix, palette);
    }

    ctx.restore();
  }

  // ===========================================================================
  // 1. ANATOLIAN STEPPE HARE (TAVŞAN) — Pale winter coat / earthy tawny coat
  // ===========================================================================
  private drawPainterlyHare(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    s: number,
    e: WildlifeEncounter,
    sunSide: number,
    hazeMix: number,
    palette: AtmospherePalette
  ): void {
    const dl = 0.42 + palette.daylightFactor * 0.58;
    const snow = palette.snowFactor;

    // Coat shifts organically from warm tawny brown-grey to frosted ash-white in winter!
    const furBaseRaw: RGB = [
      Math.round(lerp(132, 206, snow) * dl),
      Math.round(lerp(112, 208, snow) * dl),
      Math.round(lerp(88, 214, snow) * dl),
    ];
    const furDarkRaw: RGB = [
      Math.round(lerp(76, 148, snow) * dl),
      Math.round(lerp(62, 152, snow) * dl),
      Math.round(lerp(48, 162, snow) * dl),
    ];
    const furLightRaw: RGB = [
      Math.round(lerp(196, 238, snow) * dl),
      Math.round(lerp(178, 240, snow) * dl),
      Math.round(lerp(148, 244, snow) * dl),
    ];

    const furBase = blendRGB(furBaseRaw, palette.mistColor, hazeMix);
    const furDark = blendRGB(furDarkRaw, palette.mistColor, hazeMix);
    const furLight = blendRGB(furLightRaw, palette.mistColor, hazeMix * 0.85);
    const earTip = blendRGB([Math.round(34 * dl), Math.round(30 * dl), Math.round(26 * dl)], palette.mistColor, hazeMix);

    const hopPx = e.hopHeight * s * 0.44;
    const isPaused = e.phase === 'pause';

    // Grounded contact shadow (softens & narrows slightly while mid-hop!)
    ctx.fillStyle = `rgba(12, 18, 14, ${((0.32 - e.hopHeight * 0.14) * (1 - hazeMix * 0.55)).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(
      x - sunSide * s * 0.08,
      y + s * 0.04,
      s * (0.48 - e.hopHeight * 0.12),
      Math.max(1.4, s * 0.11),
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    ctx.save();
    ctx.translate(x, y - hopPx);
    ctx.scale(e.dir, 1);

    if (isPaused) {
      // Alert sitting-up posture on haunches, ears perked upright listening to the wind!
      const earTwitch = Math.sin(e.gaitClock * 5.5) * 0.08;
      // Hind haunch
      ctx.fillStyle = rgbStr(furDark);
      ctx.beginPath();
      ctx.ellipse(-s * 0.12, -s * 0.22, s * 0.26, s * 0.24, -0.22, 0, Math.PI * 2);
      ctx.fill();

      // Upright curved torso
      ctx.fillStyle = rgbStr(furBase);
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.36, s * 0.20, s * 0.30, 0.24, 0, Math.PI * 2);
      ctx.fill();

      // Soft cream-pale belly flank
      ctx.fillStyle = rgbStr(furLight, 0.82);
      ctx.beginPath();
      ctx.ellipse(s * 0.07, -s * 0.30, s * 0.10, s * 0.19, 0.18, 0, Math.PI * 2);
      ctx.fill();

      // Fluffy pale cotton tail
      ctx.fillStyle = rgbStr(furLight);
      ctx.beginPath();
      ctx.arc(-s * 0.34, -s * 0.12, s * 0.085, 0, Math.PI * 2);
      ctx.fill();

      // Tucked front paws
      ctx.strokeStyle = rgbStr(furDark);
      ctx.lineWidth = Math.max(1.2, s * 0.07);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s * 0.10, -s * 0.24);
      ctx.lineTo(s * 0.20, -s * 0.06);
      ctx.stroke();

      // Sculpted head
      ctx.fillStyle = rgbStr(furBase);
      ctx.beginPath();
      ctx.ellipse(s * 0.14, -s * 0.62, s * 0.14, s * 0.11, -0.1, 0, Math.PI * 2);
      ctx.fill();

      // Tall alert steppe-hare ears with dark tips
      for (const eo of [-0.08, 0.08]) {
        ctx.save();
        ctx.translate(s * (0.08 + eo * 0.4), -s * 0.70);
        ctx.rotate(-0.18 + eo + earTwitch);
        ctx.fillStyle = rgbStr(furBase);
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.18, s * 0.048, s * 0.20, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgbStr(earTip, 0.86);
        ctx.beginPath();
        ctx.ellipse(0, -s * 0.32, s * 0.036, s * 0.065, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Subtle dark glossy eye
      if (s > 11) {
        ctx.fillStyle = 'rgba(22, 16, 12, 0.85)';
        ctx.beginPath();
        ctx.arc(s * 0.19, -s * 0.64, Math.max(0.9, s * 0.028), 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Rhythmic bounding stride: body stretches mid-air & compresses on landing!
      const stretch = e.hopHeight;
      const bodyTilt = lerp(-0.10, -0.28, stretch);
      ctx.rotate(bodyTilt);

      // Extended hind legs pushing backward during leap
      ctx.strokeStyle = rgbStr(furDark);
      ctx.lineWidth = Math.max(1.5, s * 0.095);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-s * 0.22, -s * 0.18);
      ctx.quadraticCurveTo(-s * (0.36 + stretch * 0.20), -s * 0.08, -s * (0.44 + stretch * 0.26), s * (0.02 - stretch * 0.06));
      ctx.stroke();

      // Reaching front legs
      ctx.lineWidth = Math.max(1.2, s * 0.072);
      ctx.beginPath();
      ctx.moveTo(s * 0.22, -s * 0.18);
      ctx.lineTo(s * (0.38 + stretch * 0.18), s * (0.01 - stretch * 0.08));
      ctx.stroke();

      // Sleek stretched torso
      ctx.fillStyle = rgbStr(furBase);
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.24, s * (0.34 + stretch * 0.09), s * (0.17 - stretch * 0.02), 0, 0, Math.PI * 2);
      ctx.fill();

      // Warm rim light kissing spine
      if (palette.rimIntensity > 0.1) {
        ctx.strokeStyle = rgbStr(palette.rimLight, 0.36 * palette.rimIntensity * (1 - hazeMix));
        ctx.lineWidth = Math.max(0.8, s * 0.032);
        ctx.beginPath();
        ctx.arc(0, -s * 0.24, s * 0.32, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      }

      // Pale tail puff
      ctx.fillStyle = rgbStr(furLight);
      ctx.beginPath();
      ctx.arc(-s * (0.34 + stretch * 0.06), -s * 0.22, s * 0.075, 0, Math.PI * 2);
      ctx.fill();

      // Head & swept-back aerodynamic ears
      ctx.fillStyle = rgbStr(furBase);
      ctx.beginPath();
      ctx.ellipse(s * (0.34 + stretch * 0.06), -s * 0.34, s * 0.13, s * 0.10, 0.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(s * (0.28 + stretch * 0.06), -s * 0.40);
      ctx.rotate(-0.88 - stretch * 0.25);
      ctx.fillStyle = rgbStr(furBase);
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.16, s * 0.042, s * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgbStr(earTip, 0.82);
      ctx.beginPath();
      ctx.ellipse(0, -s * 0.28, s * 0.032, s * 0.055, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  // ===========================================================================
  // 2. ANATOLIAN RED FOX (TİLKİ) — Graceful russet trot, bushy tail & poised glance
  // ===========================================================================
  private drawPainterlyFox(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    s: number,
    e: WildlifeEncounter,
    sunSide: number,
    hazeMix: number,
    palette: AtmospherePalette
  ): void {
    const dl = 0.44 + palette.daylightFactor * 0.56;
    const foxS = s * 1.32;

    const russet = blendRGB(
      [Math.round(174 * dl), Math.round(86 * dl), Math.round(44 * dl)],
      palette.mistColor,
      hazeMix
    );
    const russetDark = blendRGB(
      [Math.round(118 * dl), Math.round(54 * dl), Math.round(28 * dl)],
      palette.mistColor,
      hazeMix
    );
    const cream = blendRGB(
      [Math.round(236 * dl), Math.round(224 * dl), Math.round(202 * dl)],
      palette.mistColor,
      hazeMix * 0.85
    );
    const sockDark = blendRGB(
      [Math.round(38 * dl), Math.round(28 * dl), Math.round(24 * dl)],
      palette.mistColor,
      hazeMix
    );

    const isPaused = e.phase === 'pause';
    const stride = isPaused ? 0 : Math.sin(e.gaitClock);
    const bob = isPaused ? 0 : Math.abs(Math.cos(e.gaitClock)) * foxS * 0.03;

    // Grounded contact shadow on hillside
    ctx.fillStyle = `rgba(12, 16, 14, ${(0.30 * (1 - hazeMix * 0.55)).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(x - sunSide * foxS * 0.08, y + foxS * 0.03, foxS * 0.58, Math.max(1.5, foxS * 0.11), 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(x, y - bob);
    ctx.scale(e.dir, 1);

    // 1. Far-side dark-stockinged slender legs
    ctx.strokeStyle = rgbStr(sockDark);
    ctx.lineWidth = Math.max(1.3, foxS * 0.055);
    ctx.lineCap = 'round';
    ctx.beginPath();
    // Far hind
    ctx.moveTo(-foxS * 0.24, -foxS * 0.34);
    ctx.lineTo(-foxS * 0.28 - stride * foxS * 0.14, 0);
    // Far front
    ctx.moveTo(foxS * 0.24, -foxS * 0.36);
    ctx.lineTo(foxS * 0.26 + stride * foxS * 0.14, 0);
    ctx.stroke();

    // 2. Flowing horizontal bushy russet tail with white-cream tip!
    const tailWag = Math.sin(e.gaitClock * 0.85) * foxS * 0.04;
    ctx.save();
    ctx.translate(-foxS * 0.34, -foxS * 0.38);
    ctx.rotate(0.18 + tailWag * 0.02);
    ctx.fillStyle = rgbStr(russetDark);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-foxS * 0.26, -foxS * 0.11, -foxS * 0.58, foxS * 0.05);
    ctx.quadraticCurveTo(-foxS * 0.28, foxS * 0.16, 0, foxS * 0.07);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = rgbStr(russet);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-foxS * 0.24, -foxS * 0.09, -foxS * 0.44, foxS * 0.03);
    ctx.quadraticCurveTo(-foxS * 0.22, foxS * 0.09, 0, foxS * 0.05);
    ctx.closePath();
    ctx.fill();

    // Crisp pale cream tail tip
    ctx.fillStyle = rgbStr(cream);
    ctx.beginPath();
    ctx.ellipse(-foxS * 0.51, foxS * 0.04, foxS * 0.10, foxS * 0.055, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3. Sleek russet body + soft cream chest/underbelly
    ctx.fillStyle = rgbStr(russet);
    ctx.beginPath();
    ctx.ellipse(0, -foxS * 0.39, foxS * 0.38, foxS * 0.155, -0.04, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = rgbStr(cream, 0.86);
    ctx.beginPath();
    ctx.ellipse(foxS * 0.16, -foxS * 0.34, foxS * 0.18, foxS * 0.08, -0.22, 0, Math.PI * 2);
    ctx.fill();

    // Warm sunlit spine rim light
    if (palette.rimIntensity > 0.1) {
      ctx.strokeStyle = rgbStr(palette.rimLight, 0.42 * palette.rimIntensity * (1 - hazeMix));
      ctx.lineWidth = Math.max(0.85, foxS * 0.03);
      ctx.beginPath();
      ctx.moveTo(-foxS * 0.32, -foxS * 0.48);
      ctx.quadraticCurveTo(0, -foxS * 0.56, foxS * 0.30, -foxS * 0.51);
      ctx.stroke();
    }

    // 4. Near-side slender legs (russet thigh -> dark charcoal stockings!)
    ctx.strokeStyle = rgbStr(russetDark);
    ctx.lineWidth = Math.max(1.5, foxS * 0.065);
    ctx.beginPath();
    ctx.moveTo(-foxS * 0.22, -foxS * 0.34);
    ctx.lineTo(-foxS * 0.24 + stride * foxS * 0.10, -foxS * 0.16);
    ctx.moveTo(foxS * 0.22, -foxS * 0.35);
    ctx.lineTo(foxS * 0.24 - stride * foxS * 0.10, -foxS * 0.16);
    ctx.stroke();

    ctx.strokeStyle = rgbStr(sockDark);
    ctx.lineWidth = Math.max(1.3, foxS * 0.052);
    ctx.beginPath();
    ctx.moveTo(-foxS * 0.24 + stride * foxS * 0.10, -foxS * 0.16);
    ctx.lineTo(-foxS * 0.26 + stride * foxS * 0.15, 0);
    ctx.moveTo(foxS * 0.24 - stride * foxS * 0.10, -foxS * 0.16);
    ctx.lineTo(foxS * 0.26 - stride * foxS * 0.15, 0);
    ctx.stroke();

    // 5. Poised neck, pointed snout & triangular dark-tipped ears (turns subtly when paused!)
    const headTurn = e.lookBackT;
    const headX = foxS * (0.37 - headTurn * 0.06);
    const headY = -foxS * (0.55 + headTurn * 0.04);

    // Neck bridge
    ctx.fillStyle = rgbStr(russet);
    ctx.beginPath();
    ctx.moveTo(foxS * 0.24, -foxS * 0.46);
    ctx.lineTo(headX - foxS * 0.04, headY - foxS * 0.04);
    ctx.lineTo(headX + foxS * 0.04, headY + foxS * 0.08);
    ctx.lineTo(foxS * 0.32, -foxS * 0.34);
    ctx.closePath();
    ctx.fill();

    // Head & tapered fox muzzle (foreshortens cleanly when glancing toward viewer!)
    const muzzleLen = foxS * (0.20 * (1 - headTurn * 0.65));
    ctx.fillStyle = rgbStr(russet);
    ctx.beginPath();
    ctx.ellipse(headX, headY, foxS * 0.12, foxS * 0.095, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(headX + foxS * 0.04, headY - foxS * 0.04);
    ctx.lineTo(headX + muzzleLen + foxS * 0.06, headY + foxS * 0.02);
    ctx.lineTo(headX + foxS * 0.02, headY + foxS * 0.07);
    ctx.closePath();
    ctx.fill();

    // Cream cheek/chin tuft
    ctx.fillStyle = rgbStr(cream, 0.85);
    ctx.beginPath();
    ctx.ellipse(headX + muzzleLen * 0.3, headY + foxS * 0.045, foxS * 0.075, foxS * 0.036, 0.08, 0, Math.PI * 2);
    ctx.fill();

    // Sharp triangular fox ears with dark backs
    for (const ex of [-0.04, 0.03]) {
      ctx.fillStyle = rgbStr(russetDark);
      ctx.beginPath();
      ctx.moveTo(headX + foxS * ex - foxS * 0.04, headY - foxS * 0.06);
      ctx.lineTo(headX + foxS * ex + foxS * 0.01, headY - foxS * 0.21);
      ctx.lineTo(headX + foxS * ex + foxS * 0.055, headY - foxS * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = rgbStr(sockDark, 0.85);
      ctx.beginPath();
      ctx.moveTo(headX + foxS * ex - foxS * 0.01, headY - foxS * 0.15);
      ctx.lineTo(headX + foxS * ex + foxS * 0.01, headY - foxS * 0.21);
      ctx.lineTo(headX + foxS * ex + foxS * 0.03, headY - foxS * 0.14);
      ctx.closePath();
      ctx.fill();
    }

    // Dark nose tip
    ctx.fillStyle = rgbStr(sockDark);
    ctx.beginPath();
    ctx.arc(headX + muzzleLen + foxS * 0.055, headY + foxS * 0.018, Math.max(0.9, foxS * 0.024), 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // ===========================================================================
  // 3. ANATOLIAN TORTOISE (KAPLUMBAĞA) — Warm dry weather only, unhurried crawl
  // ===========================================================================
  private drawPainterlyTortoise(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    s: number,
    e: WildlifeEncounter,
    sunSide: number,
    hazeMix: number,
    palette: AtmospherePalette
  ): void {
    const dl = 0.48 + palette.daylightFactor * 0.52;
    const tS = s * 0.72;

    const shellBase = blendRGB(
      [Math.round(138 * dl), Math.round(114 * dl), Math.round(68 * dl)],
      palette.mistColor,
      hazeMix
    );
    const shellDark = blendRGB(
      [Math.round(74 * dl), Math.round(58 * dl), Math.round(34 * dl)],
      palette.mistColor,
      hazeMix
    );
    const shellHi = blendRGB(
      [Math.round(188 * dl), Math.round(162 * dl), Math.round(104 * dl)],
      palette.mistColor,
      hazeMix * 0.85
    );
    const skinCol = blendRGB(
      [Math.round(112 * dl), Math.round(98 * dl), Math.round(68 * dl)],
      palette.mistColor,
      hazeMix
    );

    const isPaused = e.phase === 'pause';
    const stepCycle = isPaused ? 0 : Math.sin(e.gaitClock);

    // Tight dark ground contact shadow hugging the tortoise plastron
    ctx.fillStyle = `rgba(10, 14, 10, ${(0.42 * (1 - hazeMix * 0.5)).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(x - sunSide * tS * 0.05, y + tS * 0.03, tS * 0.52, Math.max(1.5, tS * 0.14), 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(e.dir, 1);

    // Stubby walking legs shuffling slowly
    ctx.fillStyle = rgbStr(skinCol);
    ctx.beginPath();
    ctx.ellipse(-tS * 0.24 + stepCycle * tS * 0.04, -tS * 0.05, tS * 0.10, tS * 0.09, 0, 0, Math.PI * 2);
    ctx.ellipse(tS * 0.22 - stepCycle * tS * 0.04, -tS * 0.05, tS * 0.10, tS * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();

    // Gently extended tortoise head & wrinkled neck
    const headBob = isPaused ? -tS * 0.02 : Math.sin(e.gaitClock * 0.5) * tS * 0.015;
    ctx.fillStyle = rgbStr(skinCol);
    ctx.beginPath();
    ctx.ellipse(tS * 0.44, -tS * 0.15 + headBob, tS * 0.14, tS * 0.085, -0.15, 0, Math.PI * 2);
    ctx.fill();
    if (tS > 9) {
      ctx.fillStyle = 'rgba(24, 20, 14, 0.85)';
      ctx.beginPath();
      ctx.arc(tS * 0.50, -tS * 0.17 + headBob, Math.max(0.8, tS * 0.024), 0, Math.PI * 2);
      ctx.fill();
    }

    // Domed patterned carapace (Mediterranean spur-thighed tortoise silhouette!)
    const shellGrad = ctx.createRadialGradient(-tS * 0.08, -tS * 0.36, tS * 0.04, 0, -tS * 0.22, tS * 0.48);
    shellGrad.addColorStop(0.0, rgbStr(shellHi));
    shellGrad.addColorStop(0.55, rgbStr(shellBase));
    shellGrad.addColorStop(1.0, rgbStr(shellDark));
    ctx.fillStyle = shellGrad;
    ctx.beginPath();
    ctx.ellipse(0, -tS * 0.12, tS * 0.42, tS * 0.30, 0, Math.PI, Math.PI * 2);
    ctx.quadraticCurveTo(tS * 0.42, -tS * 0.06, 0, -tS * 0.06);
    ctx.quadraticCurveTo(-tS * 0.42, -tS * 0.06, -tS * 0.42, -tS * 0.12);
    ctx.closePath();
    ctx.fill();

    // Subtle hexagonal scute pattern accents on the dome
    ctx.strokeStyle = rgbStr(shellDark, 0.65);
    ctx.lineWidth = Math.max(0.7, tS * 0.032);
    ctx.beginPath();
    ctx.moveTo(-tS * 0.16, -tS * 0.36);
    ctx.lineTo(-tS * 0.22, -tS * 0.14);
    ctx.moveTo(tS * 0.14, -tS * 0.36);
    ctx.lineTo(tS * 0.20, -tS * 0.14);
    ctx.moveTo(-tS * 0.32, -tS * 0.21);
    ctx.quadraticCurveTo(0, -tS * 0.26, tS * 0.32, -tS * 0.21);
    ctx.stroke();

    // Warm sunlit upper rim on shell dome
    if (palette.rimIntensity > 0.1) {
      ctx.strokeStyle = rgbStr(palette.rimLight, 0.38 * palette.rimIntensity * (1 - hazeMix));
      ctx.lineWidth = Math.max(0.8, tS * 0.032);
      ctx.beginPath();
      ctx.arc(0, -tS * 0.12, tS * 0.38, Math.PI * 1.18, Math.PI * 1.82);
      ctx.stroke();
    }

    ctx.restore();
  }
}
