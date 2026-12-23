import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { isNativeApp } from '../native/platform';
import { nativeSpeak, nativeStopSpeaking } from '../native/nativeSpeech';
import type { LanguageCode } from '../types';

const CHOSEN_KEY = 'urbankisan:language-chosen';

const OPTIONS: Array<{ code: LanguageCode; label: string; prompt: string; confirm: string; emoji: string }> = [
  {
    code: 'te',
    label: 'తెలుగు',
    prompt: 'మీ భాషను ఎంచుకోండి. తెలుగు కోసం మొదటి బటన్ నొక్కండి.',
    confirm: 'సరే రైతు గారు, ఇకపై అన్నీ తెలుగులోనే. ఏదైనా అడగాలంటే “హే కిసాన్” అని పిలవండి.',
    emoji: '🌾',
  },
  {
    code: 'hi',
    label: 'हिन्दी',
    prompt: 'अपनी भाषा चुनें। हिंदी के लिए दूसरा बटन दबाएँ।',
    confirm: 'ठीक है किसान भाई, अब सब कुछ हिंदी में होगा। कुछ पूछना हो तो “हे किसान” बोलिए।',
    emoji: '🌱',
  },
  {
    code: 'en',
    label: 'English',
    prompt: 'Choose your language. For English, press the third button.',
    confirm: 'Okay farmer, everything will be in English now. To ask anything, just say “Hey Kisan”.',
    emoji: '🍃',
  },
];

function hasChosen(): boolean {
  try {
    return window.localStorage.getItem(CHOSEN_KEY) === '1';
  } catch {
    return true;
  }
}

async function say(text: string, language: LanguageCode): Promise<void> {
  if (isNativeApp) {
    await nativeSpeak(text, language);
    return;
  }
  if (!('speechSynthesis' in window)) return;
  await new Promise<void>((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language === 'te' ? 'te-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
    utterance.rate = 0.95;
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.setTimeout(resolve, 9000);
    window.speechSynthesis.speak(utterance);
  });
}

/**
 * First launch: the farmer picks a language (spoken aloud in all three, big buttons).
 * The app, Kisan's voice and every AI answer then use only that language. The rest of
 * the app (and Kisan) starts only after the choice, so nothing talks over this screen.
 */
export function LanguageGate({ children }: { children: ReactNode }) {
  const { setLanguage } = useLanguage();
  const [chosen, setChosen] = useState(hasChosen);
  const [confirming, setConfirming] = useState<LanguageCode | null>(null);
  const spokeRef = useRef(false);

  useEffect(() => {
    if (chosen || spokeRef.current) return;
    spokeRef.current = true;
    let cancelled = false;
    // Browsers only allow sound after a tap; the phone app can speak right away.
    if (isNativeApp) {
      void (async () => {
        for (const option of OPTIONS) {
          if (cancelled) return;
          await say(option.prompt, option.code);
        }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [chosen]);

  if (chosen) return <>{children}</>;

  const choose = async (code: LanguageCode) => {
    if (confirming) return;
    if (isNativeApp) nativeStopSpeaking();
    else if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setConfirming(code);
    setLanguage(code);
    try {
      window.localStorage.setItem(CHOSEN_KEY, '1');
    } catch {
      // Without storage the farmer is simply asked again next time.
    }
    const option = OPTIONS.find((item) => item.code === code)!;
    await say(option.confirm, code);
    setChosen(true);
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-emerald-50 to-amber-50 px-6 py-10">
      <div className="mb-2 text-6xl" aria-hidden="true">🧑‍🌾</div>
      <h1 className="text-center text-2xl font-extrabold text-emerald-900">UrbanKisan AI</h1>
      <p className="mt-3 text-center text-lg font-semibold leading-8 text-emerald-900">
        మీ భాషను ఎంచుకోండి
        <br />
        अपनी भाषा चुनें
        <br />
        Choose your language
      </p>
      <div className="mt-8 flex w-full max-w-sm flex-col gap-4">
        {OPTIONS.map((option) => (
          <button
            key={option.code}
            type="button"
            onClick={() => void choose(option.code)}
            disabled={Boolean(confirming)}
            className={`flex min-h-20 items-center justify-center gap-4 rounded-3xl px-6 text-3xl font-extrabold shadow-lg transition active:scale-95 ${
              confirming === option.code
                ? 'bg-emerald-700 text-white ring-4 ring-emerald-300'
                : 'bg-white text-emerald-900 hover:bg-emerald-100'
            } ${confirming && confirming !== option.code ? 'opacity-40' : ''}`}
          >
            <span aria-hidden="true">{option.emoji}</span>
            {option.label}
          </button>
        ))}
      </div>
      <p className="mt-8 text-center text-sm text-emerald-800">🔊 👆</p>
    </div>
  );
}
