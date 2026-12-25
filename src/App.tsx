import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minimize2 } from 'lucide-react';
import { MenzilAudioEngine } from './audio/ambientAudio';
import { ArrivalOverlay } from './components/ArrivalOverlay';
import { DefterModal } from './components/DefterModal';
import { OverlayPanels } from './components/OverlayPanels';
import { PauseQuoteOverlay } from './components/PauseQuoteOverlay';
import { SplashScreen } from './components/SplashScreen';
import { StartQuoteOverlay } from './components/StartQuoteOverlay';
import { SteppeCanvas } from './components/SteppeCanvas';
import { TimerSidebar } from './components/TimerSidebar';
import { ActivePanelType, AtmosphereTimeSlot, SceneSelectionId, TopBar } from './components/TopBar';
import { WalkingVideoBackdrop, WalkingVideoHandle } from './components/WalkingVideoBackdrop';
import {
  clampTargetTorches,
  ensureFreshDayTasksStore,
  loadMenzilTasksStore,
  MenzilTaskItem,
  MenzilTasksStore,
  sanitizeTaskName,
  saveMenzilTasksStore,
} from './data/dailyVazife';
import {
  CompletedSessionRecord,
  FavoriteQuoteRecord,
  IntentionMetaStore,
  JournalBackupPayload,
  loadFavoriteQuotes,
  loadIntentionMeta,
  loadJournalSessions,
  makeQuoteFavoriteId,
  normalizeIntentionKey,
  QuoteCategory,
  saveFavoriteQuotes,
  saveIntentionMeta,
  saveJournalSessions,
  toLocalDateKey,
  updateRecentIntentionsList,
} from './data/journal';
import { drawNextEndQuote, drawNextPauseQuote, drawNextStartQuote, WisdomQuote } from './data/quotes';
import { getRealTimePeriodLabel } from './engine/atmosphere';
import {
  setActiveRareNatureScene,
  triggerActiveRareNatureEvent,
} from './engine/rareNatureEventBus';
import {
  syncAudioReactivityTargets,
  syncRelaxModeState,
  toggleRelaxPreviewOverride,
} from './utils/audioReactivity';
import { LiveEnvironmentTelemetry, LiveTimerClock } from './engine/steppeScene';
import { useWakeLock } from './hooks/useWakeLock';
import {
  ActiveRestPose,
  CameraViewMode,
  DEFAULT_MASTER_VOLUME,
  FocusStyle,
  HorizonLandmarkType,
  MENZIL_ROUTES,
  NotificationPanelTheme,
  PersistedMenzilState,
  PomodoroMode,
  SITTING_VENUE_OPTIONS,
  SittingVenue,
  SkyTimeMode,
  SoundChannelConfig,
  TimerStatus,
  VENUE_SOUND_PACKS,
  VenueSoundChannelId,
  VenueSoundPackId,
  WeatherMode,
  createDefaultAllVenueSoundPacks,
  createDefaultPackChannels,
} from './types/menzil';
import {
  cancelSessionEndNotification,
  getLocalNotificationPermission,
  hapticConfirm,
  hapticFlame,
  hapticSoft,
  hapticTick,
  hasNativeOrWebNotifications,
  isMobileOrNativePlatform,
  registerHardwareBackButton,
  requestLocalNotificationPermission,
  scheduleSessionEndNotification,
  setHapticsEnabled,
  showImmediateFallbackNotification,
  subscribeAppStateChange,
  toggleMobileLandscapeOrientation,
} from './utils/nativeBridge';
import {
  requestNotifPermission,
  stopNativeTimer,
  syncNativeTimer,
} from './utils/nativeNotification';
import {
  bindUiSoundAudioContextProvider,
  playPaperRustle,
  playStartStopTap,
  playTorchIgnite,
  playWoodTap,
  setUiSoundsEnabled,
  setUiSoundsMasterAudible,
} from './utils/uiSounds';

const STORAGE_KEY = 'menzil_prefs_v1';
const LEGACY_STORAGE_KEY = 'menzil_focus_preferences_v3';
const AUTO_FADE_MS = 5000;
const ZEN_IDLE_HIDE_MS = 2500;
const ALL_PACK_IDS: readonly VenueSoundPackId[] = [
  'dergah_hucresi',
  'magara',
  'agac_golgesi',
  'col_inzivasi',
  'walking',
];

function mergeVenueSoundPacks(
  raw: PersistedMenzilState['venueSoundPacks']
): Record<VenueSoundPackId, Record<string, SoundChannelConfig>> {
  const merged = createDefaultAllVenueSoundPacks();
  if (!raw || typeof raw !== 'object') return merged;

  for (const packId of ALL_PACK_IDS) {
    const savedPack = raw[packId];
    if (!savedPack || typeof savedPack !== 'object') continue;
    for (const ch of VENUE_SOUND_PACKS[packId].channels) {
      const c = savedPack[ch.id];
      if (c && typeof c.enabled === 'boolean' && typeof c.volume === 'number' && Number.isFinite(c.volume)) {
        const clampedVol = Math.max(0, Math.min(1, c.volume));
        merged[packId][ch.id] = {
          enabled: c.enabled && clampedVol > 0,
          volume: clampedVol,
        };
      }
    }
  }
  return merged;
}

function loadPersistedState(): PersistedMenzilState {
  const fallback: PersistedMenzilState = {
    routeId: MENZIL_ROUTES[0].id,
    weather: 'acik',
    durationSeconds: 25 * 60,
    restDurationSeconds: 5 * 60,
    longBreakDurationSeconds: 15 * 60,
    longBreakInterval: 4,
    focusStyle: 'sitting',
    sittingVenue: 'dergah_hucresi',
    sittingFocusPose: 'reading',
    cameraViewMode: 'third_person',
    restActivity: 'nap',
    sunCycleEnabled: false,
    skyTimeMode: 'fixed_day',
    hideTimerNumbers: false,
    walkingVideoDefaultApplied: true,
    completedCounts: {},
    masterVolume: DEFAULT_MASTER_VOLUME,
    venueSoundPacks: createDefaultAllVenueSoundPacks(),
    notificationsEnabled: false,
    wakeLockEnabled: true,
    completionChimeEnabled: true,
    backgroundTimerEnabled: true,
    notificationTheme: 'caravan',
    backgroundAudioEnabled: false,
    openLastVenue: false,
    hapticsEnabled: true,
    uiSoundsEnabled: true,
    lastFocusStyle: 'sitting',
    lastSittingVenue: 'dergah_hucresi',
  };

  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedMenzilState>;
    const validRoute = MENZIL_ROUTES.find((r) => r.id === parsed.routeId)?.id ?? fallback.routeId;
    const validDuration =
      typeof parsed.durationSeconds === 'number' &&
      Number.isFinite(parsed.durationSeconds) &&
      parsed.durationSeconds >= 60 &&
      parsed.durationSeconds <= 180 * 60
        ? Math.round(parsed.durationSeconds / 60) * 60
        : fallback.durationSeconds;
    const validRestDuration =
      typeof parsed.restDurationSeconds === 'number' &&
      Number.isFinite(parsed.restDurationSeconds) &&
      parsed.restDurationSeconds >= 60 &&
      parsed.restDurationSeconds <= 180 * 60
        ? Math.round(parsed.restDurationSeconds / 60) * 60
        : fallback.restDurationSeconds;
    const validLongBreakDuration =
      typeof parsed.longBreakDurationSeconds === 'number' &&
      Number.isFinite(parsed.longBreakDurationSeconds) &&
      parsed.longBreakDurationSeconds >= 60 &&
      parsed.longBreakDurationSeconds <= 180 * 60
        ? Math.round(parsed.longBreakDurationSeconds / 60) * 60
        : 15 * 60;
    const validLongBreakInterval =
      typeof parsed.longBreakInterval === 'number' &&
      Number.isFinite(parsed.longBreakInterval)
        ? Math.max(2, Math.min(8, Math.round(parsed.longBreakInterval)))
        : 4;
    const validOpenLastVenue =
      typeof parsed.openLastVenue === 'boolean' ? parsed.openLastVenue : false;
    const savedLastFocusStyle: FocusStyle =
      parsed.lastFocusStyle === 'walking' ? 'walking' : 'sitting';
    const savedLastSittingVenue: SittingVenue =
      parsed.lastSittingVenue === 'agac_golgesi' ||
      parsed.lastSittingVenue === 'magara' ||
      parsed.lastSittingVenue === 'dergah_hucresi' ||
      parsed.lastSittingVenue === 'col_inzivasi'
        ? parsed.lastSittingVenue
        : 'dergah_hucresi';
    // Default opening is ALWAYS Dergâh unless the user explicitly enabled "Son seçilen mekânla aç"
    const validFocusStyle: FocusStyle = validOpenLastVenue ? savedLastFocusStyle : 'sitting';
    const validSittingVenue: SittingVenue = validOpenLastVenue
      ? savedLastSittingVenue
      : 'dergah_hucresi';
    const validCameraViewMode: CameraViewMode =
      parsed.cameraViewMode === 'first_person' || parsed.cameraViewMode === 'third_person'
        ? parsed.cameraViewMode
        : 'third_person';
    const validSunCycle =
      typeof parsed.sunCycleEnabled === 'boolean'
        ? parsed.sunCycleEnabled
        : fallback.sunCycleEnabled;
    const validSkyTimeMode: SkyTimeMode =
      parsed.skyTimeMode === 'cycle' ||
      parsed.skyTimeMode === 'fixed_day' ||
      parsed.skyTimeMode === 'sunset' ||
      parsed.skyTimeMode === 'night' ||
      parsed.skyTimeMode === 'real_time'
        ? parsed.skyTimeMode
        : parsed.weather === 'gece'
          ? 'night'
          : validSunCycle
            ? 'cycle'
            : 'fixed_day';
    const validWeather: WeatherMode =
      parsed.weather === 'otomatik' ||
      parsed.weather === 'acik' ||
      parsed.weather === 'yagmur' ||
      parsed.weather === 'sis' ||
      parsed.weather === 'gece'
        ? parsed.weather === 'gece'
          ? 'acik'
          : parsed.weather
        : parsed.weather === 'kar'
          ? 'acik'
          : fallback.weather;
    const validNotificationsEnabled =
      typeof parsed.notificationsEnabled === 'boolean'
        ? parsed.notificationsEnabled
        : false;
    const validWakeLockEnabled =
      typeof parsed.wakeLockEnabled === 'boolean'
        ? parsed.wakeLockEnabled
        : true;
    const validCompletionChimeEnabled =
      typeof parsed.completionChimeEnabled === 'boolean'
        ? parsed.completionChimeEnabled
        : true;
    const validBackgroundTimerEnabled =
      typeof parsed.backgroundTimerEnabled === 'boolean'
        ? parsed.backgroundTimerEnabled
        : true;
    const validNotificationTheme: NotificationPanelTheme =
      parsed.notificationTheme === 'caravan' ||
      parsed.notificationTheme === 'candle' ||
      parsed.notificationTheme === 'off'
        ? parsed.notificationTheme
        : 'caravan';
    const validBackgroundAudioEnabled =
      typeof parsed.backgroundAudioEnabled === 'boolean'
        ? parsed.backgroundAudioEnabled
        : false;
    const validHapticsEnabled =
      typeof parsed.hapticsEnabled === 'boolean' ? parsed.hapticsEnabled : true;
    const validUiSoundsEnabled =
      typeof parsed.uiSoundsEnabled === 'boolean' ? parsed.uiSoundsEnabled : true;

    const mergedVenuePacks = mergeVenueSoundPacks(parsed.venueSoundPacks);
    const validMasterVolume =
      typeof parsed.masterVolume === 'number' && Number.isFinite(parsed.masterVolume)
        ? Math.max(0, Math.min(1, parsed.masterVolume))
        : DEFAULT_MASTER_VOLUME;

    return {
      routeId: validRoute,
      weather: validWeather,
      durationSeconds: validDuration,
      restDurationSeconds: validRestDuration,
      longBreakDurationSeconds: validLongBreakDuration,
      longBreakInterval: validLongBreakInterval,
      focusStyle: validFocusStyle,
      sittingVenue: validSittingVenue,
      sittingFocusPose: 'reading',
      cameraViewMode: validCameraViewMode,
      restActivity: 'nap',
      sunCycleEnabled: validSkyTimeMode === 'cycle',
      skyTimeMode: validSkyTimeMode,
      hideTimerNumbers:
        typeof parsed.hideTimerNumbers === 'boolean' ? parsed.hideTimerNumbers : false,
      walkingVideoDefaultApplied: true,
      walkingStepBpm:
        typeof parsed.walkingStepBpm === 'number' && Number.isFinite(parsed.walkingStepBpm)
          ? Math.max(50, Math.min(90, Math.round(parsed.walkingStepBpm)))
          : 68,
      walkingStepPhase:
        typeof parsed.walkingStepPhase === 'number' && Number.isFinite(parsed.walkingStepPhase)
          ? Math.max(-0.5, Math.min(0.5, Math.round(parsed.walkingStepPhase * 100) / 100))
          : 0,
      walkingTrimStart:
        typeof parsed.walkingTrimStart === 'number' && Number.isFinite(parsed.walkingTrimStart)
          ? Math.max(0, Math.min(2.5, Math.round(parsed.walkingTrimStart * 20) / 20))
          : 0.3,
      walkingTrimEnd:
        typeof parsed.walkingTrimEnd === 'number' && Number.isFinite(parsed.walkingTrimEnd)
          ? Math.max(0, Math.min(2.5, Math.round(parsed.walkingTrimEnd * 20) / 20))
          : 0.3,
      completedCounts:
        parsed.completedCounts && typeof parsed.completedCounts === 'object'
          ? parsed.completedCounts
          : {},
      masterVolume: validMasterVolume,
      venueSoundPacks: mergedVenuePacks,
      notificationsEnabled: validNotificationsEnabled,
      wakeLockEnabled: validWakeLockEnabled,
      completionChimeEnabled: validCompletionChimeEnabled,
      backgroundTimerEnabled: validBackgroundTimerEnabled,
      notificationTheme: validNotificationTheme,
      backgroundAudioEnabled: validBackgroundAudioEnabled,
      openLastVenue: validOpenLastVenue,
      hapticsEnabled: validHapticsEnabled,
      uiSoundsEnabled: validUiSoundsEnabled,
      lastFocusStyle: savedLastFocusStyle,
      lastSittingVenue: savedLastSittingVenue,
    };
  } catch {
    return fallback;
  }
}

export default function App() {
  const initial = useMemo(() => loadPersistedState(), []);

  const [focusStyle, setFocusStyle] = useState<FocusStyle>(initial.focusStyle);
  const [sittingVenue, setSittingVenue] = useState<SittingVenue>(initial.sittingVenue);
  const [cameraViewMode, setCameraViewMode] = useState<CameraViewMode>(
    initial.cameraViewMode ?? 'third_person'
  );
  const [routeId, setRouteId] = useState<HorizonLandmarkType>(initial.routeId);
  const [weather, setWeather] = useState<WeatherMode>(initial.weather);
  const [autoWeatherLabel, setAutoWeatherLabel] = useState<string>('Berrak Çayırlar');

  // Pomodoro 3-mode durations & cycle: Odak (25 dk), Kısa Mola (5 dk), Uzun Mola (15 dk)
  const [pomodoroMode, setPomodoroMode] = useState<PomodoroMode>('focus');
  const [completedFocusInCycle, setCompletedFocusInCycle] = useState<number>(0);
  const [longBreakInterval, setLongBreakInterval] = useState<number>(
    initial.longBreakInterval ?? 4
  );
  const [workDurationSeconds, setWorkDurationSeconds] = useState<number>(initial.durationSeconds);
  const [shortBreakSeconds, setShortBreakSeconds] = useState<number>(initial.restDurationSeconds);
  const [longBreakSeconds, setLongBreakSeconds] = useState<number>(
    initial.longBreakDurationSeconds ?? 15 * 60
  );
  const [remainingSeconds, setRemainingSeconds] = useState<number>(initial.durationSeconds);
  // Discipline rule: seconds paused during Focus deduct live from upcoming Short Break
  const [focusPausedSeconds, setFocusPausedSeconds] = useState<number>(0);
  const [shortBreakSessionTotalSeconds, setShortBreakSessionTotalSeconds] = useState<number | null>(
    null
  );

  const [skyTimeMode, setSkyTimeMode] = useState<SkyTimeMode>(
    initial.skyTimeMode ?? (initial.sunCycleEnabled ? 'cycle' : 'fixed_day')
  );
  const sunCycleEnabled = skyTimeMode === 'cycle';
  const [realTimePeriodLabel, setRealTimePeriodLabel] = useState<string>(() => {
    const now = new Date();
    return getRealTimePeriodLabel(now.getHours() + now.getMinutes() / 60);
  });
  // Collapse sidebar by default on narrow mobile portrait screens (360px–430px) so the dervish is never covered
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true
  );
  const [status, setStatus] = useState<TimerStatus>('idle');
  const [completedCounts, setCompletedCounts] = useState<Record<string, number>>(
    initial.completedCounts
  );
  const [showArrivalCard, setShowArrivalCard] = useState<boolean>(false);
  const [startQuoteToast, setStartQuoteToast] = useState<{ id: number; quote: WisdomQuote } | null>(
    null
  );
  const [pauseQuoteToast, setPauseQuoteToast] = useState<{ id: number; quote: WisdomQuote } | null>(
    null
  );
  const [endQuote, setEndQuote] = useState<WisdomQuote | null>(null);

  // Per-venue Ready Sound Packs state (starts muted until Bismillah or user enables sound)
  const [masterSoundEnabled, setMasterSoundEnabled] = useState<boolean>(false);
  const [venueSoundPacks, setVenueSoundPacks] = useState<
    Record<VenueSoundPackId, Record<string, SoundChannelConfig>>
  >(() => initial.venueSoundPacks ?? createDefaultAllVenueSoundPacks());
  const lastNonZeroChannelVolRef = useRef<Record<string, number>>({});
  const lastNonZeroMasterVolRef = useRef<number>(
    initial.masterVolume && initial.masterVolume > 0 ? initial.masterVolume : DEFAULT_MASTER_VOLUME
  );

  // Unified editable "Günün Vazifeleri" & per-task torch store (localStorage: menzil_tasks_v1)
  const [tasksStore, setTasksStore] = useState<MenzilTasksStore>(() => loadMenzilTasksStore());
  const [justLitTorch, setJustLitTorch] = useState<{ taskId: string; index: number } | null>(null);
  const justLitTorchTimerRef = useRef<number | null>(null);

  const activeTask = useMemo<MenzilTaskItem | null>(() => {
    if (!tasksStore.activeTaskId || tasksStore.tasks.length === 0) return null;
    return tasksStore.tasks.find((t) => t.id === tasksStore.activeTaskId) ?? null;
  }, [tasksStore]);

  const intention = activeTask ? activeTask.name : '';

  const [completedSessionId, setCompletedSessionId] = useState<string | null>(null);
  const [completedSessionNote, setCompletedSessionNote] = useState<string>('');
  const [journalSessions, setJournalSessions] = useState<CompletedSessionRecord[]>(() =>
    loadJournalSessions()
  );
  const [favoriteQuotes, setFavoriteQuotes] = useState<FavoriteQuoteRecord[]>(() =>
    loadFavoriteQuotes()
  );
  const [intentionMeta, setIntentionMeta] = useState<IntentionMetaStore>(() =>
    loadIntentionMeta()
  );
  const [defterOpen, setDefterOpen] = useState<boolean>(false);

  // Persisted offline device & APK preferences
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(
    Boolean(initial.notificationsEnabled)
  );
  const [notificationHint, setNotificationHint] = useState<string | null>(null);
  const notificationHintTimerRef = useRef<number | null>(null);
  const [wakeLockEnabled, setWakeLockEnabled] = useState<boolean>(
    initial.wakeLockEnabled ?? true
  );
  const [completionChimeEnabled, setCompletionChimeEnabled] = useState<boolean>(
    initial.completionChimeEnabled ?? true
  );
  const [backgroundTimerEnabled, setBackgroundTimerEnabled] = useState<boolean>(
    initial.backgroundTimerEnabled ?? true
  );
  const [notificationTheme, setNotificationTheme] = useState<NotificationPanelTheme>(
    initial.notificationTheme ?? 'caravan'
  );
  const [backgroundAudioEnabled, setBackgroundAudioEnabled] = useState<boolean>(
    initial.backgroundAudioEnabled ?? false
  );
  const [openLastVenue, setOpenLastVenue] = useState<boolean>(
    initial.openLastVenue ?? false
  );
  const [hapticsEnabled, setHapticsEnabledState] = useState<boolean>(
    initial.hapticsEnabled ?? true
  );
  const [uiSoundsEnabled, setUiSoundsEnabledState] = useState<boolean>(
    initial.uiSoundsEnabled ?? true
  );
  const [masterMuted, setMasterMuted] = useState<boolean>(false);

  // Android back-button 2-second exit confirmation toast during active focus
  const [exitToastVisible, setExitToastVisible] = useState<boolean>(false);
  const lastBackPressRef = useRef<number>(0);
  const exitToastTimerRef = useRef<number | null>(null);
  const [orientationToastVisible, setOrientationToastVisible] = useState<boolean>(false);
  const orientationToastTimerRef = useRef<number | null>(null);
  const [showMobileOrientationToggle] = useState<boolean>(() => isMobileOrNativePlatform());

  const [zenMode, setZenMode] = useState<boolean>(false);
  const [zenHudVisible, setZenHudVisible] = useState<boolean>(false);
  const zenIdleTimerRef = useRef<number | null>(null);
  const zenExitHoveredRef = useRef<boolean>(false);
  const enteredFullscreenByZenRef = useRef<boolean>(false);
  const [hideTimerNumbers, setHideTimerNumbers] = useState<boolean>(
    Boolean(initial.hideTimerNumbers)
  );
  const [activePanel, setActivePanel] = useState<ActivePanelType>(null);
  const [controlsDimmed, setControlsDimmed] = useState<boolean>(false);
  const [masterVolume, setMasterVolume] = useState<number>(
    initial.masterVolume ?? DEFAULT_MASTER_VOLUME
  );
  const [walkingStepBpm, setWalkingStepBpm] = useState<number>(initial.walkingStepBpm ?? 68);
  const [walkingStepPhase, setWalkingStepPhase] = useState<number>(initial.walkingStepPhase ?? 0);
  const [walkingTrimStart, setWalkingTrimStart] = useState<number>(initial.walkingTrimStart ?? 0.3);
  const [walkingTrimEnd, setWalkingTrimEnd] = useState<number>(initial.walkingTrimEnd ?? 0.3);

  const audioRef = useRef<MenzilAudioEngine | null>(null);
  const walkingVideoRef = useRef<WalkingVideoHandle | null>(null);
  const userMutedRef = useRef<boolean>(false);
  const fadeTimeoutRef = useRef<number | null>(null);

  // Wall-clock Date.now() target timestamp (zero drift across mobile sleep / background tabs)
  const targetEndTimeRef = useRef<number | null>(null);
  const exactRemainingRef = useRef<number>(initial.durationSeconds);
  const completedHandledRef = useRef<boolean>(false);
  // Wall-clock Focus-pause tracker for live deduction from Kısa Mola
  const exactFocusPausedRef = useRef<number>(0);
  const pauseStartMsRef = useRef<number | null>(null);

  // Stable refs read inside countdown & lifecycle callbacks without resetting intervals
  const tasksStoreRef = useRef<MenzilTasksStore>(tasksStore);
  tasksStoreRef.current = tasksStore;
  const activeTaskRef = useRef<MenzilTaskItem | null>(activeTask);
  activeTaskRef.current = activeTask;
  const intentionRef = useRef<string>(intention);
  intentionRef.current = intention;
  const notificationsEnabledRef = useRef<boolean>(notificationsEnabled);
  notificationsEnabledRef.current = notificationsEnabled;
  const completionChimeEnabledRef = useRef<boolean>(completionChimeEnabled);
  completionChimeEnabledRef.current = completionChimeEnabled;
  const backgroundTimerEnabledRef = useRef<boolean>(backgroundTimerEnabled);
  backgroundTimerEnabledRef.current = backgroundTimerEnabled;
  const backgroundAudioEnabledRef = useRef<boolean>(backgroundAudioEnabled);
  backgroundAudioEnabledRef.current = backgroundAudioEnabled;
  const masterSoundEnabledRef = useRef<boolean>(masterSoundEnabled);
  masterSoundEnabledRef.current = masterSoundEnabled;
  const masterVolumeRef = useRef<number>(masterVolume);
  masterVolumeRef.current = masterVolume;
  const focusStyleRef = useRef<FocusStyle>(focusStyle);
  focusStyleRef.current = focusStyle;
  const statusRef = useRef<TimerStatus>(status);
  statusRef.current = status;
  const sittingVenueRef = useRef<SittingVenue>(sittingVenue);
  sittingVenueRef.current = sittingVenue;
  const completedFocusInCycleRef = useRef<number>(completedFocusInCycle);
  completedFocusInCycleRef.current = completedFocusInCycle;
  const longBreakIntervalRef = useRef<number>(longBreakInterval);
  longBreakIntervalRef.current = longBreakInterval;

  const resetFocusPauseDeduction = useCallback(() => {
    exactFocusPausedRef.current = 0;
    pauseStartMsRef.current = null;
    setFocusPausedSeconds(0);
    setShortBreakSessionTotalSeconds(null);
  }, []);

  // Continuous sub-millisecond wall-clock read directly by Canvas rAF loop (zero React re-renders!)
  const liveTimingRef = useRef<LiveTimerClock>({
    isRunning: false,
    totalSeconds: initial.durationSeconds,
    targetEndTimeMs: null,
    staticProgress: 0,
  });

  // Keep mobile screen awake ONLY while timer is actively running (releases cleanly on pause/idle/complete)
  useWakeLock(wakeLockEnabled && (status === 'running' || status === 'post_rest'));

  const currentRouteIndex = useMemo(() => {
    const idx = MENZIL_ROUTES.findIndex((r) => r.id === routeId);
    return idx >= 0 ? idx : 0;
  }, [routeId]);

  const currentRoute = MENZIL_ROUTES[currentRouteIndex];
  const nextRoute = MENZIL_ROUTES[(currentRouteIndex + 1) % MENZIL_ROUTES.length];
  const currentVenue = useMemo(
    () => SITTING_VENUE_OPTIONS.find((v) => v.id === sittingVenue) ?? SITTING_VENUE_OPTIONS[0],
    [sittingVenue]
  );

  const currentRouteLabelRef = useRef<string>(currentRoute.city);
  currentRouteLabelRef.current = currentRoute.city;
  const currentVenueLabelRef = useRef<string>(currentVenue.label);
  currentVenueLabelRef.current = currentVenue.label;

  const favoriteIdSet = useMemo(() => new Set(favoriteQuotes.map((f) => f.id)), [favoriteQuotes]);

  // Dervish rests peacefully when paused or during Kısa/Uzun Mola
  const isSleeping =
    status === 'paused' || (pomodoroMode !== 'focus' && status === 'running');
  const isSanctuaryScene = focusStyle === 'sitting';
  const effectiveCameraViewMode: CameraViewMode =
    isSanctuaryScene && (sittingVenue === 'agac_golgesi' || sittingVenue === 'col_inzivasi')
      ? 'third_person'
      : cameraViewMode;
  const activePose: ActiveRestPose = isSleeping ? 'nap' : 'reading';
  const isWalking = status === 'running' && focusStyle === 'walking' && pomodoroMode === 'focus';
  const isActivityRunning = status === 'running' && focusStyle === 'sitting';
  const isFocusRunning =
    status === 'running' && pomodoroMode === 'focus' && focusStyle === 'sitting';
  const isTimerPaused = status === 'paused';

  const effectiveShortBreakSeconds = Math.max(0, shortBreakSeconds - focusPausedSeconds);

  const activeModeDurationSeconds =
    pomodoroMode === 'focus'
      ? workDurationSeconds
      : pomodoroMode === 'short_break'
        ? shortBreakSessionTotalSeconds ?? shortBreakSeconds
        : longBreakSeconds;

  const suggestedBreakMode: 'short_break' | 'long_break' =
    completedFocusInCycle >= longBreakInterval ? 'long_break' : 'short_break';
  const suggestedBreakSeconds =
    suggestedBreakMode === 'long_break' ? longBreakSeconds : effectiveShortBreakSeconds;

  // Live wall-clock deduction: ONLY while paused during Focus, deduct every second from Kısa Mola
  useEffect(() => {
    if (status === 'paused' && pomodoroMode === 'focus') {
      pauseStartMsRef.current = Date.now() - exactFocusPausedRef.current * 1000;

      const syncPauseElapsed = () => {
        if (pauseStartMsRef.current === null) return;
        const elapsed = Math.max(0, (Date.now() - pauseStartMsRef.current) / 1000);
        exactFocusPausedRef.current = elapsed;
        const wholeSec = Math.floor(elapsed);
        setFocusPausedSeconds((prev) => (prev === wholeSec ? prev : wholeSec));
      };

      syncPauseElapsed();
      const id = window.setInterval(syncPauseElapsed, 200);
      const unsubscribeAppState = subscribeAppStateChange((isActive) => {
        if (isActive) {
          syncPauseElapsed();
        }
      });

      return () => {
        syncPauseElapsed();
        pauseStartMsRef.current = null;
        window.clearInterval(id);
        unsubscribeAppState();
      };
    }

    pauseStartMsRef.current = null;
    return undefined;
  }, [status, pomodoroMode]);

  // Initialize procedural Web Audio engine & unlock AudioContext on first user gesture (mobile-safe)
  useEffect(() => {
    const engine = new MenzilAudioEngine();
    audioRef.current = engine;

    const unlockOnce = () => {
      engine.unlock();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('touchstart', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };

    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('touchstart', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce);

    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('touchstart', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
      engine.dispose();
      audioRef.current = null;
    };
  }, []);

  // Verify persisted notification permission state on startup (Capacitor LocalNotifications or Web API)
  useEffect(() => {
    if (!initial.notificationsEnabled) return;
    let active = true;
    void getLocalNotificationPermission().then((perm) => {
      if (!active) return;
      if (perm !== 'granted') {
        setNotificationsEnabled(false);
      }
    });
    return () => {
      active = false;
    };
  }, [initial.notificationsEnabled]);

  // Smooth background audio fade/suspend when "Arka planda sesler sürsün" is OFF,
  // and smooth AudioContext resume + fade-in when returning to foreground.
  useEffect(() => {
    return subscribeAppStateChange((isActive) => {
      if (!isActive) {
        if (!backgroundAudioEnabledRef.current) {
          audioRef.current?.suspendForBackground();
          if (focusStyleRef.current === 'walking') {
            walkingVideoRef.current?.pauseAll();
          }
        }
        return;
      }

      audioRef.current?.resumeFromBackground();
      if (
        focusStyleRef.current === 'walking' &&
        statusRef.current === 'running' &&
        masterSoundEnabledRef.current &&
        masterVolumeRef.current > 0.001
      ) {
        walkingVideoRef.current?.syncAudioNow(true, masterVolumeRef.current);
      }
    });
  }, []);

  // Active venue sound pack id: ONLY this venue's channels run & appear in Atmosfer
  const isWalkingVideoScene = focusStyle === 'walking';
  const activeSoundPackId: VenueSoundPackId = isWalkingVideoScene ? 'walking' : sittingVenue;

  // Soft 620ms GPU dissolve veil when crossing between Canvas scenes and HD Walking Video
  const [sceneDissolveKey, setSceneDissolveKey] = useState<number>(0);
  const prevWalkingSceneRef = useRef<boolean>(isWalkingVideoScene);
  useEffect(() => {
    if (prevWalkingSceneRef.current === isWalkingVideoScene) return undefined;
    prevWalkingSceneRef.current = isWalkingVideoScene;
    setSceneDissolveKey((k) => k + 1);
    const id = window.setTimeout(() => {
      setSceneDissolveKey(0);
    }, 660);
    return () => window.clearTimeout(id);
  }, [isWalkingVideoScene]);

  useEffect(() => {
    audioRef.current?.updateMixerState({
      venue: activeSoundPackId,
      masterEnabled: masterSoundEnabled,
      masterVolume,
      venuePacks: venueSoundPacks,
    });
    syncAudioReactivityTargets({
      venue: activeSoundPackId,
      venuePacks: venueSoundPacks,
      masterEnabled: masterSoundEnabled,
      masterVolume,
    });
  }, [activeSoundPackId, masterSoundEnabled, masterVolume, venueSoundPacks]);

  // Sync active pose, focus & pause state for subtle cues, intermittent desert ney, and Dergâh distant rhythm
  useEffect(() => {
    audioRef.current?.setSceneActivity(
      isActivityRunning,
      activePose,
      isFocusRunning,
      isTimerPaused
    );
  }, [isActivityRunning, activePose, isFocusRunning, isTimerPaused]);

  // Sync Focus <-> Break (Odak <-> Mola) organic reaction target (never overwrites user sliders or localStorage)
  useEffect(() => {
    syncRelaxModeState({ pomodoroMode, status });
  }, [pomodoroMode, status]);

  // Share the active Web Audio context & sync Haptics / Dry Micro-UI Sound preferences
  useEffect(() => {
    bindUiSoundAudioContextProvider(() => audioRef.current?.getAudioContext() ?? null);
    return () => {
      bindUiSoundAudioContextProvider(null);
    };
  }, []);

  useEffect(() => {
    setHapticsEnabled(hapticsEnabled);
  }, [hapticsEnabled]);

  useEffect(() => {
    setUiSoundsEnabled(uiSoundsEnabled);
  }, [uiSoundsEnabled]);

  useEffect(() => {
    setUiSoundsMasterAudible(!masterMuted && masterVolume > 0.001, masterVolume);
  }, [masterMuted, masterVolume]);

  // Persist user preferences locally in `menzil_prefs_v1` (100% offline, cloud-free).
  // Default opening remains Dergâh unless "Son seçilen mekânla aç" is enabled.
  useEffect(() => {
    try {
      const data: PersistedMenzilState = {
        routeId,
        weather,
        durationSeconds: workDurationSeconds,
        restDurationSeconds: shortBreakSeconds,
        longBreakDurationSeconds: longBreakSeconds,
        longBreakInterval,
        focusStyle: openLastVenue ? focusStyle : 'sitting',
        sittingVenue: openLastVenue ? sittingVenue : 'dergah_hucresi',
        sittingFocusPose: 'reading',
        cameraViewMode,
        restActivity: 'nap',
        sunCycleEnabled,
        skyTimeMode,
        hideTimerNumbers,
        walkingVideoDefaultApplied: true,
        walkingStepBpm,
        walkingStepPhase,
        walkingTrimStart,
        walkingTrimEnd,
        completedCounts,
        masterVolume,
        venueSoundPacks,
        notificationsEnabled,
        wakeLockEnabled,
        completionChimeEnabled,
        backgroundTimerEnabled,
        notificationTheme,
        backgroundAudioEnabled,
        openLastVenue,
        hapticsEnabled,
        uiSoundsEnabled,
        lastFocusStyle: focusStyle,
        lastSittingVenue: sittingVenue,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore storage restrictions gracefully
    }
  }, [
    routeId,
    weather,
    workDurationSeconds,
    shortBreakSeconds,
    longBreakSeconds,
    longBreakInterval,
    focusStyle,
    sittingVenue,
    cameraViewMode,
    sunCycleEnabled,
    skyTimeMode,
    hideTimerNumbers,
    walkingStepBpm,
    walkingStepPhase,
    walkingTrimStart,
    walkingTrimEnd,
    completedCounts,
    masterVolume,
    venueSoundPacks,
    notificationsEnabled,
    wakeLockEnabled,
    completionChimeEnabled,
    backgroundTimerEnabled,
    notificationTheme,
    backgroundAudioEnabled,
    openLastVenue,
    hapticsEnabled,
    uiSoundsEnabled,
  ]);

  // Unified drift-free Date.now() wall-clock countdown for Odak, Kısa Mola, and Uzun Mola.
  // Re-syncs immediately on visibilitychange & window focus so screen sleep / background tabs never drift.
  useEffect(() => {
    const modeStaticProgress =
      status === 'completed'
        ? 1
        : activeModeDurationSeconds > 0
          ? Math.max(
              0,
              Math.min(
                1,
                (activeModeDurationSeconds - exactRemainingRef.current) / activeModeDurationSeconds
              )
            )
          : 0;

    if (status === 'running') {
      completedHandledRef.current = false;
      const targetEndMs = Date.now() + exactRemainingRef.current * 1000;
      targetEndTimeRef.current = targetEndMs;
      liveTimingRef.current = {
        isRunning: true,
        totalSeconds: activeModeDurationSeconds,
        targetEndTimeMs: targetEndMs,
        staticProgress: modeStaticProgress,
      };

      // Schedule ONE offline local notification for targetEndMs (Capacitor APK)
      // strictly when the timer is allowed to continue in background
      if (notificationsEnabledRef.current && backgroundTimerEnabledRef.current) {
        const trimmedIntent = intentionRef.current.trim();
        const venueLabel =
          focusStyle === 'sitting'
            ? currentVenueLabelRef.current
            : currentRouteLabelRef.current;
        if (pomodoroMode === 'focus') {
          void scheduleSessionEndNotification(
            targetEndMs,
            'Tefekkür vakti tamamlandı — İnziva',
            trimmedIntent ? `${trimmedIntent} · ${venueLabel}` : `${venueLabel} seansın tamamlandı.`
          );
        } else {
          void scheduleSessionEndNotification(
            targetEndMs,
            pomodoroMode === 'long_break' ? 'Uzun mola tamamlandı — İnziva' : 'Mola tamamlandı — İnziva',
            'Yeni bir odak seansına hazırsın.'
          );
        }
      }

      const checkClock = () => {
        if (targetEndTimeRef.current === null) return;
        const leftMs = Math.max(0, targetEndTimeRef.current - Date.now());
        if (leftMs <= 0) {
          targetEndTimeRef.current = null;
          void cancelSessionEndNotification();

          if (pomodoroMode === 'focus') {
            exactRemainingRef.current = 0;
            liveTimingRef.current = {
              isRunning: false,
              totalSeconds: activeModeDurationSeconds,
              targetEndTimeMs: null,
              staticProgress: 1,
            };
            setRemainingSeconds(0);
            setStatus('completed');
            setControlsDimmed(false);
            setZenMode(false);
            setActivePanel(null);
            setDefterOpen(false);
            setStartQuoteToast(null);
            setPauseQuoteToast(null);
            setShowArrivalCard(true);

            if (!completedHandledRef.current) {
              completedHandledRef.current = true;
              const interval = longBreakIntervalRef.current;
              const nextCycleCount =
                completedFocusInCycleRef.current >= interval
                  ? 1
                  : completedFocusInCycleRef.current + 1;
              setCompletedFocusInCycle(nextCycleCount);

              setEndQuote(drawNextEndQuote());
              if (completionChimeEnabledRef.current) {
                audioRef.current?.playCompletionChime(false);
              }
              hapticFlame();
              playTorchIgnite();
              if (focusStyle === 'walking') {
                audioRef.current?.playArrivalNey();
                setCompletedCounts((prev) => ({
                  ...prev,
                  [routeId]: (prev[routeId] || 0) + 1,
                }));
              }

              // Record completed session in Menzil Defteri (offline localStorage) & light next torch
              const now = Date.now();
              const currentActiveTask = activeTaskRef.current;
              const trimmedIntention = currentActiveTask
                ? currentActiveTask.name.trim()
                : '';
              const savedIntention = trimmedIntention || 'Serbest';
              const venueOrRouteLabel =
                focusStyle === 'sitting'
                  ? currentVenueLabelRef.current
                  : currentRouteLabelRef.current;
              const sessionId = `sefer_${now}_${Math.random().toString(36).slice(2, 7)}`;
              const newRecord: CompletedSessionRecord = {
                id: sessionId,
                completedAt: now,
                dateKey: toLocalDateKey(now),
                workDurationSec: workDurationSeconds,
                usedBreakSec: 0,
                focusStyle,
                venueOrRouteId: focusStyle === 'sitting' ? sittingVenueRef.current : routeId,
                venueOrRouteLabel,
                intention: savedIntention,
                note: '',
              };
              setCompletedSessionId(sessionId);
              setCompletedSessionNote('');

              if (currentActiveTask) {
                const targetTaskId = currentActiveTask.id;
                const todayKey = toLocalDateKey(now);
                const sameDay = tasksStoreRef.current.dateKey === todayKey;
                const litIndex = sameDay ? Math.min(98, currentActiveTask.completedToday) : 0;
                setTasksStore((prev) => {
                  const { store: fresh } = ensureFreshDayTasksStore(prev, now);
                  const nextTasks = fresh.tasks.map((t) => {
                    if (t.id !== targetTaskId) return t;
                    const nextCompleted = Math.min(99, t.completedToday + 1);
                    return { ...t, completedToday: nextCompleted };
                  });
                  const nextStore: MenzilTasksStore = {
                    ...fresh,
                    tasks: nextTasks,
                  };
                  saveMenzilTasksStore(nextStore);
                  return nextStore;
                });
                setJustLitTorch({ taskId: targetTaskId, index: litIndex });
                if (justLitTorchTimerRef.current !== null) {
                  window.clearTimeout(justLitTorchTimerRef.current);
                }
                justLitTorchTimerRef.current = window.setTimeout(() => {
                  justLitTorchTimerRef.current = null;
                  setJustLitTorch(null);
                }, 2400);
              }

              setJournalSessions((prev) => {
                const next = [newRecord, ...prev];
                saveJournalSessions(next);
                return next;
              });

              if (notificationsEnabledRef.current) {
                const body = currentActiveTask
                  ? `${savedIntention} — ${venueOrRouteLabel}`
                  : nextCycleCount >= interval
                    ? `Serbest (${venueOrRouteLabel}) · ${interval}. odak tamamlandı, uzun molaya geçebilirsin.`
                    : `Serbest — ${venueOrRouteLabel}`;
                void showImmediateFallbackNotification('Tefekkür vakti tamamlandı — İnziva', body);
              }
            }
          } else {
            // Kısa Mola or Uzun Mola finished -> restore full Short Break duration & return to Odak (idle)
            const finishedLongBreak = pomodoroMode === 'long_break';
            exactFocusPausedRef.current = 0;
            pauseStartMsRef.current = null;
            setFocusPausedSeconds(0);
            setShortBreakSessionTotalSeconds(null);
            exactRemainingRef.current = workDurationSeconds;
            liveTimingRef.current = {
              isRunning: false,
              totalSeconds: workDurationSeconds,
              targetEndTimeMs: null,
              staticProgress: 0,
            };
            if (finishedLongBreak) {
              setCompletedFocusInCycle(0);
            }
            setPomodoroMode('focus');
            setRemainingSeconds(workDurationSeconds);
            setStatus('idle');
            setControlsDimmed(false);
            setZenMode(false);

            if (!completedHandledRef.current) {
              completedHandledRef.current = true;
              if (completionChimeEnabledRef.current) {
                audioRef.current?.playCompletionChime(true);
              }
              hapticSoft();
              if (notificationsEnabledRef.current) {
                void showImmediateFallbackNotification(
                  finishedLongBreak ? 'Uzun mola tamamlandı — İnziva' : 'Mola tamamlandı — İnziva',
                  'Yeni bir odak seansına hazırsın.'
                );
              }
            }
          }
          return;
        }

        // Keep exact remaining seconds in a ref without triggering per-second React re-renders
        // across App/HUD/TopBar. TimerSidebar & SteppeCanvas read liveTimingRef directly.
        exactRemainingRef.current = leftMs / 1000;
      };

      checkClock();
      const id = window.setInterval(checkClock, 150);
      const handleWindowFocus = () => {
        if (backgroundTimerEnabledRef.current) {
          checkClock();
        }
      };
      window.addEventListener('focus', handleWindowFocus);
      const unsubscribeAppState = subscribeAppStateChange((isActive) => {
        if (!isActive) {
          // Toggle OFF: auto-pause cleanly at the exact second when leaving app or locking screen
          if (!backgroundTimerEnabledRef.current) {
            if (targetEndTimeRef.current !== null) {
              const leftSec = Math.max(0, (targetEndTimeRef.current - Date.now()) / 1000);
              exactRemainingRef.current = leftSec;
              setRemainingSeconds(Math.ceil(leftSec));
              targetEndTimeRef.current = null;
              const frozenProgress =
                activeModeDurationSeconds > 0
                  ? Math.max(
                      0,
                      Math.min(1, (activeModeDurationSeconds - leftSec) / activeModeDurationSeconds)
                    )
                  : 0;
              liveTimingRef.current = {
                isRunning: false,
                totalSeconds: activeModeDurationSeconds,
                targetEndTimeMs: null,
                staticProgress: frozenProgress,
              };
            }
            walkingVideoRef.current?.pauseAll();
            void cancelSessionEndNotification();
            setStatus('paused');
            setControlsDimmed(false);
          }
          return;
        }

        // Toggle ON: compute real wall-clock delta on foreground resume & smoothly complete if elapsed
        checkClock();
        if (targetEndTimeRef.current !== null) {
          setRemainingSeconds(Math.ceil(exactRemainingRef.current));
        }
      });
      return () => {
        window.clearInterval(id);
        window.removeEventListener('focus', handleWindowFocus);
        unsubscribeAppState();
        void cancelSessionEndNotification();
      };
    }

    // Freeze Canvas progress & ensure no stale scheduled notifications remain
    void cancelSessionEndNotification();
    liveTimingRef.current = {
      isRunning: false,
      totalSeconds: activeModeDurationSeconds,
      targetEndTimeMs: null,
      staticProgress: modeStaticProgress,
    };
    targetEndTimeRef.current = null;
    return undefined;
  }, [status, pomodoroMode, activeModeDurationSeconds, workDurationSeconds, focusStyle, routeId]);

  // Android live notification panel sync (Kervan / Mum) — strictly discrete transitions, zero per-second re-renders
  const nativeNotifActiveRef = useRef<boolean>(false);

  useEffect(() => {
    const isRunningOrPaused = status === 'running' || status === 'paused';
    const shouldShow =
      isRunningOrPaused && backgroundTimerEnabled && notificationTheme !== 'off';

    if (!shouldShow) {
      if (nativeNotifActiveRef.current) {
        nativeNotifActiveRef.current = false;
        void stopNativeTimer();
      }
      return undefined;
    }

    const totalMs = Math.max(1000, Math.round(activeModeDurationSeconds * 1000));
    const liveRemainingMs =
      status === 'running' && targetEndTimeRef.current !== null
        ? Math.max(0, Math.round(targetEndTimeRef.current - Date.now()))
        : Math.max(0, Math.round(exactRemainingRef.current * 1000));
    const endTimestamp =
      status === 'running'
        ? targetEndTimeRef.current ?? Date.now() + liveRemainingMs
        : 0;
    const mode: 'focus' | 'break' = pomodoroMode === 'focus' ? 'focus' : 'break';
    const venueLabel =
      focusStyle === 'sitting'
        ? currentVenueLabelRef.current
        : currentRouteLabelRef.current;
    const trimmedTask = activeTask?.name?.trim() ?? '';
    const label =
      mode === 'focus'
        ? trimmedTask
          ? `${trimmedTask} · ${venueLabel}`
          : venueLabel
        : pomodoroMode === 'long_break'
          ? 'Uzun Mola'
          : 'Kısa Mola';

    const payload = {
      active: true,
      paused: status === 'paused',
      mode,
      theme: notificationTheme,
      endTimestamp,
      totalMs,
      remainingMs: liveRemainingMs,
      label,
    };

    const wasActive = nativeNotifActiveRef.current;
    nativeNotifActiveRef.current = true;
    let cancelled = false;

    if (!wasActive && status === 'running') {
      void requestNotifPermission().finally(() => {
        if (!cancelled) {
          void syncNativeTimer(payload);
        }
      });
    } else {
      void syncNativeTimer(payload);
    }

    return () => {
      cancelled = true;
    };
  }, [
    status,
    pomodoroMode,
    backgroundTimerEnabled,
    notificationTheme,
    activeModeDurationSeconds,
    activeTask?.name,
    focusStyle,
    sittingVenue,
    routeId,
  ]);

  useEffect(() => {
    return () => {
      if (nativeNotifActiveRef.current) {
        nativeNotifActiveRef.current = false;
        void stopNativeTimer();
      }
    };
  }, []);

  // 5-second auto-fade timer during active focus
  const scheduleFade = useCallback(() => {
    if (fadeTimeoutRef.current !== null) {
      window.clearTimeout(fadeTimeoutRef.current);
      fadeTimeoutRef.current = null;
    }
    if (status === 'running' && activePanel === null && !zenMode) {
      fadeTimeoutRef.current = window.setTimeout(() => {
        setControlsDimmed(true);
      }, AUTO_FADE_MS);
    } else {
      setControlsDimmed(false);
    }
  }, [status, activePanel, zenMode]);

  useEffect(() => {
    scheduleFade();
    return () => {
      if (fadeTimeoutRef.current !== null) {
        window.clearTimeout(fadeTimeoutRef.current);
      }
    };
  }, [scheduleFade]);

  const handleUserActivity = useCallback(() => {
    if (controlsDimmed) {
      setControlsDimmed(false);
    }
    scheduleFade();
  }, [controlsDimmed, scheduleFade]);

  useEffect(() => {
    if (status !== 'running') return;
    const wake = () => handleUserActivity();
    window.addEventListener('pointermove', wake, { passive: true });
    window.addEventListener('pointerdown', wake, { passive: true });
    window.addEventListener('keydown', wake);
    return () => {
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [status, handleUserActivity]);

  // Per-venue Ready Sound Packs & hard-mute audio handlers
  const handleToggleMasterSound = useCallback(() => {
    audioRef.current?.unlock();
    const currentlyActive = masterSoundEnabled && masterVolume > 0.001;
    const nextMaster = !currentlyActive;
    const nextVol =
      nextMaster && masterVolume <= 0.001
        ? lastNonZeroMasterVolRef.current || DEFAULT_MASTER_VOLUME
        : masterVolume;
    if (nextMaster && masterVolume <= 0.001) {
      setMasterVolume(nextVol);
    }
    userMutedRef.current = !nextMaster;
    setMasterMuted(!nextMaster);
    setUiSoundsMasterAudible(nextMaster && nextVol > 0.001, nextVol);
    hapticTick();
    if (nextMaster) {
      playWoodTap(0.85);
    }
    walkingVideoRef.current?.syncAudioNow(nextMaster, nextVol);
    setMasterSoundEnabled(nextMaster);
  }, [masterSoundEnabled, masterVolume]);

  const handleChangeMasterVolume = useCallback((nextVol: number) => {
    audioRef.current?.unlock();
    const clamped = Math.max(0, Math.min(1, nextVol));
    if (clamped > 0.001) {
      lastNonZeroMasterVolRef.current = clamped;
    }
    setMasterVolume(clamped);
    const active = clamped > 0.001;
    userMutedRef.current = !active;
    setMasterMuted(!active);
    walkingVideoRef.current?.syncAudioNow(active, clamped);
    setMasterSoundEnabled(active);
  }, []);

  const handleToggleVenueChannel = useCallback(
    (packId: VenueSoundPackId, channelId: VenueSoundChannelId) => {
      audioRef.current?.unlock();
      hapticTick();
      const chMeta = VENUE_SOUND_PACKS[packId].channels.find((c) => c.id === channelId);
      const fallbackVol = chMeta?.defaultVolume ?? 0.35;
      const current = venueSoundPacks[packId]?.[channelId] ?? {
        enabled: true,
        volume: fallbackVol,
      };
      const isCurrentlyActive = current.enabled && current.volume > 0.001;

      if (isCurrentlyActive) {
        // Hard mute this channel immediately and remember its non-zero level for toggle-back
        lastNonZeroChannelVolRef.current[channelId] = current.volume;
        setVenueSoundPacks((prev) => {
          const pack = prev[packId] ?? createDefaultPackChannels(packId);
          return {
            ...prev,
            [packId]: {
              ...pack,
              [channelId]: {
                enabled: false,
                volume: 0,
              },
            },
          };
        });
        return;
      }

      const restoredVol = lastNonZeroChannelVolRef.current[channelId] ?? fallbackVol;
      const nextMasterVol =
        masterVolume <= 0.001
          ? lastNonZeroMasterVolRef.current || DEFAULT_MASTER_VOLUME
          : masterVolume;
      userMutedRef.current = false;
      setMasterMuted(false);
      setMasterSoundEnabled(true);
      if (masterVolume <= 0.001) {
        setMasterVolume(nextMasterVol);
      }
      walkingVideoRef.current?.syncAudioNow(true, nextMasterVol);
      setVenueSoundPacks((prev) => {
        const pack = prev[packId] ?? createDefaultPackChannels(packId);
        return {
          ...prev,
          [packId]: {
            ...pack,
            [channelId]: {
              enabled: true,
              volume: restoredVol > 0.001 ? restoredVol : fallbackVol,
            },
          },
        };
      });
    },
    [venueSoundPacks, masterVolume]
  );

  const handleChangeVenueChannelVolume = useCallback(
    (packId: VenueSoundPackId, channelId: VenueSoundChannelId, volume: number) => {
      audioRef.current?.unlock();
      const clamped = Math.max(0, Math.min(1, volume));
      const isAudible = clamped > 0.001;

      if (isAudible) {
        lastNonZeroChannelVolRef.current[channelId] = clamped;
        const nextMasterVol =
          masterVolume <= 0.001
            ? lastNonZeroMasterVolRef.current || DEFAULT_MASTER_VOLUME
            : masterVolume;
        userMutedRef.current = false;
        setMasterMuted(false);
        setMasterSoundEnabled(true);
        if (masterVolume <= 0.001) {
          setMasterVolume(nextMasterVol);
        }
        walkingVideoRef.current?.syncAudioNow(true, nextMasterVol);
      }

      setVenueSoundPacks((prev) => {
        const pack = prev[packId] ?? createDefaultPackChannels(packId);
        return {
          ...prev,
          [packId]: {
            ...pack,
            [channelId]: {
              enabled: isAudible,
              volume: isAudible ? clamped : 0,
            },
          },
        };
      });
    },
    [masterVolume]
  );

  const handleResetVenueSoundPack = useCallback((packId: VenueSoundPackId) => {
    audioRef.current?.unlock();
    const defaults = createDefaultPackChannels(packId);
    for (const ch of VENUE_SOUND_PACKS[packId].channels) {
      lastNonZeroChannelVolRef.current[ch.id] = ch.defaultVolume;
    }
    setVenueSoundPacks((prev) => ({
      ...prev,
      [packId]: defaults,
    }));
  }, []);

  // Automatic local midnight rollover: keeps task definitions/targets, resets ONLY completedToday to 0
  useEffect(() => {
    const checkDateRollover = () => {
      setTasksStore((prev) => {
        const { store: fresh, rolledOver } = ensureFreshDayTasksStore(prev, Date.now());
        if (!rolledOver) return prev;
        saveMenzilTasksStore(fresh);
        return fresh;
      });
    };

    const intervalId = window.setInterval(checkDateRollover, 30000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkDateRollover();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const unsubscribeApp = subscribeAppStateChange((isActive) => {
      if (isActive) checkDateRollover();
    });

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubscribeApp();
      if (justLitTorchTimerRef.current !== null) {
        window.clearTimeout(justLitTorchTimerRef.current);
      }
    };
  }, []);

  // Unified editable "Günün Vazifeleri" CRUD handlers (persisted to menzil_tasks_v1)
  const handleAddTask = useCallback((rawName: string, rawTargetTorches: number) => {
    const name = sanitizeTaskName(rawName);
    if (!name) return;
    hapticTick();
    playWoodTap();
    const targetTorches = clampTargetTorches(rawTargetTorches);
    const now = Date.now();
    const item: MenzilTaskItem = {
      id: `vazife_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      targetTorches,
      completedToday: 0,
      createdAt: now,
    };
    setTasksStore((prev) => {
      const { store: fresh } = ensureFreshDayTasksStore(prev, now);
      const next: MenzilTasksStore = {
        ...fresh,
        activeTaskId: item.id,
        tasks: [...fresh.tasks, item],
      };
      saveMenzilTasksStore(next);
      return next;
    });
  }, []);

  const handleUpdateTask = useCallback(
    (id: string, rawName: string, rawTargetTorches: number) => {
      const name = sanitizeTaskName(rawName);
      if (!name) return;
      hapticTick();
      playWoodTap(0.9);
      const targetTorches = clampTargetTorches(rawTargetTorches);
      setTasksStore((prev) => {
        const { store: fresh } = ensureFreshDayTasksStore(prev, Date.now());
        const next: MenzilTasksStore = {
          ...fresh,
          tasks: fresh.tasks.map((t) =>
            t.id === id ? { ...t, name, targetTorches } : t
          ),
        };
        saveMenzilTasksStore(next);
        return next;
      });
    },
    []
  );

  const handleSelectTask = useCallback((id: string) => {
    hapticTick();
    playWoodTap();
    setTasksStore((prev) => {
      const { store: fresh } = ensureFreshDayTasksStore(prev, Date.now());
      if (!fresh.tasks.some((t) => t.id === id)) return fresh;
      // Tapping an already-selected task deselects it silently into Serbest mode
      const nextActiveId = fresh.activeTaskId === id ? null : id;
      const next: MenzilTasksStore = {
        ...fresh,
        activeTaskId: nextActiveId,
      };
      saveMenzilTasksStore(next);
      return next;
    });
  }, []);

  const handleDeleteTask = useCallback((id: string) => {
    hapticTick();
    playWoodTap(0.85);
    setTasksStore((prev) => {
      const { store: fresh } = ensureFreshDayTasksStore(prev, Date.now());
      const nextTasks = fresh.tasks.filter((t) => t.id !== id);
      const nextActiveId =
        fresh.activeTaskId === null
          ? null
          : fresh.activeTaskId === id
            ? nextTasks[0]?.id ?? null
            : nextTasks.some((t) => t.id === fresh.activeTaskId)
              ? fresh.activeTaskId
              : null;
      const next: MenzilTasksStore = {
        ...fresh,
        activeTaskId: nextActiveId,
        tasks: nextTasks,
      };
      saveMenzilTasksStore(next);
      return next;
    });
  }, []);

  // Direct top-bar scene switcher (Ağaç Gölgesi · Dergâh · Mağara · Yürüyüş)
  // Immediately tears down 100% of the previous venue's audio nodes & timers to prevent any sound leak.
  const handleSelectScene = useCallback(
    (nextScene: SceneSelectionId) => {
      if (nextScene === 'walking') {
        if (focusStyle === 'walking') return;
        hapticTick();
        playWoodTap();
        // Unlock audio context synchronously on tap & tear down sanctuary channels before mounting walking scene
        audioRef.current?.unlock();
        audioRef.current?.setActiveVenue('walking');
        setFocusStyle('walking');
        setControlsDimmed(false);
        return;
      }

      if (focusStyle === 'sitting' && sittingVenueRef.current === nextScene) return;
      hapticTick();
      playWoodTap();

      // Leaving walking scene: pause videos & walking audio immediately before unmounting
      if (focusStyle === 'walking') {
        walkingVideoRef.current?.pauseAll();
      }
      audioRef.current?.unlock();
      audioRef.current?.setActiveVenue(nextScene);
      setFocusStyle('sitting');
      setSittingVenue(nextScene);
      setControlsDimmed(false);
    },
    [focusStyle]
  );

  const handleSelectTimeSlot = useCallback(
    (slot: AtmosphereTimeSlot) => {
      hapticTick();
      playWoodTap(0.85);
      const nextTime: SkyTimeMode =
        slot === 'night' ? 'night' : slot === 'sunset' ? 'sunset' : 'fixed_day';
      setSkyTimeMode(nextTime);
      if (slot !== 'night' && weather === 'gece') {
        setWeather('acik');
      }
      setControlsDimmed(false);
    },
    [weather]
  );

  const handleSelectWeather = useCallback(
    (nextWeather: WeatherMode) => {
      hapticTick();
      playWoodTap(0.85);
      setWeather(nextWeather);
      if (nextWeather === 'gece') {
        setSkyTimeMode('night');
      } else if (weather === 'gece') {
        setSkyTimeMode('fixed_day');
      }
      setControlsDimmed(false);
    },
    [weather]
  );

  // Sefer Defteri note, Hikmet Defteri bookmark & JSON backup handlers
  const handleChangeSessionNote = useCallback(
    (note: string) => {
      setCompletedSessionNote(note);
      if (completedSessionId) {
        setJournalSessions((prev) => {
          const next = prev.map((s) => (s.id === completedSessionId ? { ...s, note } : s));
          saveJournalSessions(next);
          return next;
        });
      }
      const key = normalizeIntentionKey(intention || 'Serbest');
      if (key) {
        setIntentionMeta((prev) => {
          const nextMap = { ...prev.lastNoteByIntention };
          const trimmed = note.trim();
          if (trimmed) {
            nextMap[key] = trimmed;
          } else {
            delete nextMap[key];
          }
          const nextMeta: IntentionMetaStore = {
            ...prev,
            lastNoteByIntention: nextMap,
          };
          saveIntentionMeta(nextMeta);
          return nextMeta;
        });
      }
    },
    [completedSessionId, intention]
  );

  const handleToggleFavoriteQuote = useCallback(
    (quote: WisdomQuote, category: QuoteCategory) => {
      hapticTick();
      playWoodTap();
      const id = makeQuoteFavoriteId(quote.text, quote.source);
      setFavoriteQuotes((prev) => {
        const exists = prev.some((item) => item.id === id);
        const next = exists
          ? prev.filter((item) => item.id !== id)
          : [
              {
                id,
                text: quote.text,
                source: quote.source,
                category,
                savedAt: Date.now(),
              },
              ...prev,
            ];
        saveFavoriteQuotes(next);
        return next;
      });
    },
    []
  );

  const handleRemoveFavorite = useCallback((id: string) => {
    hapticTick();
    playWoodTap(0.85);
    setFavoriteQuotes((prev) => {
      const next = prev.filter((item) => item.id !== id);
      saveFavoriteQuotes(next);
      return next;
    });
  }, []);

  const handleImportBackup = useCallback((payload: JournalBackupPayload) => {
    setJournalSessions((prev) => {
      const map = new Map<string, CompletedSessionRecord>();
      for (const s of prev) map.set(s.id, s);
      for (const s of payload.sessions) map.set(s.id, s);
      const merged = Array.from(map.values()).sort((a, b) => b.completedAt - a.completedAt);
      saveJournalSessions(merged);
      return merged;
    });

    setFavoriteQuotes((prev) => {
      const map = new Map<string, FavoriteQuoteRecord>();
      for (const f of prev) map.set(f.id, f);
      for (const f of payload.favorites) map.set(f.id, f);
      const merged = Array.from(map.values()).sort((a, b) => b.savedAt - a.savedAt);
      saveFavoriteQuotes(merged);
      return merged;
    });

    setIntentionMeta((prev) => {
      const seen = new Set<string>();
      const mergedRecent: string[] = [];
      for (const item of [...payload.intentionMeta.recentIntentions, ...prev.recentIntentions]) {
        const clean = item.trim();
        const key = normalizeIntentionKey(clean);
        if (clean && key && !seen.has(key)) {
          seen.add(key);
          mergedRecent.push(clean);
          if (mergedRecent.length >= 5) break;
        }
      }
      const mergedMeta: IntentionMetaStore = {
        recentIntentions: mergedRecent,
        lastNoteByIntention: {
          ...prev.lastNoteByIntention,
          ...payload.intentionMeta.lastNoteByIntention,
        },
      };
      saveIntentionMeta(mergedMeta);
      return mergedMeta;
    });

    if (payload.tasksStore) {
      const { store: importedFresh } = ensureFreshDayTasksStore(payload.tasksStore, Date.now());
      saveMenzilTasksStore(importedFresh);
      setTasksStore(importedFresh);
    }
  }, []);

  // Pomodoro mode switcher & direct click-to-edit duration customizers (1–180 dk)
  const handleSelectPomodoroMode = useCallback(
    (nextMode: PomodoroMode) => {
      walkingVideoRef.current?.pauseAll();
      let nextDuration: number;
      if (nextMode === 'focus') {
        if (pomodoroMode === 'short_break') {
          resetFocusPauseDeduction();
        } else {
          setShortBreakSessionTotalSeconds(null);
        }
        nextDuration = workDurationSeconds;
      } else if (nextMode === 'short_break') {
        const deductedShortBreak = Math.max(
          0,
          shortBreakSeconds - Math.floor(exactFocusPausedRef.current)
        );
        nextDuration = deductedShortBreak;
        setShortBreakSessionTotalSeconds(
          exactFocusPausedRef.current > 0 ? deductedShortBreak : null
        );
      } else {
        setShortBreakSessionTotalSeconds(null);
        nextDuration = longBreakSeconds;
      }

      exactRemainingRef.current = nextDuration;
      liveTimingRef.current = {
        isRunning: false,
        totalSeconds: nextDuration,
        targetEndTimeMs: null,
        staticProgress: 0,
      };
      setPomodoroMode(nextMode);
      setRemainingSeconds(nextDuration);
      setStatus('idle');
      setShowArrivalCard(false);
      setControlsDimmed(false);
    },
    [pomodoroMode, workDurationSeconds, shortBreakSeconds, longBreakSeconds, resetFocusPauseDeduction]
  );

  const handleChangeFocusMinutes = useCallback(
    (minutes: number) => {
      const clampedMin = Math.max(1, Math.min(180, Math.round(minutes)));
      const nextSec = clampedMin * 60;
      setWorkDurationSeconds(nextSec);
      if (pomodoroMode === 'focus' && status !== 'running') {
        exactRemainingRef.current = nextSec;
        liveTimingRef.current = {
          isRunning: false,
          totalSeconds: nextSec,
          targetEndTimeMs: null,
          staticProgress: 0,
        };
        setRemainingSeconds(nextSec);
        if (status === 'completed') {
          setStatus('idle');
          setShowArrivalCard(false);
        }
      }
      setControlsDimmed(false);
    },
    [pomodoroMode, status]
  );

  const handleChangeShortBreakMinutes = useCallback(
    (minutes: number) => {
      const clampedMin = Math.max(1, Math.min(180, Math.round(minutes)));
      const nextSec = clampedMin * 60;
      setShortBreakSeconds(nextSec);
      if (pomodoroMode === 'short_break' && status !== 'running') {
        const pausedWhole = Math.floor(exactFocusPausedRef.current);
        const nextEffective = Math.max(0, nextSec - pausedWhole);
        setShortBreakSessionTotalSeconds(pausedWhole > 0 ? nextEffective : null);
        exactRemainingRef.current = nextEffective;
        liveTimingRef.current = {
          isRunning: false,
          totalSeconds: nextEffective,
          targetEndTimeMs: null,
          staticProgress: 0,
        };
        setRemainingSeconds(nextEffective);
        if (status === 'completed') {
          setStatus('idle');
        }
      }
      setControlsDimmed(false);
    },
    [pomodoroMode, status]
  );

  const handleChangeLongBreakMinutes = useCallback(
    (minutes: number) => {
      const clampedMin = Math.max(1, Math.min(180, Math.round(minutes)));
      const nextSec = clampedMin * 60;
      setLongBreakSeconds(nextSec);
      if (pomodoroMode === 'long_break' && status !== 'running') {
        exactRemainingRef.current = nextSec;
        liveTimingRef.current = {
          isRunning: false,
          totalSeconds: nextSec,
          targetEndTimeMs: null,
          staticProgress: 0,
        };
        setRemainingSeconds(nextSec);
        if (status === 'completed') {
          setStatus('idle');
        }
      }
      setControlsDimmed(false);
    },
    [pomodoroMode, status]
  );

  const handleChangeLongBreakInterval = useCallback((interval: number) => {
    const clamped = Math.max(2, Math.min(8, Math.round(interval)));
    setLongBreakInterval(clamped);
    setControlsDimmed(false);
  }, []);

  const handleReset = useCallback(() => {
    walkingVideoRef.current?.resetToFirstFrame();
    resetFocusPauseDeduction();

    let resetTargetDuration: number;
    if (status === 'completed') {
      if (completedFocusInCycle >= longBreakInterval) {
        setCompletedFocusInCycle(0);
      }
      setPomodoroMode('focus');
      resetTargetDuration = workDurationSeconds;
    } else if (pomodoroMode === 'short_break') {
      resetTargetDuration = shortBreakSeconds;
    } else if (pomodoroMode === 'long_break') {
      resetTargetDuration = longBreakSeconds;
    } else {
      resetTargetDuration = workDurationSeconds;
    }

    exactRemainingRef.current = resetTargetDuration;
    liveTimingRef.current = {
      isRunning: false,
      totalSeconds: resetTargetDuration,
      targetEndTimeMs: null,
      staticProgress: 0,
    };
    setStatus('idle');
    setRemainingSeconds(resetTargetDuration);
    setShowArrivalCard(false);
    setControlsDimmed(false);
  }, [
    status,
    pomodoroMode,
    workDurationSeconds,
    shortBreakSeconds,
    longBreakSeconds,
    completedFocusInCycle,
    longBreakInterval,
    resetFocusPauseDeduction,
  ]);

  const handleSkipSession = useCallback(() => {
    walkingVideoRef.current?.pauseAll();
    let nextMode: PomodoroMode;
    let nextDuration: number;

    if (pomodoroMode === 'focus') {
      const nextCount =
        completedFocusInCycle >= longBreakInterval ? 1 : completedFocusInCycle + 1;
      setCompletedFocusInCycle(nextCount);
      if (nextCount >= longBreakInterval) {
        nextMode = 'long_break';
        nextDuration = longBreakSeconds;
        resetFocusPauseDeduction();
      } else {
        const deductedShortBreak = Math.max(
          0,
          shortBreakSeconds - Math.floor(exactFocusPausedRef.current)
        );
        if (deductedShortBreak > 0) {
          nextMode = 'short_break';
          nextDuration = deductedShortBreak;
          setShortBreakSessionTotalSeconds(
            exactFocusPausedRef.current > 0 ? deductedShortBreak : null
          );
        } else {
          // Short break was completely exhausted by focus pauses -> move directly to next Focus with fresh short break
          nextMode = 'focus';
          nextDuration = workDurationSeconds;
          resetFocusPauseDeduction();
        }
      }
    } else {
      if (pomodoroMode === 'long_break') {
        setCompletedFocusInCycle(0);
      }
      resetFocusPauseDeduction();
      nextMode = 'focus';
      nextDuration = workDurationSeconds;
    }

    exactRemainingRef.current = nextDuration;
    liveTimingRef.current = {
      isRunning: false,
      totalSeconds: nextDuration,
      targetEndTimeMs: null,
      staticProgress: 0,
    };
    setPomodoroMode(nextMode);
    setRemainingSeconds(nextDuration);
    setStatus('idle');
    setShowArrivalCard(false);
    setControlsDimmed(false);
  }, [
    pomodoroMode,
    completedFocusInCycle,
    longBreakInterval,
    workDurationSeconds,
    shortBreakSeconds,
    longBreakSeconds,
    resetFocusPauseDeduction,
  ]);

  const handleStartOrPause = useCallback(() => {
    audioRef.current?.unlock();
    setActivePanel(null);
    setShowArrivalCard(false);

    if (status === 'running') {
      hapticConfirm();
      playStartStopTap(false);
      walkingVideoRef.current?.pauseAll();
      if (targetEndTimeRef.current !== null) {
        exactRemainingRef.current = Math.max(
          0,
          (targetEndTimeRef.current - Date.now()) / 1000
        );
        setRemainingSeconds(Math.ceil(exactRemainingRef.current));
      }
      setStartQuoteToast(null);
      setPauseQuoteToast({ id: Date.now(), quote: drawNextPauseQuote() });
      setStatus('paused');
      setControlsDimmed(false);
      return;
    }

    const willUnmute = !userMutedRef.current && masterVolume > 0.001;
    const effectiveVol = masterVolume > 0.001 ? masterVolume : DEFAULT_MASTER_VOLUME;
    if (willUnmute) {
      setUiSoundsMasterAudible(true, effectiveVol);
    }

    if (status === 'paused') {
      hapticConfirm();
      playStartStopTap(true);
      if (focusStyle === 'walking') {
        walkingVideoRef.current?.startWithUserGesture(willUnmute, effectiveVol);
      }
      if (!userMutedRef.current && masterVolume > 0.001) {
        setMasterSoundEnabled(true);
      }
      // Keep any open quote card visible until the user explicitly clicks "Kapat"
      setSidebarOpen(false);
      setStatus('running');
      return;
    }

    // Starting fresh ("Bismillah" or "Molayı Başlat") from idle or completed
    if (pomodoroMode === 'focus') {
      hapticConfirm();
      playStartStopTap(true);
    } else {
      hapticSoft();
      playWoodTap(0.78);
    }

    if (focusStyle === 'walking') {
      walkingVideoRef.current?.startWithUserGesture(willUnmute, effectiveVol);
    }

    let startDuration = activeModeDurationSeconds;
    if (pomodoroMode === 'short_break') {
      if (exactRemainingRef.current > 0) {
        startDuration = exactRemainingRef.current;
      } else {
        // Depleted short break started manually -> restore full short break cleanly
        resetFocusPauseDeduction();
        startDuration = shortBreakSeconds;
      }
    }

    if (pomodoroMode === 'focus') {
      const trimmedIntention = intentionRef.current.trim();
      if (trimmedIntention) {
        setIntentionMeta((prev) => {
          const nextMeta: IntentionMetaStore = {
            ...prev,
            recentIntentions: updateRecentIntentionsList(prev.recentIntentions, trimmedIntention),
          };
          saveIntentionMeta(nextMeta);
          return nextMeta;
        });
      }
      setPauseQuoteToast(null);
      setStartQuoteToast({ id: Date.now(), quote: drawNextStartQuote() });
    }

    if (!userMutedRef.current && masterVolume > 0.001) {
      setMasterSoundEnabled(true);
    }

    exactRemainingRef.current = startDuration;
    setRemainingSeconds(startDuration);
    setSidebarOpen(false);
    setStatus('running');
  }, [
    status,
    focusStyle,
    pomodoroMode,
    masterVolume,
    activeModeDurationSeconds,
    shortBreakSeconds,
    resetFocusPauseDeduction,
  ]);

  const handleStartSuggestedBreak = useCallback(() => {
    audioRef.current?.unlock();
    const targetMode = suggestedBreakMode;
    if (targetMode === 'short_break') {
      const deductedShortBreak = Math.max(
        0,
        shortBreakSeconds - Math.floor(exactFocusPausedRef.current)
      );
      if (deductedShortBreak <= 0) {
        // Short break is exhausted (00:00) -> advance directly to next Focus with fresh short break
        handleReset();
        return;
      }
      setShortBreakSessionTotalSeconds(
        exactFocusPausedRef.current > 0 ? deductedShortBreak : null
      );
      exactRemainingRef.current = deductedShortBreak;
      setPomodoroMode('short_break');
      setRemainingSeconds(deductedShortBreak);
    } else {
      resetFocusPauseDeduction();
      exactRemainingRef.current = longBreakSeconds;
      setPomodoroMode('long_break');
      setRemainingSeconds(longBreakSeconds);
    }

    hapticSoft();
    playWoodTap(0.78);
    setShowArrivalCard(false);
    setStartQuoteToast(null);
    setPauseQuoteToast({ id: Date.now(), quote: drawNextPauseQuote() });
    setActivePanel(null);
    setControlsDimmed(false);
    setStatus('running');
  }, [
    suggestedBreakMode,
    longBreakSeconds,
    shortBreakSeconds,
    resetFocusPauseDeduction,
    handleReset,
  ]);

  const handleAdvanceToNextRoute = useCallback(() => {
    resetFocusPauseDeduction();
    if (completedFocusInCycle >= longBreakInterval) {
      setCompletedFocusInCycle(0);
    }
    exactRemainingRef.current = workDurationSeconds;
    liveTimingRef.current = {
      isRunning: false,
      totalSeconds: workDurationSeconds,
      targetEndTimeMs: null,
      staticProgress: 0,
    };
    setPomodoroMode('focus');
    setRouteId(nextRoute.id);
    setStatus('idle');
    setRemainingSeconds(workDurationSeconds);
    setShowArrivalCard(false);
    setControlsDimmed(false);
  }, [
    nextRoute.id,
    workDurationSeconds,
    completedFocusInCycle,
    longBreakInterval,
    resetFocusPauseDeduction,
  ]);

  const handleTogglePanel = useCallback(
    (panel: Exclude<ActivePanelType, null>) => {
      const isOpening = activePanel !== panel;
      hapticTick();
      if (isOpening) {
        playPaperRustle();
        // Prevent Atmosfer popover and left sidebar drawer from stacking on narrow mobile screens
        if (typeof window !== 'undefined' && window.innerWidth < 768) {
          setSidebarOpen(false);
        }
      }
      setDefterOpen(false);
      setActivePanel(isOpening ? panel : null);
      setControlsDimmed(false);
    },
    [activePanel]
  );

  const handleToggleAtmosphere = useCallback(() => {
    handleTogglePanel('atmosphere');
  }, [handleTogglePanel]);

  const handleToggleSidebar = useCallback(() => {
    setSidebarOpen((prev) => {
      const next = !prev;
      if (next) {
        // Close any open top-right popover when opening the sidebar drawer
        setActivePanel(null);
      }
      return next;
    });
    setControlsDimmed(false);
  }, []);

  const handleToggleHideTimerNumbers = useCallback(() => {
    setHideTimerNumbers((prev) => !prev);
    setControlsDimmed(false);
  }, []);

  const handleToggleDefter = useCallback(() => {
    const isOpening = !defterOpen;
    hapticTick();
    if (isOpening) {
      playPaperRustle();
    }
    setActivePanel(null);
    setStartQuoteToast(null);
    setPauseQuoteToast(null);
    setShowArrivalCard(false);
    setControlsDimmed(false);
    setDefterOpen(isOpening);
  }, [defterOpen]);

  const showTemporaryNotificationHint = useCallback((msg: string) => {
    setNotificationHint(msg);
    if (notificationHintTimerRef.current !== null) {
      window.clearTimeout(notificationHintTimerRef.current);
    }
    notificationHintTimerRef.current = window.setTimeout(() => {
      notificationHintTimerRef.current = null;
      setNotificationHint(null);
    }, 4200);
  }, []);

  const handleToggleNotifications = useCallback(async () => {
    if (notificationsEnabled) {
      setNotificationsEnabled(false);
      setNotificationHint(null);
      void cancelSessionEndNotification();
      return;
    }

    if (!hasNativeOrWebNotifications()) {
      showTemporaryNotificationHint('Bu cihazda bildirim desteği bulunmuyor.');
      return;
    }

    const perm = await requestLocalNotificationPermission();
    if (perm === 'granted') {
      setNotificationsEnabled(true);
      setNotificationHint(null);
      if (statusRef.current === 'running' && targetEndTimeRef.current !== null) {
        const trimmedIntent = intentionRef.current.trim();
        const venueLabel =
          focusStyleRef.current === 'sitting'
            ? currentVenueLabelRef.current
            : currentRouteLabelRef.current;
        void scheduleSessionEndNotification(
          targetEndTimeRef.current,
          pomodoroMode === 'focus'
            ? 'Tefekkür vakti tamamlandı — İnziva'
            : 'Mola tamamlandı — İnziva',
          trimmedIntent ? `${trimmedIntent} · ${venueLabel}` : `${venueLabel} seansın tamamlandı.`
        );
      }
    } else {
      setNotificationsEnabled(false);
      showTemporaryNotificationHint('Bildirim izni verilmedi. Cihaz ayarlarından açabilirsin.');
    }
  }, [notificationsEnabled, pomodoroMode, showTemporaryNotificationHint]);

  const handleFootstep = useCallback(
    (side: 'left' | 'right') => {
      if (focusStyle === 'walking') return;
      audioRef.current?.playFootstep(side);
    },
    [focusStyle]
  );

  const handleStaffPlant = useCallback(() => {
    if (focusStyle === 'walking') return;
    audioRef.current?.playStaffTap();
  }, [focusStyle]);

  const handleTesbihBead = useCallback(() => {
    audioRef.current?.playTesbihBead();
  }, []);

  const handlePageTurn = useCallback((allowIdleScene?: boolean) => {
    audioRef.current?.playPageTurn(allowIdleScene);
  }, []);

  const handleCaveWaterDrop = useCallback((fillRatio: number) => {
    audioRef.current?.playWaterClockDrip(fillRatio);
  }, []);

  const handlePenScratch = useCallback(() => {
    audioRef.current?.playPenScratch();
  }, []);

  const handleInkDip = useCallback(() => {
    audioRef.current?.playInkDip();
  }, []);

  const handleBookCover = useCallback((opening: boolean) => {
    audioRef.current?.playBookCover(opening);
  }, []);

  const handleBookFlip = useCallback((fast?: boolean) => {
    audioRef.current?.playBookFlip(fast);
  }, []);

  const handleDryDustWindGust = useCallback((durationSec: number) => {
    audioRef.current?.triggerGentleWindGust(durationSec);
  }, []);

  const handleEnvironmentUpdate = useCallback((env: LiveEnvironmentTelemetry) => {
    audioRef.current?.updateEnvironment(
      env.rainIntensity,
      env.windStrength,
      env.sunriseLevel,
      env.snowIntensity
    );
    setAutoWeatherLabel((prev) => (prev !== env.autoPhaseLabel ? env.autoPhaseLabel : prev));
    setRealTimePeriodLabel((prev) =>
      prev !== env.realTimePeriodLabel ? env.realTimePeriodLabel : prev
    );
  }, []);

  const handleDismissStartQuote = useCallback(() => setStartQuoteToast(null), []);
  const handleDismissPauseQuote = useCallback(() => setPauseQuoteToast(null), []);
  const handleDismissArrivalCard = useCallback(() => setShowArrivalCard(false), []);

  const handleEnterZenMode = useCallback(() => {
    setActivePanel(null);
    setDefterOpen(false);
    setControlsDimmed(false);
    setZenMode(true);
    setZenHudVisible(true);
    try {
      const rootEl = document.documentElement;
      if (!document.fullscreenElement && typeof rootEl.requestFullscreen === 'function') {
        const result = rootEl.requestFullscreen();
        if (result && typeof result.then === 'function') {
          result
            .then(() => {
              enteredFullscreenByZenRef.current = true;
            })
            .catch(() => {
              enteredFullscreenByZenRef.current = false;
            });
        }
      }
    } catch {
      enteredFullscreenByZenRef.current = false;
    }
  }, []);

  const handleToggleOrientation = useCallback(() => {
    hapticTick();
    void toggleMobileLandscapeOrientation().then((result) => {
      if (result === 'unsupported') {
        setOrientationToastVisible(true);
        if (orientationToastTimerRef.current !== null) {
          window.clearTimeout(orientationToastTimerRef.current);
        }
        orientationToastTimerRef.current = window.setTimeout(() => {
          setOrientationToastVisible(false);
          orientationToastTimerRef.current = null;
        }, 2800);
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      if (orientationToastTimerRef.current !== null) {
        window.clearTimeout(orientationToastTimerRef.current);
      }
    };
  }, []);

  const handleExitZenMode = useCallback(() => {
    setZenMode(false);
    setZenHudVisible(false);
    zenExitHoveredRef.current = false;
    if (zenIdleTimerRef.current !== null) {
      window.clearTimeout(zenIdleTimerRef.current);
      zenIdleTimerRef.current = null;
    }
    try {
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        enteredFullscreenByZenRef.current = false;
        void document.exitFullscreen().catch(() => {});
      }
    } catch {
      // Ignore fullscreen API restrictions
    }
  }, []);

  // Auto-hide cursor (cursor: none) & "Sade Moddan Çık" button after 2.5s of inactivity in Sade Mod
  useEffect(() => {
    if (!zenMode) {
      document.documentElement.style.cursor = '';
      if (zenIdleTimerRef.current !== null) {
        window.clearTimeout(zenIdleTimerRef.current);
        zenIdleTimerRef.current = null;
      }
      return undefined;
    }

    const scheduleHide = () => {
      if (zenIdleTimerRef.current !== null) {
        window.clearTimeout(zenIdleTimerRef.current);
      }
      zenIdleTimerRef.current = window.setTimeout(() => {
        if (!zenExitHoveredRef.current) {
          setZenHudVisible(false);
        }
      }, ZEN_IDLE_HIDE_MS);
    };

    const wakeZenHud = () => {
      setZenHudVisible(true);
      scheduleHide();
    };

    scheduleHide();
    window.addEventListener('pointermove', wakeZenHud, { passive: true });
    window.addEventListener('pointerdown', wakeZenHud, { passive: true });
    window.addEventListener('touchstart', wakeZenHud, { passive: true });

    return () => {
      document.documentElement.style.cursor = '';
      if (zenIdleTimerRef.current !== null) {
        window.clearTimeout(zenIdleTimerRef.current);
        zenIdleTimerRef.current = null;
      }
      window.removeEventListener('pointermove', wakeZenHud);
      window.removeEventListener('pointerdown', wakeZenHud);
      window.removeEventListener('touchstart', wakeZenHud);
    };
  }, [zenMode]);

  // Apply cursor: none cleanly across the entire viewport when Sade Mod is idle
  useEffect(() => {
    if (zenMode && !zenHudVisible) {
      document.documentElement.style.cursor = 'none';
    } else {
      document.documentElement.style.cursor = '';
    }
    return () => {
      document.documentElement.style.cursor = '';
    };
  }, [zenMode, zenHudVisible]);

  // Sync browser Fullscreen exit (e.g. pressing Esc in native fullscreen) cleanly back out of Sade Mod
  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement && enteredFullscreenByZenRef.current) {
        enteredFullscreenByZenRef.current = false;
        setZenMode(false);
        setZenHudVisible(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // Android hardware back button & mobile PWA back-gesture guard
  const backStateRef = useRef({
    defterOpen: false,
    activePanel: null as ActivePanelType,
    hasStartQuote: false,
    hasPauseQuote: false,
    hasArrivalCard: false,
    zenMode: false,
    sidebarOpen: false,
    status: 'idle' as TimerStatus,
  });
  backStateRef.current = {
    defterOpen,
    activePanel,
    hasStartQuote: Boolean(startQuoteToast),
    hasPauseQuote: Boolean(pauseQuoteToast),
    hasArrivalCard: status === 'completed' && showArrivalCard,
    zenMode,
    sidebarOpen,
    status,
  };

  useEffect(() => {
    return registerHardwareBackButton(() => {
      const s = backStateRef.current;
      if (s.defterOpen) {
        setDefterOpen(false);
        return true;
      }
      if (s.activePanel !== null) {
        setActivePanel(null);
        return true;
      }
      if (s.hasStartQuote) {
        setStartQuoteToast(null);
        return true;
      }
      if (s.hasPauseQuote) {
        setPauseQuoteToast(null);
        return true;
      }
      if (s.hasArrivalCard) {
        setShowArrivalCard(false);
        return true;
      }
      if (s.zenMode) {
        handleExitZenMode();
        return true;
      }
      if (s.sidebarOpen && typeof window !== 'undefined' && window.innerWidth < 640) {
        setSidebarOpen(false);
        return true;
      }
      if (s.status === 'running') {
        const now = Date.now();
        if (now - lastBackPressRef.current < 2000) {
          setExitToastVisible(false);
          if (exitToastTimerRef.current !== null) {
            window.clearTimeout(exitToastTimerRef.current);
            exitToastTimerRef.current = null;
          }
          return false;
        }
        lastBackPressRef.current = now;
        setExitToastVisible(true);
        if (exitToastTimerRef.current !== null) {
          window.clearTimeout(exitToastTimerRef.current);
        }
        exitToastTimerRef.current = window.setTimeout(() => {
          exitToastTimerRef.current = null;
          setExitToastVisible(false);
        }, 2000);
        return true;
      }
      return false;
    });
  }, [handleExitZenMode]);

  useEffect(() => {
    return () => {
      if (exitToastTimerRef.current !== null) {
        window.clearTimeout(exitToastTimerRef.current);
      }
      if (notificationHintTimerRef.current !== null) {
        window.clearTimeout(notificationHintTimerRef.current);
      }
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.code === 'Escape') {
        if (zenMode) {
          e.preventDefault();
          handleExitZenMode();
        } else if (defterOpen) {
          setDefterOpen(false);
        } else if (activePanel) {
          setActivePanel(null);
        } else if (
          startQuoteToast ||
          pauseQuoteToast ||
          (status === 'completed' && showArrivalCard)
        ) {
          // Handled smoothly by the active quote overlay's fade-out Escape listener
          return;
        }
      } else if (
        e.key.toLowerCase() === 's' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !defterOpen &&
        !activePanel
      ) {
        e.preventDefault();
        if (zenMode) {
          handleExitZenMode();
        } else {
          handleEnterZenMode();
        }
      } else if (e.code === 'Space' && !defterOpen && !activePanel && !showArrivalCard) {
        e.preventDefault();
        handleStartOrPause();
      } else if (
        e.key.toLowerCase() === 'r' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        status !== 'idle' &&
        !defterOpen &&
        !activePanel
      ) {
        handleReset();
      } else if (
        e.shiftKey &&
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        (e.code === 'KeyN' || e.key.toLowerCase() === 'n')
      ) {
        e.preventDefault();
        triggerActiveRareNatureEvent();
      } else if (
        e.shiftKey &&
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        (e.code === 'KeyM' || e.key.toLowerCase() === 'm')
      ) {
        e.preventDefault();
        toggleRelaxPreviewOverride();
      } else if (
        e.key.toLowerCase() === 'm' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !defterOpen &&
        !activePanel
      ) {
        handleToggleMasterSound();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    defterOpen,
    activePanel,
    startQuoteToast,
    pauseQuoteToast,
    zenMode,
    showArrivalCard,
    status,
    handleEnterZenMode,
    handleExitZenMode,
    handleStartOrPause,
    handleReset,
    handleToggleMasterSound,
  ]);

  // Keep rare nature event bus aligned with active scene and reset timers cleanly on scene switches
  useEffect(() => {
    setActiveRareNatureScene(isWalkingVideoScene ? 'walking' : sittingVenue);
  }, [isWalkingVideoScene, sittingVenue]);

  // Document title reflects live Odak or Mola state directly from liveTimingRef (zero React re-renders)
  useEffect(() => {
    const fmt = (sec: number) => {
      const s = Math.max(0, Math.ceil(sec));
      return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    };

    const modeTitle =
      pomodoroMode === 'short_break'
        ? 'Kısa Mola'
        : pomodoroMode === 'long_break'
          ? 'Uzun Mola'
          : focusStyle === 'sitting'
            ? currentVenue.label
            : currentRoute.city;

    if (status === 'running') {
      if (hideTimerNumbers) {
        document.title = `${modeTitle} · İnziva`;
        return undefined;
      }
      let lastDisplayed = -1;
      const syncTitle = () => {
        const timing = liveTimingRef.current;
        const leftSec =
          timing.isRunning && timing.targetEndTimeMs !== null
            ? Math.max(0, Math.ceil((timing.targetEndTimeMs - Date.now()) / 1000))
            : remainingSeconds;
        if (leftSec !== lastDisplayed) {
          lastDisplayed = leftSec;
          document.title = `${fmt(leftSec)} · ${modeTitle} · İnziva`;
        }
      };
      syncTitle();
      const id = window.setInterval(syncTitle, 500);
      return () => window.clearInterval(id);
    }

    if (status === 'paused') {
      document.title = hideTimerNumbers
        ? 'Duraklatıldı · İnziva'
        : `${fmt(remainingSeconds)} · Duraklatıldı · İnziva`;
    } else if (status === 'completed') {
      document.title =
        focusStyle === 'sitting'
          ? `${currentVenue.label} Tamamlandı · İnziva`
          : `${currentRoute.city} Durağına Varıldı · İnziva`;
    } else {
      document.title = 'İnziva — Sükûnet ve Tefekkür';
    }
    return undefined;
  }, [
    status,
    pomodoroMode,
    focusStyle,
    hideTimerNumbers,
    remainingSeconds,
    currentRoute.city,
    currentVenue.label,
  ]);

  const activeProgress =
    activeModeDurationSeconds > 0
      ? Math.max(
          0,
          Math.min(1, (activeModeDurationSeconds - remainingSeconds) / activeModeDurationSeconds)
        )
      : 0;

  const isArrivalCardVisible = status === 'completed' && showArrivalCard;

  return (
    <main
      className={`fixed inset-0 h-[100dvh] w-[100vw] overflow-hidden ${
        zenMode && !zenHudVisible ? 'cursor-none [&_*]:cursor-none' : ''
      }`}
    >
      {/* Main Background Scene: Dual A/B HD Walking Video (walking) OR 60 FPS Canvas Sanctuary (sitting) */}
      {isWalkingVideoScene ? (
        <WalkingVideoBackdrop
          ref={walkingVideoRef}
          status={status}
          audioEnabled={masterSoundEnabled && masterVolume > 0.001}
          volume={masterVolume}
          windVolume={
            venueSoundPacks.walking?.walking_wind?.enabled
              ? venueSoundPacks.walking.walking_wind.volume
              : 0
          }
          stepsVolume={
            venueSoundPacks.walking?.walking_steps?.enabled
              ? venueSoundPacks.walking.walking_steps.volume
              : 0
          }
          birdsVolume={
            venueSoundPacks.walking?.walking_birds?.enabled
              ? venueSoundPacks.walking.walking_birds.volume
              : 0
          }
          stepBpm={walkingStepBpm}
          stepPhase={walkingStepPhase}
          trimStart={walkingTrimStart}
          trimEnd={walkingTrimEnd}
          skyTimeMode={skyTimeMode}
          weather={weather}
          pomodoroMode={pomodoroMode}
          workProgress={activeProgress}
          timingRef={liveTimingRef}
        />
      ) : (
        <SteppeCanvas
          timingRef={liveTimingRef}
          totalSeconds={activeModeDurationSeconds}
          isSleeping={isSleeping}
          focusStyle={focusStyle}
          sittingVenue={sittingVenue}
          cameraViewMode={effectiveCameraViewMode}
          activePose={activePose}
          isWalking={isWalking}
          isActivityRunning={isActivityRunning}
          sunCycleEnabled={sunCycleEnabled}
          skyTimeMode={skyTimeMode}
          sidebarOpen={sidebarOpen && !zenMode}
          route={currentRoute}
          weather={weather}
          onFootstep={handleFootstep}
          onStaffPlant={handleStaffPlant}
          onTesbihBead={handleTesbihBead}
          onPageTurn={handlePageTurn}
          onCaveWaterDrop={handleCaveWaterDrop}
          onPenScratch={handlePenScratch}
          onInkDip={handleInkDip}
          onBookCover={handleBookCover}
          onBookFlip={handleBookFlip}
          onDryDustWindGust={handleDryDustWindGust}
          onEnvironmentUpdate={handleEnvironmentUpdate}
        />
      )}

      {sceneDissolveKey > 0 && (
        <div
          key={`scene-dissolve-${sceneDissolveKey}`}
          aria-hidden="true"
          className="fixed inset-0 z-[4] pointer-events-none bg-[#0b100d] menzil-scene-dissolve-veil"
        />
      )}

      {/* Sleek translucent top-right controls: Defter + Sade Mod + Atmosfer */}
      <TopBar
        isOpen={activePanel === 'atmosphere'}
        defterOpen={defterOpen}
        sidebarOpen={sidebarOpen}
        zenMode={zenMode}
        controlsDimmed={controlsDimmed}
        showOrientationToggle={showMobileOrientationToggle}
        onToggleOrientation={handleToggleOrientation}
        onToggleDefter={handleToggleDefter}
        onToggleAtmosphere={handleToggleAtmosphere}
        onEnterZenMode={handleEnterZenMode}
      />

      {/* Auto-hiding translucent "Sade Moddan Çık" button (appears on pointer move / touch, hides after 2.5s idle) */}
      {zenMode && (
        <button
          type="button"
          onClick={handleExitZenMode}
          onMouseEnter={() => {
            zenExitHoveredRef.current = true;
            setZenHudVisible(true);
            if (zenIdleTimerRef.current !== null) {
              window.clearTimeout(zenIdleTimerRef.current);
              zenIdleTimerRef.current = null;
            }
          }}
          onMouseLeave={() => {
            zenExitHoveredRef.current = false;
            if (zenIdleTimerRef.current !== null) {
              window.clearTimeout(zenIdleTimerRef.current);
            }
            zenIdleTimerRef.current = window.setTimeout(() => {
              if (!zenExitHoveredRef.current) {
                setZenHudVisible(false);
              }
            }, ZEN_IDLE_HIDE_MS);
          }}
          aria-label="Sade Moddan Çık (Kısayol: Esc veya S)"
          title="Sade Moddan Çık (Esc / S)"
          style={{ marginTop: 'var(--menzil-safe-top)' }}
          className={`fixed top-0 right-[max(12px,env(safe-area-inset-right))] sm:right-[max(24px,env(safe-area-inset-right))] z-50 flex h-9 sm:h-[38px] items-center gap-2 rounded-2xl border border-[#f5dfa9]/28 bg-[#0b130f]/68 backdrop-blur-md px-3.5 sm:px-4 text-[12.5px] font-light tracking-[0.03em] text-[#fff8ea]/92 shadow-[0_10px_32px_rgba(4,7,5,0.42)] hover:border-[#f5dfa9]/46 hover:bg-[#121c16]/82 hover:text-[#fffcf4] active:scale-[0.97] transition-[opacity,transform,background-color,border-color] duration-300 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f6e3be]/65 ${
            zenHudVisible
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 -translate-y-1.5 pointer-events-none'
          }`}
        >
          <Minimize2 className="h-[13.5px] w-[13.5px] shrink-0 text-[#f4d58f]" strokeWidth={1.65} />
          <span>Sade Moddan Çık</span>
        </button>
      )}

      {/* Unified Atmosfer popover (Scene · Weather · Per-Venue Ready Sound Pack · Pomodoro Cycle) */}
      <OverlayPanels
        activePanel={activePanel}
        focusStyle={focusStyle}
        venueId={sittingVenue}
        cameraViewMode={effectiveCameraViewMode}
        skyTimeMode={skyTimeMode}
        selectedWeather={weather}
        autoWeatherLabel={autoWeatherLabel}
        masterSoundEnabled={masterSoundEnabled}
        masterVolume={masterVolume}
        activeSoundPackId={activeSoundPackId}
        activePackChannels={
          venueSoundPacks[activeSoundPackId] ?? createDefaultPackChannels(activeSoundPackId)
        }
        isWalkingVideo={isWalkingVideoScene}
        walkingStepBpm={walkingStepBpm}
        walkingStepPhase={walkingStepPhase}
        walkingTrimStart={walkingTrimStart}
        walkingTrimEnd={walkingTrimEnd}
        longBreakInterval={longBreakInterval}
        wakeLockEnabled={wakeLockEnabled}
        completionChimeEnabled={completionChimeEnabled}
        backgroundTimerEnabled={backgroundTimerEnabled}
        notificationTheme={notificationTheme}
        backgroundAudioEnabled={backgroundAudioEnabled}
        openLastVenue={openLastVenue}
        hapticsEnabled={hapticsEnabled}
        uiSoundsEnabled={uiSoundsEnabled}
        notificationsEnabled={notificationsEnabled}
        notificationHint={notificationHint}
        onSelectScene={handleSelectScene}
        onToggleCameraViewMode={() => {
          if (sittingVenue === 'agac_golgesi' || sittingVenue === 'col_inzivasi') return;
          hapticTick();
          playWoodTap(0.9);
          setCameraViewMode((prev) =>
            prev === 'first_person' ? 'third_person' : 'first_person'
          );
          setControlsDimmed(false);
        }}
        onSelectTimeSlot={handleSelectTimeSlot}
        onSelectWeather={handleSelectWeather}
        onToggleMasterSound={handleToggleMasterSound}
        onChangeMasterVolume={handleChangeMasterVolume}
        onToggleVenueChannel={handleToggleVenueChannel}
        onChangeVenueChannelVolume={handleChangeVenueChannelVolume}
        onResetVenueSoundPack={handleResetVenueSoundPack}
        onChangeWalkingStepBpm={(bpm) =>
          setWalkingStepBpm(Math.max(50, Math.min(90, Math.round(bpm))))
        }
        onChangeWalkingStepPhase={(phase) =>
          setWalkingStepPhase(Math.max(-0.5, Math.min(0.5, Math.round(phase * 100) / 100)))
        }
        onChangeWalkingTrimStart={(sec) =>
          setWalkingTrimStart(Math.max(0, Math.min(2.5, Math.round(sec * 20) / 20)))
        }
        onChangeWalkingTrimEnd={(sec) =>
          setWalkingTrimEnd(Math.max(0, Math.min(2.5, Math.round(sec * 20) / 20)))
        }
        onChangeLongBreakInterval={handleChangeLongBreakInterval}
        onToggleWakeLock={() => {
          hapticTick();
          playWoodTap(0.85);
          setWakeLockEnabled((prev) => !prev);
        }}
        onToggleCompletionChime={() => {
          hapticTick();
          playWoodTap(0.85);
          setCompletionChimeEnabled((prev) => !prev);
        }}
        onToggleBackgroundTimer={() => {
          hapticTick();
          playWoodTap(0.85);
          setBackgroundTimerEnabled((prev) => {
            const next = !prev;
            if (!next) {
              void cancelSessionEndNotification();
            } else if (
              statusRef.current === 'running' &&
              notificationsEnabledRef.current &&
              targetEndTimeRef.current !== null
            ) {
              const trimmedIntent = intentionRef.current.trim();
              const venueLabel =
                focusStyleRef.current === 'sitting'
                  ? currentVenueLabelRef.current
                  : currentRouteLabelRef.current;
              if (pomodoroMode === 'focus') {
                void scheduleSessionEndNotification(
                  targetEndTimeRef.current,
                  'Tefekkür vakti tamamlandı — İnziva',
                  trimmedIntent
                    ? `${trimmedIntent} · ${venueLabel}`
                    : `${venueLabel} seansın tamamlandı.`
                );
              } else {
                void scheduleSessionEndNotification(
                  targetEndTimeRef.current,
                  pomodoroMode === 'long_break'
                    ? 'Uzun mola tamamlandı — İnziva'
                    : 'Mola tamamlandı — İnziva',
                  'Yeni bir odak seansına hazırsın.'
                );
              }
            }
            return next;
          });
        }}
        onChangeNotificationTheme={(theme) => {
          hapticTick();
          playWoodTap(0.85);
          setNotificationTheme(theme);
        }}
        onToggleBackgroundAudio={() => {
          hapticTick();
          playWoodTap(0.85);
          setBackgroundAudioEnabled((prev) => !prev);
        }}
        onToggleOpenLastVenue={() => {
          hapticTick();
          playWoodTap(0.85);
          setOpenLastVenue((prev) => !prev);
        }}
        onToggleHaptics={() => {
          const next = !hapticsEnabled;
          setHapticsEnabled(next);
          if (next) {
            hapticTick();
          }
          playWoodTap(0.85);
          setHapticsEnabledState(next);
        }}
        onToggleUiSounds={() => {
          const next = !uiSoundsEnabled;
          hapticTick();
          setUiSoundsEnabled(next);
          if (next) {
            playWoodTap(0.85);
          }
          setUiSoundsEnabledState(next);
        }}
        onToggleNotifications={() => {
          hapticTick();
          playWoodTap(0.85);
          void handleToggleNotifications();
        }}
        onClose={() => {
          hapticTick();
          setActivePanel(null);
        }}
      />

      {/* Simplified Left Panel: Narrow, airy Pomodoro & Daily Tasks ONLY */}
      <TimerSidebar
        focusStyle={focusStyle}
        pomodoroMode={pomodoroMode}
        completedFocusInCycle={completedFocusInCycle}
        longBreakInterval={longBreakInterval}
        suggestedBreakMode={suggestedBreakMode}
        focusDurationMinutes={Math.round(workDurationSeconds / 60)}
        shortBreakMinutes={Math.round(shortBreakSeconds / 60)}
        longBreakMinutes={Math.round(longBreakSeconds / 60)}
        remainingSeconds={remainingSeconds}
        timingRef={liveTimingRef}
        focusPausedSeconds={focusPausedSeconds}
        effectiveShortBreakSeconds={effectiveShortBreakSeconds}
        suggestedBreakSeconds={suggestedBreakSeconds}
        progress={activeProgress}
        status={status}
        skyTimeMode={skyTimeMode}
        realTimePeriodLabel={realTimePeriodLabel}
        sidebarOpen={sidebarOpen}
        controlsDimmed={controlsDimmed}
        zenMode={zenMode}
        hideTimerNumbers={hideTimerNumbers}
        tasks={tasksStore.tasks}
        activeTaskId={activeTask?.id ?? null}
        justLitTorch={justLitTorch}
        journalSessionCount={journalSessions.length}
        favoriteQuoteCount={favoriteQuotes.length}
        onAddTask={handleAddTask}
        onUpdateTask={handleUpdateTask}
        onSelectTask={handleSelectTask}
        onDeleteTask={handleDeleteTask}
        onOpenDefter={handleToggleDefter}
        onToggleSidebar={handleToggleSidebar}
        onToggleHideTimerNumbers={handleToggleHideTimerNumbers}
        onSelectPomodoroMode={handleSelectPomodoroMode}
        onChangeFocusMinutes={handleChangeFocusMinutes}
        onChangeShortBreakMinutes={handleChangeShortBreakMinutes}
        onChangeLongBreakMinutes={handleChangeLongBreakMinutes}
        onStartOrPause={handleStartOrPause}
        onStartSuggestedBreak={handleStartSuggestedBreak}
        onSkipSession={handleSkipSession}
        onReset={handleReset}
        onAdvanceNext={handleAdvanceToNextRoute}
      />

      {/* Single-Card Rule: Never show independent start/pause quote cards while "Tefekkür Tamamlandı" is open */}
      {!isArrivalCardVisible && startQuoteToast && (
        <StartQuoteOverlay
          quoteId={startQuoteToast.id}
          quote={startQuoteToast.quote}
          sidebarOpen={sidebarOpen && !zenMode}
          isBookmarked={favoriteIdSet.has(
            makeQuoteFavoriteId(startQuoteToast.quote.text, startQuoteToast.quote.source)
          )}
          disableEscape={defterOpen || activePanel !== null || zenMode}
          onToggleBookmark={() => handleToggleFavoriteQuote(startQuoteToast.quote, 'start')}
          onDismiss={handleDismissStartQuote}
        />
      )}

      {/* Serene glassmorphic pause / rest wisdom quote overlay (manual-only Kapat / × / Esc dismissal) */}
      {!isArrivalCardVisible && pauseQuoteToast && !startQuoteToast && (
        <PauseQuoteOverlay
          quoteId={pauseQuoteToast.id}
          quote={pauseQuoteToast.quote}
          sidebarOpen={sidebarOpen && !zenMode}
          isBookmarked={favoriteIdSet.has(
            makeQuoteFavoriteId(pauseQuoteToast.quote.text, pauseQuoteToast.quote.source)
          )}
          disableEscape={defterOpen || activePanel !== null || zenMode}
          onToggleBookmark={() => handleToggleFavoriteQuote(pauseQuoteToast.quote, 'pause')}
          onDismiss={handleDismissPauseQuote}
        />
      )}

      {/* Serene transparent arrival / tefekkür completion hikmet overlay at 00:00 */}
      {isArrivalCardVisible && (() => {
        const displayedEndQuote: WisdomQuote = endQuote ?? {
          text: focusStyle === 'sitting' ? currentVenue.hikmet : currentRoute.hikmet,
          source: focusStyle === 'sitting' ? currentVenue.hikmetSource : currentRoute.hikmetSource,
        };
        return (
          <ArrivalOverlay
            focusStyle={focusStyle}
            venue={currentVenue}
            route={currentRoute}
            nextRoute={nextRoute}
            remainingBreakSeconds={suggestedBreakSeconds}
            suggestedBreakMode={suggestedBreakMode}
            longBreakInterval={longBreakInterval}
            hideTimerNumbers={hideTimerNumbers}
            endQuote={endQuote}
            completedIntention={intention || 'Serbest'}
            sessionNote={completedSessionNote}
            isBookmarked={favoriteIdSet.has(
              makeQuoteFavoriteId(displayedEndQuote.text, displayedEndQuote.source)
            )}
            sidebarOpen={sidebarOpen && !zenMode}
            disableEscape={defterOpen || activePanel !== null || zenMode}
            onChangeSessionNote={handleChangeSessionNote}
            onToggleBookmark={(q) => handleToggleFavoriteQuote(q, 'end')}
            onNextQuote={() => setEndQuote(drawNextEndQuote())}
            onDismiss={handleDismissArrivalCard}
            onPrepareNext={focusStyle === 'sitting' ? handleReset : handleAdvanceToNextRoute}
            onUseRemainingBreak={handleStartSuggestedBreak}
          />
        );
      })()}

      {/* Two-tab Menzil Defteri & Saklanan Hikmetler glassmorphism modal */}
      <DefterModal
        isOpen={defterOpen}
        sessions={journalSessions}
        favorites={favoriteQuotes}
        intentionMeta={intentionMeta}
        tasksStore={tasksStore}
        onRemoveFavorite={handleRemoveFavorite}
        onImportBackup={handleImportBackup}
        onClose={() => {
          hapticTick();
          setDefterOpen(false);
        }}
      />

      {/* Android hardware back-button 2-second exit guard toast (safe-area aware) */}
      {exitToastVisible && (
        <div
          role="status"
          aria-live="polite"
          style={{ bottom: 'var(--menzil-safe-bottom)' }}
          className="fixed left-1/2 z-[70] -translate-x-1/2 pointer-events-none rounded-2xl border border-[#f5dfa9]/28 bg-[#0b130f]/92 px-4 py-2 text-[12px] font-light tracking-[0.02em] text-[#fff8ea]/92 backdrop-blur-md shadow-[0_12px_36px_rgba(4,7,5,0.58)] whitespace-nowrap"
        >
          Çıkmak için tekrar dokunun
        </div>
      )}

      {/* Fallback hint when browser/WebView disallows programmatic orientation lock */}
      {orientationToastVisible && !exitToastVisible && (
        <div
          role="status"
          aria-live="polite"
          style={{ bottom: 'var(--menzil-safe-bottom)' }}
          className="fixed left-1/2 z-[70] -translate-x-1/2 pointer-events-none rounded-2xl border border-[#f5dfa9]/28 bg-[#0b130f]/92 px-4 py-2 text-[12px] font-light tracking-[0.02em] text-[#fff8ea]/92 backdrop-blur-md shadow-[0_12px_36px_rgba(4,7,5,0.58)] whitespace-nowrap"
        >
          Tam sahne için telefonu yan çevirin
        </div>
      )}

      {/* Smooth warm obsidian launch splash bridging cleanly into the opening scene */}
      <SplashScreen
        initialFocusStyle={focusStyle}
        initialSittingVenue={sittingVenue}
        initialCameraViewMode={effectiveCameraViewMode}
      />
    </main>
  );
}
