/**
 * Capacitor configuration for offline Android APK builds of İnziva.
 * Intentionally avoids importing `@capacitor/cli` types so web builds and
 * `tsc --noEmit` succeed cleanly even before native Capacitor packages are installed.
 */
const config = {
  appId: 'com.inziva.app',
  appName: 'İnziva',
  webDir: 'dist',
  backgroundColor: '#120E0A',
  plugins: {
    SplashScreen: {
      backgroundColor: '#120E0A',
      launchAutoHide: true,
      launchFadeOutDuration: 450,
      showSpinner: false,
    },
  },
};

export default config;
