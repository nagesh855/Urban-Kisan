import { Capacitor } from '@capacitor/core';

/** True inside the installed Android app (Capacitor WebView), false in a normal browser. */
export const isNativeApp = Capacitor.isNativePlatform();
