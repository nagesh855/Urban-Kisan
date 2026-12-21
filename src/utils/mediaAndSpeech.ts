import type { LanguageCode } from '../types';
import { isNativeApp } from '../native/platform';
import { nativeSpeak, nativeStopSpeaking } from '../native/nativeSpeech';
import { speakable } from './speakable';

export function getSpeechLocale(language: LanguageCode): string {
  switch (language) {
    case 'te':
      return 'te-IN';
    case 'hi':
      return 'hi-IN';
    case 'en':
    default:
      return 'en-IN';
  }
}

export function stopSpeaking(): void {
  if (isNativeApp) nativeStopSpeaking();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function speakText(
  text: string,
  language: LanguageCode,
  callbacks?: { onStart?: () => void; onEnd?: () => void }
): boolean {
  if (isNativeApp) {
    // Android WebView has no working speechSynthesis: use the phone's TTS engine.
    if (!text.trim()) return false;
    void nativeSpeak(text, language, callbacks);
    return true;
  }
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }

  const cleanText = speakable(text);
  if (!cleanText) return false;

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(cleanText);
  const locale = getSpeechLocale(language);
  utterance.lang = locale;
  utterance.rate = 0.95;

  const voices = window.speechSynthesis.getVoices();
  const langPrefix = locale.split('-')[0].toLowerCase();
  const matchingVoices = voices.filter((v) => {
    const voiceLang = v.lang.toLowerCase();
    return voiceLang === locale.toLowerCase() || voiceLang.startsWith(langPrefix);
  });
  const exactVoice =
    matchingVoices.find((v) =>
      /male|man|boy|hemant|ravi|venkat|madhur|david|mark|daniel/i.test(v.name)
    ) ||
    matchingVoices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ||
    matchingVoices[0];
  if (exactVoice) {
    utterance.voice = exactVoice;
  }

  utterance.onstart = () => {
    callbacks?.onStart?.();
  };
  utterance.onend = () => {
    callbacks?.onEnd?.();
  };
  utterance.onerror = () => {
    callbacks?.onEnd?.();
  };

  window.speechSynthesis.speak(utterance);
  return true;
}

export async function compressImageToDataUrl(file: File, maxDimension = 1024): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image file.'));
      el.src = objectUrl;
    });

    let { width, height } = img;
    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not process image in browser.');
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
