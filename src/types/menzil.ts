export type WeatherMode = 'otomatik' | 'acik' | 'yagmur' | 'sis' | 'gece';

export type SkyTimeMode = 'cycle' | 'fixed_day' | 'sunset' | 'night' | 'real_time';

export const SKY_TIME_OPTIONS: {
  id: SkyTimeMode;
  label: string;
  shortLabel: string;
  detail: string;
}[] = [
  {
    id: 'cycle',
    label: 'Güneş Döngüsü',
    shortLabel: 'Döngü',
    detail: 'Seherden berrak gündüze yükselir',
  },
  {
    id: 'fixed_day',
    label: 'Sabit Gündüz',
    shortLabel: 'Gündüz',
    detail: 'Kesintisiz berrak gündüz ışığı',
  },
  {
    id: 'sunset',
    label: 'Gün Batımı',
    shortLabel: 'Gün Batımı',
    detail: 'Kızıl ikindi ve sıcak akşam ışığı',
  },
  {
    id: 'night',
    label: 'Gece',
    shortLabel: 'Gece',
    detail: 'Sakin gece ve ay ışığı',
  },
  {
    id: 'real_time',
    label: 'Gerçek Saat',
    shortLabel: 'Gerçek Saat',
    detail: 'Cihaz saatine göre seher, öğle, ikindi, akşam ve gece',
  },
];

export type TimerStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'completed'
  | 'post_rest'
  | 'post_rest_done';

export type SessionMode = 'focus' | 'rest';

export type PomodoroMode = 'focus' | 'short_break' | 'long_break';

export type NotificationPanelTheme = 'caravan' | 'candle' | 'off';

export type FocusStyle = 'walking' | 'sitting';

export type CameraViewMode = 'third_person' | 'first_person';

export type SittingVenue = 'agac_golgesi' | 'magara' | 'dergah_hucresi' | 'col_inzivasi';

export type SittingFocusPose = 'reading' | 'tesbih' | 'campfire';

export type RestBreakPose = 'eating' | 'nap';

export type RestBreakPref = 'random' | RestBreakPose;

export type ActiveRestPose = SittingFocusPose | RestBreakPose;

export type RestActivity = RestBreakPref;

export const ALL_REST_BREAK_POSES: RestBreakPose[] = ['eating', 'nap'];

export const ALL_REST_POSES: ActiveRestPose[] = [
  'reading',
  'tesbih',
  'campfire',
  'eating',
  'nap',
];

export interface SittingVenueOption {
  id: SittingVenue;
  label: string;
  shortLabel: string;
  halLabel: string;
  subtitle: string;
  hint: string;
  acousticSpace: 'open' | 'cave' | 'indoor';
  hikmet: string;
  hikmetSource: string;
}

export const SITTING_VENUE_OPTIONS: SittingVenueOption[] = [
  {
    id: 'agac_golgesi',
    label: 'Ağaç Gölgesi',
    shortLabel: 'Ağaç Gölgesi',
    halLabel: 'Tefekkür',
    subtitle: 'Ulu Çınar Altında Tefekkür',
    hint: 'Yüksek yeşil tepe yamacında ulu ağacın gövdesine yaslanarak',
    acousticSpace: 'open',
    hikmet: 'Kökü derin olan ağaç, fırtınadan korkmaz; gönlü dingin olan yolcu, telaşla savrulmaz.',
    hikmetSource: 'Anadolu İrfanı',
  },
  {
    id: 'magara',
    label: 'Dağ İnzivası',
    shortLabel: 'Dağ İnzivası',
    halLabel: 'Uzlet',
    subtitle: 'Dağ Yamacında Uzlet',
    hint: 'Engin dağ manzarasına bakan korunaklı taş inzivada sükûnet',
    acousticSpace: 'cave',
    hikmet: 'Halvet, kalabalıktan kaçmak değil; kendi gönlünün sesini berrakça işitmektir.',
    hikmetSource: 'Tasavvuf Hikmeti',
  },
  {
    id: 'dergah_hucresi',
    label: 'Dergâh Hücresi',
    shortLabel: 'Dergâh Hücresi',
    halLabel: 'Halvet',
    subtitle: 'Tekke Hücresi · Halvet',
    hint: 'Kemerli pencereden süzülen ışık ve sakin taş hücre huzuru',
    acousticSpace: 'indoor',
    hikmet: 'Gönül bir hücre gibidir; içine sükûnet ve nur dolunca daracık oda cihandan geniş olur.',
    hikmetSource: 'Dergâh Geleneği',
  },
  {
    id: 'col_inzivasi',
    label: 'Çöl',
    shortLabel: 'Çöl',
    halLabel: 'Tefekkür',
    subtitle: 'Kumların Sükûnetinde Tefekkür',
    hint: 'Uçsuz bucaksız çöl ufkunda kamp ateşi başında sakin tefekkür',
    acousticSpace: 'open',
    hikmet: 'Çölün sessizliğinde yürüyen kervan gibi; acele etmeden, izini ve yönünü kaybetmeden ilerle.',
    hikmetSource: 'Tefekkür Hikmeti',
  },
];

export interface SittingFocusPoseOption {
  id: SittingFocusPose;
  label: string;
  shortLabel: string;
  hint: string;
}

export const SITTING_FOCUS_POSE_OPTIONS: SittingFocusPoseOption[] = [
  {
    id: 'reading',
    label: 'Kitap / Risale Okuma',
    shortLabel: 'Risale',
    hint: 'Ellerinde açık deri ciltli risale, sakin sayfa çevirme',
  },
  {
    id: 'tesbih',
    label: 'Tesbih Çekme',
    shortLabel: 'Tesbih',
    hint: 'Sakin, tekrarsız nefesle ahşap tesbih çekimi',
  },
  {
    id: 'campfire',
    label: 'Ateş Başı / Tefekkür',
    shortLabel: 'Ateş Başı',
    hint: 'Ellerini ara sıra ateşe uzatıp ısıtarak sakin tefekkür',
  },
];

export interface RestBreakOption {
  id: RestBreakPref;
  label: string;
  shortLabel: string;
  hint: string;
}

export const REST_BREAK_OPTIONS: RestBreakOption[] = [
  {
    id: 'random',
    label: 'Rastgele (Her Molada Farklı)',
    shortLabel: 'Rastgele',
    hint: 'Her molada azık veya kısa uyku otomatik seçilir',
  },
  {
    id: 'eating',
    label: 'Heybeden Azık Yemek',
    shortLabel: 'Azık Yemek',
    hint: 'Sade yolcu azığı ve matarasından sakin dinlenme',
  },
  {
    id: 'nap',
    label: 'Kısa Uyku / Kestirmek',
    shortLabel: 'Kısa Uyku',
    hint: 'Abasının üzerinde başını heybesine yaslayıp dinlenir',
  },
];

export type HorizonLandmarkType =
  | 'yesi'
  | 'bagdat'
  | 'konya'
  | 'buhara'
  | 'nallihan'
  | 'hacibektas';

export type VenueSoundPackId = SittingVenue | 'walking';

export type DergahSoundChannelId =
  | 'dergah_hearth'
  | 'dergah_zikir'
  | 'dergah_window_rain'
  | 'dergah_room_wood';

export type MagaraSoundChannelId =
  | 'magara_fire'
  | 'magara_drip'
  | 'magara_wind'
  | 'magara_birds'
  | 'magara_wildlife';

export type AgacSoundChannelId =
  | 'agac_fountain'
  | 'agac_leaves'
  | 'agac_birds'
  | 'agac_insects';

export type ColSoundChannelId = 'col_wind' | 'col_fire' | 'col_bell' | 'col_ney';

export type WalkingSoundChannelId =
  | 'walking_wind'
  | 'walking_steps'
  | 'walking_birds';

export type VenueSoundChannelId =
  | DergahSoundChannelId
  | MagaraSoundChannelId
  | AgacSoundChannelId
  | ColSoundChannelId
  | WalkingSoundChannelId;

export interface SoundChannelConfig {
  enabled: boolean;
  volume: number; // 0..1
}

export interface VenueSoundChannelMeta {
  id: VenueSoundChannelId;
  label: string;
  hint: string;
  defaultVolume: number; // 0..1
}

export interface VenueSoundPackMeta {
  id: VenueSoundPackId;
  packTitle: string;
  channels: readonly VenueSoundChannelMeta[];
}

export const VENUE_SOUND_PACKS: Record<VenueSoundPackId, VenueSoundPackMeta> = {
  dergah_hucresi: {
    id: 'dergah_hucresi',
    packTitle: 'Dergâh Ses Paketi',
    channels: [
      {
        id: 'dergah_hearth',
        label: 'Ocak & Kandil Çıtırtısı',
        hint: 'Sıcak, düşük frekanslı odun ve alev çıtırtısı',
        defaultVolume: 0.45,
      },
      {
        id: 'dergah_zikir',
        label: 'Uzak Dergâh Ritmi',
        hint: 'Avlu ve taş duvarlar ardından derinden gelen sakin ritim',
        defaultVolume: 0.2,
      },
      {
        id: 'dergah_window_rain',
        label: 'Cam Ardından Yağmur & Gece Rüzgârı',
        hint: 'Kapalı hücreden duyulan boğuk dış yağmur ve esinti',
        defaultVolume: 0.25,
      },
      {
        id: 'dergah_room_wood',
        label: 'Hücre Sükûneti & Hafif Ahşap',
        hint: 'Sıcak taş oda derinliği ve ara sıra ince ahşap çıtırtısı',
        defaultVolume: 0.1,
      },
    ],
  },
  magara: {
    id: 'magara',
    packTitle: 'Mağara Ses Paketi',
    channels: [
      {
        id: 'magara_fire',
        label: 'Ocak & Köz Çıtırtısı',
        hint: 'Mağara içinde yanan sakin, yankısız odun ve köz çıtırtısı',
        defaultVolume: 0.45,
      },
      {
        id: 'magara_drip',
        label: 'Doğal Su Damlaları',
        hint: 'Yankısız, net ve doğal aralıklarla düşen su damlaları',
        defaultVolume: 0.35,
      },
      {
        id: 'magara_wind',
        label: 'Dışarıdaki Dağ Rüzgârı',
        hint: 'Mağara ağzından boğukça duyulan dağ rüzgârı uğultusu',
        defaultVolume: 0.3,
      },
      {
        id: 'magara_birds',
        label: 'Dışarıdaki Karga & Gece Kuşları',
        hint: 'Uzaktan hafif yankıyla gelen karga ve derin baykuş sesleri',
        defaultVolume: 0.25,
      },
      {
        id: 'magara_wildlife',
        label: 'Dışarıdaki Yaban Hayatı & Gece Böcekleri',
        hint: 'Uzak gece cırcır böcekleri ve derin doğa atmosferi',
        defaultVolume: 0.2,
      },
    ],
  },
  agac_golgesi: {
    id: 'agac_golgesi',
    packTitle: 'Ağaç Gölgesi Ses Paketi',
    channels: [
      {
        id: 'agac_fountain',
        label: 'Çeşmeden Akan Su Sesi',
        hint: 'Taş oluktan havuza akan doğal, dinlendirici su şırıltısı',
        defaultVolume: 0.5,
      },
      {
        id: 'agac_leaves',
        label: 'Yaprak Hışırtısı & Esinti',
        hint: 'Ulu ağaç yaprakları arasından süzülen yumuşak esinti',
        defaultVolume: 0.35,
      },
      {
        id: 'agac_birds',
        label: 'Kuş Cıvıltıları & Kumru',
        hint: 'Sakin gündüz kuşları ve uzak, huzurlu kumru ötüşü',
        defaultVolume: 0.3,
      },
      {
        id: 'agac_insects',
        label: 'Kır Böcekleri & Öğle Sükûneti',
        hint: 'Hafif bahar ve yaz kır doğası arka planı',
        defaultVolume: 0.15,
      },
    ],
  },
  col_inzivasi: {
    id: 'col_inzivasi',
    packTitle: 'Çöl Ses Paketi',
    channels: [
      {
        id: 'col_wind',
        label: 'Çöl Esintisi',
        hint: 'Kum tepeleri üzerinden süzülen yumuşak, alçak frekanslı çöl rüzgârı',
        defaultVolume: 0.48,
      },
      {
        id: 'col_fire',
        label: 'Kamp Ateşi & Odun Çıtırtısı',
        hint: 'Taş çember içinde yanan sakin, derinden gelen odun ateşi çıtırtısı',
        defaultVolume: 0.4,
      },
      {
        id: 'col_bell',
        label: 'Uzak Kervan Çanı',
        hint: 'Rüzgârın arasında çok uzaktan belli belirsiz duyulan hafif kervan çanı',
        defaultVolume: 0.18,
      },
      {
        id: 'col_ney',
        label: 'Aralıklı Uzak Ney',
        hint: 'Aktif odakta rüzgârın arasından ara sıra süzülen sakin ney nefesi',
        defaultVolume: 0.22,
      },
    ],
  },
  walking: {
    id: 'walking',
    packTitle: 'Yürüyüş Ses Paketi',
    channels: [
      {
        id: 'walking_wind',
        label: 'Çayır Rüzgârı',
        hint: 'Açık ovada otların üzerinden esen doğal rüzgâr',
        defaultVolume: 0.45,
      },
      {
        id: 'walking_steps',
        label: 'Toprak Adım & Ahşap Asa',
        hint: 'Yürüyüş temposuna uygun sakin toprak adım ve asa dokunuşu',
        defaultVolume: 0.35,
      },
      {
        id: 'walking_birds',
        label: 'Uzak Gökyüzü Kuşları',
        hint: 'Açık ovada uzaktan gelen hafif kuş sesleri',
        defaultVolume: 0.2,
      },
    ],
  },
};

export type VenueSoundPackChannels = Record<VenueSoundChannelId, SoundChannelConfig>;

export type VenueSoundPacksState = Record<
  VenueSoundPackId,
  Partial<Record<VenueSoundChannelId, SoundChannelConfig>>
>;

export function createDefaultPackChannels(
  packId: VenueSoundPackId
): Record<string, SoundChannelConfig> {
  const out: Record<string, SoundChannelConfig> = {};
  for (const ch of VENUE_SOUND_PACKS[packId].channels) {
    out[ch.id] = { enabled: true, volume: ch.defaultVolume };
  }
  return out;
}

export function createDefaultAllVenueSoundPacks(): Record<
  VenueSoundPackId,
  Record<string, SoundChannelConfig>
> {
  return {
    dergah_hucresi: createDefaultPackChannels('dergah_hucresi'),
    magara: createDefaultPackChannels('magara'),
    agac_golgesi: createDefaultPackChannels('agac_golgesi'),
    col_inzivasi: createDefaultPackChannels('col_inzivasi'),
    walking: createDefaultPackChannels('walking'),
  };
}

export interface MenzilRoute {
  id: HorizonLandmarkType;
  order: number;
  city: string;
  routeTitle: string;
  destination: string;
  regionNote: string;
  hikmet: string;
  hikmetSource: string;
  paletteTint: {
    skyWarmth: number; // -1 to 1
    hazeDensity: number; // 0.7 to 1.35
    soilHueShift: number; // -1 to 1
    ridgeAmplitude: number; // 0 to 1
  };
}

export interface DurationOption {
  seconds: number;
  label: string;
  shortLabel: string;
  isTest?: boolean;
}

export const DURATION_OPTIONS: DurationOption[] = [
  { seconds: 15 * 60, label: '15 dk', shortLabel: '15 dk' },
  { seconds: 25 * 60, label: '25 dk', shortLabel: '25 dk' },
  { seconds: 30 * 60, label: '30 dk', shortLabel: '30 dk' },
  { seconds: 45 * 60, label: '45 dk', shortLabel: '45 dk' },
  { seconds: 60 * 60, label: '60 dk', shortLabel: '60 dk' },
  { seconds: 30, label: '30 sn', shortLabel: '30 sn', isTest: true },
];

export const REST_DURATION_OPTIONS: DurationOption[] = [
  { seconds: 5 * 60, label: '5 dk', shortLabel: '5 dk' },
  { seconds: 10 * 60, label: '10 dk', shortLabel: '10 dk' },
  { seconds: 15 * 60, label: '15 dk', shortLabel: '15 dk' },
  { seconds: 30, label: '30 sn', shortLabel: '30 sn', isTest: true },
];

export const WEATHER_OPTIONS: {
  id: WeatherMode;
  label: string;
  detail: string;
}[] = [
  { id: 'otomatik', label: 'Otomatik Doğa', detail: 'Günün akışıyla değişen doğal ışık tonları' },
  { id: 'acik', label: 'Açık Gökyüzü', detail: 'Berrak gün ışığı ve ferah atmosfer' },
  { id: 'yagmur', label: 'Yağmurlu Hava', detail: 'İnce yağmur, kapalı gök ışığı ve huzurlu loşluk' },
  { id: 'sis', label: 'Sabah Sisi', detail: 'Yumuşak pus ve dingin seher ışığı' },
  { id: 'gece', label: 'Gece / Mehtap', detail: 'Serin mehtap ışığı ve derin gece sükûneti' },
];

export const DEFAULT_MASTER_VOLUME = 0.85;

export const MENZIL_ROUTES: MenzilRoute[] = [
  {
    id: 'yesi',
    order: 1,
    city: 'Yesi',
    routeTitle: 'Yesi Yolunda',
    destination: 'Hoca Ahmet Yesevi Ocağı',
    regionNote: 'Türkistan çayırları · turkuaz kubbeli kadim dergâh',
    hikmet: 'Nerede görsen gönlü kırık, merhem ol; öyle mazlum yolda kalsa, hemdem ol.',
    hikmetSource: 'Hoca Ahmet Yesevî',
    paletteTint: {
      skyWarmth: 0.08,
      hazeDensity: 1.0,
      soilHueShift: 0.04,
      ridgeAmplitude: 0.32,
    },
  },
  {
    id: 'bagdat',
    order: 2,
    city: 'Bağdat',
    routeTitle: 'Bağdat Yolunda',
    destination: 'Abdülkadir Geylani Dergâhı',
    regionNote: 'Sıcak vahalar · palmiyeler ve kemerli kadim medrese',
    hikmet: 'Sabır, gönlün sessizce vaktini beklemesidir; vakti gelen her kapı kendiliğinden açılır.',
    hikmetSource: 'Abdülkadir Geylânî',
    paletteTint: {
      skyWarmth: 0.28,
      hazeDensity: 1.08,
      soilHueShift: 0.22,
      ridgeAmplitude: 0.22,
    },
  },
  {
    id: 'konya',
    order: 3,
    city: 'Konya',
    routeTitle: 'Konya Ovasında',
    destination: 'Mevlana Dergâhı',
    regionNote: 'Engin Anadolu yeşilliği · Kubbe-i Hadra ufku',
    hikmet: 'Yola çıkıp yürümeye başlayınca, yol kendini yolcuya açar.',
    hikmetSource: 'Mevlânâ Celâleddîn-i Rûmî',
    paletteTint: {
      skyWarmth: 0.16,
      hazeDensity: 1.02,
      soilHueShift: 0.08,
      ridgeAmplitude: 0.24,
    },
  },
  {
    id: 'buhara',
    order: 4,
    city: 'Buhara',
    routeTitle: 'Buhara Yolunda',
    destination: 'Şah-ı Nakşibend Dergâhı',
    regionNote: 'İpek Yolu bahçeleri · kerpiç kubbeli kadim külliye',
    hikmet: 'El kârda, gönül yârda gerek; asıl sefer, insanın kendi içine attığı adımdır.',
    hikmetSource: 'Şah-ı Nakşibend',
    paletteTint: {
      skyWarmth: 0.2,
      hazeDensity: 1.06,
      soilHueShift: 0.16,
      ridgeAmplitude: 0.28,
    },
  },
  {
    id: 'nallihan',
    order: 5,
    city: 'Nallıhan',
    routeTitle: 'Nallıhan Yaylasında',
    destination: 'Tapduk Emre Dergâhı',
    regionNote: 'Dalgalı yeşil tepeler · selviler ve taş dergâh',
    hikmet: 'İlim ilim bilmektir, ilim kendin bilmektir; sen kendini bilmezsin, ya nice okumaktır.',
    hikmetSource: 'Yunus Emre · Tapduk Ocağı',
    paletteTint: {
      skyWarmth: 0.05,
      hazeDensity: 0.96,
      soilHueShift: -0.05,
      ridgeAmplitude: 0.64,
    },
  },
  {
    id: 'hacibektas',
    order: 6,
    city: 'Hacıbektaş',
    routeTitle: 'Bozok Yaylasında',
    destination: 'Hacı Bektaş-ı Veli Dergâhı',
    regionNote: 'Berrak yayla çayırları · taş avlu ve kavak ağaçları',
    hikmet: 'Hararet nardadır, sacda değildir; keramet baştadır, tacda değildir. Her ne ararsan kendinde ara.',
    hikmetSource: 'Hacı Bektaş-ı Veli',
    paletteTint: {
      skyWarmth: -0.08,
      hazeDensity: 0.88,
      soilHueShift: -0.08,
      ridgeAmplitude: 0.48,
    },
  },
];

export interface PersistedMenzilState {
  routeId: HorizonLandmarkType;
  weather: WeatherMode;
  durationSeconds: number;
  restDurationSeconds: number;
  longBreakDurationSeconds?: number;
  longBreakInterval?: number;
  focusStyle: FocusStyle;
  cameraViewMode?: CameraViewMode;
  sittingVenue: SittingVenue;
  sittingFocusPose: SittingFocusPose;
  restActivity: RestBreakPref;
  sunCycleEnabled: boolean;
  skyTimeMode?: SkyTimeMode;
  hideTimerNumbers?: boolean;
  walkingVideoDefaultApplied?: boolean;
  walkingStepBpm?: number;
  walkingStepPhase?: number;
  walkingTrimStart?: number;
  walkingTrimEnd?: number;
  walkingWindVolume?: number;
  walkingStepsVolume?: number;
  walkingBirdsVolume?: number;
  notificationsEnabled?: boolean;
  wakeLockEnabled?: boolean;
  completionChimeEnabled?: boolean;
  backgroundTimerEnabled?: boolean;
  notificationTheme?: NotificationPanelTheme;
  backgroundAudioEnabled?: boolean;
  openLastVenue?: boolean;
  parallaxEnabled?: boolean;
  hapticsEnabled?: boolean;
  uiSoundsEnabled?: boolean;
  lastFocusStyle?: FocusStyle;
  lastSittingVenue?: SittingVenue;
  completedCounts: Record<string, number>;
  masterVolume?: number;
  venueSoundPacks?: Record<VenueSoundPackId, Record<string, SoundChannelConfig>>;
}
