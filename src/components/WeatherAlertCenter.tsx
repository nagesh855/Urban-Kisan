/**
 * Weather alerts for the logged-in farmer, inside the app:
 *  - every new rain / heat / wind / lightning alert and the daily weather briefing is shown
 *    as a banner and read aloud (Gemini Live voice via /api/farmer/ai/alert-voice), once;
 *  - once a day, if location access is already allowed, the farmer's GPS position is
 *    refreshed so the forecast and alerts follow their real place.
 * Push notifications (public/sw.js) cover the time the app is closed.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useVoiceAssistant } from '../context/VoiceAssistantContext';
import type { LanguageCode, NotificationItem, NotificationType } from '../types';
import { detectPlace, distanceKm, locationPermissionGranted } from '../utils/geoLocation';

const SPOKEN_TYPES: NotificationType[] = ['lightning', 'wind', 'rain', 'heat', 'daily'];
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const POLL_MS = 2 * 60 * 1000;
const LOCATION_REFRESH_MS = 20 * 60 * 60 * 1000;
const LOCATION_MOVE_KM = 2;

const TEXT: Record<LanguageCode, { listen: string; again: string; ok: string; loading: string }> = {
  te: { listen: 'వినడానికి నొక్కండి', again: 'మళ్ళీ వినండి', ok: 'సరే', loading: 'వాయిస్ సిద్ధమవుతోంది…' },
  hi: { listen: 'सुनने के लिए दबाएं', again: 'फिर सुनें', ok: 'ठीक है', loading: 'आवाज़ तैयार हो रही है…' },
  en: { listen: 'Tap to listen', again: 'Listen again', ok: 'OK', loading: 'Preparing voice…' },
};

const spokenKey = (userId: string) => `urbankisan:spoken-alerts:${userId}`;
const readSpoken = (userId: string): string[] => {
  try {
    const value = JSON.parse(localStorage.getItem(spokenKey(userId)) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};
const markSpoken = (userId: string, id: string) => {
  const ids = [id, ...readSpoken(userId).filter((item) => item !== id)].slice(0, 100);
  localStorage.setItem(spokenKey(userId), JSON.stringify(ids));
};

export function WeatherAlertCenter() {
  const { user, isAuthenticated, authFetch } = useAuth();
  const { language } = useLanguage();
  const { active: kisanTalking } = useVoiceAssistant();
  const isFarmer = isAuthenticated && user?.role === 'farmer';
  const userId = user?.id || '';
  const text = TEXT[(user?.preferredLanguage || language) as LanguageCode] || TEXT.en;

  const [queue, setQueue] = useState<NotificationItem[]>([]);
  const [voiceState, setVoiceState] = useState<'idle' | 'loading' | 'playing' | 'blocked'>('idle');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef(new Map<string, string>());
  const current = queue[0] || null;

  // ------------------------------------------------------------ find new alerts
  const checkAlerts = useCallback(async () => {
    if (!isFarmer || !userId) return;
    try {
      const res = await authFetch('/api/farmer/notifications');
      if (!res.ok) return;
      const json = (await res.json()) as { notifications?: NotificationItem[] };
      const spoken = new Set(readSpoken(userId));
      const fresh = (json.notifications || [])
        .filter(
          (item) =>
            !item.read &&
            SPOKEN_TYPES.includes(item.type) &&
            !spoken.has(item.id) &&
            Date.now() - new Date(item.createdAt).getTime() < MAX_AGE_MS
        )
        // Most urgent first: lightning, wind, rain, heat, then the daily briefing.
        .sort((a, b) => SPOKEN_TYPES.indexOf(a.type) - SPOKEN_TYPES.indexOf(b.type))
        .slice(0, 4);
      if (fresh.length) {
        setQueue((previous) => {
          const known = new Set(previous.map((item) => item.id));
          return [...previous, ...fresh.filter((item) => !known.has(item.id))];
        });
      }
    } catch {
      // Offline: checked again at the next poll.
    }
  }, [authFetch, isFarmer, userId]);

  useEffect(() => {
    if (!isFarmer) return;
    void checkAlerts();
    const interval = window.setInterval(() => void checkAlerts(), POLL_MS);
    const onFocus = () => void checkAlerts();
    window.addEventListener('focus', onFocus);
    window.addEventListener('urbankisan:notifications-updated', onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('urbankisan:notifications-updated', onFocus);
    };
  }, [checkAlerts, isFarmer]);

  // ------------------------------------------------------------ daily location refresh
  useEffect(() => {
    if (!isFarmer || !userId || !user) return;
    const key = `urbankisan:location-refreshed:${userId}`;
    const last = Number(localStorage.getItem(key) || 0);
    if (Date.now() - last < LOCATION_REFRESH_MS) return;
    let cancelled = false;
    void (async () => {
      // Only when already allowed: never shows a permission prompt on its own.
      if (!(await locationPermissionGranted())) return;
      try {
        const place = await detectPlace();
        if (cancelled) return;
        localStorage.setItem(key, String(Date.now()));
        const moved =
          typeof user.latitude !== 'number' ||
          typeof user.longitude !== 'number' ||
          distanceKm(user.latitude, user.longitude, place.latitude, place.longitude) >= LOCATION_MOVE_KM;
        if (!moved) return;
        await authFetch('/api/farmer/location', {
          method: 'PATCH',
          body: JSON.stringify({ latitude: place.latitude, longitude: place.longitude, location: place.label }),
        });
      } catch {
        // GPS unavailable today: tried again next visit.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authFetch, isFarmer, user, userId]);

  // ------------------------------------------------------------ voice
  const play = useCallback(
    async (item: NotificationItem) => {
      audioRef.current?.pause();
      let src = audioCacheRef.current.get(item.id);
      if (!src) {
        setVoiceState('loading');
        try {
          const res = await authFetch('/api/farmer/ai/alert-voice', {
            method: 'POST',
            // Same text as alertSpeechText() in server/liveSpeech.ts (pre-generated there).
            body: JSON.stringify({ text: `${item.title.replace(/^\S+\s/u, '')}. ${item.message}`, language: user?.preferredLanguage }),
          });
          const json = (await res.json()) as { audioBase64?: string; mimeType?: string };
          if (!res.ok || !json.audioBase64) throw new Error('no audio');
          src = `data:${json.mimeType || 'audio/wav'};base64,${json.audioBase64}`;
          audioCacheRef.current.set(item.id, src);
        } catch {
          setVoiceState('idle'); // the text stays on screen
          return;
        }
      }
      const audio = new Audio(src);
      audioRef.current = audio;
      audio.onended = () => setVoiceState('idle');
      try {
        await audio.play();
        setVoiceState('playing');
      } catch {
        // The browser blocks sound until the page is tapped once.
        setVoiceState('blocked');
      }
    },
    [authFetch, user?.preferredLanguage]
  );

  // Speak each new alert once, and never over a Kisan conversation.
  useEffect(() => {
    if (!current || kisanTalking || !userId) return;
    if (readSpoken(userId).includes(current.id)) return;
    markSpoken(userId, current.id);
    void play(current);
  }, [current, kisanTalking, play, userId]);

  useEffect(() => () => audioRef.current?.pause(), []);

  const dismiss = async () => {
    if (!current) return;
    audioRef.current?.pause();
    setVoiceState('idle');
    setQueue((previous) => previous.slice(1));
    try {
      await authFetch(`/api/farmer/notifications/${current.id}/read`, { method: 'PATCH' });
      window.dispatchEvent(new Event('urbankisan:notifications-updated'));
    } catch {
      // Stays unread; it is not spoken again.
    }
  };

  if (!isFarmer || !current) return null;

  const severe = /తీవ్ర|అతి|गंभीर|अति|Severe|Very/u.test(current.title);
  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`mb-4 rounded-2xl border p-4 shadow-sm ${
        current.type === 'daily'
          ? 'border-green-200 bg-green-50'
          : severe
            ? 'border-red-300 bg-red-50'
            : 'border-amber-300 bg-amber-50'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-bold text-[#132a1e]">{current.title}</p>
          <p className="mt-1 text-sm leading-6 text-[#284736]">{current.message}</p>
        </div>
        <button
          type="button"
          onClick={() => void dismiss()}
          aria-label={text.ok}
          className="shrink-0 rounded-lg p-1 text-[#436050] hover:bg-black/5"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void play(current)}
          disabled={voiceState === 'loading'}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-bold disabled:opacity-60 ${
            voiceState === 'blocked' ? 'bg-green-700 text-white' : 'bg-white text-green-800 hover:bg-green-100'
          }`}
        >
          <Volume2 className="h-4 w-4" aria-hidden="true" />
          {voiceState === 'loading' ? text.loading : voiceState === 'blocked' ? text.listen : text.again}
        </button>
        <button
          type="button"
          onClick={() => void dismiss()}
          className="rounded-xl bg-white px-3 py-1.5 text-sm font-semibold text-[#132a1e] hover:bg-gray-100"
        >
          {text.ok}
          {queue.length > 1 ? ` (${queue.length - 1}+)` : ''}
        </button>
      </div>
    </div>
  );
}
