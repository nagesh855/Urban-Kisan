import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { isNativeApp } from '../native/platform';
import {
  MODEL_NAME,
  MODEL_SIZE_BYTES,
  OfflineAi,
  forgetPhoneAiStatus,
  generateOnPhone,
  getAiMode,
  setAiMode,
  type AiMode,
  type OfflineAiStatus,
  loadPhoneAi,
} from '../offline/offlineAi';
import { offlineAsk } from '../offline/handlers';
import { useLanguage } from '../context/LanguageContext';

const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(2)} GB`;

const MODES: Array<{ id: AiMode; title: string; detail: string }> = [
  {
    id: 'auto',
    title: 'Automatic (recommended)',
    detail: 'Gemini when online. Phone AI when there is no internet or Gemini fails.',
  },
  {
    id: 'phone',
    title: 'Phone AI only',
    detail: 'Always use the AI on this phone. Works in airplane mode.',
  },
  {
    id: 'cloud',
    title: 'Gemini only',
    detail: 'Always use the online Gemini AI (needs internet).',
  },
];

/** Offline AI settings: download the model, load it, choose the mode, test it. */
export function OfflineAiPage() {
  const { language } = useLanguage();
  const [status, setStatus] = useState<OfflineAiStatus | null>(null);
  const [mode, setMode] = useState<AiMode>(getAiMode());
  const [progress, setProgress] = useState<{ bytes: number; total: number } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState('My tomato leaves are turning yellow. What should I do?');
  const [answer, setAnswer] = useState('');
  const [timing, setTiming] = useState('');

  const refresh = useCallback(async () => {
    if (!isNativeApp) return;
    try {
      const next = await OfflineAi.status();
      setStatus(next);
      forgetPhoneAiStatus();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not read the offline AI status.');
    }
  }, []);

  useEffect(() => {
    if (!isNativeApp) return;
    void refresh();
    const handlePromise = OfflineAi.addListener('downloadProgress', (data) => {
      if (data.error) {
        setMessage(data.error);
        setProgress(null);
        void refresh();
        return;
      }
      setProgress({ bytes: data.bytes, total: data.total || MODEL_SIZE_BYTES });
      if (data.done) {
        setProgress(null);
        setMessage('Download complete. Tap "Load AI" to start it.');
        void refresh();
      }
    });
    return () => {
      void handlePromise.then((handle) => handle.remove());
    };
  }, [refresh]);

  const chooseMode = (next: AiMode) => {
    setAiMode(next);
    setMode(next);
  };

  const startDownload = async () => {
    setMessage('Downloading… keep the app open and stay on Wi‑Fi.');
    try {
      await OfflineAi.download();
      setProgress({ bytes: status?.partialBytes || 0, total: MODEL_SIZE_BYTES });
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Download could not start.');
    }
  };

  const loadModel = async () => {
    setBusy(true);
    setMessage('Loading the AI into memory… this takes 10–40 seconds the first time.');
    const started = performance.now();
    try {
      const result = await loadPhoneAi();
      setMessage(`Phone AI ready (${result.backend.toUpperCase()}) in ${((performance.now() - started) / 1000).toFixed(1)} s.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not load the AI.');
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  const runTest = async () => {
    setBusy(true);
    setAnswer('');
    setTiming('');
    const started = performance.now();
    let firstToken = 0;
    try {
      const text = await offlineAsk({
        question,
        language,
        onToken: (soFar) => {
          if (!firstToken) firstToken = performance.now();
          setAnswer(soFar);
        },
      });
      setAnswer(text);
      const total = (performance.now() - started) / 1000;
      const first = firstToken ? (firstToken - started) / 1000 : total;
      setTiming(`First words after ${first.toFixed(1)} s · full answer in ${total.toFixed(1)} s`);
    } catch (err) {
      setAnswer(err instanceof Error ? err.message : 'The AI could not answer.');
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  const quickCheck = async () => {
    setBusy(true);
    setAnswer('');
    const started = performance.now();
    try {
      const text = await generateOnPhone({ system: 'Reply in one short sentence.', prompt: 'Say hello to a farmer.', maxTokens: 40 });
      setAnswer(text);
      setTiming(`Answered in ${((performance.now() - started) / 1000).toFixed(1)} s`);
    } catch (err) {
      setAnswer(err instanceof Error ? err.message : 'The AI could not answer.');
    } finally {
      setBusy(false);
    }
  };

  const removeModel = async () => {
    if (!window.confirm('Delete the offline AI model from this phone? You will need to download it again.')) return;
    await OfflineAi.deleteModel();
    setMessage('Offline AI model deleted.');
    void refresh();
  };

  if (!isNativeApp) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-8">
        <div className="mx-auto max-w-2xl rounded-2xl border border-green-100 bg-white p-6 shadow-sm">
          <h1 className="text-xl font-bold text-green-900">Offline AI</h1>
          <p className="mt-2 text-sm text-gray-700">
            The offline AI runs inside the UrbanKisan Android app. Install the app on your phone to use Kisan, plant scan
            and farming advice without internet.
          </p>
          <Link to="/" className="mt-4 inline-block text-sm font-semibold text-green-700 underline">
            Back
          </Link>
        </div>
      </div>
    );
  }

  const present = status?.modelPresent;
  const lowRam = status && status.deviceRamMb > 0 && status.deviceRamMb < 5500;
  const pct = progress ? Math.min(100, Math.round((progress.bytes / progress.total) * 100)) : 0;

  return (
    <div className="min-h-screen bg-slate-50 px-3 py-4 sm:px-4 sm:py-8">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="overflow-hidden rounded-2xl border border-green-100 bg-white shadow-sm">
          <div className="bg-gradient-to-r from-green-700 to-emerald-600 p-5 text-white">
            <h1 className="text-xl font-bold">Offline AI · ఆఫ్‌లైన్ AI</h1>
            <p className="text-sm text-green-50">
              {MODEL_NAME} runs on this phone, so Kisan, plant scan and advice work with no internet.
            </p>
          </div>

          <div className="space-y-3 p-5 text-sm">
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-green-50 p-3 text-green-900">
              <span>Model</span>
              <span className="font-semibold">
                {present ? `Downloaded (${gb(status!.modelBytes)})` : status?.partialBytes ? `Partly downloaded (${gb(status.partialBytes)})` : 'Not downloaded'}
              </span>
              <span>AI engine</span>
              <span className="font-semibold">
                {status?.loading ? 'Loading…' : status?.loaded ? `Running on ${status.backend.toUpperCase()}` : 'Not loaded'}
              </span>
              <span>Phone memory</span>
              <span className="font-semibold">{status ? `${(status.deviceRamMb / 1024).toFixed(1)} GB` : '…'}</span>
            </div>

            {lowRam && (
              <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
                This phone has less than 6 GB of memory. The offline AI may be slow or close other apps.
              </p>
            )}

            {progress && (
              <div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-gray-200">
                  <div className="h-3 bg-green-600 transition-all" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1 text-xs text-gray-600">
                  {gb(progress.bytes)} of {gb(progress.total)} ({pct}%)
                </p>
              </div>
            )}

            {message && <p className="rounded-lg bg-slate-100 p-3 text-slate-800">{message}</p>}

            <div className="flex flex-wrap gap-2">
              {!present && !progress && (
                <button type="button" onClick={startDownload} className="rounded-lg bg-green-700 px-4 py-2 font-semibold text-white">
                  {status?.partialBytes ? 'Resume download' : `Download AI (${gb(MODEL_SIZE_BYTES)}, one time)`}
                </button>
              )}
              {progress && (
                <button type="button" onClick={() => void OfflineAi.cancelDownload()} className="rounded-lg border border-gray-300 px-4 py-2 font-semibold">
                  Pause download
                </button>
              )}
              {present && !status?.loaded && (
                <button type="button" disabled={busy} onClick={loadModel} className="rounded-lg bg-green-700 px-4 py-2 font-semibold text-white disabled:opacity-50">
                  Load AI
                </button>
              )}
              {present && (
                <button type="button" disabled={busy} onClick={quickCheck} className="rounded-lg border border-green-700 px-4 py-2 font-semibold text-green-800 disabled:opacity-50">
                  Quick check
                </button>
              )}
              {present && (
                <button type="button" disabled={busy} onClick={removeModel} className="rounded-lg border border-red-300 px-4 py-2 font-semibold text-red-700 disabled:opacity-50">
                  Delete model
                </button>
              )}
              <button type="button" onClick={() => void refresh()} className="rounded-lg border border-gray-300 px-4 py-2 font-semibold">
                Refresh
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-green-100 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-green-900">Which AI should answer?</h2>
          <div className="mt-3 space-y-2">
            {MODES.map((item) => (
              <label key={item.id} className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${mode === item.id ? 'border-green-600 bg-green-50' : 'border-gray-200'}`}>
                <input type="radio" name="ai-mode" checked={mode === item.id} onChange={() => chooseMode(item.id)} className="mt-1" />
                <span>
                  <span className="block font-semibold text-gray-900">{item.title}</span>
                  <span className="block text-xs text-gray-600">{item.detail}</span>
                </span>
              </label>
            ))}
          </div>
        </div>

        {present && (
          <div className="rounded-2xl border border-green-100 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-bold text-green-900">Test the phone AI</h2>
            <p className="text-xs text-gray-600">Turn on airplane mode first to prove it works offline.</p>
            <textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              rows={3}
              className="mt-3 w-full rounded-lg border border-gray-300 p-2 text-sm"
            />
            <button type="button" disabled={busy || !question.trim()} onClick={runTest} className="mt-2 rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {busy ? 'Thinking…' : 'Ask phone AI'}
            </button>
            {answer && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-green-50 p-3 text-sm text-green-950">{answer}</p>}
            {timing && <p className="mt-1 text-xs text-gray-500">{timing}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
