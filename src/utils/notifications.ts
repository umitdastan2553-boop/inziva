export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermissionState(): NotificationPermissionState {
  if (!isNotificationSupported()) return 'unsupported';
  try {
    return Notification.permission;
  } catch {
    return 'unsupported';
  }
}

export async function requestNotificationPermissionSafe(): Promise<NotificationPermissionState> {
  if (!isNotificationSupported()) return 'unsupported';
  try {
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return 'denied';
  }
}

/**
 * Displays a gentle browser/PWA notification when a work session or break ends.
 * Prefers active Service Worker `registration.showNotification` (required on Android PWA)
 * and falls back cleanly to `new Notification`. Never throws.
 */
export async function showMenzilNotification(title: string, body: string): Promise<void> {
  if (!isNotificationSupported()) return;
  try {
    if (Notification.permission !== 'granted') return;

    const options: NotificationOptions = {
      body,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: 'menzil-session-alert',
    };

    if ('serviceWorker' in navigator) {
      try {
        const reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 900)),
        ]);
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, options);
          return;
        }
      } catch {
        // Fall through to standard Notification constructor
      }
    }

    new Notification(title, options);
  } catch {
    // Fail silently if browser blocks notifications in background
  }
}
