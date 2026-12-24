import { useEffect, useRef } from 'react';
import {
  acquireNativeKeepAwake,
  releaseNativeKeepAwake,
  subscribeAppStateChange,
} from '../utils/nativeBridge';

/**
 * Keeps mobile and desktop displays awake strictly while an active session is
 * running. Prefers Capacitor `KeepAwake` when running inside an Android/iOS APK
 * and falls back cleanly to the Web Screen Wake Lock API. Releases immediately
 * on pause, completion, idle, or background transition, and re-acquires when
 * returning to the foreground.
 */
export function useWakeLock(active: boolean): void {
  const sentinelRef = useRef<WakeLockSentinel | null>(null);
  const nativeAcquiredRef = useRef<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    let cancelled = false;

    const release = async () => {
      if (nativeAcquiredRef.current) {
        nativeAcquiredRef.current = false;
        await releaseNativeKeepAwake();
      }
      const current = sentinelRef.current;
      sentinelRef.current = null;
      if (current && !current.released) {
        try {
          await current.release();
        } catch {
          // Ignore release errors when browser already dropped the lock
        }
      }
    };

    const acquire = async () => {
      if (cancelled || !active || document.visibilityState !== 'visible') return;

      // 1. Try native Capacitor KeepAwake plugin first (zero static imports)
      const nativeHandled = await acquireNativeKeepAwake();
      if (cancelled || !active || document.visibilityState !== 'visible') {
        if (nativeHandled) {
          await releaseNativeKeepAwake();
        }
        return;
      }
      if (nativeHandled) {
        nativeAcquiredRef.current = true;
        return;
      }

      // 2. Fall back to Web Screen Wake Lock API
      if (typeof navigator === 'undefined' || !('wakeLock' in navigator) || !navigator.wakeLock) {
        return;
      }
      try {
        if (sentinelRef.current && !sentinelRef.current.released) return;
        const sentinel = await navigator.wakeLock.request('screen');
        if (cancelled || !active || document.visibilityState !== 'visible') {
          void sentinel.release().catch(() => {});
          return;
        }
        sentinelRef.current = sentinel;
        sentinel.addEventListener(
          'release',
          () => {
            if (sentinelRef.current === sentinel) {
              sentinelRef.current = null;
            }
          },
          { once: true }
        );
      } catch {
        // Wake Lock may be rejected due to low battery or browser policy; fail silently
      }
    };

    if (active && document.visibilityState === 'visible') {
      void acquire();
    } else {
      void release();
    }

    const unsubscribeAppState = subscribeAppStateChange((isActive) => {
      if (isActive) {
        if (active) {
          void acquire();
        }
      } else {
        void release();
      }
    });

    return () => {
      cancelled = true;
      unsubscribeAppState();
      void release();
    };
  }, [active]);
}
