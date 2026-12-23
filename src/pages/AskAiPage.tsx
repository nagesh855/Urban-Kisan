import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useVoiceAssistant } from '../context/VoiceAssistantContext';
import { useLanguage } from '../context/LanguageContext';
import { isNativeApp } from '../native/platform';
import type { LanguageCode } from '../types';

const TEXT: Record<LanguageCode, {
  title: string;
  call: string;
  examples: string;
  listening: string;
  denied: string;
  offline: string;
  offlineLink: string;
}> = {
  te: {
    title: 'మీ వ్యవసాయ మిత్రుడు కిసాన్',
    call: '“హే కిసాన్” అని పిలవండి',
    examples: 'ఉదాహరణ: “హే కిసాన్, టమాటా ఆకులు పసుపు రంగులోకి మారుతున్నాయి” · “హే కిసాన్, ఈ రోజు వర్షం వస్తుందా?”',
    listening: '“కిసాన్” కోసం వింటోంది',
    denied: 'మైక్రోఫోన్ అనుమతి లేదు. కిసాన్ మీ మాట వినాలంటే ఫోన్ సెట్టింగ్స్‌లో మైక్ అనుమతి ఇవ్వండి.',
    offline: 'ఇంటర్నెట్ లేదు. మొబైల్ డేటా ఆన్ చేస్తే వేగంగా చెబుతాను; లేకపోతే ఫోన్ AI తో నెమ్మదిగా చెబుతాను.',
    offlineLink: 'ఆఫ్‌లైన్ AI సెట్టింగ్స్',
  },
  hi: {
    title: 'आपका खेती साथी किसान',
    call: '“हे किसान” बोलिए',
    examples: 'उदाहरण: “हे किसान, टमाटर के पत्ते पीले हो रहे हैं” · “हे किसान, आज बारिश होगी?”',
    listening: '“किसान” के लिए सुन रहा है',
    denied: 'माइक्रोफ़ोन की अनुमति नहीं है। फ़ोन सेटिंग में माइक की अनुमति दें।',
    offline: 'इंटरनेट नहीं है। मोबाइल डेटा चालू करें तो जल्दी जवाब मिलेगा; नहीं तो फ़ोन AI धीरे जवाब देगा।',
    offlineLink: 'ऑफ़लाइन AI सेटिंग',
  },
  en: {
    title: 'Kisan, your farming friend',
    call: 'Say “Hey Kisan”',
    examples: 'For example: “Hey Kisan, my tomato leaves are turning yellow” · “Hey Kisan, will it rain today?”',
    listening: 'Listening for “Kisan”',
    denied: 'No microphone permission. Allow the microphone in phone settings so Kisan can hear you.',
    offline: 'No internet. Turn on mobile data for fast answers; otherwise the phone AI answers slowly.',
    offlineLink: 'Offline AI settings',
  },
};

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/**
 * Kisan welcome card (homepage and /ask-ai). Talking happens by voice only: the farmer
 * says "Hey Kisan" and the full-screen call with Kisan opens (KisanCallScreen).
 */
export function AskAiPage({ embedded = false }: { embedded?: boolean; showAvatar?: boolean }) {
  const { wakeStatus, needsTap, error, active } = useVoiceAssistant();
  const { language } = useLanguage();
  const t = TEXT[language] ?? TEXT.en;
  const online = useOnline();

  return (
    <div className={`w-full ${embedded ? '' : 'min-h-screen bg-slate-50 px-3 py-6 sm:px-4 sm:py-10'}`}>
      <div className="mx-auto max-w-3xl overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-800 to-emerald-950 p-6 text-center text-white shadow-lg sm:p-8">
        <img
          src="/image/avatar/avatar-base.png"
          alt=""
          className="mx-auto h-28 w-28 rounded-full bg-black object-cover shadow-xl ring-4 ring-emerald-400/40"
          style={{ objectPosition: '55% 45%' }}
        />
        <p className="mt-3 text-sm font-semibold text-emerald-200">{t.title}</p>
        <p className="mt-2 text-3xl font-extrabold leading-tight sm:text-4xl">🎙️ {t.call}</p>
        {!active && wakeStatus === 'waiting' && (
          <p className="mt-3 flex items-center justify-center gap-2 text-sm text-emerald-100">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-300" />
            </span>
            {t.listening}
          </p>
        )}
        <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-emerald-100/90">{t.examples}</p>
        {!online && <p className="mx-auto mt-4 max-w-xl rounded-xl bg-amber-500/20 p-3 text-sm font-semibold text-amber-100">📶 {t.offline}</p>}
        {wakeStatus === 'denied' && <p className="mx-auto mt-4 max-w-xl rounded-xl bg-red-500/20 p-3 text-sm text-red-100">{t.denied}</p>}
        {error && !active && <p className="mx-auto mt-4 max-w-xl rounded-xl bg-red-500/20 p-3 text-sm text-red-100">{error}</p>}
        {needsTap && <p className="mt-3 text-sm font-semibold text-amber-200">👆</p>}
        {isNativeApp && (
          <Link to="/offline-ai" className="mt-4 inline-block text-xs font-semibold text-emerald-200 underline">
            ⚙️ {t.offlineLink}
          </Link>
        )}
      </div>
    </div>
  );
}
