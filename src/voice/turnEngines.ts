/**
 * Turn-by-turn voice for Kisan when Gemini Live is not available:
 *   listen (phone recognizer / browser recognizer / recorded audio) ->
 *   answer (server fallback chain, or the phone's own AI offline) ->
 *   speak (phone voice / browser voice).
 */
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { nativeSpeak, nativeStopSpeaking } from '../native/nativeSpeech';
import { isNativeApp } from '../native/platform';
import type { LanguageCode } from '../types';
import { cancelPhoneAi, getAiMode, isPhoneAiReady, listenOnPhone, stopPhoneListening } from '../offline/offlineAi';
import type { OfflineChatTurn } from '../offline/handlers';

const offlineAsk: typeof import('../offline/handlers').offlineAsk = async (params) => (await import('../offline/handlers')).offlineAsk(params);
import { speakable } from '../utils/speakable';

export interface TurnVoiceEngine {
  /** Shown as the assistant status, e.g. "Backup AI" or "Phone AI (offline)". */
  label: string;
  ask: (question: string, language: LanguageCode, history: OfflineChatTurn[], onToken: (soFar: string) => void) => Promise<string>;
  /** Resolves with what the farmer said ('' when nothing was heard). */
  listen: (language: LanguageCode) => Promise<string>;
  speak: (text: string, language: LanguageCode, onEnd: () => void) => void;
  /** Stops listening, speaking and thinking at once. */
  stopAll: () => void;
}

const localeOf = (lang: LanguageCode) => (lang === 'te' ? 'te-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN');

// ------------------------------------------------------------------ listening

let nativeListenActive = false;

async function listenNative(language: LanguageCode): Promise<string> {
  // Never run two recognitions at once (the second one breaks both).
  if (nativeListenActive) await SpeechRecognition.stop().catch(() => undefined);
  nativeListenActive = true;
  try {
    const result = await SpeechRecognition.start({ language: localeOf(language), maxResults: 1, partialResults: false, popup: false });
    return result?.matches?.[0]?.trim() || '';
  } catch {
    return '';
  } finally {
    nativeListenActive = false;
  }
}

/**
 * Offline: the phone model listens (any language, Telugu included). Android's own
 * recognizer needs a downloaded offline pack per language and has none for Telugu.
 */
async function listenOffline(language: LanguageCode): Promise<string> {
  if (await isPhoneAiReady()) return listenOnPhone(language);
  return listenNative(language);
}

type BrowserRecognition = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
};

let activeBrowserRecognition: BrowserRecognition | null = null;
let activeRecorderStop: (() => void) | null = null;

function browserRecognitionClass(): (new () => BrowserRecognition) | null {
  const w = window as unknown as { SpeechRecognition?: new () => BrowserRecognition; webkitSpeechRecognition?: new () => BrowserRecognition };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function listenBrowser(language: LanguageCode): Promise<string> {
  const Recognition = browserRecognitionClass();
  if (!Recognition) return listenByRecording();
  return new Promise((resolve) => {
    const recognition = new Recognition();
    activeBrowserRecognition = recognition;
    recognition.lang = localeOf(language);
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;
    let heard = '';
    let usedRecorder = false;
    recognition.onresult = (event) => {
      heard = event.results[0]?.[0]?.transcript?.trim() || '';
    };
    recognition.onerror = (event) => {
      // "network" / "service-not-allowed": the browser recognizer is unusable; record instead.
      if (/network|service-not-allowed|not-allowed|language-not-supported/.test(event.error) && !usedRecorder) {
        usedRecorder = true;
        void listenByRecording().then(resolve);
      }
    };
    recognition.onend = () => {
      if (activeBrowserRecognition === recognition) activeBrowserRecognition = null;
      if (!usedRecorder) resolve(heard);
    };
    try {
      recognition.start();
    } catch {
      usedRecorder = true;
      void listenByRecording().then(resolve);
    }
  });
}

/** Records one utterance (stops after silence) and lets the server transcribe it (Gemini, then Whisper). */
async function listenByRecording(): Promise<string> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return '';
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    return '';
  }
  const audioContext = new AudioContext();
  const analyser = audioContext.createAnalyser();
  analyser.fftSize = 1024;
  audioContext.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data);

  const blob = await new Promise<Blob>((resolve) => {
    let spoke = false;
    let quietSince = 0;
    const startedAt = Date.now();
    const finish = () => {
      window.clearInterval(timer);
      if (recorder.state !== 'inactive') recorder.stop();
    };
    activeRecorderStop = finish;
    recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
    const timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
      const now = Date.now();
      if (rms > 0.02) {
        spoke = true;
        quietSince = 0;
      } else if (spoke) {
        quietSince ||= now;
        if (now - quietSince > 1100) finish();
      }
      if ((!spoke && now - startedAt > 7000) || now - startedAt > 15000) finish();
    }, 100);
    recorder.start();
  });
  activeRecorderStop = null;
  stream.getTracks().forEach((track) => track.stop());
  void audioContext.close().catch(() => undefined);
  if (blob.size < 2000) return '';

  const base64 = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.readAsDataURL(blob);
  });
  try {
    const response = await fetch('/api/public-ai/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64: base64, mimeType: blob.type.split(';')[0] || 'audio/webm' }),
    });
    const data = (await response.json()) as { transcript?: string };
    return response.ok ? data.transcript?.trim() || '' : '';
  } catch {
    return '';
  }
}

function stopListening() {
  if (isNativeApp) {
    void SpeechRecognition.stop().catch(() => undefined);
    stopPhoneListening();
  }
  try {
    activeBrowserRecognition?.abort();
  } catch {
    // already stopped
  }
  activeBrowserRecognition = null;
  activeRecorderStop?.();
}

// ------------------------------------------------------------------- speaking

function speakBrowser(text: string, language: LanguageCode, onEnd: () => void) {
  const clean = speakable(text);
  if (!clean || !('speechSynthesis' in window)) {
    onEnd();
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = localeOf(language);
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(localeOf(language).slice(0, 2)));
  if (voice) utterance.voice = voice;
  utterance.rate = 0.95;
  let ended = false;
  const done = () => {
    if (ended) return;
    ended = true;
    onEnd();
  };
  utterance.onend = done;
  utterance.onerror = done;
  // Some browsers never fire onend for missing voices: continue anyway.
  window.setTimeout(done, Math.min(60_000, 2500 + clean.length * 90));
  window.speechSynthesis.speak(utterance);
}

function speak(text: string, language: LanguageCode, onEnd: () => void) {
  if (isNativeApp) void nativeSpeak(text, language, { onEnd });
  else speakBrowser(text, language, onEnd);
}

function stopSpeaking() {
  if (isNativeApp) nativeStopSpeaking();
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

// -------------------------------------------------------------------- answers

let cloudController: AbortController | null = null;

async function askCloud(question: string, language: LanguageCode, history: OfflineChatTurn[]): Promise<string> {
  cloudController?.abort();
  const controller = new AbortController();
  cloudController = controller;
  const response = await fetch('/api/public-ai/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, language, history: history.slice(-6) }),
    signal: controller.signal,
  });
  const data = (await response.json()) as { answer?: string; error?: string };
  if (!response.ok || !data.answer) throw new Error(data.error || 'No answer.');
  return data.answer;
}

const sharedStop = () => {
  stopListening();
  stopSpeaking();
  cloudController?.abort();
  cancelPhoneAi();
};

/** Online backup: the server's fallback chain answers; the phone AI if that fails too. */
export const cloudTurnEngine: TurnVoiceEngine = {
  label: 'Backup AI',
  async ask(question, language, history, onToken) {
    try {
      return await askCloud(question, language, history);
    } catch (error) {
      if (getAiMode() !== 'cloud' && (await isPhoneAiReady())) return offlineAsk({ question, language, history, onToken });
      throw error;
    }
  },
  listen: (language) => (isNativeApp ? listenNative(language) : listenBrowser(language)),
  speak,
  stopAll: sharedStop,
};

/** Offline: everything on the phone. */
export const phoneTurnEngine: TurnVoiceEngine = {
  label: 'Phone AI (offline)',
  ask: (question, language, history, onToken) => offlineAsk({ question, language, history, onToken }),
  listen: listenOffline,
  speak,
  stopAll: sharedStop,
};
