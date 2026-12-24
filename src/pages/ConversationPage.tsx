/**
 * One buyer <-> farmer chat: text messages, shared locations (shown on a map with
 * directions) and the call log, plus buttons to send my location and start an audio call.
 */
import { Fragment, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Loader2, MapPin, Navigation, Phone, PhoneMissed, RotateCcw, SendHorizontal } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { formatCallDuration, useComms } from '../context/CommsContext';
import { useLanguage } from '../context/LanguageContext';
import type { ChatPerson, DirectMessage } from '../types';
import { CHAT_TEXT, callLabel, formatClock, formatDayHeading, personSubtitle, personTitle } from '../utils/chatText';
import { placeNameFor } from '../utils/geoLocation';
import { clearChatNotification } from '../native/chatNotifications';
import { directionsUrl } from '../utils/market';

const PointMap = lazy(() => import('../components/PointMap'));

/** The phone's position now, or null when GPS is off / refused / slow. */
function currentPosition(): Promise<{ latitude: number; longitude: number } | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 }
    );
  });
}

const dayKey = (iso: string) => new Date(iso).toDateString();

export function ConversationPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { user, authFetch } = useAuth();
  const { language } = useLanguage();
  const { subscribe, setViewingConversation, setUnreadCount, startCall, call } = useComms();
  const text = CHAT_TEXT[language] || CHAT_TEXT.en;
  const myId = user?.id;

  const [other, setOther] = useState<ChatPerson | undefined>();
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [notice, setNotice] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const firstScrollRef = useRef(true);

  const markRead = useCallback(() => {
    void authFetch(`/api/chat/conversations/${encodeURIComponent(id)}/read`, { method: 'POST' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { unreadCount?: number } | null) => {
        if (typeof json?.unreadCount === 'number') setUnreadCount(json.unreadCount);
      })
      .catch(() => {});
  }, [authFetch, id, setUnreadCount]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setNotFound(false);
    try {
      const res = await authFetch(`/api/chat/conversations/${encodeURIComponent(id)}`);
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      const json = (await res.json().catch(() => ({}))) as { other?: ChatPerson; messages?: DirectMessage[]; error?: string };
      if (!res.ok || !Array.isArray(json.messages)) throw new Error(json.error || text.error);
      setOther(json.other);
      setMessages(json.messages);
      markRead();
    } catch (err) {
      setError(err instanceof Error ? err.message : text.error);
    } finally {
      setLoading(false);
    }
  }, [authFetch, id, markRead, text.error]);

  useEffect(() => {
    firstScrollRef.current = true;
    void load();
  }, [load]);

  // This chat is on screen: its new messages are read straight away.
  useEffect(() => {
    setViewingConversation(id);
    void clearChatNotification(id);
    return () => setViewingConversation(null);
  }, [id, setViewingConversation]);

  useEffect(
    () =>
      subscribe((event) => {
        if (event.type !== 'message:new' || event.conversationId !== id) return;
        const message = event.message as DirectMessage;
        setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
        if (message.senderId !== myId) markRead();
      }),
    [subscribe, id, myId, markRead]
  );

  // Keep the newest message in view.
  useLayoutEffect(() => {
    if (!messages.length) return;
    endRef.current?.scrollIntoView({ behavior: firstScrollRef.current ? 'auto' : 'smooth', block: 'end' });
    firstScrollRef.current = false;
  }, [messages.length]);

  const postMessage = async (body: Record<string, unknown>): Promise<boolean> => {
    const res = await authFetch(`/api/chat/conversations/${encodeURIComponent(id)}/messages`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { message?: DirectMessage; error?: string };
    if (!res.ok || !json.message) throw new Error(json.error || text.error);
    const message = json.message;
    setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
    return true;
  };

  const handleSend = async (event: FormEvent) => {
    event.preventDefault();
    const value = draft.trim();
    if (!value || sending) return;
    setSending(true);
    setNotice('');
    try {
      await postMessage({ kind: 'text', text: value });
      setDraft('');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : text.error);
    } finally {
      setSending(false);
    }
  };

  const handleShareLocation = async () => {
    if (sharing) return;
    setSharing(true);
    setNotice('');
    try {
      let point = await currentPosition();
      let label = '';
      if (point) {
        label = await placeNameFor(point.latitude, point.longitude);
      } else if (user?.latitude !== undefined && user?.longitude !== undefined) {
        point = { latitude: user.latitude, longitude: user.longitude };
        label = user.location;
        setNotice(text.locationFallback);
      }
      if (!point) {
        setNotice(text.locationFailed);
        return;
      }
      await postMessage({ kind: 'location', latitude: point.latitude, longitude: point.longitude, text: label.slice(0, 120) });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : text.error);
    } finally {
      setSharing(false);
    }
  };

  const title = personTitle(other);
  const inCall = Boolean(call && call.phase !== 'ended');

  if (notFound) {
    return (
      <div className="p-8 rounded-3xl bg-white border border-emerald-950/10 text-center space-y-4">
        <p className="text-[#6b5444]">{text.notFound}</p>
        <button type="button" onClick={() => navigate('/messages')} className="min-h-[48px] px-5 rounded-2xl bg-green-700 text-white font-bold">
          {text.title}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-[calc(100vh-9rem)]">
      {/* Who I am talking to */}
      <div className="sticky top-14 z-20 -mx-4 sm:-mx-6 px-3 sm:px-6 py-2 bg-[#faf6f0]/95 backdrop-blur-md border-b border-emerald-950/10 flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate('/messages')}
          aria-label={text.title}
          className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-[#f3ece3] flex items-center justify-center shrink-0"
        >
          <ArrowLeft className="w-5 h-5 text-green-800" aria-hidden="true" />
        </button>
        <div className="relative shrink-0">
          <div className="w-10 h-10 rounded-full bg-green-700 text-white flex items-center justify-center text-lg font-bold">
            {title.trim().charAt(0).toUpperCase() || '?'}
          </div>
          {other?.online && <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-green-500 border-2 border-white" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-bold text-[#2b1d14]">{title || '…'}</p>
          <p className="truncate text-xs text-[#6b5444]">
            {other ? (other.online ? `${text.online} · ` : '') + personSubtitle(other, language) : ''}
          </p>
        </div>
        <button
          type="button"
          disabled={!other || inCall}
          onClick={() => other && void startCall(id, title)}
          aria-label={`${text.call} ${title}`}
          className="min-h-[44px] px-3.5 rounded-xl bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center gap-1.5 shrink-0"
        >
          <Phone className="w-4 h-4" aria-hidden="true" />
          <span className="hidden min-[400px]:inline">{text.call}</span>
        </button>
      </div>

      {/* Messages */}
      <div className="flex-1 py-4 space-y-2" aria-live="polite">
        {loading ? (
          <div className="flex justify-center py-12" role="status" aria-label="Loading">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-green-200 border-t-green-700" />
          </div>
        ) : error ? (
          <div role="alert" className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex items-center justify-between gap-3">
            <span>{error}</span>
            <button type="button" onClick={() => void load()} className="shrink-0 inline-flex items-center gap-1 font-bold">
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              {text.retry}
            </button>
          </div>
        ) : messages.length === 0 ? (
          <p className="mx-auto max-w-sm text-center text-sm text-[#6b5444] p-6 rounded-2xl bg-white/70 border border-emerald-950/10">{text.startHint}</p>
        ) : (
          messages.map((message, index) => {
            const mine = message.senderId === myId;
            const newDay = index === 0 || dayKey(messages[index - 1].createdAt) !== dayKey(message.createdAt);
            return (
              <Fragment key={message.id}>
                {newDay && (
                  <div className="flex justify-center py-2">
                    <span className="px-3 py-1 rounded-full bg-[#efe7dc] text-xs font-bold text-[#6b5444]">
                      {formatDayHeading(message.createdAt, language)}
                    </span>
                  </div>
                )}
                {message.kind === 'call' ? (
                  <div className="flex justify-center">
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold ${
                        message.callStatus === 'completed' ? 'bg-green-50 text-green-900' : 'bg-amber-50 text-amber-900'
                      }`}
                    >
                      {message.callStatus === 'completed' ? (
                        <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <PhoneMissed className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {callLabel(message, language)}
                      {message.callStatus === 'completed' && message.callDurationSec !== undefined
                        ? ` · ${formatCallDuration(message.callDurationSec)}`
                        : ''}
                      <span className="font-normal opacity-70">· {formatClock(message.createdAt, language)}</span>
                    </span>
                  </div>
                ) : (
                  <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[85%] sm:max-w-[70%] rounded-2xl shadow-sm ${
                        mine ? 'bg-green-700 text-white rounded-br-md' : 'bg-white text-[#2b1d14] border border-emerald-950/10 rounded-bl-md'
                      } ${message.kind === 'location' ? 'p-1.5 w-72' : 'px-3.5 py-2'}`}
                    >
                      {message.kind === 'location' && message.latitude !== undefined && message.longitude !== undefined ? (
                        <div className="space-y-1.5">
                          <Suspense fallback={<div className="h-[150px] rounded-xl bg-[#efe7dc] animate-pulse" />}>
                            <PointMap height={150} zoom={14} points={[{ latitude: message.latitude, longitude: message.longitude, label: message.text }]} />
                          </Suspense>
                          <div className="px-2 pb-1">
                            <p className="text-sm font-semibold inline-flex items-start gap-1">
                              <MapPin className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                              <span className="break-words">{message.text || text.location}</span>
                            </p>
                            <a
                              href={directionsUrl(message.latitude, message.longitude)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`mt-1.5 min-h-[40px] w-full rounded-xl text-sm font-bold inline-flex items-center justify-center gap-1.5 ${
                                mine ? 'bg-white/15 hover:bg-white/25' : 'bg-[#f3ece3] hover:bg-[#e8dccb] text-green-900'
                              }`}
                            >
                              <Navigation className="w-4 h-4" aria-hidden="true" />
                              {text.directions}
                            </a>
                          </div>
                        </div>
                      ) : (
                        <p className="text-base whitespace-pre-wrap break-words">{message.text}</p>
                      )}
                      <p className={`text-[11px] text-right tabular-nums ${mine ? 'text-white/75' : 'text-[#8a7564]'} ${message.kind === 'location' ? 'px-2 pb-1' : ''}`}>
                        {formatClock(message.createdAt, language)}
                      </p>
                    </div>
                  </div>
                )}
              </Fragment>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <div className={`sticky ${user?.role === 'farmer' ? 'bottom-[4.5rem]' : 'bottom-2'} z-20`}>
        {notice && (
          <p role="status" className="mb-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
            {notice}
          </p>
        )}
        <form onSubmit={handleSend} className="flex items-end gap-2 p-2 rounded-3xl bg-white border border-emerald-950/15 shadow-md">
          <button
            type="button"
            onClick={() => void handleShareLocation()}
            disabled={sharing || loading || Boolean(error)}
            aria-label={sharing ? text.sharing : text.shareLocation}
            title={text.shareLocation}
            className="min-h-[44px] min-w-[44px] rounded-2xl bg-[#f3ece3] hover:bg-[#e8dccb] disabled:opacity-50 text-green-900 flex items-center justify-center shrink-0"
          >
            {sharing ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <MapPin className="w-5 h-5" aria-hidden="true" />}
          </button>
          <label className="flex-1 min-w-0">
            <span className="sr-only">{text.placeholder}</span>
            <textarea
              rows={1}
              value={draft}
              maxLength={2000}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleSend(e);
                }
              }}
              placeholder={text.placeholder}
              className="block w-full max-h-32 min-h-[44px] px-3 py-2.5 rounded-2xl bg-[#faf6f0] text-base text-[#2b1d14] resize-none focus:outline-2 focus:outline-green-700"
            />
          </label>
          <button
            type="submit"
            disabled={!draft.trim() || sending || loading || Boolean(error)}
            aria-label={text.send}
            className="min-h-[44px] min-w-[44px] rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white flex items-center justify-center shrink-0"
          >
            {sending ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <SendHorizontal className="w-5 h-5" aria-hidden="true" />}
          </button>
        </form>
      </div>
    </div>
  );
}
