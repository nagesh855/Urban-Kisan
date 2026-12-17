import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  MapPin,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { AdminFarmerRow } from '../types';

export function AdminFarmersPage() {
  const { authFetch } = useAuth();
  const { language, t } = useLanguage();

  const [farmers, setFarmers] = useState<AdminFarmerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const loadFarmers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/admin/farmers');
      const json = (await res.json()) as { farmers?: AdminFarmerRow[]; error?: string };
      if (!res.ok || !Array.isArray(json.farmers)) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setFarmers(json.farmers);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [authFetch, t]);

  useEffect(() => {
    void loadFarmers();
  }, [loadFarmers]);

  const handleToggleBlock = async (farmer: AdminFarmerRow) => {
    const nextBlocked = !Boolean(farmer.isBlocked);
    setTogglingId(farmer.id);
    setError('');
    setStatusMsg('');
    try {
      const res = await authFetch(`/api/admin/farmers/${encodeURIComponent(farmer.id)}/block`, {
        method: 'PATCH',
        body: JSON.stringify({ blocked: nextBlocked }),
      });
      const json = (await res.json()) as { farmer?: AdminFarmerRow; error?: string };
      if (!res.ok || !json.farmer) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setFarmers((prev) => prev.map((f) => (f.id === farmer.id ? json.farmer! : f)));
      setStatusMsg(
        `${farmer.name}: ${
          nextBlocked ? t('adminFarmersBlockedMsg') : t('adminFarmersUnblockedMsg')
        }`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setTogglingId(null);
    }
  };

  const formatDate = (iso: string) => {
    try {
      const locale = language === 'te' ? 'te-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
      return new Date(iso).toLocaleDateString(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return iso.slice(0, 10);
    }
  };

  const filteredFarmers = farmers.filter((f) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      f.name.toLowerCase().includes(q) ||
      f.identifier.toLowerCase().includes(q) ||
      f.location.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div>
        <BackButton fallback="/admin" />
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#edf3ed] text-green-700 flex items-center justify-center shrink-0">
            <Users className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#132a1e]">
              {t('adminFarmersTitle')}
            </h1>
            <p className="text-base text-[#436050]">{t('adminFarmersSubtitle')}</p>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-base font-medium"
        >
          {error}
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          className="p-4 rounded-2xl bg-[#edf3ed] border border-green-700/20 text-green-900 text-base font-semibold flex items-center gap-2.5"
        >
          <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Search Bar */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-4 sm:p-5">
        <div className="relative">
          <Search
            className="w-5 h-5 text-[#436050] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('adminFarmersSearchPlaceholder')}
            className="w-full min-h-[48px] pl-12 pr-4 py-2.5 text-base bg-[#f6f9f6] border border-emerald-950/15 rounded-2xl text-[#132a1e] focus:outline-2 focus:outline-green-700"
          />
        </div>
      </section>

      {/* Farmers List */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6">
        {loading ? (
          <p className="text-base text-[#436050] py-4">{t('loadingData')}</p>
        ) : filteredFarmers.length === 0 ? (
          <p className="text-base text-[#436050] py-6 text-center">{t('adminFarmersEmpty')}</p>
        ) : (
          <div className="divide-y divide-emerald-950/10">
            {filteredFarmers.map((farmer) => {
              const isExpanded = expandedId === farmer.id;
              const isBlocked = Boolean(farmer.isBlocked);
              const isToggling = togglingId === farmer.id;

              return (
                <div key={farmer.id} className="py-4 first:pt-1 last:pb-1 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold text-[#132a1e]">{farmer.name}</h2>
                        <span
                          className={`text-xs font-bold ${
                            isBlocked ? 'text-red-700' : 'text-green-700'
                          }`}
                        >
                          ·{' '}
                          {isBlocked
                            ? t('adminFarmersStatusBlocked')
                            : t('adminFarmersStatusActive')}
                        </span>
                      </div>
                      <div className="text-sm text-[#436050] mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="font-mono">{farmer.identifier}</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-4 h-4 text-green-700 shrink-0" aria-hidden="true" />
                          <span>{farmer.location}</span>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : farmer.id)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#edf3ed] hover:bg-[#dce9dc] text-green-900 text-sm font-bold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <span>{t('adminFarmersViewDetails')}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isToggling}
                        onClick={() => void handleToggleBlock(farmer)}
                        className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
                          isBlocked
                            ? 'bg-green-700 hover:bg-green-800 text-white'
                            : 'bg-amber-100 hover:bg-amber-200 text-amber-950'
                        }`}
                      >
                        {isBlocked ? (
                          <>
                            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                            <span>{t('adminFarmersUnblockBtn')}</span>
                          </>
                        ) : (
                          <>
                            <Ban className="w-4 h-4" aria-hidden="true" />
                            <span>{t('adminFarmersBlockBtn')}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="p-4 rounded-2xl bg-[#f6f9f6] grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                      <div>
                        <div className="text-xs font-bold text-[#436050]">
                          {t('adminColLanguage')}
                        </div>
                        <div className="font-bold text-[#132a1e] mt-0.5">
                          {farmer.preferredLanguage === 'te'
                            ? t('langTelugu')
                            : farmer.preferredLanguage === 'hi'
                              ? t('langHindi')
                              : t('langEnglish')}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-[#436050]">
                          {t('adminFarmersTrackedLabel')}
                        </div>
                        <div className="font-bold tabular-nums text-[#132a1e] mt-0.5">
                          {farmer.cropCount}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-[#436050]">
                          {t('adminFarmersScansLabel')}
                        </div>
                        <div className="font-bold tabular-nums text-[#132a1e] mt-0.5">
                          {farmer.scanCount ?? 0}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-[#436050]">
                          {t('adminFarmersQuestionsLabel')}
                        </div>
                        <div className="font-bold tabular-nums text-[#132a1e] mt-0.5">
                          {farmer.chatCount ?? 0}
                        </div>
                      </div>
                      <div className="col-span-2 sm:col-span-4 text-xs text-[#436050]">
                        {t('adminFarmersJoinedLabel')}:{' '}
                        <span className="font-semibold tabular-nums text-[#132a1e]">
                          {formatDate(farmer.createdAt)}
                        </span>{' '}
                        · {farmer.isPlaceholder ? t('adminSampleTag') : t('adminRegisteredTag')}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
