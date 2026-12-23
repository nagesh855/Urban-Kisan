import type { CapacitorConfig } from '@capacitor/cli';

/**
 * The app's screens are bundled inside the APK (dist/), so UrbanKisan opens and its
 * on-phone AI works with no internet. API calls go to the UrbanKisan server below
 * (see src/offline/apiBridge.ts). Point it elsewhere for testing, e.g. a laptop on the same Wi-Fi:
 *   CAP_SERVER_URL=http://192.168.1.20:3000 npm run mobile:apk
 */
export const serverUrl = (process.env.CAP_SERVER_URL || 'https://urbankisan-ai.onrender.com').replace(/\/+$/, '');

const config: CapacitorConfig = {
  appId: 'com.urbankisan.app',
  appName: 'UrbanKisan',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: serverUrl.startsWith('http://'),
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
  },
  plugins: {
    // Native HTTP for API calls: no browser CORS limits between the bundled app and the server.
    CapacitorHttp: {
      enabled: true,
    },
    SplashScreen: {
      launchShowDuration: 3000,
      launchAutoHide: true,
      backgroundColor: '#7f5636',
      showSpinner: true,
      spinnerColor: '#ffffff',
      androidScaleType: 'CENTER_CROP',
    },
    SystemBars: {
      insetsHandling: 'native',
      style: 'DARK',
    },
  },
};

export default config;
