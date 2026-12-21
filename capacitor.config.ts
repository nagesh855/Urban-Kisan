import type { CapacitorConfig } from '@capacitor/cli';

/**
 * The Android app opens the deployed UrbanKisan server, so every web feature, API and
 * live voice session works exactly as on the website and updates without a new APK.
 * Point it elsewhere for testing, e.g. a laptop on the same Wi-Fi:
 *   CAP_SERVER_URL=http://192.168.1.20:3000 npm run mobile:apk
 */
export const serverUrl = (process.env.CAP_SERVER_URL || 'https://urbankisan-ai.onrender.com').replace(/\/+$/, '');

const config: CapacitorConfig = {
  appId: 'com.urbankisan.app',
  appName: 'UrbanKisan',
  webDir: 'dist',
  server: {
    url: serverUrl,
    cleartext: serverUrl.startsWith('http://'),
    androidScheme: 'https',
    errorPath: 'offline.html',
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 3000,
      launchAutoHide: true,
      backgroundColor: '#15803d',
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
