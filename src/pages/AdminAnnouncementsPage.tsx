import { useState, type FormEvent } from 'react';
import { CheckCircle2, Megaphone, Send } from 'lucide-react';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

export function AdminAnnouncementsPage() {
  const { authFetch } = useAuth();
  const { t } = useLanguage();

  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    const cleanTitle = title.trim();
    const cleanMsg = message.trim();
    if (!cleanTitle || !cleanMsg) return;

    setSending(true);
    try {
      const res = await authFetch('/api/admin/announcements', {
        method: 'POST',
        body: JSON.stringify({ title: cleanTitle, message: cleanMsg }),
      });
      const json = (await res.json()) as { sentCount?: number; error?: string };
      if (!res.ok) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setTitle('');
      setMessage('');
      setSuccessMsg(
        typeof json.sentCount === 'number'
          ? `${t('adminAnnounceSuccess')} (${json.sentCount})`
          : t('adminAnnounceSuccess')
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <BackButton fallback="/admin" />
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#f3ece3] text-green-700 flex items-center justify-center shrink-0">
            <Megaphone className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">
              {t('adminAnnouncePageTitle')}
            </h1>
            <p className="text-base text-[#6b5444]">{t('adminAnnouncePageSubtitle')}</p>
          </div>
        </div>
      </div>

      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 max-w-3xl">
        <h2 className="text-xl font-bold text-[#2b1d14] mb-1">{t('adminAnnounceTitle')}</h2>
        <p className="text-sm text-[#6b5444] mb-5">{t('adminAnnounceSubtitle')}</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="announce-page-title"
              className="block text-sm font-bold text-[#2b1d14] mb-1.5"
            >
              {t('adminAnnounceLabelTitle')}
            </label>
            <input
              id="announce-page-title"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('adminAnnouncePlaceholderTitle')}
              className="w-full min-h-[48px] px-4 py-3 rounded-2xl border border-emerald-950/15 bg-[#faf6f0] text-base text-[#2b1d14] focus:outline-2 focus:outline-green-700"
            />
          </div>

          <div>
            <label
              htmlFor="announce-page-msg"
              className="block text-sm font-bold text-[#2b1d14] mb-1.5"
            >
              {t('adminAnnounceLabelMsg')}
            </label>
            <textarea
              id="announce-page-msg"
              required
              minLength={4}
              maxLength={500}
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t('adminAnnouncePlaceholderMsg')}
              className="w-full px-4 py-3 rounded-2xl border border-emerald-950/15 bg-[#faf6f0] text-base text-[#2b1d14] focus:outline-2 focus:outline-green-700"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm font-semibold text-red-700">
              {error}
            </p>
          )}

          {successMsg && (
            <div
              role="status"
              className="p-3.5 rounded-2xl bg-[#f3ece3] text-sm font-bold text-green-800 inline-flex items-center gap-2"
            >
              <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}

          <div>
            <button
              type="submit"
              disabled={sending || !title.trim() || !message.trim()}
              className="min-h-[50px] px-6 py-3 rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white font-bold text-base inline-flex items-center gap-2 transition-colors"
            >
              <Send className="w-5 h-5" aria-hidden="true" />
              <span>{sending ? t('adminAnnounceSending') : t('adminAnnounceBtn')}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
