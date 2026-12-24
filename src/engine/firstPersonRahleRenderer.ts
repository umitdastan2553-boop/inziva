import { ActiveRestPose } from '../types/menzil';
import { AtmospherePalette } from './atmosphere';
import {
  CandleRenderState,
  drawDergahBeeswaxCandle,
  drawPhotoCandleWallHalo,
  drawPhotoSeatedBeeswaxCandle,
  sampleCandleFlicker,
} from './candleRenderer';
import {
  drawPhotoDergahHearthFire,
  stepAndDrawDergahDaytimeCloudShadow,
  stepAndDrawDergahWindowGlassRain,
} from './dergahCellRenderer';
import { stepAudioReactivity } from '../utils/audioReactivity';
import {
  drawAnimatedFirstPersonTesbih,
  drawOpaqueFirstPersonArmAndHand,
} from './firstPersonOutdoorRenderer';
import { getCachedImage } from './imageCache';
import { prefersReducedMotion } from './natureLifeRenderer';
import { RAHLE_BOOK_CORNERS, RahleWritingController } from './rahleWritingSystem';
import { computeFireFlicker } from './restSceneRenderer';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutQuad(t: number): number {
  const x = clamp01(t);
  return 1 - (1 - x) * (1 - x);
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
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

export interface FirstPersonAudioHooks {
  onPageTurn?: () => void;
  onPenScratch?: () => void;
  onInkDip?: () => void;
  onBookCover?: (opening: boolean) => void;
  onBookFlip?: (fast?: boolean) => void;
  onTesbihBead?: () => void;
}

export interface FirstPersonRenderParams {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  dpr: number;
  isPortrait: boolean;
  sidebarOffsetPx: number;
  windTime: number;
  rainIntensity: number;
  snowIntensity: number;
  activePose: ActiveRestPose;
  isActivityRunning: boolean;
  isSleeping: boolean;
  tesbihPhase: number;
  tesbihActive: number;
  tesbihBeadProgress?: number;
  tesbihPullPulse?: number;
  candleState: CandleRenderState;
  palette: AtmospherePalette;
  drawSkyBackdrop: () => void;
  drawExteriorRain: () => void;
  drawExteriorSnow: () => void;
  onPhotoBounds?: (
    imgX: number,
    imgY: number,
    drawW: number,
    drawH: number,
    nightF: number,
    goldenF: number
  ) => void;
}

type HandGripMode =
  | 'rest'
  | 'trace'
  | 'pinch'
  | 'pen'
  | 'hold_book'
  | 'hold_edge'
  | 'tesbih'
  | 'warm';

interface HandPose {
  /** Normalized desk-space U (-0.5..+0.5 across desk width) */
  u: number;
  /** Normalized desk-space V (0 = far back edge, 1 = near front edge) */
  v: number;
  /** Hand rotation in radians */
  angle: number;
  /** 0..1 elevation above desk surface (controls shadow offset & softness) */
  lift: number;
  grip: HandGripMode;
}

interface BookVolumeSpec {
  id: 'bordo' | 'yesil' | 'taba';
  coverLight: string;
  coverMid: string;
  coverDark: string;
  spineGold: string;
  ribbonColor: string;
  borderColor: string;
  headingColor: string;
  paperTint: [number, number, number];
  pageStyle: 'classical' | 'hashiye' | 'verse';
  pageSeed: number;
}

interface NotebookLine {
  row: number;
  progress: number;
  writtenAt: number;
  seed: number;
}

type StudyState =
  | 'READING'
  | 'MAIN_PAGE_REACH'
  | 'MAIN_PAGE_TURN'
  | 'MAIN_PAGE_SMOOTH'
  | 'WRITE_PICK_PEN'
  | 'WRITE_DIP_INK'
  | 'WRITE_NB_FLIP'
  | 'WRITE_LINE'
  | 'WRITE_GLANCE_PAUSE'
  | 'WRITE_RETURN_PEN'
  | 'SWAP_REACH_EDGES'
  | 'SWAP_CLOSE_MAIN'
  | 'SWAP_SLIDE_OLD_TO_STACK'
  | 'SWAP_PICK_NEW_FROM_STACK'
  | 'SWAP_OPEN_NEW_MAIN'
  | 'SWAP_SMOOTH_NEW_PAGES';

interface DeskPoint {
  x: number;
  y: number;
  /** Perspective scale factor (1.0 at far back edge -> ~1.55 at near front edge) */
  s: number;
  /** Width of desk at this V row */
  rowW: number;
}

interface DeskLayout {
  cx: number;
  topY: number;
  botY: number;
  wTop: number;
  wBot: number;
  h: number;
  isPortrait: boolean;
  /** Perspective projection from desk-normalized (u ∈ [-0.5, 0.5], v ∈ [0, 1]) to screen pixels */
  project: (u: number, v: number) => DeskPoint;
  // Normalized desk coordinates for major props (all projected dynamically in true 1-point perspective!)
  mainBookUV: { u: number; vTop: number; vBot: number; halfDU: number };
  stackUV: { u: number; vCenter: number; du: number; dv: number };
  notebookUV: { u: number; vTop: number; vBot: number; halfDU: number };
  hokkaUV: { u: number; v: number };
  maktaUV: { u: number; v: number };
  candleUV: { u: number; v: number; scaleDH: number };
}

interface CachedSurface {
  canvas: HTMLCanvasElement;
  key: string;
}

// ============================================================================
// SHARED OFFSCREEN RADIAL LIGHT & VIGNETTE SPRITES (ZERO ctx.filter / ZERO blur!)
// ============================================================================
let cachedWarmGlow: HTMLCanvasElement | null = null;
let cachedEmberGlow: HTMLCanvasElement | null = null;
let cachedSleepVignette: HTMLCanvasElement | null = null;
let cachedCandleCoreGlow: HTMLCanvasElement | null = null;
let cachedCoolDayGlow: HTMLCanvasElement | null = null;
let cachedMoonWindowGlow: HTMLCanvasElement | null = null;
let cachedStormWindowGlow: HTMLCanvasElement | null = null;
let cachedGoldMoteSprite: HTMLCanvasElement | null = null;

function getWarmGlowSprite(): HTMLCanvasElement {
  if (cachedWarmGlow) return cachedWarmGlow;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 4, h, h, h);
    grad.addColorStop(0.0, 'rgba(255, 218, 132, 0.74)');
    grad.addColorStop(0.28, 'rgba(248, 162, 60, 0.36)');
    grad.addColorStop(0.62, 'rgba(208, 98, 24, 0.13)');
    grad.addColorStop(1.0, 'rgba(150, 56, 10, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedWarmGlow = c;
  return c;
}

function getEmberGlowSprite(): HTMLCanvasElement {
  if (cachedEmberGlow) return cachedEmberGlow;
  const s = 192;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 3, h, h, h);
    grad.addColorStop(0.0, 'rgba(255, 128, 42, 0.70)');
    grad.addColorStop(0.35, 'rgba(222, 74, 20, 0.34)');
    grad.addColorStop(0.72, 'rgba(150, 38, 10, 0.10)');
    grad.addColorStop(1.0, 'rgba(90, 20, 6, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedEmberGlow = c;
  return c;
}

function getSleepVignetteSprite(): HTMLCanvasElement {
  if (cachedSleepVignette) return cachedSleepVignette;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(s * 0.5, s * 0.5, s * 0.16, s * 0.5, s * 0.5, s * 0.68);
    grad.addColorStop(0.0, 'rgba(8, 6, 4, 0.08)');
    grad.addColorStop(0.55, 'rgba(8, 6, 4, 0.38)');
    grad.addColorStop(0.86, 'rgba(6, 4, 3, 0.74)');
    grad.addColorStop(1.0, 'rgba(4, 3, 2, 0.90)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedSleepVignette = c;
  return c;
}

function getCandleCoreGlowSprite(): HTMLCanvasElement {
  if (cachedCandleCoreGlow) return cachedCandleCoreGlow;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 2, h, h, h);
    grad.addColorStop(0.0, 'rgba(255, 250, 224, 0.92)');
    grad.addColorStop(0.24, 'rgba(255, 214, 118, 0.58)');
    grad.addColorStop(0.58, 'rgba(242, 146, 44, 0.18)');
    grad.addColorStop(1.0, 'rgba(180, 74, 14, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedCandleCoreGlow = c;
  return c;
}

function getCoolDayGlowSprite(): HTMLCanvasElement {
  if (cachedCoolDayGlow) return cachedCoolDayGlow;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 4, h, h, h);
    grad.addColorStop(0.0, 'rgba(232, 242, 255, 0.62)');
    grad.addColorStop(0.38, 'rgba(198, 220, 246, 0.28)');
    grad.addColorStop(0.74, 'rgba(176, 202, 232, 0.08)');
    grad.addColorStop(1.0, 'rgba(150, 180, 215, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedCoolDayGlow = c;
  return c;
}

function getMoonWindowGlowSprite(): HTMLCanvasElement {
  if (cachedMoonWindowGlow) return cachedMoonWindowGlow;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 4, h, h, h);
    grad.addColorStop(0.0, 'rgba(182, 208, 255, 0.65)');
    grad.addColorStop(0.36, 'rgba(112, 148, 224, 0.30)');
    grad.addColorStop(0.72, 'rgba(66, 94, 174, 0.10)');
    grad.addColorStop(1.0, 'rgba(38, 56, 120, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedMoonWindowGlow = c;
  return c;
}

function getStormWindowGlowSprite(): HTMLCanvasElement {
  if (cachedStormWindowGlow) return cachedStormWindowGlow;
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 4, h, h, h);
    grad.addColorStop(0.0, 'rgba(168, 186, 204, 0.44)');
    grad.addColorStop(0.45, 'rgba(112, 134, 156, 0.22)');
    grad.addColorStop(0.8, 'rgba(72, 92, 114, 0.08)');
    grad.addColorStop(1.0, 'rgba(48, 66, 86, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedStormWindowGlow = c;
  return c;
}

function getGoldMoteSprite(): HTMLCanvasElement {
  if (cachedGoldMoteSprite) return cachedGoldMoteSprite;
  const s = 32;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, 0.5, h, h, h);
    grad.addColorStop(0.0, 'rgba(255, 244, 206, 0.95)');
    grad.addColorStop(0.35, 'rgba(248, 212, 136, 0.52)');
    grad.addColorStop(0.75, 'rgba(232, 174, 88, 0.12)');
    grad.addColorStop(1.0, 'rgba(210, 146, 56, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedGoldMoteSprite = c;
  return c;
}

let cachedSoftHandShadow: HTMLCanvasElement | null = null;
function getSoftHandShadowSprite(): HTMLCanvasElement {
  if (cachedSoftHandShadow) return cachedSoftHandShadow;
  const s = 192;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  if (g) {
    const h = s * 0.5;
    const grad = g.createRadialGradient(h, h, h * 0.1, h, h, h);
    grad.addColorStop(0.0, 'rgba(10, 7, 4, 0.58)');
    grad.addColorStop(0.45, 'rgba(12, 8, 5, 0.34)');
    grad.addColorStop(0.78, 'rgba(14, 10, 6, 0.10)');
    grad.addColorStop(1.0, 'rgba(14, 10, 6, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  }
  cachedSoftHandShadow = c;
  return c;
}

interface PhotoHearthSpark {
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  wobblePhase: number;
}

interface PhotoDustMote {
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  freq: number;
  alpha: number;
}


/**
 * Isolated First-Person "Rahle Başı" Controller & Renderer.
 * Seated eye-level (~38° downward single-point perspective), full human-scale 3D books,
 * anatomical hands with dark wool cübbe sleeves, real-time wet ink writing, and SWAP_MAIN_BOOK.
 */
export class FirstPersonRahleController {
  // 2.5D Panoramic Look-Around camera state (damped spring-ease, never snaps)
  private yaw = 0; // -1 (left fireplace/window) .. 0 (rahle center) .. +1 (right cloak/bed/chest)
  private pitch = 0; // -0.28 (up toward stone wall/niche) .. +0.28 (down into rahle)
  private targetYaw = 0;
  private targetPitch = 0;
  private userHasPanned = false;
  private sleepLookT = 0;

  // High-resolution 16:9 /rahle-bg.jpg + transparent /sag-el.png & /sol-el.png atmospheric particles
  private photoSparks: PhotoHearthSpark[] = [];
  private photoDustMotes: PhotoDustMote[] = [];

  // Photo-mode realistic feathered parchment, live calligraphy ink & calm 4-state hand controller
  private rahleWriting = new RahleWritingController();
  private photoPageTurnT = -1; // -1 = resting flat, 0..1 = actively turning right -> left

  // Smoothed normalized image coordinates for pen tip (right hand) & fingertip rest (left hand)
  private photoPenX = 0.692;
  private photoPenY = 0.825;
  private photoPenRot = 0.03;
  private photoPenLift = 0.05;
  private photoLeftX = 0.350;
  private photoLeftY = 0.820;
  private photoLeftRot = 0;
  private photoLeftLift = 0.02;

  // Offscreen static caches (rebuilt ONLY on resize or daylight quantization change!)
  private roomCache: CachedSurface | null = null;
  private deskCache: CachedSurface | null = null;

  constructor() {
    this.initPhotoAtmosphericParticles();
  }

  private initPhotoAtmosphericParticles(): void {
    const rand = createSeededRand(73219);
    // 5 subtle rising sparks inside the center stone hearth (x: 0.445–0.560, y: 0.340–0.560)
    this.photoSparks = [];
    for (let i = 0; i < 5; i++) {
      this.photoSparks.push({
        nx: 0.470 + rand() * 0.064,
        ny: 0.485 + rand() * 0.040,
        vx: (rand() - 0.5) * 0.008,
        vy: -(0.042 + rand() * 0.036),
        age: rand() * 2.2,
        life: 1.5 + rand() * 1.35,
        size: 1.6 + rand() * 1.7,
        wobblePhase: rand() * Math.PI * 2,
      });
    }

    // 12 sparse, slow-drifting semi-transparent golden dust motes floating near left window & right candle
    this.photoDustMotes = [];
    for (let i = 0; i < 12; i++) {
      const nearWindow = i < 6;
      this.photoDustMotes.push({
        nx: nearWindow ? 0.11 + rand() * 0.28 : 0.60 + rand() * 0.32,
        ny: 0.07 + rand() * 0.56,
        vx: (nearWindow ? 0.0022 : -0.0014) + (rand() - 0.5) * 0.004,
        vy: -(0.0015 + rand() * 0.0036),
        size: 2.8 + rand() * 3.8,
        phase: rand() * Math.PI * 2,
        freq: 0.42 + rand() * 0.58,
        alpha: 0.16 + rand() * 0.20,
      });
    }
  }

  // Study State Machine
  private state: StudyState = 'READING';
  private stateTime = 0;
  private stateDur = 1.0;

  // Irregular organic timers (never robotic!)
  private nextMainPageTimer = randRange(14, 24);
  private nextWriteTimer = randRange(25, 42);
  private nextBookSwapTimer = randRange(75, 125);

  // Reading line tracker
  private readPageSide: 0 | 1 = 0; // 0 = right page, 1 = left page
  private readRow = 0;
  private readRowProgress = 0;
  private isTracingLine = true;
  private traceToggleTimer = randRange(5.0, 9.5);

  // 3 Distinct Classical Leather Volumes (Bordo, Nefti Yeşil, Eskitme Taba)
  private volumes: BookVolumeSpec[] = [
    {
      id: 'bordo',
      coverLight: '#6b272a',
      coverMid: '#4f1b1e',
      coverDark: '#2f0e11',
      spineGold: '#d2aa5c',
      ribbonColor: '#962226',
      borderColor: 'rgba(154, 48, 40, 0.56)',
      headingColor: 'rgba(152, 36, 28, 0.84)',
      paperTint: [238, 222, 186],
      pageStyle: 'classical',
      pageSeed: 101,
    },
    {
      id: 'yesil',
      coverLight: '#28523e',
      coverMid: '#1a3b2c',
      coverDark: '#0f241a',
      spineGold: '#cfa85c',
      ribbonColor: '#c49642',
      borderColor: 'rgba(42, 92, 64, 0.56)',
      headingColor: 'rgba(34, 88, 58, 0.84)',
      paperTint: [234, 222, 190],
      pageStyle: 'hashiye',
      pageSeed: 307,
    },
    {
      id: 'taba',
      coverLight: '#8c582e',
      coverMid: '#6b3f1e',
      coverDark: '#41230f',
      spineGold: '#d6b064',
      ribbonColor: '#254c5c',
      borderColor: 'rgba(136, 78, 34, 0.55)',
      headingColor: 'rgba(128, 52, 24, 0.82)',
      paperTint: [240, 224, 184],
      pageStyle: 'verse',
      pageSeed: 521,
    },
  ];

  /** Index in `volumes` currently open in the center of the rahle */
  private mainVolumeIdx = 0;
  /** Ordered indices in `volumes` currently resting in the left stack (bottom -> top) */
  private stackOrder: [number, number] = [1, 2];

  // Main book dynamic animation parameters
  private mainPageTurnT = 0; // 0 = flat, 0..1 = right-to-left 3D curling page
  private mainOpenT = 1; // 1 = fully open spread, 0 = closed leather cover
  /** Swap transit state: null when resting in center, otherwise moving between center & left stack */
  private swapTransitBookIdx: number | null = null;
  private swapTransitT = 0; // 0 = center main slot, 1 = left stack top slot
  private swapLiftT = 0; // 0..1 vertical elevation arc while carrying volume

  // Notebook / Mecmûa real-time ink state
  private nbPageSeed = 701;
  private nbPageTurnT = 0;
  private nbLines: NotebookLine[] = [
    { row: 0, progress: 1, writtenAt: -100, seed: 11 },
    { row: 1, progress: 1, writtenAt: -100, seed: 23 },
    { row: 2, progress: 1, writtenAt: -100, seed: 37 },
  ];
  private activeWriteRow = 3;
  private writeLinesLeftInBurst = 1;
  private writeDidSecondDip = false;
  private penScratchAccum = 0;

  // Pen & Inkwell live state
  private penInHand = false;
  private penInkWetness = 0;
  private inkRippleAge = 99;
  private soundFiredInState = false;

  // Smooth continuous hands in desk-space (u, v) — never teleport!
  private leftHand: HandPose = { u: -0.17, v: 0.78, angle: 0.18, lift: 0.02, grip: 'hold_book' };
  private rightHand: HandPose = { u: 0.14, v: 0.84, angle: -0.18, lift: 0.02, grip: 'rest' };
  private handRetractT = 0;

  // First-person Tesbih pendulum physics
  private tesbihPendulumAngle = 0;
  private tesbihPendulumVel = 0;
  private lastTesbihSin = 0;

  // First-person Campfire warming rhythm
  private fpFireWarmPhase = 0;
  private currentWindTime = 0;

  // ===========================================================================
  // PUBLIC 2.5D PAN CONTROLS (PRESERVES EXISTING API CONTRACT 100%)
  // ===========================================================================
  public panByPixels(dx: number, dy: number, W: number, H: number): void {
    const scaleX = 1.6 / Math.max(320, W);
    const scaleY = 1.05 / Math.max(420, H);
    this.targetYaw = clamp(this.targetYaw - dx * scaleX, -1.0, 1.0);
    this.targetPitch = clamp(this.targetPitch - dy * scaleY, -0.28, 0.28);
    this.userHasPanned = Math.abs(this.targetYaw) > 0.04 || Math.abs(this.targetPitch) > 0.04;
  }

  public resetView(): void {
    this.targetYaw = 0;
    this.targetPitch = 0;
    this.userHasPanned = false;
  }

  public isPannedAway(): boolean {
    return (
      Math.abs(this.yaw) > 0.09 ||
      Math.abs(this.pitch) > 0.08 ||
      Math.abs(this.targetYaw) > 0.09 ||
      Math.abs(this.targetPitch) > 0.08
    );
  }

  // ===========================================================================
  // SIMULATION STEP (60 FPS, ZERO REACT RE-RENDERS)
  // ===========================================================================
  public step(
    dt: number,
    windTime: number,
    activePose: ActiveRestPose,
    isActivityRunning: boolean,
    isSleeping: boolean,
    tesbihPhase: number,
    audio: FirstPersonAudioHooks,
    sessionProgress = 0
  ): void {
    this.currentWindTime = windTime;
    this.inkRippleAge += dt;

    // Step sparse hearth sparks & floating dust motes (0 allocations, 60 FPS)
    const dustSpeed = isSleeping ? 0.45 : isActivityRunning ? 1.0 : 0.72;
    for (let i = 0; i < this.photoSparks.length; i++) {
      const sp = this.photoSparks[i];
      sp.age += dt;
      if (sp.age >= sp.life) {
        sp.age = 0;
        sp.life = 1.45 + Math.random() * 1.4;
        sp.nx = 0.468 + Math.random() * 0.066;
        sp.ny = 0.488 + Math.random() * 0.036;
        sp.vx = (Math.random() - 0.5) * 0.008;
        sp.vy = -(0.040 + Math.random() * 0.038);
        sp.size = 1.6 + Math.random() * 1.7;
        sp.wobblePhase = Math.random() * Math.PI * 2;
      } else {
        sp.nx += (sp.vx + Math.sin(windTime * 3.4 + sp.wobblePhase) * 0.0055) * dt;
        sp.ny += sp.vy * dt;
      }
    }
    for (let i = 0; i < this.photoDustMotes.length; i++) {
      const m = this.photoDustMotes[i];
      m.nx += (m.vx + Math.sin(windTime * 0.36 + m.phase) * 0.0020) * dt * dustSpeed;
      m.ny += (m.vy + Math.cos(windTime * 0.29 + m.phase * 1.3) * 0.0014) * dt * dustSpeed;
      if (m.ny < 0.04) {
        m.ny = 0.66;
        m.nx = i < 6 ? 0.11 + ((m.nx * 1.7 + 0.07) % 0.28) : 0.60 + ((m.nx * 1.7 + 0.11) % 0.32);
      }
      if (m.nx < 0.06) m.nx = 0.92;
      if (m.nx > 0.95) m.nx = 0.10;
    }

    // 1. Sleep / Pause smooth camera pan (photo mode keeps balanced framing without slamming sideways)
    const targetSleepT = isSleeping ? 1 : 0;
    this.sleepLookT += (targetSleepT - this.sleepLookT) * Math.min(1, dt * 1.9);
    const targetRetract = isSleeping ? 1 : 0;
    this.handRetractT += (targetRetract - this.handRetractT) * Math.min(1, dt * 3.2);

    const rahleBgReady = getCachedImage('/rahle-bg.jpg') !== null;

    let desiredYaw = this.targetYaw;
    let desiredPitch = this.targetPitch;
    if (!rahleBgReady) {
      if (!this.userHasPanned && !isSleeping && activePose === 'campfire') {
        desiredYaw = -0.34;
        desiredPitch = -0.06;
      }
      if (this.sleepLookT > 0.005) {
        const sEase = easeInOutCubic(this.sleepLookT);
        desiredYaw = lerp(desiredYaw, 0.82, sEase);
        desiredPitch = lerp(desiredPitch, 0.14, sEase);
      }
    }
    const camEase = Math.min(1, dt * 6.0);
    this.yaw += (desiredYaw - this.yaw) * camEase;
    this.pitch += (desiredPitch - this.pitch) * camEase;

    // Photo-mode clean feathered parchment, live line-by-line ink & calm 4-state hand choreography
    if (rahleBgReady) {
      this.stepPhotoHandsAndPageTurn(
        dt,
        windTime,
        isActivityRunning,
        isSleeping,
        sessionProgress,
        audio
      );
      return;
    }

    if (isSleeping) {
      this.easeHandsTo(
        { u: -0.25, v: 1.24, angle: 0.2, lift: 0, grip: 'rest' },
        { u: 0.25, v: 1.24, angle: -0.2, lift: 0, grip: this.penInHand ? 'pen' : 'rest' },
        dt * 3.5
      );
      return;
    }

    if (activePose === 'tesbih') {
      this.stepTesbihMode(dt, windTime, isActivityRunning, tesbihPhase);
      return;
    }

    if (activePose === 'campfire') {
      this.stepCampfireMode(dt, windTime, isActivityRunning);
      return;
    }

    this.stepStudyStateMachine(dt, windTime, isActivityRunning, audio);
  }

  private stepTesbihMode(
    dt: number,
    windTime: number,
    isActivityRunning: boolean,
    tesbihPhase: number
  ): void {
    this.settleStudyQuietly(dt);
    const breathe = Math.sin(windTime * 1.05) * 0.011;
    const pullWave = isActivityRunning ? Math.sin(tesbihPhase) : Math.sin(windTime * 0.8) * 0.14;
    const pullDelta = pullWave - this.lastTesbihSin;
    this.lastTesbihSin = pullWave;

    const accel = -14.5 * this.tesbihPendulumAngle - 2.6 * this.tesbihPendulumVel + pullDelta * 18.0;
    this.tesbihPendulumVel += accel * dt;
    this.tesbihPendulumAngle = clamp(this.tesbihPendulumAngle + this.tesbihPendulumVel * dt, -0.45, 0.45);

    this.easeHandsTo(
      { u: -0.25, v: 0.90 + breathe, angle: 0.22, lift: 0.1, grip: 'rest' },
      {
        u: 0.05 + pullWave * 0.018,
        v: 0.68 + breathe * 0.8 + Math.abs(pullWave) * 0.014,
        angle: -0.22 + pullWave * 0.08,
        lift: 0.62,
        grip: 'tesbih',
      },
      dt * 5.2
    );
  }

  private stepCampfireMode(dt: number, windTime: number, isActivityRunning: boolean): void {
    this.settleStudyQuietly(dt);
    this.fpFireWarmPhase += dt * (isActivityRunning ? 1 : 0.35);
    const warmCycle = 0.5 + 0.5 * Math.sin(this.fpFireWarmPhase * 0.48 - 0.6);
    const reach = easeInOutCubic(warmCycle);
    const microRub = Math.sin(windTime * 2.1) * 0.012 * reach;

    this.easeHandsTo(
      {
        u: lerp(-0.22, -0.32, reach) + microRub,
        v: lerp(0.88, 0.58, reach),
        angle: lerp(0.18, -0.28, reach),
        lift: lerp(0.08, 0.68, reach),
        grip: 'warm',
      },
      {
        u: lerp(0.18, -0.10, reach) - microRub,
        v: lerp(0.88, 0.62, reach),
        angle: lerp(-0.18, -0.34, reach),
        lift: lerp(0.08, 0.64, reach),
        grip: 'warm',
      },
      dt * 3.8
    );
  }

  private settleStudyQuietly(dt: number): void {
    this.penInHand = false;
    this.mainPageTurnT = Math.max(0, this.mainPageTurnT - dt * 2.4);
    this.nbPageTurnT = Math.max(0, this.nbPageTurnT - dt * 2.4);
    if (this.swapTransitBookIdx !== null) {
      this.swapTransitBookIdx = null;
      this.swapTransitT = 0;
      this.swapLiftT = 0;
    }
    this.mainOpenT = Math.min(1, this.mainOpenT + dt * 2.0);
    this.state = 'READING';
  }

  private transitionTo(next: StudyState, duration: number): void {
    this.state = next;
    this.stateTime = 0;
    this.stateDur = Math.max(0.15, duration);
    this.soundFiredInState = false;
  }

  private stepStudyStateMachine(
    dt: number,
    windTime: number,
    isActivityRunning: boolean,
    audio: FirstPersonAudioHooks
  ): void {
    const breathe = Math.sin(windTime * 0.92) * 0.008;

    // Idle (timer not running): serene resting posture at the rahle with subtle breathing
    if (!isActivityRunning) {
      if (this.state !== 'READING') {
        this.settleStudyQuietly(dt);
      }
      this.easeHandsTo(
        { u: -0.17, v: 0.78 + breathe, angle: 0.16, lift: 0.02, grip: 'hold_book' },
        { u: 0.145, v: 0.83 + breathe * 0.8, angle: -0.17, lift: 0.02, grip: 'rest' },
        dt * 3.6
      );
      return;
    }

    this.stateTime += dt;
    const u = clamp01(this.stateTime / this.stateDur);
    const e = easeInOutCubic(u);

    switch (this.state) {
      // =====================================================================
      // A. DEEP READING WITH NATURAL LINE TRACING & REST PAUSES
      // =====================================================================
      case 'READING': {
        this.penInHand = false;
        this.mainPageTurnT = 0;
        this.nbPageTurnT = 0;
        this.mainOpenT = 1;
        this.swapTransitBookIdx = null;
        this.swapLiftT = 0;

        this.nextMainPageTimer -= dt;
        this.nextWriteTimer -= dt;
        this.nextBookSwapTimer -= dt;
        this.traceToggleTimer -= dt;
        if (this.traceToggleTimer <= 0) {
          this.isTracingLine = !this.isTracingLine;
          this.traceToggleTimer = this.isTracingLine ? randRange(5.5, 11.0) : randRange(2.8, 6.2);
        }

        if (this.isTracingLine) {
          this.readRowProgress += dt * 0.23;
          if (this.readRowProgress >= 1) {
            this.readRowProgress = 0;
            this.readRow += 1;
            if (this.readRow >= 7) {
              this.readRow = 0;
              this.readPageSide = this.readPageSide === 0 ? 1 : 0;
            }
          }
        }

        // Priority transitions (organic human intervals)
        if (this.nextBookSwapTimer <= 0) {
          this.nextBookSwapTimer = randRange(75, 130);
          this.transitionTo('SWAP_REACH_EDGES', 0.85);
          break;
        }

        if (this.nextWriteTimer <= 0) {
          this.nextWriteTimer = randRange(25, 45);
          this.writeLinesLeftInBurst = Math.random() < 0.5 ? 2 : 1;
          this.writeDidSecondDip = false;
          this.transitionTo('WRITE_PICK_PEN', 1.05);
          break;
        }

        if (this.nextMainPageTimer <= 0) {
          this.nextMainPageTimer = randRange(14, 26);
          this.transitionTo('MAIN_PAGE_REACH', 0.72);
          break;
        }

        // Left hand weights left open page gracefully; right index glides along lines or rests
        const leftTarget: HandPose = {
          u: -0.175,
          v: 0.76 + breathe,
          angle: 0.22,
          lift: 0.03,
          grip: 'hold_book',
        };
        let rightTarget: HandPose;
        if (this.isTracingLine) {
          const pageMidU = this.readPageSide === 0 ? 0.065 : -0.105;
          const lineSpanU = 0.135;
          const traceU = pageMidU + (0.5 - this.readRowProgress) * lineSpanU;
          const traceV = 0.42 + (this.readRow / 7) * 0.30 + breathe * 0.35;
          rightTarget = {
            u: traceU + 0.032,
            v: traceV + 0.075,
            angle: -0.34,
            lift: 0.10,
            grip: 'trace',
          };
        } else {
          rightTarget = {
            u: 0.155,
            v: 0.84 + breathe * 0.7,
            angle: -0.16,
            lift: 0.02,
            grip: 'rest',
          };
        }
        this.easeHandsTo(leftTarget, rightTarget, dt * 3.5);
        break;
      }

      // =====================================================================
      // B. MAIN BOOK 3D PAGE TURN (14–26s)
      // =====================================================================
      case 'MAIN_PAGE_REACH': {
        const arc = Math.sin(e * Math.PI);
        this.easeHandsTo(
          { u: -0.175, v: 0.77 + breathe, angle: 0.22, lift: 0.04, grip: 'hold_book' },
          {
            u: lerp(this.rightHand.u, 0.155, Math.min(1, e * 1.15)),
            v: lerp(this.rightHand.v, 0.73, Math.min(1, e * 1.15)) - arc * 0.035,
            angle: -0.28,
            lift: 0.16 + arc * 0.14,
            grip: 'pinch',
          },
          dt * 8.0
        );
        if (u >= 1) {
          this.transitionTo('MAIN_PAGE_TURN', 1.24);
        }
        break;
      }

      case 'MAIN_PAGE_TURN': {
        this.mainPageTurnT = e;
        if (!this.soundFiredInState && u > 0.14) {
          this.soundFiredInState = true;
          audio.onPageTurn?.();
        }
        const arcLift = Math.sin(e * Math.PI);
        const ru = lerp(0.155, -0.185, e);
        const rv = lerp(0.73, 0.67, e) - arcLift * 0.12;
        this.easeHandsTo(
          { u: -0.225, v: 0.81, angle: 0.24, lift: 0.10, grip: 'rest' },
          {
            u: ru,
            v: rv,
            angle: lerp(-0.28, 0.26, e),
            lift: 0.20 + arcLift * 0.56,
            grip: 'pinch',
          },
          dt * 14
        );
        if (u >= 1) {
          this.volumes[this.mainVolumeIdx].pageSeed += 1;
          this.mainPageTurnT = 0;
          this.readRow = 0;
          this.readRowProgress = 0;
          this.readPageSide = 0;
          this.transitionTo('MAIN_PAGE_SMOOTH', 0.76);
        }
        break;
      }

      case 'MAIN_PAGE_SMOOTH': {
        const sweep = Math.sin(e * Math.PI);
        this.easeHandsTo(
          {
            u: lerp(-0.18, -0.11, sweep),
            v: lerp(0.77, 0.62, sweep),
            angle: 0.14,
            lift: 0.04,
            grip: 'hold_book',
          },
          {
            u: lerp(-0.12, 0.14, e),
            v: lerp(0.70, 0.83, e),
            angle: -0.18,
            lift: 0.14 * (1 - e),
            grip: 'rest',
          },
          dt * 7.5
        );
        if (u >= 1) {
          this.transitionTo('READING', 1.0);
        }
        break;
      }

      // =====================================================================
      // C. INK DIP & REAL-TIME WET-INK NOTEBOOK WRITING (25–45s)
      // =====================================================================
      case 'WRITE_PICK_PEN': {
        const arc = Math.sin(e * Math.PI);
        if (u > 0.72) this.penInHand = true;
        this.easeHandsTo(
          { u: 0.17, v: 0.79, angle: 0.18, lift: 0.04, grip: 'hold_book' },
          {
            u: lerp(0.15, 0.365, e),
            v: lerp(0.80, 0.34, e) - arc * 0.05,
            angle: -0.44,
            lift: 0.18 + arc * 0.30,
            grip: this.penInHand ? 'pen' : 'pinch',
          },
          dt * 8.5
        );
        if (u >= 1) {
          this.penInHand = true;
          this.transitionTo('WRITE_DIP_INK', 1.18);
        }
        break;
      }

      case 'WRITE_DIP_INK': {
        // Carry reed pen to hokka mouth (u ≈ 0.255, v ≈ 0.26), dip gently, wipe on brass rim!
        const dipCurve = Math.sin(clamp01((u - 0.20) / 0.56) * Math.PI);
        const wipeJitter = u > 0.64 && u < 0.88 ? Math.sin((u - 0.64) * 30) * 0.008 : 0;
        if (!this.soundFiredInState && u > 0.40) {
          this.soundFiredInState = true;
          this.penInkWetness = 1.0;
          this.inkRippleAge = 0;
          audio.onInkDip?.();
        }
        const ru = lerp(0.365, 0.285, clamp01(u * 2.1)) + wipeJitter;
        const rv = lerp(0.34, 0.305, clamp01(u * 2.1)) + dipCurve * 0.028;
        this.easeHandsTo(
          { u: 0.18, v: 0.77, angle: 0.18, lift: 0.04, grip: 'hold_book' },
          { u: ru, v: rv, angle: -0.52 + dipCurve * 0.16, lift: 0.34 - dipCurve * 0.20, grip: 'pen' },
          dt * 10
        );
        if (u >= 1) {
          if (this.nbLines.length >= 7) {
            this.transitionTo('WRITE_NB_FLIP', 1.08);
          } else {
            this.beginNextNotebookLine();
            this.transitionTo('WRITE_LINE', randRange(2.5, 3.7));
          }
        }
        break;
      }

      case 'WRITE_NB_FLIP': {
        this.nbPageTurnT = e;
        if (!this.soundFiredInState && u > 0.15) {
          this.soundFiredInState = true;
          audio.onBookFlip?.(false);
        }
        const arc = Math.sin(e * Math.PI);
        this.easeHandsTo(
          {
            u: lerp(0.42, 0.23, e),
            v: lerp(0.68, 0.65, e) - arc * 0.09,
            angle: lerp(-0.18, 0.22, e),
            lift: 0.20 + arc * 0.38,
            grip: 'pinch',
          },
          { u: 0.36, v: 0.44, angle: -0.44, lift: 0.34, grip: 'pen' },
          dt * 10
        );
        if (u >= 1) {
          this.nbPageTurnT = 0;
          this.nbPageSeed += 1;
          this.nbLines = [];
          this.activeWriteRow = 0;
          this.beginNextNotebookLine();
          this.transitionTo('WRITE_LINE', randRange(2.4, 3.5));
        }
        break;
      }

      case 'WRITE_LINE': {
        const curLine = this.nbLines[this.nbLines.length - 1];
        if (curLine) {
          curLine.progress = clamp01(u);
          curLine.writtenAt = windTime;
        }
        this.penInkWetness = Math.max(0.25, this.penInkWetness - dt * 0.18);

        this.penScratchAccum += dt;
        if (this.penScratchAccum >= randRange(0.28, 0.50)) {
          this.penScratchAccum = 0;
          audio.onPenScratch?.();
        }

        // Right notebook page sits around u ∈ [0.345..0.445], v ∈ [0.49..0.77]
        const rowV = 0.505 + (this.activeWriteRow / 7) * 0.265;
        const nibU = lerp(0.345, 0.445, u);
        const quillWaveU = Math.sin(windTime * 15.2) * 0.0038;
        const quillWaveV = Math.cos(windTime * 18.8) * 0.0052;

        this.easeHandsTo(
          { u: 0.19, v: 0.77, angle: 0.2, lift: 0.04, grip: 'hold_book' },
          {
            u: nibU + 0.045 + quillWaveU,
            v: rowV + 0.068 + quillWaveV,
            angle: -0.44 + Math.sin(windTime * 12) * 0.04,
            lift: 0.07,
            grip: 'pen',
          },
          dt * 15
        );

        if (u >= 1) {
          this.writeLinesLeftInBurst -= 1;
          if (this.writeLinesLeftInBurst > 0) {
            this.transitionTo('WRITE_GLANCE_PAUSE', randRange(1.2, 2.0));
          } else {
            this.transitionTo('WRITE_RETURN_PEN', 1.05);
          }
        }
        break;
      }

      case 'WRITE_GLANCE_PAUSE': {
        const rowV = 0.505 + (this.activeWriteRow / 7) * 0.265;
        this.easeHandsTo(
          { u: 0.18, v: 0.76 + breathe, angle: 0.18, lift: 0.04, grip: 'hold_book' },
          { u: 0.44, v: rowV + 0.09 + breathe, angle: -0.38, lift: 0.20, grip: 'pen' },
          dt * 5.2
        );
        if (u >= 1) {
          if (!this.writeDidSecondDip && Math.random() < 0.65) {
            this.writeDidSecondDip = true;
            this.transitionTo('WRITE_DIP_INK', 1.05);
          } else if (this.nbLines.length >= 7) {
            this.transitionTo('WRITE_NB_FLIP', 1.05);
          } else {
            this.beginNextNotebookLine();
            this.transitionTo('WRITE_LINE', randRange(2.3, 3.4));
          }
        }
        break;
      }

      case 'WRITE_RETURN_PEN': {
        const arc = Math.sin(e * Math.PI);
        if (u > 0.74) this.penInHand = false;
        this.easeHandsTo(
          { u: -0.16, v: 0.78, angle: 0.16, lift: 0.04, grip: 'hold_book' },
          {
            u: lerp(0.42, 0.365, e),
            v: lerp(0.66, 0.34, e) - arc * 0.06,
            angle: -0.38,
            lift: 0.16 + arc * 0.30,
            grip: this.penInHand ? 'pen' : 'rest',
          },
          dt * 8.2
        );
        if (u >= 1) {
          this.penInHand = false;
          this.transitionTo('READING', 1.0);
        }
        break;
      }

      // =====================================================================
      // D. SWAP_MAIN_BOOK (75–130s): CLOSE -> SLIDE TO STACK -> PICK NEW -> OPEN -> SMOOTH
      // =====================================================================
      case 'SWAP_REACH_EDGES': {
        const arc = Math.sin(e * Math.PI);
        this.easeHandsTo(
          { u: -0.22, v: 0.64 - arc * 0.03, angle: 0.26, lift: 0.14 + arc * 0.14, grip: 'hold_edge' },
          { u: 0.19, v: 0.64 - arc * 0.03, angle: -0.26, lift: 0.14 + arc * 0.14, grip: 'hold_edge' },
          dt * 7.5
        );
        if (u >= 1) {
          this.transitionTo('SWAP_CLOSE_MAIN', 1.38);
        }
        break;
      }

      case 'SWAP_CLOSE_MAIN': {
        // Right cover folds smoothly over onto left cover!
        this.mainOpenT = 1 - e;
        if (!this.soundFiredInState && u > 0.68) {
          this.soundFiredInState = true;
          audio.onBookCover?.(false);
        }
        const arcLift = Math.sin(e * Math.PI);
        this.easeHandsTo(
          { u: lerp(-0.22, -0.14, e), v: 0.66, angle: 0.22, lift: 0.10, grip: 'hold_edge' },
          {
            u: lerp(0.19, -0.02, e),
            v: 0.62 - arcLift * 0.09,
            angle: lerp(-0.28, 0.22, e),
            lift: 0.16 + arcLift * 0.44,
            grip: 'hold_edge',
          },
          dt * 12
        );
        if (u >= 1) {
          this.mainOpenT = 0;
          this.swapTransitBookIdx = this.mainVolumeIdx;
          this.swapTransitT = 0;
          this.swapLiftT = 0;
          this.transitionTo('SWAP_SLIDE_OLD_TO_STACK', 1.55);
        }
        break;
      }

      case 'SWAP_SLIDE_OLD_TO_STACK': {
        // Both hands carefully lift and slide the closed volume onto the top of the left stack
        this.swapTransitT = e;
        this.swapLiftT = Math.sin(e * Math.PI);
        const curU = lerp(-0.04, -0.37, e);
        const curV = lerp(0.56, 0.42, e) - this.swapLiftT * 0.05;
        this.easeHandsTo(
          { u: curU - 0.08, v: curV + 0.06, angle: 0.24, lift: 0.18 + this.swapLiftT * 0.34, grip: 'hold_edge' },
          { u: curU + 0.09, v: curV + 0.08, angle: -0.24, lift: 0.18 + this.swapLiftT * 0.34, grip: 'hold_edge' },
          dt * 11
        );
        if (u >= 1) {
          // Rotate library: old main goes to bottom/back of stack; next top volume becomes new main!
          const oldMain = this.mainVolumeIdx;
          const nextMain = this.stackOrder[1]; // pick top book of stack (distinct leather color!)
          const remaining = this.stackOrder[0];
          this.stackOrder = [oldMain, remaining];
          this.mainVolumeIdx = nextMain;
          this.swapTransitBookIdx = nextMain;
          this.swapTransitT = 1;
          this.swapLiftT = 0;
          this.transitionTo('SWAP_PICK_NEW_FROM_STACK', 1.55);
        }
        break;
      }

      case 'SWAP_PICK_NEW_FROM_STACK': {
        // Hands lift the next distinct leather volume from the left stack and draw it smoothly to center!
        this.swapTransitT = 1 - e;
        this.swapLiftT = Math.sin(e * Math.PI);
        const curU = lerp(-0.37, -0.04, e);
        const curV = lerp(0.45, 0.56, e) - this.swapLiftT * 0.05;
        this.easeHandsTo(
          { u: curU - 0.08, v: curV + 0.06, angle: 0.24, lift: 0.16 + this.swapLiftT * 0.34, grip: 'hold_edge' },
          { u: curU + 0.09, v: curV + 0.08, angle: -0.24, lift: 0.16 + this.swapLiftT * 0.34, grip: 'hold_edge' },
          dt * 11
        );
        if (u >= 1) {
          this.swapTransitBookIdx = null;
          this.swapTransitT = 0;
          this.swapLiftT = 0;
          this.mainOpenT = 0;
          this.transitionTo('SWAP_OPEN_NEW_MAIN', 1.42);
        }
        break;
      }

      case 'SWAP_OPEN_NEW_MAIN': {
        // Left hand anchors spine/left edge while right hand swings cover open to reveal the new volume!
        this.mainOpenT = e;
        if (!this.soundFiredInState && u > 0.24) {
          this.soundFiredInState = true;
          audio.onBookCover?.(true);
        }
        const arcLift = Math.sin(e * Math.PI);
        this.easeHandsTo(
          { u: lerp(-0.14, -0.21, e), v: 0.67, angle: 0.22, lift: 0.08, grip: 'hold_book' },
          {
            u: lerp(-0.02, 0.18, e),
            v: 0.62 - arcLift * 0.09,
            angle: lerp(0.22, -0.26, e),
            lift: 0.16 + arcLift * 0.44,
            grip: 'hold_edge',
          },
          dt * 12
        );
        if (u >= 1) {
          this.mainOpenT = 1;
          this.readRow = 0;
          this.readRowProgress = 0;
          this.readPageSide = 0;
          this.transitionTo('SWAP_SMOOTH_NEW_PAGES', 1.12);
        }
        break;
      }

      case 'SWAP_SMOOTH_NEW_PAGES': {
        // Both hands glide gently outward across the open pages to press the spine flat!
        const sweep = easeOutQuad(clamp01(u / 0.72));
        this.easeHandsTo(
          {
            u: lerp(-0.06, -0.185, sweep),
            v: lerp(0.58, 0.75, sweep),
            angle: lerp(0.08, 0.22, sweep),
            lift: 0.03,
            grip: 'hold_book',
          },
          {
            u: lerp(0.04, 0.155, sweep),
            v: lerp(0.58, 0.80, sweep),
            angle: lerp(-0.08, -0.18, sweep),
            lift: 0.03,
            grip: 'rest',
          },
          dt * 8.5
        );
        if (u >= 1) {
          this.transitionTo('READING', 1.0);
        }
        break;
      }
    }
  }

  private beginNextNotebookLine(): void {
    const row = this.nbLines.length;
    this.activeWriteRow = row;
    this.nbLines.push({
      row,
      progress: 0,
      writtenAt: this.currentWindTime,
      seed: this.nbPageSeed * 17 + row * 31 + 7,
    });
  }

  private easeHandsTo(leftTarget: HandPose, rightTarget: HandPose, rate: number): void {
    const k = clamp01(rate);
    this.leftHand.u += (leftTarget.u - this.leftHand.u) * k;
    this.leftHand.v += (leftTarget.v - this.leftHand.v) * k;
    this.leftHand.angle += (leftTarget.angle - this.leftHand.angle) * k;
    this.leftHand.lift += (leftTarget.lift - this.leftHand.lift) * k;
    this.leftHand.grip = leftTarget.grip;

    this.rightHand.u += (rightTarget.u - this.rightHand.u) * k;
    this.rightHand.v += (rightTarget.v - this.rightHand.v) * k;
    this.rightHand.angle += (rightTarget.angle - this.rightHand.angle) * k;
    this.rightHand.lift += (rightTarget.lift - this.rightHand.lift) * k;
    this.rightHand.grip = rightTarget.grip;
  }

  // ===========================================================================
  // SEATED EYE-LEVEL (~38°) SINGLE-POINT PERSPECTIVE DESK LAYOUT
  // Upper 42–45% = Room Depth | Lower 55–58% = Strong Perspective Trapezoid Rahle
  // ===========================================================================
  private computeDeskLayout(
    W: number,
    H: number,
    isPortrait: boolean,
    sidebarOffsetPx: number,
    deskShiftX: number,
    deskShiftY: number
  ): DeskLayout {
    const usableShift = isPortrait ? 0 : sidebarOffsetPx * 0.34;
    const cx = W * 0.5 + usableShift + deskShiftX;

    // Upper 42–45% shows eye-level cut-stone room; lower 55–58% is the close-up walnut rahle!
    const topY = H * (isPortrait ? 0.445 : 0.415) + deskShiftY;
    const botY = H * (isPortrait ? 1.04 : 1.03) + deskShiftY;
    const h = botY - topY;

    // Strong single-point perspective trapezoid (far edge narrow -> near edge flaring wide!)
    const wTop = isPortrait ? W * 0.84 : Math.min(W * 0.78, H * 1.24);
    const wBot = isPortrait ? W * 1.20 : Math.min(W * 1.34, H * 2.04);

    // True perspective foreshortening projection
    const project = (u: number, v: number): DeskPoint => {
      const clampedV = clamp(v, -0.35, 1.45);
      // Nonlinear perspective depth: rows closer to viewer expand naturally in height & width
      const p =
        clampedV >= 0
          ? Math.pow(clampedV, 1.16)
          : -Math.pow(-clampedV, 1.16);
      const y = lerp(topY, botY, p);
      const rowW = lerp(wTop, wBot, p);
      const x = cx + u * rowW;
      const s = Math.max(0.45, rowW / wTop);
      return { x, y, s, rowW };
    };

    // Real human-scale proportions:
    // - Main open book fills ~42–45% of rahle width!
    // - Left stack holds 2–3 substantial thick leather volumes
    // - Right holds open notebook, substantial ceramic/brass hokka, makta/pen & melting candle
    const mainBookUV = isPortrait
      ? { u: -0.025, vTop: 0.27, vBot: 0.81, halfDU: 0.215 }
      : { u: -0.025, vTop: 0.24, vBot: 0.82, halfDU: 0.215 };

    const stackUV = isPortrait
      ? { u: -0.355, vCenter: 0.45, du: 0.155, dv: 0.29 }
      : { u: -0.37, vCenter: 0.44, du: 0.16, dv: 0.32 };

    const notebookUV = isPortrait
      ? { u: 0.315, vTop: 0.43, vBot: 0.82, halfDU: 0.115 }
      : { u: 0.34, vTop: 0.42, vBot: 0.85, halfDU: 0.13 };

    const hokkaUV = isPortrait ? { u: 0.235, v: 0.22 } : { u: 0.25, v: 0.21 };
    const maktaUV = isPortrait ? { u: 0.335, v: 0.27 } : { u: 0.355, v: 0.26 };

    const candleUV = {
      u: isPortrait ? 0.385 : 0.425,
      v: isPortrait ? 0.15 : 0.135,
      scaleDH: Math.max(215, Math.min(W, H) * (isPortrait ? 0.56 : 0.50)),
    };

    return {
      cx,
      topY,
      botY,
      wTop,
      wBot,
      h,
      isPortrait,
      project,
      mainBookUV,
      stackUV,
      notebookUV,
      hokkaUV,
      maktaUV,
      candleUV,
    };
  }

  // ===========================================================================
  // OFFSCREEN CACHED EYE-LEVEL DERGÂH ROOM (UPPER 40–45% AT NATURAL EYE HEIGHT!)
  // ===========================================================================
  private ensureRoomCache(W: number, H: number, dpr: number, dlQ: number): {
    canvas: HTMLCanvasElement;
    roomW: number;
    roomH: number;
    winRect: { x: number; y: number; w: number; h: number };
    fireBox: { cx: number; topY: number; botY: number; w: number };
  } {
    const roomW = Math.round(W * 1.92);
    const roomH = Math.round(H * 1.24);
    const key = `v2|${roomW}x${roomH}@${dpr.toFixed(2)}|${dlQ}`;

    // Key eye-level room landmarks:
    // At yaw = 0, screen sees [0.24*roomW .. 0.76*roomW] vertically [0.06*roomH .. 0.86*roomH]
    // -> Left-mid fireplace + window edge, Center arched stone niche, Right-mid cloak + mattress!
    const winRect = {
      x: Math.round(roomW * 0.135),
      y: Math.round(roomH * 0.115),
      w: Math.round(roomW * 0.115),
      h: Math.round(roomH * 0.35),
    };
    const fireBox = {
      cx: Math.round(roomW * 0.33),
      topY: Math.round(roomH * 0.255),
      botY: Math.round(roomH * 0.54),
      w: Math.round(roomW * 0.088),
    };

    if (this.roomCache && this.roomCache.key === key) {
      return { canvas: this.roomCache.canvas, roomW, roomH, winRect, fireBox };
    }

    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(roomW * dpr));
    c.height = Math.max(1, Math.round(roomH * dpr));
    const g = c.getContext('2d');
    if (g) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const dl = 0.42 + (dlQ / 6) * 0.48;
      const rand = createSeededRand(48219);
      const floorY = Math.round(roomH * 0.535);

      // 1. Cut-stone ashlar back wall (aged warm beige-olive Dergâh limestone)
      const wallGrad = g.createLinearGradient(0, 0, 0, floorY);
      wallGrad.addColorStop(0, `rgb(${Math.round(48 * dl)}, ${Math.round(44 * dl)}, ${Math.round(35 * dl)})`);
      wallGrad.addColorStop(0.55, `rgb(${Math.round(84 * dl)}, ${Math.round(77 * dl)}, ${Math.round(61 * dl)})`);
      wallGrad.addColorStop(1, `rgb(${Math.round(66 * dl)}, ${Math.round(60 * dl)}, ${Math.round(47 * dl)})`);
      g.fillStyle = wallGrad;
      g.fillRect(0, 0, roomW, floorY + 8);

      // 2. Cut-stone courses with subtle bevels, mineral speckles & recessed mortar joints
      const rows = 12;
      const rowH = floorY / rows;
      for (let r = 0; r < rows; r++) {
        const y = r * rowH;
        let x = (r % 2) * -38;
        while (x < roomW) {
          const bw = 56 + rand() * 54;
          const tone = 0.84 + rand() * 0.30;
          const olive = (rand() - 0.5) * 14;
          const cr = clamp(Math.round((85 * tone + olive * 0.5) * dl), 16, 175);
          const cg = clamp(Math.round((79 * tone + olive * 0.7) * dl), 15, 165);
          const cb = clamp(Math.round((62 * tone - olive * 0.3) * dl), 12, 138);
          g.fillStyle = `rgb(${cr}, ${cg}, ${cb})`;
          g.fillRect(x + 1.5, y + 1.5, bw - 3, rowH - 3);

          g.fillStyle = `rgba(216, 202, 172, ${(0.075 * dl).toFixed(3)})`;
          g.fillRect(x + 2, y + 2, bw - 4, 1.8);
          g.fillStyle = 'rgba(10, 8, 6, 0.34)';
          g.fillRect(x, y + rowH - 2, bw, 2.0);
          g.fillRect(x, y, 1.8, rowH);
          x += bw;
        }
      }

      // Subtle architectural left-corner vertical wall crease between window wall and hearth wall
      const cornerX = Math.round(roomW * 0.258);
      const cornerShade = g.createLinearGradient(cornerX - 24, 0, cornerX + 24, 0);
      cornerShade.addColorStop(0, 'rgba(8, 6, 4, 0)');
      cornerShade.addColorStop(0.5, 'rgba(8, 6, 4, 0.42)');
      cornerShade.addColorStop(1, 'rgba(8, 6, 4, 0)');
      g.fillStyle = cornerShade;
      g.fillRect(cornerX - 24, 0, 48, floorY);

      // 3. Dark aged timber ceiling beams along upper edge
      g.fillStyle = `rgb(${Math.round(30 * dl)}, ${Math.round(22 * dl)}, ${Math.round(15 * dl)})`;
      g.fillRect(0, 0, roomW, roomH * 0.072);
      for (let bx = 0; bx < roomW; bx += roomW * 0.12) {
        g.fillStyle = 'rgba(10, 7, 4, 0.58)';
        g.fillRect(bx, roomH * 0.052, 14, roomH * 0.036);
      }

      // 4. CENTER BACK WALL: Deep Recessed Ottoman Pointed-Arch Stone Niche (Taş Niş / Göz)!
      const nicheCX = Math.round(roomW * 0.50);
      const nicheW = Math.round(roomW * 0.088);
      const nicheTopY = Math.round(roomH * 0.14);
      const nicheBotY = Math.round(roomH * 0.375);
      const nhw = nicheW * 0.5;
      const nh = nicheBotY - nicheTopY;

      const traceNicheArch = (inset: number) => {
        const iw = nhw - inset;
        const ty = nicheTopY + inset;
        const by = nicheBotY - inset * 0.5;
        g.beginPath();
        g.moveTo(nicheCX - iw, by);
        g.lineTo(nicheCX - iw, ty + nh * 0.38);
        g.bezierCurveTo(
          nicheCX - iw,
          ty + nh * 0.16,
          nicheCX - iw * 0.38,
          ty + nh * 0.04,
          nicheCX,
          ty
        );
        g.bezierCurveTo(
          nicheCX + iw * 0.38,
          ty + nh * 0.04,
          nicheCX + iw,
          ty + nh * 0.16,
          nicheCX + iw,
          ty + nh * 0.38
        );
        g.lineTo(nicheCX + iw, by);
        g.closePath();
      };

      // Stone arch chamfer surround
      traceNicheArch(-6);
      g.fillStyle = `rgb(${Math.round(102 * dl)}, ${Math.round(94 * dl)}, ${Math.round(76 * dl)})`;
      g.fill();
      g.strokeStyle = 'rgba(14, 10, 8, 0.45)';
      g.lineWidth = 1.6;
      g.stroke();

      // Deep shaded interior of stone niche
      const nicheInnerGrad = g.createLinearGradient(nicheCX, nicheTopY, nicheCX, nicheBotY);
      nicheInnerGrad.addColorStop(0, `rgb(${Math.round(24 * dl)}, ${Math.round(21 * dl)}, ${Math.round(17 * dl)})`);
      nicheInnerGrad.addColorStop(0.7, `rgb(${Math.round(42 * dl)}, ${Math.round(37 * dl)}, ${Math.round(29 * dl)})`);
      nicheInnerGrad.addColorStop(1, `rgb(${Math.round(34 * dl)}, ${Math.round(30 * dl)}, ${Math.round(23 * dl)})`);
      traceNicheArch(0);
      g.fillStyle = nicheInnerGrad;
      g.fill();

      // Thick stone niche sill & wooden inner shelf
      g.fillStyle = `rgb(${Math.round(112 * dl)}, ${Math.round(103 * dl)}, ${Math.round(83 * dl)})`;
      g.fillRect(nicheCX - nhw - 8, nicheBotY - 3, nicheW + 16, 10);
      g.fillStyle = 'rgba(8, 6, 4, 0.42)';
      g.fillRect(nicheCX - nhw - 6, nicheBotY + 7, nicheW + 12, 5);

      // Inside the stone niche: Antique brass ewer (ibrik) + small upright classical manuscripts!
      const ewerX = nicheCX - nhw * 0.34;
      const ewerY = nicheBotY - 4;
      const ewerR = Math.max(8, nicheW * 0.14);
      const brassGrad = g.createLinearGradient(ewerX - ewerR, ewerY, ewerX + ewerR, ewerY);
      brassGrad.addColorStop(0, `rgb(${Math.round(92 * dl)}, ${Math.round(68 * dl)}, ${Math.round(32 * dl)})`);
      brassGrad.addColorStop(0.45, `rgb(${Math.round(188 * dl)}, ${Math.round(148 * dl)}, ${Math.round(78 * dl)})`);
      brassGrad.addColorStop(1, `rgb(${Math.round(72 * dl)}, ${Math.round(52 * dl)}, ${Math.round(24 * dl)})`);
      g.fillStyle = brassGrad;
      g.beginPath();
      g.ellipse(ewerX, ewerY - ewerR * 0.9, ewerR * 0.85, ewerR * 1.05, 0, 0, Math.PI * 2);
      g.fill();
      g.fillRect(ewerX - ewerR * 0.25, ewerY - ewerR * 2.55, ewerR * 0.5, ewerR * 1.0);
      // Small upright books leaning in right half of niche
      const nbCols = ['#5d2424', '#234535', '#7b502a'];
      for (let bi = 0; bi < 3; bi++) {
        const bx = nicheCX + nhw * 0.08 + bi * (nicheW * 0.13);
        const bh = nh * (0.28 + (bi % 2) * 0.06);
        g.fillStyle = nbCols[bi];
        g.fillRect(bx, nicheBotY - 3 - bh, nicheW * 0.10, bh);
        g.fillStyle = 'rgba(218, 182, 108, 0.48)';
        g.fillRect(bx + 1, nicheBotY - 3 - bh * 0.72, nicheW * 0.10 - 2, 1.4);
      }

      // 5. Anatolian Kilim Floor extending down behind & beside the rahle
      const floorGrad = g.createLinearGradient(0, floorY, 0, roomH);
      floorGrad.addColorStop(0, `rgb(${Math.round(54 * dl)}, ${Math.round(39 * dl)}, ${Math.round(28 * dl)})`);
      floorGrad.addColorStop(1, `rgb(${Math.round(26 * dl)}, ${Math.round(18 * dl)}, ${Math.round(13 * dl)})`);
      g.fillStyle = floorGrad;
      g.fillRect(0, floorY, roomW, roomH - floorY);

      const kilimColors = [
        `rgba(${Math.round(124 * dl)}, ${Math.round(44 * dl)}, ${Math.round(35 * dl)}, 0.58)`,
        `rgba(${Math.round(42 * dl)}, ${Math.round(76 * dl)}, ${Math.round(58 * dl)}, 0.54)`,
        `rgba(${Math.round(148 * dl)}, ${Math.round(112 * dl)}, ${Math.round(54 * dl)}, 0.44)`,
      ];
      for (let ky = floorY + 10; ky < roomH; ky += 24) {
        g.fillStyle = kilimColors[Math.floor(ky / 24) % kilimColors.length];
        g.fillRect(roomW * 0.10, ky, roomW * 0.80, 10);
      }

      // 6. LEFT-MID ZONE: Conical Stone Fireplace (Ocak) with Bursa Arch + Terracotta Jug
      const fpW = fireBox.w * 1.54;
      const fpLeft = fireBox.cx - fpW * 0.5;
      const mantelY = fireBox.topY - roomH * 0.042;

      g.fillStyle = `rgb(${Math.round(92 * dl)}, ${Math.round(84 * dl)}, ${Math.round(68 * dl)})`;
      g.beginPath();
      g.moveTo(fpLeft + fpW * 0.08, mantelY);
      g.lineTo(fireBox.cx - fpW * 0.22, 0);
      g.lineTo(fireBox.cx + fpW * 0.22, 0);
      g.lineTo(fpLeft + fpW * 0.92, mantelY);
      g.closePath();
      g.fill();

      g.fillStyle = `rgb(${Math.round(96 * dl)}, ${Math.round(88 * dl)}, ${Math.round(71 * dl)})`;
      g.fillRect(fpLeft, mantelY, fpW, floorY - mantelY + 14);
      g.strokeStyle = 'rgba(16, 13, 10, 0.48)';
      g.lineWidth = 2;
      g.strokeRect(fpLeft, mantelY, fpW, floorY - mantelY + 14);

      g.fillStyle = `rgb(${Math.round(114 * dl)}, ${Math.round(104 * dl)}, ${Math.round(84 * dl)})`;
      g.fillRect(fpLeft - 7, mantelY - 7, fpW + 14, 12);

      // Soot-lined Bursa pointed arch firebox opening
      g.fillStyle = 'rgb(16, 11, 8)';
      const hw = fireBox.w * 0.5;
      const fh = fireBox.botY - fireBox.topY;
      g.beginPath();
      g.moveTo(fireBox.cx - hw, fireBox.botY);
      g.lineTo(fireBox.cx - hw, fireBox.topY + fh * 0.46);
      g.bezierCurveTo(
        fireBox.cx - hw,
        fireBox.topY + fh * 0.2,
        fireBox.cx - hw * 0.4,
        fireBox.topY + fh * 0.06,
        fireBox.cx,
        fireBox.topY
      );
      g.bezierCurveTo(
        fireBox.cx + hw * 0.4,
        fireBox.topY + fh * 0.06,
        fireBox.cx + hw,
        fireBox.topY + fh * 0.2,
        fireBox.cx + hw,
        fireBox.topY + fh * 0.46
      );
      g.lineTo(fireBox.cx + hw, fireBox.botY);
      g.closePath();
      g.fill();

      // Terracotta water jug (toprak testi) beside left fireplace leg
      const jugX = fpLeft - roomW * 0.014;
      const jugY = floorY + 10;
      const jugR = Math.max(13, roomW * 0.015);
      const jugGrad = g.createRadialGradient(
        jugX + jugR * 0.25,
        jugY - jugR * 0.6,
        2,
        jugX,
        jugY - jugR * 0.5,
        jugR * 1.4
      );
      jugGrad.addColorStop(0, `rgb(${Math.round(176 * dl)}, ${Math.round(106 * dl)}, ${Math.round(62 * dl)})`);
      jugGrad.addColorStop(1, `rgb(${Math.round(82 * dl)}, ${Math.round(44 * dl)}, ${Math.round(26 * dl)})`);
      g.fillStyle = jugGrad;
      g.beginPath();
      g.ellipse(jugX, jugY - jugR * 0.65, jugR * 0.85, jugR * 1.05, 0, 0, Math.PI * 2);
      g.fill();
      g.fillRect(jugX - jugR * 0.28, jugY - jugR * 2.1, jugR * 0.56, jugR * 0.68);

      // 7. RIGHT-MID ZONE: Hanging woolen dervish cloak (hırka), bookshelf & floor mattress (yer yatağı)!
      const cloakX = roomW * 0.665;
      const cloakTopY = roomH * 0.165;
      const cloakH = roomH * 0.29;
      const cloakW = roomW * 0.042;
      g.fillStyle = 'rgba(8, 6, 4, 0.36)';
      g.beginPath();
      g.ellipse(cloakX + 9, cloakTopY + cloakH * 0.52, cloakW * 0.72, cloakH * 0.52, 0.04, 0, Math.PI * 2);
      g.fill();
      const cloakGrad = g.createLinearGradient(cloakX - cloakW, cloakTopY, cloakX + cloakW, cloakTopY + cloakH);
      cloakGrad.addColorStop(0, `rgb(${Math.round(134 * dl)}, ${Math.round(118 * dl)}, ${Math.round(92 * dl)})`);
      cloakGrad.addColorStop(1, `rgb(${Math.round(74 * dl)}, ${Math.round(63 * dl)}, ${Math.round(48 * dl)})`);
      g.fillStyle = cloakGrad;
      g.beginPath();
      g.moveTo(cloakX, cloakTopY);
      g.quadraticCurveTo(cloakX - cloakW * 0.86, cloakTopY + cloakH * 0.45, cloakX - cloakW * 0.64, cloakTopY + cloakH);
      g.lineTo(cloakX + cloakW * 0.64, cloakTopY + cloakH * 0.98);
      g.quadraticCurveTo(cloakX + cloakW * 0.84, cloakTopY + cloakH * 0.42, cloakX, cloakTopY);
      g.closePath();
      g.fill();
      g.fillStyle = `rgb(${Math.round(62 * dl)}, ${Math.round(42 * dl)}, ${Math.round(24 * dl)})`;
      g.beginPath();
      g.arc(cloakX, cloakTopY, 4.2, 0, Math.PI * 2);
      g.fill();

      // Antique wooden wall bookshelf on far right
      const shelfX = roomW * 0.75;
      const shelfY = roomH * 0.175;
      const shelfW = roomW * 0.115;
      const shelfH = roomH * 0.22;
      g.fillStyle = `rgb(${Math.round(52 * dl)}, ${Math.round(35 * dl)}, ${Math.round(22 * dl)})`;
      g.fillRect(shelfX, shelfY, shelfW, shelfH);
      g.strokeStyle = `rgb(${Math.round(82 * dl)}, ${Math.round(56 * dl)}, ${Math.round(34 * dl)})`;
      g.lineWidth = 3.5;
      g.strokeRect(shelfX, shelfY, shelfW, shelfH);
      const bookCols = ['#5c2424', '#244234', '#7a542e', '#3c324a', '#6b4a2b'];
      for (let sRow = 0; sRow < 2; sRow++) {
        const sy = shelfY + (sRow + 1) * (shelfH * 0.46);
        g.fillStyle = `rgb(${Math.round(76 * dl)}, ${Math.round(52 * dl)}, ${Math.round(31 * dl)})`;
        g.fillRect(shelfX, sy, shelfW, 5);
        let bx = shelfX + 7;
        let idx = sRow * 5;
        while (bx < shelfX + shelfW - 12) {
          const bw = 8 + (idx % 3) * 3.5;
          const bh = shelfH * (0.28 + ((idx * 7) % 4) * 0.03);
          g.fillStyle = bookCols[idx % bookCols.length];
          g.fillRect(bx, sy - bh, bw, bh);
          g.fillStyle = 'rgba(220, 184, 110, 0.45)';
          g.fillRect(bx + 1, sy - bh * 0.72, bw - 2, 1.4);
          bx += bw + 2;
          idx++;
        }
      }

      // White cotton floor mattress (yer yatağı) + plump pillow + olive-charcoal wool quilt on right floor!
      const bedL = roomW * 0.65;
      const bedR = roomW * 0.91;
      const bedTop = floorY + roomH * 0.012;
      const bedBot = roomH * 0.86;
      g.fillStyle = 'rgba(8, 6, 4, 0.46)';
      g.beginPath();
      g.moveTo(bedL - 12, bedTop + 12);
      g.lineTo(bedR + 8, bedTop + 18);
      g.lineTo(bedR + 18, bedBot + 14);
      g.lineTo(bedL - 22, bedBot + 12);
      g.closePath();
      g.fill();

      const matGrad = g.createLinearGradient(bedL, bedTop, bedR, bedBot);
      matGrad.addColorStop(0, `rgb(${Math.round(226 * dl)}, ${Math.round(220 * dl)}, ${Math.round(206 * dl)})`);
      matGrad.addColorStop(1, `rgb(${Math.round(176 * dl)}, ${Math.round(168 * dl)}, ${Math.round(154 * dl)})`);
      g.fillStyle = matGrad;
      g.beginPath();
      g.moveTo(bedL + 16, bedTop);
      g.lineTo(bedR - 4, bedTop + 10);
      g.lineTo(bedR + 12, bedBot - 8);
      g.lineTo(bedL - 14, bedBot);
      g.closePath();
      g.fill();

      // Plump cotton pillow
      g.fillStyle = `rgb(${Math.round(238 * dl)}, ${Math.round(234 * dl)}, ${Math.round(224 * dl)})`;
      g.beginPath();
      g.ellipse(
        lerp(bedL, bedR, 0.32),
        bedTop + (bedBot - bedTop) * 0.14,
        (bedR - bedL) * 0.21,
        (bedBot - bedTop) * 0.095,
        -0.08,
        0,
        Math.PI * 2
      );
      g.fill();

      // Folded warm olive-charcoal wool quilt
      const quiltGrad = g.createLinearGradient(bedL, bedTop + 50, bedR, bedBot);
      quiltGrad.addColorStop(0, `rgb(${Math.round(88 * dl)}, ${Math.round(86 * dl)}, ${Math.round(72 * dl)})`);
      quiltGrad.addColorStop(1, `rgb(${Math.round(52 * dl)}, ${Math.round(50 * dl)}, ${Math.round(42 * dl)})`);
      g.fillStyle = quiltGrad;
      g.beginPath();
      g.moveTo(bedL - 2, bedTop + (bedBot - bedTop) * 0.30);
      g.lineTo(bedR + 4, bedTop + (bedBot - bedTop) * 0.34);
      g.lineTo(bedR + 12, bedBot - 6);
      g.lineTo(bedL - 14, bedBot + 2);
      g.closePath();
      g.fill();

      // 8. Cut transparent recessed window aperture on left so live sky/rain/snow shines through!
      g.save();
      g.globalCompositeOperation = 'destination-out';
      g.fillRect(winRect.x, winRect.y, winRect.w, winRect.h);
      g.restore();

      g.strokeStyle = `rgb(${Math.round(58 * dl)}, ${Math.round(41 * dl)}, ${Math.round(26 * dl)})`;
      g.lineWidth = 9;
      g.strokeRect(winRect.x, winRect.y, winRect.w, winRect.h);
      g.lineWidth = 3.5;
      g.beginPath();
      g.moveTo(winRect.x + winRect.w * 0.5, winRect.y);
      g.lineTo(winRect.x + winRect.w * 0.5, winRect.y + winRect.h);
      g.moveTo(winRect.x, winRect.y + winRect.h * 0.48);
      g.lineTo(winRect.x + winRect.w, winRect.y + winRect.h * 0.48);
      g.stroke();
    }

    this.roomCache = { canvas: c, key };
    return { canvas: c, roomW, roomH, winRect, fireBox };
  }

  // ===========================================================================
  // OFFSCREEN CACHED CARVED WALNUT WIDE PERSPECTIVE RAHLE (ZERO PER-FRAME GRAIN!)
  // ===========================================================================
  private ensureDeskCache(layout: DeskLayout, dpr: number): HTMLCanvasElement {
    const pad = 28;
    const bw = Math.max(1, Math.round(layout.wBot + pad * 2));
    const bh = Math.max(1, Math.round(layout.h + pad * 2));
    const key = `v2|${bw}x${bh}|${Math.round(layout.wTop)}@${dpr.toFixed(2)}`;
    if (this.deskCache && this.deskCache.key === key) {
      return this.deskCache.canvas;
    }

    const c = document.createElement('canvas');
    c.width = Math.round(bw * dpr);
    c.height = Math.round(bh * dpr);
    const g = c.getContext('2d');
    if (g) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cx = bw * 0.5;
      const topY = pad;
      const botY = bh - pad;
      const hwTop = layout.wTop * 0.5;
      const hwBot = layout.wBot * 0.5;
      const edgeDrop = Math.max(16, Math.round(layout.h * 0.055));

      // 1. Deep grounded cast shadow thrown by rahle onto kilim floor behind & beside it
      g.fillStyle = 'rgba(4, 3, 2, 0.58)';
      g.beginPath();
      g.moveTo(cx - hwTop - 16, topY + edgeDrop + 12);
      g.lineTo(cx + hwTop + 16, topY + edgeDrop + 12);
      g.lineTo(cx + hwBot + 22, botY + 14);
      g.lineTo(cx - hwBot - 22, botY + 14);
      g.closePath();
      g.fill();

      // 2. Visible carved 3D walnut side-apron thickness walls (gives unmistakable table height!)
      const leftWallGrad = g.createLinearGradient(cx - hwTop, topY, cx - hwBot, botY);
      leftWallGrad.addColorStop(0, '#2a1a10');
      leftWallGrad.addColorStop(1, '#170d07');
      g.fillStyle = leftWallGrad;
      g.beginPath();
      g.moveTo(cx - hwTop, topY);
      g.lineTo(cx - hwBot, botY);
      g.lineTo(cx - hwBot - 6, botY + edgeDrop * 1.4);
      g.lineTo(cx - hwTop - 4, topY + edgeDrop);
      g.closePath();
      g.fill();

      const rightWallGrad = g.createLinearGradient(cx + hwTop, topY, cx + hwBot, botY);
      rightWallGrad.addColorStop(0, '#362114');
      rightWallGrad.addColorStop(1, '#1a1009');
      g.fillStyle = rightWallGrad;
      g.beginPath();
      g.moveTo(cx + hwTop, topY);
      g.lineTo(cx + hwBot, botY);
      g.lineTo(cx + hwBot + 6, botY + edgeDrop * 1.4);
      g.lineTo(cx + hwTop + 4, topY + edgeDrop);
      g.closePath();
      g.fill();

      // 3. Main perspective trapezoid walnut desktop surface
      const traceDesk = () => {
        g.beginPath();
        g.moveTo(cx - hwTop, topY);
        g.lineTo(cx + hwTop, topY);
        g.lineTo(cx + hwBot, botY);
        g.lineTo(cx - hwBot, botY);
        g.closePath();
      };

      const woodGrad = g.createLinearGradient(cx, topY, cx, botY);
      woodGrad.addColorStop(0.0, '#543823');
      woodGrad.addColorStop(0.24, '#472d1b');
      woodGrad.addColorStop(0.66, '#392214');
      woodGrad.addColorStop(1.0, '#29180d');
      traceDesk();
      g.fillStyle = woodGrad;
      g.fill();

      g.save();
      traceDesk();
      g.clip();
      const rand = createSeededRand(91423);

      // Perspective-foreshortened horizontal walnut planks (closer planks taller than far planks!)
      const plankFracs = [0.16, 0.35, 0.57, 0.80];
      for (const f of plankFracs) {
        const py = lerp(topY, botY, Math.pow(f, 1.16));
        g.strokeStyle = 'rgba(14, 8, 4, 0.42)';
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(0, py);
        g.lineTo(bw, py);
        g.stroke();
        g.strokeStyle = 'rgba(164, 114, 70, 0.13)';
        g.lineWidth = 1.1;
        g.beginPath();
        g.moveTo(0, py + 1.8);
        g.lineTo(bw, py + 1.8);
        g.stroke();
      }

      // Rich organic walnut woodgrain fibers & subtle cathedral knots
      for (let i = 0; i < 110; i++) {
        const gy = topY + rand() * (botY - topY);
        const amp = 2 + rand() * 5.5;
        const freq = 0.007 + rand() * 0.011;
        const phase = rand() * Math.PI * 2;
        g.strokeStyle =
          rand() > 0.44 ? 'rgba(20, 11, 5, 0.17)' : 'rgba(154, 106, 62, 0.095)';
        g.lineWidth = 0.8 + rand() * 1.9;
        g.beginPath();
        for (let gx = 0; gx <= bw; gx += 18) {
          const yOff = Math.sin(gx * freq + phase) * amp;
          if (gx === 0) g.moveTo(gx, gy + yOff);
          else g.lineTo(gx, gy + yOff);
        }
        g.stroke();
      }

      // Subtle carved Ottoman inlaid sedef/brass border tracing the trapezoid perspective frame
      g.strokeStyle = 'rgba(192, 144, 84, 0.26)';
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(cx - hwTop + 16, topY + 10);
      g.lineTo(cx + hwTop - 16, topY + 10);
      g.lineTo(cx + hwBot - 24, botY - 14);
      g.lineTo(cx - hwBot + 24, botY - 14);
      g.closePath();
      g.stroke();

      g.strokeStyle = 'rgba(22, 12, 6, 0.45)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(cx - hwTop + 21, topY + 14);
      g.lineTo(cx + hwTop - 21, topY + 14);
      g.lineTo(cx + hwBot - 31, botY - 19);
      g.lineTo(cx - hwBot + 31, botY - 19);
      g.closePath();
      g.stroke();

      // Warm chamfered far top edge catching overhead & candle light
      g.strokeStyle = 'rgba(206, 158, 98, 0.38)';
      g.lineWidth = 3.2;
      g.beginPath();
      g.moveTo(cx - hwTop, topY + 1.5);
      g.lineTo(cx + hwTop, topY + 1.5);
      g.stroke();

      // Crisp dark carved bevel along trapezoid outer contour
      g.strokeStyle = 'rgba(20, 11, 6, 0.68)';
      g.lineWidth = 4;
      traceDesk();
      g.stroke();

      g.restore();
    }

    this.deskCache = { canvas: c, key };
    return c;
  }

  // ===========================================================================
  // PHOTO-MODE ORGANIC WRITING, INKWELL DIP & PAGE-TURN HAND CHOREOGRAPHY
  // ===========================================================================
  private stepPhotoHandsAndPageTurn(
    dt: number,
    windTime: number,
    isActivityRunning: boolean,
    isSleeping: boolean,
    sessionProgress: number,
    audio: FirstPersonAudioHooks
  ): void {
    this.rahleWriting.step(dt, windTime, isActivityRunning, isSleeping, sessionProgress, {
      onPageTurn: audio.onPageTurn,
      onPenScratch: audio.onPenScratch,
      onInkDip: audio.onInkDip,
    });

    const pose = this.rahleWriting.getHandsPose();
    this.photoPenX = pose.penX;
    this.photoPenY = pose.penY;
    this.photoPenRot = pose.penRot;
    this.photoPenLift = pose.penLift;

    this.photoLeftX = pose.leftX;
    this.photoLeftY = pose.leftY;
    this.photoLeftRot = pose.leftRot;
    this.photoLeftLift = pose.leftLift;

    this.photoPageTurnT = this.rahleWriting.getPageTurnProgress();
  }

  // ===========================================================================
  // 2.5D PHOTO-BASED LIVE INTERACTIVE SCENE (16:9 /rahle-bg.jpg + REAL HANDS)
  // ===========================================================================
  private renderPhoto25DScene(p: FirstPersonRenderParams, img: HTMLImageElement): void {
    const { ctx, W, H, isPortrait, windTime, palette } = p;
    const natW = img.naturalWidth;
    const natH = img.naturalHeight;

    // 1. Full-bleed rock-solid object-cover (zero desktop camera floating; preserves mobile horizontal swipe)
    const coverScale = Math.max(W / natW, H / natH);
    const drawW = natW * coverScale;
    const drawH = natH * coverScale;
    const imgScale = drawH / 900;

    // 50% 50% centered on the open manuscript & hands
    const baseImgX = (W - drawW) * 0.5;
    const baseImgY = (H - drawH) * 0.5;

    // Exact safe pan bounds so the image ALWAYS covers [0..W] x [0..H]
    const minImgX = W - drawW;
    const maxImgX = 0;
    const minImgY = H - drawH;
    const maxImgY = 0;

    // Mobile horizontal finger swipe only (zero mouse-driven camera float)
    const availLeft = Math.max(0, maxImgX - baseImgX);
    const availRight = Math.max(0, baseImgX - minImgX);
    const swipeX = isPortrait ? (this.yaw < 0 ? -this.yaw * availLeft : -this.yaw * availRight) : 0;

    const imgX = clamp(baseImgX + swipeX, minImgX, maxImgX);
    const imgY = clamp(baseImgY, minImgY, maxImgY);

    // Exact coordinate projection locked pixel-for-pixel to the scaled & panned 16:9 image frame
    const toScreenX = (nx: number) => imgX + nx * drawW;
    const toScreenY = (ny: number) => imgY + ny * drawH;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, natW, natH, imgX, imgY, drawW, drawH);

    // Climate, time-of-day & session calmness factors
    const nightF = clamp01(palette.nightFactor);
    const wetColdF = clamp01(Math.max(p.rainIntensity, p.snowIntensity));
    const warmHorizonCue = clamp01((palette.skyHorizon[0] - palette.skyHorizon[2] - 25) / 95);
    const lowSunCue =
      clamp01(1 - Math.abs(palette.sunElevation - 0.18) / 0.24) * clamp01(palette.sunAlpha);
    const goldenHourF = clamp01(
      Math.max(warmHorizonCue * 0.85, lowSunCue) * (1 - nightF * 0.85) * (1 - wetColdF * 0.65)
    );
    p.onPhotoBounds?.(imgX, imgY, drawW, drawH, nightF, goldenHourF);
    const candleRem = clamp01(p.candleState.remainingRatio);
    const sessionCalm = 0.74 + 0.26 * candleRem;
    const pauseDim = p.isSleeping
      ? lerp(0.78, 0.56, this.sleepLookT)
      : p.isActivityRunning
        ? 1.0
        : 0.82;

    const candleLitF = clamp01(p.candleState.flameLit);
    const roomLightFactor = clamp01(candleLitF * 0.42);
    const isCalmPaused = !p.isActivityRunning || p.isSleeping;

    // Sample candle & hearth flicker early so unified parchment/hand/candle geometry stays synchronized
    const candleSample = sampleCandleFlicker(
      {
        remainingRatio: candleRem,
        flameLit: candleLitF,
        emberGlow: p.candleState.emberGlow,
        smokeAge: p.candleState.smokeAge,
      },
      windTime
    );
    const candleFlick =
      (0.89 +
        0.055 * Math.sin(windTime * (isCalmPaused ? 3.1 : 4.7) + 0.5) +
        0.04 * Math.sin(windTime * (isCalmPaused ? 5.8 : 9.1) + 1.9) +
        0.02 * Math.sin(windTime * 14.8)) *
      sessionCalm *
      pauseDim *
      candleLitF;
    const estHearthGlow =
      (0.84 + 0.10 * Math.sin(windTime * 4.1) + 0.06 * Math.cos(windTime * 7.3)) *
      (isCalmPaused ? 0.72 : 1.0);

    // 2. LEFT STONE WINDOW — STRICTLY CLIPPED TO EXACT 4 TILTED GLASS PANES (NEVER OVER WOOD FRAME, MUNTINS, OR STONE RECESS!)
    // Measured pixel-accurately on /rahle-bg.jpg: glass panes tilt rightwards from top (0.1185..0.1422) to bottom (0.1397..0.1617)
    const winGlassL = (ny: number) => 0.1185 + (ny / 0.314) * 0.0212;
    const winGlassR = (ny: number) => 0.1422 + (ny / 0.314) * 0.0195;
    const glassPanes: Array<[number, number]> = [
      [0.000, 0.012],
      [0.026, 0.112],
      [0.134, 0.215],
      [0.236, 0.312],
    ];
    const traceWindowGlassPanes = () => {
      ctx.beginPath();
      for (const [y0, y1] of glassPanes) {
        ctx.moveTo(toScreenX(winGlassL(y0)), toScreenY(y0));
        ctx.lineTo(toScreenX(winGlassR(y0)), toScreenY(y0));
        ctx.lineTo(toScreenX(winGlassR(y1)), toScreenY(y1));
        ctx.lineTo(toScreenX(winGlassL(y1)), toScreenY(y1));
        ctx.closePath();
      }
    };
    {

      const winCX = toScreenX(0.146);
      const winCY = toScreenY(0.175);
      const dayClear = clamp01(
        palette.daylightFactor * (1 - wetColdF * 0.72) * (1 - goldenHourF * 0.45)
      );

      // 2a. Strictly clipped exterior night sky, rain, snow & glass raindrop glints INSIDE glass panes ONLY
      if (nightF > 0.03 || wetColdF > 0.03) {
        ctx.save();
        traceWindowGlassPanes();
        ctx.clip();

        // Deep dark midnight sky outside the glass at night (replaces bright white daytime panes!)
        if (nightF > 0.03) {
          ctx.save();
          ctx.globalCompositeOperation = 'multiply';
          ctx.fillStyle = `rgba(10, 18, 44, ${(nightF * 0.94).toFixed(3)})`;
          ctx.fillRect(toScreenX(0.114), toScreenY(0.0), drawW * 0.052, drawH * 0.320);
          ctx.restore();

          const skyGrad = ctx.createLinearGradient(0, toScreenY(0.0), 0, toScreenY(0.315));
          skyGrad.addColorStop(0.0, `rgba(5, 10, 26, ${(nightF * 0.92).toFixed(3)})`);
          skyGrad.addColorStop(0.58, `rgba(10, 18, 42, ${(nightF * 0.86).toFixed(3)})`);
          skyGrad.addColorStop(1.0, `rgba(16, 28, 56, ${(nightF * 0.80).toFixed(3)})`);
          ctx.fillStyle = skyGrad;
          ctx.fillRect(toScreenX(0.114), toScreenY(0.0), drawW * 0.052, drawH * 0.320);

          // 3 tiny faint stars visible outside on clear nights
          if (nightF > 0.45 && wetColdF < 0.22) {
            const starA = clamp01((nightF - 0.45) / 0.55) * (1 - wetColdF * 4);
            ctx.fillStyle = `rgba(220, 234, 255, ${(starA * 0.72).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(toScreenX(0.132), toScreenY(0.055), Math.max(0.75, 1.0 * imgScale), 0, Math.PI * 2);
            ctx.arc(toScreenX(0.144), toScreenY(0.088), Math.max(0.65, 0.85 * imgScale), 0, Math.PI * 2);
            ctx.arc(toScreenX(0.142), toScreenY(0.172), Math.max(0.7, 0.9 * imgScale), 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Cool overcast window sky tone + exterior rain streaks & glass droplets when raining
        if (wetColdF > 0.03) {
          ctx.fillStyle = `rgba(38, 52, 68, ${(wetColdF * (0.44 - nightF * 0.14)).toFixed(3)})`;
          ctx.fillRect(toScreenX(0.114), toScreenY(0.0), drawW * 0.052, drawH * 0.320);
        }
        if (p.rainIntensity > 0.04) {
          const rainF = clamp01(p.rainIntensity);
          const winL = toScreenX(0.114);
          const winT = toScreenY(0.0);
          const winW = drawW * 0.052;
          const winH = drawH * 0.320;

          ctx.strokeStyle = `rgba(212, 226, 242, ${(rainF * (0.42 - nightF * 0.14)).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.8, 0.95 * imgScale);
          ctx.lineCap = 'round';
          ctx.beginPath();
          for (let i = 0; i < 24; i++) {
            const u = ((i * 0.27 + windTime * (0.14 + (i % 3) * 0.04)) % 1 + 1) % 1;
            const v = ((i * 0.39 + windTime * (1.6 + (i % 4) * 0.24)) % 1 + 1) % 1;
            const rx = winL + u * winW;
            const ry = winT + v * winH;
            const len = (12 + (i % 3) * 5.5) * imgScale;
            ctx.moveTo(rx, ry);
            ctx.lineTo(rx - len * 0.18, ry + len);
          }
          ctx.stroke();

          // Subtle raindrop beads sliding slowly down the arched windowpane
          ctx.fillStyle = `rgba(226, 238, 250, ${(rainF * (0.36 - nightF * 0.1)).toFixed(3)})`;
          for (let i = 0; i < 9; i++) {
            const bx = winL + (0.12 + ((i * 0.31) % 0.76)) * winW;
            const by = winT + (((i * 0.19 + windTime * (0.045 + (i % 3) * 0.02)) % 0.9) + 0.04) * winH;
            const br = Math.max(0.85, (1.15 + (i % 2) * 0.5) * imgScale);
            ctx.beginPath();
            ctx.ellipse(bx, by, br * 0.72, br * 1.4, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // 2b. Crisp, haze-free window light shaft (removes pale left-wall wash so stone masonry stays rich!)
      ctx.save();
      const beamBreath = 0.91 + 0.09 * Math.sin(windTime * 0.42);
      if (dayClear > 0.05) {
        const daySprite = getCoolDayGlowSprite();
        ctx.globalCompositeOperation = 'screen';
        const r = 175 * imgScale;
        ctx.globalAlpha = clamp01(dayClear * 0.13 * beamBreath);
        ctx.drawImage(daySprite, winCX - r * 0.55, winCY - r * 0.55, r * 1.45, r * 1.45);

        // Subtle slanted window light shaft entering diagonally from the tilted glass panes
        const shaftGrad = ctx.createLinearGradient(
          toScreenX(0.132),
          toScreenY(0.08),
          toScreenX(0.305),
          toScreenY(0.49)
        );
        shaftGrad.addColorStop(0.0, `rgba(240, 246, 255, ${(dayClear * 0.11 * beamBreath).toFixed(3)})`);
        shaftGrad.addColorStop(0.48, `rgba(224, 236, 248, ${(dayClear * 0.052 * beamBreath).toFixed(3)})`);
        shaftGrad.addColorStop(1.0, 'rgba(206, 222, 238, 0)');
        ctx.fillStyle = shaftGrad;
        ctx.beginPath();
        ctx.moveTo(toScreenX(0.118), toScreenY(0.008));
        ctx.lineTo(toScreenX(0.145), toScreenY(0.008));
        ctx.lineTo(toScreenX(0.325), toScreenY(0.475));
        ctx.lineTo(toScreenX(0.228), toScreenY(0.515));
        ctx.lineTo(toScreenX(0.140), toScreenY(0.312));
        ctx.closePath();
        ctx.fill();
      }

      if (goldenHourF > 0.05) {
        const warmSprite = getWarmGlowSprite();
        ctx.globalCompositeOperation = 'screen';
        const sillR = 185 * imgScale;
        ctx.globalAlpha = clamp01(goldenHourF * 0.2 * beamBreath);
        ctx.drawImage(warmSprite, winCX - sillR * 0.5, winCY - sillR * 0.5, sillR * 1.5, sillR * 1.5);

        const goldShaft = ctx.createLinearGradient(
          toScreenX(0.132),
          toScreenY(0.09),
          toScreenX(0.315),
          toScreenY(0.50)
        );
        goldShaft.addColorStop(0.0, `rgba(255, 220, 152, ${(goldenHourF * 0.13 * beamBreath).toFixed(3)})`);
        goldShaft.addColorStop(0.5, `rgba(248, 186, 102, ${(goldenHourF * 0.058 * beamBreath).toFixed(3)})`);
        goldShaft.addColorStop(1.0, 'rgba(232, 148, 62, 0)');
        ctx.fillStyle = goldShaft;
        ctx.beginPath();
        ctx.moveTo(toScreenX(0.118), toScreenY(0.008));
        ctx.lineTo(toScreenX(0.145), toScreenY(0.008));
        ctx.lineTo(toScreenX(0.33), toScreenY(0.485));
        ctx.lineTo(toScreenX(0.232), toScreenY(0.525));
        ctx.lineTo(toScreenX(0.140), toScreenY(0.312));
        ctx.closePath();
        ctx.fill();

        const wallR = 340 * imgScale;
        ctx.globalAlpha = clamp01(goldenHourF * 0.23);
        ctx.drawImage(
          warmSprite,
          toScreenX(0.86) - wallR * 0.9,
          toScreenY(0.28) - wallR * 0.85,
          wallR * 1.9,
          wallR * 1.75
        );
      }

      if (wetColdF > 0.04 && nightF < 0.65) {
        const stormSprite = getStormWindowGlowSprite();
        ctx.globalCompositeOperation = 'screen';
        const r = 140 * imgScale;
        ctx.globalAlpha = clamp01(wetColdF * 0.09 * (1 - nightF));
        ctx.drawImage(stormSprite, winCX - r * 0.65, winCY - r * 0.65, r * 1.5, r * 1.5);
      }
      ctx.restore();
    }

    // 3. SEAMLESS FEATHERED BLANK PARCHMENT & LIVE SINGLE-LINE WRITING ON RIGHT PAGE
    //    Drawn in the EXACT SAME un-darkened photo light space as `/rahle-bg.jpg` BEFORE any
    //    rain/night darkening pass — guarantees 0.0% brightness/color seam between unwritten
    //    parchment and revealed handwriting in Daylight, Rain, Dawn, Sunset, AND Night Mode!
    this.rahleWriting.renderRightPageParchmentAndInk({
      ctx,
      bgImg: img,
      toScreenX,
      toScreenY,
      imgScale,
      candleFlick,
      hearthFlicker: estHearthGlow,
      nightF,
      wetColdF,
    });

    // 4. REALISTIC 2.5D CURVED PAGE TURN ON THE OPEN MANUSCRIPT (same unified light space!)
    if (this.photoPageTurnT >= 0 && this.photoPageTurnT <= 1) {
      this.drawPhotoCurvedPageTurn({
        ctx,
        t: this.photoPageTurnT,
        toScreenX,
        toScreenY,
        drawW,
        drawH,
        candleFlick,
        fireGlow: estHearthGlow * 0.25,
        nightF,
        wetColdF,
      });
    }

    // 5. REAL PHOTOGRAPHED TRANSPARENT HANDS (/sol-el.png & /sag-el.png) WITH MOVING CONTACT SHADOWS
    //    Drawn BEFORE the unified night/rain pass so both hands, sleeves, left page, right parchment,
    //    and revealed writing all share ONE exact atmospheric exposure!
    this.drawPhotoHandsLayer({
      ctx,
      toScreenX,
      toScreenY,
      drawH,
      imgScale,
      nightF,
      candleFlick,
    });

    // 6. SINGLE UNIFIED ATMOSPHERIC DARKENING PASS (OVER BACKGROUND + PARCHMENT + HANDS TOGETHER!)
    //    6a. Cool overcast room tone in rain/snow (interior stays dry & color-unified)
    if (wetColdF > 0.04) {
      ctx.fillStyle = `rgba(14, 22, 34, ${(wetColdF * 0.17).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }

    //    6b. Unified Deep Night Room Atmosphere Pass (darkens room, book, parchment & both hands as one piece!)
    if (nightF > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgba(14, 23, 46, ${(nightF * lerp(0.86, 0.72, roomLightFactor)).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();

      ctx.save();
      const nightDepth = ctx.createLinearGradient(0, 0, 0, H);
      nightDepth.addColorStop(0.0, `rgba(4, 7, 16, ${(nightF * lerp(0.68, 0.44, roomLightFactor)).toFixed(3)})`);
      nightDepth.addColorStop(0.42, `rgba(5, 9, 20, ${(nightF * lerp(0.44, 0.22, roomLightFactor)).toFixed(3)})`);
      nightDepth.addColorStop(0.76, `rgba(5, 8, 18, ${(nightF * lerp(0.40, 0.20, roomLightFactor)).toFixed(3)})`);
      nightDepth.addColorStop(1.0, `rgba(3, 6, 14, ${(nightF * lerp(0.56, 0.30, roomLightFactor)).toFixed(3)})`);
      ctx.fillStyle = nightDepth;
      ctx.fillRect(0, 0, W, H);

      // Deep ceiling & outer-corner darkness vignette (keeps center manuscript/hearth readable when lit)
      const vigCX = toScreenX(0.54);
      const vigCY = toScreenY(0.62);
      const vigR = Math.max(W, H) * 0.78;
      const cornerGrad = ctx.createRadialGradient(vigCX, vigCY, vigR * 0.18, vigCX, vigCY, vigR);
      cornerGrad.addColorStop(0.0, 'rgba(3, 5, 12, 0)');
      cornerGrad.addColorStop(0.52, `rgba(4, 7, 16, ${(nightF * lerp(0.36, 0.20, roomLightFactor)).toFixed(3)})`);
      cornerGrad.addColorStop(1.0, `rgba(2, 4, 11, ${(nightF * lerp(0.82, 0.64, roomLightFactor)).toFixed(3)})`);
      ctx.fillStyle = cornerGrad;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    //    6c. RARE NATURE MOMENT (every 3.5–6 min, Daytime ONLY): Slow cloud shadow passing through
    //        the left window over the unified room, manuscript & hands (6–10% ambient dip),
    //        strictly BEFORE self-emitting hearth fire & beeswax candle glow!
    const cloudShadowIntensity = stepAndDrawDergahDaytimeCloudShadow(
      ctx,
      W,
      H,
      windTime,
      nightF,
      wetColdF,
      prefersReducedMotion()
    );

    // 7. SELF-EMITTING HEARTH FIRE & MELTING BEESWAX CANDLE STRICTLY ABOVE NIGHT DARKENING
    // 7a. Layered photo-integrated Dergâh hearth fire (ember bed, 4 organic flames, log rim light, heat shimmer, sparks)
    const hearthFlicker = drawPhotoDergahHearthFire({
      ctx,
      cx: toScreenX(0.494),
      floorY: toScreenY(0.532),
      archTopY: toScreenY(0.350),
      boxW: drawW * 0.118,
      windTime,
      nightF,
      isCalmPaused,
      isSleeping: p.isSleeping,
    });

    // 7b. Real-time melting beeswax candle seated inside brass candlestick (glows warmly above night darkness!)
    const socketX = toScreenX(0.7928);
    const socketY = toScreenY(0.4448);
    const candleW = drawW * 0.0242;
    const maxCandleH = drawH * 0.235;
    const tiltRad = 0.064;
    const estCandleH = lerp(Math.max(candleW * 0.52, maxCandleH * 0.14), maxCandleH, candleRem);
    const estFlameY = socketY - (estCandleH + candleW * 1.05) * Math.cos(tiltRad);
    const estFlameX = socketX + (estCandleH + candleW * 1.05) * Math.sin(tiltRad);

    // Breathing warm stone-wall halo BEHIND the candle, smoothly descending with candle height!
    // Subtle +8% perceptual warmth lift while a passing daytime cloud softens natural daylight
    drawPhotoCandleWallHalo({
      ctx,
      flameX: estFlameX,
      flameY: estFlameY,
      radius: drawH * 0.27,
      candleFlick: Math.max(0.01, candleFlick * (1 + cloudShadowIntensity * 0.08)),
      flameLit: candleLitF,
      nightF,
      stubFactor: clamp01(0.4 + candleRem * 0.6),
      windTime,
    });

    // Photorealistic seated beeswax candle + melted wax collar + drips + curved ember wick + 3-layer flame + brass rim glints
    const { flameX, flameY } = drawPhotoSeatedBeeswaxCandle({
      ctx,
      socketX,
      socketY,
      candleW,
      socketRX: drawW * 0.0124,
      socketRY: drawH * 0.0056,
      flangeRX: drawW * 0.0231,
      flangeRY: drawH * 0.0103,
      tiltRad,
      maxCandleH,
      minHeightFrac: 0.14,
      remainingRatio: candleRem,
      flameLit: candleLitF,
      emberGlow: p.candleState.emberGlow,
      smokeAge: p.candleState.smokeAge,
      isCalmPaused,
      candleFlick: Math.max(0.01, candleFlick),
      swayNorm: candleSample.sway,
      windTime,
      nightF,
      brassRim: {
        flangeX: toScreenX(0.7932),
        flangeY: toScreenY(0.4438),
        flangeRX: drawW * 0.0231,
        flangeRY: drawH * 0.0103,
        neckX: toScreenX(0.7909),
        neckY: toScreenY(0.4881),
        bulgeX: toScreenX(0.788),
        bulgeY: toScreenY(0.5582),
        saucerX: toScreenX(0.7846),
        saucerY: toScreenY(0.6581),
        saucerRX: drawW * 0.044,
        saucerRY: drawH * 0.022,
      },
    });

    // 8. LUMINOUS LIGHT POOLS STRICTLY ON TOP OF NIGHT DARKNESS (Moonlight shaft + Warm hearth & candle pools!)
    // 9a. Very subtle cool moonlight shaft entering from the left stone window at night
    if (nightF > 0.05) {
      const moonSprite = getMoonWindowGlowSprite();
      const moonBreath = 0.93 + 0.07 * Math.sin(windTime * 0.38);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const r = 135 * imgScale;
      ctx.globalAlpha = clamp01(nightF * 0.1 * (1 - wetColdF * 0.62) * moonBreath);
      ctx.drawImage(
        moonSprite,
        toScreenX(0.148) - r * 0.55,
        toScreenY(0.205) - r * 0.52,
        r * 1.35,
        r * 1.45
      );
      const moonShaft = ctx.createLinearGradient(
        toScreenX(0.132),
        toScreenY(0.07),
        toScreenX(0.305),
        toScreenY(0.48)
      );
      const mA = nightF * (1 - wetColdF * 0.65) * moonBreath;
      moonShaft.addColorStop(0.0, `rgba(176, 204, 250, ${(mA * 0.09).toFixed(3)})`);
      moonShaft.addColorStop(0.52, `rgba(140, 174, 232, ${(mA * 0.04).toFixed(3)})`);
      moonShaft.addColorStop(1.0, 'rgba(98, 132, 200, 0)');
      ctx.fillStyle = moonShaft;
      ctx.beginPath();
      ctx.moveTo(toScreenX(0.118), toScreenY(0.008));
      ctx.lineTo(toScreenX(0.145), toScreenY(0.008));
      ctx.lineTo(toScreenX(0.315), toScreenY(0.47));
      ctx.lineTo(toScreenX(0.224), toScreenY(0.508));
      ctx.lineTo(toScreenX(0.140), toScreenY(0.312));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 9a-i. Audio-reactive Dergâh 1P window glass rain condensation & 6–14 slow droplets
    //       Strictly clipped to locked glass panes ABOVE Night Mode darkening (zero spill onto book/hands/frame)
    stepAndDrawDergahWindowGlassRain({
      ctx,
      traceWindowGlassPanes,
      winGlassL,
      winGlassR,
      glassPanes,
      toScreenX,
      toScreenY,
      imgScale,
      nightF,
      candleFlick,
    });

    // 9a-ii. Synchronized warm hearth reflection on stone arch curve, nearby copper vessels & open manuscript top edge
    //        Audio-reactive: smoothly follows fireLevel + live crackle surges (strictly above Night Mode darkening!)
    {
      const audioReact = stepAudioReactivity();
      const fireReactMul = audioReact.activeVenue === 'dergah_hucresi' ? audioReact.fireLightMul : 1;
      const fireSpreadMul =
        1 + (audioReact.activeVenue === 'dergah_hucresi' ? audioReact.fireSurge * 0.45 : 0);
      const warmSprite = getWarmGlowSprite();
      const fireBoost =
        (0.82 + 0.38 * nightF + cloudShadowIntensity * 0.075) * hearthFlicker * fireReactMul;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      const archR = 148 * imgScale * fireSpreadMul;
      ctx.globalAlpha = clamp01(0.16 * fireBoost);
      ctx.drawImage(
        warmSprite,
        toScreenX(0.494) - archR,
        toScreenY(0.452) - archR * 0.88,
        archR * 2,
        archR * 1.82
      );

      // Subtle warm glint on left-hearth copper vessel & brass silhouette
      const copperR = 76 * imgScale * fireSpreadMul;
      ctx.globalAlpha = clamp01(0.105 * fireBoost);
      ctx.drawImage(
        warmSprite,
        toScreenX(0.348) - copperR,
        toScreenY(0.565) - copperR * 0.82,
        copperR * 2,
        copperR * 1.64
      );

      // Soft warm hearth crackle surge reaching upper candle/arch surround (strictly controlled amber)
      if (audioReact.activeVenue === 'dergah_hucresi' && audioReact.fireSurge > 0.008) {
        const surgeR = 250 * imgScale * fireSpreadMul;
        ctx.globalAlpha = clamp01(audioReact.fireSurge * (0.26 + nightF * 0.24));
        ctx.drawImage(
          warmSprite,
          toScreenX(0.50) - surgeR,
          toScreenY(0.48) - surgeR * 0.82,
          surgeR * 2,
          surgeR * 1.64
        );
      }
      ctx.restore();
    }

    // 9b. Dynamic Candle Light Halos descending smoothly with the melting flame
    if (candleLitF > 0.02) {
      const coreSprite = getCandleCoreGlowSprite();
      const warmSprite = getWarmGlowSprite();
      const flameBoost = (isCalmPaused ? 0.76 : 1.0) * candleLitF;
      const stubFade = clamp01(0.35 + candleRem * 0.65);

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const innerR =
        (50 + 6 * Math.sin(windTime * 5.6)) * imgScale * flameBoost * (0.88 + 0.12 * stubFade);
      ctx.globalAlpha = clamp01(0.54 * candleFlick * (1 + nightF * 0.28));
      ctx.drawImage(
        coreSprite,
        flameX - innerR,
        flameY - innerR * 1.08,
        innerR * 2,
        innerR * 2.15
      );

      ctx.globalCompositeOperation = 'screen';
      const midR =
        (210 + 16 * Math.sin(windTime * 4.2 + 0.4)) * imgScale * (0.84 + 0.16 * stubFade);
      ctx.globalAlpha = clamp01(0.50 * candleFlick * (1 + nightF * 0.46));
      ctx.drawImage(warmSprite, flameX - midR, flameY - midR, midR * 2, midR * 2);

      const brassR = 86 * imgScale;
      ctx.globalAlpha = clamp01(0.32 * candleFlick * (1 + nightF * 0.35));
      ctx.drawImage(
        warmSprite,
        toScreenX(0.7928) - brassR,
        toScreenY(0.502) - brassR * 0.9,
        brassR * 2,
        brassR * 1.8
      );

      const wideR = 420 * imgScale * (0.84 + 0.16 * stubFade);
      ctx.globalAlpha = clamp01(0.24 * candleFlick * (1 + nightF * 0.42));
      ctx.drawImage(warmSprite, flameX - wideR, flameY + 26 * imgScale - wideR, wideR * 2, wideR * 2);
      ctx.restore();
    }

    // 8c. Soft, balanced warm amber candlelight washing gently over the open manuscript & hands
    //     (strictly above the unified night pass so paper & hands glow softly ONLY from candlelight!)
    {
      const warmSprite = getWarmGlowSprite();
      const combinedWave = candleFlick * 0.74;
      if (combinedWave > 0.03) {
        const flameBoost = isCalmPaused ? 0.78 : 1.0;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        const pageRx = 330 * imgScale;
        const pageRy = 215 * imgScale;
        ctx.globalAlpha = clamp01(
          (0.038 + 0.098 * combinedWave) * flameBoost * (1 + nightF * 0.42)
        );
        ctx.drawImage(
          warmSprite,
          toScreenX(0.565) - pageRx,
          toScreenY(0.775) - pageRy,
          pageRx * 2,
          pageRy * 2
        );
        ctx.restore();
      }
    }

    // 10. Soft-blurred warm dust motes & cinematic vignette are rendered by the GPU atmosphere layer


    // 11. Gentle Pause / Rest Serenity Vignette (keeps UI completely clear & legible)
    if (this.sleepLookT > 0.01 || !p.isActivityRunning) {
      const vigAlpha = p.isSleeping ? this.sleepLookT * 0.38 : 0.11;
      if (vigAlpha > 0.01) {
        const vig = getSleepVignetteSprite();
        ctx.save();
        ctx.globalAlpha = clamp01(vigAlpha);
        ctx.drawImage(vig, 0, 0, W, H);
        ctx.restore();
      }
    }

    ctx.restore();
  }

  /**
   * Draws transparent photographed /sol-el.png (left page-holding hand) and /sag-el.png
   * (right reed-pen writing hand, pivot 0.242, 0.402) at ~0.59–0.61 scene height so both
   * dark wool cübbe sleeves exit seamlessly past the bottom edge of the screen, grounded by
   * soft moving contact shadows.
   */
  private drawPhotoHandsLayer(p: {
    ctx: CanvasRenderingContext2D;
    toScreenX: (nx: number) => number;
    toScreenY: (ny: number) => number;
    drawH: number;
    imgScale: number;
    nightF: number;
    candleFlick: number;
  }): void {
    const { ctx, toScreenX, toScreenY, drawH, imgScale } = p;
    const shadowSprite = getSoftHandShadowSprite();

    // 1. LEFT HAND (/sol-el.png) — fingertips resting gently on left page margin (0.350, 0.820)
    const leftHandImg = getCachedImage('/sol-el.png');
    if (leftHandImg) {
      const leftSize = drawH * 0.59; // Within 0.56–0.62; keeps sleeve exiting cleanly past bottom edge!
      const lx = toScreenX(this.photoLeftX);
      const ly = toScreenY(this.photoLeftY);
      const liftPx = this.photoLeftLift * 24 * imgScale;

      // Soft moving contact shadow grounded on left book page beneath palm & fingers
      ctx.save();
      ctx.globalAlpha = clamp01(0.56 - this.photoLeftLift * 0.24);
      const sW = leftSize * (0.34 + this.photoLeftLift * 0.08);
      const sH = leftSize * (0.18 + this.photoLeftLift * 0.05);
      ctx.drawImage(
        shadowSprite,
        lx - sW * 0.56 - liftPx * 0.35,
        ly + 14 * imgScale + liftPx * 0.55 - sH * 0.35,
        sW,
        sH
      );
      ctx.restore();

      // Draw left hand pivoted cleanly at fingertip cluster (0.56, 0.31)
      ctx.save();
      ctx.translate(lx, ly - liftPx);
      ctx.rotate(this.photoLeftRot);
      ctx.drawImage(
        leftHandImg,
        -0.56 * leftSize,
        -0.31 * leftSize,
        leftSize,
        leftSize
      );
      ctx.restore();
    }

    // 2. RIGHT HAND (/sag-el.png) — reed pen tip exact pivot (0.242, 0.402)
    const rightHandImg = getCachedImage('/sag-el.png');
    if (rightHandImg) {
      const rightSize = drawH * 0.61; // Within 0.56–0.62; sleeve stays continuously anchored off bottom edge!
      const rx = toScreenX(this.photoPenX);
      const ry = toScreenY(this.photoPenY);
      const liftPx = this.photoPenLift * 26 * imgScale;

      // Soft moving contact shadow beneath hand & nib (shifts softly as hand lifts toward inkwell or page turn)
      ctx.save();
      ctx.globalAlpha = clamp01(0.58 - this.photoPenLift * 0.26);
      const sW = rightSize * (0.34 + this.photoPenLift * 0.09);
      const sH = rightSize * (0.19 + this.photoPenLift * 0.06);
      ctx.drawImage(
        shadowSprite,
        rx + rightSize * 0.04 - sW * 0.28 + liftPx * 0.22,
        ry + 10 * imgScale + liftPx * 0.55 - sH * 0.32,
        sW,
        sH
      );
      // Tiny crisp nib-tip contact shadow when touching paper
      if (this.photoPenLift < 0.25) {
        const nibA = (1 - this.photoPenLift / 0.25) * 0.38;
        ctx.fillStyle = `rgba(22, 15, 8, ${nibA.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(rx + 2 * imgScale, ry + 2.5 * imgScale, 7 * imgScale, 3.2 * imgScale, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Draw right hand pivoted strictly at pen nib (0.242, 0.402)
      ctx.save();
      ctx.translate(rx, ry - liftPx);
      ctx.rotate(this.photoPenRot);
      ctx.drawImage(
        rightHandImg,
        -0.242 * rightSize,
        -0.402 * rightSize,
        rightSize,
        rightSize
      );
      ctx.restore();
    }
  }

  // Photo-seated beeswax candle rendering is unified in `candleRenderer.ts` (`drawPhotoSeatedBeeswaxCandle`).

  /**
   * Draws a realistic 2.5D curved parchment page lifting from the right side of the open
   * manuscript and arcing gently onto the left page (~1.3s, cubic ease-in-out), casting a
   * soft perspective-projected moving shadow onto the real photographed book pages beneath.
   */
  private drawPhotoCurvedPageTurn(p: {
    ctx: CanvasRenderingContext2D;
    t: number;
    toScreenX: (nx: number) => number;
    toScreenY: (ny: number) => number;
    drawW: number;
    drawH: number;
    candleFlick: number;
    fireGlow: number;
    nightF: number;
    wetColdF: number;
  }): void {
    const { ctx, t, toScreenX, toScreenY, candleFlick, fireGlow, nightF, wetColdF } = p;
    const u = easeInOutCubic(clamp01(t));
    if (u <= 0.002 || u >= 0.998) return;

    // Exact 16:9 photographed open-book paper-interior corner bounds (zero spill onto carved walnut desk!)
    const TL = { x: toScreenX(RAHLE_BOOK_CORNERS.TL.nx), y: toScreenY(RAHLE_BOOK_CORNERS.TL.ny) };
    const TM = { x: toScreenX(RAHLE_BOOK_CORNERS.TM.nx), y: toScreenY(RAHLE_BOOK_CORNERS.TM.ny) };
    const TR = { x: toScreenX(RAHLE_BOOK_CORNERS.TR.nx), y: toScreenY(RAHLE_BOOK_CORNERS.TR.ny) };
    const BL = { x: toScreenX(RAHLE_BOOK_CORNERS.BL.nx), y: toScreenY(RAHLE_BOOK_CORNERS.BL.ny) };
    const BM = { x: toScreenX(RAHLE_BOOK_CORNERS.BM.nx), y: toScreenY(RAHLE_BOOK_CORNERS.BM.ny) };
    const BR = { x: toScreenX(RAHLE_BOOK_CORNERS.BR.nx), y: toScreenY(RAHLE_BOOK_CORNERS.BR.ny) };

    const pageSpanTop = Math.hypot(TR.x - TM.x, TR.y - TM.y);
    const pageSpanBot = Math.hypot(BR.x - BM.x, BR.y - BM.y);

    // 1. PERSPECTIVE MOVING CAST SHADOW ON UNDERLYING PHOTOGRAPHED PAGES
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(TL.x, TL.y);
    ctx.lineTo(TM.x, TM.y);
    ctx.lineTo(TR.x, TR.y);
    ctx.lineTo(BR.x, BR.y);
    ctx.lineTo(BM.x, BM.y);
    ctx.lineTo(BL.x, BL.y);
    ctx.closePath();
    ctx.clip();

    const sinArc = Math.sin(u * Math.PI);
    if (u < 0.62) {
      const rightShadFrac = clamp01(1 - u / 0.62);
      const reach = clamp01(0.18 + rightShadFrac * 0.85);
      const sxTop = lerp(TM.x, TR.x, reach);
      const sxBot = lerp(BM.x, BR.x, reach);
      const sGrad = ctx.createLinearGradient(TM.x, TM.y, sxBot, BM.y);
      const peakA = 0.44 * sinArc;
      sGrad.addColorStop(0.0, `rgba(18, 12, 6, ${(peakA * 0.92).toFixed(3)})`);
      sGrad.addColorStop(0.52, `rgba(22, 15, 8, ${(peakA * 0.56).toFixed(3)})`);
      sGrad.addColorStop(1.0, 'rgba(24, 16, 8, 0)');
      ctx.fillStyle = sGrad;
      ctx.beginPath();
      ctx.moveTo(TM.x, TM.y - 4);
      ctx.lineTo(sxTop, TR.y - 4);
      ctx.lineTo(sxBot, BR.y + 4);
      ctx.lineTo(BM.x, BM.y + 4);
      ctx.closePath();
      ctx.fill();
    }
    if (u > 0.36) {
      const leftShadFrac = clamp01((u - 0.36) / 0.64);
      const reach = clamp01(0.16 + leftShadFrac * 0.86);
      const sxTop = lerp(TM.x, TL.x, reach);
      const sxBot = lerp(BM.x, BL.x, reach);
      const sGrad = ctx.createLinearGradient(TM.x, TM.y, sxBot, BM.y);
      const peakA = 0.42 * sinArc;
      sGrad.addColorStop(0.0, `rgba(16, 11, 6, ${(peakA * 0.88).toFixed(3)})`);
      sGrad.addColorStop(0.55, `rgba(20, 14, 8, ${(peakA * 0.48).toFixed(3)})`);
      sGrad.addColorStop(1.0, 'rgba(22, 15, 8, 0)');
      ctx.fillStyle = sGrad;
      ctx.beginPath();
      ctx.moveTo(TM.x, TM.y - 4);
      ctx.lineTo(sxTop, TL.y - 4);
      ctx.lineTo(sxBot, BL.y + 4);
      ctx.lineTo(BM.x, BM.y + 4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 2. TRUE 3D MULTI-STRIP CURVED PARCHMENT SHEET (N = 14 strips with organic outer-edge lag)
    const strips = 14;
    const topPts: Array<{ x: number; y: number; shade: number }> = [];
    const botPts: Array<{ x: number; y: number; shade: number }> = [];

    for (let i = 0; i <= strips; i++) {
      const s = i / strips;
      const flexLag = Math.sin(u * Math.PI) * 0.14 * Math.pow(s, 1.25);
      const localU = clamp01(u - flexLag);
      const theta = localU * Math.PI;
      const sweepMix = 0.5 - 0.5 * Math.cos(theta);
      const arch = Math.sin(theta);

      const liftTop = arch * pageSpanTop * 0.255 * Math.pow(s, 0.86);
      const liftBot = arch * pageSpanBot * 0.285 * Math.pow(s, 0.86);
      const botLead = Math.sin(theta) * 0.032 * s;
      const sweepBot = clamp01(sweepMix + botLead);

      const rTopX = lerp(TM.x, TR.x, s);
      const rTopY = lerp(TM.y, TR.y, s);
      const lTopX = lerp(TM.x, TL.x, s);
      const lTopY = lerp(TM.y, TL.y, s);

      const rBotX = lerp(BM.x, BR.x, s);
      const rBotY = lerp(BM.y, BR.y, s);
      const lBotX = lerp(BM.x, BL.x, s);
      const lBotY = lerp(BM.y, BL.y, s);

      const midPullTop = arch * pageSpanTop * 0.035 * Math.sin(s * Math.PI);
      const midPullBot = arch * pageSpanBot * 0.042 * Math.sin(s * Math.PI);

      const tx = lerp(rTopX, lTopX, sweepMix) + (sweepMix < 0.5 ? -midPullTop : midPullTop) * 0.3;
      const ty = lerp(rTopY, lTopY, sweepMix) - liftTop;

      const bx = lerp(rBotX, lBotX, sweepBot) + (sweepBot < 0.5 ? -midPullBot : midPullBot) * 0.3;
      const by = lerp(rBotY, lBotY, sweepBot) - liftBot;

      const facing = Math.cos(theta);
      const spineCreaseShadow = 1 - 0.26 * Math.exp(-s * 7.5);
      const archHighlight = 0.09 * Math.sin(s * Math.PI) * arch;
      const shade = clamp((0.88 + facing * 0.14 + archHighlight) * spineCreaseShadow, 0.56, 1.12);

      topPts.push({ x: tx, y: ty, shade });
      botPts.push({ x: bx, y: by, shade });
    }

    // Turning sheet now sits inside the unified pre-night light space -> no duplicate night darkening!
    const warmLift = 1 + (candleFlick * 0.04 + fireGlow * 0.02);
    const baseR = 223 * warmLift;
    const baseG = 205 * (0.98 + candleFlick * 0.025);
    const baseB = 166;

    ctx.save();
    const edgeAlpha = clamp01(Math.min(u / 0.045, (1 - u) / 0.045));
    ctx.globalAlpha = edgeAlpha;

    for (let i = 0; i < strips; i++) {
      const t0 = topPts[i];
      const t1 = topPts[i + 1];
      const b0 = botPts[i];
      const b1 = botPts[i + 1];

      const sh = (t0.shade + t1.shade) * 0.5;
      const r = Math.min(255, Math.round(baseR * sh));
      const g = Math.min(255, Math.round(baseG * sh));
      const b = Math.min(255, Math.round(baseB * sh));

      const dxT = t1.x - t0.x;
      const dyT = t1.y - t0.y;
      const lenT = Math.hypot(dxT, dyT) || 1;
      const oxT = (dxT / lenT) * 0.65;
      const oyT = (dyT / lenT) * 0.65;

      const dxB = b1.x - b0.x;
      const dyB = b1.y - b0.y;
      const lenB = Math.hypot(dxB, dyB) || 1;
      const oxB = (dxB / lenB) * 0.65;
      const oyB = (dyB / lenB) * 0.65;

      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.beginPath();
      ctx.moveTo(t0.x, t0.y);
      ctx.lineTo(t1.x + oxT, t1.y + oyT);
      ctx.lineTo(b1.x + oxB, b1.y + oyB);
      ctx.lineTo(b0.x, b0.y);
      ctx.closePath();
      ctx.fill();
    }

    const sampleSheet = (s: number, v: number) => {
      const f = clamp(s, 0, 1) * strips;
      const idx = Math.min(strips - 1, Math.floor(f));
      const frac = f - idx;
      const tx = lerp(topPts[idx].x, topPts[idx + 1].x, frac);
      const ty = lerp(topPts[idx].y, topPts[idx + 1].y, frac);
      const bx = lerp(botPts[idx].x, botPts[idx + 1].x, frac);
      const by = lerp(botPts[idx].y, botPts[idx + 1].y, frac);
      return { x: lerp(tx, bx, v), y: lerp(ty, by, v) };
    };

    const frameVisibility = clamp01(Math.abs(Math.cos(u * Math.PI)) * 1.15 + 0.14);
    if (frameVisibility > 0.08) {
      if (u < 0.52) {
        // Front face lifting off the right page: carry the actual freshly written ink lines onto the curling leaf!
        const frontVis = clamp01(Math.cos(u * Math.PI) * 1.25);
        this.rahleWriting.renderInkOnTurningSheet({
          ctx,
          sampleSheet,
          imgScale: p.drawH / 900,
          visibility: frontVis,
        });
      } else {
        // Reverse face landing onto the left page: fine 16-row sepia manuscript lines matching the real left page
        const backVis = clamp01(-Math.cos(u * Math.PI) * 1.2);
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.strokeStyle = `rgba(58, 39, 25, ${(0.34 * backVis).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.6, 0.78 * (p.drawH / 900));
        ctx.lineCap = 'round';
        const numRows = 16;
        for (let r = 0; r < numRows; r++) {
          const vRow = lerp(0.08, 0.85, r / (numRows - 1));
          const sStart = 0.08;
          const sEnd = r === numRows - 1 ? 0.62 : 0.80;
          ctx.beginPath();
          const segs = 16;
          for (let k = 0; k <= segs; k++) {
            const frac = k / segs;
            const sPos = lerp(sStart, sEnd, frac);
            const wave = Math.sin(frac * 38 + r * 2.1) * 0.0022;
            const pt = sampleSheet(sPos, vRow + wave);
            if (k === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    ctx.strokeStyle = 'rgba(122, 98, 66, 0.42)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    for (let i = 0; i <= strips; i++) {
      if (i === 0) ctx.moveTo(topPts[i].x, topPts[i].y);
      else ctx.lineTo(topPts[i].x, topPts[i].y);
    }
    ctx.lineTo(botPts[strips].x, botPts[strips].y);
    for (let i = strips - 1; i >= 0; i--) {
      ctx.lineTo(botPts[i].x, botPts[i].y);
    }
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 245, 220, ${(0.52 * sinArc).toFixed(3)})`;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(topPts[strips].x, topPts[strips].y);
    ctx.lineTo(botPts[strips].x, botPts[strips].y);
    ctx.stroke();

    ctx.restore();
  }

  // ===========================================================================
  // MAIN RENDER ENTRY POINT
  // ===========================================================================
  public render(p: FirstPersonRenderParams): void {
    // Use high-resolution /rahle-bg.jpg 2.5D live atmospheric scene once decoded in global cache.
    // Never flash old procedural room walls while loading/decoding.
    const rahleBgImg = getCachedImage('/rahle-bg.jpg');
    if (rahleBgImg) {
      this.renderPhoto25DScene(p, rahleBgImg);
    }
  }

  // ===========================================================================
  // PANORAMIC FIREPLACE FLAMES & MANTEL CANDLES
  // ===========================================================================
  private drawPanoramicFireplaceFlames(
    ctx: CanvasRenderingContext2D,
    cx: number,
    topY: number,
    botY: number,
    w: number,
    windTime: number,
    flick: { intensity: number; sway: number },
    firePresence: number,
    fireFlameStrength: number,
    palette: AtmospherePalette
  ): void {
    const fp = clamp01(firePresence);
    const fs = clamp01(fireFlameStrength);
    const emberMode = 1 - fs;
    const fh = (botY - topY) * 0.45;
    const baseY = botY - 5;

    // Crossed resting oak logs inside stone firebox (always visible even when unlit)
    ctx.save();
    ctx.strokeStyle = 'rgb(34, 22, 15)';
    ctx.lineWidth = Math.max(4, w * 0.09);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.3, baseY + 2);
    ctx.lineTo(cx + w * 0.25, baseY - fh * 0.16);
    ctx.moveTo(cx + w * 0.28, baseY + 2);
    ctx.lineTo(cx - w * 0.22, baseY - fh * 0.18);
    ctx.stroke();
    ctx.restore();

    if (fp <= 0.01) return;

    const glowSprite = emberMode > 0.55 ? getEmberGlowSprite() : getWarmGlowSprite();
    const boost = 1 + palette.nightFactor * 0.30;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const haloR = w * (1.85 + 0.45 * fs);
    ctx.globalAlpha = (0.42 + 0.22 * fs) * flick.intensity * boost;
    ctx.drawImage(glowSprite, cx - haloR, baseY - haloR * 0.95, haloR * 2, haloR * 1.75);
    ctx.restore();

    // Glowing charred logs & crimson-orange ember bed (calm Sakin Kor during pause!)
    const emberPulse = 0.86 + 0.14 * Math.sin(windTime * 1.9 + 0.5);
    ctx.fillStyle = `rgba(255, ${Math.round(lerp(118, 76, emberMode))}, ${Math.round(lerp(28, 18, emberMode))}, ${(0.76 * fp * Math.max(flick.intensity, 0.58 * emberPulse)).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(cx, baseY, w * 0.36, fh * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();

    // Gentle curling smoke wisp during Sakin Kor
    if (emberMode > 0.15) {
      ctx.save();
      ctx.strokeStyle = `rgba(222, 216, 206, ${(0.22 * emberMode * fp).toFixed(3)})`;
      ctx.lineWidth = Math.max(2, w * 0.055);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, baseY - fh * 0.14);
      ctx.bezierCurveTo(
        cx + Math.sin(windTime * 1.1) * w * 0.12,
        lerp(baseY, topY, 0.42),
        cx - Math.cos(windTime * 0.9) * w * 0.14,
        lerp(baseY, topY, 0.74),
        cx + Math.sin(windTime * 0.72) * w * 0.08,
        topY + 6
      );
      ctx.stroke();
      ctx.restore();
    }

    // 3 lively fire tongues when active
    const flameLevel = fp * fs;
    if (flameLevel > 0.02) {
      ctx.save();
      ctx.globalAlpha = clamp01(flameLevel * 1.2);
      const tongues = [
        { ox: -w * 0.14, h: fh * 0.80, bw: w * 0.16, ph: 0.2 },
        { ox: 0, h: fh * 1.06, bw: w * 0.21, ph: 1.5 },
        { ox: w * 0.15, h: fh * 0.74, bw: w * 0.15, ph: 2.9 },
      ];
      for (const t of tongues) {
        const swayX = Math.sin(windTime * 5.2 + t.ph) * t.bw * 0.34 + flick.sway * t.bw * 0.2;
        const th =
          t.h * (0.28 + 0.72 * flameLevel) * (0.9 + 0.14 * Math.sin(windTime * 7.4 + t.ph));
        const bw = t.bw * (0.6 + 0.4 * flameLevel);
        const grad = ctx.createLinearGradient(cx + t.ox, baseY, cx + t.ox + swayX, baseY - th);
        grad.addColorStop(0.0, 'rgba(255, 108, 18, 0.94)');
        grad.addColorStop(0.45, 'rgba(255, 188, 56, 0.92)');
        grad.addColorStop(0.85, 'rgba(255, 244, 176, 0.76)');
        grad.addColorStop(1.0, 'rgba(255, 250, 210, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(cx + t.ox - bw, baseY);
        ctx.quadraticCurveTo(cx + t.ox - bw * 0.5, baseY - th * 0.55, cx + t.ox + swayX, baseY - th);
        ctx.quadraticCurveTo(cx + t.ox + bw * 0.55, baseY - th * 0.52, cx + t.ox + bw, baseY);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // ===========================================================================
  // LEFT RESERVE STACK OF 2–3 THICK 3D LEATHER-BOUND CLASSICAL VOLUMES
  // ===========================================================================
  private drawLeftReserveBookStack(
    ctx: CanvasRenderingContext2D,
    layout: DeskLayout,
    candleGlow: number,
    fireGlow: number
  ): void {
    const { u, vCenter, du, dv } = layout.stackUV;

    // 1. Sturdy antique dark-umber base folio grounding the stack (so stack always shows 2–3 thick volumes!)
    const baseLedger: BookVolumeSpec = {
      id: 'taba',
      coverLight: '#5a3b22',
      coverMid: '#432a17',
      coverDark: '#26160b',
      spineGold: '#bfa05c',
      ribbonColor: '#6d2a24',
      borderColor: 'rgba(130, 88, 42, 0.5)',
      headingColor: 'rgba(120, 48, 28, 0.8)',
      paperTint: [228, 212, 178],
      pageStyle: 'classical',
      pageSeed: 901,
    };

    this.drawClosed3DVolume(
      ctx,
      layout,
      baseLedger,
      u - 0.01,
      vCenter + 0.04,
      du * 1.08,
      dv * 1.05,
      -0.06,
      1.05,
      0,
      candleGlow,
      fireGlow
    );

    // 2. Resting volumes from our 3-book library (bottom -> top), skipping any book currently in mid-air transit!
    let stackElev = 14;
    for (let i = 0; i < this.stackOrder.length; i++) {
      const volIdx = this.stackOrder[i];
      if (this.swapTransitBookIdx === volIdx) continue;
      const vol = this.volumes[volIdx];
      const offsetU = i === 0 ? 0.008 : -0.006;
      const offsetV = i === 0 ? 0.005 : -0.028;
      const rot = i === 0 ? 0.05 : -0.09;
      this.drawClosed3DVolume(
        ctx,
        layout,
        vol,
        u + offsetU,
        vCenter + offsetV,
        du * (i === 0 ? 0.99 : 0.94),
        dv * (i === 0 ? 0.96 : 0.91),
        rot,
        0.96,
        stackElev,
        candleGlow,
        fireGlow
      );
      stackElev += 14;
    }
  }

  /**
   * Renders a full-scale 3D closed leather-bound classical book in true eye-level perspective:
   * - Visible thick front cream page block with fine horizontal page striations
   * - Rounded gilded spine with raised bands
   * - Embossed leather top cover with gold corner border, Ottoman şemse medallion & folded miklep
   * - Grounded contact shadow scaled by elevation
   */
  private drawClosed3DVolume(
    ctx: CanvasRenderingContext2D,
    layout: DeskLayout,
    vol: BookVolumeSpec,
    centerU: number,
    centerV: number,
    du: number,
    dv: number,
    rotRad: number,
    thicknessScale: number,
    elevPx: number,
    candleGlow: number,
    fireGlow: number
  ): void {
    const vTop = centerV - dv * 0.5;
    const vBot = centerV + dv * 0.5;
    const tl = layout.project(centerU - du * 0.5, vTop);
    const tr = layout.project(centerU + du * 0.5, vTop);
    const bl = layout.project(centerU - du * 0.5, vBot);
    const br = layout.project(centerU + du * 0.5, vBot);

    const cx = (tl.x + tr.x + bl.x + br.x) * 0.25;
    const cy = (tl.y + tr.y + bl.y + br.y) * 0.25;
    const scale = (bl.s + br.s) * 0.5;
    const blockH = Math.max(10, 14.5 * scale * thicknessScale);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotRad);
    ctx.translate(-cx, -cy);

    // 1. Contact & lift shadow cast onto desk or volume beneath
    const shOffX = 4 + elevPx * 0.25;
    const shOffY = 6 + elevPx * 0.45;
    ctx.fillStyle = `rgba(5, 3, 2, ${(0.56 - clamp01(elevPx / 60) * 0.22).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(tl.x + shOffX, tl.y + shOffY);
    ctx.lineTo(tr.x + shOffX + 4, tr.y + shOffY);
    ctx.lineTo(br.x + shOffX + 6, br.y + shOffY + 4);
    ctx.lineTo(bl.x + shOffX - 4, bl.y + shOffY + 4);
    ctx.closePath();
    ctx.fill();

    // Shift upward by stack/carry elevation
    const liftY = -elevPx;

    // 2. Bottom leather board base
    ctx.fillStyle = vol.coverDark;
    ctx.beginPath();
    ctx.moveTo(bl.x - 2, bl.y + liftY);
    ctx.lineTo(br.x + 2, br.y + liftY);
    ctx.lineTo(br.x + 2, br.y + liftY + 3.5);
    ctx.lineTo(bl.x - 2, bl.y + liftY + 3.5);
    ctx.closePath();
    ctx.fill();

    // 3. Thick 3D front cream page block facing camera (with fine horizontal page layers!)
    const warm = 0.86 + candleGlow * 0.14 + fireGlow * 0.08;
    const pR = Math.min(255, Math.round(vol.paperTint[0] * warm * 0.88));
    const pG = Math.min(255, Math.round(vol.paperTint[1] * warm * 0.86));
    const pB = Math.min(255, Math.round(vol.paperTint[2] * warm * 0.82));

    const frontGrad = ctx.createLinearGradient(bl.x, bl.y + liftY - blockH, bl.x, bl.y + liftY);
    frontGrad.addColorStop(0.0, `rgb(${Math.round(pR * 0.78)}, ${Math.round(pG * 0.75)}, ${Math.round(pB * 0.68)})`);
    frontGrad.addColorStop(0.35, `rgb(${pR}, ${pG}, ${pB})`);
    frontGrad.addColorStop(0.85, `rgb(${Math.round(pR * 0.86)}, ${Math.round(pG * 0.83)}, ${Math.round(pB * 0.76)})`);
    frontGrad.addColorStop(1.0, `rgb(${Math.round(pR * 0.65)}, ${Math.round(pG * 0.61)}, ${Math.round(pB * 0.54)})`);

    ctx.fillStyle = frontGrad;
    ctx.beginPath();
    ctx.moveTo(bl.x + 1, bl.y + liftY - blockH);
    ctx.lineTo(br.x - 1, br.y + liftY - blockH);
    ctx.lineTo(br.x - 1, br.y + liftY);
    ctx.lineTo(bl.x + 1, bl.y + liftY);
    ctx.closePath();
    ctx.fill();

    // Fine horizontal page striations on front edge
    ctx.strokeStyle = 'rgba(92, 72, 46, 0.34)';
    ctx.lineWidth = 0.75;
    for (let s = 1; s <= 4; s++) {
      const f = s / 5;
      ctx.beginPath();
      ctx.moveTo(bl.x + 2, bl.y + liftY - blockH * f);
      ctx.lineTo(br.x - 2, br.y + liftY - blockH * f);
      ctx.stroke();
    }

    // 4. Right side 3D cream page block edge (perspective visible!)
    ctx.fillStyle = `rgb(${Math.round(pR * 0.76)}, ${Math.round(pG * 0.73)}, ${Math.round(pB * 0.66)})`;
    ctx.beginPath();
    ctx.moveTo(tr.x - 1, tr.y + liftY - blockH * 0.8);
    ctx.lineTo(br.x - 1, br.y + liftY - blockH);
    ctx.lineTo(br.x - 1, br.y + liftY);
    ctx.lineTo(tr.x - 1, tr.y + liftY);
    ctx.closePath();
    ctx.fill();

    // 5. Rounded dark leather spine along left flank with raised gold ribs
    const spineW = Math.max(8, (bl.x - tl.x) * 0.1 + 10 * scale);
    ctx.fillStyle = vol.coverDark;
    ctx.beginPath();
    ctx.moveTo(tl.x - 2, tl.y + liftY - blockH * 0.8);
    ctx.lineTo(bl.x - 2, bl.y + liftY - blockH);
    ctx.lineTo(bl.x - 2, bl.y + liftY + 2);
    ctx.lineTo(tl.x - 2, tl.y + liftY + 1);
    ctx.closePath();
    ctx.fill();

    // 6. Top embossed leather cover board in perspective trapezoid!
    const topTL = { x: tl.x - 2, y: tl.y + liftY - blockH * 0.82 };
    const topTR = { x: tr.x + 2, y: tr.y + liftY - blockH * 0.82 };
    const topBL = { x: bl.x - 2, y: bl.y + liftY - blockH };
    const topBR = { x: br.x + 2, y: br.y + liftY - blockH };

    const coverGrad = ctx.createLinearGradient(topTL.x, topTL.y, topBR.x, topBR.y);
    coverGrad.addColorStop(0.0, vol.coverLight);
    coverGrad.addColorStop(0.55, vol.coverMid);
    coverGrad.addColorStop(1.0, vol.coverDark);

    ctx.fillStyle = coverGrad;
    ctx.beginPath();
    ctx.moveTo(topTL.x, topTL.y);
    ctx.lineTo(topTR.x, topTR.y);
    ctx.lineTo(topBR.x, topBR.y);
    ctx.lineTo(topBL.x, topBL.y);
    ctx.closePath();
    ctx.fill();

    // Subtle leather spine crease & gilded horizontal spine bands
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    ctx.beginPath();
    ctx.moveTo(topTL.x, topTL.y);
    ctx.lineTo(topTL.x + spineW * 0.7, topTL.y);
    ctx.lineTo(topBL.x + spineW, topBL.y);
    ctx.lineTo(topBL.x, topBL.y);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = vol.spineGold;
    ctx.lineWidth = 1.3;
    for (let b = 1; b <= 4; b++) {
      const f = b / 5;
      const sx = lerp(topTL.x, topBL.x, f);
      const sy = lerp(topTL.y, topBL.y, f);
      ctx.beginPath();
      ctx.moveTo(sx + 1, sy);
      ctx.lineTo(sx + spineW * 0.72, sy);
      ctx.stroke();
    }

    // Gold-tooled perspective inset border & central Ottoman şemse medallion
    const inset = 0.12;
    const bTL = { x: lerp(topTL.x, topTR.x, inset + 0.06), y: lerp(topTL.y, topBL.y, inset) };
    const bTR = { x: lerp(topTL.x, topTR.x, 1 - inset), y: lerp(topTR.y, topBR.y, inset) };
    const bBR = { x: lerp(topBL.x, topBR.x, 1 - inset), y: lerp(topTR.y, topBR.y, 1 - inset) };
    const bBL = { x: lerp(topBL.x, topBR.x, inset + 0.06), y: lerp(topTL.y, topBL.y, 1 - inset) };
    ctx.strokeStyle = `rgba(218, 178, 102, ${(0.46 + candleGlow * 0.22).toFixed(3)})`;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.moveTo(bTL.x, bTL.y);
    ctx.lineTo(bTR.x, bTR.y);
    ctx.lineTo(bBR.x, bBR.y);
    ctx.lineTo(bBL.x, bBL.y);
    ctx.closePath();
    ctx.stroke();

    // Central şemse almond medallion
    const medX = (bTL.x + bTR.x + bBL.x + bBR.x) * 0.25;
    const medY = (bTL.y + bTR.y + bBL.y + bBR.y) * 0.25;
    const medRX = (topBR.x - topBL.x) * 0.13;
    const medRY = (topBL.y - topTL.y) * 0.16;
    ctx.fillStyle = 'rgba(214, 174, 94, 0.16)';
    ctx.beginPath();
    ctx.ellipse(medX, medY, medRX, medRY, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Warm rim highlight along upper-right leather bevel catching candle light
    if (candleGlow > 0.04) {
      ctx.strokeStyle = `rgba(255, 214, 138, ${(0.28 * candleGlow).toFixed(3)})`;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(topTL.x, topTL.y + 0.8);
      ctx.lineTo(topTR.x, topTR.y + 0.8);
      ctx.lineTo(topBR.x, topBR.y);
      ctx.stroke();
    }

    ctx.restore();
  }

  // ===========================================================================
  // MAIN 3D PERSPECTIVE OPEN BOOK (40–45% RAHLE WIDTH, ARCHED PAGES, BLOCK THICKNESS, MIKLEP)
  // ===========================================================================
  private drawMain3DOpenBook(
    ctx: CanvasRenderingContext2D,
    layout: DeskLayout,
    vol: BookVolumeSpec,
    candleGlow: number,
    fireGlow: number
  ): void {
    const { u: centerU, vTop, vBot, halfDU } = layout.mainBookUV;

    // If fully closed (openT near 0 during SWAP_MAIN_BOOK), draw as thick closed 3D volume on left half!
    if (this.mainOpenT <= 0.04) {
      this.drawClosed3DVolume(
        ctx,
        layout,
        vol,
        centerU - halfDU * 0.5,
        (vTop + vBot) * 0.5,
        halfDU * 1.05,
        (vBot - vTop) * 0.92,
        0,
        1.15,
        0,
        candleGlow,
        fireGlow
      );
      return;
    }

    const openT = clamp01(this.mainOpenT);
    const leftDU = halfDU;
    const rightDU = halfDU * openT;

    // Perspective vertices of the open book spread
    const spineTop = layout.project(centerU, vTop);
    const spineBot = layout.project(centerU, vBot);
    const leftTop = layout.project(centerU - leftDU, vTop);
    const leftBot = layout.project(centerU - leftDU, vBot);
    const rightTop = layout.project(centerU + rightDU, vTop);
    const rightBot = layout.project(centerU + rightDU, vBot);

    const scale = spineBot.s;
    const blockH = Math.max(12, 17.5 * scale); // substantial 3D stacked page-block height facing camera!
    const archH = Math.max(7, 12.5 * scale); // natural convex dome arch of thick open pages!
    const coverPadTop = 6.5 * spineTop.s;
    const coverPadBot = 8.5 * scale;
    const warmBoost = 0.86 + candleGlow * 0.16 + fireGlow * 0.07;

    ctx.save();

    // 1. Deep multi-layer contact shadow grounding the open leather boards onto the walnut rahle
    ctx.fillStyle = 'rgba(5, 3, 2, 0.44)';
    ctx.beginPath();
    ctx.moveTo(leftTop.x - coverPadTop - 8, leftTop.y + 4);
    ctx.lineTo(rightTop.x + coverPadTop + 26 * openT, rightTop.y + 4);
    ctx.lineTo(rightBot.x + coverPadBot + 24 * openT, rightBot.y + 16);
    ctx.lineTo(leftBot.x - coverPadBot - 10, leftBot.y + 16);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(2, 1, 1, 0.78)';
    ctx.beginPath();
    ctx.moveTo(leftTop.x - coverPadTop - 2, leftTop.y + 2);
    ctx.lineTo(rightTop.x + coverPadTop + 6, rightTop.y + 2);
    ctx.lineTo(rightBot.x + coverPadBot + 6, rightBot.y + 7);
    ctx.lineTo(leftBot.x - coverPadBot - 2, leftBot.y + 7);
    ctx.closePath();
    ctx.fill();

    // 2. Classic Ottoman Miklep (pointed leather envelope flap extending gracefully off right cover!)
    if (openT > 0.45) {
      const mAlpha = clamp01((openT - 0.45) / 0.55);
      const mOutTop = 26 * spineTop.s * mAlpha;
      const mOutMid = 40 * ((spineTop.s + scale) * 0.5) * mAlpha;
      const mOutBot = 30 * scale * mAlpha;
      const rMidX = lerp(rightTop.x, rightBot.x, 0.5) + coverPadBot * 0.8;
      const rMidY = lerp(rightTop.y, rightBot.y, 0.5);

      ctx.fillStyle = vol.coverMid;
      ctx.beginPath();
      ctx.moveTo(rightTop.x + coverPadTop * 0.5, rightTop.y + 2);
      ctx.lineTo(lerp(rightTop.x, rightBot.x, 0.28) + mOutTop, lerp(rightTop.y, rightBot.y, 0.28));
      ctx.lineTo(rMidX + mOutMid, rMidY);
      ctx.lineTo(lerp(rightTop.x, rightBot.x, 0.74) + mOutBot, lerp(rightTop.y, rightBot.y, 0.74));
      ctx.lineTo(rightBot.x + coverPadBot * 0.5, rightBot.y + 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = `rgba(214, 174, 94, ${(0.52 * mAlpha).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    // 3. Thick Leather Cover Boards resting flat on rahle beneath the 3D page block
    const coverGrad = ctx.createLinearGradient(leftTop.x, leftTop.y, rightBot.x, rightBot.y);
    coverGrad.addColorStop(0.0, vol.coverLight);
    coverGrad.addColorStop(0.5, vol.coverMid);
    coverGrad.addColorStop(1.0, vol.coverDark);

    ctx.fillStyle = coverGrad;
    ctx.beginPath();
    ctx.moveTo(leftTop.x - coverPadTop, leftTop.y - 5);
    ctx.lineTo(rightTop.x + coverPadTop, rightTop.y - 5);
    ctx.lineTo(rightBot.x + coverPadBot, rightBot.y + 4);
    ctx.lineTo(leftBot.x - coverPadBot, leftBot.y + 4);
    ctx.closePath();
    ctx.fill();

    // Subtle dark leather board thickness lip at front edge
    ctx.fillStyle = vol.coverDark;
    ctx.fillRect(leftBot.x - coverPadBot, rightBot.y + 2, rightBot.x - leftBot.x + coverPadBot * 2, 4.5);

    // Gold-tooled cover border peeking around the page edges
    ctx.strokeStyle = `rgba(214, 174, 96, ${(0.42 + candleGlow * 0.16).toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(leftTop.x - coverPadTop * 0.55, leftTop.y - 2);
    ctx.lineTo(rightTop.x + coverPadTop * 0.55, rightTop.y - 2);
    ctx.lineTo(rightBot.x + coverPadBot * 0.55, rightBot.y + 1);
    ctx.lineTo(leftBot.x - coverPadBot * 0.55, leftBot.y + 1);
    ctx.closePath();
    ctx.stroke();

    // 4. 3D FRONT STACKED PAGE-BLOCK THICKNESS FACING CAMERA (with realistic spine dip & page striations!)
    const pR = Math.min(255, Math.round(vol.paperTint[0] * warmBoost));
    const pG = Math.min(255, Math.round(vol.paperTint[1] * warmBoost));
    const pB = Math.min(255, Math.round(vol.paperTint[2] * warmBoost));

    // Left front page-block face (arched along top where page crests, dipping down into spine gutter!)
    const lMidBotX = lerp(leftBot.x, spineBot.x, 0.52);
    const lTopEdgeY = leftBot.y - blockH * 0.85;
    const spineFrontY = spineBot.y - blockH * 0.28;

    const frontEdgeGrad = ctx.createLinearGradient(0, leftBot.y - blockH - archH, 0, leftBot.y);
    frontEdgeGrad.addColorStop(0.0, `rgb(${Math.round(pR * 0.86)}, ${Math.round(pG * 0.83)}, ${Math.round(pB * 0.76)})`);
    frontEdgeGrad.addColorStop(0.55, `rgb(${Math.round(pR * 0.76)}, ${Math.round(pG * 0.72)}, ${Math.round(pB * 0.64)})`);
    frontEdgeGrad.addColorStop(1.0, `rgb(${Math.round(pR * 0.56)}, ${Math.round(pG * 0.52)}, ${Math.round(pB * 0.45)})`);

    ctx.fillStyle = frontEdgeGrad;
    ctx.beginPath();
    ctx.moveTo(leftBot.x, leftBot.y);
    ctx.lineTo(leftBot.x, lTopEdgeY);
    ctx.quadraticCurveTo(lMidBotX, lTopEdgeY - archH, spineBot.x, spineFrontY);
    ctx.lineTo(spineBot.x, spineBot.y);
    ctx.closePath();
    ctx.fill();

    // Layered horizontal page-edge lines on left front block
    ctx.strokeStyle = 'rgba(84, 62, 38, 0.34)';
    ctx.lineWidth = 0.8;
    for (let s = 1; s <= 4; s++) {
      const f = s / 5;
      ctx.beginPath();
      ctx.moveTo(leftBot.x + 1, lerp(leftBot.y, lTopEdgeY, f));
      ctx.quadraticCurveTo(
        lMidBotX,
        lerp(leftBot.y, lTopEdgeY - archH, f),
        spineBot.x,
        lerp(spineBot.y, spineFrontY, f)
      );
      ctx.stroke();
    }

    // Right front page-block face (same 3D arched striations!)
    const rMidBotX = lerp(spineBot.x, rightBot.x, 0.48);
    const rTopEdgeY = rightBot.y - blockH * 0.85;
    if (rightDU > 0.02) {
      ctx.fillStyle = frontEdgeGrad;
      ctx.beginPath();
      ctx.moveTo(spineBot.x, spineBot.y);
      ctx.lineTo(spineBot.x, spineFrontY);
      ctx.quadraticCurveTo(rMidBotX, rTopEdgeY - archH, rightBot.x, rTopEdgeY);
      ctx.lineTo(rightBot.x, rightBot.y);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(84, 62, 38, 0.34)';
      ctx.lineWidth = 0.8;
      for (let s = 1; s <= 4; s++) {
        const f = s / 5;
        ctx.beginPath();
        ctx.moveTo(spineBot.x, lerp(spineBot.y, spineFrontY, f));
        ctx.quadraticCurveTo(
          rMidBotX,
          lerp(rightBot.y, rTopEdgeY - archH, f),
          rightBot.x - 1,
          lerp(rightBot.y, rTopEdgeY, f)
        );
        ctx.stroke();
      }
    }

    // Small dark hollow leather spine tunnel visible right at the bottom center binding (şiraze!)
    ctx.fillStyle = '#1c100a';
    ctx.beginPath();
    ctx.ellipse(spineBot.x, spineBot.y - blockH * 0.14, 5.2 * scale, blockH * 0.22, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = vol.spineGold;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(spineBot.x, spineBot.y - blockH * 0.14, 4.4 * scale, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();

    // 5. DOMED / ARCHED OPEN LEFT & RIGHT PAGES (True 3D cylindrical curvature shading!)
    const lTopFarY = leftTop.y - blockH * 0.56;
    const spineFarY = spineTop.y - blockH * 0.20;
    const rTopFarY = rightTop.y - blockH * 0.56;
    const archFar = archH * 0.65;
    const lMidTopX = lerp(leftTop.x, spineTop.x, 0.52);
    const rMidTopX = lerp(spineTop.x, rightTop.x, 0.48);

    // Left arched page surface
    const leftPageGrad = ctx.createLinearGradient(leftBot.x, 0, spineBot.x, 0);
    leftPageGrad.addColorStop(0.0, `rgb(${Math.round(pR * 0.90)}, ${Math.round(pG * 0.88)}, ${Math.round(pB * 0.84)})`);
    leftPageGrad.addColorStop(0.45, `rgb(${Math.min(255, Math.round(pR * 1.03))}, ${Math.min(255, Math.round(pG * 1.02))}, ${Math.min(255, Math.round(pB * 1.0))})`);
    leftPageGrad.addColorStop(0.84, `rgb(${Math.round(pR * 0.93)}, ${Math.round(pG * 0.90)}, ${Math.round(pB * 0.85)})`);
    leftPageGrad.addColorStop(1.0, `rgb(${Math.round(pR * 0.62)}, ${Math.round(pG * 0.58)}, ${Math.round(pB * 0.52)})`);

    ctx.fillStyle = leftPageGrad;
    ctx.beginPath();
    ctx.moveTo(leftTop.x, lTopFarY);
    ctx.quadraticCurveTo(lMidTopX, lTopFarY - archFar, spineTop.x, spineFarY);
    ctx.lineTo(spineBot.x, spineFrontY);
    ctx.quadraticCurveTo(lMidBotX, lTopEdgeY - archH, leftBot.x, lTopEdgeY);
    ctx.closePath();
    ctx.fill();

    // Right arched page surface
    if (rightDU > 0.02) {
      const rightPageGrad = ctx.createLinearGradient(spineBot.x, 0, rightBot.x, 0);
      rightPageGrad.addColorStop(0.0, `rgb(${Math.round(pR * 0.65)}, ${Math.round(pG * 0.61)}, ${Math.round(pB * 0.55)})`);
      rightPageGrad.addColorStop(0.18, `rgb(${Math.round(pR * 0.96)}, ${Math.round(pG * 0.94)}, ${Math.round(pB * 0.89)})`);
      rightPageGrad.addColorStop(0.58, `rgb(${Math.min(255, Math.round(pR * 1.04))}, ${Math.min(255, Math.round(pG * 1.03))}, ${Math.min(255, Math.round(pB * 1.01))})`);
      rightPageGrad.addColorStop(1.0, `rgb(${Math.round(pR * 0.92)}, ${Math.round(pG * 0.90)}, ${Math.round(pB * 0.86)})`);

      ctx.fillStyle = rightPageGrad;
      ctx.beginPath();
      ctx.moveTo(spineTop.x, spineFarY);
      ctx.quadraticCurveTo(rMidTopX, rTopFarY - archFar, rightTop.x, rTopFarY);
      ctx.lineTo(rightBot.x, rTopEdgeY);
      ctx.quadraticCurveTo(rMidBotX, rTopEdgeY - archH, spineBot.x, spineFrontY);
      ctx.closePath();
      ctx.fill();
    }

    // 6. PERSPECTIVE-WARPED CALLIGRAPHIC TEXT ON LEFT & RIGHT ARCHED PAGES!
    this.drawPerspectiveManuscriptPage(
      ctx,
      { x: leftTop.x, y: lTopFarY },
      { x: spineTop.x, y: spineFarY },
      { x: spineBot.x, y: spineFrontY },
      { x: leftBot.x, y: lTopEdgeY },
      archFar,
      archH,
      vol,
      vol.pageSeed * 2,
      true
    );

    if (rightDU > 0.06) {
      const rightSeed = (this.mainPageTurnT > 0.02 ? vol.pageSeed + 1 : vol.pageSeed) * 2 + 1;
      this.drawPerspectiveManuscriptPage(
        ctx,
        { x: spineTop.x, y: spineFarY },
        { x: rightTop.x, y: rTopFarY },
        { x: rightBot.x, y: rTopEdgeY },
        { x: spineBot.x, y: spineFrontY },
        archFar,
        archH,
        vol,
        rightSeed,
        false
      );
    }

    // 7. Deep recessed spine gutter crease
    ctx.strokeStyle = 'rgba(26, 16, 8, 0.56)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(spineTop.x, spineFarY);
    ctx.lineTo(spineBot.x, spineFrontY);
    ctx.stroke();

    // 8. Draped Silk Bookmark Ribbon (ipek ayraç — distinct color per volume!) flowing over 3D front edge onto desk!
    if (openT > 0.5) {
      ctx.save();
      ctx.globalAlpha = clamp01((openT - 0.5) * 2);
      // Soft shadow under draped tail on desk
      ctx.strokeStyle = 'rgba(6, 4, 2, 0.45)';
      ctx.lineWidth = Math.max(4.5, 5.2 * scale);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(spineBot.x + 2, spineBot.y + 3);
      ctx.quadraticCurveTo(spineBot.x - 10 * scale, spineBot.y + 18 * scale, spineBot.x + 8 * scale, spineBot.y + 34 * scale);
      ctx.stroke();

      // Silk ribbon body
      ctx.strokeStyle = vol.ribbonColor;
      ctx.lineWidth = Math.max(3.6, 4.2 * scale);
      ctx.beginPath();
      ctx.moveTo(spineTop.x, spineFarY + 4);
      ctx.lineTo(spineBot.x, spineFrontY);
      ctx.lineTo(spineBot.x, spineBot.y);
      ctx.quadraticCurveTo(spineBot.x - 10 * scale, spineBot.y + 16 * scale, spineBot.x + 7 * scale, spineBot.y + 32 * scale);
      ctx.stroke();

      // Delicate woven gold edge sheen along silk ribbon
      ctx.strokeStyle = 'rgba(232, 192, 112, 0.58)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();
    }

    // 9. Realistic 3D Curved Page Turn Leaf (when turning a page in Main Book!)
    if (this.mainPageTurnT > 0.01 && this.mainPageTurnT < 0.99 && openT > 0.92) {
      this.drawPerspectiveTurningLeaf(
        ctx,
        { x: spineTop.x, y: spineFarY },
        { x: spineBot.x, y: spineFrontY },
        { x: leftTop.x, y: lTopFarY },
        { x: leftBot.x, y: lTopEdgeY },
        { x: rightTop.x, y: rTopFarY },
        { x: rightBot.x, y: rTopEdgeY },
        this.mainPageTurnT,
        archH,
        pR,
        pG,
        pB
      );
    }

    // 10. Dynamic Closing/Opening Cover Flap Arc when openT ∈ (0.04..0.96) during SWAP_MAIN_BOOK!
    if (openT > 0.04 && openT < 0.96) {
      const ang = (1 - openT) * Math.PI;
      const lift = Math.sin(ang) * 44 * scale;
      const flapTopX = spineTop.x + Math.cos(ang) * (rightTop.x - spineTop.x) / Math.max(0.15, openT);
      const flapBotX = spineBot.x + Math.cos(ang) * (rightBot.x - spineBot.x) / Math.max(0.15, openT);

      ctx.save();
      ctx.fillStyle = openT < 0.5 ? vol.coverMid : `rgb(${Math.round(pR * 0.92)}, ${Math.round(pG * 0.89)}, ${Math.round(pB * 0.82)})`;
      ctx.beginPath();
      ctx.moveTo(spineTop.x, spineFarY);
      ctx.lineTo(flapTopX, spineFarY - lift * 0.72);
      ctx.lineTo(flapBotX, spineFrontY - lift);
      ctx.lineTo(spineBot.x, spineFrontY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = vol.coverDark;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  /**
   * Draws perspective-warped Ottoman/classical calligraphic text & cetvel border mapped directly
   * onto a quad (tl, tr, br, bl) with convex page dome curvature!
   */
  private drawPerspectiveManuscriptPage(
    ctx: CanvasRenderingContext2D,
    tl: { x: number; y: number },
    tr: { x: number; y: number },
    br: { x: number; y: number },
    bl: { x: number; y: number },
    archFar: number,
    archNear: number,
    vol: BookVolumeSpec,
    seed: number,
    isLeftPage: boolean
  ): void {
    // Bilinear + dome arch point mapper: s ∈ [0..1] left->right, t ∈ [0..1] top->bottom
    const mapPt = (s: number, t: number) => {
      const tx = lerp(tl.x, tr.x, s);
      const ty = lerp(tl.y, tr.y, s);
      const bx = lerp(bl.x, br.x, s);
      const by = lerp(bl.y, br.y, s);
      const arch = lerp(archFar, archNear, t) * Math.sin(s * Math.PI) * 0.56;
      return { x: lerp(tx, bx, t), y: lerp(ty, by, t) - arch };
    };

    const padL = isLeftPage ? 0.14 : 0.09;
    const padR = isLeftPage ? 0.09 : 0.14;
    const padT = 0.09;
    const padB = 0.09;

    // 1. Subtle aged âharlı paper edge warmth & perspective-mapped double Cetvel frame (crimson + gold leaf)
    const drawFrame = (inset: number, color: string, lw: number) => {
      const s0 = padL + inset;
      const s1 = 1 - padR - inset;
      const t0 = padT + inset;
      const t1 = 1 - padB - inset;
      const p00 = mapPt(s0, t0);
      const p10 = mapPt(s1, t0);
      const p11 = mapPt(s1, t1);
      const p01 = mapPt(s0, t1);
      const pMidTop = mapPt((s0 + s1) * 0.5, t0);
      const pMidBot = mapPt((s0 + s1) * 0.5, t1);

      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(p00.x, p00.y);
      ctx.quadraticCurveTo(pMidTop.x, pMidTop.y - 2, p10.x, p10.y);
      ctx.lineTo(p11.x, p11.y);
      ctx.quadraticCurveTo(pMidBot.x, pMidBot.y - 2, p01.x, p01.y);
      ctx.closePath();
      ctx.stroke();
    };

    // Subtle paper-fiber warmth lines across cream âharlı sheet
    ctx.save();
    ctx.strokeStyle = 'rgba(138, 106, 66, 0.07)';
    ctx.lineWidth = 0.7;
    for (let f = 1; f <= 5; f++) {
      const ft = f / 6;
      const fa = mapPt(0.05, ft);
      const fb = mapPt(0.95, ft);
      ctx.beginPath();
      ctx.moveTo(fa.x, fa.y);
      ctx.lineTo(fb.x, fb.y);
      ctx.stroke();
    }
    ctx.restore();

    drawFrame(0, vol.borderColor, 1.25);
    drawFrame(0.017, 'rgba(202, 158, 72, 0.62)', 0.9);
    drawFrame(0.029, 'rgba(138, 52, 40, 0.34)', 0.55);

    // Delicate illuminated corner rosettes (tezhip köşebent dots)
    ctx.fillStyle = 'rgba(196, 148, 62, 0.58)';
    for (const [cs, ct] of [
      [padL + 0.008, padT + 0.008],
      [1 - padR - 0.008, padT + 0.008],
      [padL + 0.008, 1 - padB - 0.008],
      [1 - padR - 0.008, 1 - padB - 0.008],
    ]) {
      const cp = mapPt(cs, ct);
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Organic flowing Ottoman/Arabic-inspired calligraphic manuscript script (zero mechanical dashes!)
    const rand = createSeededRand(seed * 7919 + 17);
    const lines = vol.pageStyle === 'verse' ? 8 : 9;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 0; i < lines; i++) {
      const t = lerp(padT + 0.085, 1 - padB - 0.065, (i + 0.5) / lines);
      const isHeading = i === 0 && isLeftPage;
      const inkCol = isHeading ? vol.headingColor : 'rgba(34, 24, 16, 0.80)';
      const dotCol = isHeading ? vol.headingColor : 'rgba(42, 29, 19, 0.66)';
      ctx.strokeStyle = inkCol;
      ctx.fillStyle = dotCol;
      ctx.lineWidth = isHeading ? 1.55 : 1.05;

      const sStart = padL + 0.055 + (isHeading ? 0.17 : 0);
      const sEnd = 1 - padR - 0.055 - (isHeading ? 0.17 : rand() * 0.075);

      if (vol.pageStyle === 'verse' && !isHeading) {
        const midGap = (sStart + sEnd) * 0.5;
        const cols: Array<[number, number]> = [
          [sStart, midGap - 0.042],
          [midGap + 0.042, sEnd],
        ];
        for (const [cs0, cs1] of cols) {
          this.strokeCalligraphyRun(ctx, mapPt, cs0, cs1, t, rand, isHeading);
        }
      } else {
        this.strokeCalligraphyRun(ctx, mapPt, sStart, sEnd, t, rand, isHeading);
      }
    }

    // 3. Delicate organic slanted marginal commentary notes (hâşiye) — flowing curved strokes!
    const hasHashiye = vol.pageStyle === 'hashiye' || seed % 2 === 0;
    if (hasHashiye) {
      ctx.strokeStyle = 'rgba(54, 38, 25, 0.48)';
      ctx.lineWidth = 0.76;
      const ms0 = isLeftPage ? 0.022 : 1 - padR + 0.022;
      const ms1 = isLeftPage ? padL - 0.022 : 0.978;
      const noteCount = vol.pageStyle === 'hashiye' ? 7 : 4;
      for (let m = 0; m < noteCount; m++) {
        const mt = 0.22 + m * 0.064;
        const a = mapPt(ms0, mt);
        const mid = mapPt((ms0 + ms1) * 0.5, mt - 0.008);
        const b = mapPt(ms1, mt - 0.018);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mid.x, mid.y + (m % 2 === 0 ? 1.4 : -1.1), b.x, b.y);
        ctx.stroke();
      }
    }
  }

  /**
   * Draws an organic, flowing cursive calligraphic line with sinuous connected ligatures,
   * graceful curved bowls/descenders, softly slanted ascenders, and delicate diacritic dots.
   */
  private strokeCalligraphyRun(
    ctx: CanvasRenderingContext2D,
    mapPt: (s: number, t: number) => { x: number; y: number },
    sStart: number,
    sEnd: number,
    t: number,
    rand: () => number,
    isHeading = false
  ): void {
    let s = sStart;
    while (s < sEnd - 0.036) {
      const wordSpan = Math.min(sEnd - s, 0.052 + rand() * 0.095);
      const subSteps = 3 + Math.floor(rand() * 3);

      // Connected flowing calligraphic ligature wave (sinuous horizontal ribbon with organic curvature)
      ctx.beginPath();
      const pFirst = mapPt(s, t);
      ctx.moveTo(pFirst.x, pFirst.y + (rand() - 0.5) * 0.8);
      for (let k = 1; k <= subSteps; k++) {
        const sk0 = s + ((k - 0.5) / subSteps) * wordSpan;
        const sk1 = s + (k / subSteps) * wordSpan;
        const pm = mapPt(sk0, t);
        const p1 = mapPt(sk1, t);
        const isLast = k === subSteps;
        // Occasional graceful nun/ya descending bowl at word tail
        const bowlDip = isLast && rand() < 0.52 ? 2.4 + rand() * 1.9 : (rand() - 0.45) * 2.1;
        const liftEnd = isLast && rand() < 0.45 ? -1.4 : (rand() - 0.5) * 1.2;
        ctx.quadraticCurveTo(pm.x, pm.y + bowlDip, p1.x, p1.y + liftEnd);
      }
      ctx.stroke();

      // Graceful gently slanted calligraphic ascender (elif / lam — curved, NEVER a rigid vertical stick!)
      if (rand() < 0.42) {
        const asS = s + wordSpan * (0.2 + rand() * 0.55);
        const pa = mapPt(asS, t);
        const hAsc = (isHeading ? 4.4 : 3.4) + rand() * 1.9;
        const lean = -1.1 - rand() * 0.9;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y + 0.4);
        ctx.quadraticCurveTo(pa.x + lean * 0.3, pa.y - hAsc * 0.55, pa.x + lean, pa.y - hAsc);
        ctx.stroke();
      }

      // Delicate calligraphic nokta (diacritic dot / pair) above or below the word
      if (rand() < 0.56) {
        const dotS = s + wordSpan * (0.25 + rand() * 0.5);
        const pd = mapPt(dotS, t);
        const above = rand() < 0.62;
        const dy = above ? -(2.3 + rand() * 1.4) : 2.5 + rand() * 1.3;
        ctx.beginPath();
        ctx.arc(pd.x, pd.y + dy, 0.72, 0, Math.PI * 2);
        if (rand() < 0.36) {
          ctx.arc(pd.x + 1.8, pd.y + dy - 0.2, 0.65, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      s += wordSpan + 0.022 + rand() * 0.024;
    }
  }

  /** Renders a realistic 3D perspective curling page leaf lifting from right to left across the book arch */
  private drawPerspectiveTurningLeaf(
    ctx: CanvasRenderingContext2D,
    spineTop: { x: number; y: number },
    spineBot: { x: number; y: number },
    leftTop: { x: number; y: number },
    leftBot: { x: number; y: number },
    rightTop: { x: number; y: number },
    rightBot: { x: number; y: number },
    t: number,
    archH: number,
    pR: number,
    pG: number,
    pB: number
  ): void {
    const angle = t * Math.PI;
    const cosA = Math.cos(angle);
    const lift = Math.sin(angle);

    // Outer edge sweeps smoothly from right page outer edge -> over arch -> left page outer edge
    const tipTopX =
      cosA >= 0
        ? lerp(spineTop.x, rightTop.x, cosA)
        : lerp(spineTop.x, leftTop.x, -cosA);
    const tipBotX =
      cosA >= 0
        ? lerp(spineBot.x, rightBot.x, cosA)
        : lerp(spineBot.x, leftBot.x, -cosA);
    const curlTopY = lift * (archH * 2.5);
    const curlBotY = lift * (archH * 3.4);

    ctx.save();
    // Moving cast shadow on pages beneath the elevated leaf
    ctx.fillStyle = `rgba(14, 9, 4, ${(0.30 * lift).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(spineTop.x, spineTop.y);
    ctx.lineTo(tipTopX + (t < 0.5 ? 10 : -10), lerp(spineTop.y, rightTop.y, 0.3) + 5);
    ctx.lineTo(tipBotX + (t < 0.5 ? 12 : -12), lerp(spineBot.y, rightBot.y, 0.3) + 8);
    ctx.lineTo(spineBot.x, spineBot.y);
    ctx.closePath();
    ctx.fill();

    // Lit curved parchment body
    const grad = ctx.createLinearGradient(spineBot.x, 0, tipBotX, 0);
    const hiR = Math.min(255, Math.round(pR * (1.04 + lift * 0.05)));
    const hiG = Math.min(255, Math.round(pG * (1.03 + lift * 0.04)));
    const hiB = Math.min(255, Math.round(pB * (1.0 + lift * 0.03)));
    grad.addColorStop(0.0, `rgb(${Math.round(pR * 0.72)}, ${Math.round(pG * 0.69)}, ${Math.round(pB * 0.62)})`);
    grad.addColorStop(0.42, `rgb(${hiR}, ${hiG}, ${hiB})`);
    grad.addColorStop(1.0, `rgb(${Math.round(pR * 0.88)}, ${Math.round(pG * 0.85)}, ${Math.round(pB * 0.78)})`);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(spineTop.x, spineTop.y);
    ctx.quadraticCurveTo(
      lerp(spineTop.x, tipTopX, 0.55),
      spineTop.y - curlTopY,
      tipTopX,
      lerp(rightTop.y, leftTop.y, t) - curlTopY * 0.35
    );
    ctx.lineTo(tipBotX, lerp(rightBot.y, leftBot.y, t) - curlBotY * 0.28);
    ctx.quadraticCurveTo(
      lerp(spineBot.x, tipBotX, 0.55),
      spineBot.y - curlBotY * 0.92,
      spineBot.x,
      spineBot.y
    );
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(134, 108, 72, 0.44)';
    ctx.lineWidth = 0.95;
    ctx.stroke();
    ctx.restore();
  }

  // ===========================================================================
  // RIGHT OPEN NOTEBOOK (MECMÛA) IN FULL 3D PERSPECTIVE WITH REAL-TIME WET INK
  // ===========================================================================
  private drawPerspectiveNotebook(
    ctx: CanvasRenderingContext2D,
    layout: DeskLayout,
    windTime: number,
    candleGlow: number,
    fireGlow: number
  ): void {
    const { u: centerU, vTop, vBot, halfDU } = layout.notebookUV;
    const spineTop = layout.project(centerU, vTop);
    const spineBot = layout.project(centerU, vBot);
    const leftTop = layout.project(centerU - halfDU, vTop);
    const leftBot = layout.project(centerU - halfDU, vBot);
    const rightTop = layout.project(centerU + halfDU, vTop);
    const rightBot = layout.project(centerU + halfDU, vBot);

    const scale = spineBot.s;
    const blockH = Math.max(8, 11.5 * scale);
    const archH = Math.max(4.5, 7.5 * scale);
    const padT = 5 * spineTop.s;
    const padB = 6 * scale;
    const warm = 0.87 + candleGlow * 0.16 + fireGlow * 0.05;
    const pR = Math.min(255, Math.round(240 * warm));
    const pG = Math.min(255, Math.round(226 * warm));
    const pB = Math.min(255, Math.round(194 * warm));

    ctx.save();
    // Slight natural angle on the notebook
    const cx = (spineTop.x + spineBot.x) * 0.5;
    const cy = (spineTop.y + spineBot.y) * 0.5;
    ctx.translate(cx, cy);
    ctx.rotate(0.055);
    ctx.translate(-cx, -cy);

    // 1. Grounded cast & AO contact shadow
    ctx.fillStyle = 'rgba(5, 3, 2, 0.44)';
    ctx.beginPath();
    ctx.moveTo(leftTop.x - padT - 4, leftTop.y + 4);
    ctx.lineTo(rightTop.x + padT + 8, rightTop.y + 4);
    ctx.lineTo(rightBot.x + padB + 10, rightBot.y + 12);
    ctx.lineTo(leftBot.x - padB - 6, leftBot.y + 12);
    ctx.closePath();
    ctx.fill();

    // 2. Dark olive-brown leather notebook cover
    ctx.fillStyle = '#393022';
    ctx.beginPath();
    ctx.moveTo(leftTop.x - padT, leftTop.y - 4);
    ctx.lineTo(rightTop.x + padT, rightTop.y - 4);
    ctx.lineTo(rightBot.x + padB, rightBot.y + 3);
    ctx.lineTo(leftBot.x - padB, leftBot.y + 3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(196, 160, 96, 0.36)';
    ctx.lineWidth = 0.95;
    ctx.stroke();

    // 3. 3D front stacked cream page block
    const lEdgeY = leftBot.y - blockH * 0.85;
    const sEdgeY = spineBot.y - blockH * 0.32;
    const rEdgeY = rightBot.y - blockH * 0.85;
    const lMidBotX = lerp(leftBot.x, spineBot.x, 0.5);
    const rMidBotX = lerp(spineBot.x, rightBot.x, 0.5);

    ctx.fillStyle = `rgb(${Math.round(pR * 0.74)}, ${Math.round(pG * 0.70)}, ${Math.round(pB * 0.62)})`;
    ctx.beginPath();
    ctx.moveTo(leftBot.x, leftBot.y);
    ctx.lineTo(leftBot.x, lEdgeY);
    ctx.quadraticCurveTo(lMidBotX, lEdgeY - archH, spineBot.x, sEdgeY);
    ctx.quadraticCurveTo(rMidBotX, rEdgeY - archH, rightBot.x, rEdgeY);
    ctx.lineTo(rightBot.x, rightBot.y);
    ctx.closePath();
    ctx.fill();

    // 4. Open arched left & right ruled writing pages
    const lFarY = leftTop.y - blockH * 0.52;
    const sFarY = spineTop.y - blockH * 0.22;
    const rFarY = rightTop.y - blockH * 0.52;
    const lMidTopX = lerp(leftTop.x, spineTop.x, 0.5);
    const rMidTopX = lerp(spineTop.x, rightTop.x, 0.5);
    const archFar = archH * 0.62;

    const lGrad = ctx.createLinearGradient(leftBot.x, 0, spineBot.x, 0);
    lGrad.addColorStop(0, `rgb(${Math.round(pR * 0.92)}, ${Math.round(pG * 0.90)}, ${Math.round(pB * 0.86)})`);
    lGrad.addColorStop(0.75, `rgb(${pR}, ${pG}, ${pB})`);
    lGrad.addColorStop(1, `rgb(${Math.round(pR * 0.68)}, ${Math.round(pG * 0.65)}, ${Math.round(pB * 0.58)})`);
    ctx.fillStyle = lGrad;
    ctx.beginPath();
    ctx.moveTo(leftTop.x, lFarY);
    ctx.quadraticCurveTo(lMidTopX, lFarY - archFar, spineTop.x, sFarY);
    ctx.lineTo(spineBot.x, sEdgeY);
    ctx.quadraticCurveTo(lMidBotX, lEdgeY - archH, leftBot.x, lEdgeY);
    ctx.closePath();
    ctx.fill();

    const rGrad = ctx.createLinearGradient(spineBot.x, 0, rightBot.x, 0);
    rGrad.addColorStop(0, `rgb(${Math.round(pR * 0.70)}, ${Math.round(pG * 0.67)}, ${Math.round(pB * 0.60)})`);
    rGrad.addColorStop(0.22, `rgb(${pR}, ${pG}, ${pB})`);
    rGrad.addColorStop(1, `rgb(${Math.round(pR * 0.95)}, ${Math.round(pG * 0.94)}, ${Math.round(pB * 0.90)})`);
    ctx.fillStyle = rGrad;
    ctx.beginPath();
    ctx.moveTo(spineTop.x, sFarY);
    ctx.quadraticCurveTo(rMidTopX, rFarY - archFar, rightTop.x, rFarY);
    ctx.lineTo(rightBot.x, rEdgeY);
    ctx.quadraticCurveTo(rMidBotX, rEdgeY - archH, spineBot.x, sEdgeY);
    ctx.closePath();
    ctx.fill();

    // Bilinear mappers for left & right notebook pages
    const mapLeft = (s: number, t: number) => ({
      x: lerp(lerp(leftTop.x, spineTop.x, s), lerp(leftBot.x, spineBot.x, s), t),
      y:
        lerp(lerp(lFarY, sFarY, s), lerp(lEdgeY, sEdgeY, s), t) -
        lerp(archFar, archH, t) * Math.sin(s * Math.PI) * 0.52,
    });
    const mapRight = (s: number, t: number) => ({
      x: lerp(lerp(spineTop.x, rightTop.x, s), lerp(spineBot.x, rightBot.x, s), t),
      y:
        lerp(lerp(sFarY, rFarY, s), lerp(sEdgeY, rEdgeY, s), t) -
        lerp(archFar, archH, t) * Math.sin(s * Math.PI) * 0.52,
    });

    // Faint hand-drawn ruled lines on both notebook pages
    const rows = 7;
    ctx.strokeStyle = 'rgba(138, 114, 78, 0.22)';
    ctx.lineWidth = 0.7;
    for (let r = 0; r < rows; r++) {
      const rt = 0.14 + ((r + 0.72) / rows) * 0.74;
      const la = mapLeft(0.12, rt);
      const lb = mapLeft(0.90, rt);
      const ra = mapRight(0.10, rt);
      const rb = mapRight(0.90, rt);
      ctx.beginPath();
      ctx.moveTo(la.x, la.y);
      ctx.lineTo(lb.x, lb.y);
      ctx.moveTo(ra.x, ra.y);
      ctx.lineTo(rb.x, rb.y);
      ctx.stroke();
    }

    // Completed notes on LEFT notebook page
    this.drawPerspectiveNotebookLines(
      ctx,
      mapLeft,
      [
        { row: 0, progress: 1, writtenAt: -100, seed: this.nbPageSeed + 1 },
        { row: 1, progress: 1, writtenAt: -100, seed: this.nbPageSeed + 2 },
        { row: 2, progress: 1, writtenAt: -100, seed: this.nbPageSeed + 3 },
        { row: 3, progress: 0.78, writtenAt: -100, seed: this.nbPageSeed + 4 },
      ],
      rows,
      windTime,
      candleGlow
    );

    // Real-time wet-ink lines being written on RIGHT notebook page!
    this.drawPerspectiveNotebookLines(
      ctx,
      mapRight,
      this.nbLines,
      rows,
      windTime,
      candleGlow
    );

    // Spine fold shadow
    ctx.strokeStyle = 'rgba(34, 22, 12, 0.48)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(spineTop.x, sFarY);
    ctx.lineTo(spineBot.x, sEdgeY);
    ctx.stroke();

    // Notebook page flip animation when page fills up
    if (this.nbPageTurnT > 0.01 && this.nbPageTurnT < 0.99) {
      this.drawPerspectiveTurningLeaf(
        ctx,
        { x: spineTop.x, y: sFarY },
        { x: spineBot.x, y: sEdgeY },
        { x: leftTop.x, y: lFarY },
        { x: leftBot.x, y: lEdgeY },
        { x: rightTop.x, y: rFarY },
        { x: rightBot.x, y: rEdgeY },
        this.nbPageTurnT,
        archH,
        pR,
        pG,
        pB
      );
    }

    ctx.restore();
  }

  private drawPerspectiveNotebookLines(
    ctx: CanvasRenderingContext2D,
    mapPt: (s: number, t: number) => { x: number; y: number },
    lines: NotebookLine[],
    totalRows: number,
    windTime: number,
    candleGlow: number
  ): void {
    ctx.save();
    ctx.lineCap = 'round';
    for (const ln of lines) {
      if (ln.progress <= 0.01) continue;
      const rt = 0.14 + ((ln.row + 0.64) / totalRows) * 0.74;
      const rand = createSeededRand(ln.seed * 4133 + 19);
      const sStart = 0.11;
      const sEnd = lerp(0.11, 0.89, clamp01(ln.progress));

      // Fresh glossy wet-ink sheen for ~2.6 seconds, then dries matte!
      const inkAge = Math.max(0, windTime - ln.writtenAt);
      const wetness = clamp01(1 - inkAge / 2.6);

      let s = sStart;
      while (s < sEnd - 0.02) {
        const seg = Math.min(sEnd - s, 0.065 + rand() * 0.11);
        const p0 = mapPt(s, rt);
        const pm = mapPt(s + seg * 0.5, rt);
        const p1 = mapPt(s + seg, rt);
        const dip = (rand() - 0.48) * 2.2;

        ctx.strokeStyle = wetness > 0.05 ? 'rgba(16, 11, 8, 0.94)' : 'rgba(38, 28, 20, 0.80)';
        ctx.lineWidth = 1.28;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.quadraticCurveTo(pm.x, pm.y + dip, p1.x, p1.y + (rand() - 0.5) * 0.9);
        ctx.stroke();

        // Warm amber candlelight glint on wet soot ink!
        if (wetness > 0.06 && candleGlow > 0.05) {
          ctx.strokeStyle = `rgba(255, 224, 150, ${(wetness * candleGlow * 0.58).toFixed(3)})`;
          ctx.lineWidth = 0.78;
          ctx.beginPath();
          ctx.moveTo(p0.x + 0.5, p0.y - 0.6);
          ctx.quadraticCurveTo(pm.x, pm.y + dip - 0.6, p1.x - 0.4, p1.y - 0.5);
          ctx.stroke();
        }
        s += seg + 0.025 + rand() * 0.032;
      }
    }
    ctx.restore();
  }

  // ===========================================================================
  // HUMAN-SCALE HOKKA (CERAMIC/BRASS INKWELL), RIHDAN, MAKTA & KAMIŞ KALEM
  // ===========================================================================
  private drawInkwellAndWritingTools(
    ctx: CanvasRenderingContext2D,
    layout: DeskLayout,
    windTime: number,
    candleGlow: number
  ): void {
    const hp = layout.project(layout.hokkaUV.u, layout.hokkaUV.v);
    const mp = layout.project(layout.maktaUV.u, layout.maktaUV.v);
    const hr = Math.max(15, hp.rowW * (layout.isPortrait ? 0.048 : 0.040));
    const mLen = Math.max(58, mp.rowW * (layout.isPortrait ? 0.175 : 0.155));

    ctx.save();

    // 1. Antique brass rıhdan (sand shaker) behind-left of hokka
    const rihX = hp.x - hr * 1.95;
    const rihY = hp.y - hr * 0.25;
    const rihR = hr * 0.58;
    ctx.fillStyle = 'rgba(6, 4, 2, 0.48)';
    ctx.beginPath();
    ctx.ellipse(rihX + 2, rihY + rihR * 0.55, rihR * 1.1, rihR * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    const rihGrad = ctx.createLinearGradient(rihX - rihR, rihY, rihX + rihR, rihY);
    rihGrad.addColorStop(0, '#5a411c');
    rihGrad.addColorStop(0.38, '#cfa452');
    rihGrad.addColorStop(1, '#483113');
    ctx.fillStyle = rihGrad;
    ctx.beginPath();
    ctx.ellipse(rihX, rihY + rihR * 0.22, rihR * 0.92, rihR * 0.50, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(rihX - rihR * 0.68, rihY - rihR * 0.72, rihR * 1.36, rihR * 0.98);
    ctx.fillStyle = '#dcb564';
    ctx.beginPath();
    ctx.ellipse(rihX, rihY - rihR * 0.72, rihR * 0.70, rihR * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Substantial Hand-Proportioned Ceramic & Brass-Collared Hokka (3D Eye-Level Cylinder!)
    ctx.fillStyle = 'rgba(5, 3, 2, 0.48)';
    ctx.beginPath();
    ctx.ellipse(hp.x + 3, hp.y + hr * 0.68, hr * 1.32, hr * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(2, 1, 1, 0.78)';
    ctx.beginPath();
    ctx.ellipse(hp.x, hp.y + hr * 0.56, hr * 1.12, hr * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();

    // Glazed dark ceramic bulbous body (3D cylindrical height seen from ~38°!)
    const bodyGrad = ctx.createLinearGradient(hp.x - hr * 1.1, hp.y, hp.x + hr * 1.1, hp.y);
    bodyGrad.addColorStop(0.0, '#1e1915');
    bodyGrad.addColorStop(0.32, '#4a4036');
    bodyGrad.addColorStop(0.62, '#625548');
    bodyGrad.addColorStop(1.0, '#181410');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(hp.x, hp.y + hr * 0.24, hr * 1.08, hr * 0.54, 0, 0, Math.PI);
    ctx.lineTo(hp.x - hr * 1.02, hp.y - hr * 0.42);
    ctx.ellipse(hp.x, hp.y - hr * 0.42, hr * 1.02, hr * 0.46, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();

    // Warm ceramic glaze highlight catching upper-right candle!
    ctx.fillStyle = `rgba(255, 224, 162, ${(0.22 + candleGlow * 0.24).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(hp.x + hr * 0.46, hp.y - hr * 0.02, hr * 0.16, hr * 0.34, -0.18, 0, Math.PI * 2);
    ctx.fill();

    // Thick antique brass collar neck & rim lip
    const lipGrad = ctx.createLinearGradient(hp.x - hr * 0.88, hp.y - hr * 0.65, hp.x + hr * 0.88, hp.y - hr * 0.25);
    lipGrad.addColorStop(0.0, '#6a4d22');
    lipGrad.addColorStop(0.35, '#e2be70');
    lipGrad.addColorStop(0.75, '#a07834');
    lipGrad.addColorStop(1.0, '#563c18');
    ctx.fillStyle = lipGrad;
    ctx.beginPath();
    ctx.ellipse(hp.x, hp.y - hr * 0.46, hr * 0.84, hr * 0.40, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 232, 168, 0.42)';
    ctx.lineWidth = 1.0;
    ctx.stroke();

    // Recessed glossy dark soot ink pool (is mürekkebi)
    ctx.fillStyle = '#0c0807';
    ctx.beginPath();
    ctx.ellipse(hp.x, hp.y - hr * 0.47, hr * 0.60, hr * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    // Candlelight specular reflection on ink surface
    ctx.fillStyle = `rgba(255, 226, 156, ${(0.30 + candleGlow * 0.42).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(hp.x + hr * 0.18, hp.y - hr * 0.51, hr * 0.19, hr * 0.08, -0.18, 0, Math.PI * 2);
    ctx.fill();

    // Expanding subtle ink ripple right after pen dip!
    if (this.inkRippleAge < 1.35) {
      const rp = this.inkRippleAge / 1.35;
      ctx.strokeStyle = `rgba(255, 214, 138, ${((1 - rp) * 0.48).toFixed(3)})`;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(
        hp.x,
        hp.y - hr * 0.47,
        hr * (0.14 + rp * 0.42),
        hr * (0.07 + rp * 0.20),
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
    }

    // 3. Carved Bone & Walnut Makta (Pen Rest)
    ctx.save();
    ctx.translate(mp.x, mp.y);
    ctx.rotate(-0.16);
    ctx.fillStyle = 'rgba(6, 4, 2, 0.48)';
    ctx.beginPath();
    ctx.roundRect(-mLen * 0.34, 4, mLen * 0.68, 11, 3.5);
    ctx.fill();
    const restGrad = ctx.createLinearGradient(-mLen * 0.34, -5, mLen * 0.34, 6);
    restGrad.addColorStop(0, '#c6b088');
    restGrad.addColorStop(0.5, '#e6d7b4');
    restGrad.addColorStop(1, '#a48d66');
    ctx.fillStyle = restGrad;
    ctx.beginPath();
    ctx.roundRect(-mLen * 0.34, -4.5, mLen * 0.68, 9.5, 3.5);
    ctx.fill();
    ctx.restore();

    // 4. Resting Reed Pen (Kamış Kalem) on Makta whenever not held by right hand!
    if (!this.penInHand) {
      this.drawReedPen(
        ctx,
        mp.x - mLen * 0.48,
        mp.y + mLen * 0.08,
        mp.x + mLen * 0.58,
        mp.y - mLen * 0.16,
        0.24,
        1.05,
        windTime
      );
    }

    ctx.restore();
  }

  /** Renders a substantial beveled-nib Ottoman reed pen (kamış kalem) proportional to human fingers */
  private drawReedPen(
    ctx: CanvasRenderingContext2D,
    tipX: number,
    tipY: number,
    endX: number,
    endY: number,
    inkWet: number,
    thicknessScale: number,
    _windTime: number
  ): void {
    const dx = endX - tipX;
    const dy = endY - tipY;
    const len = Math.max(12, Math.hypot(dx, dy));
    const ang = Math.atan2(dy, dx);
    const ts = thicknessScale;

    ctx.save();
    ctx.translate(tipX, tipY);
    ctx.rotate(ang);

    // Cast shadow beneath reed barrel
    ctx.strokeStyle = 'rgba(8, 5, 3, 0.36)';
    ctx.lineWidth = 5.4 * ts;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(5, 5.5);
    ctx.lineTo(len, 6.5);
    ctx.stroke();

    // Seasoned warm-amber bamboo/reed barrel
    const shaftGrad = ctx.createLinearGradient(0, -3.6 * ts, 0, 3.6 * ts);
    shaftGrad.addColorStop(0.0, '#e0b46e');
    shaftGrad.addColorStop(0.45, '#a87034');
    shaftGrad.addColorStop(1.0, '#5a3515');
    ctx.fillStyle = shaftGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(14 * ts, -3.0 * ts);
    ctx.lineTo(len, -3.7 * ts);
    ctx.lineTo(len, 3.7 * ts);
    ctx.lineTo(14 * ts, 3.0 * ts);
    ctx.closePath();
    ctx.fill();

    // Bamboo node joint ring
    ctx.strokeStyle = 'rgba(58, 32, 11, 0.68)';
    ctx.lineWidth = 1.9 * ts;
    ctx.beginPath();
    ctx.moveTo(len * 0.58, -3.8 * ts);
    ctx.lineTo(len * 0.58, 3.8 * ts);
    ctx.stroke();

    // Diagonal calligraphy nib stained with dark soot ink
    ctx.fillStyle = '#18100c';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(12 * ts, -2.5 * ts);
    ctx.lineTo(10 * ts, 2.2 * ts);
    ctx.closePath();
    ctx.fill();

    if (inkWet > 0.08) {
      ctx.fillStyle = `rgba(255, 224, 146, ${(inkWet * 0.62).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(3.2 * ts, -0.4 * ts, 1.5 * ts, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // ===========================================================================
  // WARM FLICKERING CANDLE & HEARTH LIGHT WASH ON RAHLE & PAGES (60 FPS CACHED!)
  // ===========================================================================
  private drawWarmDeskLightWash(
    ctx: CanvasRenderingContext2D,
    layout: DeskLayout,
    flameX: number,
    flameY: number,
    candleGlow: number,
    fireCX: number,
    fireBotY: number,
    fireGlow: number,
    palette: AtmospherePalette
  ): void {
    const sprite = getWarmGlowSprite();
    const nightBoost = 1 + palette.nightFactor * 0.30;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    if (candleGlow > 0.02) {
      const r1 = layout.wTop * 0.62;
      ctx.globalAlpha = 0.42 * candleGlow * nightBoost;
      ctx.drawImage(sprite, flameX - r1, flameY - r1 * 0.72, r1 * 2, r1 * 1.75);

      const nbCenter = layout.project(layout.notebookUV.u, (layout.notebookUV.vTop + layout.notebookUV.vBot) * 0.5);
      const r2 = layout.wTop * 0.36;
      ctx.globalAlpha = 0.24 * candleGlow * nightBoost;
      ctx.drawImage(sprite, nbCenter.x - r2, nbCenter.y - r2 * 0.85, r2 * 2, r2 * 1.7);
    }

    if (fireGlow > 0.02) {
      const rf = layout.wTop * 0.58;
      ctx.globalAlpha = 0.22 * fireGlow * nightBoost;
      ctx.drawImage(
        sprite,
        Math.max(-rf * 0.35, fireCX) - rf * 0.65,
        Math.min(layout.topY, fireBotY) - rf * 0.45,
        rf * 1.85,
        rf * 1.65
      );
    }

    ctx.restore();
  }

  // ===========================================================================
  // 100% OPAQUE WRIST-LOCKED FOREGROUND ARMS, CÜBBE SLEEVES, HANDS & TESBİH
  // ===========================================================================
  private drawForegroundHandsAndTools(
    ctx: CanvasRenderingContext2D,
    layout: DeskLayout,
    activePose: ActiveRestPose,
    windTime: number,
    candleGlow: number,
    fireGlow: number,
    daylight: number,
    tesbihBeadProgress: number,
    tesbihPullPulse: number
  ): void {
    const retractOffsetY = easeInOutCubic(this.handRetractT) * layout.h * 0.68;
    const lp = layout.project(this.leftHand.u, this.leftHand.v);
    const rp = layout.project(this.rightHand.u, this.rightHand.v);
    lp.y += retractOffsetY;
    rp.y += retractOffsetY;

    const baseScale = clamp(layout.wTop * (layout.isPortrait ? 0.00205 : 0.00175), 0.74, 1.32);
    const leftScale = baseScale * clamp(lp.s * 0.82, 0.78, 1.24);
    const rightScale = baseScale * clamp(rp.s * 0.82, 0.78, 1.24);
    const warmGlow = clamp(candleGlow * 0.85 + fireGlow * 0.55, 0, 1.35);

    // Anchor thick wool cübbe sleeves firmly beyond bottom-left & bottom-right corners (ZERO floating wrists!)
    const leftAnchorX = Math.min(-30, layout.cx - layout.wBot * 0.46);
    const leftAnchorY = layout.botY + 135;
    const rightAnchorX = Math.max(layout.cx + layout.wBot * 0.46, layout.cx + 280);
    const rightAnchorY = layout.botY + 135;

    // 1. Left Hand + 100% Opaque Draped Dark Wool Cübbe Forearm Sleeve
    drawOpaqueFirstPersonArmAndHand({
      ctx,
      side: -1,
      hx: lp.x,
      hy: lp.y,
      angle: this.leftHand.angle,
      scale: leftScale,
      lift: this.leftHand.lift,
      grip: this.leftHand.grip,
      sleeveAnchorX: leftAnchorX,
      sleeveAnchorY: leftAnchorY,
      warmGlow,
      daylight,
    });

    // 2. If Tesbih pose, draw bead-by-bead sliding walnut Tesbih anchored to Right Hand thumb/index pinch!
    if (activePose === 'tesbih') {
      const cosA = Math.cos(this.rightHand.angle);
      const sinA = Math.sin(this.rightHand.angle);
      const localPinchX = -24 * rightScale;
      const localPinchY = -22 * rightScale;
      const pinchX = rp.x + localPinchX * cosA - localPinchY * sinA;
      const pinchY = rp.y + localPinchX * sinA + localPinchY * cosA;

      drawAnimatedFirstPersonTesbih({
        ctx,
        pinchX,
        pinchY,
        scale: rightScale,
        beadProgress: tesbihBeadProgress,
        pullPulse: tesbihPullPulse,
        pendulumAngle: this.tesbihPendulumAngle,
        windTime,
        warmGlow,
        daylight,
      });
    }

    // 3. Right Hand + 100% Opaque Draped Dark Wool Cübbe Forearm Sleeve (with reed pen tripod layering!)
    const holdingPen = this.penInHand && activePose !== 'tesbih' && activePose !== 'campfire';
    drawOpaqueFirstPersonArmAndHand({
      ctx,
      side: 1,
      hx: rp.x,
      hy: rp.y,
      angle: this.rightHand.angle,
      scale: rightScale,
      lift: this.rightHand.lift,
      grip: this.rightHand.grip,
      sleeveAnchorX: rightAnchorX,
      sleeveAnchorY: rightAnchorY,
      warmGlow,
      daylight,
      tesbihPullPulse: activePose === 'tesbih' ? tesbihPullPulse : 0,
      drawHeldObjectBetweenFingers: holdingPen
        ? (c) => this.drawReedPen(c, -38, -38, 46, -86, this.penInkWetness, 1.0, windTime)
        : undefined,
    });
  }
}

/** Convenience standalone render helper delegating to an existing FirstPersonRahleController */
export function renderFirstPersonRahleScene(
  controller: FirstPersonRahleController,
  params: FirstPersonRenderParams
): void {
  controller.render(params);
}
