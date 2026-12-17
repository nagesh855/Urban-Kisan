import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bug,
  Camera,
  MessageSquare,
  Sprout,
  Users,
} from 'lucide-react';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { AdminAnalyticsData } from '../types';

function ScansLast30DaysChart({ points }: { points: Array<{ date: string; count: number }> }) {
  const maxVal = Math.max(1, ...points.map((p) => p.count));
  const width = 680;
  const height = 180;
  const padLeft = 28;
  const padBottom = 26;
  const padTop = 12;
  const chartW = width - padLeft - 12;
  const chartH = height - padTop - padBottom;
  const slotW = chartW / Math.max(1, points.length);
  const barW = Math.max(6, Math.min(14, slotW - 4));

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full min-w-[460px] h-48"
        role="img"
        aria-label="Plant scans per day over the last 30 days"
      >
        <line
          x1={padLeft}
          y1={padTop + chartH}
          x2={width - 8}
          y2={padTop + chartH}
          stroke="#cbd5e1"
          strokeWidth="1"
        />
        <text
          x={padLeft - 6}
          y={padTop + 10}
          textAnchor="end"
          fontSize="10"
          fill="#436050"
        >
          {maxVal}
        </text>
        <text
          x={padLeft - 6}
          y={padTop + chartH}
          textAnchor="end"
          fontSize="10"
          fill="#436050"
        >
          0
        </text>

        {points.map((pt, idx) => {
          const barH = pt.count > 0 ? Math.max(6, (pt.count / maxVal) * chartH) : 2;
          const x = padLeft + idx * slotW + (slotW - barW) / 2;
          const y = padTop + chartH - barH;
          const showLabel = idx === 0 || idx === 14 || idx === points.length - 1;

          return (
            <g key={pt.date}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx={3}
                fill={pt.count > 0 ? '#15803d' : '#dce9dc'}
              />
              {showLabel && (
                <text
                  x={x + barW / 2}
                  y={height - 6}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#436050"
                >
                  {pt.date.slice(5)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function HorizontalRankBars({
  rows,
  emptyLabel,
}: {
  rows: Array<{ label: string; count: number }>;
  emptyLabel: string;
}) {
  if (rows.length === 0) {
    return <p className="text-sm text-[#436050] py-3">{emptyLabel}</p>;
  }
  const maxCount = Math.max(1, ...rows.map((r) => r.count));

  return (
    <div className="space-y-3">
      {rows.map((row) => {
        const barWidthPct = Math.max(8, Math.round((row.count / maxCount) * 100));
        return (
          <div key={row.label} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-[#132a1e] truncate">{row.label}</span>
              <span className="font-bold tabular-nums text-green-800 shrink-0">
                {row.count}
              </span>
            </div>
            <svg viewBox="0 0 100 6" className="w-full h-2.5" preserveAspectRatio="none">
              <rect x="0" y="0" width="100" height="6" rx="3" fill="#edf3ed" />
              <rect x="0" y="0" width={barWidthPct} height="6" rx="3" fill="#15803d" />
            </svg>
          </div>
        );
      })}
    </div>
  );
}

export function AdminAnalyticsPage() {
  const { authFetch } = useAuth();
  const { t } = useLanguage();

  const [analytics, setAnalytics] = useState<AdminAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/admin/analytics');
      const json = (await res.json()) as AdminAnalyticsData & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setAnalytics(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [authFetch, t]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  return (
    <div className="space-y-6">
      <div>
        <BackButton fallback="/admin" />
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#edf3ed] text-green-700 flex items-center justify-center shrink-0">
            <BarChart3 className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#132a1e]">
              {t('adminAnalyticsTitle')}
            </h1>
            <p className="text-base text-[#436050]">{t('adminAnalyticsSubtitle')}</p>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-3xl border border-emerald-950/10 p-8 text-center text-lg font-medium text-[#436050]">
          {t('loadingData')}
        </div>
      ) : error || !analytics ? (
        <div className="bg-white rounded-3xl border border-emerald-950/10 p-8 text-center space-y-4">
          <p className="text-lg font-medium text-[#132a1e]">{error || t('errorGeneric')}</p>
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            className="min-h-[48px] px-6 py-3 rounded-2xl bg-green-700 text-white font-bold text-base hover:bg-green-800 transition-colors"
          >
            {t('retryBtn')}
          </button>
        </div>
      ) : (
        <>
          {/* KPI Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-white rounded-3xl border border-emerald-950/10 p-5 flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-[#edf3ed] text-green-700 flex items-center justify-center shrink-0">
                <Users className="w-6 h-6" aria-hidden="true" />
              </div>
              <div>
                <div className="text-3xl font-bold tabular-nums text-[#132a1e]">
                  {analytics.totalFarmers}
                </div>
                <div className="text-sm font-semibold text-[#436050]">
                  {t('analyticsTotalFarmers')}
                </div>
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-emerald-950/10 p-5 flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-[#edf3ed] text-green-700 flex items-center justify-center shrink-0">
                <Camera className="w-6 h-6" aria-hidden="true" />
              </div>
              <div>
                <div className="text-3xl font-bold tabular-nums text-[#132a1e]">
                  {analytics.totalScans}
                </div>
                <div className="text-sm font-semibold text-[#436050]">
                  {t('analyticsTotalScans')}
                </div>
              </div>
            </div>
          </div>

          {/* Scans Last 30 Days Chart */}
          <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-3">
            <h2 className="text-xl font-bold text-[#132a1e]">
              {t('analyticsScans30DaysTitle')}
            </h2>
            <ScansLast30DaysChart points={analytics.scansLast30Days} />
          </section>

          {/* Breakdowns Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <Bug className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
                <h2 className="text-xl font-bold text-[#132a1e]">
                  {t('analyticsTopProblemsTitle')}
                </h2>
              </div>
              <HorizontalRankBars
                rows={analytics.commonProblems}
                emptyLabel={t('analyticsNoDataYet')}
              />
            </section>

            <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <Sprout className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
                <h2 className="text-xl font-bold text-[#132a1e]">
                  {t('analyticsTopCropsTitle')}
                </h2>
              </div>
              <HorizontalRankBars
                rows={analytics.mostGrownCrops}
                emptyLabel={t('analyticsNoDataYet')}
              />
            </section>
          </div>

          {/* Most Asked Questions */}
          <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <MessageSquare className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-bold text-[#132a1e]">
                {t('analyticsTopQuestionsTitle')}
              </h2>
            </div>

            {analytics.mostAskedQuestions.length === 0 ? (
              <p className="text-sm text-[#436050] py-2">{t('analyticsNoDataYet')}</p>
            ) : (
              <div className="divide-y divide-emerald-950/10">
                {analytics.mostAskedQuestions.map((q) => (
                  <div
                    key={q.question}
                    className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
                  >
                    <p className="text-base text-[#132a1e]">{q.question}</p>
                    <span className="font-bold tabular-nums text-green-800 shrink-0">
                      {q.count}×
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
