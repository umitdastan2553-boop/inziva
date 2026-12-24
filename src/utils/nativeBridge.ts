import {
  getNotificationPermissionState,
  isNotificationSupported,
  NotificationPermissionState,
  requestNotificationPermissionSafe,
  showMenzilNotification,
} from './notifications';

/**
 * Runtime-safe Capacitor bridge with ZERO static `@capacitor/*` imports.
 * Ensures `npm run build` / Vite / TypeScript never fail when Capacitor native
 * packages are not installed, while transparently activating Android Capacitor
 * plugins (`App`, `KeepAwake`, `LocalNotifications`, `Haptics`) when running
 * inside a Capacitor APK container, and falling back to Web APIs on desktop/PWA.
 */

interface PluginListenerHandle {
  remove: () => void | Promise<void>;
}

interface CapacitorKeepAwakePlugin {
  keepAwake?: () => Promise<void>;
  allowSleep?: () => Promise<void>;
  isSupported?: () => Promise<{ isSupported: boolean }>;
}

interface CapacitorLocalNotificationsPlugin {
  checkPermissions?: () => Promise<{ display?: string }>;
  requestPermissions?: () => Promise<{ display?: string }>;
  schedule?: (options: {
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      schedule?: { at: Date; allowWhileIdle?: boolean };
      sound?: string;
      smallIcon?: string;
      actionTypeId?: string;
      extra?: Record<string, unknown>;
    }>;
  }) => Promise<unknown>;
  cancel?: (options: { notifications: Array<{ id: number }> }) => Promise<unknown>;
}

interface CapacitorAppPlugin {
  addListener?: (
    eventName: 'appStateChange' | 'backButton',
    listenerFunc: (event: { isActive?: boolean; canGoBack?: boolean }) => void
  ) => Promise<PluginListenerHandle> | PluginListenerHandle;
  exitApp?: () => Promise<void> | void;
}

interface CapacitorHapticsPlugin {
  impact?: (options?: { style?: 'HEAVY' | 'MEDIUM' | 'LIGHT' }) => Promise<void>;
  notification?: (options?: { type?: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void>;
  vibrate?: (options?: { duration?: number }) => Promise<void>;
}

interface CapacitorSplashScreenPlugin {
  hide?: (options?: { fadeOutDuration?: number }) => Promise<void> | void;
}

interface CapacitorScreenOrientationPlugin {
  lock?: (options: { orientation: 'landscape' | 'portrait' }) => Promise<void> | void;
  unlock?: () => Promise<void> | void;
}

interface CapacitorRuntime {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    KeepAwake?: CapacitorKeepAwakePlugin;
    CapacitorKeepAwake?: CapacitorKeepAwakePlugin;
    LocalNotifications?: CapacitorLocalNotificationsPlugin;
    App?: CapacitorAppPlugin;
    Haptics?: CapacitorHapticsPlugin;
    SplashScreen?: CapacitorSplashScreenPlugin;
    ScreenOrientation?: CapacitorScreenOrientationPlugin;
  };
}

const SESSION_NOTIFICATION_ID = 4102;

function getCapacitor(): CapacitorRuntime | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { Capacitor?: CapacitorRuntime };
  return w.Capacitor ?? null;
}

function getKeepAwakePlugin(): CapacitorKeepAwakePlugin | null {
  const plugins = getCapacitor()?.Plugins;
  if (!plugins) return null;
  return plugins.KeepAwake ?? plugins.CapacitorKeepAwake ?? null;
}

function getLocalNotificationsPlugin(): CapacitorLocalNotificationsPlugin | null {
  return getCapacitor()?.Plugins?.LocalNotifications ?? null;
}

function getAppPlugin(): CapacitorAppPlugin | null {
  return getCapacitor()?.Plugins?.App ?? null;
}

function getHapticsPlugin(): CapacitorHapticsPlugin | null {
  return getCapacitor()?.Plugins?.Haptics ?? null;
}

export function isCapacitorNative(): boolean {
  const cap = getCapacitor();
  if (!cap) return false;
  try {
    if (typeof cap.isNativePlatform === 'function') {
      return Boolean(cap.isNativePlatform());
    }
    if (typeof cap.getPlatform === 'function') {
      const p = cap.getPlatform();
      return p === 'android' || p === 'ios';
    }
  } catch {
    // Fall through
  }
  return false;
}

/**
 * Returns `true` strictly on wide desktop browsers with a fine pointer (mouse/trackpad)
 * outside a native Capacitor APK container.
 */
export function isDesktopWideFinePointer(): boolean {
  if (isCapacitorNative()) return false;
  if (typeof window === 'undefined') return true;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(min-width: 1024px) and (pointer: fine)').matches;
  }
  return window.innerWidth >= 1024;
}

/**
 * Returns `true` inside an Android/iOS Capacitor APK or on narrow/touch mobile viewports.
 * Used to enable mobile-only panoramic panning and GPU flicker-safe rendering.
 */
export function isMobileOrNativePlatform(): boolean {
  if (isCapacitorNative()) return true;
  if (typeof window === 'undefined') return false;
  return !isDesktopWideFinePointer();
}

export function hasNativeOrWebNotifications(): boolean {
  return Boolean(getLocalNotificationsPlugin()) || isNotificationSupported();
}

/**
 * Acquires Capacitor KeepAwake when present. Returns `true` if a native
 * KeepAwake plugin handled the request, `false` to fall back to Web Wake Lock.
 */
export async function acquireNativeKeepAwake(): Promise<boolean> {
  const plugin = getKeepAwakePlugin();
  if (!plugin || typeof plugin.keepAwake !== 'function') return false;
  try {
    await plugin.keepAwake();
    return true;
  } catch {
    return false;
  }
}

export async function releaseNativeKeepAwake(): Promise<boolean> {
  const plugin = getKeepAwakePlugin();
  if (!plugin || typeof plugin.allowSleep !== 'function') return false;
  try {
    await plugin.allowSleep();
    return true;
  } catch {
    return false;
  }
}

export async function requestLocalNotificationPermission(): Promise<NotificationPermissionState> {
  const plugin = getLocalNotificationsPlugin();
  if (plugin && typeof plugin.requestPermissions === 'function') {
    try {
      const res = await plugin.requestPermissions();
      if (res?.display === 'granted') return 'granted';
      if (res?.display === 'denied') return 'denied';
      return 'default';
    } catch {
      return 'denied';
    }
  }
  return requestNotificationPermissionSafe();
}

export async function getLocalNotificationPermission(): Promise<NotificationPermissionState> {
  const plugin = getLocalNotificationsPlugin();
  if (plugin && typeof plugin.checkPermissions === 'function') {
    try {
      const res = await plugin.checkPermissions();
      if (res?.display === 'granted') return 'granted';
      if (res?.display === 'denied') return 'denied';
      return 'default';
    } catch {
      return 'default';
    }
  }
  return getNotificationPermissionState();
}

/**
 * Cancels any pending scheduled session-end local notification.
 */
export async function cancelSessionEndNotification(): Promise<void> {
  const plugin = getLocalNotificationsPlugin();
  if (!plugin || typeof plugin.cancel !== 'function') return;
  try {
    await plugin.cancel({
      notifications: [{ id: SESSION_NOTIFICATION_ID }],
    });
  } catch {
    // Fail silently if plugin rejects or no pending notification exists
  }
}

/**
 * Schedules ONE offline local notification for `endTimestampMs` using Capacitor
 * `LocalNotifications` when available. Always replaces any previously scheduled
 * session notification so pause/reset/edit never leave orphan alerts.
 */
export async function scheduleSessionEndNotification(
  endTimestampMs: number,
  title: string,
  body: string
): Promise<void> {
  if (!Number.isFinite(endTimestampMs) || endTimestampMs <= Date.now() + 1000) return;

  const plugin = getLocalNotificationsPlugin();
  if (!plugin || typeof plugin.schedule !== 'function') return;

  try {
    if (typeof plugin.checkPermissions === 'function') {
      const perm = await plugin.checkPermissions();
      if (perm?.display !== 'granted') return;
    }
    await cancelSessionEndNotification();
    await plugin.schedule({
      notifications: [
        {
          id: SESSION_NOTIFICATION_ID,
          title,
          body,
          schedule: {
            at: new Date(endTimestampMs),
            allowWhileIdle: true,
          },
        },
      ],
    });
  } catch {
    // Fail silently if native permission or scheduling is unavailable
  }
}

/**
 * Fires an immediate completion notification via Web/PWA Notification API when
 * Capacitor LocalNotifications wasn't already handling it (e.g. desktop/mobile browser).
 */
export async function showImmediateFallbackNotification(
  title: string,
  body: string
): Promise<void> {
  // Inside native Capacitor APK with LocalNotifications plugin, the scheduled
  // notification already handles background delivery; avoid duplicate foreground popups.
  if (isCapacitorNative() && getLocalNotificationsPlugin()) return;
  await showMenzilNotification(title, body);
}

/**
 * Subscribes to foreground/background lifecycle transitions across both
 * Capacitor `App.addListener('appStateChange')` and Web `visibilitychange` /
 * `pagehide` / `pageshow` / `focus`.
 */
export function subscribeAppStateChange(
  callback: (isActive: boolean) => void
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let disposed = false;
  let lastActive: boolean | null = document.visibilityState === 'visible';
  let nativeHandle: PluginListenerHandle | null = null;

  const emit = (nextActive: boolean) => {
    if (disposed) return;
    if (lastActive === nextActive) return;
    lastActive = nextActive;
    callback(nextActive);
  };

  const onVisibilityChange = () => {
    emit(document.visibilityState === 'visible');
  };
  const onFocus = () => {
    if (document.visibilityState === 'visible') {
      emit(true);
    }
  };
  const onPageHide = () => {
    emit(false);
  };
  const onPageShow = () => {
    emit(true);
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('focus', onFocus);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);

  const appPlugin = getAppPlugin();
  if (appPlugin && typeof appPlugin.addListener === 'function') {
    try {
      const maybePromise = appPlugin.addListener('appStateChange', (state) => {
        if (typeof state?.isActive === 'boolean') {
          emit(state.isActive);
        }
      });
      if (maybePromise && typeof (maybePromise as Promise<PluginListenerHandle>).then === 'function') {
        void (maybePromise as Promise<PluginListenerHandle>)
          .then((handle) => {
            if (disposed) {
              void handle?.remove?.();
            } else {
              nativeHandle = handle;
            }
          })
          .catch(() => {});
      } else if (maybePromise && typeof (maybePromise as PluginListenerHandle).remove === 'function') {
        nativeHandle = maybePromise as PluginListenerHandle;
      }
    } catch {
      // Ignore native listener errors gracefully
    }
  }

  return () => {
    disposed = true;
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
    if (nativeHandle && typeof nativeHandle.remove === 'function') {
      try {
        void nativeHandle.remove();
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}

export function exitNativeApp(): void {
  const appPlugin = getAppPlugin();
  if (appPlugin && typeof appPlugin.exitApp === 'function') {
    try {
      void appPlugin.exitApp();
    } catch {
      // Ignore
    }
  }
}

/**
 * Registers Android hardware back button handling via Capacitor `App.addListener('backButton')`
 * with a clean Web `popstate` guard for mobile browsers / PWAs.
 *
 * `onBack()` should return `true` if it consumed the back press (e.g. closed a drawer/card
 * or displayed the "Çıkmak için tekrar dokunun" toast), or `false` to allow exit.
 */
export function registerHardwareBackButton(onBack: () => boolean): () => void {
  if (typeof window === 'undefined') return () => {};

  let disposed = false;
  let nativeHandle: PluginListenerHandle | null = null;
  const appPlugin = getAppPlugin();

  if (appPlugin && typeof appPlugin.addListener === 'function') {
    try {
      const maybePromise = appPlugin.addListener('backButton', () => {
        if (disposed) return;
        const consumed = onBack();
        if (!consumed) {
          exitNativeApp();
        }
      });
      if (maybePromise && typeof (maybePromise as Promise<PluginListenerHandle>).then === 'function') {
        void (maybePromise as Promise<PluginListenerHandle>)
          .then((handle) => {
            if (disposed) {
              void handle?.remove?.();
            } else {
              nativeHandle = handle;
            }
          })
          .catch(() => {});
      } else if (maybePromise && typeof (maybePromise as PluginListenerHandle).remove === 'function') {
        nativeHandle = maybePromise as PluginListenerHandle;
      }
    } catch {
      // Ignore native listener errors
    }

    return () => {
      disposed = true;
      if (nativeHandle && typeof nativeHandle.remove === 'function') {
        try {
          void nativeHandle.remove();
        } catch {
          // Ignore
        }
      }
    };
  }

  // Web / mobile PWA fallback: push a single sentinel history state so back press
  // closes open overlays or confirms exit during active focus.
  const SENTINEL_KEY = '__menzil_back_guard__';
  try {
    if (!window.history.state || !window.history.state[SENTINEL_KEY]) {
      window.history.pushState({ [SENTINEL_KEY]: true }, '');
    }
  } catch {
    // Ignore history API restrictions (e.g. opaque origins)
  }

  const onPopState = () => {
    if (disposed) return;
    const consumed = onBack();
    if (consumed) {
      try {
        window.history.pushState({ [SENTINEL_KEY]: true }, '');
      } catch {
        // Ignore
      }
    }
  };

  window.addEventListener('popstate', onPopState);
  return () => {
    disposed = true;
    window.removeEventListener('popstate', onPopState);
  };
}

const HAPTIC_THROTTLE_MS = 50;
let hapticsEnabledState = true;
let lastHapticTriggerMs = 0;

export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabledState = Boolean(enabled);
}

export function isHapticsEnabled(): boolean {
  return hapticsEnabledState;
}

function canTriggerHaptic(): boolean {
  if (!hapticsEnabledState) return false;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - lastHapticTriggerMs < HAPTIC_THROTTLE_MS) return false;
  lastHapticTriggerMs = now;
  return true;
}

function fallbackVibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore vibration API restrictions or unsupported browsers
  }
}

/**
 * Light tactile tick: task selection / Serbest toggle, venue change, panel open/close, favorite quote.
 */
export function hapticTick(): void {
  if (!canTriggerHaptic()) return;
  try {
    const haptics = getHapticsPlugin();
    if (haptics && typeof haptics.impact === 'function') {
      void haptics.impact({ style: 'LIGHT' }).catch(() => fallbackVibrate(10));
      return;
    }
  } catch {
    // Fall through to navigator.vibrate
  }
  fallbackVibrate(10);
}

/**
 * Warm, watch-winding firm tap: Bismillah focus start & pause.
 */
export function hapticConfirm(): void {
  if (!canTriggerHaptic()) return;
  try {
    const haptics = getHapticsPlugin();
    if (haptics && typeof haptics.impact === 'function') {
      void haptics.impact({ style: 'MEDIUM' }).catch(() => fallbackVibrate(18));
      return;
    }
  } catch {
    // Fall through to navigator.vibrate
  }
  fallbackVibrate(18);
}

/**
 * Calm two-pulse flame/completion feel: torch lighting & 100% focus completion.
 */
export function hapticFlame(): void {
  if (!canTriggerHaptic()) return;
  try {
    const haptics = getHapticsPlugin();
    if (haptics && typeof haptics.notification === 'function') {
      void haptics
        .notification({ type: 'SUCCESS' })
        .catch(() => fallbackVibrate([16, 60, 24]));
      return;
    }
    if (haptics && typeof haptics.impact === 'function') {
      void haptics.impact({ style: 'MEDIUM' }).catch(() => fallbackVibrate([16, 60, 24]));
      return;
    }
  } catch {
    // Fall through to navigator.vibrate
  }
  fallbackVibrate([16, 60, 24]);
}

/**
 * Gentle single pulse: break start / calm break transition.
 */
export function hapticSoft(): void {
  if (!canTriggerHaptic()) return;
  try {
    const haptics = getHapticsPlugin();
    if (haptics && typeof haptics.impact === 'function') {
      void haptics.impact({ style: 'LIGHT' }).catch(() => fallbackVibrate(14));
      return;
    }
  } catch {
    // Fall through to navigator.vibrate
  }
  fallbackVibrate(14);
}

export function triggerGentleHapticFeedback(pattern: number[] = [60, 80, 90]): void {
  if (!canTriggerHaptic()) return;
  try {
    const haptics = getHapticsPlugin();
    if (haptics && typeof haptics.impact === 'function') {
      void haptics.impact({ style: 'LIGHT' }).catch(() => fallbackVibrate(pattern));
      return;
    }
  } catch {
    // Fall through to navigator.vibrate
  }
  fallbackVibrate(pattern);
}

/**
 * Safely hides the native Capacitor SplashScreen plugin when running inside an APK.
 * Zero static `@capacitor/splash-screen` imports so Web/Vite/TypeScript builds stay clean.
 */
export function hideNativeSplash(fadeOutDuration = 400): void {
  const splash = getCapacitor()?.Plugins?.SplashScreen;
  if (!splash || typeof splash.hide !== 'function') return;
  try {
    const res = splash.hide({ fadeOutDuration });
    if (res && typeof (res as Promise<void>).catch === 'function') {
      void (res as Promise<void>).catch(() => {});
    }
  } catch {
    // Ignore native splash errors gracefully
  }
}

/**
 * Toggles between full-scene Landscape (16:9) and Portrait on mobile/APK.
 * Uses Capacitor's ScreenOrientation plugin when available, falling back to the
 * standard Web Screen Orientation API (with fullscreen assist if required by WebView).
 */
export async function toggleMobileLandscapeOrientation(): Promise<
  'landscape' | 'portrait' | 'unsupported'
> {
  if (typeof window === 'undefined') return 'unsupported';
  const currentlyLandscape = window.innerWidth > window.innerHeight;
  const target: 'landscape' | 'portrait' = currentlyLandscape ? 'portrait' : 'landscape';

  const nativeOrient = getCapacitor()?.Plugins?.ScreenOrientation;
  if (nativeOrient) {
    try {
      if (target === 'portrait' && typeof nativeOrient.unlock === 'function') {
        await nativeOrient.unlock();
        return 'portrait';
      }
      if (typeof nativeOrient.lock === 'function') {
        await nativeOrient.lock({ orientation: target });
        return target;
      }
    } catch {
      // Fall through to Web Screen Orientation API
    }
  }

  const webOrient = (
    window.screen as unknown as {
      orientation?: {
        lock?: (o: string) => Promise<void>;
        unlock?: () => void;
      };
    }
  )?.orientation;

  if (webOrient) {
    if (target === 'portrait') {
      try {
        if (typeof webOrient.unlock === 'function') {
          webOrient.unlock();
        }
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          await document.exitFullscreen().catch(() => {});
        }
        return 'portrait';
      } catch {
        // Ignore unlock error
      }
    } else if (typeof webOrient.lock === 'function') {
      try {
        await webOrient.lock('landscape');
        return 'landscape';
      } catch {
        // Many Android WebViews require fullscreen before locking screen orientation
        let enteredFullscreenHere = false;
        try {
          if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
            await document.documentElement.requestFullscreen();
            enteredFullscreenHere = true;
            await webOrient.lock('landscape');
            return 'landscape';
          }
        } catch {
          if (
            enteredFullscreenHere &&
            document.fullscreenElement &&
            typeof document.exitFullscreen === 'function'
          ) {
            await document.exitFullscreen().catch(() => {});
          }
          // Orientation lock unsupported in this WebView without native plugin
        }
      }
    }
  }

  return 'unsupported';
}

