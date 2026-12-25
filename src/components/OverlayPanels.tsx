import { useState, useSyncExternalStore } from 'react';
import {
  getHybridSoundSpec,
  getHybridSoundStatusSnapshot,
  subscribeHybridSoundStatus,
} from '../audio/hybridAudioLoader';
import {
  Bell,
  Bird,
  Bug,
  Camera,
  ChevronDown,
  CloudFog,
  CloudRain,
  CloudSun,
  Download,
  Droplets,
  Eye,
  Flame,
  Footprints,
  Home,
  Landmark,
  Leaf,
  Minus,
  Moon,
  Mountain,
  Plus,
  Radio,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Sunset,
  Tent,
  TreePine,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import {
  CameraViewMode,
  FocusStyle,
  NotificationPanelTheme,
  SittingVenue,
  SkyTimeMode,
  SoundChannelConfig,
  VENUE_SOUND_PACKS,
  VenueSoundChannelId,
  VenueSoundPackId,
  WEATHER_OPTIONS,
  WeatherMode,
} from '../types/menzil';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { InzivaLogo } from './InzivaLogo';
import { ActivePanelType, AtmosphereTimeSlot, SceneSelectionId } from './TopBar';

interface OverlayPanelsProps {
  activePanel: ActivePanelType;
  focusStyle: FocusStyle;
  venueId: SittingVenue;
  cameraViewMode: CameraViewMode;
  skyTimeMode: SkyTimeMode;
  selectedWeather: WeatherMode;
  autoWeatherLabel: string;
  masterSoundEnabled: boolean;
  masterVolume: number;
  activeSoundPackId: VenueSoundPackId;
  activePackChannels: Record<string, SoundChannelConfig>;
  isWalkingVideo: boolean;
  walkingStepBpm: number;
  walkingStepPhase: number;
  walkingTrimStart: number;
  walkingTrimEnd: number;
  longBreakInterval: number;
  wakeLockEnabled: boolean;
  completionChimeEnabled: boolean;
  backgroundTimerEnabled: boolean;
  notificationTheme: NotificationPanelTheme;
  backgroundAudioEnabled: boolean;
  openLastVenue: boolean;
  hapticsEnabled: boolean;
  uiSoundsEnabled: boolean;
  notificationsEnabled: boolean;
  notificationHint?: string | null;
  onSelectScene: (scene: SceneSelectionId) => void;
  onToggleCameraViewMode: () => void;
  onSelectTimeSlot: (slot: AtmosphereTimeSlot) => void;
  onSelectWeather: (weather: WeatherMode) => void;
  onToggleMasterSound: () => void;
  onChangeMasterVolume: (volume: number) => void;
  onToggleVenueChannel: (packId: VenueSoundPackId, channelId: VenueSoundChannelId) => void;
  onChangeVenueChannelVolume: (
    packId: VenueSoundPackId,
    channelId: VenueSoundChannelId,
    volume: number
  ) => void;
  onResetVenueSoundPack: (packId: VenueSoundPackId) => void;
  onChangeWalkingStepBpm: (bpm: number) => void;
  onChangeWalkingStepPhase: (phaseSec: number) => void;
  onChangeWalkingTrimStart: (sec: number) => void;
  onChangeWalkingTrimEnd: (sec: number) => void;
  onChangeLongBreakInterval: (interval: number) => void;
  onToggleWakeLock: () => void;
  onToggleCompletionChime: () => void;
  onToggleBackgroundTimer: () => void;
  onChangeNotificationTheme: (theme: NotificationPanelTheme) => void;
  onToggleBackgroundAudio: () => void;
  onToggleOpenLastVenue: () => void;
  onToggleHaptics: () => void;
  onToggleUiSounds: () => void;
  onToggleNotifications: () => void;
  onClose: () => void;
}

const SCENE_ITEMS: readonly {
  id: SceneSelectionId;
  label: string;
}[] = [
  { id: 'agac_golgesi', label: 'Ağaç Gölgesi' },
  { id: 'dergah_hucresi', label: 'Dergâh' },
  { id: 'magara', label: 'Mağara' },
  { id: 'col_inzivasi', label: 'Çöl' },
  { id: 'walking', label: 'Yürüyüş' },
];

const TIME_SLOTS: readonly {
  id: AtmosphereTimeSlot;
  label: string;
}[] = [
  { id: 'day', label: 'Gündüz' },
  { id: 'sunset', label: 'Gün Batımı' },
  { id: 'night', label: 'Gece' },
];

function resolveTimeSlot(skyTimeMode: SkyTimeMode, weather: WeatherMode): AtmosphereTimeSlot {
  if (skyTimeMode === 'night' || weather === 'gece') return 'night';
  if (skyTimeMode === 'sunset') return 'sunset';
  return 'day';
}

function SceneGlyph({ id, active }: { id: SceneSelectionId; active: boolean }) {
  const cls = `h-[15px] w-[15px] shrink-0 transition-colors duration-200 ${
    active ? 'text-[#f4d48c]' : 'text-[#ebd6a9]/68'
  }`;
  switch (id) {
    case 'agac_golgesi':
      return <TreePine className={cls} strokeWidth={1.6} />;
    case 'dergah_hucresi':
      return <Landmark className={cls} strokeWidth={1.6} />;
    case 'magara':
      return <Mountain className={cls} strokeWidth={1.6} />;
    case 'col_inzivasi':
      return <Tent className={cls} strokeWidth={1.6} />;
    case 'walking':
      return <Footprints className={cls} strokeWidth={1.6} />;
  }
}

function TimeGlyph({ slot, active }: { slot: AtmosphereTimeSlot; active: boolean }) {
  const cls = 'h-3.5 w-3.5 shrink-0';
  switch (slot) {
    case 'day':
      return (
        <Sun
          className={`${cls} ${active ? 'text-[#f7db98]' : 'text-[#ebd6a9]/62'}`}
          strokeWidth={1.65}
        />
      );
    case 'sunset':
      return (
        <Sunset
          className={`${cls} ${active ? 'text-[#f4aa6c]' : 'text-[#ebd6a9]/62'}`}
          strokeWidth={1.65}
        />
      );
    case 'night':
      return (
        <Moon
          className={`${cls} ${active ? 'text-[#cde0ff]' : 'text-[#ebd6a9]/62'}`}
          strokeWidth={1.65}
        />
      );
  }
}

function WeatherGlyph({ mode, active }: { mode: WeatherMode; active: boolean }) {
  const base = 'h-[14px] w-[14px] shrink-0 transition-colors';
  switch (mode) {
    case 'acik':
      return (
        <Sun
          className={`${base} ${active ? 'text-[#f7dc9b]' : 'text-[#ebd6a9]/68'}`}
          strokeWidth={1.6}
        />
      );
    case 'yagmur':
      return (
        <CloudRain
          className={`${base} ${active ? 'text-[#a8d2f4]' : 'text-[#ebd6a9]/68'}`}
          strokeWidth={1.6}
        />
      );
    case 'sis':
      return (
        <CloudFog
          className={`${base} ${active ? 'text-[#f3dfb8]' : 'text-[#ebd6a9]/68'}`}
          strokeWidth={1.6}
        />
      );
    case 'gece':
      return (
        <Moon
          className={`${base} ${active ? 'text-[#d2e2ff]' : 'text-[#ebd6a9]/68'}`}
          strokeWidth={1.6}
        />
      );
    default:
      return (
        <CloudSun
          className={`${base} ${active ? 'text-[#f5dda8]' : 'text-[#ebd6a9]/68'}`}
          strokeWidth={1.6}
        />
      );
  }
}

function VenueChannelIcon({ id, active }: { id: VenueSoundChannelId; active: boolean }) {
  const cls = `h-3.5 w-3.5 shrink-0 transition-colors ${
    active ? 'text-[#f4d89e]' : 'text-[#e6d5b8]/38'
  }`;
  switch (id) {
    case 'dergah_hearth':
    case 'magara_fire':
    case 'col_fire':
      return <Flame className={cls} strokeWidth={1.55} />;
    case 'dergah_zikir':
      return <Radio className={cls} strokeWidth={1.55} />;
    case 'dergah_window_rain':
      return <CloudRain className={cls} strokeWidth={1.55} />;
    case 'dergah_room_wood':
      return <Home className={cls} strokeWidth={1.55} />;
    case 'magara_drip':
      return <Droplets className={cls} strokeWidth={1.55} />;
    case 'magara_wind':
    case 'col_wind':
    case 'walking_wind':
      return <Wind className={cls} strokeWidth={1.55} />;
    case 'col_bell':
      return <Bell className={cls} strokeWidth={1.55} />;
    case 'col_ney':
      return <Radio className={cls} strokeWidth={1.55} />;
    case 'magara_birds':
    case 'agac_birds':
    case 'walking_birds':
      return <Bird className={cls} strokeWidth={1.55} />;
    case 'magara_wildlife':
    case 'agac_insects':
      return <Bug className={cls} strokeWidth={1.55} />;
    case 'agac_fountain':
      return <Waves className={cls} strokeWidth={1.55} />;
    case 'agac_leaves':
      return <Leaf className={cls} strokeWidth={1.55} />;
    case 'walking_steps':
      return <Footprints className={cls} strokeWidth={1.55} />;
  }
}

export function OverlayPanels({
  activePanel,
  focusStyle,
  venueId,
  cameraViewMode,
  skyTimeMode,
  selectedWeather,
  autoWeatherLabel,
  masterSoundEnabled,
  masterVolume,
  activeSoundPackId,
  activePackChannels,
  isWalkingVideo,
  walkingStepBpm,
  walkingStepPhase,
  walkingTrimStart,
  walkingTrimEnd,
  longBreakInterval,
  wakeLockEnabled,
  completionChimeEnabled,
  backgroundTimerEnabled,
  notificationTheme,
  backgroundAudioEnabled,
  openLastVenue,
  hapticsEnabled,
  uiSoundsEnabled,
  notificationsEnabled,
  notificationHint,
  onSelectScene,
  onToggleCameraViewMode,
  onSelectTimeSlot,
  onSelectWeather,
  onToggleMasterSound,
  onChangeMasterVolume,
  onToggleVenueChannel,
  onChangeVenueChannelVolume,
  onResetVenueSoundPack,
  onChangeWalkingStepBpm,
  onChangeWalkingStepPhase,
  onChangeWalkingTrimStart,
  onChangeWalkingTrimEnd,
  onChangeLongBreakInterval,
  onToggleWakeLock,
  onToggleCompletionChime,
  onToggleBackgroundTimer,
  onChangeNotificationTheme,
  onToggleBackgroundAudio,
  onToggleOpenLastVenue,
  onToggleHaptics,
  onToggleUiSounds,
  onToggleNotifications,
  onClose,
}: OverlayPanelsProps) {
  const [fineTuneOpen, setFineTuneOpen] = useState(false);
  const { canInstall, isIOS, promptInstall } = usePWAInstall();
  const hybridSoundStatus = useSyncExternalStore(
    subscribeHybridSoundStatus,
    getHybridSoundStatusSnapshot,
    getHybridSoundStatusSnapshot
  );

  if (activePanel !== 'atmosphere') return null;

  const activeScene: SceneSelectionId = focusStyle === 'walking' ? 'walking' : venueId;
  const activeTimeSlot = resolveTimeSlot(skyTimeMode, selectedWeather);
  const isFirstPerson = cameraViewMode === 'first_person';
  const masterActive = masterSoundEnabled && masterVolume > 0.001;
  const packMeta = VENUE_SOUND_PACKS[activeSoundPackId];

  const isPackModified = packMeta.channels.some((ch) => {
    const cfg = activePackChannels[ch.id];
    if (!cfg) return false;
    if (!cfg.enabled) return true;
    return Math.abs(cfg.volume - ch.defaultVolume) > 0.015;
  });

  const hasCustomFineTune =
    walkingStepBpm !== 68 ||
    Math.abs(walkingStepPhase) > 0.005 ||
    Math.abs(walkingTrimStart - 0.3) > 0.005 ||
    Math.abs(walkingTrimEnd - 0.3) > 0.005;

  return (
    <div
      className="fixed inset-0 z-40"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Atmosfer ayarları"
    >
      <div
        style={{
          top: 'calc(var(--menzil-safe-top) + 46px)',
          maxHeight: 'min(calc(100dvh - var(--menzil-safe-top) - var(--menzil-safe-bottom) - 56px), 680px)',
        }}
        className="menzil-popover-in fixed right-[max(12px,env(safe-area-inset-right))] sm:right-[max(24px,env(safe-area-inset-right))] w-[calc(100vw-24px-env(safe-area-inset-left)-env(safe-area-inset-right))] max-w-[372px] flex flex-col rounded-2xl border border-[#f5e6cc]/16 bg-[#0e1511]/88 backdrop-blur-xl shadow-[0_20px_56px_rgba(4,7,5,0.58)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#f5e6cc]/10 px-4 py-2">
          <div className="flex items-center gap-2">
            <InzivaLogo decorative className="h-9 w-9" />
            <h2 className="font-editorial text-[18px] font-light tracking-[0.04em] text-[#fbf4e6]">
              Atmosfer
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#f5e6cc]/62 hover:bg-white/10 hover:text-[#fbf4e6] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60"
            aria-label="Atmosfer panelini kapat"
          >
            <X className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </div>

        {/* Scrollable Sections */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain menzil-scroll divide-y divide-[#f5e6cc]/10">
          {/* 1. BÖLÜM: SAHNE (MEKÂN) */}
          <section className="px-4 py-3.5" aria-label="Sahne seçimi">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-[#e8d5b2]/65">
                Sahne
              </span>

              {!isWalkingVideo && venueId !== 'agac_golgesi' && venueId !== 'col_inzivasi' && (
                <button
                  type="button"
                  onClick={onToggleCameraViewMode}
                  aria-pressed={isFirstPerson}
                  title={
                    isFirstPerson
                      ? 'Bakış: 1. Şahıs (3. Şahıs için dokun)'
                      : 'Bakış: 3. Şahıs (1. Şahıs için dokun)'
                  }
                  className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-light transition-colors cursor-pointer ${
                    isFirstPerson
                      ? 'border-[#f5dfa9]/36 bg-[#f5dfa9]/14 text-[#fff8ea]'
                      : 'border-[#f5e6cc]/12 bg-white/[0.03] text-[#ebd9ba]/75 hover:bg-white/[0.08] hover:text-[#fff9ee]'
                  }`}
                >
                  {isFirstPerson ? (
                    <Eye className="h-3 w-3 text-[#f5d58b]" strokeWidth={1.65} />
                  ) : (
                    <Camera className="h-3 w-3 text-[#ebd6a9]/75" strokeWidth={1.65} />
                  )}
                  <span>{isFirstPerson ? '1. Şahıs' : '3. Şahıs'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Mekânlar">
              {SCENE_ITEMS.map((scene) => {
                const active = activeScene === scene.id;
                const isFullRow = scene.id === 'walking';
                return (
                  <button
                    key={scene.id}
                    type="button"
                    onClick={() => onSelectScene(scene.id)}
                    aria-pressed={active}
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-[12.5px] transition-all duration-200 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60 ${
                      isFullRow ? 'col-span-2 justify-center ' : ''
                    }${
                      active
                        ? 'border-[#f5dfa9]/45 bg-[#f5dfa9]/16 text-[#fff9ee] shadow-[inset_0_1px_0_rgba(255,244,214,0.16)]'
                        : 'border-[#f5e6cc]/12 bg-white/[0.03] text-[#ebd9ba]/80 hover:border-[#f5e6cc]/22 hover:bg-white/[0.07] hover:text-[#fff8ea]'
                    }`}
                  >
                    <SceneGlyph id={scene.id} active={active} />
                    <span className="truncate font-normal tracking-[0.01em]">{scene.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. BÖLÜM: HAVA DURUMU */}
          <section className="px-4 py-3.5" aria-label="Hava durumu ve vakit">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-[#e8d5b2]/65">
                Hava Durumu
              </span>
              {selectedWeather === 'otomatik' && (
                <span className="text-[10.5px] font-light text-[#f3dfb8]/62 truncate max-w-[175px]">
                  {autoWeatherLabel}
                </span>
              )}
            </div>

            {/* Compact Vakit Strip */}
            <div
              className="mb-2.5 grid grid-cols-3 gap-1.5"
              role="group"
              aria-label="Günün vakti"
            >
              {TIME_SLOTS.map((slot) => {
                const active = activeTimeSlot === slot.id;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    onClick={() => onSelectTimeSlot(slot.id)}
                    aria-pressed={active}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border py-1.5 px-2 text-[11.5px] font-light transition-colors cursor-pointer ${
                      active
                        ? 'border-[#f5dfa9]/40 bg-[#f5dfa9]/15 text-[#fff9ee]'
                        : 'border-[#f5e6cc]/10 bg-white/[0.025] text-[#e9d8b9]/72 hover:bg-white/[0.07] hover:text-[#fff8ea]'
                    }`}
                  >
                    <TimeGlyph slot={slot.id} active={active} />
                    <span className="truncate">{slot.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Weather Options */}
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Hava olayları">
              {WEATHER_OPTIONS.map((opt) => {
                const active = selectedWeather === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectWeather(opt.id)}
                    aria-pressed={active}
                    title={opt.detail}
                    className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-[12px] transition-colors cursor-pointer ${
                      active
                        ? 'border-[#f5dfa9]/44 bg-[#f5dfa9]/16 text-[#fff9ee]'
                        : 'border-[#f5e6cc]/10 bg-white/[0.025] text-[#ebd9ba]/78 hover:border-[#f5e6cc]/20 hover:bg-white/[0.07] hover:text-[#fff8ea]'
                    }`}
                  >
                    <WeatherGlyph mode={opt.id} active={active} />
                    <span className="truncate font-normal">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. BÖLÜM: MEKÂNA ÖZGÜ HAZIR SES PAKETİ */}
          <section className="px-4 py-3.5 space-y-3" aria-label="Ses ayarları">
            {/* Header + One-Click Tümünü Sustur / Sesi Aç */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-[#e8d5b2]/65">
                Ses Ayarları
              </span>
              <button
                type="button"
                onClick={onToggleMasterSound}
                aria-pressed={!masterActive}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-light transition-colors cursor-pointer ${
                  masterActive
                    ? 'border-[#f5e6cc]/16 bg-white/[0.04] text-[#ebd9ba]/82 hover:border-[#f5dfa9]/36 hover:bg-white/[0.09] hover:text-[#fff9ee]'
                    : 'border-[#f5dfa9]/42 bg-[#f5dfa9]/16 text-[#fff9ee]'
                }`}
              >
                {masterActive ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5 text-[#ebd6a9]/80" strokeWidth={1.6} />
                    <span>Tümünü Sustur</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5 text-[#f5d99d]" strokeWidth={1.6} />
                    <span>Sesi Aç</span>
                  </>
                )}
              </button>
            </div>

            {/* Ana Ses (Master) Slider */}
            <div className="rounded-xl border border-[#f5e6cc]/12 bg-white/[0.03] px-3 py-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11.5px] font-light text-[#ebdbb9]/84">
                <span className="flex items-center gap-1.5">
                  {masterActive ? (
                    <Volume2 className="h-3.5 w-3.5 text-[#f5d99d]" strokeWidth={1.6} />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5 text-[#e6d5b8]/45" strokeWidth={1.6} />
                  )}
                  <span>Ana Ses</span>
                </span>
                <span className="tabular-nums text-[#f3dfb8]/92">
                  %{masterActive ? Math.round(masterVolume * 100) : 0}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={masterActive ? Math.round(masterVolume * 100) : 0}
                onChange={(e) => onChangeMasterVolume(Number(e.target.value) / 100)}
                aria-label="Ana ses seviyesi"
                className="menzil-slider w-full block"
              />
            </div>

            {/* Active Venue Ready Sound Pack (Strictly ONLY active venue's channels) */}
            <div className="rounded-xl border border-[#f5e6cc]/12 bg-white/[0.025] overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-[#f5e6cc]/10 px-3 py-2">
                <span className="text-[12px] font-normal tracking-[0.015em] text-[#fbf4e6]">
                  {packMeta.packTitle}
                </span>
                <span className="text-[10.5px] font-light text-[#e6cfa2]/58">
                  {packMeta.channels.length} kanal
                </span>
              </div>

              <div className="px-2.5 py-2 space-y-2.5">
                {packMeta.channels.map((ch) => {
                  const cfg = activePackChannels[ch.id] ?? {
                    enabled: true,
                    volume: ch.defaultVolume,
                  };
                  const effectivePercent = cfg.enabled ? Math.round(cfg.volume * 100) : 0;
                  const channelUnmuted = cfg.enabled && effectivePercent > 0;
                  const channelAudible = masterActive && channelUnmuted;
                  const isRealSound = hybridSoundStatus[ch.id] === 'real';
                  const soundSpec = isRealSound ? getHybridSoundSpec(ch.id) : null;

                  return (
                    <div
                      key={ch.id}
                      className="rounded-lg px-1.5 py-1 transition-colors hover:bg-white/[0.03]"
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onToggleVenueChannel(activeSoundPackId, ch.id)}
                            aria-pressed={channelUnmuted}
                            title={
                              channelUnmuted
                                ? `${ch.label} kanalını sustur`
                                : `${ch.label} kanalını aç`
                            }
                            aria-label={
                              channelUnmuted
                                ? `${ch.label} kanalını sustur`
                                : `${ch.label} kanalını aç`
                            }
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/60 ${
                              channelUnmuted
                                ? 'border-[#f5dfa9]/26 bg-[#f5dfa9]/10 text-[#f5d99d] hover:bg-[#f5dfa9]/18'
                                : 'border-[#f5e6cc]/10 bg-white/[0.02] text-[#e6d5b8]/42 hover:bg-white/[0.07] hover:text-[#ebd9ba]/80'
                            }`}
                          >
                            {channelUnmuted ? (
                              <Volume2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                            ) : (
                              <VolumeX className="h-3.5 w-3.5" strokeWidth={1.6} />
                            )}
                          </button>

                          <VenueChannelIcon id={ch.id} active={channelAudible} />

                          <span
                            title={ch.hint}
                            className={`text-[12px] leading-tight truncate transition-colors ${
                              channelAudible
                                ? 'text-[#fbf4e6]'
                                : channelUnmuted
                                  ? 'text-[#ebd9ba]/72'
                                  : 'text-[#e6d5b8]/42'
                            }`}
                          >
                            {ch.label}
                          </span>

                          {isRealSound && soundSpec && (
                            <span
                              title={`Gerçek ses dosyası: ${soundSpec.url}`}
                              className="inline-flex shrink-0 items-center gap-1 text-[9.5px] font-light tracking-[0.02em] text-[#a6dfb6]/82"
                            >
                              <span className="h-1.5 w-1.5 rounded-full bg-[#8fdca6] shadow-[0_0_5px_rgba(143,220,166,0.65)]" />
                              <span>Gerçek ses</span>
                            </span>
                          )}
                        </div>

                        <span
                          className={`shrink-0 min-w-[34px] text-right text-[11px] font-light tabular-nums transition-colors ${
                            channelAudible
                              ? 'text-[#f3cf88]'
                              : channelUnmuted
                                ? 'text-[#e6cfa2]/65'
                                : 'text-[#e6d5b8]/38'
                          }`}
                        >
                          %{effectivePercent}
                        </span>
                      </div>

                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={effectivePercent}
                        onChange={(e) =>
                          onChangeVenueChannelVolume(
                            activeSoundPackId,
                            ch.id,
                            Number(e.target.value) / 100
                          )
                        }
                        aria-label={`${ch.label} ses seviyesi`}
                        className={`menzil-slider w-full block ${
                          channelAudible ? 'opacity-95' : 'opacity-42'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>

              {/* One-click reset ONLY active venue pack */}
              <div className="border-t border-[#f5e6cc]/10 px-3 py-2 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => onResetVenueSoundPack(activeSoundPackId)}
                  className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-light transition-colors cursor-pointer ${
                    isPackModified
                      ? 'border-[#f5dfa9]/32 bg-[#f5dfa9]/10 text-[#fff6e3] hover:bg-[#f5dfa9]/18'
                      : 'border-[#f5e6cc]/10 bg-white/[0.02] text-[#e6cfa2]/65 hover:bg-white/[0.06] hover:text-[#fff6e3]'
                  }`}
                >
                  <RotateCcw className="h-3 w-3" strokeWidth={1.65} />
                  <span>Hazır Pakete Sıfırla</span>
                </button>
              </div>
            </div>

            {/* Collapsible "İnce Ayar" Disclosure (BPM, Phase, Loop Start/End Trim) ONLY in Yürüyüş */}
            {isWalkingVideo && (
              <div className="rounded-xl border border-[#f5e6cc]/10 bg-white/[0.02] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setFineTuneOpen((prev) => !prev)}
                  aria-expanded={fineTuneOpen}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-[11.5px] font-light text-[#ebd9ba]/75 hover:bg-white/[0.04] hover:text-[#fff8ea] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <SlidersHorizontal
                      className="h-3.5 w-3.5 text-[#e8cf9b]/70"
                      strokeWidth={1.55}
                    />
                    <span>İnce Ayar</span>
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-[#ebd6a9]/65 transition-transform duration-200 ${
                      fineTuneOpen ? 'rotate-180' : ''
                    }`}
                    strokeWidth={1.65}
                  />
                </button>

                {fineTuneOpen && (
                  <div className="border-t border-[#f5e6cc]/10 px-3 py-2.5 space-y-2.5">
                    {hasCustomFineTune && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            onChangeWalkingStepBpm(68);
                            onChangeWalkingStepPhase(0);
                            onChangeWalkingTrimStart(0.3);
                            onChangeWalkingTrimEnd(0.3);
                          }}
                          className="text-[10.5px] font-light text-[#e6cfa2]/70 hover:text-[#fff8ea] transition-colors cursor-pointer"
                        >
                          Varsayılana Dön
                        </button>
                      </div>
                    )}

                    <div>
                      <div className="mb-1 flex items-center justify-between text-[11px] font-light text-[#ebdbb9]/72">
                        <span>Adım Hızı (BPM)</span>
                        <span className="tabular-nums text-[#f3dfb8]/88">{walkingStepBpm} BPM</span>
                      </div>
                      <input
                        type="range"
                        min={50}
                        max={90}
                        step={1}
                        value={walkingStepBpm}
                        onChange={(e) => onChangeWalkingStepBpm(Number(e.target.value))}
                        aria-label="Adım Hızı (BPM)"
                        className="menzil-slider w-full block"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between text-[11px] font-light text-[#ebdbb9]/72">
                        <span>Adım Kaydırma (Faz)</span>
                        <span className="tabular-nums text-[#f3dfb8]/88">
                          {walkingStepPhase >= 0 ? '+' : ''}
                          {walkingStepPhase.toFixed(2)} sn
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-0.5}
                        max={0.5}
                        step={0.02}
                        value={walkingStepPhase}
                        onChange={(e) => onChangeWalkingStepPhase(Number(e.target.value))}
                        aria-label="Adım Kaydırma (Faz)"
                        className="menzil-slider w-full block"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between text-[11px] font-light text-[#ebdbb9]/72">
                        <span>Döngü Başlangıcı Kırpma</span>
                        <span className="tabular-nums text-[#f3dfb8]/88">
                          {walkingTrimStart.toFixed(2)} sn
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={2.5}
                        step={0.05}
                        value={walkingTrimStart}
                        onChange={(e) => onChangeWalkingTrimStart(Number(e.target.value))}
                        aria-label="Döngü Başlangıcı Kırpma"
                        className="menzil-slider w-full block"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between text-[11px] font-light text-[#ebdbb9]/72">
                        <span>Döngü Bitişi Kırpma</span>
                        <span className="tabular-nums text-[#f3dfb8]/88">
                          {walkingTrimEnd.toFixed(2)} sn
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={2.5}
                        step={0.05}
                        value={walkingTrimEnd}
                        onChange={(e) => onChangeWalkingTrimEnd(Number(e.target.value))}
                        aria-label="Döngü Bitişi Kırpma"
                        className="menzil-slider w-full block"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 4. BÖLÜM: ZAMANLAYICI & POMODORO AYARLARI */}
          <section className="px-4 py-3.5 space-y-2.5" aria-label="Zamanlayıcı ayarları">
            <span className="block text-[10.5px] font-medium uppercase tracking-[0.12em] text-[#e8d5b2]/65">
              Zamanlayıcı Ayarları
            </span>

            <div className="flex items-center justify-between gap-3">
              <span className="text-[11.5px] font-light text-[#ebdbb9]/82">
                Uzun mola aralığı
              </span>
              <div className="flex items-center gap-1.5 text-[11.5px] font-light text-[#ebd9ba]/78">
                <span>Her</span>
                <div className="flex items-center rounded-lg border border-[#f5e6cc]/16 bg-[#070d0a]/55">
                  <button
                    type="button"
                    onClick={() => onChangeLongBreakInterval(Math.max(2, longBreakInterval - 1))}
                    disabled={longBreakInterval <= 2}
                    aria-label="Uzun mola aralığını azalt"
                    className="flex h-7 w-7 items-center justify-center rounded-l-lg text-[#ebd9ba]/80 hover:bg-white/[0.08] hover:text-[#fff9ee] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                  >
                    <Minus className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                  <span
                    className="min-w-[26px] text-center text-[12px] font-normal tabular-nums text-[#fff8ea]"
                    aria-live="polite"
                  >
                    {longBreakInterval}
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeLongBreakInterval(Math.min(8, longBreakInterval + 1))}
                    disabled={longBreakInterval >= 8}
                    aria-label="Uzun mola aralığını artır"
                    className="flex h-7 w-7 items-center justify-center rounded-r-lg text-[#ebd9ba]/80 hover:bg-white/[0.08] hover:text-[#fff9ee] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                  >
                    <Plus className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </div>
                <span>odak sonrası</span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#f5e6cc]/10 bg-white/[0.025] px-3 py-2">
              <div className="min-w-0">
                <div className="text-[12px] font-normal text-[#fbf4e6]/92 leading-snug">
                  Arka Planda Devam Et
                </div>
                <div className="text-[10.5px] font-light text-[#e7d6b7]/52 leading-snug">
                  Uygulamadan çıkınca veya ekranı kapatınca sayaç çalışmaya devam etsin
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={backgroundTimerEnabled}
                aria-label="Arka Planda Devam Et"
                onClick={onToggleBackgroundTimer}
                className={`relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full border transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/65 ${
                  backgroundTimerEnabled
                    ? 'border-[#C9A45C]/65 bg-[#C9A45C]/30'
                    : 'border-[#f5e6cc]/16 bg-[#070d0a]/65'
                }`}
              >
                <span
                  className={`inline-block h-[16px] w-[16px] rounded-full transition-transform duration-200 ${
                    backgroundTimerEnabled
                      ? 'translate-x-[20px] bg-[#F5DFA9] shadow-[0_0_8px_rgba(245,223,169,0.55)]'
                      : 'translate-x-[2px] bg-[#e6d5b8]/55'
                  }`}
                />
              </button>
            </div>

            <div className="rounded-xl border border-[#f5e6cc]/10 bg-white/[0.025] px-3 py-2.5 space-y-2">
              <div className="text-[12px] font-normal text-[#fbf4e6]/92 leading-snug">
                Bildirim Paneli Görünümü
              </div>
              <div
                role="radiogroup"
                aria-label="Bildirim Paneli Görünümü"
                className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#f5e6cc]/12 bg-[#070d0a]/55 p-1"
              >
                {(
                  [
                    { id: 'caravan', label: 'Kervan' },
                    { id: 'candle', label: 'Mum' },
                    { id: 'off', label: 'Kapalı' },
                  ] as const
                ).map((option) => {
                  const active = notificationTheme === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onChangeNotificationTheme(option.id)}
                      className={`flex h-8 items-center justify-center rounded-lg border text-[11.5px] transition-all duration-150 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/65 ${
                        active
                          ? 'border-[#C9A45C]/65 bg-[#C9A45C]/24 text-[#F5DFA9] font-normal shadow-[0_0_10px_rgba(201,164,92,0.18)]'
                          : 'border-transparent bg-transparent text-[#ebd9ba]/68 font-light hover:bg-white/[0.05] hover:text-[#fff9ee]'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 5. BÖLÜM: CİHAZ VE ODAK TERCİHLERİ (Çevrimdışı APK & Mobil Sağlamlaştırma) */}
          <section className="px-4 py-3.5 space-y-2.5" aria-label="Cihaz ve odak tercihleri">
            <span className="block text-[10.5px] font-medium uppercase tracking-[0.12em] text-[#e8d5b2]/65">
              Cihaz ve Odak Tercihleri
            </span>

            <div className="space-y-2">
              {(
                [
                  {
                    id: 'wake-lock',
                    label: 'Odakta ekranı açık tut',
                    hint: 'Sayaç çalışırken ekran kararmasını önler',
                    checked: wakeLockEnabled,
                    onToggle: onToggleWakeLock,
                  },
                  {
                    id: 'completion-chime',
                    label: 'Bitiş tınısı',
                    hint: 'Süre bitiminde yumuşak ahşap ve kâse tınısı',
                    checked: completionChimeEnabled,
                    onToggle: onToggleCompletionChime,
                  },
                  {
                    id: 'background-audio',
                    label: 'Arka planda sesler sürsün',
                    hint: 'Kapalıysa uygulama arka plana geçince sesler yumuşakça durur',
                    checked: backgroundAudioEnabled,
                    onToggle: onToggleBackgroundAudio,
                  },
                  {
                    id: 'open-last-venue',
                    label: 'Son seçilen mekânla aç',
                    hint: 'Kapalıysa uygulama her zaman Dergâh ile açılır',
                    checked: openLastVenue,
                    onToggle: onToggleOpenLastVenue,
                  },
                  {
                    id: 'haptics-feedback',
                    label: 'Dokunsal His (Titreşim)',
                    hint: 'Buton ve meşale geçişlerinde hafif titreşim',
                    checked: hapticsEnabled,
                    onToggle: onToggleHaptics,
                  },
                  {
                    id: 'ui-sounds',
                    label: 'Doğal Arayüz Sesleri',
                    hint: 'Ahşap, kâğıt ve alev dokunuş sesleri',
                    checked: uiSoundsEnabled,
                    onToggle: onToggleUiSounds,
                  },
                  {
                    id: 'local-notifications',
                    label: 'Bitiş bildirimi',
                    hint: 'Arka planda süre tamamlanınca yerel bildirim gönderir',
                    checked: notificationsEnabled,
                    onToggle: onToggleNotifications,
                  },
                ] as const
              ).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#f5e6cc]/10 bg-white/[0.025] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="text-[12px] font-normal text-[#fbf4e6]/92 leading-snug">
                      {item.label}
                    </div>
                    <div className="text-[10.5px] font-light text-[#e7d6b7]/52 leading-snug">
                      {item.hint}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.checked}
                    aria-label={item.label}
                    onClick={item.onToggle}
                    className={`relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full border transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/65 ${
                      item.checked
                        ? 'border-[#f5dfa9]/50 bg-[#f5dfa9]/28'
                        : 'border-[#f5e6cc]/16 bg-[#070d0a]/65'
                    }`}
                  >
                    <span
                      className={`inline-block h-[16px] w-[16px] rounded-full transition-transform duration-200 ${
                        item.checked
                          ? 'translate-x-[20px] bg-[#f7df9d] shadow-[0_0_8px_rgba(247,223,157,0.55)]'
                          : 'translate-x-[2px] bg-[#e6d5b8]/55'
                      }`}
                    />
                  </button>
                </div>
              ))}
            </div>

            {notificationHint && (
              <p className="text-[10.5px] font-light text-[#f3cfa0]/82 leading-snug px-1">
                {notificationHint}
              </p>
            )}
          </section>

          {/* 5. BÖLÜM: UYGULAMAYI YÜKLE (Standalone / APK modunda otomatik gizlenir) */}
          {(canInstall || isIOS) && (
            <section className="px-4 py-3" aria-label="Uygulamayı cihaza yükle">
              {canInstall ? (
                <button
                  type="button"
                  onClick={() => void promptInstall()}
                  className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-[#f5dfa9]/32 bg-[#f5dfa9]/12 px-3 py-2 text-[12px] font-normal tracking-[0.02em] text-[#fff8ea] hover:border-[#f5dfa9]/48 hover:bg-[#f5dfa9]/20 active:scale-[0.98] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/65"
                >
                  <Download className="h-3.5 w-3.5 shrink-0 text-[#f5d99d]" strokeWidth={1.7} />
                  <span>Uygulamayı Cihaza Yükle</span>
                </button>
              ) : (
                <p className="text-[11px] font-light leading-relaxed text-[#e8d5b2]/72">
                  İnziva’yı uygulama olarak kullanmak için tarayıcıda{' '}
                  <span className="font-normal text-[#fbf4e6]">Paylaş → Ana Ekrana Ekle</span>{' '}
                  seçeneğini kullanabilirsin.
                </p>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
