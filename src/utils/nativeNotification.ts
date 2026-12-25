import type { NotificationPanelTheme } from '../types/menzil';

export type NativeNotificationMode = 'focus' | 'break';

export interface NativeTimerNotificationPayload {
  active: boolean;
  paused: boolean;
  mode: NativeNotificationMode;
  theme: Exclude<NotificationPanelTheme, 'off'>;
  endTimestamp: number;
  totalMs: number;
  remainingMs: number;
  label: string;
}

interface InzivaNotificationPlugin {
  requestPermission?: () => Promise<unknown> | void;
  updateTimer?: (payload: NativeTimerNotificationPayload) => Promise<unknown> | void;
  stopTimer?: () => Promise<unknown> | void;
}

let cachedPlugin: InzivaNotificationPlugin | null | undefined;

const getPlugin = (): InzivaNotificationPlugin | undefined => {
  if (typeof window === 'undefined') return undefined;
  if (cachedPlugin !== undefined) return cachedPlugin ?? undefined;

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cap = (window as any)?.Capacitor;
    const plugin =
      cap?.registerPlugin?.('InzivaNotification') || cap?.Plugins?.InzivaNotification;
    cachedPlugin = (plugin as InzivaNotificationPlugin | undefined) ?? null;
    return cachedPlugin ?? undefined;
  } catch {
    cachedPlugin = null;
    return undefined;
  }
};

export async function requestNotifPermission(): Promise<void> {
  try {
    const plugin = getPlugin();
    await plugin?.requestPermission?.();
  } catch {
    // Silent fallback when running in web browser or without native plugin
  }
}

export async function syncNativeTimer(
  payload: NativeTimerNotificationPayload
): Promise<void> {
  try {
    const plugin = getPlugin();
    await plugin?.updateTimer?.(payload);
  } catch {
    // Silent fallback when running in web browser or without native plugin
  }
}

export async function stopNativeTimer(): Promise<void> {
  try {
    const plugin = getPlugin();
    await plugin?.stopTimer?.();
  } catch {
    // Silent fallback when running in web browser or without native plugin
  }
}
