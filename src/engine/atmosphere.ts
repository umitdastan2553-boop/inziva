import { MenzilRoute, WeatherMode } from '../types/menzil';

export type RGB = [number, number, number];

export interface DynamicWeatherFactors {
  rainIntensity: number; // 0..1
  snowIntensity: number; // 0..1
  cloudDarkness: number; // 0..1
  mistBoost: number; // 0..1
  godRayIntensity: number; // 0..1
  nightOverride: number; // 0..1 smooth blend into explicit Gece / Mehtap
  snowCover: number; // 0..1 smooth blend into Kış / Kar winter landscape
  realTimeBlend: number; // 0..1 smooth blend into device local clock sky
  realTimeHour: number; // 0..24 continuous local hour
}

export interface AtmospherePalette {
  skyZenith: RGB;
  skyUpper: RGB;
  skyMid: RGB;
  skyLower: RGB;
  skyHorizon: RGB;
  sunCore: RGB;
  sunHaloInner: RGB;
  sunHaloOuter: RGB;
  mistColor: RGB;
  mistAlpha: number;
  cloudShadow: RGB;
  cloudMid: RGB;
  cloudLit: RGB;
  hillFar: RGB;
  hillMid: RGB;
  groundFar: RGB;
  groundMid: RGB;
  groundNear: RGB;
  pathColor: RGB;
  grassBase: RGB;
  grassHighlight: RGB;
  treeFoliageDark: RGB;
  treeFoliageMid: RGB;
  treeFoliageLit: RGB;
  rimLight: RGB;
  rimIntensity: number;
  silhouetteLift: RGB;
  silhouetteLiftAlpha: number;
  shadowAlpha: number;
  dustColor: RGB;
  starAlpha: number;
  sunElevation: number;
  sunOffsetX: number;
  sunAlpha: number;
  moonElevation: number;
  moonOffsetX: number;
  moonAlpha: number;
  moonLightColor: RGB;
  halationStrength: number;
  daylightFactor: number; // 0 = night/seher dark, 1 = crisp lush daytime
  nightFactor: number; // 0 = daylight, 1 = full moonlit night
  snowFactor: number; // 0 = lush season, 1 = snow-draped winter landscape
  fireContrastBoost: number; // 1.0 = normal, up to 1.42 at full night for deeper chiaroscuro
}

interface Keyframe {
  p: number;
  skyZenith: RGB;
  skyUpper: RGB;
  skyMid: RGB;
  skyLower: RGB;
  skyHorizon: RGB;
  sunCore: RGB;
  sunHaloInner: RGB;
  sunHaloOuter: RGB;
  mistColor: RGB;
  mistAlpha: number;
  cloudShadow: RGB;
  cloudMid: RGB;
  cloudLit: RGB;
  hillFar: RGB;
  hillMid: RGB;
  groundFar: RGB;
  groundMid: RGB;
  groundNear: RGB;
  pathColor: RGB;
  grassBase: RGB;
  grassHighlight: RGB;
  treeFoliageDark: RGB;
  treeFoliageMid: RGB;
  treeFoliageLit: RGB;
  rimLight: RGB;
  rimIntensity: number;
  silhouetteLift: RGB;
  silhouetteLiftAlpha: number;
  shadowAlpha: number;
  dustColor: RGB;
  starAlpha: number;
  sunElevation: number;
  sunOffsetX: number;
  sunAlpha: number;
  moonElevation: number;
  moonOffsetX: number;
  moonAlpha: number;
  halationStrength: number;
  daylightFactor: number;
  nightFactor: number;
}

const KEYFRAMES: Keyframe[] = [
  // 0.00 — Seher / Fecir: deep indigo pre-dawn, cool dewy dark-green meadow, warm eastern seam
  {
    p: 0.0,
    skyZenith: [11, 18, 34],
    skyUpper: [20, 31, 56],
    skyMid: [38, 45, 70],
    skyLower: [84, 62, 66],
    skyHorizon: [192, 106, 68],
    sunCore: [255, 206, 142],
    sunHaloInner: [236, 128, 70],
    sunHaloOuter: [154, 72, 52],
    mistColor: [56, 68, 86],
    mistAlpha: 0.42,
    cloudShadow: [22, 28, 44],
    cloudMid: [58, 56, 72],
    cloudLit: [176, 108, 82],
    hillFar: [24, 34, 36],
    hillMid: [22, 34, 28],
    groundFar: [24, 38, 26],
    groundMid: [16, 28, 19],
    groundNear: [10, 18, 12],
    pathColor: [42, 38, 34],
    grassBase: [15, 27, 16],
    grassHighlight: [142, 108, 72],
    treeFoliageDark: [10, 18, 14],
    treeFoliageMid: [18, 30, 22],
    treeFoliageLit: [62, 54, 44],
    rimLight: [240, 148, 88],
    rimIntensity: 0.36,
    silhouetteLift: [38, 46, 62],
    silhouetteLiftAlpha: 0.16,
    shadowAlpha: 0.26,
    dustColor: [188, 152, 122],
    starAlpha: 0.52,
    sunElevation: -0.02,
    sunOffsetX: -0.045,
    sunAlpha: 0.85,
    moonElevation: 0.22,
    moonOffsetX: -0.24,
    moonAlpha: 0.0,
    halationStrength: 0.24,
    daylightFactor: 0.0,
    nightFactor: 0.15,
  },
  // 0.25 — Şafak Sökümü: golden dawn breaking over dewy emerald hills
  {
    p: 0.25,
    skyZenith: [34, 64, 112],
    skyUpper: [62, 92, 134],
    skyMid: [128, 126, 124],
    skyLower: [216, 164, 104],
    skyHorizon: [252, 214, 146],
    sunCore: [255, 246, 212],
    sunHaloInner: [255, 196, 112],
    sunHaloOuter: [224, 146, 78],
    mistColor: [194, 174, 138],
    mistAlpha: 0.44,
    cloudShadow: [86, 88, 104],
    cloudMid: [174, 158, 144],
    cloudLit: [255, 224, 168],
    hillFar: [56, 84, 72],
    hillMid: [54, 86, 48],
    groundFar: [64, 96, 48],
    groundMid: [44, 72, 32],
    groundNear: [26, 46, 20],
    pathColor: [106, 90, 66],
    grassBase: [38, 66, 26],
    grassHighlight: [214, 192, 102],
    treeFoliageDark: [20, 38, 22],
    treeFoliageMid: [42, 70, 34],
    treeFoliageLit: [132, 138, 68],
    rimLight: [255, 212, 128],
    rimIntensity: 0.78,
    silhouetteLift: [118, 102, 78],
    silhouetteLiftAlpha: 0.2,
    shadowAlpha: 0.54,
    dustColor: [252, 218, 152],
    starAlpha: 0.04,
    sunElevation: 0.045,
    sunOffsetX: -0.04,
    sunAlpha: 1.0,
    moonElevation: 0.14,
    moonOffsetX: -0.28,
    moonAlpha: 0.0,
    halationStrength: 0.62,
    daylightFactor: 0.35,
    nightFactor: 0.0,
  },
  // 0.55 — Sabah Aydınlığı: deep clear blue sky rising, crisp white cumulus & luminous green meadows
  {
    p: 0.55,
    skyZenith: [22, 74, 168],
    skyUpper: [46, 114, 202],
    skyMid: [96, 158, 224],
    skyLower: [164, 206, 238],
    skyHorizon: [228, 238, 232],
    sunCore: [255, 254, 240],
    sunHaloInner: [255, 242, 192],
    sunHaloOuter: [246, 224, 168],
    mistColor: [204, 226, 230],
    mistAlpha: 0.24,
    cloudShadow: [116, 134, 168],
    cloudMid: [208, 218, 234],
    cloudLit: [254, 254, 250],
    hillFar: [92, 174, 48],
    hillMid: [96, 184, 34],
    groundFar: [94, 182, 32],
    groundMid: [68, 150, 24],
    groundNear: [44, 116, 18],
    pathColor: [122, 146, 68],
    grassBase: [56, 138, 22],
    grassHighlight: [148, 222, 58],
    treeFoliageDark: [18, 46, 16],
    treeFoliageMid: [42, 92, 26],
    treeFoliageLit: [118, 184, 46],
    rimLight: [255, 246, 206],
    rimIntensity: 0.84,
    silhouetteLift: [122, 148, 130],
    silhouetteLiftAlpha: 0.14,
    shadowAlpha: 0.52,
    dustColor: [255, 248, 214],
    starAlpha: 0.0,
    sunElevation: 0.19,
    sunOffsetX: -0.02,
    sunAlpha: 1.0,
    moonElevation: 0.0,
    moonOffsetX: -0.32,
    moonAlpha: 0.0,
    halationStrength: 0.44,
    daylightFactor: 0.8,
    nightFactor: 0.0,
  },
  // 1.00 — Parlak Yemyeşil Gündüz (Deep Cobalt Sky, Sculpted White Cumulus Clouds, Radiant Rolling Green Meadow)
  {
    p: 1.0,
    skyZenith: [8, 46, 152],
    skyUpper: [22, 86, 198],
    skyMid: [66, 138, 222],
    skyLower: [134, 186, 238],
    skyHorizon: [202, 228, 248],
    sunCore: [255, 255, 250],
    sunHaloInner: [255, 251, 228],
    sunHaloOuter: [238, 244, 252],
    mistColor: [192, 222, 246],
    mistAlpha: 0.16,
    cloudShadow: [102, 120, 162],
    cloudMid: [196, 208, 228],
    cloudLit: [254, 255, 255],
    hillFar: [104, 204, 42],
    hillMid: [108, 210, 30],
    groundFar: [98, 202, 28],
    groundMid: [74, 172, 22],
    groundNear: [48, 134, 18],
    pathColor: [118, 166, 56],
    grassBase: [58, 152, 20],
    grassHighlight: [148, 234, 54],
    treeFoliageDark: [14, 38, 14],
    treeFoliageMid: [34, 82, 22],
    treeFoliageLit: [108, 178, 42],
    rimLight: [255, 253, 232],
    rimIntensity: 0.76,
    silhouetteLift: [116, 148, 138],
    silhouetteLiftAlpha: 0.11,
    shadowAlpha: 0.48,
    dustColor: [255, 252, 232],
    starAlpha: 0.0,
    sunElevation: 0.36,
    sunOffsetX: 0.06,
    sunAlpha: 1.0,
    moonElevation: 0.0,
    moonOffsetX: -0.35,
    moonAlpha: 0.0,
    halationStrength: 0.3,
    daylightFactor: 1.0,
    nightFactor: 0.0,
  },
];

// Dedicated Gece / Mehtap keyframe: deep navy-anthracite zenith, silver-blue moonlit hills & cool velvety grass
const NIGHT_MEHTAP_KEYFRAME: Keyframe = {
  p: 0,
  skyZenith: [7, 11, 24],
  skyUpper: [12, 19, 38],
  skyMid: [19, 30, 56],
  skyLower: [28, 44, 74],
  skyHorizon: [44, 64, 96],
  sunCore: [228, 240, 255],
  sunHaloInner: [142, 178, 226],
  sunHaloOuter: [58, 86, 136],
  mistColor: [36, 52, 78],
  mistAlpha: 0.36,
  cloudShadow: [12, 17, 30],
  cloudMid: [26, 36, 58],
  cloudLit: [76, 98, 134],
  hillFar: [22, 34, 48],
  hillMid: [17, 30, 36],
  groundFar: [16, 30, 28],
  groundMid: [12, 23, 22],
  groundNear: [8, 15, 16],
  pathColor: [36, 44, 52],
  grassBase: [11, 22, 20],
  grassHighlight: [86, 118, 146],
  treeFoliageDark: [7, 13, 16],
  treeFoliageMid: [14, 24, 28],
  treeFoliageLit: [44, 64, 82],
  rimLight: [178, 210, 246],
  rimIntensity: 0.42,
  silhouetteLift: [30, 44, 68],
  silhouetteLiftAlpha: 0.22,
  shadowAlpha: 0.24,
  dustColor: [164, 194, 228],
  starAlpha: 0.96,
  sunElevation: -0.14,
  sunOffsetX: 0.12,
  sunAlpha: 0.0,
  moonElevation: 0.28,
  moonOffsetX: 0.16,
  moonAlpha: 1.0,
  halationStrength: 0.18,
  daylightFactor: 0.08,
  nightFactor: 1.0,
};

// Golden Hour (İkindi / Altın Saat) keyframe for Real-Time Clock (16:00–19:00)
const GOLDEN_HOUR_KEYFRAME: Keyframe = {
  p: 17.5,
  skyZenith: [30, 56, 114],
  skyUpper: [66, 92, 142],
  skyMid: [144, 134, 128],
  skyLower: [228, 162, 92],
  skyHorizon: [255, 202, 118],
  sunCore: [255, 242, 198],
  sunHaloInner: [255, 184, 88],
  sunHaloOuter: [222, 126, 56],
  mistColor: [222, 178, 124],
  mistAlpha: 0.34,
  cloudShadow: [86, 78, 92],
  cloudMid: [188, 152, 124],
  cloudLit: [255, 214, 142],
  hillFar: [74, 116, 48],
  hillMid: [78, 122, 34],
  groundFar: [86, 128, 34],
  groundMid: [58, 96, 24],
  groundNear: [34, 62, 18],
  pathColor: [132, 108, 62],
  grassBase: [46, 84, 22],
  grassHighlight: [228, 194, 82],
  treeFoliageDark: [18, 36, 14],
  treeFoliageMid: [44, 74, 24],
  treeFoliageLit: [158, 144, 52],
  rimLight: [255, 198, 98],
  rimIntensity: 0.92,
  silhouetteLift: [138, 102, 68],
  silhouetteLiftAlpha: 0.18,
  shadowAlpha: 0.58,
  dustColor: [255, 212, 128],
  starAlpha: 0.0,
  sunElevation: 0.11,
  sunOffsetX: 0.14,
  sunAlpha: 1.0,
  moonElevation: -0.05,
  moonOffsetX: -0.26,
  moonAlpha: 0.0,
  halationStrength: 0.74,
  daylightFactor: 0.66,
  nightFactor: 0.0,
};

// Akşam Kızıllığı (Dusk / Sunset crimson-amber-violet) keyframe for Real-Time Clock (19:00–20:30)
const DUSK_CRIMSON_KEYFRAME: Keyframe = {
  p: 19.65,
  skyZenith: [16, 22, 48],
  skyUpper: [36, 36, 68],
  skyMid: [88, 52, 74],
  skyLower: [176, 78, 64],
  skyHorizon: [236, 116, 66],
  sunCore: [255, 182, 106],
  sunHaloInner: [232, 98, 56],
  sunHaloOuter: [148, 52, 54],
  mistColor: [112, 74, 78],
  mistAlpha: 0.4,
  cloudShadow: [32, 26, 44],
  cloudMid: [104, 62, 74],
  cloudLit: [232, 118, 76],
  hillFar: [34, 38, 44],
  hillMid: [30, 38, 32],
  groundFar: [32, 42, 28],
  groundMid: [22, 32, 20],
  groundNear: [12, 20, 14],
  pathColor: [64, 52, 42],
  grassBase: [18, 30, 18],
  grassHighlight: [184, 112, 68],
  treeFoliageDark: [12, 18, 16],
  treeFoliageMid: [24, 34, 24],
  treeFoliageLit: [92, 66, 48],
  rimLight: [248, 134, 76],
  rimIntensity: 0.56,
  silhouetteLift: [66, 52, 62],
  silhouetteLiftAlpha: 0.18,
  shadowAlpha: 0.34,
  dustColor: [234, 148, 98],
  starAlpha: 0.42,
  sunElevation: 0.005,
  sunOffsetX: 0.21,
  sunAlpha: 0.72,
  moonElevation: 0.12,
  moonOffsetX: -0.18,
  moonAlpha: 0.32,
  halationStrength: 0.46,
  daylightFactor: 0.18,
  nightFactor: 0.42,
};

// Full 24-hour keyframe track for "Gerçek Saat" (device local clock):
//   00:00–05:00 Gece / Mehtap
//   05:00–07:00 Seher / Şafak
//   07:00–16:00 Sabah / Öğle
//   16:00–19:00 İkindi / Altın Saat
//   19:00–20:30 Akşam Kızıllığı
//   20:30–24:00 Gece / Mehtap
const REAL_TIME_KEYFRAMES: Keyframe[] = [
  { ...NIGHT_MEHTAP_KEYFRAME, p: 0.0, moonElevation: 0.31, moonOffsetX: 0.02 },
  { ...NIGHT_MEHTAP_KEYFRAME, p: 4.5, moonElevation: 0.19, moonOffsetX: -0.22 },
  { ...KEYFRAMES[0], p: 5.5, moonElevation: 0.11, moonOffsetX: -0.28, moonAlpha: 0.24, nightFactor: 0.35 },
  { ...KEYFRAMES[1], p: 6.75, sunElevation: 0.06, sunOffsetX: -0.18, moonAlpha: 0.0, nightFactor: 0.0 },
  { ...KEYFRAMES[2], p: 8.5, sunElevation: 0.2, sunOffsetX: -0.12, nightFactor: 0.0 },
  { ...KEYFRAMES[3], p: 13.0, sunElevation: 0.37, sunOffsetX: 0.02, nightFactor: 0.0 },
  { ...KEYFRAMES[2], p: 15.8, sunElevation: 0.25, sunOffsetX: 0.09, nightFactor: 0.0 },
  { ...GOLDEN_HOUR_KEYFRAME, p: 17.6, sunElevation: 0.11, sunOffsetX: 0.15 },
  { ...DUSK_CRIMSON_KEYFRAME, p: 19.65, sunElevation: 0.005, sunOffsetX: 0.21 },
  { ...NIGHT_MEHTAP_KEYFRAME, p: 20.8, moonElevation: 0.18, moonOffsetX: 0.22 },
  { ...NIGHT_MEHTAP_KEYFRAME, p: 24.0, moonElevation: 0.31, moonOffsetX: 0.02 },
];

export function getRealTimePeriodLabel(hourFloat: number): string {
  const h = ((hourFloat % 24) + 24) % 24;
  if (h >= 5 && h < 7) return 'Seher · Şafak';
  if (h >= 7 && h < 12) return 'Sabah · Kuşluk';
  if (h >= 12 && h < 16) return 'Gündüz · Öğle';
  if (h >= 16 && h < 19) return 'İkindi · Altın Saat';
  if (h >= 19 && h < 20.5) return 'Akşam Kızıllığı';
  return 'Gece · Mehtap';
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerpRGB(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(lerp(a[0], b[0], t)),
    Math.round(lerp(a[1], b[1], t)),
    Math.round(lerp(a[2], b[2], t)),
  ];
}

function tintRGB(rgb: RGB, warmth: number): RGB {
  return [
    clamp(Math.round(rgb[0] + warmth * 12), 0, 255),
    clamp(Math.round(rgb[1] + warmth * 4), 0, 255),
    clamp(Math.round(rgb[2] - warmth * 10), 0, 255),
  ];
}

function darkenAndCool(rgb: RGB, amount: number): RGB {
  const avg = rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11;
  const factor = 1 - amount * 0.34;
  return [
    clamp(Math.round(lerp(rgb[0], avg * 0.88, amount * 0.48) * factor), 0, 255),
    clamp(Math.round(lerp(rgb[1], avg * 0.93, amount * 0.48) * factor), 0, 255),
    clamp(Math.round(lerp(rgb[2], avg * 1.04, amount * 0.48) * (1 - amount * 0.24)), 0, 255),
  ];
}

function sampleTrack(frames: Keyframe[], value: number): Keyframe {
  let k0 = frames[0];
  let k1 = frames[frames.length - 1];
  for (let i = 0; i < frames.length - 1; i++) {
    if (value >= frames[i].p && value <= frames[i + 1].p) {
      k0 = frames[i];
      k1 = frames[i + 1];
      break;
    }
  }
  const span = Math.max(0.0001, k1.p - k0.p);
  const rawT = clamp((value - k0.p) / span, 0, 1);
  const t = rawT * rawT * (3 - 2 * rawT);
  return blendKeyframes(k0, k1, t);
}

function blendKeyframes(a: Keyframe, b: Keyframe, t: number): Keyframe {
  if (t <= 0.0001) return a;
  if (t >= 0.9999) return b;
  return {
    p: lerp(a.p, b.p, t),
    skyZenith: lerpRGB(a.skyZenith, b.skyZenith, t),
    skyUpper: lerpRGB(a.skyUpper, b.skyUpper, t),
    skyMid: lerpRGB(a.skyMid, b.skyMid, t),
    skyLower: lerpRGB(a.skyLower, b.skyLower, t),
    skyHorizon: lerpRGB(a.skyHorizon, b.skyHorizon, t),
    sunCore: lerpRGB(a.sunCore, b.sunCore, t),
    sunHaloInner: lerpRGB(a.sunHaloInner, b.sunHaloInner, t),
    sunHaloOuter: lerpRGB(a.sunHaloOuter, b.sunHaloOuter, t),
    mistColor: lerpRGB(a.mistColor, b.mistColor, t),
    mistAlpha: lerp(a.mistAlpha, b.mistAlpha, t),
    cloudShadow: lerpRGB(a.cloudShadow, b.cloudShadow, t),
    cloudMid: lerpRGB(a.cloudMid, b.cloudMid, t),
    cloudLit: lerpRGB(a.cloudLit, b.cloudLit, t),
    hillFar: lerpRGB(a.hillFar, b.hillFar, t),
    hillMid: lerpRGB(a.hillMid, b.hillMid, t),
    groundFar: lerpRGB(a.groundFar, b.groundFar, t),
    groundMid: lerpRGB(a.groundMid, b.groundMid, t),
    groundNear: lerpRGB(a.groundNear, b.groundNear, t),
    pathColor: lerpRGB(a.pathColor, b.pathColor, t),
    grassBase: lerpRGB(a.grassBase, b.grassBase, t),
    grassHighlight: lerpRGB(a.grassHighlight, b.grassHighlight, t),
    treeFoliageDark: lerpRGB(a.treeFoliageDark, b.treeFoliageDark, t),
    treeFoliageMid: lerpRGB(a.treeFoliageMid, b.treeFoliageMid, t),
    treeFoliageLit: lerpRGB(a.treeFoliageLit, b.treeFoliageLit, t),
    rimLight: lerpRGB(a.rimLight, b.rimLight, t),
    rimIntensity: lerp(a.rimIntensity, b.rimIntensity, t),
    silhouetteLift: lerpRGB(a.silhouetteLift, b.silhouetteLift, t),
    silhouetteLiftAlpha: lerp(a.silhouetteLiftAlpha, b.silhouetteLiftAlpha, t),
    shadowAlpha: lerp(a.shadowAlpha, b.shadowAlpha, t),
    dustColor: lerpRGB(a.dustColor, b.dustColor, t),
    starAlpha: lerp(a.starAlpha, b.starAlpha, t),
    sunElevation: lerp(a.sunElevation, b.sunElevation, t),
    sunOffsetX: lerp(a.sunOffsetX, b.sunOffsetX, t),
    sunAlpha: lerp(a.sunAlpha, b.sunAlpha, t),
    moonElevation: lerp(a.moonElevation, b.moonElevation, t),
    moonOffsetX: lerp(a.moonOffsetX, b.moonOffsetX, t),
    moonAlpha: lerp(a.moonAlpha, b.moonAlpha, t),
    halationStrength: lerp(a.halationStrength, b.halationStrength, t),
    daylightFactor: lerp(a.daylightFactor, b.daylightFactor, t),
    nightFactor: lerp(a.nightFactor, b.nightFactor, t),
  };
}

export function rgbStr(c: RGB, alpha = 1): string {
  if (alpha >= 0.999) {
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  }
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha.toFixed(3)})`;
}

export function sampleAtmosphere(
  rawProgress: number,
  route: MenzilRoute,
  weather: WeatherMode,
  dyn: DynamicWeatherFactors
): AtmospherePalette {
  const p = clamp(rawProgress, 0, 1);

  // 1. Sample cycle / fixed_day track and optional 24-hour Real-Time Clock track, then blend smoothly
  const cycleKf = sampleTrack(KEYFRAMES, p);
  const rtBlend = clamp(dyn.realTimeBlend, 0, 1);
  let baseKf = cycleKf;
  if (rtBlend > 0.001) {
    const rtHour = ((dyn.realTimeHour % 24) + 24) % 24;
    const rtKf = sampleTrack(REAL_TIME_KEYFRAMES, rtHour);
    baseKf = blendKeyframes(cycleKf, rtKf, rtBlend);
  }

  // 2. Smooth blend into explicit Gece / Mehtap atmosphere when selected
  const nightOv = clamp(dyn.nightOverride, 0, 1);
  if (nightOv > 0.001) {
    baseKf = blendKeyframes(baseKf, NIGHT_MEHTAP_KEYFRAME, nightOv);
  }

  const w = route.paletteTint.skyWarmth;
  const s = route.paletteTint.soilHueShift;
  const overcast = clamp(dyn.cloudDarkness, 0, 1);
  const rain = clamp(dyn.rainIntensity, 0, 1);
  const snow = clamp(dyn.snowCover, 0, 1);
  const nightF = clamp(baseKf.nightFactor, 0, 1);

  let mistMult = route.paletteTint.hazeDensity;
  const weatherWarmShift = -rain * 0.35 - overcast * 0.18 - snow * 0.25;
  let halationMult = 1 - overcast * 0.36 + dyn.godRayIntensity * 0.2;

  if (weather === 'sis') {
    mistMult *= 1.48;
    halationMult *= 1.15;
  } else if (weather === 'acik') {
    mistMult *= 0.65;
  }
  mistMult *= 1 + dyn.mistBoost * 0.55;

  // Reduce route warmth shift at night or winter so moonlight & crisp snow tones stay authentic
  const routeTintAtten = (1 - nightF * 0.72) * (1 - snow * 0.65);
  const totalWarm = w * routeTintAtten + weatherWarmShift;

  let skyZenith = darkenAndCool(tintRGB(baseKf.skyZenith, totalWarm * 0.6), overcast * 0.78);
  let skyUpper = darkenAndCool(tintRGB(baseKf.skyUpper, totalWarm * 0.65), overcast * 0.72);
  let skyMid = darkenAndCool(tintRGB(baseKf.skyMid, totalWarm * 0.7), overcast * 0.6);
  let skyLower = darkenAndCool(tintRGB(baseKf.skyLower, totalWarm * 0.65), overcast * 0.45);
  let skyHorizon = darkenAndCool(tintRGB(baseKf.skyHorizon, totalWarm * 0.45), overcast * 0.3);
  let mistColor = darkenAndCool(tintRGB(baseKf.mistColor, totalWarm * 0.4), overcast * 0.32);

  let cloudShadow = darkenAndCool(tintRGB(baseKf.cloudShadow, totalWarm * 0.3), overcast * 0.82);
  let cloudMid = darkenAndCool(tintRGB(baseKf.cloudMid, totalWarm * 0.3), overcast * 0.62);
  let cloudLit = darkenAndCool(tintRGB(baseKf.cloudLit, totalWarm * 0.35), overcast * 0.36);

  let hillFar = darkenAndCool(tintRGB(baseKf.hillFar, s * 0.45 * routeTintAtten), overcast * 0.38);
  let hillMid = darkenAndCool(tintRGB(baseKf.hillMid, s * 0.5 * routeTintAtten), overcast * 0.36);
  let groundFar = darkenAndCool(tintRGB(baseKf.groundFar, s * 0.5 * routeTintAtten), overcast * 0.34);
  let groundMid = darkenAndCool(tintRGB(baseKf.groundMid, s * 0.45 * routeTintAtten), overcast * 0.32);
  let groundNear = darkenAndCool(tintRGB(baseKf.groundNear, s * 0.35 * routeTintAtten), overcast * 0.28);
  let pathColor = darkenAndCool(tintRGB(baseKf.pathColor, s * 0.6 * routeTintAtten), overcast * 0.35);
  let grassBase = darkenAndCool(tintRGB(baseKf.grassBase, s * 0.45 * routeTintAtten), overcast * 0.3);
  let grassHighlight = darkenAndCool(baseKf.grassHighlight, overcast * 0.32);
  let treeFoliageDark = darkenAndCool(baseKf.treeFoliageDark, overcast * 0.35);
  let treeFoliageMid = darkenAndCool(tintRGB(baseKf.treeFoliageMid, s * 0.4 * routeTintAtten), overcast * 0.32);
  let treeFoliageLit = darkenAndCool(baseKf.treeFoliageLit, overcast * 0.38);

  // 3. Seasonal Winter / Snow Landscape Transformation (smooth 0..1 — never just white dots over summer green!)
  if (snow > 0.002) {
    // Respect ambient light (daytime crisp blue-white snow vs dusk rosy snow vs moonlit silver-blue snow)
    const lightAmt = clamp(0.28 + baseKf.daylightFactor * 0.72, 0.28, 1.0);
    const duskWarm = clamp((1 - baseKf.daylightFactor) * (1 - nightF) * 0.35, 0, 0.35);

    const wSkyZenith: RGB = lerpRGB([56, 76, 108], [14, 21, 38], nightF);
    const wSkyUpper: RGB = lerpRGB([86, 108, 138], [22, 32, 54], nightF);
    const wSkyMid: RGB = lerpRGB([132, 152, 176], [34, 48, 74], nightF);
    const wSkyLower: RGB = lerpRGB([176, 192, 210], [48, 66, 94], nightF);
    const wSkyHorizon: RGB = lerpRGB([206, 218, 232], [62, 82, 110], nightF);

    skyZenith = lerpRGB(skyZenith, wSkyZenith, snow * 0.62);
    skyUpper = lerpRGB(skyUpper, wSkyUpper, snow * 0.65);
    skyMid = lerpRGB(skyMid, wSkyMid, snow * 0.68);
    skyLower = lerpRGB(skyLower, wSkyLower, snow * 0.68);
    skyHorizon = lerpRGB(skyHorizon, wSkyHorizon, snow * 0.66);

    const wMist: RGB = lerpRGB(
      [Math.round(196 * lightAmt + duskWarm * 38), Math.round(210 * lightAmt + duskWarm * 14), Math.round(228 * lightAmt)],
      [62, 80, 108],
      nightF
    );
    mistColor = lerpRGB(mistColor, wMist, snow * 0.85);

    cloudShadow = lerpRGB(cloudShadow, lerpRGB([112, 126, 146], [24, 34, 52], nightF), snow * 0.7);
    cloudMid = lerpRGB(cloudMid, lerpRGB([168, 180, 196], [42, 54, 78], nightF), snow * 0.7);
    cloudLit = lerpRGB(cloudLit, lerpRGB([224, 232, 242], [86, 106, 138], nightF), snow * 0.7);

    // Snow-blanketed hills & rolling winter meadow ground (cool ice-blue shadows + luminous snow crests)
    const wHillFar: RGB = lerpRGB(
      [Math.round(158 * lightAmt + duskWarm * 24), Math.round(176 * lightAmt + duskWarm * 8), Math.round(198 * lightAmt)],
      [54, 72, 98],
      nightF
    );
    const wHillMid: RGB = lerpRGB(
      [Math.round(194 * lightAmt + duskWarm * 20), Math.round(208 * lightAmt + duskWarm * 8), Math.round(224 * lightAmt)],
      [72, 92, 120],
      nightF
    );
    const wGroundFar: RGB = lerpRGB(
      [Math.round(214 * lightAmt + duskWarm * 18), Math.round(226 * lightAmt + duskWarm * 8), Math.round(238 * lightAmt)],
      [84, 106, 134],
      nightF
    );
    const wGroundMid: RGB = lerpRGB(
      [Math.round(198 * lightAmt + duskWarm * 14), Math.round(212 * lightAmt + duskWarm * 6), Math.round(228 * lightAmt)],
      [68, 88, 114],
      nightF
    );
    const wGroundNear: RGB = lerpRGB(
      [Math.round(172 * lightAmt + duskWarm * 10), Math.round(188 * lightAmt + duskWarm * 4), Math.round(208 * lightAmt)],
      [50, 66, 90],
      nightF
    );
    const wPath: RGB = lerpRGB(
      [Math.round(138 * lightAmt), Math.round(146 * lightAmt), Math.round(158 * lightAmt)],
      [44, 54, 72],
      nightF
    );
    const wGrassBase: RGB = lerpRGB(
      [Math.round(146 * lightAmt), Math.round(162 * lightAmt), Math.round(180 * lightAmt)],
      [42, 56, 76],
      nightF
    );
    const wGrassHi: RGB = lerpRGB(
      [Math.round(236 * lightAmt + duskWarm * 16), Math.round(244 * lightAmt + duskWarm * 6), Math.round(252 * lightAmt)],
      [134, 164, 198],
      nightF
    );

    // Frosted winter pine / dormant branch foliage tones
    const wLeafDark: RGB = lerpRGB([28, 42, 48], [12, 18, 26], nightF);
    const wLeafMid: RGB = lerpRGB([56, 76, 84], [24, 36, 48], nightF);
    const wLeafLit: RGB = lerpRGB([188, 206, 222], [86, 108, 134], nightF);

    hillFar = lerpRGB(hillFar, wHillFar, snow * 0.94);
    hillMid = lerpRGB(hillMid, wHillMid, snow * 0.95);
    groundFar = lerpRGB(groundFar, wGroundFar, snow * 0.95);
    groundMid = lerpRGB(groundMid, wGroundMid, snow * 0.95);
    groundNear = lerpRGB(groundNear, wGroundNear, snow * 0.93);
    pathColor = lerpRGB(pathColor, wPath, snow * 0.88);
    grassBase = lerpRGB(grassBase, wGrassBase, snow * 0.92);
    grassHighlight = lerpRGB(grassHighlight, wGrassHi, snow * 0.94);
    treeFoliageDark = lerpRGB(treeFoliageDark, wLeafDark, snow * 0.82);
    treeFoliageMid = lerpRGB(treeFoliageMid, wLeafMid, snow * 0.84);
    treeFoliageLit = lerpRGB(treeFoliageLit, wLeafLit, snow * 0.88);
  }

  const moonLightColor: RGB = [188, 214, 246];
  const rimLight = lerpRGB(baseKf.rimLight, moonLightColor, nightF * 0.82);

  return {
    skyZenith,
    skyUpper,
    skyMid,
    skyLower,
    skyHorizon,
    sunCore: baseKf.sunCore,
    sunHaloInner: tintRGB(baseKf.sunHaloInner, totalWarm * 0.45),
    sunHaloOuter: tintRGB(baseKf.sunHaloOuter, totalWarm * 0.5),
    mistColor,
    mistAlpha: clamp(baseKf.mistAlpha * mistMult, 0.12, 0.82),
    cloudShadow,
    cloudMid,
    cloudLit,
    hillFar,
    hillMid,
    groundFar,
    groundMid,
    groundNear,
    pathColor,
    grassBase,
    grassHighlight,
    treeFoliageDark,
    treeFoliageMid,
    treeFoliageLit,
    rimLight,
    rimIntensity: clamp(baseKf.rimIntensity * (1 - rain * 0.3) * (1 - snow * 0.14), 0.15, 1.0),
    silhouetteLift: darkenAndCool(tintRGB(baseKf.silhouetteLift, totalWarm * 0.3), overcast * 0.32),
    silhouetteLiftAlpha: clamp(baseKf.silhouetteLiftAlpha * mistMult, 0.08, 0.38),
    shadowAlpha: baseKf.shadowAlpha * (1 - overcast * 0.48),
    dustColor: lerpRGB(baseKf.dustColor, [214, 230, 248], snow * 0.65),
    starAlpha: clamp(baseKf.starAlpha * (1 - overcast * 0.82) * (1 - snow * 0.55), 0, 1),
    sunElevation: baseKf.sunElevation,
    sunOffsetX: baseKf.sunOffsetX,
    sunAlpha: clamp(baseKf.sunAlpha * (1 - nightF * 0.95), 0, 1),
    moonElevation: baseKf.moonElevation,
    moonOffsetX: baseKf.moonOffsetX,
    moonAlpha: clamp(baseKf.moonAlpha * (1 - overcast * 0.52), 0, 1),
    moonLightColor,
    halationStrength: clamp(baseKf.halationStrength * halationMult * (1 - nightF * 0.65), 0.1, 1.05),
    daylightFactor: baseKf.daylightFactor,
    nightFactor: nightF,
    snowFactor: snow,
    fireContrastBoost: 1 + nightF * 0.42,
  };
}
