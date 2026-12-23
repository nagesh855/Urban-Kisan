import { useEffect, useRef } from 'react';
import { PhoneOff } from 'lucide-react';
import type { LanguageCode } from '../types';

export type CallVoiceState = 'idle' | 'listening' | 'processing' | 'speaking' | 'error';

interface CallMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
}

const TEXT: Record<LanguageCode, { status: Record<CallVoiceState, string>; you: string; end: string; offline: string; hint: string }> = {
  te: {
    status: {
      idle: 'కిసాన్',
      listening: 'వింటున్నాను… మాట్లాడండి',
      processing: 'ఆలోచిస్తున్నాను…',
      speaking: 'చెబుతున్నాను…',
      error: 'సమస్య వచ్చింది',
    },
    you: 'మీరు',
    end: 'ముగించు',
    offline: 'ఇంటర్నెట్ లేదు · ఫోన్ AI (నెమ్మదిగా)',
    hint: 'ముగించడానికి “బై” లేదా “ధన్యవాదాలు” అనండి',
  },
  hi: {
    status: {
      idle: 'किसान',
      listening: 'सुन रहा हूँ… बोलिए',
      processing: 'सोच रहा हूँ…',
      speaking: 'बता रहा हूँ…',
      error: 'समस्या आई',
    },
    you: 'आप',
    end: 'खत्म करें',
    offline: 'इंटरनेट नहीं · फ़ोन AI (धीमा)',
    hint: 'खत्म करने के लिए “बाय” या “धन्यवाद” कहें',
  },
  en: {
    status: {
      idle: 'Kisan',
      listening: 'Listening… please speak',
      processing: 'Thinking…',
      speaking: 'Speaking…',
      error: 'Something went wrong',
    },
    you: 'You',
    end: 'End',
    offline: 'No internet · phone AI (slower)',
    hint: 'Say “bye” or “thank you” to finish',
  },
};

/**
 * Talking to Kisan feels like a video call with a person: the avatar (drawn large by
 * UrbanFarmingAssistant) sits on top, Kisan's words appear as big captions below it, the
 * farmer's last sentence in small text, and one red button ends the call.
 */
export function KisanCallScreen({
  voiceState,
  messages,
  language,
  offline,
  error,
  onEnd,
}: {
  voiceState: CallVoiceState;
  messages: CallMessage[];
  language: LanguageCode;
  offline: boolean;
  error: string;
  onEnd: () => void;
}) {
  const t = TEXT[language] ?? TEXT.en;
  const lastUser = [...messages].reverse().find((message) => message.role === 'user');
  const lastKisan = [...messages].reverse().find((message) => message.role === 'assistant');
  const captionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    captionRef.current?.scrollTo({ top: captionRef.current.scrollHeight, behavior: 'smooth' });
  }, [lastKisan?.text]);

  return (
    <div
      className="fixed inset-0 z-[65] flex flex-col items-center bg-gradient-to-b from-emerald-950 via-emerald-900 to-[#2b1d14] px-5 text-white"
      data-voice-ignore=""
      role="dialog"
      aria-modal="true"
      aria-label="Kisan"
    >
      {/* Space for the large avatar (rendered above this screen). */}
      <div className="h-[calc(9vh+14rem)] shrink-0 sm:h-[calc(9vh+17rem)]" />

      <p className="text-2xl font-extrabold tracking-wide">Kisan</p>
      <div className="mt-1 flex items-center gap-2 text-base font-semibold text-emerald-100">
        {voiceState === 'listening' && (
          <span className="relative flex h-3 w-3">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-75" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-300" />
          </span>
        )}
        {voiceState === 'processing' && <span className="animate-pulse">⏳</span>}
        <span>{t.status[voiceState]}</span>
      </div>
      {offline && <p className="mt-1 rounded-full bg-amber-500/20 px-3 py-0.5 text-xs font-semibold text-amber-200">{t.offline}</p>}

      <div ref={captionRef} className="mt-5 w-full max-w-xl flex-1 overflow-y-auto pb-4 text-center">
        {lastUser && (
          <p className="mb-3 text-sm leading-6 text-emerald-200/80">
            {t.you}: “{lastUser.text}”
          </p>
        )}
        {lastKisan && <p className="text-xl font-semibold leading-9 sm:text-2xl">{lastKisan.text}</p>}
        {error && <p className="mt-4 rounded-xl bg-red-500/20 p-3 text-base text-red-100">{error}</p>}
      </div>

      <div className="flex shrink-0 flex-col items-center gap-2 pb-8 pt-2">
        <button
          type="button"
          onClick={onEnd}
          aria-label={t.end}
          className="flex h-20 w-20 items-center justify-center rounded-full bg-red-600 shadow-xl shadow-black/40 transition active:scale-95 hover:bg-red-700"
        >
          <PhoneOff className="h-9 w-9" aria-hidden="true" />
        </button>
        <span className="text-sm font-semibold">{t.end}</span>
        <span className="text-xs text-emerald-200/70">{t.hint}</span>
      </div>
    </div>
  );
}
