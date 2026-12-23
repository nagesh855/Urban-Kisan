/** List of a farmer's or buyer's chats, newest first, with unread counts. */
import { useCallback, useEffect, useState } from 'react';
import { MessageCircle, RotateCcw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useComms } from '../context/CommsContext';
import { useLanguage } from '../context/LanguageContext';
import type { ConversationSummary } from '../types';
import { CHAT_TEXT, formatListTime, messagePreview, personSubtitle, personTitle } from '../utils/chatText';
import { homeRouteFor } from '../utils/roles';

export function MessagesPage() {
  const { user, authFetch } = useAuth();
  const { language } = useLanguage();
  const { subscribe } = useComms();
  const navigate = useNavigate();
  const text = CHAT_TEXT[language] || CHAT_TEXT.en;
  const isBuyer = user?.role === 'buyer';

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        const res = await authFetch('/api/chat/conversations');
        const json = (await res.json().catch(() => ({}))) as { conversations?: ConversationSummary[]; error?: string };
        if (!res.ok || !Array.isArray(json.conversations)) throw new Error(json.error || text.error);
        setConversations(json.conversations);
        setError('');
      } catch (err) {
        if (!quiet) setError(err instanceof Error ? err.message : text.error);
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [authFetch, text.error]
  );

  useEffect(() => {
    void load();
  }, [load]);

  // New messages move their chat to the top.
  useEffect(() => subscribe((event) => {
    if (event.type === 'message:new') void load(true);
  }), [subscribe, load]);

  return (
    <div className="space-y-5">
      <div>
        <BackButton fallback={homeRouteFor(user?.role)} />
        <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">{text.title}</h1>
        <p className="text-base text-[#6b5444] mt-1">{isBuyer ? text.subtitleBuyer : text.subtitleFarmer}</p>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => void load()} className="shrink-0 inline-flex items-center gap-1 font-bold">
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            {text.retry}
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12" role="status" aria-label="Loading">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-green-200 border-t-green-700" />
        </div>
      ) : conversations.length === 0 ? (
        <div className="p-8 rounded-3xl bg-white border border-emerald-950/10 text-center space-y-4">
          <MessageCircle className="w-12 h-12 mx-auto text-green-700/60" aria-hidden="true" />
          <p className="text-[#6b5444]">{isBuyer ? text.emptyBuyer : text.emptyFarmer}</p>
          <button
            type="button"
            onClick={() => navigate(isBuyer ? '/buyer' : '/crops?tab=my-crops')}
            className="min-h-[48px] px-5 rounded-2xl bg-green-700 hover:bg-green-800 text-white font-bold"
          >
            {isBuyer ? text.openDashboard : text.myCrops}
          </button>
        </div>
      ) : (
        <ul className="rounded-3xl bg-white border border-emerald-950/10 divide-y divide-emerald-950/10 overflow-hidden">
          {conversations.map((conv) => {
            const title = personTitle(conv.other);
            const mine = conv.lastMessage?.senderId === user?.id;
            return (
              <li key={conv.id}>
                <button
                  type="button"
                  onClick={() => navigate(`/messages/${conv.id}`)}
                  className="w-full text-left p-4 flex items-center gap-3 hover:bg-[#faf6f0] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green-700"
                >
                  <div className="relative shrink-0">
                    <div className="w-12 h-12 rounded-full bg-green-700 text-white flex items-center justify-center text-xl font-bold">
                      {title.trim().charAt(0).toUpperCase() || '?'}
                    </div>
                    {conv.other?.online && (
                      <span className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-green-500 border-2 border-white" aria-label={text.online} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className={`truncate text-base ${conv.unread ? 'font-bold text-[#2b1d14]' : 'font-semibold text-[#2b1d14]'}`}>{title}</p>
                      <span className={`shrink-0 text-xs tabular-nums ${conv.unread ? 'text-green-800 font-bold' : 'text-[#8a7564]'}`}>
                        {formatListTime(conv.lastMessageAt, language)}
                      </span>
                    </div>
                    <p className="truncate text-xs text-[#8a7564]">{personSubtitle(conv.other, language)}</p>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className={`truncate text-sm ${conv.unread ? 'text-[#2b1d14] font-semibold' : 'text-[#6b5444]'}`}>
                        {mine ? `${text.you}: ` : ''}
                        {messagePreview(conv.lastMessage, language)}
                      </p>
                      {conv.unread > 0 && (
                        <span className="shrink-0 min-w-[22px] h-[22px] px-1.5 rounded-full bg-green-700 text-white text-xs font-bold flex items-center justify-center tabular-nums">
                          {conv.unread > 99 ? '99+' : conv.unread}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
