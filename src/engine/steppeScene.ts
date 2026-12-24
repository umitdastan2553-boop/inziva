import {
  ActiveRestPose,
  CameraViewMode,
  FocusStyle,
  MenzilRoute,
  SittingVenue,
  SkyTimeMode,
  WeatherMode,
} from '../types/menzil';
import {
  AtmospherePalette,
  DynamicWeatherFactors,
  getRealTimePeriodLabel,
  rgbStr,
  sampleAtmosphere,
} from './atmosphere';
import { CandleRenderState } from './candleRenderer';
import { drawDervish, drawDervishShadow } from './dervishRenderer';
import {
  FirstPersonCaveReadingController,
  renderFirstPersonCaveScene,
} from './firstPersonOutdoorRenderer';
import {
  DERGAH_1P_PAN_OVERSCAN,
  FirstPersonRahleController,
} from './firstPersonRahleRenderer';
import { isMobileOrNativePlatform } from '../utils/nativeBridge';
import { drawApproachingDergah } from './horizonSilhouettes';
import { areSceneImagesReady, getCachedImage, getSceneViewImageUrls } from './imageCache';
import { drawRoadsideRestScene } from './restSceneRenderer';
import { drawRoadsideProp, RoadsideProp, RoadsidePropKind } from './roadsideRenderer';
import { renderSanctuaryScene } from './sanctuaryRenderer';
import {
  computePanoramicPanLimits,
  PanoramicPanLimits,
  resolveVenueFocalPoint,
} from './sceneStageMath';
import { getProceduralAssets, ProceduralAssets } from './textures';
import { drawParallaxTree, ParallaxTree, TreeSpecies } from './treeRenderer';
import { SteppeWildlifeSystem } from './wildlifeRenderer';

export interface LiveEnvironmentTelemetry {
  rainIntensity: number;
  snowIntensity: number;
  windStrength: number;
  sunriseLevel: number;
  autoPhaseLabel: string;
  realTimePeriodLabel: string;
}

export interface SceneCallbacks {
  onFootstep?: (side: 'left' | 'right') => void;
  onStaffPlant?: () => void;
  onTesbihBead?: () => void;
  onPageTurn?: (allowIdleScene?: boolean) => void;
  onCaveWaterDrop?: (fillRatio: number) => void;
  onPenScratch?: () => void;
  onInkDip?: () => void;
  onBookCover?: (opening: boolean) => void;
  onBookFlip?: (fast?: boolean) => void;
  onFirstPersonPannedChange?: (panned: boolean) => void;
  onDryDustWindGust?: (durationSec: number) => void;
  onEnvironmentUpdate?: (env: LiveEnvironmentTelemetry) => void;
  onPhotoBounds?: (
    visible: boolean,
    imgX: number,
    imgY: number,
    drawW: number,
    drawH: number,
    nightF: number,
    goldenF: number,
    opacity: number
  ) => void;
}

export interface LiveTimerClock {
  isRunning: boolean;
  totalSeconds: number;
  targetEndTimeMs: number | null; // Wall-clock Date.now() target end timestamp
  staticProgress: number; // progress in [0, 1] when idle, paused, or completed
}

export interface SceneStateSnapshot {
  totalSeconds: number;
  isSleeping: boolean;
  focusStyle: FocusStyle;
  sittingVenue: SittingVenue;
  cameraViewMode: CameraViewMode;
  activePose: ActiveRestPose;
  isWalking: boolean;
  isActivityRunning: boolean;
  sunCycleEnabled: boolean;
  skyTimeMode: SkyTimeMode;
  sidebarOpen: boolean;
  route: MenzilRoute;
  weather: WeatherMode;
}

type SceneViewKey =
  | 'walking'
  | SittingVenue
  | 'magara_first_person'
  | 'dergah_first_person';

interface PathPebble {
  xFrac: number; // -0.92..0.92 across footpath width
  worldZ: number;
  rx: number;
  ry: number;
  tone: number; // 0 dark, 1 sunlit gravel
}

interface MeadowCloudShadow {
  worldZ: number;
  lateralOffset: number; // normalized screen offset -0.35..0.35
  widthFrac: number;
  depthSpan: number;
  strength: number;
  isSunlit: boolean;
}

interface CloudInstance {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  speed: number;
  opacity: number;
  spriteIdx: number;
}

interface BirdInstance {
  x: number;
  y: number;
  vx: number;
  vy: number;
  scale: number;
  wingPhase: number;
  wingSpeed: number;
  glideTimer: number;
  alpha: number;
}

interface DustPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  alpha: number;
}

interface SunMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  depth: number;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  depth: number;
}

interface StarPoint {
  x: number;
  y: number;
  r: number;
  brightness: number;
  twinklePhase: number;
  twinkleSpeed: number;
  warmTint: number; // 0 = cool blue-white, 1 = soft ivory-gold
}

interface SnowFlake {
  x: number;
  y: number;
  r: number;
  speedY: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  alpha: number;
  layer: 0 | 1; // 0 = distant smaller background flakes, 1 = crisp foreground flakes
}

interface FireflyInstance {
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  driftSpeedX: number;
  driftSpeedY: number;
  phase: number;
  pulseFreq: number;
  pulsePhase: number;
  size: number;
}

interface DriftingLeaf {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  vx: number;
  vy: number;
  spinPhase: number;
  spinSpeed: number;
  tumblePhase: number;
  size: number;
  hueWarmth: number; // 0 = dry olive-ochre, 1 = golden autumn amber
}

interface SpindriftWave {
  x: number; // normalized 0..1
  yFrac: number; // fraction below horizon (0.04..0.92)
  lenFrac: number; // width fraction of viewport
  hPx: number;
  speed: number;
  alpha: number;
  phase: number;
}

interface DryDustWisp {
  x: number; // normalized 0..1
  yFrac: number; // fraction below horizon (0.28..0.95)
  vx: number;
  vy: number;
  rxFrac: number;
  ryFrac: number;
  alpha: number;
  phase: number;
  delay: number;
}

interface DepthRenderItem {
  kind: 'tree' | 'prop';
  relZ: number;
  tree?: ParallaxTree;
  prop?: RoadsideProp;
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class SteppeCanvasEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private assets: ProceduralAssets;
  private callbacks: SceneCallbacks;
  private timingRef: { current: LiveTimerClock };

  private width = 0;
  private height = 0;
  private dpr = 1;

  private rafId: number | null = null;
  private lastTimestamp = 0;

  // Dynamic settings synced from React without ever restarting rAF
  private targetProgress = 0;
  private smoothProgress = 0;
  private totalSeconds = 1800;
  private isSleeping = false;
  private focusStyle: FocusStyle = 'walking';
  private sittingVenue: SittingVenue = 'agac_golgesi';
  private cameraViewMode: CameraViewMode = 'third_person';
  private activePose: ActiveRestPose = 'reading';
  private prevPose: ActiveRestPose = 'reading';
  private poseBlend = 1;
  private isWalking = false;
  private isActivityRunning = false;
  private sunCycleEnabled = true;
  private skyTimeMode: SkyTimeMode = 'cycle';
  private smoothLightProgress = 0;
  private sidebarOpen = true;
  private smoothCameraBias = 0;
  private route: MenzilRoute;
  private weather: WeatherMode;

  // Isolated 1st-person Rahle Başı & Mağara controllers (never touch 3rd-person renderers)
  private firstPersonRahle = new FirstPersonRahleController();
  private firstPersonCave = new FirstPersonCaveReadingController();
  private lastReportedPanned = false;

  // Smooth 200ms crossfade between walking meadow, 3rd-person venues & 1st-person views
  private displayedView: SceneViewKey = 'walking';
  private targetView: SceneViewKey = 'walking';
  private sceneVeilAlpha = 0;
  private hasRenderedValidFrame = false;
  private transitionCanvas: HTMLCanvasElement | null = null;
  private crossfadeAlpha = 0;
  private pendingCrossfadeSwitch = false;

  // Roadside pause-sleep transition (0 = standing/walking rear view, 1 = lying asleep on spread aba)
  private restAnimT = 0;

  // Dergâh Hücresi beeswax timer candle progress (exact 1:1 sub-second melt)
  private candleRemainingRatio = 1;

  // Weather simulation (including smooth Night/Mehtap, Winter/Snow & Real-Time Clock blends)
  private dynWeather: DynamicWeatherFactors = {
    rainIntensity: 0,
    snowIntensity: 0,
    cloudDarkness: 0,
    mistBoost: 0,
    godRayIntensity: 0,
    nightOverride: 0,
    snowCover: 0,
    realTimeBlend: 0,
    realTimeHour: 12,
  };
  private autoWeatherClock = 0;
  private autoPhaseLabel = 'Dingin Çayır';
  private lastTelemetryEmit = 0;

  // Unified panoramic horizontal camera state across ALL sitting photo venues (px relative to focal center)
  private scenePanPx = 0;
  private scenePanVelPx = 0;
  private scenePanDragging = false;
  private scenePanRecentering = false;

  // Uninterrupted infinite simulation clocks (NEVER reset/wrap!)
  private windTime = 0;
  private stridePhase = 0;
  private walkBlend = 0;
  private tesbihPhase = 0;
  private tesbihActiveBlend = 0;
  private prevTesbihPullPeak = false;
  private tesbihBeadDuration = 1.95;
  private tesbihBeadsUntilPause = 7;
  private tesbihPauseTimer = 0;
  private tesbihBeadProgress = 0;
  private tesbihBeadTarget = 0;
  private tesbihPullPulse = 0;
  private tesbihOutdoorPendulumAngle = 0;
  private tesbihOutdoorPendulumVel = 0;
  private pageTurnCooldown = 12.5;
  private pageTurnProgress = 0;
  private isTurningPage = false;
  private pageTurnSoundFired = false;
  private fireWarmBlend = 0.6;
  private fireWarmTarget = 0.9;
  private fireWarmCooldown = 7.5;
  private eatingAction: 'idle' | 'bite' | 'drink' = 'idle';
  private eatingProgress = 0;
  private eatingCooldown = 3.2;
  private worldDistance = 0; // continuously increasing forward distance in meters
  private prevSinStride = 0;
  private prevStaffAirborne = false;

  // Infinite procedural spawning cursors & RNG
  private spawnRand = createRng(842173);
  private nextEntityId = 1;
  private nextPebbleZ = 1.0;
  private nextFlowerZ = 2.4;
  private nextDetailZ = 3.6;
  private nextTreeZ = 14.0;
  private nextWaymarkZ = 24.0;
  private nextShadowBandZ = 2.0;
  private lastTreeSide: -1 | 1 = 1;
  private lastWaymarkSide: -1 | 1 = -1;
  private waymarkDeckIdx = 0;

  // Live procedural world entities (spawned ahead at horizon, culled cleanly behind camera)
  private pathPebbles: PathPebble[] = [];
  private roadsideProps: RoadsideProp[] = [];
  private trees: ParallaxTree[] = [];
  private shadowBands: MeadowCloudShadow[] = [];
  private clouds: CloudInstance[] = [];
  private birds: BirdInstance[] = [];
  private dustPuffs: DustPuff[] = [];
  private motes: SunMote[] = [];
  private rainDrops: RainDrop[] = [];
  private snowFlakes: SnowFlake[] = [];
  private spindriftWaves: SpindriftWave[] = [];
  private fireflies: FireflyInstance[] = [];
  private stars: StarPoint[] = [];
  private nextFlockTimer = 6;
  private driftingLeaf: DriftingLeaf | null = null;
  private nextLeafTimer = 7.5;

  // Living winter blizzard (tipi) gusts: 10–22s cadence, slanting flakes 35°–55° + spindrift
  private blizzardGust = 0; // live smooth 0..1 gust strength
  private blizzardGustActive = false;
  private blizzardGustAge = 0;
  private blizzardGustDur = 4.6;
  private blizzardGustPeak = 0.88;
  private nextBlizzardGustTimer = 10 + Math.random() * 12;

  // Rare dry-weather Anatolian steppe dust wisps (50–120s intervals, strictly clear/dry weather only)
  private dryDustActive = false;
  private dryDustAge = 0;
  private dryDustDur = 2.8;
  private nextDryDustTimer = 50 + Math.random() * 70;
  private dryDustWisps: DryDustWisp[] = [];

  // Rare painterly outdoor wildlife (Tavşan, Tilki, Kaplumbağa — 3 to 7 min intervals)
  private wildlife = new SteppeWildlifeSystem();

  // Cached crisp high-res tinted cloud buffers (re-tinted ONLY when sky palette shifts, never per-frame!)
  private tintedCloudCanvases: HTMLCanvasElement[] = [];
  private lastCloudTintKey = '';

  // Cached offscreen sprites (ZERO ctx.filter / ZERO per-frame shadowBlur -> guaranteed 60 FPS!)
  private vignetteCanvas: HTMLCanvasElement | null = null;
  private moonHaloSprite: HTMLCanvasElement | null = null;
  private moonDiscSprite: HTMLCanvasElement | null = null;
  private fireflySprite: HTMLCanvasElement | null = null;
  private snowFlakeSprite: HTMLCanvasElement | null = null;
  private spindriftSprite: HTMLCanvasElement | null = null;
  private dustWispSprite: HTMLCanvasElement | null = null;
  private winterSnowPattern: CanvasPattern | null = null;
  private footpathGrainPattern: CanvasPattern | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    initialState: SceneStateSnapshot,
    timingRef: { current: LiveTimerClock },
    callbacks: SceneCallbacks = {}
  ) {
    this.canvas = canvas;
    // Do NOT pass `desynchronized: true` — on Android WebView it breaks compositor frame sync
    // with overlapping fixed HUD panels and causes text/popovers to blank out.
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) {
      throw new Error('HTML5 Canvas 2D context unavailable');
    }
    this.ctx = context;
    this.assets = getProceduralAssets();
    this.timingRef = timingRef;
    this.callbacks = callbacks;

    this.totalSeconds = initialState.totalSeconds;
    this.isSleeping = initialState.isSleeping;
    this.focusStyle = initialState.focusStyle;
    this.sittingVenue = initialState.sittingVenue;
    this.cameraViewMode = initialState.cameraViewMode;
    this.activePose = initialState.activePose;
    this.prevPose = initialState.activePose;
    this.poseBlend = 1;
    this.isWalking = initialState.isWalking;
    this.isActivityRunning = initialState.isActivityRunning;
    const initView = this.resolveSceneView(
      initialState.focusStyle,
      initialState.sittingVenue,
      initialState.cameraViewMode
    );
    this.displayedView = initView;
    this.targetView = initView;
    this.sceneVeilAlpha = 0;
    this.restAnimT = initView === 'walking' && initialState.isSleeping ? 1 : 0;
    this.sunCycleEnabled = initialState.sunCycleEnabled;
    this.skyTimeMode = initialState.skyTimeMode;
    this.targetProgress = this.readLiveProgress();
    this.smoothProgress = this.targetProgress;
    this.candleRemainingRatio = Math.max(0, Math.min(1, 1 - this.targetProgress));
    this.smoothLightProgress =
      initialState.skyTimeMode === 'fixed_day'
        ? 1.0
        : initialState.skyTimeMode === 'sunset'
          ? 0.52
          : initialState.skyTimeMode === 'night'
            ? 0.08
            : Math.max(initialState.isSleeping ? 0.68 : 0, this.smoothProgress);
    this.sidebarOpen = initialState.sidebarOpen;
    this.smoothCameraBias = initialState.sidebarOpen ? 1 : 0;
    this.route = initialState.route;
    this.weather = initialState.weather;

    const nowDate = new Date();
    const initForcedNight =
      initialState.skyTimeMode === 'night' || initialState.weather === 'gece';
    const initSunset = initialState.skyTimeMode === 'sunset' && !initForcedNight;
    const initHour = initSunset
      ? 18.6
      : nowDate.getHours() + nowDate.getMinutes() / 60 + nowDate.getSeconds() / 3600;
    this.dynWeather.realTimeHour = initHour;
    this.dynWeather.realTimeBlend = initForcedNight
      ? 0
      : initialState.skyTimeMode === 'real_time' || initSunset
        ? 1
        : 0;
    this.dynWeather.nightOverride = initForcedNight ? 1 : 0;
    this.dynWeather.snowCover = 0;
    this.dynWeather.snowIntensity = 0;

    // Allocate crisp high-res cloud tint cache buffers once
    this.tintedCloudCanvases = this.assets.cloudSprites.map((sprite) => {
      const c = document.createElement('canvas');
      c.width = sprite.width;
      c.height = sprite.height;
      return c;
    });

    this.buildAtmosphericSprites();
    this.initEntities();
    this.resize();
  }

  /** Pre-renders Moon halo, Moon disc, firefly glow, soft snowflake, and seamless winter snow tile ONCE */
  private buildAtmosphericSprites(): void {
    // 1. Offscreen 256x256 Atmospheric Moon Halo Sprite (zero shadowBlur!)
    {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const gctx = c.getContext('2d');
      if (gctx) {
        const grad = gctx.createRadialGradient(128, 128, 10, 128, 128, 128);
        grad.addColorStop(0.0, 'rgba(232, 242, 255, 0.56)');
        grad.addColorStop(0.18, 'rgba(186, 212, 248, 0.30)');
        grad.addColorStop(0.45, 'rgba(116, 152, 212, 0.12)');
        grad.addColorStop(0.75, 'rgba(66, 98, 158, 0.038)');
        grad.addColorStop(1.0, 'rgba(40, 64, 112, 0)');
        gctx.fillStyle = grad;
        gctx.fillRect(0, 0, 256, 256);
      }
      this.moonHaloSprite = c;
    }

    // 2. Offscreen 128x128 Realistic Pearl-Ivory Moon Disc with subtle lunar maria shading
    {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const gctx = c.getContext('2d');
      if (gctx) {
        const cx = 64;
        const cy = 64;
        const r = 56;

        gctx.save();
        gctx.beginPath();
        gctx.arc(cx, cy, r, 0, Math.PI * 2);
        gctx.clip();

        // Pearl-ivory lunar body with subtle limb darkening
        const bodyGrad = gctx.createRadialGradient(cx - 14, cy - 16, 4, cx, cy, r * 1.06);
        bodyGrad.addColorStop(0.0, 'rgb(252, 252, 245)');
        bodyGrad.addColorStop(0.55, 'rgb(232, 237, 244)');
        bodyGrad.addColorStop(0.86, 'rgb(198, 210, 226)');
        bodyGrad.addColorStop(1.0, 'rgb(154, 172, 198)');
        gctx.fillStyle = bodyGrad;
        gctx.fillRect(0, 0, 128, 128);

        // Delicate soft lunar maria patches (authentic natural moon texture)
        const maria = [
          { x: -16, y: -12, rx: 18, ry: 13, rot: -0.35, a: 0.14 },
          { x: 10, y: -18, rx: 15, ry: 11, rot: 0.28, a: 0.12 },
          { x: -8, y: 12, rx: 20, ry: 12, rot: 0.15, a: 0.11 },
          { x: 18, y: 8, rx: 13, ry: 10, rot: -0.2, a: 0.13 },
          { x: -24, y: 6, rx: 10, ry: 8, rot: 0.4, a: 0.1 },
          { x: 4, y: 24, rx: 14, ry: 8, rot: -0.1, a: 0.09 },
        ];
        for (const m of maria) {
          gctx.save();
          gctx.translate(cx + m.x, cy + m.y);
          gctx.rotate(m.rot);
          gctx.fillStyle = `rgba(116, 134, 162, ${m.a})`;
          gctx.beginPath();
          gctx.ellipse(0, 0, m.rx, m.ry, 0, 0, Math.PI * 2);
          gctx.fill();
          gctx.restore();
        }

        // Subtle luminous crescent rim glow on upper-left limb
        gctx.strokeStyle = 'rgba(255, 255, 250, 0.45)';
        gctx.lineWidth = 2.2;
        gctx.beginPath();
        gctx.arc(cx, cy, r - 1.2, Math.PI * 0.82, Math.PI * 1.86);
        gctx.stroke();

        gctx.restore();
      }
      this.moonDiscSprite = c;
    }

    // 3. Offscreen 32x32 Warm Chartreuse-Amber Firefly Glow Sprite
    {
      const c = document.createElement('canvas');
      c.width = 32;
      c.height = 32;
      const gctx = c.getContext('2d');
      if (gctx) {
        const grad = gctx.createRadialGradient(16, 16, 0.5, 16, 16, 16);
        grad.addColorStop(0.0, 'rgba(252, 255, 212, 0.96)');
        grad.addColorStop(0.22, 'rgba(218, 242, 126, 0.58)');
        grad.addColorStop(0.55, 'rgba(168, 212, 74, 0.18)');
        grad.addColorStop(1.0, 'rgba(138, 184, 52, 0)');
        gctx.fillStyle = grad;
        gctx.fillRect(0, 0, 32, 32);
      }
      this.fireflySprite = c;
    }

    // 4. Offscreen 24x24 Soft Crisp Snowflake Sprite
    {
      const c = document.createElement('canvas');
      c.width = 24;
      c.height = 24;
      const gctx = c.getContext('2d');
      if (gctx) {
        const grad = gctx.createRadialGradient(12, 12, 1, 12, 12, 12);
        grad.addColorStop(0.0, 'rgba(252, 254, 255, 0.96)');
        grad.addColorStop(0.42, 'rgba(232, 242, 254, 0.72)');
        grad.addColorStop(0.76, 'rgba(202, 220, 244, 0.20)');
        grad.addColorStop(1.0, 'rgba(190, 210, 238, 0)');
        gctx.fillStyle = grad;
        gctx.fillRect(0, 0, 24, 24);
      }
      this.snowFlakeSprite = c;
    }

    // 5. Offscreen 256x256 Seamless Winter Snow Drift & Frost Texture Tile
    {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const gctx = c.getContext('2d');
      if (gctx) {
        const r = createRng(99317);
        // Subtle wind-swept horizontal snow ripples
        for (let i = 0; i < 24; i++) {
          const y = r() * 256;
          const x = r() * 256;
          const rx = 28 + r() * 54;
          const ry = 4 + r() * 9;
          gctx.fillStyle = r() > 0.45 ? 'rgba(255, 255, 255, 0.14)' : 'rgba(142, 168, 202, 0.10)';
          gctx.beginPath();
          gctx.ellipse(x, y, rx, ry, -0.05, 0, Math.PI * 2);
          gctx.fill();
        }
        // Fine crystalline snow micro-glints
        for (let i = 0; i < 140; i++) {
          const x = r() * 256;
          const y = r() * 256;
          const sz = 0.8 + r() * 1.4;
          gctx.fillStyle = r() > 0.35 ? 'rgba(255, 255, 255, 0.26)' : 'rgba(166, 192, 224, 0.18)';
          gctx.fillRect(x, y, sz, sz);
        }
        this.winterSnowPattern = this.ctx.createPattern(c, 'repeat');
      }
    }

    // 6. Offscreen 192x192 Seamless Organic Dirt Footpath Soil & Grit Texture Tile (ZERO per-frame cost!)
    {
      const c = document.createElement('canvas');
      c.width = 192;
      c.height = 192;
      const gctx = c.getContext('2d');
      if (gctx) {
        const r = createRng(48129);
        for (let i = 0; i < 42; i++) {
          const x = r() * 192;
          const y = r() * 192;
          const rx = 6 + r() * 16;
          const ry = 2.5 + r() * 6;
          gctx.fillStyle =
            r() > 0.5 ? 'rgba(235, 212, 174, 0.14)' : 'rgba(62, 46, 28, 0.15)';
          gctx.beginPath();
          gctx.ellipse(x, y, rx, ry, (r() - 0.5) * 0.4, 0, Math.PI * 2);
          gctx.fill();
        }
        for (let i = 0; i < 240; i++) {
          const x = r() * 192;
          const y = r() * 192;
          const sz = 0.8 + r() * 1.5;
          gctx.fillStyle =
            r() > 0.48 ? 'rgba(248, 228, 192, 0.16)' : 'rgba(42, 30, 18, 0.18)';
          gctx.fillRect(x, y, sz, sz);
        }
        this.footpathGrainPattern = this.ctx.createPattern(c, 'repeat');
      }
    }

    // 7. Offscreen 128x32 Soft Elongated Spindrift Snow-Dust Wave Sprite (zero blur!)
    {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 32;
      const gctx = c.getContext('2d');
      if (gctx) {
        gctx.save();
        gctx.scale(1, 0.25);
        const grad = gctx.createRadialGradient(64, 64, 6, 64, 64, 62);
        grad.addColorStop(0.0, 'rgba(246, 250, 255, 0.56)');
        grad.addColorStop(0.38, 'rgba(232, 240, 252, 0.30)');
        grad.addColorStop(0.72, 'rgba(216, 228, 246, 0.09)');
        grad.addColorStop(1.0, 'rgba(210, 224, 244, 0)');
        gctx.fillStyle = grad;
        gctx.fillRect(0, 0, 128, 128);
        gctx.restore();
      }
      this.spindriftSprite = c;
    }

    // 8. Offscreen 128x48 Soft Translucent Earth-Dust Wisp Sprite (zero blur!)
    {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 48;
      const gctx = c.getContext('2d');
      if (gctx) {
        gctx.save();
        gctx.scale(1, 0.375);
        const grad = gctx.createRadialGradient(64, 64, 4, 64, 64, 62);
        grad.addColorStop(0.0, 'rgba(214, 192, 156, 0.44)');
        grad.addColorStop(0.42, 'rgba(198, 174, 138, 0.22)');
        grad.addColorStop(0.76, 'rgba(182, 158, 124, 0.06)');
        grad.addColorStop(1.0, 'rgba(176, 152, 118, 0)');
        gctx.fillStyle = grad;
        gctx.fillRect(0, 0, 128, 128);
        gctx.restore();
      }
      this.dustWispSprite = c;
    }
  }

  private readLiveProgress(): number {
    const t = this.timingRef.current;
    if (t.isRunning && t.targetEndTimeMs !== null && t.totalSeconds > 0) {
      const remainingSec = Math.max(0, (t.targetEndTimeMs - Date.now()) / 1000);
      return Math.max(0, Math.min(1, (t.totalSeconds - remainingSec) / t.totalSeconds));
    }
    return Math.max(0, Math.min(1, t.staticProgress));
  }

  /**
   * Continuous, non-repeating gentle lateral footpath curve in world space.
   * Uses incommensurate irrational-ratio frequencies so the country trail never loops.
   */
  private getPathCenterOffset(wz: number): number {
    return (
      Math.sin(wz * 0.041) * 1.35 +
      Math.sin(wz * 0.0173 + 1.15) * 0.85 +
      Math.cos(wz * 0.0097 - 0.6) * 0.45
    );
  }

  private pickTreeSpecies(): TreeSpecies {
    const r = this.spawnRand();
    if (r < 0.38) return 'oak';
    if (r < 0.64) return 'cypress';
    if (r < 0.84) return 'willow';
    return 'poplar';
  }

  private pickWildflowerKind(): RoadsidePropKind {
    const r = this.spawnRand();
    if (r < 0.42) return 'wildflower_daisy';
    if (r < 0.72) return 'wildflower_poppy';
    return 'wildflower_yellow';
  }

  private pickDetailKind(): RoadsidePropKind {
    const r = this.spawnRand();
    if (r < 0.42) return 'tall_grass_wheat';
    if (r < 0.74) return 'mossy_rock';
    return 'meadow_shrub';
  }

  private pickWaymarkKind(): RoadsidePropKind {
    // Cycle varied Anatolian waymarks with slight organic shuffle so user sees rich variety
    const kinds: RoadsidePropKind[] = ['stone_fountain', 'wooden_fence', 'stone_wall', 'milestone'];
    const kind = kinds[this.waymarkDeckIdx % kinds.length];
    this.waymarkDeckIdx += 1 + (this.spawnRand() > 0.72 ? 1 : 0);
    return kind;
  }

  private initEntities(): void {
    const rand = createRng(77123);

    this.stars = [];
    for (let i = 0; i < 96; i++) {
      const brightTier = rand();
      this.stars.push({
        x: rand(),
        y: Math.pow(rand(), 1.18) * 0.84,
        r: brightTier > 0.86 ? 1.25 + rand() * 0.75 : 0.45 + rand() * 0.8,
        brightness: brightTier > 0.86 ? 0.86 + rand() * 0.14 : 0.36 + rand() * 0.48,
        twinklePhase: rand() * Math.PI * 2,
        twinkleSpeed: 0.9 + rand() * 1.9,
        warmTint: rand(),
      });
    }

    // Majestic high-res cumulus clouds across sky with non-commensurate speeds
    this.clouds = [
      { x: 0.14, y: 0.5, scaleX: 0.54, scaleY: 0.5, speed: 0.0021, opacity: 0.96, spriteIdx: 0 },
      { x: 0.53, y: 0.42, scaleX: 0.64, scaleY: 0.62, speed: 0.00163, opacity: 0.98, spriteIdx: 1 },
      { x: 0.87, y: 0.54, scaleX: 0.52, scaleY: 0.48, speed: 0.00247, opacity: 0.94, spriteIdx: 2 },
      { x: 0.34, y: 0.62, scaleX: 0.48, scaleY: 0.4, speed: 0.00291, opacity: 0.88, spriteIdx: 3 },
      { x: -0.14, y: 0.58, scaleX: 0.46, scaleY: 0.38, speed: 0.00193, opacity: 0.86, spriteIdx: 0 },
    ];

    this.motes = [];
    for (let i = 0; i < 28; i++) {
      this.motes.push({
        x: rand(),
        y: 0.18 + rand() * 0.76,
        vx: 0.005 + rand() * 0.011,
        vy: -0.0025 + (rand() - 0.5) * 0.006,
        size: 1.0 + rand() * 1.4,
        phase: rand() * Math.PI * 2,
        depth: 0.4 + rand() * 0.6,
      });
    }

    this.rainDrops = [];
    for (let i = 0; i < 150; i++) {
      const depth = 0.4 + rand() * 0.6;
      this.rainDrops.push({
        x: rand(),
        y: rand(),
        len: (14 + rand() * 24) * depth,
        speed: (0.8 + rand() * 0.55) * (0.7 + depth * 0.5),
        alpha: (0.1 + rand() * 0.18) * depth,
        depth,
      });
    }

    // Two-depth-layer natural snowfall (layer 0: 62 small soft far flakes, layer 1: 46 crisp near flakes)
    this.snowFlakes = [];
    for (let i = 0; i < 108; i++) {
      const layer: 0 | 1 = i < 62 ? 0 : 1;
      this.snowFlakes.push({
        x: rand(),
        y: rand(),
        r: layer === 0 ? 1.3 + rand() * 1.4 : 2.5 + rand() * 2.3,
        speedY: layer === 0 ? 0.048 + rand() * 0.036 : 0.095 + rand() * 0.055,
        swayAmp: layer === 0 ? 0.012 + rand() * 0.014 : 0.022 + rand() * 0.022,
        swayFreq: 0.75 + rand() * 1.15,
        swayPhase: rand() * Math.PI * 2,
        alpha: layer === 0 ? 0.36 + rand() * 0.28 : 0.68 + rand() * 0.28,
        layer,
      });
    }

    // Ground-hugging winter spindrift waves (skimming across snow-covered ridges & footpath)
    this.spindriftWaves = [];
    for (let i = 0; i < 14; i++) {
      this.spindriftWaves.push({
        x: rand(),
        yFrac: 0.06 + Math.pow(rand(), 1.15) * 0.84,
        lenFrac: 0.16 + rand() * 0.26,
        hPx: 14 + rand() * 24,
        speed: 0.11 + rand() * 0.14,
        alpha: 0.14 + rand() * 0.18,
        phase: rand() * Math.PI * 2,
      });
    }

    // 5 rare serene meadow fireflies for non-winter nights
    this.fireflies = [
      { x: 0.22, y: 0.66, baseX: 0.22, baseY: 0.66, driftSpeedX: 0.24, driftSpeedY: 0.31, phase: 0.4, pulseFreq: 0.52, pulsePhase: 0.2, size: 11 },
      { x: 0.74, y: 0.63, baseX: 0.74, baseY: 0.63, driftSpeedX: 0.19, driftSpeedY: 0.27, phase: 1.9, pulseFreq: 0.44, pulsePhase: 2.1, size: 12 },
      { x: 0.38, y: 0.76, baseX: 0.38, baseY: 0.76, driftSpeedX: 0.28, driftSpeedY: 0.22, phase: 3.1, pulseFreq: 0.58, pulsePhase: 4.0, size: 10 },
      { x: 0.62, y: 0.72, baseX: 0.62, baseY: 0.72, driftSpeedX: 0.21, driftSpeedY: 0.33, phase: 4.7, pulseFreq: 0.47, pulsePhase: 1.1, size: 11 },
      { x: 0.85, y: 0.78, baseX: 0.85, baseY: 0.78, driftSpeedX: 0.26, driftSpeedY: 0.25, phase: 5.8, pulseFreq: 0.5, pulsePhase: 3.5, size: 10 },
    ];

    // Pre-populate the entire visible depth ahead so the opening frame looks lush, alive, and natural
    this.ensureProceduralWorldPopulated(0);
    this.spawnBirdFlock(true);
  }

  /**
   * Infinite procedural forward spawner + behind-camera garbage collector.
   * Ensures new wildflowers, mossy rocks, tall seed grass, rare Anatolian waymarks,
   * path gravel, cloud shadows, and sparse varied trees continuously emerge at the horizon
   * and cleanly disappear from memory after passing behind the viewer.
   */
  private ensureProceduralWorldPopulated(dergahApproach: number): void {
    const wd = this.worldDistance;

    // 1. Footpath gravel / pebble micro-grains (0.5m -> 26m ahead) for crisp 1:1 ground velocity
    const pebbleHorizon = wd + 26;
    while (this.nextPebbleZ < pebbleHorizon) {
      this.pathPebbles.push({
        xFrac: (this.spawnRand() - 0.5) * 1.72,
        worldZ: this.nextPebbleZ,
        rx: 0.03 + this.spawnRand() * 0.048,
        ry: 0.014 + this.spawnRand() * 0.022,
        tone: this.spawnRand(),
      });
      this.nextPebbleZ += 0.36 + this.spawnRand() * 0.52;
    }

    // 2. Wildflower clusters (daisies, red poppies, yellow meadow flowers) along path verges & slopes
    const flowerHorizon = wd + 34;
    while (this.nextFlowerZ < flowerHorizon) {
      const side: -1 | 1 = this.spawnRand() > 0.5 ? 1 : -1;
      const distFromPath = 1.65 + Math.pow(this.spawnRand(), 1.3) * 8.2;
      this.roadsideProps.push({
        id: this.nextEntityId++,
        kind: this.pickWildflowerKind(),
        x: side * distFromPath,
        worldZ: this.nextFlowerZ,
        scale: 0.8 + this.spawnRand() * 0.45,
        seed: Math.floor(this.spawnRand() * 999999),
        phase: this.spawnRand() * Math.PI * 2,
        flip: this.spawnRand() > 0.5 ? 1 : -1,
      });
      this.nextFlowerZ += 1.6 + this.spawnRand() * 2.5;
    }

    // 3. Natural meadow ground details (mossy rocks, wind-bent wheat/seed grass, low shrubs)
    const detailHorizon = wd + 34;
    while (this.nextDetailZ < detailHorizon) {
      const side: -1 | 1 = this.spawnRand() > 0.5 ? 1 : -1;
      const kind = this.pickDetailKind();
      const minDist = kind === 'mossy_rock' ? 2.1 : 1.75;
      const distFromPath = minDist + Math.pow(this.spawnRand(), 1.15) * 9.5;
      this.roadsideProps.push({
        id: this.nextEntityId++,
        kind,
        x: side * distFromPath,
        worldZ: this.nextDetailZ,
        scale: 0.78 + this.spawnRand() * 0.52,
        seed: Math.floor(this.spawnRand() * 999999),
        phase: this.spawnRand() * Math.PI * 2,
        flip: this.spawnRand() > 0.5 ? 1 : -1,
      });
      this.nextDetailZ += 2.3 + this.spawnRand() * 3.1;
    }

    // 4. Rare Anatolian / Steppe Waymarks (old stone fountain, weathered wooden fence, low stone wall, milestone)
    const waymarkHorizon = wd + 50;
    while (this.nextWaymarkZ < waymarkHorizon) {
      // Keep the final approach right before the dergâh entrance uncluttered
      if (dergahApproach < 0.45) {
        this.lastWaymarkSide = this.lastWaymarkSide === 1 ? -1 : 1;
        const kind = this.pickWaymarkKind();
        const distFromPath =
          kind === 'milestone'
            ? 2.25 + this.spawnRand() * 0.9
            : kind === 'stone_fountain'
              ? 3.8 + this.spawnRand() * 2.1
              : 3.1 + this.spawnRand() * 2.6;
        this.roadsideProps.push({
          id: this.nextEntityId++,
          kind,
          x: this.lastWaymarkSide * distFromPath,
          worldZ: this.nextWaymarkZ,
          scale: 0.92 + this.spawnRand() * 0.24,
          seed: Math.floor(this.spawnRand() * 999999),
          phase: this.spawnRand() * Math.PI * 2,
          flip: this.lastWaymarkSide === 1 ? -1 : 1, // orient fountain/fence organically toward trail
        });
      }
      this.nextWaymarkZ += 26 + this.spawnRand() * 19;
    }

    // 5. Sparse solitary varied trees (oak, cypress, weeping willow, poplar) on wide open hill flanks
    const treeHorizon = wd + 58;
    while (this.nextTreeZ < treeHorizon) {
      this.lastTreeSide = this.lastTreeSide === 1 ? -1 : 1;
      const minLat = dergahApproach > 0.15 ? 11.2 : 8.2;
      const lat = minLat + this.spawnRand() * 9.5;
      this.trees.push({
        id: this.nextEntityId++,
        x: this.lastTreeSide * lat,
        worldZ: this.nextTreeZ,
        species: this.pickTreeSpecies(),
        heightScale: 0.88 + this.spawnRand() * 0.36,
        canopySeed: Math.floor(this.spawnRand() * 999999),
        lean: (this.spawnRand() - 0.5) * 0.16,
        swayPhase: this.spawnRand() * Math.PI * 2,
      });
      this.nextTreeZ += 17 + this.spawnRand() * 14;
    }

    // 6. Infinite non-repeating cloud shadows & sunlit bands gliding across the rolling green pasture
    const shadowHorizon = wd + 38;
    while (this.nextShadowBandZ < shadowHorizon) {
      this.shadowBands.push({
        worldZ: this.nextShadowBandZ,
        lateralOffset: (this.spawnRand() - 0.5) * 0.65,
        widthFrac: 0.45 + this.spawnRand() * 0.38,
        depthSpan: 3.4 + this.spawnRand() * 3.8,
        strength: 0.72 + this.spawnRand() * 0.45,
        isSunlit: this.spawnRand() > 0.48,
      });
      this.nextShadowBandZ += 4.2 + this.spawnRand() * 4.4;
    }

    // Clean up entities that have passed cleanly behind the camera
    const cullZ = wd + 0.45;
    if (this.pathPebbles.length > 0 && this.pathPebbles[0].worldZ < cullZ) {
      this.pathPebbles = this.pathPebbles.filter((p) => p.worldZ >= cullZ);
    }
    if (this.roadsideProps.length > 0) {
      this.roadsideProps = this.roadsideProps.filter((p) => p.worldZ >= cullZ);
    }
    if (this.trees.length > 0 && this.trees[0].worldZ < cullZ) {
      this.trees = this.trees.filter((t) => t.worldZ >= cullZ);
    }
    if (this.shadowBands.length > 0 && this.shadowBands[0].worldZ < wd - 3.0) {
      this.shadowBands = this.shadowBands.filter((s) => s.worldZ >= wd - 3.0);
    }
  }

  private spawnBirdFlock(initial = false): void {
    const count = 3 + Math.floor(Math.random() * 4);
    const goRight = Math.random() > 0.35;
    const startX = initial ? 0.22 + Math.random() * 0.48 : goRight ? -0.1 : 1.1;
    const baseY = 0.16 + Math.random() * 0.24;
    const baseSpeed = (0.012 + Math.random() * 0.009) * (goRight ? 1 : -1);

    for (let i = 0; i < count; i++) {
      const rank = i - Math.floor(count / 2);
      this.birds.push({
        x: startX - (goRight ? 1 : -1) * (Math.abs(rank) * 0.025 + Math.random() * 0.018),
        y: baseY + rank * 0.013 + (Math.random() - 0.5) * 0.016,
        vx: baseSpeed * (0.93 + Math.random() * 0.14),
        vy: (Math.random() - 0.5) * 0.002,
        scale: 0.58 + Math.random() * 0.5,
        wingPhase: Math.random() * Math.PI * 2,
        wingSpeed: 3.9 + Math.random() * 1.4,
        glideTimer: Math.random() * 4,
        alpha: 0.26 + Math.random() * 0.24,
      });
    }
  }

  public updateState(next: SceneStateSnapshot): void {
    const liveP = this.readLiveProgress();
    if (!next.isSleeping && liveP < 0.01 && this.targetProgress > 0.05) {
      this.autoWeatherClock = 0;
    }
    const prevView = this.targetView;
    this.totalSeconds = next.totalSeconds;
    this.isSleeping = next.isSleeping;
    this.focusStyle = next.focusStyle;
    this.sittingVenue = next.sittingVenue;
    this.cameraViewMode = next.cameraViewMode;
    this.targetView = this.resolveSceneView(
      next.focusStyle,
      next.sittingVenue,
      next.cameraViewMode
    );

    if (this.activePose !== next.activePose) {
      this.prevPose = this.activePose;
      this.activePose = next.activePose;
      // Smooth cross-pose blend (including serene sit <-> lie-down nap!) inside the same sanctuary venue
      const isWalkingView = this.displayedView === 'walking';
      this.poseBlend = this.displayedView === this.targetView && !isWalkingView ? 0 : 1;
      this.pageTurnProgress = 0;
      this.isTurningPage = false;
      this.pageTurnSoundFired = false;
      this.pageTurnCooldown = 12.0 + Math.random() * 7.5;
      this.eatingAction = 'idle';
      this.eatingProgress = 0;
      this.eatingCooldown = 2.6 + Math.random() * 2.8;
    }
    this.isWalking = next.isWalking;
    this.isActivityRunning = next.isActivityRunning;
    this.sunCycleEnabled = next.sunCycleEnabled;
    this.skyTimeMode = next.skyTimeMode;
    this.sidebarOpen = next.sidebarOpen;
    this.route = next.route;
    this.weather = next.weather;
  }

  private isPanEnabledForActiveView(): boolean {
    if (this.displayedView === 'walking' || this.isSleeping) return false;
    // Dergâh 1. Şahıs keeps panoramic look active on BOTH desktop PC and mobile/APK
    if (this.displayedView === 'dergah_first_person') return true;
    // All other venues (Çöl, Mağara, Ağaç Gölgesi, Dergâh 3P) pan ONLY on Android APK / narrow touch mobile
    return isMobileOrNativePlatform();
  }

  private getActivePanLimits(): PanoramicPanLimits {
    if (!this.isPanEnabledForActiveView()) {
      return {
        minPanPx: 0,
        maxPanPx: 0,
        spanPx: 0,
        baseOffsetX: 0,
        renderWidth: this.width,
        renderHeight: this.height,
      };
    }

    const urls = getSceneViewImageUrls(this.displayedView);
    const bgImg = urls.length > 0 ? getCachedImage(urls[0]) : null;
    const natW = bgImg?.naturalWidth || 16;
    const natH = bgImg?.naturalHeight || 9;
    const focal = resolveVenueFocalPoint(this.displayedView, this.width, this.height, natW, natH);
    const overscan =
      this.displayedView === 'dergah_first_person' ? DERGAH_1P_PAN_OVERSCAN : 1;

    return computePanoramicPanLimits(
      this.width,
      this.height,
      natW,
      natH,
      focal.focalX,
      focal.focalY,
      overscan
    );
  }

  public canPanScene(): boolean {
    if (!this.isPanEnabledForActiveView()) return false;
    return this.getActivePanLimits().spanPx > 2;
  }

  public beginScenePan(): void {
    if (!this.isPanEnabledForActiveView()) return;
    this.scenePanDragging = true;
    this.scenePanRecentering = false;
    this.scenePanVelPx = 0;
  }

  public panSceneByPixels(dx: number, dy: number, dtSec = 0.016): void {
    if (!this.isPanEnabledForActiveView()) return;
    const limits = this.getActivePanLimits();
    if (limits.spanPx <= 1) {
      if (this.displayedView === 'dergah_first_person') {
        this.firstPersonRahle.panByPixels(dx, dy, this.width, this.height);
      }
      return;
    }

    const edgeMargin = 42;
    let effDx = dx;
    if (effDx > 0 && this.scenePanPx > limits.maxPanPx - edgeMargin) {
      const remain = Math.max(0, limits.maxPanPx - this.scenePanPx);
      effDx *= 0.25 + 0.75 * (remain / edgeMargin);
    } else if (effDx < 0 && this.scenePanPx < limits.minPanPx + edgeMargin) {
      const remain = Math.max(0, this.scenePanPx - limits.minPanPx);
      effDx *= 0.25 + 0.75 * (remain / edgeMargin);
    }

    const nextPan = Math.max(limits.minPanPx, Math.min(limits.maxPanPx, this.scenePanPx + effDx));
    const appliedDx = nextPan - this.scenePanPx;
    this.scenePanPx = nextPan;

    const safeDt = Math.max(0.004, Math.min(0.05, dtSec));
    const instVel = Math.max(-2400, Math.min(2400, appliedDx / safeDt));
    this.scenePanVelPx = this.scenePanVelPx * 0.42 + instVel * 0.58;
  }

  public endScenePan(staleMs = 0): void {
    this.scenePanDragging = false;
    if (staleMs > 95) {
      this.scenePanVelPx = 0;
    } else {
      this.scenePanVelPx = Math.max(-2200, Math.min(2200, this.scenePanVelPx));
    }
  }

  public resetScenePan(): void {
    this.scenePanDragging = false;
    this.scenePanVelPx = 0;
    this.scenePanRecentering = true;
    this.firstPersonRahle.resetView();
  }

  public panFirstPerson(dx: number, dy: number): void {
    this.panSceneByPixels(dx, dy);
  }

  public resetFirstPersonView(): void {
    this.resetScenePan();
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(1, rect.width || window.innerWidth);
    const cssH = Math.max(1, rect.height || window.innerHeight);

    const maxDpr = isMobileOrNativePlatform() ? 1.5 : 2;
    this.dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.width = cssW;
    this.height = cssH;

    const targetW = Math.round(cssW * this.dpr);
    const targetH = Math.round(cssH * this.dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.rebuildVignetteCache();
    }
  }

  /** Pre-renders the subtle optical cinema vignette once on resize -> zero per-frame vignette gradient cost */
  private rebuildVignetteCache(): void {
    const vw = 256;
    const vh = 256;
    const c = document.createElement('canvas');
    c.width = vw;
    c.height = vh;
    const gctx = c.getContext('2d');
    if (!gctx) return;

    const grad = gctx.createRadialGradient(vw * 0.5, vh * 0.47, vw * 0.36, vw * 0.5, vh * 0.47, vw * 0.74);
    grad.addColorStop(0, 'rgba(6, 9, 8, 0)');
    grad.addColorStop(0.68, 'rgba(6, 9, 8, 0.035)');
    grad.addColorStop(0.88, 'rgba(5, 8, 6, 0.145)');
    grad.addColorStop(1, 'rgba(4, 6, 5, 0.26)');
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, vw, vh);
    this.vignetteCanvas = c;
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      // Clamp dt to 0.05s to eliminate any jumps after tab switch or pause
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTimestamp) / 1000));
      this.lastTimestamp = now;
      this.step(dt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private computeTargetWeather(): DynamicWeatherFactors {
    const nowDate = new Date();
    const isForcedNight = this.skyTimeMode === 'night' || this.weather === 'gece';
    const isSunset = this.skyTimeMode === 'sunset' && !isForcedNight;
    const realTimeHour = isSunset
      ? 18.6
      : nowDate.getHours() + nowDate.getMinutes() / 60 + nowDate.getSeconds() / 3600;
    const realTimeBlend = isForcedNight
      ? 0
      : this.skyTimeMode === 'real_time' || isSunset
        ? 1
        : 0;
    const nightOverride = isForcedNight ? 1 : 0;

    if (this.weather === 'gece') {
      this.autoPhaseLabel = 'Gece · Mehtap';
      return {
        rainIntensity: 0,
        snowIntensity: 0,
        cloudDarkness: 0.08,
        mistBoost: 0.18,
        godRayIntensity: 0,
        nightOverride: 1,
        snowCover: 0,
        realTimeBlend: 0,
        realTimeHour,
      };
    }

    if (this.weather === 'acik') {
      this.autoPhaseLabel = isForcedNight ? 'Gece · Açık' : isSunset ? 'Gün Batımı' : 'Açık Gökyüzü';
      // Gentle translucent golden-hour / real-time sunbeams when sun is at a warm diagonal angle
      const realGolden = isForcedNight
        ? 0
        : realTimeBlend > 0.5
          ? (realTimeHour >= 5.5 && realTimeHour <= 9.2) ||
            (realTimeHour >= 15.6 && realTimeHour <= 19.6)
            ? 0.42
            : 0.24
          : 0.34 * smoothstep(0.12, 0.68, this.smoothLightProgress);
      return {
        rainIntensity: 0,
        snowIntensity: 0,
        cloudDarkness: isForcedNight ? 0.08 : 0,
        mistBoost: isForcedNight ? 0.16 : 0,
        godRayIntensity: realGolden,
        nightOverride,
        snowCover: 0,
        realTimeBlend,
        realTimeHour,
      };
    }

    if (this.weather === 'sis') {
      this.autoPhaseLabel = 'Sabah Sisi';
      return {
        rainIntensity: 0,
        snowIntensity: 0,
        cloudDarkness: 0.12,
        mistBoost: 0.85,
        godRayIntensity: isForcedNight
          ? 0
          : 0.52 * smoothstep(0.2, 0.7, this.smoothLightProgress),
        nightOverride,
        snowCover: 0,
        realTimeBlend,
        realTimeHour,
      };
    }

    if (this.weather === 'yagmur') {
      this.autoPhaseLabel = 'Hafif Yağmur';
      return {
        rainIntensity: 0.76,
        snowIntensity: 0,
        cloudDarkness: 0.72,
        mistBoost: 0.66,
        godRayIntensity: isForcedNight ? 0 : 0.08,
        nightOverride,
        snowCover: 0,
        realTimeBlend,
        realTimeHour,
      };
    }

    // 'otomatik' — Continuous serene weather cycle
    let cyclePhase = 0;
    if (this.totalSeconds <= 60) {
      cyclePhase = this.smoothProgress;
    } else {
      const cycleDuration = 510;
      cyclePhase = (this.autoWeatherClock % cycleDuration) / cycleDuration;
      if (this.smoothProgress > 0.78) {
        cyclePhase = 0.66 + ((this.smoothProgress - 0.78) / 0.22) * 0.26;
      }
    }

    const gather = smoothstep(0.22, 0.34, cyclePhase) * (1 - smoothstep(0.56, 0.74, cyclePhase));
    const rain = smoothstep(0.3, 0.4, cyclePhase) * (1 - smoothstep(0.52, 0.64, cyclePhase));
    const clearingRays =
      smoothstep(0.54, 0.66, cyclePhase) * (1 - smoothstep(0.84, 0.96, cyclePhase));

    if (rain > 0.22) {
      this.autoPhaseLabel = 'İnce Yağmur';
    } else if (gather > 0.25 && cyclePhase < 0.45) {
      this.autoPhaseLabel = 'Bulutlar Toplanıyor';
    } else if (clearingRays > 0.22) {
      this.autoPhaseLabel = 'Bulutlar Aralanıyor';
    } else {
      this.autoPhaseLabel = 'Dingin Çayır';
    }

    return {
      rainIntensity: rain * 0.76,
      snowIntensity: 0,
      cloudDarkness: gather * 0.7,
      mistBoost: 0.18 + rain * 0.58 + clearingRays * 0.3,
      godRayIntensity: isForcedNight
        ? 0
        : (0.15 + clearingRays * 0.8) * smoothstep(0.18, 0.55, this.smoothLightProgress),
      nightOverride,
      snowCover: 0,
      realTimeBlend,
      realTimeHour,
    };
  }

  private getWindStrength(): number {
    const gust = 0.14 * Math.sin(this.windTime * 0.31) + 0.08 * Math.cos(this.windTime * 0.73);
    const base =
      this.weather === 'acik'
        ? 0.72
        : this.weather === 'gece'
          ? 0.62
          : this.weather === 'sis'
            ? 0.78
            : 0.88;
    const dustGust = this.dryDustActive
      ? Math.sin(Math.min(1, this.dryDustAge / Math.max(0.1, this.dryDustDur)) * Math.PI) * 0.32
      : 0;
    return Math.max(
      0.48,
      base +
        this.dynWeather.rainIntensity * 0.9 +
        this.dynWeather.snowIntensity * 0.42 +
        this.blizzardGust * 0.68 +
        dustGust +
        gust
    );
  }

  private emitDustPuff(x: number, y: number, intensity: number): void {
    // Only kick up subtle dry earth dust when it is neither raining nor snowing
    if (this.dynWeather.rainIntensity >= 0.14 || this.dynWeather.snowIntensity >= 0.14) return;
    const dryness = Math.max(0.4, 1 - this.dynWeather.rainIntensity * 3.5);
    const count = Math.max(2, Math.round((2 + intensity * 2) * dryness));
    const wind = this.getWindStrength();
    for (let i = 0; i < count; i++) {
      this.dustPuffs.push({
        x: x + (Math.random() - 0.5) * 8,
        y: y + (Math.random() - 0.5) * 2.5,
        vx: (6 + Math.random() * 12) * wind + (Math.random() - 0.5) * 8,
        vy: -(5 + Math.random() * 10),
        radius: 1.8 + Math.random() * 2.2,
        maxRadius: 8 + Math.random() * 7.5 * intensity,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.18, // crisp subtle ~0.5s dispersal
        alpha: (0.14 + Math.random() * 0.1) * dryness,
      });
    }
  }

  private step(dt: number): void {
    this.windTime += dt;
    if (this.isWalking) {
      this.autoWeatherClock += dt;
    }

    // Read continuous sub-second work progress directly from ref (zero React dependency!)
    if (!this.isSleeping) {
      this.targetProgress = this.readLiveProgress();
      // Exact 1:1 continuous beeswax candle melt (no 1-second stepping, resets cleanly to 1.0 on new session)
      this.candleRemainingRatio = Math.max(0, Math.min(1, 1 - this.targetProgress));
    }

    // Smooth camera lateral framing shift when left sidebar opens/closes
    const targetBias = this.sidebarOpen ? 1 : 0;
    this.smoothCameraBias += (targetBias - this.smoothCameraBias) * Math.min(1, dt * 4.2);

    // Smooth focus journey progress (held gently steady while sleeping during pause/break)
    const diff = this.targetProgress - this.smoothProgress;
    if (Math.abs(diff) > 0.25) {
      this.smoothProgress += diff * Math.min(1, dt * 5.5);
    } else {
      this.smoothProgress += diff * Math.min(1, dt * 3.4);
    }

    // Sun lighting: tracks sunrise cycle while working, holds peaceful warm daylight while sleeping, or locks day/sunset/night
    const targetLight =
      this.skyTimeMode === 'fixed_day'
        ? 1.0
        : this.skyTimeMode === 'sunset'
          ? 0.52
          : this.skyTimeMode === 'night'
            ? 0.08
            : this.isSleeping
              ? Math.max(0.68, this.smoothLightProgress)
              : this.smoothProgress;
    this.smoothLightProgress += (targetLight - this.smoothLightProgress) * Math.min(1, dt * 2.2);

    // Smooth dynamic weather, night, winter & real-time sky interpolation (never abrupt snaps!)
    const targetDyn = this.computeTargetWeather();
    const weatherEase = Math.min(1, dt * (this.totalSeconds <= 60 ? 2.2 : 0.78));
    const atmosphereEase = Math.min(1, dt * 1.45);
    this.dynWeather.rainIntensity += (targetDyn.rainIntensity - this.dynWeather.rainIntensity) * weatherEase;
    this.dynWeather.snowIntensity += (targetDyn.snowIntensity - this.dynWeather.snowIntensity) * atmosphereEase;
    this.dynWeather.cloudDarkness += (targetDyn.cloudDarkness - this.dynWeather.cloudDarkness) * weatherEase;
    this.dynWeather.mistBoost += (targetDyn.mistBoost - this.dynWeather.mistBoost) * weatherEase;
    this.dynWeather.godRayIntensity += (targetDyn.godRayIntensity - this.dynWeather.godRayIntensity) * weatherEase;
    this.dynWeather.nightOverride += (targetDyn.nightOverride - this.dynWeather.nightOverride) * atmosphereEase;
    this.dynWeather.snowCover += (targetDyn.snowCover - this.dynWeather.snowCover) * atmosphereEase;
    this.dynWeather.realTimeBlend += (targetDyn.realTimeBlend - this.dynWeather.realTimeBlend) * atmosphereEase;
    this.dynWeather.realTimeHour = targetDyn.realTimeHour;

    const windStrength = this.getWindStrength();

    // Emit live environment telemetry (~3 Hz, never per-frame)
    this.lastTelemetryEmit += dt;
    if (this.lastTelemetryEmit >= 0.32) {
      this.lastTelemetryEmit = 0;
      const effectiveDaylight =
        this.dynWeather.nightOverride > 0.5
          ? 0.08
          : this.skyTimeMode === 'sunset'
            ? 0.42
            : this.skyTimeMode === 'real_time'
              ? this.dynWeather.realTimeHour >= 6.5 && this.dynWeather.realTimeHour <= 19
                ? 0.85
                : 0.1
              : this.smoothLightProgress;
      this.callbacks.onEnvironmentUpdate?.({
        rainIntensity: this.dynWeather.rainIntensity,
        snowIntensity: this.dynWeather.snowIntensity,
        windStrength,
        sunriseLevel: effectiveDaylight,
        autoPhaseLabel: this.autoPhaseLabel,
        realTimePeriodLabel: getRealTimePeriodLabel(this.dynWeather.realTimeHour),
      });
    }

    // =========================================================================
    // ZERO-FLASH 200ms CROSSFADE BETWEEN SCENES & 1ST/3RD-PERSON PERSPECTIVES
    // Waits cleanly on the previous live frame until target photo assets are
    // fully decoded in the singleton cache (never flashes procedural fallbacks).
    // =========================================================================
    if (this.displayedView !== this.targetView) {
      if (this.isViewReady(this.targetView)) {
        if (this.hasRenderedValidFrame) {
          this.pendingCrossfadeSwitch = true;
        } else {
          this.commitDisplayedViewSwitch();
        }
      }
    } else {
      this.pendingCrossfadeSwitch = false;
    }

    if (this.crossfadeAlpha > 0) {
      this.crossfadeAlpha = Math.max(0, this.crossfadeAlpha - dt / 0.62);
    }

    if (this.sceneVeilAlpha > 0) {
      this.sceneVeilAlpha = Math.max(0, this.sceneVeilAlpha - dt / 0.38);
    }

    // Smooth cross-pose blend (including sit <-> nap) when staying inside the same sanctuary venue
    if (this.poseBlend < 1) {
      this.poseBlend = Math.min(1, this.poseBlend + dt / 0.85);
    }

    const inWalkingScene = this.displayedView === 'walking';

    // Roadside pause/rest animation state machine during Walking Mode:
    //  - Pausing smoothly slows walking to 0 (~0.9s), then steps off the dirt path onto the grassy verge and sits calmly
    //  - Resuming smoothly rises (~0.85s), gathers staff & heybe, steps back onto the path, and resumes calm stride!
    const wantRoadsideRest = inWalkingScene && this.isSleeping && this.displayedView === this.targetView;
    if (wantRoadsideRest) {
      if (this.walkBlend < 0.42) {
        this.restAnimT = Math.min(1, this.restAnimT + dt / 1.95);
      }
    } else if (inWalkingScene && this.restAnimT > 0) {
      this.restAnimT = Math.max(0, this.restAnimT - dt / 0.85);
    }

    // Serene contemplative walking cadence (~1.40s per step -> 2.80s full L+R cycle)
    const targetWalk =
      inWalkingScene &&
      this.isWalking &&
      !wantRoadsideRest &&
      this.restAnimT < 0.16 &&
      this.displayedView === this.targetView
        ? 1
        : 0;
    const walkEaseRate = targetWalk === 0 ? 2.55 : 2.15;
    this.walkBlend += (targetWalk - this.walkBlend) * Math.min(1, dt * walkEaseRate);
    if (targetWalk === 0 && this.walkBlend < 0.002) {
      this.walkBlend = 0;
    }

    const fullCycleSeconds = 2.8;
    const strideFreq = (Math.PI * 2) / fullCycleSeconds;
    const dPhase =
      inWalkingScene && this.walkBlend > 0.003
        ? dt * strideFreq * (0.16 + 0.84 * this.walkBlend)
        : 0;
    this.stridePhase += dPhase;

    // 1:1 Foot-to-Ground Lock (ZERO foot sliding!):
    const stepPropulsion = 0.54 + 0.46 * Math.pow(Math.sin(this.stridePhase - 0.35), 2);
    const stepWorldDistance = 0.56;
    const dWorld = dPhase * (stepWorldDistance / (0.77 * Math.PI)) * stepPropulsion;
    this.worldDistance += dWorld;

    const sanctuaryRunning = !inWalkingScene && this.isActivityRunning && this.sceneVeilAlpha < 0.55;

    // 1. Natural, non-mechanical Tesbih rhythm (1.5–3.0s organic bead pulls + bead-by-bead cord advance!)
    const targetTesbih = sanctuaryRunning && this.activePose === 'tesbih' ? 1 : 0;
    this.tesbihActiveBlend += (targetTesbih - this.tesbihActiveBlend) * Math.min(1, dt * 2.4);
    if (this.tesbihActiveBlend > 0.05) {
      if (this.tesbihPauseTimer > 0) {
        this.tesbihPauseTimer -= dt;
        this.prevTesbihPullPeak = false;
      } else {
        const beadFreq = (Math.PI * 2) / this.tesbihBeadDuration;
        this.tesbihPhase += dt * beadFreq * (0.28 + 0.72 * this.tesbihActiveBlend);
        const isPullPeak = Math.sin(this.tesbihPhase) > 0.84;
        if (isPullPeak && !this.prevTesbihPullPeak && this.tesbihActiveBlend > 0.55) {
          this.callbacks.onTesbihBead?.();
          this.tesbihBeadTarget += 1;
          this.tesbihPullPulse = 1.0;
          this.tesbihOutdoorPendulumVel += 0.95;
          this.tesbihBeadDuration = 1.55 + Math.random() * 1.4; // authentic 1.55–2.95s cadence
          this.tesbihBeadsUntilPause -= 1;
          if (this.tesbihBeadsUntilPause <= 0) {
            this.tesbihBeadsUntilPause = 5 + Math.floor(Math.random() * 7);
            this.tesbihPauseTimer = 2.6 + Math.random() * 2.9;
          }
        }
        this.prevTesbihPullPeak = isPullPeak;
      }
    } else {
      this.prevTesbihPullPeak = false;
      this.tesbihPauseTimer = 0;
    }

    // Smooth bead-glide + finger pinch release + damped gravity pendulum for 1st-person Tesbih!
    const beadGap = this.tesbihBeadTarget - this.tesbihBeadProgress;
    if (beadGap > 0.001) {
      this.tesbihBeadProgress += Math.min(beadGap, dt * (2.6 + beadGap * 2.2));
    }
    this.tesbihPullPulse = Math.max(0, this.tesbihPullPulse - dt * 2.4);
    const pendAccel =
      -13.5 * this.tesbihOutdoorPendulumAngle - 2.7 * this.tesbihOutdoorPendulumVel;
    this.tesbihOutdoorPendulumVel += pendAccel * dt;
    this.tesbihOutdoorPendulumAngle = Math.max(
      -0.42,
      Math.min(0.42, this.tesbihOutdoorPendulumAngle + this.tesbihOutdoorPendulumVel * dt)
    );

    // 2. Natural irregular reading pace (12–22s) & multi-stage hand-lift page turn (3rd-person venues)
    const readingActive =
      sanctuaryRunning &&
      this.activePose === 'reading' &&
      this.displayedView !== 'dergah_first_person' &&
      this.displayedView !== 'magara_first_person' &&
      this.displayedView !== 'magara' &&
      this.displayedView !== 'agac_golgesi' &&
      this.displayedView !== 'col_inzivasi';
    if (readingActive) {
      if (this.isTurningPage) {
        this.pageTurnProgress += dt / 1.38;
        if (!this.pageTurnSoundFired && this.pageTurnProgress >= 0.22) {
          this.pageTurnSoundFired = true;
          this.callbacks.onPageTurn?.();
        }
        if (this.pageTurnProgress >= 1) {
          this.pageTurnProgress = 0;
          this.isTurningPage = false;
          this.pageTurnSoundFired = false;
          this.pageTurnCooldown = 12.0 + Math.random() * 10.0;
        }
      } else {
        this.pageTurnCooldown -= dt;
        if (this.pageTurnCooldown <= 0) {
          this.isTurningPage = true;
          this.pageTurnProgress = 0.005;
          this.pageTurnSoundFired = false;
        }
      }
    } else {
      this.isTurningPage = false;
      this.pageTurnProgress = 0;
      this.pageTurnSoundFired = false;
    }

    // 2b. Isolated 1st-person Rahle Başı study state machine & 2.5D pan physics
    if (this.displayedView === 'dergah_first_person') {
      this.firstPersonRahle.step(
        dt,
        this.windTime,
        this.activePose,
        sanctuaryRunning,
        this.isSleeping,
        this.tesbihPhase,
        {
          onPageTurn: this.callbacks.onPageTurn,
          onPenScratch: this.callbacks.onPenScratch,
          onInkDip: this.callbacks.onInkDip,
          onBookCover: this.callbacks.onBookCover,
          onBookFlip: this.callbacks.onBookFlip,
          onTesbihBead: this.callbacks.onTesbihBead,
        },
        this.smoothProgress
      );
    }

    // 2c. Isolated 1st-person Mağara organic reading hands & serene stateful valley bird controller
    if (this.displayedView === 'magara_first_person') {
      const approxNight = Math.max(
        this.dynWeather.nightOverride,
        this.dynWeather.realTimeBlend > 0.5 &&
          (this.dynWeather.realTimeHour < 5.5 || this.dynWeather.realTimeHour > 20.5)
          ? 0.85
          : 0
      );
      this.firstPersonCave.step(
        dt,
        this.windTime,
        this.isSleeping,
        () => {
          this.callbacks.onPageTurn?.(true);
        },
        this.smoothProgress,
        this.isActivityRunning,
        approxNight
      );
    }
    // 2d. Unified panoramic horizontal inertia & soft boundary clamping across ALL sitting venues
    const panLimits = this.getActivePanLimits();
    if (panLimits.spanPx <= 1 || this.displayedView === 'walking') {
      this.scenePanPx = 0;
      this.scenePanVelPx = 0;
      this.scenePanDragging = false;
      this.scenePanRecentering = false;
    } else {
      this.scenePanPx = Math.max(panLimits.minPanPx, Math.min(panLimits.maxPanPx, this.scenePanPx));
      if (this.scenePanRecentering) {
        this.scenePanPx += (0 - this.scenePanPx) * Math.min(1, dt * 8.5);
        if (Math.abs(this.scenePanPx) < 0.35) {
          this.scenePanPx = 0;
          this.scenePanRecentering = false;
        }
      } else if (!this.scenePanDragging && Math.abs(this.scenePanVelPx) > 1.5) {
        const softZone = 76;
        let decayRate = 4.0;
        if (this.scenePanVelPx > 0 && this.scenePanPx > panLimits.maxPanPx - softZone) {
          const closeness = 1 - Math.max(0, panLimits.maxPanPx - this.scenePanPx) / softZone;
          decayRate += closeness * 11.5;
        } else if (this.scenePanVelPx < 0 && this.scenePanPx < panLimits.minPanPx + softZone) {
          const closeness = 1 - Math.max(0, this.scenePanPx - panLimits.minPanPx) / softZone;
          decayRate += closeness * 11.5;
        }
        this.scenePanPx += this.scenePanVelPx * dt;
        if (this.scenePanPx <= panLimits.minPanPx) {
          this.scenePanPx = panLimits.minPanPx;
          this.scenePanVelPx = 0;
        } else if (this.scenePanPx >= panLimits.maxPanPx) {
          this.scenePanPx = panLimits.maxPanPx;
          this.scenePanVelPx = 0;
        } else {
          this.scenePanVelPx *= Math.exp(-dt * decayRate);
          if (Math.abs(this.scenePanVelPx) < 2.2) {
            this.scenePanVelPx = 0;
          }
        }
      }
    }

    const pannedNow =
      this.displayedView !== 'walking' &&
      !this.isSleeping &&
      ((panLimits.spanPx > 2 && Math.abs(this.scenePanPx) > 24) ||
        (this.displayedView === 'dergah_first_person' && this.firstPersonRahle.isPannedAway()));
    if (pannedNow !== this.lastReportedPanned) {
      this.lastReportedPanned = pannedNow;
      this.callbacks.onFirstPersonPannedChange?.(pannedNow);
    }

    // 3. Organic campfire / stone-fireplace warmth alternation (warming palms vs resting hands on lap)
    if (!inWalkingScene && this.activePose === 'campfire') {
      if (sanctuaryRunning) {
        this.fireWarmCooldown -= dt;
        if (this.fireWarmCooldown <= 0) {
          this.fireWarmTarget = this.fireWarmTarget > 0.5 ? 0.08 : 0.96;
          this.fireWarmCooldown =
            this.fireWarmTarget > 0.5 ? 6.5 + Math.random() * 5.5 : 7.5 + Math.random() * 7.5;
        }
      } else {
        this.fireWarmTarget = 0.25;
      }
      this.fireWarmBlend += (this.fireWarmTarget - this.fireWarmBlend) * Math.min(1, dt * 0.9);
    }

    // 4. Calm irregular traveler's meal (azık) rhythm: slow pauses between bread/dates & matara sips
    const eatingActive = sanctuaryRunning && this.activePose === 'eating';
    if (eatingActive) {
      if (this.eatingAction === 'idle') {
        this.eatingCooldown -= dt;
        if (this.eatingCooldown <= 0) {
          this.eatingAction = Math.random() < 0.34 ? 'drink' : 'bite';
          this.eatingProgress = 0.001;
        }
      } else {
        const dur = this.eatingAction === 'drink' ? 3.3 : 2.55;
        this.eatingProgress += dt / dur;
        if (this.eatingProgress >= 1) {
          this.eatingAction = 'idle';
          this.eatingProgress = 0;
          this.eatingCooldown = 3.2 + Math.random() * 4.5;
        }
      }
    } else {
      this.eatingAction = 'idle';
      this.eatingProgress = 0;
    }

    const dergahApproach = Math.max(0, (this.smoothProgress - 0.75) / 0.25);

    // Spawn ahead & cull behind camera as worldDistance increases
    if (inWalkingScene && dWorld > 0.00001) {
      this.ensureProceduralWorldPopulated(dergahApproach);
    }

    // Drift cumulus clouds smoothly across sky; respawn with varied scale/height/sprite when offscreen
    const cloudWindMult = 0.5 + windStrength * 0.5;
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.x += c.speed * cloudWindMult * dt;
      if (c.x > 1.48) {
        c.x = -0.45 - this.spawnRand() * 0.16;
        c.y = 0.38 + this.spawnRand() * 0.26;
        c.scaleX = 0.44 + this.spawnRand() * 0.24;
        c.scaleY = 0.38 + this.spawnRand() * 0.24;
        c.speed = 0.00145 + this.spawnRand() * 0.00155;
        c.spriteIdx = Math.floor(this.spawnRand() * this.assets.cloudSprites.length);
      }
    }

    // Occasional distant bird flocks (quiet at night & in heavy snow/rain)
    const allowBirds =
      this.dynWeather.rainIntensity < 0.35 &&
      this.dynWeather.snowIntensity < 0.35 &&
      this.dynWeather.nightOverride < 0.45 &&
      (this.dynWeather.realTimeBlend < 0.5 ||
        (this.dynWeather.realTimeHour >= 6.2 && this.dynWeather.realTimeHour <= 19.2));
    this.nextFlockTimer -= dt;
    if (this.nextFlockTimer <= 0 && this.birds.length < 7 && allowBirds) {
      this.spawnBirdFlock(false);
      this.nextFlockTimer = 11 + Math.random() * 14;
    }
    for (let i = this.birds.length - 1; i >= 0; i--) {
      const b = this.birds[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.glideTimer -= dt;
      if (b.glideTimer > 0) {
        b.wingPhase += b.wingSpeed * dt;
      } else if (b.glideTimer < -1.8) {
        b.glideTimer = 2.0 + Math.random() * 2.5;
      }
      if (b.x < -0.2 || b.x > 1.2) {
        this.birds.splice(i, 1);
      }
    }

    // Dust puffs
    for (let i = this.dustPuffs.length - 1; i >= 0; i--) {
      const p = this.dustPuffs[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.dustPuffs.splice(i, 1);
        continue;
      }
      const prog = p.life / p.maxLife;
      p.x += p.vx * dt * (1 - prog * 0.45);
      p.y += p.vy * dt * (1 - prog * 0.6);
      p.radius = p.radius + (p.maxRadius - p.radius) * Math.min(1, dt * 2.4);
    }

    // Rain drop physics (active strictly during rain; snow, leaves, pollen, dust & fireflies stay disabled)
    if (this.dynWeather.rainIntensity > 0.015) {
      const windPush = 0.09 + windStrength * 0.12;
      for (let i = 0; i < this.rainDrops.length; i++) {
        const r = this.rainDrops[i];
        r.x += windPush * r.depth * dt;
        r.y += r.speed * dt;
        if (r.y > 1.06) {
          r.y = -0.06 - Math.random() * 0.08;
          r.x = Math.random() * 1.15 - 0.12;
        }
        if (r.x > 1.08) r.x -= 1.16;
      }
    }

    this.driftingLeaf = null;
    this.blizzardGust = 0;
    this.blizzardGustActive = false;
    this.dryDustActive = false;

    // Rare painterly outdoor wildlife (Tavşan, Tilki, Kaplumbağa — strictly outdoors, 3–7 min intervals)
    const outdoorSceneKind =
      this.displayedView === 'walking'
        ? 'walking'
        : this.displayedView === 'agac_golgesi'
          ? 'agac_golgesi'
          : this.displayedView === 'magara' || this.displayedView === 'magara_first_person'
            ? 'magara'
            : 'interior';
    this.wildlife.step(
      dt,
      outdoorSceneKind,
      0,
      this.dynWeather.rainIntensity,
      this.dynWeather.nightOverride
    );
  }

  /** Re-tints cached crisp cloud buffers ONLY when palette shifts meaningfully (almost never per frame!) */
  private syncTintedClouds(palette: AtmospherePalette): void {
    const q = (v: number) => Math.round(v / 4);
    const key = `${q(palette.cloudLit[0])},${q(palette.cloudLit[1])},${q(palette.cloudLit[2])}|${q(
      palette.cloudMid[0]
    )},${q(palette.cloudMid[1])},${q(palette.cloudMid[2])}|${q(palette.cloudShadow[0])},${q(
      palette.cloudShadow[1]
    )},${q(palette.cloudShadow[2])}|${palette.daylightFactor > 0.45 ? 1 : 0}`;

    if (key === this.lastCloudTintKey) return;
    this.lastCloudTintKey = key;

    for (let i = 0; i < this.assets.cloudSprites.length; i++) {
      const src = this.assets.cloudSprites[i];
      const dst = this.tintedCloudCanvases[i];
      const dCtx = dst.getContext('2d');
      if (!dCtx) continue;

      const tw = dst.width;
      const th = dst.height;
      dCtx.clearRect(0, 0, tw, th);
      dCtx.globalCompositeOperation = 'source-over';
      dCtx.drawImage(src, 0, 0, tw, th);

      dCtx.globalCompositeOperation = 'source-atop';
      const g = dCtx.createLinearGradient(0, 0, 0, th);
      if (palette.daylightFactor > 0.45) {
        g.addColorStop(0.0, rgbStr(palette.cloudLit, 1.0));
        g.addColorStop(0.38, rgbStr(palette.cloudLit, 0.96));
        g.addColorStop(0.68, rgbStr(palette.cloudMid, 0.94));
        g.addColorStop(0.92, rgbStr(palette.cloudShadow, 0.92));
        g.addColorStop(1.0, rgbStr(palette.cloudShadow, 0.82));
      } else {
        g.addColorStop(0.0, rgbStr(palette.cloudShadow, 0.92));
        g.addColorStop(0.55, rgbStr(palette.cloudMid, 0.86));
        g.addColorStop(1.0, rgbStr(palette.cloudLit, 0.9));
      }
      dCtx.fillStyle = g;
      dCtx.fillRect(0, 0, tw, th);
      dCtx.globalCompositeOperation = 'source-over';
    }
  }

  private render(): void {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    if (W <= 0 || H <= 0) return;

    // Exact Retina/HD transform every frame — razor sharp, zero blur, zero scale drift
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Never flash an unloaded scene or procedural fallback: hold the last valid frame
    // (or a calm dark background on cold boot) until the scene's photos finish decoding.
    if (!this.isViewReady(this.displayedView)) {
      this.callbacks.onPhotoBounds?.(false, 0, 0, 0, 0, 0, 0, 0);
      if (!this.hasRenderedValidFrame) {
        ctx.fillStyle = '#0b0e0c';
        ctx.fillRect(0, 0, W, H);
      }
      return;
    }

    if (!this.hasRenderedValidFrame) {
      this.hasRenderedValidFrame = true;
      this.sceneVeilAlpha = 0.72;
    }

    const palette = sampleAtmosphere(
      this.smoothLightProgress,
      this.route,
      this.weather,
      this.dynWeather
    );
    const isPortrait = H > W * 1.1;

    // Smart camera composition keeping dervish clear of left timer panel
    const sidebarReserve = W >= 900 ? 286 : W >= 640 ? 268 : Math.min(220, W * 0.54);
    const openCenterX = sidebarReserve + (W - sidebarReserve) * 0.52;
    const dervishCenterX = W * 0.5 + (openCenterX - W * 0.5) * this.smoothCameraBias;

    const isWalkingView = this.displayedView === 'walking';
    const walkApproach = isWalkingView
      ? Math.max(0, Math.min(1, (this.smoothProgress - 0.75) / 0.25))
      : 0;

    // Gentle upward camera tilt as the monumental Dergâh portal towers ahead (75% -> 100%)
    const approachPitchShift =
      isWalkingView && walkApproach > 0.22
        ? H * 0.088 * smoothstep(0.22, 1.0, walkApproach)
        : 0;

    const baseHorizonY = Math.round(H * (isPortrait ? 0.5 : 0.54) + approachPitchShift);
    const horizonY = baseHorizonY;
    const dervishHeight = Math.round(
      Math.max(138, Math.min(isPortrait ? H * 0.295 : H * 0.35, W * 0.44))
    );
    const dervishGroundY = Math.round(
      Math.min(H * 0.89, horizonY + dervishHeight * (0.56 - 0.09 * smoothstep(0.3, 1, walkApproach)))
    );

    const viewCenterX = dervishCenterX;
    const sunX = viewCenterX + palette.sunOffsetX * Math.min(W, H * 1.45);
    const sunY = horizonY - palette.sunElevation * H;
    const sunRadius = Math.max(16, Math.min(W, H) * (isPortrait ? 0.042 : 0.034));

    const moonX = viewCenterX + palette.moonOffsetX * Math.min(W, H * 1.35);
    const moonY = horizonY - palette.moonElevation * H;
    const moonRadius = Math.max(14, Math.min(W, H) * (isPortrait ? 0.038 : 0.031));

    const focal = Math.min(W, H) * 0.92;
    const camHeight = 1.68;
    const dervishZ = (camHeight * focal) / (3.1 * Math.max(20, dervishGroundY - horizonY));
    const anchorPathOffset = this.getPathCenterOffset(this.worldDistance + dervishZ);
    const windStr = this.getWindStrength();

    // Shared live sky backdrop renderer (reused across meadow walk, hilltop tree shade, cave mouth & dergâh window)
    const drawSkyBackdrop = () => {
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY + 14);
      skyGrad.addColorStop(0.0, rgbStr(palette.skyZenith));
      skyGrad.addColorStop(0.28, rgbStr(palette.skyUpper));
      skyGrad.addColorStop(0.62, rgbStr(palette.skyMid));
      skyGrad.addColorStop(0.86, rgbStr(palette.skyLower));
      skyGrad.addColorStop(1.0, rgbStr(palette.skyHorizon));
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, horizonY + 14);

      if (palette.starAlpha > 0.01) {
        for (let i = 0; i < this.stars.length; i++) {
          const s = this.stars[i];
          const twinkle = 0.58 + 0.42 * Math.sin(this.windTime * s.twinkleSpeed + s.twinklePhase);
          const fadeNearHorizon = Math.max(0, 1 - s.y / 0.88);
          const a = palette.starAlpha * s.brightness * twinkle * fadeNearHorizon * 0.88;
          if (a <= 0.012) continue;
          const rC = Math.round(218 + s.warmTint * 36);
          const gC = Math.round(230 + s.warmTint * 16);
          const bC = Math.round(255 - s.warmTint * 24);
          ctx.fillStyle = `rgba(${rC}, ${gC}, ${bC}, ${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(s.x * W, s.y * horizonY, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (palette.sunAlpha > 0.01) {
        this.drawSunAndAtmosphere(ctx, W, H, horizonY, sunX, sunY, sunRadius, palette);
      }
      if (palette.moonAlpha > 0.01) {
        this.drawMoonAndAtmosphere(ctx, W, horizonY, moonX, moonY, moonRadius, palette);
      }

      this.syncTintedClouds(palette);
      this.drawClouds(ctx, W, horizonY, palette);
      if (
        palette.sunAlpha > 0.25 &&
        this.dynWeather.godRayIntensity > 0.04 &&
        palette.rimIntensity > 0.3
      ) {
        this.drawGodRays(ctx, W, H, horizonY, sunX, sunY, palette);
      }
      if (palette.nightFactor < 0.72) {
        this.drawBirds(ctx, W, horizonY, palette);
      }
    };

    // Exterior rain active when weather is rainy; snow and fireflies remain disabled
    const drawExteriorRain = () => {
      if (this.dynWeather.rainIntensity > 0.02) {
        this.drawRain(ctx, W, H, palette);
      }
    };
    const drawExteriorSnow = () => {};
    const drawFireflies = () => {};

    let reportedPhoto = false;
    const viewAligned = this.displayedView === this.targetView;
    const fireOverlayOpacity = viewAligned
      ? Math.max(0, (1 - this.crossfadeAlpha * this.crossfadeAlpha) * (1 - this.sceneVeilAlpha))
      : 0;
    const reportPhotoBounds = (
      imgX: number,
      imgY: number,
      drawW: number,
      drawH: number,
      nightF: number,
      goldenF: number
    ) => {
      reportedPhoto = true;
      this.callbacks.onPhotoBounds?.(
        fireOverlayOpacity > 0.01,
        imgX,
        imgY,
        drawW,
        drawH,
        nightF,
        goldenF,
        fireOverlayOpacity
      );
    };

    if (this.displayedView === 'dergah_first_person') {
      // =======================================================================
      // 1ST-PERSON DERGÂH HÜCRESİ — "RAHLE BAŞI" VIEW
      // =======================================================================
      this.firstPersonRahle.render({
        ctx,
        W,
        H,
        dpr: this.dpr,
        isPortrait,
        sidebarOffsetPx: sidebarReserve * this.smoothCameraBias,
        cameraPanX: this.scenePanPx,
        windTime: this.windTime,
        rainIntensity: this.dynWeather.rainIntensity,
        snowIntensity: this.dynWeather.snowIntensity,
        activePose: this.activePose,
        isActivityRunning: this.isActivityRunning,
        isSleeping: this.isSleeping,
        tesbihPhase: this.tesbihPhase,
        tesbihActive: this.tesbihActiveBlend,
        tesbihBeadProgress: this.tesbihBeadProgress,
        tesbihPullPulse: this.tesbihPullPulse,
        candleState: {
          remainingRatio: this.candleRemainingRatio,
          flameLit: 1,
          emberGlow: 0,
          smokeAge: -1,
        } satisfies CandleRenderState,
        palette,
        drawSkyBackdrop,
        drawExteriorRain,
        drawExteriorSnow,
        onPhotoBounds: reportPhotoBounds,
      });

      this.prevSinStride = Math.sin(this.stridePhase);
      this.prevStaffAirborne = false;
    } else if (this.displayedView === 'magara_first_person') {
      // =======================================================================
      // 1ST-PERSON DAĞ İNZİVASI (Eye-level Seated Cave View)
      // =======================================================================
      renderFirstPersonCaveScene({
        ctx,
        W,
        H,
        isPortrait,
        sidebarOffsetPx: sidebarReserve * this.smoothCameraBias,
        cameraPanX: this.scenePanPx,
        windTime: this.windTime,
        windStrength: windStr,
        activePose: this.activePose,
        tesbihBeadProgress: this.tesbihBeadProgress,
        tesbihPullPulse: this.tesbihPullPulse,
        tesbihPendulumAngle: this.tesbihOutdoorPendulumAngle,
        pageTurnProgress: this.pageTurnProgress,
        rainIntensity: this.dynWeather.rainIntensity,
        snowIntensity: this.dynWeather.snowIntensity,
        sessionProgress: this.smoothProgress,
        caveHandsState: this.firstPersonCave.getRenderState(),
        palette,
        drawSkyBackdrop,
        drawExteriorWildlife: (sanctuaryHorizonY: number) =>
          this.wildlife.render(
            ctx,
            W,
            H,
            sanctuaryHorizonY,
            palette.nightFactor > 0.5 ? moonX : sunX,
            palette,
            'magara'
          ),
        drawExteriorRain,
        drawExteriorSnow,
        onPhotoBounds: reportPhotoBounds,
      });

      this.prevSinStride = Math.sin(this.stridePhase);
      this.prevStaffAirborne = false;
    } else if (!isWalkingView) {
      // =======================================================================
      // SANCTUARY VENUES (Ağaç Gölgesi / Dağ İnzivası / Dergâh Hücresi)
      // Keeps dervish & venue features balanced cleanly around the left sidebar
      // =======================================================================
      const sanctuaryH = Math.round(
        Math.max(185, Math.min(isPortrait ? H * 0.365 : H * 0.47, W * 0.54))
      );
      const sanctuaryCenterX = Math.max(
        sidebarReserve * this.smoothCameraBias + sanctuaryH * 0.34,
        Math.min(W - sanctuaryH * 0.42, dervishCenterX)
      );
      const sanctuaryGroundY = Math.round(H * (isPortrait ? 0.775 : 0.80));

      const sanctuaryVenue: SittingVenue =
        this.displayedView === 'agac_golgesi' ||
        this.displayedView === 'magara' ||
        this.displayedView === 'dergah_hucresi' ||
        this.displayedView === 'col_inzivasi'
          ? this.displayedView
          : this.sittingVenue;

      renderSanctuaryScene({
        ctx,
        W,
        H,
        dpr: this.dpr,
        sidebarOffsetPx: sidebarReserve * this.smoothCameraBias,
        cameraPanX: this.scenePanPx,
        venue: sanctuaryVenue,
        dervishCenterX: sanctuaryCenterX,
        dervishGroundY: sanctuaryGroundY,
        dervishHeight: sanctuaryH,
        isPortrait,
        sunX: palette.nightFactor > 0.5 ? moonX : sunX,
        sunY: palette.nightFactor > 0.5 ? moonY : sunY,
        sunLightProgress: this.smoothLightProgress,
        rainIntensity: this.dynWeather.rainIntensity,
        snowIntensity: this.dynWeather.snowIntensity,
        windTime: this.windTime,
        windStrength: windStr,
        activePose: this.activePose,
        prevPose: this.prevPose,
        poseBlend: this.poseBlend,
        tesbihPhase: this.tesbihPhase,
        tesbihActive: this.tesbihActiveBlend,
        pageTurnProgress: this.pageTurnProgress,
        eatingAction: this.eatingAction,
        eatingProgress: this.eatingProgress,
        fireWarmBlend: this.fireWarmBlend,
        isActivityRunning: this.isActivityRunning,
        isSleeping: this.isSleeping,
        onPageTurn: this.callbacks.onPageTurn,
        onCaveWaterDrop: this.callbacks.onCaveWaterDrop,
        sessionProgress: this.targetProgress,
        sessionTotalSeconds: this.totalSeconds,
        candleState: {
          remainingRatio: this.candleRemainingRatio,
          flameLit: 1,
          emberGlow: 0,
          smokeAge: -1,
        } satisfies CandleRenderState,
        palette,
        assets: this.assets,
        drawSkyBackdrop,
        drawExteriorRain,
        drawExteriorSnow,
        drawFireflies,
        drawExteriorWildlife:
          this.displayedView === 'agac_golgesi' || this.displayedView === 'magara'
            ? (sanctuaryHorizonY: number) =>
                this.wildlife.render(
                  ctx,
                  W,
                  H,
                  sanctuaryHorizonY,
                  palette.nightFactor > 0.5 ? moonX : sunX,
                  palette,
                  this.displayedView as 'agac_golgesi' | 'magara'
                )
            : undefined,
        drawExteriorDust:
          this.displayedView === 'agac_golgesi'
            ? (sanctuaryHorizonY: number) =>
                this.drawDryDustGust(ctx, W, H, sanctuaryHorizonY, palette)
            : undefined,
        onPhotoBounds: reportPhotoBounds,
      });

      this.prevSinStride = Math.sin(this.stridePhase);
      this.prevStaffAirborne = false;
    } else {
      // =======================================================================
      // WALKING JOURNEY SCENE (3rd-Person preserved + optional 1st-Person Eye-Level Walk)
      // =======================================================================
      drawSkyBackdrop();

      this.drawRollingMeadowGround(
        ctx,
        W,
        H,
        horizonY,
        viewCenterX,
        sunX,
        focal,
        camHeight,
        anchorPathOffset,
        palette
      );

      // Horizon aerial perspective mist band
      const mistH = H * (0.095 + this.dynWeather.mistBoost * 0.075);
      const mistGrad = ctx.createLinearGradient(0, horizonY - mistH * 0.55, 0, horizonY + mistH * 0.65);
      mistGrad.addColorStop(0, rgbStr(palette.mistColor, 0));
      mistGrad.addColorStop(0.5, rgbStr(palette.mistColor, palette.mistAlpha * 0.6));
      mistGrad.addColorStop(1, rgbStr(palette.mistColor, 0));
      ctx.fillStyle = mistGrad;
      ctx.fillRect(0, horizonY - mistH * 0.55, W, mistH * 1.2);

      // Depth-sorted world entities (trees + wildflowers + rocks + waymarks)
      const farItems: DepthRenderItem[] = [];
      const nearItems: DepthRenderItem[] = [];

      for (let i = 0; i < this.trees.length; i++) {
        const tr = this.trees[i];
        const relZ = tr.worldZ - this.worldDistance;
        if (relZ < 0.5 || relZ > 56) continue;
        if (relZ >= dervishZ) {
          farItems.push({ kind: 'tree', relZ, tree: tr });
        } else {
          nearItems.push({ kind: 'tree', relZ, tree: tr });
        }
      }

      for (let i = 0; i < this.roadsideProps.length; i++) {
        const p = this.roadsideProps[i];
        const relZ = p.worldZ - this.worldDistance;
        if (relZ < 0.48 || relZ > 48) continue;
        if (relZ >= dervishZ) {
          farItems.push({ kind: 'prop', relZ, prop: p });
        } else {
          nearItems.push({ kind: 'prop', relZ, prop: p });
        }
      }

      farItems.sort((a, b) => b.relZ - a.relZ);
      nearItems.sort((a, b) => b.relZ - a.relZ);

      const renderDepthList = (list: DepthRenderItem[]) => {
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          const invZ = 1 / item.relZ;
          const sy = horizonY + (camHeight * focal * invZ) / 3.1;
          if (sy < horizonY - 6 || sy > H + 180) continue;

          if (item.kind === 'tree' && item.tree) {
            const tr = item.tree;
            const curveX = this.getPathCenterOffset(tr.worldZ) - anchorPathOffset;
            const worldX = curveX + tr.x;
            const sx = viewCenterX + worldX * focal * invZ * 0.46;
            const treeH = tr.heightScale * focal * invZ * 1.05;
            if (sx < -treeH || sx > W + treeH) continue;
            drawParallaxTree(ctx, tr, item.relZ, sx, sy, treeH, sunX, this.windTime, windStr, palette);
          } else if (item.kind === 'prop' && item.prop) {
            const p = item.prop;
            const curveX = this.getPathCenterOffset(p.worldZ) - anchorPathOffset;
            const worldX = curveX + p.x;
            const sx = viewCenterX + worldX * focal * invZ * 0.46;
            const unitScale = focal * invZ * 0.24;
            if (sx < -unitScale * 4 || sx > W + unitScale * 4) continue;
            drawRoadsideProp(
              ctx,
              p,
              item.relZ,
              sx,
              sy,
              unitScale,
              sunX,
              this.windTime,
              windStr,
              palette
            );
          }
        }
      };

      renderDepthList(farItems);

      // Rare painterly outdoor wildlife (Tavşan, Tilki, Kaplumbağa) in open mid-ground meadow
      this.wildlife.render(ctx, W, H, horizonY, sunX, palette, 'walking');

      // Approaching Destination Dergâh emerging at 75% and towering monumentally by 100%
      const dergahApproach = walkApproach;
      if (dergahApproach > 0.004) {
        const distantCurve =
          (this.getPathCenterOffset(this.worldDistance + 24) - anchorPathOffset) *
          (1 - dergahApproach) *
          14;
        drawApproachingDergah({
          ctx,
          landmark: this.route.id,
          approach: dergahApproach,
          centerX: viewCenterX + distantCurve,
          horizonY,
          dervishGroundY,
          dervishHeight,
          viewportW: W,
          viewportH: H,
          windTime: this.windTime,
          palette,
        });
      }

      {
        // 3rd-Person Walking Dervish OR smooth step-off to the grassy roadside shoulder & seated rest when paused!
        const pathHalfWAtDervish = 1.18 * focal * (1 / dervishZ) * 0.46;
        const idealRoadsideX =
          dervishCenterX + Math.max(dervishHeight * 0.42, pathHalfWAtDervish * 1.08);
        const rightSafeMargin = Math.max(22, dervishHeight * (isPortrait ? 0.44 : 0.48));
        const roadsideRestX = Math.min(Math.max(dervishCenterX, W - rightSafeMargin), idealRoadsideX);

        const stepOffT = smoothstep(0.0, 0.4, this.restAnimT);
        const currDervishX = dervishCenterX + (roadsideRestX - dervishCenterX) * stepOffT;
        const currDervishGroundY = dervishGroundY - dervishHeight * 0.012 * stepOffT;
        const stepOffSway = Math.sin(stepOffT * Math.PI);

        const standingAlpha = 1 - smoothstep(0.26, 0.46, this.restAnimT);
        const dervishParams = {
          ctx,
          centerX: currDervishX,
          groundY: currDervishGroundY,
          height: dervishHeight,
          stridePhase: this.stridePhase + stepOffT * Math.PI * 2.2,
          walkBlend: Math.max(this.walkBlend, stepOffSway * 0.42),
          windTime: this.windTime,
          windStrength: windStr,
          sunX,
          sunY,
          palette,
          assets: this.assets,
        };
        this.drawDustPuffs(ctx, palette);

        let contacts = {
          leftFootX: currDervishX - 8,
          leftFootY: currDervishGroundY,
          rightFootX: currDervishX + 8,
          rightFootY: currDervishGroundY,
          staffTipX: currDervishX + 20,
          staffTipY: currDervishGroundY,
        };
        if (standingAlpha > 0.01) {
          ctx.save();
          ctx.globalAlpha = standingAlpha;
          drawDervishShadow(dervishParams);
          contacts = drawDervish(dervishParams);
          ctx.restore();
        }

        if (this.restAnimT > 0.04) {
          drawRoadsideRestScene({
            ctx,
            centerX: roadsideRestX,
            groundY: dervishGroundY - dervishHeight * 0.012,
            height: dervishHeight,
            restAnimT: this.restAnimT,
            facing: -1,
            windTime: this.windTime,
            windStrength: windStr,
            palette,
            assets: this.assets,
          });
        }

        if (this.walkBlend > 0.3 && this.restAnimT < 0.05 && this.sceneVeilAlpha < 0.35) {
          const currSin = Math.sin(this.stridePhase);
          if (this.prevSinStride > 0 && currSin <= 0) {
            this.emitDustPuff(contacts.leftFootX, contacts.leftFootY, 0.7);
            this.callbacks.onFootstep?.('left');
          }
          if (this.prevSinStride < 0 && currSin >= 0) {
            this.emitDustPuff(contacts.rightFootX, contacts.rightFootY, 0.7);
            this.callbacks.onFootstep?.('right');
          }
          this.prevSinStride = currSin;

          const staffAirborne = Math.sin(this.stridePhase - 0.55) > 0.02;
          if (this.prevStaffAirborne && !staffAirborne) {
            this.emitDustPuff(contacts.staffTipX, contacts.staffTipY, 0.5);
            this.callbacks.onStaffPlant?.();
          }
          this.prevStaffAirborne = staffAirborne;
        } else {
          this.prevSinStride = Math.sin(this.stridePhase);
          this.prevStaffAirborne = false;
        }

        renderDepthList(nearItems);
      }
    }

    if (!reportedPhoto) {
      this.callbacks.onPhotoBounds?.(false, 0, 0, 0, 0, 0, 0, 0);
    }

    // Subtle time/weather/scene atmospheric color balance (zero ctx.filter, < 0.05ms)
    this.applyAtmosphericColorGrade(ctx, W, H, palette);

    // Cached light optical cinema vignette (bright center, softly deepened corners)
    if (this.vignetteCanvas) {
      ctx.drawImage(this.vignetteCanvas, 0, 0, W, H);
    }

    // Smooth 620ms cubic smoothstep crossfade dissolve over previous live frame (zero hard cuts!)
    if (this.crossfadeAlpha > 0.004 && this.transitionCanvas) {
      const cf = this.crossfadeAlpha;
      const smoothCf = cf * cf * (3 - 2 * cf);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = smoothCf;
      ctx.drawImage(this.transitionCanvas, 0, 0, this.canvas.width, this.canvas.height);
      ctx.restore();
    }

    // Gentle reveal veil on very first cold-boot frame
    if (this.sceneVeilAlpha > 0.004) {
      ctx.fillStyle = `rgba(11, 14, 12, ${this.sceneVeilAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }

    // Capture freshly rendered outgoing frame synchronously before switching to ready target view
    if (this.pendingCrossfadeSwitch) {
      this.captureTransitionSnapshot();
      this.commitDisplayedViewSwitch();
      this.crossfadeAlpha = 1.0;
      this.pendingCrossfadeSwitch = false;
    }
  }

  private resolveSceneView(
    focusStyle: FocusStyle,
    sittingVenue: SittingVenue,
    cameraViewMode: CameraViewMode
  ): SceneViewKey {
    if (focusStyle === 'walking') {
      return 'walking';
    }
    if (cameraViewMode === 'first_person') {
      if (sittingVenue === 'dergah_hucresi') return 'dergah_first_person';
      if (sittingVenue === 'magara') return 'magara_first_person';
    }
    return sittingVenue;
  }

  private isViewReady(view: SceneViewKey): boolean {
    return areSceneImagesReady(getSceneViewImageUrls(view));
  }

  private captureTransitionSnapshot(): void {
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    if (cw <= 0 || ch <= 0) return;
    if (!this.transitionCanvas) {
      this.transitionCanvas = document.createElement('canvas');
    }
    if (this.transitionCanvas.width !== cw || this.transitionCanvas.height !== ch) {
      this.transitionCanvas.width = cw;
      this.transitionCanvas.height = ch;
    }
    const tCtx = this.transitionCanvas.getContext('2d');
    if (tCtx) {
      tCtx.setTransform(1, 0, 0, 1, 0, 0);
      tCtx.clearRect(0, 0, cw, ch);
      tCtx.drawImage(this.canvas, 0, 0);
    }
  }

  private commitDisplayedViewSwitch(): void {
    this.displayedView = this.targetView;
    const wildlifeScene =
      this.displayedView === 'walking'
        ? 'walking'
        : this.displayedView === 'agac_golgesi'
          ? 'agac_golgesi'
          : this.displayedView === 'magara' || this.displayedView === 'magara_first_person'
            ? 'magara'
            : 'dergah_hucresi';
    this.wildlife.resetOnSceneChange(wildlifeScene);
    if (this.displayedView === 'magara_first_person') {
      this.firstPersonCave.resetOnEnter();
    }
    // Always open every venue cleanly aligned to its primary hero focal point
    this.scenePanPx = 0;
    this.scenePanVelPx = 0;
    this.scenePanDragging = false;
    this.scenePanRecentering = false;
    this.firstPersonRahle.resetView();
    this.poseBlend = 1;
    const nowWalking = this.displayedView === 'walking';
    if (!nowWalking) {
      this.walkBlend = 0;
      this.restAnimT = 0;
    } else {
      this.restAnimT = this.isSleeping ? 1 : 0;
    }
  }

  private drawSunAndAtmosphere(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    horizonY: number,
    sunX: number,
    sunY: number,
    sunRadius: number,
    palette: AtmospherePalette
  ): void {
    const cloudVeil = (1 - this.dynWeather.cloudDarkness * 0.5) * palette.sunAlpha;
    if (cloudVeil <= 0.01) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, horizonY + 2);
    ctx.clip();

    const wideR = Math.max(W, H) * 0.78;
    const wideGrad = ctx.createRadialGradient(sunX, sunY, sunRadius * 0.45, sunX, sunY, wideR);
    wideGrad.addColorStop(0, rgbStr(palette.sunCore, 0.36 * (0.45 + palette.halationStrength * 0.55) * cloudVeil));
    wideGrad.addColorStop(0.18, rgbStr(palette.sunHaloInner, 0.44 * (0.45 + palette.halationStrength * 0.55) * cloudVeil));
    wideGrad.addColorStop(0.42, rgbStr(palette.sunHaloOuter, 0.2 * (0.45 + palette.halationStrength * 0.55) * cloudVeil));
    wideGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wideGrad;
    ctx.fillRect(0, 0, W, horizonY + 2);

    const coronaR = sunRadius * (4.8 + palette.halationStrength * 2.2);
    const coronaGrad = ctx.createRadialGradient(sunX, sunY, sunRadius * 0.35, sunX, sunY, coronaR);
    coronaGrad.addColorStop(0, rgbStr(palette.sunCore, 0.98 * cloudVeil));
    coronaGrad.addColorStop(0.18, rgbStr(palette.sunHaloInner, 0.68 * cloudVeil));
    coronaGrad.addColorStop(0.45, rgbStr(palette.sunHaloOuter, 0.22 * cloudVeil));
    coronaGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = coronaGrad;
    ctx.beginPath();
    ctx.arc(sunX, sunY, coronaR, 0, Math.PI * 2);
    ctx.fill();

    const nearHorizonSquash = Math.max(0.88, Math.min(1, 0.9 + palette.sunElevation * 0.5));
    ctx.save();
    ctx.translate(sunX, sunY);
    ctx.scale(1, nearHorizonSquash);
    const discGrad = ctx.createRadialGradient(0, 0, sunRadius * 0.15, 0, 0, sunRadius * 1.08);
    discGrad.addColorStop(0, rgbStr(palette.sunCore, 0.98 * cloudVeil));
    discGrad.addColorStop(0.8, rgbStr(palette.sunCore, 0.92 * cloudVeil));
    discGrad.addColorStop(0.96, rgbStr(palette.sunHaloInner, 0.46 * cloudVeil));
    discGrad.addColorStop(1, rgbStr(palette.sunHaloInner, 0));
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(0, 0, sunRadius * 1.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  /** Renders realistic offscreen-cached Moon (Mehtap) with soft atmospheric halo — zero shadowBlur! */
  private drawMoonAndAtmosphere(
    ctx: CanvasRenderingContext2D,
    W: number,
    horizonY: number,
    moonX: number,
    moonY: number,
    moonRadius: number,
    palette: AtmospherePalette
  ): void {
    const a = palette.moonAlpha;
    if (a <= 0.01) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, horizonY + 2);
    ctx.clip();

    // Wide serene atmospheric moonlight halo (offscreen cached sprite, screen blend)
    if (this.moonHaloSprite) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const wideR = moonRadius * 8.2;
      ctx.globalAlpha = a * 0.86;
      ctx.drawImage(this.moonHaloSprite, moonX - wideR, moonY - wideR, wideR * 2, wideR * 2);

      const innerR = moonRadius * 3.1;
      ctx.globalAlpha = a * 0.72;
      ctx.drawImage(this.moonHaloSprite, moonX - innerR, moonY - innerR, innerR * 2, innerR * 2);
      ctx.restore();
    }

    // Crisp pearl-ivory moon disc with delicate maria texture
    if (this.moonDiscSprite) {
      ctx.globalAlpha = Math.min(0.96, a * 0.98);
      const d = moonRadius * 2.15;
      ctx.drawImage(this.moonDiscSprite, moonX - d * 0.5, moonY - d * 0.5, d, d);
    }

    ctx.restore();
  }

  private drawGodRays(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    horizonY: number,
    sunX: number,
    sunY: number,
    palette: AtmospherePalette
  ): void {
    const strength = this.dynWeather.godRayIntensity * palette.rimIntensity;
    if (strength <= 0.02) return;

    ctx.save();
    const rays = [
      { angle: -0.56, width: 0.13, len: 1.0, phase: 0.2 },
      { angle: -0.22, width: 0.16, len: 1.12, phase: 1.3 },
      { angle: 0.08, width: 0.18, len: 1.15, phase: 2.5 },
      { angle: 0.38, width: 0.15, len: 1.08, phase: 3.7 },
    ];
    const maxLen = Math.max(W, H) * 0.85;

    for (let i = 0; i < rays.length; i++) {
      const r = rays[i];
      const breathe = 0.65 + 0.35 * Math.sin(this.windTime * 0.35 + r.phase);
      const a = Math.min(0.12, strength * 0.11 * breathe);
      const baseAngle = Math.PI * 0.5 + r.angle + Math.sin(this.windTime * 0.12 + r.phase) * 0.03;
      const halfSpread = r.width * 0.55;
      const dist = maxLen * r.len;

      const x1 = sunX + Math.cos(baseAngle - halfSpread) * dist;
      const y1 = sunY + Math.sin(baseAngle - halfSpread) * dist;
      const x2 = sunX + Math.cos(baseAngle + halfSpread) * dist;
      const y2 = sunY + Math.sin(baseAngle + halfSpread) * dist;

      const grad = ctx.createLinearGradient(
        sunX,
        sunY,
        (x1 + x2) * 0.5,
        Math.min(H, Math.max(horizonY + H * 0.28, (y1 + y2) * 0.5))
      );
      grad.addColorStop(0, rgbStr(palette.sunCore, a));
      grad.addColorStop(0.4, rgbStr(palette.sunHaloInner, a * 0.52));
      grad.addColorStop(1, 'rgba(0,0,0,0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(sunX, sunY);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /** Renders cached crisp high-resolution cumulus cloud sprites in a single fast drawImage pass */
  private drawClouds(
    ctx: CanvasRenderingContext2D,
    W: number,
    horizonY: number,
    palette: AtmospherePalette
  ): void {
    const baseOpacity =
      this.weather === 'acik'
        ? 0.9
        : this.weather === 'sis'
          ? 0.78
          : this.weather === 'gece'
            ? 0.52
            : 0.93;
    const nightAtten = 1 - palette.nightFactor * 0.44;
    const cloudOpacityScale = Math.min(
      1.0,
      (baseOpacity + this.dynWeather.cloudDarkness * 0.12) * nightAtten
    );

    ctx.save();
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      const sprite = this.tintedCloudCanvases[c.spriteIdx];
      if (!sprite) continue;
      const cw = W * c.scaleX * (1 + this.dynWeather.cloudDarkness * 0.12);
      const ch = horizonY * c.scaleY * (1 + this.dynWeather.cloudDarkness * 0.16);
      const cx = c.x * W - cw * 0.5;
      const cy = c.y * horizonY - ch * 0.5;
      ctx.globalAlpha = Math.min(0.98, c.opacity * cloudOpacityScale);
      ctx.drawImage(sprite, cx, cy, cw, ch);
    }
    ctx.restore();
  }

  private drawBirds(
    ctx: CanvasRenderingContext2D,
    W: number,
    horizonY: number,
    palette: AtmospherePalette
  ): void {
    ctx.save();
    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      // Smooth entry & horizon-edge fade so birds never vanish abruptly at screen borders
      const edgeFadeL = Math.max(0, Math.min(1, (b.x + 0.14) / 0.24));
      const edgeFadeR = Math.max(0, Math.min(1, (1.14 - b.x) / 0.24));
      const edgeFade = Math.min(edgeFadeL, edgeFadeR);
      if (edgeFade <= 0.01) continue;

      const bx = b.x * W;
      const by = b.y * horizonY;
      const span = 5.5 * b.scale * (0.68 + 0.32 * edgeFade);
      const flap = b.glideTimer > 0 ? Math.sin(b.wingPhase) * edgeFade : -0.18;
      const tipY = flap * span * 0.52;

      const birdAlpha = b.alpha * edgeFade * edgeFade * (0.5 + palette.rimIntensity * 0.45);
      ctx.strokeStyle = rgbStr(palette.treeFoliageDark, birdAlpha);
      ctx.lineWidth = Math.max(0.85, 1.2 * b.scale);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx - span, by + tipY);
      ctx.quadraticCurveTo(bx - span * 0.45, by - span * 0.28 + tipY * 0.35, bx, by);
      ctx.quadraticCurveTo(bx + span * 0.45, by - span * 0.28 + tipY * 0.35, bx + span, by + tipY);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawRollingMeadowGround(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    horizonY: number,
    vanishX: number,
    sunX: number,
    focal: number,
    camHeight: number,
    anchorPathOffset: number,
    palette: AtmospherePalette
  ): void {
    const groundH = H - horizonY;
    const wd = this.worldDistance;
    const ridgeAmp = (0.46 + this.route.paletteTint.ridgeAmplitude * 0.55) * Math.min(38, H * 0.046);
    const steps = 72;

    // 0. Ultra-distant soft blue-hazed mountain chain behind far ridges (true aerial perspective!)
    const ultraR = Math.round(palette.mistColor[0] * 0.72 + palette.skyHorizon[0] * 0.28);
    const ultraG = Math.round(palette.mistColor[1] * 0.74 + palette.skyHorizon[1] * 0.26);
    const ultraB = Math.round(Math.min(255, palette.mistColor[2] * 0.72 + palette.skyHorizon[2] * 0.34));
    ctx.beginPath();
    ctx.moveTo(0, horizonY + 18);
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = u * W;
      const ultraRoll =
        Math.sin(u * Math.PI * 1.67 - wd * 0.0041 + 1.2) * ridgeAmp * 0.92 +
        Math.cos(u * Math.PI * 3.11 + wd * 0.0063 + 0.4) * ridgeAmp * 0.34;
      const valleyDip = 1 - Math.exp(-Math.pow((x - vanishX) / (W * 0.26), 2)) * 0.56;
      const crest = Math.max(0, (ultraRoll + ridgeAmp * 0.85) * valleyDip);
      ctx.lineTo(x, horizonY - crest);
    }
    ctx.lineTo(W, horizonY + 18);
    ctx.closePath();
    const ultraGrad = ctx.createLinearGradient(0, horizonY - ridgeAmp * 1.9, 0, horizonY + 14);
    ultraGrad.addColorStop(0, `rgba(${ultraR}, ${ultraG}, ${ultraB}, 0.62)`);
    ultraGrad.addColorStop(1, rgbStr(palette.mistColor, 0.78));
    ctx.fillStyle = ultraGrad;
    ctx.fill();

    // 1. Far evolving sunlit / moonlit / snow-covered rolling hills — incommensurate frequencies driven by worldDistance
    const farRidgePts: { x: number; y: number }[] = [];
    ctx.beginPath();
    ctx.moveTo(0, horizonY + 26);
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = u * W;
      const broadRoll =
        Math.cos((u - 0.14) * Math.PI * 1.43 + wd * 0.0087) * ridgeAmp * 0.64 +
        Math.sin(u * Math.PI * 2.19 - wd * 0.0151 + 2.8) * ridgeAmp * 0.38 +
        Math.sin(u * Math.PI * 3.77 + wd * 0.0053 + 1.1) * ridgeAmp * 0.16;
      const valleyDip = 1 - Math.exp(-Math.pow((x - vanishX) / (W * 0.25), 2)) * 0.6;
      const crestLift = Math.max(0, (broadRoll + ridgeAmp * 0.48) * valleyDip);
      const py = horizonY - crestLift;
      farRidgePts.push({ x, y: py });
      ctx.lineTo(x, py);
    }
    ctx.lineTo(W, horizonY + 26);
    ctx.closePath();

    const farHillGrad = ctx.createLinearGradient(0, horizonY - ridgeAmp * 1.25, 0, horizonY + 24);
    farHillGrad.addColorStop(0.0, rgbStr(palette.grassHighlight, 0.96));
    farHillGrad.addColorStop(0.45, rgbStr(palette.hillFar));
    farHillGrad.addColorStop(1.0, rgbStr(palette.hillMid));
    ctx.fillStyle = farHillGrad;
    ctx.fill();

    // Cool silver-blue moonlight rim highlight kissing the far hill ridge at night
    if (palette.nightFactor > 0.06) {
      ctx.save();
      ctx.strokeStyle = rgbStr(palette.moonLightColor, 0.32 * palette.nightFactor);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < farRidgePts.length; i++) {
        if (i === 0) ctx.moveTo(farRidgePts[i].x, farRidgePts[i].y);
        else ctx.lineTo(farRidgePts[i].x, farRidgePts[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Soft aerial-perspective valley haze sandwiched cleanly between far mountain ridges & mid rolling meadow
    const valleyVeilH = Math.max(24, ridgeAmp * 1.45);
    const valleyVeil = ctx.createLinearGradient(
      0,
      horizonY - valleyVeilH * 0.68,
      0,
      horizonY + valleyVeilH * 0.45
    );
    valleyVeil.addColorStop(0, rgbStr(palette.mistColor, 0));
    valleyVeil.addColorStop(0.55, rgbStr(palette.mistColor, Math.min(0.54, 0.2 + palette.mistAlpha * 0.45)));
    valleyVeil.addColorStop(1, rgbStr(palette.mistColor, 0));
    ctx.fillStyle = valleyVeil;
    ctx.fillRect(0, horizonY - valleyVeilH * 0.68, W, valleyVeilH * 1.15);

    // 2. Main expansive rolling meadow / snowfield filling the foreground
    const midRidgePts: { x: number; y: number }[] = [];
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, horizonY);
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = u * W;
      const midWave =
        Math.sin(u * Math.PI * 1.91 + wd * 0.0137 + 2.4) * ridgeAmp * 0.44 +
        Math.cos(u * Math.PI * 3.31 - wd * 0.0239 + 0.9) * ridgeAmp * 0.19;
      const valleyDip = 1 - Math.exp(-Math.pow((x - vanishX) / (W * 0.22), 2)) * 0.66;
      const py = horizonY - midWave * valleyDip;
      midRidgePts.push({ x, y: py });
      ctx.lineTo(x, py);
    }
    ctx.lineTo(W, H);
    ctx.closePath();

    const groundGrad = ctx.createLinearGradient(0, horizonY - ridgeAmp * 0.4, 0, H);
    groundGrad.addColorStop(0.0, rgbStr(palette.hillMid));
    groundGrad.addColorStop(0.18, rgbStr(palette.groundFar));
    groundGrad.addColorStop(0.56, rgbStr(palette.groundMid));
    groundGrad.addColorStop(1.0, rgbStr(palette.groundNear));
    ctx.fillStyle = groundGrad;
    ctx.fill();

    // Cached winter snow drift & crystalline frost texture tile across the ground when snowing (zero blur, 60 FPS!)
    if (palette.snowFactor > 0.03 && this.winterSnowPattern) {
      ctx.save();
      ctx.clip();
      ctx.globalAlpha = palette.snowFactor * (0.48 - palette.nightFactor * 0.18);
      ctx.fillStyle = this.winterSnowPattern;
      ctx.fillRect(0, horizonY - ridgeAmp, W, groundH + ridgeAmp + 10);
      ctx.restore();
    }

    // Subtle silver-blue moonlight edge along the foreground meadow crest at night
    if (palette.nightFactor > 0.06) {
      ctx.save();
      ctx.strokeStyle = rgbStr(palette.moonLightColor, 0.24 * palette.nightFactor);
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let i = 0; i < midRidgePts.length; i++) {
        if (i === 0) ctx.moveTo(midRidgePts[i].x, midRidgePts[i].y);
        else ctx.lineTo(midRidgePts[i].x, midRidgePts[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 3. Infinite world-anchored sunlit & cloud-shadow bands gliding smoothly across the hills (NEVER wraps!)
    ctx.save();
    for (let i = 0; i < this.shadowBands.length; i++) {
      const sb = this.shadowBands[i];
      const relZ = sb.worldZ - wd;
      if (relZ < 0.7 || relZ > 36) continue;

      const sy = horizonY + (camHeight * focal) / (relZ * 3.1);
      if (sy < horizonY - 8 || sy > H + 60) continue;

      const bandRy = Math.max(12, (groundH * 0.34) / Math.pow(relZ, 0.88));
      const depthFade =
        Math.min(1, Math.max(0, (sy - horizonY) / (groundH * 0.24))) *
        Math.min(1, Math.max(0, (36 - relZ) / 8));
      if (depthFade <= 0.02) continue;

      const driftX = (0.5 + sb.lateralOffset + Math.sin(this.windTime * 0.06 + i) * 0.04) * W;
      const rx = W * sb.widthFrac;

      if (sb.isSunlit) {
        const a = (0.1 + palette.daylightFactor * 0.09) * sb.strength * depthFade;
        ctx.fillStyle = rgbStr(palette.grassHighlight, a);
      } else {
        const a = (0.1 + palette.daylightFactor * 0.06) * sb.strength * depthFade;
        const shR = Math.round(12 + palette.snowFactor * 74);
        const shG = Math.round(48 + palette.snowFactor * 54 - palette.nightFactor * 26);
        const shB = Math.round(12 + palette.snowFactor * 124 + palette.nightFactor * 28);
        ctx.fillStyle = `rgba(${shR}, ${shG}, ${shB}, ${a.toFixed(3)})`;
      }
      ctx.beginPath();
      ctx.ellipse(driftX, sy, rx, bandRy, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 4. Subtle sunlit or moonlit sheen across distant meadow crest toward sky light source
    const sheenColor = palette.nightFactor > 0.5 ? palette.moonLightColor : palette.grassHighlight;
    const sheenStrength = palette.nightFactor > 0.5 ? 0.16 * palette.nightFactor : 0.2 * palette.rimIntensity;
    const sheenGrad = ctx.createRadialGradient(
      sunX,
      horizonY + groundH * 0.06,
      10,
      sunX,
      horizonY + groundH * 0.32,
      W * 0.56
    );
    sheenGrad.addColorStop(0, rgbStr(sheenColor, sheenStrength));
    sheenGrad.addColorStop(0.5, rgbStr(sheenColor, sheenStrength * 0.36));
    sheenGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sheenGrad;
    ctx.fillRect(0, horizonY, W, groundH);

    // 5. Realistic gently winding country dirt footpath with organic irregular grass-verge edges
    ctx.save();
    const pathSamples = 36;
    const leftEdge: { x: number; y: number }[] = [];
    const rightEdge: { x: number; y: number }[] = [];
    const innerLeft: { x: number; y: number }[] = [];
    const innerRight: { x: number; y: number }[] = [];

    for (let i = 0; i <= pathSamples; i++) {
      // Sample evenly in perspective depth from far (z=38m) to near (z=0.58m)
      const u = i / pathSamples;
      const relZ = 38 * Math.pow(0.58 / 38, u);
      const invZ = 1 / relZ;
      const y = horizonY + (camHeight * focal * invZ) / 3.1;
      const sampleWorldZ = wd + relZ;
      const curveOffset = this.getPathCenterOffset(sampleWorldZ) - anchorPathOffset;
      const cx = vanishX + curveOffset * focal * invZ * 0.46;

      // Natural country footpath width (~1.15m half-width) with organic irregular turf-verge scallops
      const baseHalfW = 1.18 * focal * invZ * 0.46;
      const leftNotch =
        1 +
        Math.sin(sampleWorldZ * 1.13) * 0.11 +
        Math.cos(sampleWorldZ * 2.47 + 0.8) * 0.06;
      const rightNotch =
        1 +
        Math.sin(sampleWorldZ * 1.29 + 2.1) * 0.11 +
        Math.cos(sampleWorldZ * 2.19 - 0.5) * 0.06;

      leftEdge.push({ x: cx - baseHalfW * leftNotch, y });
      rightEdge.push({ x: cx + baseHalfW * rightNotch, y });
      innerLeft.push({ x: cx - baseHalfW * 0.56, y });
      innerRight.push({ x: cx + baseHalfW * 0.56, y });
    }

    // Soft grassy dirt verge (outer worn grass-earth blend)
    const vergeGrad = ctx.createLinearGradient(0, horizonY, 0, H);
    vergeGrad.addColorStop(0.0, rgbStr(palette.pathColor, 0.24));
    vergeGrad.addColorStop(0.32, rgbStr(palette.pathColor, 0.62));
    vergeGrad.addColorStop(1.0, rgbStr(palette.pathColor, 0.72));
    ctx.fillStyle = vergeGrad;
    ctx.beginPath();
    ctx.moveTo(leftEdge[0].x, leftEdge[0].y);
    for (let i = 1; i <= pathSamples; i++) ctx.lineTo(leftEdge[i].x, leftEdge[i].y);
    for (let i = pathSamples; i >= 0; i--) ctx.lineTo(rightEdge[i].x, rightEdge[i].y);
    ctx.closePath();
    ctx.fill();

    // Sunlit warm trodden inner dirt path center
    const coreR = Math.min(255, palette.pathColor[0] + 18);
    const coreG = Math.min(255, palette.pathColor[1] + 14);
    const coreB = Math.min(255, palette.pathColor[2] + 8);
    const coreGrad = ctx.createLinearGradient(0, horizonY, 0, H);
    coreGrad.addColorStop(0.0, `rgba(${coreR},${coreG},${coreB},0.16)`);
    coreGrad.addColorStop(0.35, `rgba(${coreR},${coreG},${coreB},0.52)`);
    coreGrad.addColorStop(1.0, `rgba(${coreR},${coreG},${coreB},0.58)`);
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.moveTo(innerLeft[0].x, innerLeft[0].y);
    for (let i = 1; i <= pathSamples; i++) ctx.lineTo(innerLeft[i].x, innerLeft[i].y);
    for (let i = pathSamples; i >= 0; i--) ctx.lineTo(innerRight[i].x, innerRight[i].y);
    ctx.closePath();
    ctx.fill();

    // Cached organic earth-soil grain clipped strictly inside the dirt footpath (zero flat strip!)
    if (this.footpathGrainPattern && palette.snowFactor < 0.72) {
      ctx.save();
      ctx.clip();
      ctx.globalAlpha = (1 - palette.snowFactor * 0.85) * (0.42 + palette.daylightFactor * 0.24);
      ctx.fillStyle = this.footpathGrainPattern;
      ctx.fillRect(0, horizonY, W, groundH);
      ctx.restore();
    }

    // Subtle shadowed grass-tuft or frosted snowbank rim along footpath left & right borders
    ctx.strokeStyle =
      palette.snowFactor > 0.35
        ? rgbStr(palette.grassHighlight, 0.38 * palette.snowFactor)
        : rgbStr(palette.treeFoliageDark, 0.24);
    ctx.lineWidth = palette.snowFactor > 0.35 ? 2.4 : 1.4;
    ctx.beginPath();
    ctx.moveTo(leftEdge[4].x, leftEdge[4].y);
    for (let i = 5; i <= pathSamples; i++) ctx.lineTo(leftEdge[i].x, leftEdge[i].y);
    ctx.moveTo(rightEdge[4].x, rightEdge[4].y);
    for (let i = 5; i <= pathSamples; i++) ctx.lineTo(rightEdge[i].x, rightEdge[i].y);
    ctx.stroke();

    // Wind-swaying organic roadside grass tufts & sparse delicate wildflowers (STRICTLY ZERO flowers in winter!)
    const windStrLocal = this.getWindStrength();
    if (palette.snowFactor <= 0.08) {
      const tuftAlpha = 0.62 + palette.daylightFactor * 0.28;
      ctx.lineCap = 'round';
      for (let i = 11; i < pathSamples; i += 2) {
        const depthScale = Math.min(1.6, Math.max(0.28, (leftEdge[i].y - horizonY) / (groundH * 0.42)));
        const hBlade = 5.5 * depthScale;
        const sway = Math.sin(this.windTime * 2.15 + i * 0.9) * 2.6 * depthScale * windStrLocal;
        for (const side of [leftEdge[i], rightEdge[i]]) {
          const isLeft = side === leftEdge[i];
          const dir = isLeft ? -1 : 1;
          ctx.strokeStyle = i % 4 === 1 ? rgbStr(palette.treeFoliageDark, tuftAlpha * 0.85) : rgbStr(palette.treeFoliageMid, tuftAlpha * 0.8);
          ctx.lineWidth = Math.max(0.75, 1.15 * depthScale);
          ctx.beginPath();
          ctx.moveTo(side.x, side.y);
          ctx.quadraticCurveTo(side.x + sway * 0.45, side.y - hBlade * 0.55, side.x + sway + dir * hBlade * 0.32, side.y - hBlade);
          ctx.moveTo(side.x + dir * 2.2 * depthScale, side.y + 0.8 * depthScale);
          ctx.quadraticCurveTo(
            side.x + dir * 2.2 * depthScale + sway * 0.4,
            side.y - hBlade * 0.45,
            side.x + dir * 3.0 * depthScale + sway * 0.85,
            side.y - hBlade * 0.78
          );
          ctx.stroke();

          // Sparse tiny wildflowers blooming delicately every few verge tufts (warm seasons only)
          if (i % 6 === 5 && depthScale > 0.45 && palette.nightFactor < 0.65) {
            const fx = side.x + sway + dir * (hBlade * 0.34);
            const fy = side.y - hBlade * 0.96;
            ctx.fillStyle =
              (i + (isLeft ? 1 : 0)) % 3 === 0
                ? `rgba(248, 220, 128, ${(tuftAlpha * 0.9).toFixed(3)})`
                : `rgba(246, 238, 224, ${(tuftAlpha * 0.85).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(fx, fy, Math.max(1.1, 1.55 * depthScale), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    } else {
      // Winter verge: zero flowers or green grass — only frosted dry brown-grey stalks & thin snow drifts!
      const winterAlpha = 0.56 + palette.daylightFactor * 0.24;
      ctx.lineCap = 'round';
      for (let i = 11; i < pathSamples; i += 3) {
        const depthScale = Math.min(1.5, Math.max(0.3, (leftEdge[i].y - horizonY) / (groundH * 0.42)));
        const hStalk = 5.0 * depthScale;
        const sway = (Math.sin(this.windTime * 2.3 + i * 1.1) * 2.1 + this.blizzardGust * 3.4) * depthScale;
        for (const side of [leftEdge[i], rightEdge[i]]) {
          const isLeft = side === leftEdge[i];
          const dir = isLeft ? -1 : 1;
          // Thin wind-packed snow drift cushion along trail shoulder
          ctx.fillStyle = `rgba(232, 240, 248, ${(0.34 * palette.snowFactor).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(side.x + dir * 3.6 * depthScale, side.y + 0.6 * depthScale, 5.2 * depthScale, 1.5 * depthScale, 0, 0, Math.PI * 2);
          ctx.fill();

          // Dry frosted weathered brown-grey stalk poking from snow
          ctx.strokeStyle = `rgba(112, 102, 92, ${(winterAlpha * 0.78).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.7, 1.0 * depthScale);
          ctx.beginPath();
          ctx.moveTo(side.x + dir * 1.5 * depthScale, side.y);
          ctx.quadraticCurveTo(
            side.x + dir * 2.0 * depthScale + sway * 0.45,
            side.y - hStalk * 0.52,
            side.x + dir * 2.4 * depthScale + sway,
            side.y - hStalk
          );
          ctx.stroke();

          // Tiny rime-frost tip glint
          ctx.fillStyle = `rgba(236, 242, 250, ${(winterAlpha * 0.65).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(side.x + dir * 2.4 * depthScale + sway, side.y - hStalk, Math.max(0.75, 0.95 * depthScale), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 6. Crisp perspective-locked dirt-path stones & gravel grains (1:1 locked to worldDistance!)
    for (let i = 0; i < this.pathPebbles.length; i++) {
      const peb = this.pathPebbles[i];
      const relZ = peb.worldZ - wd;
      if (relZ < 0.5 || relZ > 24) continue;
      const invZ = 1 / relZ;
      const sy = horizonY + (camHeight * focal * invZ) / 3.1;
      if (sy < horizonY + 3 || sy > H + 10) continue;

      const curveOffset = this.getPathCenterOffset(peb.worldZ) - anchorPathOffset;
      const baseHalfW = 1.12 * focal * invZ * 0.46;
      const sx = vanishX + curveOffset * focal * invZ * 0.46 + peb.xFrac * baseHalfW;
      const rx = peb.rx * focal * invZ * 0.55;
      const ry = peb.ry * focal * invZ * 0.55;
      if (rx < 0.6) continue;

      const fade = Math.min(1, Math.max(0, (24 - relZ) / 8)) * Math.min(1, (relZ - 0.45) / 0.35);
      const lit = peb.tone > 0.5;
      ctx.fillStyle = lit
        ? `rgba(${Math.min(255, palette.pathColor[0] + 44)},${Math.min(
            255,
            palette.pathColor[1] + 38
          )},${Math.min(255, palette.pathColor[2] + 28)},${(0.55 * fade).toFixed(3)})`
        : `rgba(${Math.max(12, palette.pathColor[0] - 48)},${Math.max(
            12,
            palette.pathColor[1] - 44
          )},${Math.max(10, palette.pathColor[2] - 36)},${(0.52 * fade).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawDustPuffs(ctx: CanvasRenderingContext2D, palette: AtmospherePalette): void {
    if (this.dustPuffs.length === 0) return;
    ctx.save();
    for (let i = 0; i < this.dustPuffs.length; i++) {
      const p = this.dustPuffs[i];
      const t = p.life / p.maxLife;
      const env = Math.sin(t * Math.PI);
      const a = p.alpha * env * (0.42 + palette.rimIntensity * 0.52);

      ctx.fillStyle = rgbStr(palette.dustColor, a * 0.55);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawSunMotes(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    sunX: number,
    sunY: number,
    palette: AtmospherePalette
  ): void {
    // Zero pollen motes in Winter/Snow!
    if (palette.snowFactor > 0.08) return;
    const moteVisibility =
      (0.16 + palette.rimIntensity * 0.62) * Math.max(0.25, 1 - this.dynWeather.rainIntensity * 0.72);

    ctx.save();
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      const mx = m.x * W;
      const my = m.y * H;
      const dist = Math.hypot(mx - sunX, my - sunY) / Math.max(W, H);
      const glowBoost = Math.max(0.28, 1.25 - dist * 1.2);
      const pulse = 0.55 + 0.45 * Math.sin(this.windTime * 1.5 + m.phase);
      const alpha = Math.min(0.52, 0.24 * moteVisibility * glowBoost * pulse * m.depth);

      const r = m.size * m.depth;
      ctx.fillStyle = rgbStr(palette.sunCore, alpha);
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawRain(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    palette: AtmospherePalette
  ): void {
    const intensity = this.dynWeather.rainIntensity;
    const windStr = this.getWindStrength();
    const activeDrops = Math.floor(this.rainDrops.length * Math.min(1, intensity * 1.2));

    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < activeDrops; i++) {
      const r = this.rainDrops[i];
      const x = r.x * W;
      const y = r.y * H;
      const slant = r.len * (0.14 + windStr * 0.08);
      const alpha = r.alpha * intensity * (0.62 + palette.rimIntensity * 0.45);

      ctx.strokeStyle = rgbStr(palette.cloudLit, Math.min(0.32, alpha));
      ctx.lineWidth = 0.65 + r.depth * 0.45;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + slant, y + r.len);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Renders 2-depth-layer wind-drifting snow, blizzard gusts (35°–55° slant) & ground spindrift (zero blur!) */
  private drawSnow(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    horizonY: number,
    palette: AtmospherePalette
  ): void {
    const intensity = this.dynWeather.snowIntensity;
    if (intensity <= 0.01 || !this.snowFlakeSprite) return;

    const activeCount = Math.floor(this.snowFlakes.length * Math.min(1, intensity * 1.15));
    const nightDim = 1 - palette.nightFactor * 0.22;
    const gust = this.blizzardGust;
    const slantAngle = Math.atan(0.28 + gust * 1.08); // ~16° calm -> ~38°–54° during tipi gusts

    ctx.save();
    for (let i = 0; i < activeCount; i++) {
      const sf = this.snowFlakes[i];
      const x = sf.x * W;
      const y = sf.y * H;
      const d = sf.r * 2.3;
      ctx.globalAlpha = Math.min(0.95, sf.alpha * intensity * nightDim);

      if (gust > 0.14) {
        // Subtle wind-streak stretch along exact blizzard angle (feels like living tipi!)
        const stretch = 1 + gust * (sf.layer === 1 ? 0.68 : 0.44);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(slantAngle - Math.PI * 0.5);
        ctx.drawImage(this.snowFlakeSprite, -d * 0.5 * stretch, -d * 0.44, d * stretch, d * 0.88);
        ctx.restore();
      } else {
        ctx.drawImage(this.snowFlakeSprite, x - d * 0.5, y - d * 0.5, d, d);
      }
    }

    // Ground-hugging translucent spindrift (yerden savrulan ince kar tozu) — STRICTLY outdoors!
    const isOpenOutdoorSnow =
      this.displayedView === 'walking' ||
      this.displayedView === 'agac_golgesi' ||
      this.displayedView === 'magara' ||
      this.displayedView === 'magara_first_person';
    if (isOpenOutdoorSnow && this.spindriftSprite && intensity > 0.14) {
      const groundH = Math.max(40, H - horizonY);
      const driftVisibility = intensity * (0.28 + gust * 0.85) * nightDim;
      for (let i = 0; i < this.spindriftWaves.length; i++) {
        const sw = this.spindriftWaves[i];
        const wx = sw.x * W;
        const wy = horizonY + sw.yFrac * groundH + Math.sin(this.windTime * 1.6 + sw.phase) * 4;
        const ww = sw.lenFrac * W * (0.85 + gust * 0.55);
        const wh = sw.hPx * (0.55 + sw.yFrac * 0.7);
        ctx.globalAlpha = Math.min(0.42, sw.alpha * driftVisibility);
        ctx.drawImage(this.spindriftSprite, wx - ww * 0.5, wy - wh * 0.5, ww, wh);
      }
    }
    ctx.restore();
  }

  /** Renders rare, subtle dry-weather Anatolian steppe dust wisps lifting off the dirt path (zero blur!) */
  private drawDryDustGust(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    horizonY: number,
    palette: AtmospherePalette
  ): void {
    if (!this.dryDustActive || !this.dustWispSprite || this.dryDustWisps.length === 0) return;
    if (palette.snowFactor > 0.08) return;

    const u = Math.max(0, Math.min(1, this.dryDustAge / Math.max(0.1, this.dryDustDur)));
    const env = Math.sin(u * Math.PI);
    if (env <= 0.01) return;

    const groundH = Math.max(40, H - horizonY);
    const lightTone = 0.55 + palette.daylightFactor * 0.45 - palette.nightFactor * 0.35;

    ctx.save();
    for (let i = 0; i < this.dryDustWisps.length; i++) {
      const w = this.dryDustWisps[i];
      if (this.dryDustAge < w.delay) continue;
      const localU = Math.min(1, (this.dryDustAge - w.delay) / Math.max(0.2, this.dryDustDur - w.delay));
      const localEnv = Math.sin(localU * Math.PI);
      const wx = w.x * W;
      const wy = horizonY + w.yFrac * groundH;
      const rw = w.rxFrac * W * (0.85 + localU * 0.55);
      const rh = w.ryFrac * groundH * (0.85 + localU * 0.45);
      ctx.globalAlpha = Math.min(0.28, w.alpha * localEnv * env * lightTone);
      ctx.drawImage(this.dustWispSprite, wx - rw, wy - rh, rw * 2, rh * 2);
    }
    ctx.restore();
  }

  /** Renders 5 rare, softly pulsing fireflies drifting lazily over non-winter night meadows */
  private drawNightFireflies(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    palette: AtmospherePalette
  ): void {
    if (!this.fireflySprite || palette.snowFactor > 0.08) return;
    const nightVis = Math.max(0, (palette.nightFactor - 0.3) / 0.7);
    if (nightVis <= 0.02) return;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < this.fireflies.length; i++) {
      const ff = this.fireflies[i];
      // Slow natural bioluminescent pulse (fades gently in and out)
      const wave = 0.5 + 0.5 * Math.sin(this.windTime * ff.pulseFreq * Math.PI * 2 + ff.pulsePhase);
      const pulse = Math.pow(wave, 2.2);
      const alpha = nightVis * (0.08 + 0.86 * pulse);
      if (alpha <= 0.02) continue;

      const fx = ff.x * W;
      const fy = ff.y * H;
      const sz = ff.size * (0.78 + 0.36 * pulse);
      ctx.globalAlpha = Math.min(0.92, alpha);
      ctx.drawImage(this.fireflySprite, fx - sz * 0.5, fy - sz * 0.5, sz, sz);
    }
    ctx.restore();
  }

  /** Renders a single wind-borne dry leaf drifting gently across outdoor scenes */
  private drawDriftingLeaf(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    palette: AtmospherePalette
  ): void {
    const lf = this.driftingLeaf;
    if (!lf) return;

    const lx = lf.x * W;
    const ly = lf.y * H;
    const edgeFade =
      Math.min(1, Math.max(0, (lf.x + 0.04) / 0.12)) *
      Math.min(1, Math.max(0, (1.06 - lf.x) / 0.14)) *
      Math.min(1, Math.max(0, (1.04 - lf.y) / 0.14));
    if (edgeFade <= 0.01) return;

    const nightDim = 1 - palette.nightFactor * 0.56;
    const wWarm = lf.hueWarmth;
    const baseR = Math.round((132 + wWarm * 58) * nightDim);
    const baseG = Math.round((106 + wWarm * 26) * nightDim);
    const baseB = Math.round((56 - wWarm * 14) * nightDim);
    const rimR = Math.min(255, Math.round((194 + wWarm * 44) * nightDim));
    const rimG = Math.min(255, Math.round((154 + wWarm * 36) * nightDim));
    const rimB = Math.min(255, Math.round((84 + wWarm * 12) * nightDim));

    const rot = Math.sin(lf.spinPhase) * 0.85 + lf.spinPhase * 0.35;
    const tiltScaleY = 0.42 + 0.58 * Math.abs(Math.cos(lf.tumblePhase));
    const sz = lf.size;

    ctx.save();
    ctx.globalAlpha = 0.82 * edgeFade;
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.scale(1, tiltScaleY);

    // Pointed organic dry leaf silhouette
    const lg = ctx.createLinearGradient(-sz, -sz * 0.4, sz, sz * 0.4);
    lg.addColorStop(0, `rgb(${rimR},${rimG},${rimB})`);
    lg.addColorStop(0.55, `rgb(${baseR},${baseG},${baseB})`);
    lg.addColorStop(1, `rgb(${Math.round(baseR * 0.65)},${Math.round(baseG * 0.6)},${Math.round(baseB * 0.55)})`);

    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.moveTo(-sz * 1.05, 0);
    ctx.quadraticCurveTo(-sz * 0.15, -sz * 0.62, sz * 1.05, 0);
    ctx.quadraticCurveTo(-sz * 0.15, sz * 0.62, -sz * 1.05, 0);
    ctx.closePath();
    ctx.fill();

    // Fine dry midrib vein & tiny stem
    ctx.strokeStyle = `rgba(${Math.round(baseR * 0.45)},${Math.round(baseG * 0.38)},${Math.round(baseB * 0.3)},0.7)`;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(-sz * 1.28, sz * 0.08);
    ctx.quadraticCurveTo(-sz * 0.2, -sz * 0.04, sz * 0.92, 0);
    ctx.stroke();

    ctx.restore();
  }

  /**
   * Applies ultra-lightweight, zero-blur atmospheric color grading tailored to time of day,
   * weather, and scene interiority (amber dawn, natural crisp midday, golden-copper dusk,
   * deep indigo night, and intimate warm stone-cell ambiance).
   */
  private applyAtmosphericColorGrade(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    palette: AtmospherePalette
  ): void {
    ctx.save();

    if (
      this.displayedView === 'dergah_hucresi' ||
      this.displayedView === 'dergah_first_person'
    ) {
      // Warm dim hearth/candle balance by day; deep cool charcoal-indigo support at night
      const cellGrad = ctx.createLinearGradient(0, 0, W, H);
      const dayWarmA = 0.036 * (1 - palette.nightFactor * 0.85);
      const nightCoolA = 0.085 * palette.nightFactor;
      cellGrad.addColorStop(0, `rgba(8, 12, 24, ${(dayWarmA + nightCoolA).toFixed(3)})`);
      cellGrad.addColorStop(
        0.5,
        palette.nightFactor > 0.35
          ? `rgba(10, 16, 32, ${(nightCoolA * 0.55).toFixed(3)})`
          : `rgba(186, 122, 54, ${(dayWarmA * 0.72).toFixed(3)})`
      );
      cellGrad.addColorStop(1, `rgba(6, 10, 20, ${(dayWarmA + nightCoolA * 1.15).toFixed(3)})`);
      ctx.fillStyle = cellGrad;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      return;
    }

    const nightF = palette.nightFactor;
    const goldenF = Math.max(0, 1 - Math.abs(palette.daylightFactor - 0.42) * 2.4) * (1 - nightF * 0.85);
    const middayF = Math.max(0, (palette.daylightFactor - 0.65) / 0.35) * (1 - nightF);
    const rainCool = this.dynWeather.rainIntensity * 0.45 + palette.snowFactor * 0.35;

    if (nightF > 0.12) {
      // Deep tranquil indigo-slate moonlight grade
      const nGrad = ctx.createLinearGradient(0, 0, 0, H);
      nGrad.addColorStop(0, `rgba(16, 26, 54, ${(0.068 * nightF).toFixed(3)})`);
      nGrad.addColorStop(0.6, `rgba(20, 32, 58, ${(0.036 * nightF).toFixed(3)})`);
      nGrad.addColorStop(1, `rgba(10, 16, 30, ${(0.062 * nightF).toFixed(3)})`);
      ctx.fillStyle = nGrad;
      ctx.fillRect(0, 0, W, H);
    }

    if (goldenF > 0.05 && rainCool < 0.65) {
      // Subtle amber-copper dawn & golden-hour warmth
      const gAlpha = 0.058 * goldenF * (1 - rainCool * 0.7);
      const gGrad = ctx.createLinearGradient(0, 0, 0, H);
      gGrad.addColorStop(0, `rgba(246, 174, 88, ${(gAlpha * 0.85).toFixed(3)})`);
      gGrad.addColorStop(0.52, `rgba(232, 146, 72, ${(gAlpha * 0.65).toFixed(3)})`);
      gGrad.addColorStop(1, `rgba(48, 34, 24, ${(gAlpha * 0.45).toFixed(3)})`);
      ctx.fillStyle = gGrad;
      ctx.fillRect(0, 0, W, H);
    } else if (middayF > 0.08 && rainCool < 0.5) {
      // Clean crisp natural daylight top-sky lift
      const mGrad = ctx.createLinearGradient(0, 0, 0, H);
      mGrad.addColorStop(0, `rgba(224, 240, 255, ${(0.028 * middayF).toFixed(3)})`);
      mGrad.addColorStop(1, `rgba(244, 236, 214, ${(0.022 * middayF).toFixed(3)})`);
      ctx.fillStyle = mGrad;
      ctx.fillRect(0, 0, W, H);
    }

    if (rainCool > 0.08) {
      // Subtle slate-cool overcast balance in rain or snow
      ctx.fillStyle = `rgba(36, 48, 62, ${(0.045 * Math.min(1, rainCool)).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }

    ctx.restore();
  }
}
