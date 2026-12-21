/**
 * Android app start-up: asks for microphone and camera once when the app opens,
 * wires the hardware back button, and hides the splash screen.
 * Does nothing in a normal browser.
 */
import { App } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { isNativeApp } from './platform';

const requestDevice = async (constraints: MediaStreamConstraints) => {
  try {
    // Capacitor turns this WebView request into the Android permission dialog.
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    stream.getTracks().forEach((track) => track.stop());
    return true;
  } catch {
    return false;
  }
};

let permissionsPromise: Promise<void> | null = null;

/**
 * Resolves once the start-up microphone/camera dialogs are finished. Other code that
 * needs the microphone waits for this so Android never gets two requests at once.
 */
export function nativePermissionsReady(): Promise<void> {
  if (!isNativeApp) return Promise.resolve();
  if (!permissionsPromise) {
    permissionsPromise = (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return;
      // One after the other: refusing the camera must not cost the microphone.
      await requestDevice({ audio: true });
      await requestDevice({ video: { facingMode: 'environment' } });
    })();
  }
  return permissionsPromise;
}

export function bootNativeApp(): void {
  if (!isNativeApp) return;
  document.documentElement.classList.add('native-app');

  void App.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) window.history.back();
    else void App.minimizeApp();
  });

  // Let the first screen paint, then reveal it and ask for permissions.
  window.setTimeout(() => {
    void SplashScreen.hide({ fadeOutDuration: 250 }).catch(() => undefined);
    void nativePermissionsReady();
  }, 400);
}
