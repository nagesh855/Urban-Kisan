import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useVoiceAssistant, type VoiceState } from '../context/VoiceAssistantContext';
import { isNativeApp } from '../native/platform';

/**
 * Kisan voice assistant panel (homepage, /ask-ai and the "AI Copilot" dialog).
 * The conversation itself (Gemini Live over /api/live, microphone, playback, wake word,
 * app-control tools) lives in VoiceAssistantProvider, so it continues across pages and
 * every copy of this panel shows the same single session.
 */
export function AskAiPage({ embedded = false }: { embedded?: boolean; showAvatar?: boolean }) {
  const {
    voiceState,
    active,
    messages,
    error,
    liveStatus,
    permissionStatus,
    currentLanguage,
    wakeStatus,
    wakeHeard,
    needsTap,
    sendText,
  } = useVoiceAssistant();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [textInput, setTextInput] = useState('');

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [messages]);

  const statusText: Record<VoiceState, string> = {
    idle: '“కిసాన్” అని పిలవండి',
    listening: 'కిసాన్ వింటోంది…',
    processing: 'కనెక్ట్ అవుతోంది / పని చేస్తోంది…',
    speaking: 'కిసాన్ మాట్లాడుతోంది',
    error: 'వాయిస్ సహాయకుడికి సమస్య వచ్చింది',
  };

  const icon =
    voiceState === 'listening' ? '🎙️'
    : voiceState === 'speaking' ? '🔊'
    : voiceState === 'processing' ? '⏳'
    : voiceState === 'error' ? '⚠️'
    : '🌾';

  return (
    <div className={`w-full ${embedded ? '' : 'min-h-screen bg-slate-50 px-3 py-4 sm:px-4 sm:py-8'}`}>
      <div className="mx-auto max-w-3xl">
        <div className="overflow-hidden rounded-2xl border border-green-100 bg-white shadow-sm">
          <div className={`bg-gradient-to-r from-green-700 to-emerald-600 text-white ${embedded ? 'px-4 py-3 sm:px-5' : 'p-5 sm:p-6'}`}>
            <h2 className={embedded ? 'text-lg font-bold' : 'text-xl font-bold'}>UrbanKisan AI Live Assistant</h2>
            <p className={embedded ? 'text-xs text-green-50' : 'text-sm text-green-50'}>తెలుగులో మాట్లాడే మీ వ్యవసాయ సహాయకుడు</p>
          </div>

          <div className={embedded ? 'p-3 sm:p-4' : 'p-4 sm:p-5'}>
            <div className={`mb-3 rounded-xl bg-green-50 text-center ${embedded ? 'p-2 sm:p-3' : 'p-4'}`}>
              <div className={embedded ? 'mb-1 text-xl' : 'mb-2 text-3xl'}>{icon}</div>
              <p className="text-sm font-semibold text-green-900">{statusText[voiceState]}</p>
              <p className="mt-1 text-xs text-gray-600">
                {permissionStatus} · {liveStatus}
              </p>
              <p className="mt-1 text-xs font-semibold text-green-800">
                {currentLanguage === 'te' ? 'తెలుగు' : currentLanguage === 'hi' ? 'हिन्दी' : 'English'}
              </p>
              {isNativeApp && (
                <Link to="/offline-ai" className="mt-1 inline-block text-xs font-semibold text-green-700 underline">
                  ⚙️ Offline AI (works without internet)
                </Link>
              )}
              <p className={`font-medium text-green-900 ${embedded ? 'mt-1 text-xs leading-5' : 'mt-3 text-sm'}`}>
                {active
                  ? 'మీ ప్రశ్న అడగండి, లేదా “కెమెరా తెరువు”, “ఫోటో తీయి”, “వాతావరణం” అని చెప్పండి. ముగించడానికి “బాయ్”, “ధన్యవాదాలు” లేదా “థ్యాంక్ యూ” అని చెప్పండి.'
                  : wakeStatus === 'denied'
                    ? 'మైక్రోఫోన్ అనుమతి లేదు. కిసాన్ మీ మాట వినాలంటే ఈ సైట్‌కు మైక్ అనుమతి ఇవ్వండి.'
                    : '“కిసాన్” అని పిలవండి; అవతరించిన తర్వాతే కిసాన్ మాట్లాడుతుంది.'}
              </p>
              {!active && wakeStatus === 'waiting' && (
                <p className="mt-2 text-xs text-gray-600">
                  🎙️ “కిసాన్” కోసం వింటోంది…{wakeHeard ? ` చివరగా విన్నది: “${wakeHeard}”` : ''}
                </p>
              )}
              {needsTap && (
                <p className="mt-2 text-sm font-semibold text-amber-800">
                  👆 కిసాన్ మాట్లాడాలంటే పేజీ మీద ఒకసారి నొక్కండి (బ్రౌజర్ సౌండ్ అనుమతి).
                </p>
              )}
            </div>

            {error && (
              <div role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {error}
              </div>
            )}

            <div className={`space-y-2 overflow-y-auto pr-1 ${embedded ? 'h-[280px]' : 'max-h-[420px]'}`}>
              {messages.length === 0 ? (
                <div className={`text-center text-sm text-gray-500 ${embedded ? 'py-6' : 'py-8'}`}>
                  “కిసాన్” అని పిలిచి, మీ ప్రశ్న తెలుగులో అడగండి.
                </div>
              ) : (
                messages.map((message) => (
                  <div
                    key={message.id}
                    className={`rounded-xl p-3 ${message.role === 'user' ? 'ml-6 bg-blue-50' : 'mr-6 bg-green-50'}`}
                  >
                    <p className="mb-1 text-xs font-semibold text-gray-500">
                      {message.role === 'user' ? 'You' : 'Kisan'}
                    </p>
                    <p className="whitespace-pre-wrap text-sm leading-6 text-gray-800">{message.text}</p>
                  </div>
                ))
              )}
              <div ref={messagesEndRef} />
            </div>

            <form
              className="mt-3 flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (!textInput.trim()) return;
                sendText(textInput);
                setTextInput('');
              }}
            >
              <input
                value={textInput}
                onChange={(event) => setTextInput(event.target.value)}
                placeholder="Kisan question..."
                aria-label="Type a question for Kisan"
                className="min-w-0 flex-1 rounded-xl border border-emerald-200 px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              />
              <button
                type="submit"
                className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Send
              </button>
            </form>

            <p className="mt-5 border-t pt-4 text-center text-xs text-gray-500">
              “కిసాన్” అని పిలిచినప్పుడు మాత్రమే కిసాన్ పలుకుతుంది. “బాయ్”, “ధన్యవాదాలు” లేదా “థ్యాంక్ యూ” అనగానే సంభాషణ ఆటోమేటిక్‌గా ముగుస్తుంది.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
