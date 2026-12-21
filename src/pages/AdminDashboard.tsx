import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  IndianRupee,
  MapPin,
  Megaphone,
  Send,
  ShieldCheck,
  Sprout,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import type { AdminOverviewData } from '../types';

function stageKeyToTranslation(stageKey: string): TranslationKey {
  switch (stageKey) {
    case 'seedling':
      return 'stageSeedling';
    case 'growing':
      return 'stageGrowing';
    case 'flowering':
      return 'stageFlowering';
    case 'harvest':
      return 'stageHarvest';
    default:
      return 'stageGrowing';
  }
}

export function AdminDashboard() {
  const { authFetch, user } = useAuth();
  const { t } = useLanguage();
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [activeTab, setActiveTab] = useState<'farmers' | 'crops'>('farmers');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceMessage, setAnnounceMessage] = useState('');
  const [announceSending, setAnnounceSending] = useState(false);
  const [announceSuccess, setAnnounceSuccess] = useState('');
  const [announceError, setAnnounceError] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/admin/overview');
      if (!res.ok) {
        throw new Error(t('errorGeneric'));
      }
      const json = (await res.json()) as AdminOverviewData;
      setData(json);
    } catch {
      setError(t('errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [authFetch, t]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSendAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    setAnnounceError('');
    setAnnounceSuccess('');

    const title = announceTitle.trim();
    const message = announceMessage.trim();
    if (!title || !message) {
      return;
    }

    setAnnounceSending(true);
    try {
      const res = await authFetch('/api/admin/announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, message }),
      });
      const json = (await res.json()) as { sentCount?: number; error?: string };
      if (!res.ok) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setAnnounceTitle('');
      setAnnounceMessage('');
      setAnnounceSuccess(
        typeof json.sentCount === 'number'
          ? `${t('adminAnnounceSuccess')} (${json.sentCount})`
          : t('adminAnnounceSuccess')
      );
    } catch (err) {
      setAnnounceError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setAnnounceSending(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-3xl border border-emerald-950/10 p-8 text-center text-lg font-medium text-[#6b5444]">
        {t('loadingData')}
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-white rounded-3xl border border-emerald-950/10 p-8 text-center space-y-4">
        <p className="text-lg font-medium text-[#2b1d14]">{error || t('errorGeneric')}</p>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="min-h-[48px] px-6 py-3 rounded-2xl bg-green-700 text-white font-bold text-base hover:bg-green-800 transition-colors"
        >
          {t('retryBtn')}
        </button>
      </div>
    );
  }

  const attentionCount = data.crops.filter((c) => c.healthStatus === 'attention').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#f3ece3] flex items-center justify-center text-green-700 shrink-0">
            <ShieldCheck className="w-7 h-7" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[#6b5444]">{user?.identifier}</p>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">
              {t('adminDashboardTitle')}
            </h1>
            <p className="text-base text-[#6b5444]">{t('adminDashboardSubtitle')}</p>
          </div>
        </div>

        <Link
          to="/admin/prices"
          className="min-h-[48px] px-5 py-3 rounded-2xl bg-green-700 hover:bg-green-800 text-white text-base font-bold inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap transition-colors"
        >
          <IndianRupee className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{t('navManagePrices')}</span>
        </Link>
      </section>

      {/* Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-3xl border border-emerald-950/10 p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[#f3ece3] flex items-center justify-center text-green-700 shrink-0">
            <Users className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <div className="text-3xl font-bold tabular-nums text-[#2b1d14]">
              {data.farmers.length}
            </div>
            <div className="text-sm font-semibold text-[#6b5444]">{t('adminStatFarmers')}</div>
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-emerald-950/10 p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[#f3ece3] flex items-center justify-center text-green-700 shrink-0">
            <Sprout className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <div className="text-3xl font-bold tabular-nums text-[#2b1d14]">
              {data.crops.length}
            </div>
            <div className="text-sm font-semibold text-[#6b5444]">{t('adminStatCrops')}</div>
          </div>
        </div>

        <div className="bg-white rounded-3xl border border-emerald-950/10 p-5 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 flex items-center justify-center text-amber-800 shrink-0">
            <AlertTriangle className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <div className="text-3xl font-bold tabular-nums text-[#2b1d14]">
              {attentionCount}
            </div>
            <div className="text-sm font-semibold text-[#6b5444]">
              {t('adminStatActiveAlerts')}
            </div>
          </div>
        </div>
      </div>

      {/* Admin Management Cards (5 Sub-pages) */}
      <section aria-labelledby="admin-tools-heading" className="space-y-3">
        <h2 id="admin-tools-heading" className="text-lg font-bold text-[#2b1d14] px-1">
          {t('adminCardsHeading')}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              to: '/admin/farmers',
              title: t('navAdminFarmers'),
              desc: t('adminCardFarmersDesc'),
              icon: Users,
            },
            {
              to: '/admin/crops',
              title: t('navAdminCrops'),
              desc: t('adminCardCropsDesc'),
              icon: Sprout,
            },
            {
              to: '/admin/prices',
              title: t('navManagePrices'),
              desc: t('adminCardPricesDesc'),
              icon: IndianRupee,
            },
            {
              to: '/admin/announcements',
              title: t('navAdminAnnouncements'),
              desc: t('adminCardAnnounceDesc'),
              icon: Megaphone,
            },
            {
              to: '/admin/analytics',
              title: t('navAdminAnalytics'),
              desc: t('adminCardAnalyticsDesc'),
              icon: BarChart3,
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.to}
                to={card.to}
                className="bg-white hover:bg-[#f3ece3] rounded-3xl border border-emerald-950/10 p-5 flex items-start justify-between gap-3 transition-colors group"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-[#f3ece3] group-hover:bg-white text-green-700 flex items-center justify-center shrink-0 transition-colors">
                    <Icon className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-lg font-bold text-[#2b1d14]">{card.title}</div>
                    <p className="text-sm text-[#6b5444] mt-1 leading-snug">{card.desc}</p>
                  </div>
                </div>
                <ChevronRight
                  className="w-5 h-5 text-[#6b5444] shrink-0 mt-1"
                  aria-hidden="true"
                />
              </Link>
            );
          })}
        </div>
      </section>

      {/* Send Announcement to All Farmers */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6">
        <div className="flex items-start gap-3.5 mb-4">
          <div className="w-11 h-11 rounded-2xl bg-[#f3ece3] text-green-700 flex items-center justify-center shrink-0">
            <Megaphone className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-[#2b1d14]">{t('adminAnnounceTitle')}</h2>
            <p className="text-sm text-[#6b5444] mt-0.5">{t('adminAnnounceSubtitle')}</p>
          </div>
        </div>

        <form onSubmit={handleSendAnnouncement} className="space-y-4">
          <div>
            <label
              htmlFor="admin-announce-title"
              className="block text-sm font-bold text-[#2b1d14] mb-1.5"
            >
              {t('adminAnnounceLabelTitle')}
            </label>
            <input
              id="admin-announce-title"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={announceTitle}
              onChange={(e) => setAnnounceTitle(e.target.value)}
              placeholder={t('adminAnnouncePlaceholderTitle')}
              className="w-full min-h-[48px] px-4 py-3 rounded-2xl border border-emerald-950/15 bg-[#faf6f0] text-base text-[#2b1d14] focus:outline-2 focus:outline-green-700"
            />
          </div>

          <div>
            <label
              htmlFor="admin-announce-msg"
              className="block text-sm font-bold text-[#2b1d14] mb-1.5"
            >
              {t('adminAnnounceLabelMsg')}
            </label>
            <textarea
              id="admin-announce-msg"
              required
              minLength={4}
              maxLength={500}
              rows={3}
              value={announceMessage}
              onChange={(e) => setAnnounceMessage(e.target.value)}
              placeholder={t('adminAnnouncePlaceholderMsg')}
              className="w-full px-4 py-3 rounded-2xl border border-emerald-950/15 bg-[#faf6f0] text-base text-[#2b1d14] focus:outline-2 focus:outline-green-700"
            />
          </div>

          {announceError && (
            <p role="alert" className="text-sm font-semibold text-red-700">
              {announceError}
            </p>
          )}
          {announceSuccess && (
            <p
              role="status"
              className="p-3 rounded-2xl bg-[#f3ece3] text-sm font-bold text-green-800 inline-flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{announceSuccess}</span>
            </p>
          )}

          <div>
            <button
              type="submit"
              disabled={announceSending || !announceTitle.trim() || !announceMessage.trim()}
              className="min-h-[48px] px-6 py-3 rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white font-bold text-base inline-flex items-center gap-2 transition-colors"
            >
              <Send className="w-5 h-5" aria-hidden="true" />
              <span>{announceSending ? t('adminAnnounceSending') : t('adminAnnounceBtn')}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Tabbed Farmers List & Crops List */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6">
        <div className="flex items-center gap-2 p-1.5 bg-[#f3ece3] rounded-2xl w-full sm:w-fit mb-6">
          <button
            type="button"
            onClick={() => setActiveTab('farmers')}
            className={`flex-1 sm:flex-none min-h-[44px] px-5 py-2.5 rounded-xl text-base font-bold transition-colors whitespace-nowrap ${
              activeTab === 'farmers'
                ? 'bg-green-700 text-white'
                : 'text-[#4a3426] hover:bg-white/70'
            }`}
          >
            {t('adminTabFarmers')} ({data.farmers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('crops')}
            className={`flex-1 sm:flex-none min-h-[44px] px-5 py-2.5 rounded-xl text-base font-bold transition-colors whitespace-nowrap ${
              activeTab === 'crops'
                ? 'bg-green-700 text-white'
                : 'text-[#4a3426] hover:bg-white/70'
            }`}
          >
            {t('adminTabCrops')} ({data.crops.length})
          </button>
        </div>

        {activeTab === 'farmers' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-emerald-950/10 text-sm font-bold text-[#6b5444]">
                  <th className="py-3 pr-4">{t('adminColName')}</th>
                  <th className="py-3 pr-4">{t('adminColContact')}</th>
                  <th className="py-3 pr-4">{t('adminColLocation')}</th>
                  <th className="py-3 pr-4">{t('adminColLanguage')}</th>
                  <th className="py-3 text-right">{t('adminColCrops')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-950/10 text-base">
                {data.farmers.map((farmer) => (
                  <tr key={farmer.id} className="hover:bg-[#faf6f0]">
                    <td className="py-4 pr-4 font-bold text-[#2b1d14]">
                      <div>{farmer.name}</div>
                      <div className="text-xs font-medium text-[#6b5444]">
                        {farmer.isPlaceholder ? t('adminSampleTag') : t('adminRegisteredTag')}
                      </div>
                    </td>
                    <td className="py-4 pr-4 font-mono text-sm text-[#4a3426]">
                      {farmer.identifier}
                    </td>
                    <td className="py-4 pr-4 text-[#4a3426]">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-4 h-4 text-green-700 shrink-0" aria-hidden="true" />
                        <span>{farmer.location}</span>
                      </span>
                    </td>
                    <td className="py-4 pr-4 font-medium text-[#4a3426]">
                      {farmer.preferredLanguage === 'te'
                        ? t('langTelugu')
                        : farmer.preferredLanguage === 'hi'
                          ? t('langHindi')
                          : t('langEnglish')}
                    </td>
                    <td className="py-4 text-right font-bold tabular-nums text-[#2b1d14]">
                      {farmer.cropCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-emerald-950/10 text-sm font-bold text-[#6b5444]">
                  <th className="py-3 pr-4">{t('adminColCropName')}</th>
                  <th className="py-3 pr-4">{t('adminColName')}</th>
                  <th className="py-3 pr-4">{t('adminColContainer')}</th>
                  <th className="py-3 pr-4">{t('adminColStage')}</th>
                  <th className="py-3 text-right">{t('adminColHealth')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-950/10 text-base">
                {data.crops.map((crop) => (
                  <tr key={crop.id} className="hover:bg-[#faf6f0]">
                    <td className="py-4 pr-4">
                      <div className="font-bold text-[#2b1d14]">
                        {t(crop.nameKey as TranslationKey)}
                      </div>
                      <div className="text-xs text-[#6b5444]">{crop.variety}</div>
                    </td>
                    <td className="py-4 pr-4 text-[#4a3426]">{crop.farmerName}</td>
                    <td className="py-4 pr-4 text-[#4a3426]">{crop.containerType}</td>
                    <td className="py-4 pr-4 text-[#4a3426]">
                      {t(stageKeyToTranslation(crop.stageKey))} ·{' '}
                      <span className="tabular-nums">{crop.plantedDaysAgo}d</span>
                    </td>
                    <td className="py-4 text-right">
                      {crop.healthStatus === 'healthy' ? (
                        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-green-700">
                          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>{t('healthyLabel')}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-amber-700">
                          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>{t('attentionLabel')}</span>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
