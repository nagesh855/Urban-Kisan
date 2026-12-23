/**
 * Native speech for the Android app.
 *
 * Android WebView has no Web Speech API (no SpeechRecognition, and speechSynthesis
 * is silent), so inside the app the "Kisan" wake word uses the phone's own speech
 * recognizer and spoken replies use the phone's text-to-speech engine.
 */
import type { PluginListenerHandle } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import type { LanguageCode } from '../types';
import { nativePermissionsReady } from './nativeBoot';
import { speakable } from '../utils/speakable';

const localeOf = (lang: LanguageCode) => (lang === 'te' ? 'te-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN');

// ------------------------------------------------------------ text-to-speech

let speechToken = 0;

export async function nativeSpeak(
  text: string,
  language: LanguageCode,
  callbacks?: { onStart?: () => void; onEnd?: () => void }
): Promise<void> {
  const clean = speakable(text);
  if (!clean) {
    callbacks?.onEnd?.();
    return;
  }
  const token = ++speechToken;
  callbacks?.onStart?.();
  try {
    await TextToSpeech.speak({ text: clean, lang: localeOf(language), rate: 0.95, pitch: 1, volume: 1 });
  } catch {
    // Voice for this language not installed, or interrupted by nativeStopSpeaking().
  }
  // Only the latest utterance reports its end (an interrupted one must not).
  if (token === speechToken) callbacks?.onEnd?.();
}

export function nativeStopSpeaking(): void {
  speechToken += 1;
  void TextToSpeech.stop().catch(() => undefined);
}

// ------------------------------------------------------------ wake word ("Kisan")

/** How phone recognizers commonly hear "Kisan" -> the spelling the assistant expects. */
const WAKE_VARIANTS: Record<string, string> = {
  kisan: 'kisan',
  urbankisan: 'kisan',
  kisaan: 'kisan',
  kissan: 'kisan',
  kishan: 'kisan',
  kisana: 'kisan',
  కిసాన్: 'కిసాన్',
  కిసాను: 'కిసాన్',
  किसान: 'किसान',
  किसन: 'किसान',
};

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The first recognizer alternative that contains the wake word, normalized and with
 * the wake word spelled canonically ("hi kishan" -> "hi kisan"); else null.
 */
export function findWakeText(matches: string[]): string | null {
  for (const match of matches) {
    const words = normalize(match).split(' ');
    if (words.some((word) => word in WAKE_VARIANTS)) {
      return words.map((word) => WAKE_VARIANTS[word] ?? word).join(' ');
    }
  }
  return null;
}

export async function ensureNativeSpeechPermission(): Promise<boolean> {
  try {
    await nativePermissionsReady();
    const { available } = await SpeechRecognition.available();
    if (!available) return false;
    let status = await SpeechRecognition.checkPermissions();
    if (status.speechRecognition !== 'granted') status = await SpeechRecognition.requestPermissions();
    return status.speechRecognition === 'granted';
  } catch {
    return false;
  }
}

export interface NativeWakeListener {
  stop: () => void;
}

/**
 * Keeps the phone's recognizer listening (restarting it after each pause) and calls
 * onWake with what was heard as soon as an utterance contains "Kisan", e.g.
 * "kisan" or "hi kisan" or "kisan tomato leaves are yellow".
 */
export function startNativeWakeListener(onWake: (heard: string) => void, onHeard?: (text: string) => void): NativeWakeListener {
  let running = true;
  let restartTimer: number | null = null;
  let lastStartAt = 0;
  const handles: PluginListenerHandle[] = [];

  const scheduleRestart = (delayMs: number) => {
    if (!running || restartTimer !== null) return;
    restartTimer = window.setTimeout(() => {
      restartTimer = null;
      void listen();
    }, delayMs);
  };

  const handleMatches = (matches: string[] | undefined) => {
    if (!running || !matches?.length) return;
    onHeard?.(matches[0]);
    const heard = findWakeText(matches);
    if (!heard) return;
    stop();
    onWake(heard);
  };

  const listen = async () => {
    if (!running || document.hidden) {
      scheduleRestart(1500);
      return;
    }
    try {
      const { listening } = await SpeechRecognition.isListening();
      if (listening || !running) return;
      // partialResults: matches stream in through the 'partialResults' listener.
      lastStartAt = Date.now();
      await SpeechRecognition.start({ language: 'en-IN', maxResults: 5, partialResults: true, popup: false });
    } catch {
      // "No match" / busy recognizer: try again shortly.
      scheduleRestart(900);
    }
  };

  // Self-healing: after a few seconds of silence the recognizer ends with an error and
  // sends no "stopped" event (also after a phone call or another use of the microphone),
  // so without this the wake word went deaf. Check often and start it again.
  const watchdog = window.setInterval(() => {
    if (!running || restartTimer !== null || document.hidden) return;
    if (Date.now() - lastStartAt < 2000) return; // a start is still settling
    void SpeechRecognition.isListening()
      .then(({ listening }) => {
        if (running && !listening && restartTimer === null) void listen();
      })
      .catch(() => undefined);
  }, 1500);

  void (async () => {
    handles.push(await SpeechRecognition.addListener('partialResults', (data) => handleMatches(data.matches)));
    handles.push(
      await SpeechRecognition.addListener('listeningState', (data) => {
        if (data.status === 'stopped') scheduleRestart(350);
      })
    );
    if (running) void listen();
  })();

  const stop = () => {
    if (!running) return;
    running = false;
    window.clearInterval(watchdog);
    if (restartTimer !== null) window.clearTimeout(restartTimer);
    restartTimer = null;
    handles.splice(0).forEach((handle) => void handle.remove());
    void SpeechRecognition.stop().catch(() => undefined);
  };

  return { stop };
}
