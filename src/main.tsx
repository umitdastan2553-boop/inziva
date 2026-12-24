import { Component, ErrorInfo, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { isCapacitorNative, isMobileOrNativePlatform } from './utils/nativeBridge';

if (typeof document !== 'undefined') {
  const rootEl = document.documentElement;
  const syncPlatformClasses = () => {
    rootEl.classList.toggle('menzil-native-android', isCapacitorNative());
    rootEl.classList.toggle('menzil-mobile-webview', isMobileOrNativePlatform());
  };
  syncPlatformClasses();
  window.addEventListener('resize', syncPlatformClasses, { passive: true });
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class MenzilErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Beklenmeyen bir hata oluştu.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Menzil render error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 flex items-center justify-center bg-[#0e1511] p-6 text-[#f7efe0]">
          <div className="max-w-md rounded-2xl border border-[#f5e6cc]/20 bg-[#141f19]/90 p-6 text-center shadow-2xl">
            <h1 className="font-serif text-2xl text-[#f5dfa9]">İnziva yeniden başlatılıyor</h1>
            <p className="mt-2 text-sm text-[#e8dcc6]/80">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-full border border-[#f5dfa9]/40 bg-[#f5dfa9]/15 px-5 py-2 text-sm text-[#fff6e3] hover:bg-[#f5dfa9]/25 cursor-pointer"
            >
              Sayfayı Yenile
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <MenzilErrorBoundary>
    <App />
  </MenzilErrorBoundary>
);

if ('serviceWorker' in navigator) {
  const host = window.location.hostname;
  const skipServiceWorker =
    isCapacitorNative() ||
    import.meta.env.DEV ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host.startsWith('ais-dev-') ||
    host.startsWith('ais-pre-') ||
    host.endsWith('.run.app');

  window.addEventListener('load', () => {
    if (skipServiceWorker) {
      // Unregister stale SWs inside Capacitor APK & dev/preview hosts so bundled assets never go stale
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => undefined);
      if ('caches' in window) {
        caches
          .keys()
          .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
          .catch(() => undefined);
      }
      return;
    }

    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // Fail silently in unsupported preview/sandbox contexts
    });
  });
}
