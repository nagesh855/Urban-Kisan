import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  BookOpen,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronRight,
  CloudRain,
  CloudSun,
  Droplets,
  IndianRupee,
  Minus,
  Sprout,
  Sun,
  TrendingUp,
  Wind,
  X,
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import type {
  AlertItem,
  AppRoute,
  CropItem,
  FarmerDashboardData,
  FarmerMyCropItem,
  MarketPriceItem,
  WeatherSnapshot,
} from '../types';

interface FarmerDashboardProps {
  navigate: (route: AppRoute) => void;
}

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

export function FarmerDashboard({ navigate }: FarmerDashboardProps) {
  const location = useLocation();
  const initialStatus = (location.state as { statusMessage?: string } | null)?.statusMessage || '';
  const { user, authFetch } = useAuth();
  const { language, t } = useLanguage();
  const [data, setData] = useState<FarmerDashboardData | null>(null);
  const [fallbackCrops, setFallbackCrops] = useState<CropItem[]>([]);
  const [fallbackMyCrops, setFallbackMyCrops] = useState<FarmerMyCropItem[]>([]);
  const [fallbackPrices, setFallbackPrices] = useState<MarketPriceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusBanner, setStatusBanner] = useState(initialStatus);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch(`/api/farmer/dashboard?lang=${encodeURIComponent(language)}`);
      if (!res.ok) {
        throw new Error(t('errorGeneric'));
      }
      const json = (await res.json()) as FarmerDashboardData;
      setData(json);
      window.dispatchEvent(new Event('urbankisan:notifications-updated'));
    } catch {
      setError(t('errorGeneric'));
      // Fallback: keep My Crops and Market Prices populated even if weather/dashboard API fails
      try {
        const [myCropsRes, cropsRes, pricesRes] = await Promise.all([
          authFetch('/api/farmer/my-crops'),
          authFetch('/api/farmer/crops'),
          authFetch(`/api/farmer/prices?lang=${encodeURIComponent(language)}`),
        ]);
        if (myCropsRes.ok) {
          const myJson = (await myCropsRes.json()) as { myCrops?: FarmerMyCropItem[] };
          setFallbackMyCrops(myJson.myCrops || []);
        }
        if (cropsRes.ok) {
          const cropsJson = (await cropsRes.json()) as { crops?: CropItem[] };
          setFallbackCrops(cropsJson.crops || []);
        }
        if (pricesRes.ok) {
          const pricesJson = (await pricesRes.json()) as { marketPrices?: MarketPriceItem[] };
          setFallbackPrices(pricesJson.marketPrices || []);
        }
      } catch {
        // Non-blocking fallback
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch, language, t]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const weather: WeatherSnapshot | null = data?.weather ?? null;
  const crops: CropItem[] = data?.crops ?? fallbackCrops;
  const myCrops: FarmerMyCropItem[] =
    (data as (FarmerDashboardData & { myCrops?: FarmerMyCropItem[] }) | null)?.myCrops ??
    fallbackMyCrops;
  const alerts: AlertItem[] = data?.alerts ?? [];
  const marketPrices: MarketPriceItem[] = data?.marketPrices ?? fallbackPrices;

  return (
    <div className="space-y-6">
      {statusBanner && (
        <div
          role="status"
          className="p-4 rounded-2xl bg-[#edf3ed] border border-green-700/20 text-green-900 text-base font-semibold flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
            <span>{statusBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner('')}
            aria-label="Dismiss message"
            className="min-h-[36px] min-w-[36px] rounded-xl hover:bg-white/70 flex items-center justify-center text-green-900 shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-amber-50 border border-amber-700/20 text-amber-950 text-base font-medium flex flex-wrap items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-green-700 text-white font-bold text-sm hover:bg-green-800 transition-colors"
          >
            {t('retryBtn')}
          </button>
        </div>
      )}

      {/* Greeting Banner */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[#436050]">
            {user?.location || weather?.location || 'India'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#132a1e] mt-0.5">
            {t('greetingPrefix')} {user?.name}
          </h1>
          <p className="text-base text-[#436050] mt-1">{t('dashboardSubtitle')}</p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/weather')}
          className="self-start sm:self-auto min-h-[56px] px-5 py-3 rounded-2xl bg-[#edf3ed] hover:bg-[#dfeadd] text-[#132a1e] flex items-center gap-3 transition-colors"
        >
          {weather?.conditionKey === 'rain' || weather?.conditionKey === 'lightRain' ? (
            <CloudRain className="w-7 h-7 text-green-700 shrink-0" aria-hidden="true" />
          ) : weather?.conditionKey === 'sunny' ? (
            <Sun className="w-7 h-7 text-amber-600 shrink-0" aria-hidden="true" />
          ) : (
            <CloudSun className="w-7 h-7 text-green-700 shrink-0" aria-hidden="true" />
          )}
          <div className="text-left">
            <div className="text-xl font-bold tabular-nums leading-none">
              {weather ? `${weather.tempC}°C` : '--°C'}
            </div>
            <div className="text-xs font-semibold text-[#436050] mt-1">
              {weather ? t(weather.conditionKey as TranslationKey) : t('cardWeatherTitle')}
            </div>
          </div>
        </button>
      </section>

      {/* Quick Actions (4 Large Farmer-Friendly Touch Buttons) */}
      <section aria-labelledby="quick-actions-heading">
        <h2
          id="quick-actions-heading"
          className="text-lg font-bold text-[#132a1e] mb-3 px-1"
        >
          {t('quickActionsHeading')}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => navigate('/scan')}
            className="min-h-[84px] p-5 rounded-2xl bg-green-700 hover:bg-green-800 active:scale-[0.99] text-white flex items-center gap-4 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
          >
            <div className="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Camera className="w-7 h-7" aria-hidden="true" />
            </div>
            <span className="text-lg font-bold leading-snug">{t('actionScanPlant')}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/sow')}
            className="min-h-[84px] p-5 rounded-2xl bg-white hover:bg-[#edf3ed] active:scale-[0.99] border border-emerald-950/12 text-[#132a1e] flex items-center gap-4 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
          >
            <div className="w-12 h-12 rounded-xl bg-[#edf3ed] flex items-center justify-center text-green-700 shrink-0">
              <Calendar className="w-7 h-7" aria-hidden="true" />
            </div>
            <span className="text-lg font-bold leading-snug">{t('actionBestSow')}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/sell-profit')}
            className="min-h-[84px] p-5 rounded-2xl bg-white hover:bg-[#edf3ed] active:scale-[0.99] border border-emerald-950/12 text-[#132a1e] flex items-center gap-4 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
          >
            <div className="w-12 h-12 rounded-xl bg-[#edf3ed] flex items-center justify-center text-green-700 shrink-0">
              <TrendingUp className="w-7 h-7" aria-hidden="true" />
            </div>
            <span className="text-lg font-bold leading-snug">{t('actionSellProfit')}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/crops')}
            className="min-h-[84px] p-5 rounded-2xl bg-white hover:bg-[#edf3ed] active:scale-[0.99] border border-emerald-950/12 text-[#132a1e] flex items-center gap-4 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
          >
            <div className="w-12 h-12 rounded-xl bg-[#edf3ed] flex items-center justify-center text-green-700 shrink-0">
              <BookOpen className="w-7 h-7" aria-hidden="true" />
            </div>
            <span className="text-lg font-bold leading-snug">{t('actionCropsGuide')}</span>
          </button>
        </div>
      </section>

      {/* 4 Core Feature Cards — Clicking any card opens its page */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Card 1: Today's Weather -> /weather */}
        <button
          type="button"
          onClick={() => navigate('/weather')}
          className="w-full text-left bg-white hover:bg-[#fafcfa] hover:border-green-700/35 active:scale-[0.995] rounded-3xl border border-emerald-950/10 p-5 sm:p-6 flex flex-col justify-between transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
        >
          <div className="w-full">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <CloudSun className="w-6 h-6 text-green-700 shrink-0" aria-hidden="true" />
                <h2 className="text-xl font-bold text-[#132a1e]">
                  {t('cardWeatherTitle')}
                </h2>
              </div>
              <span className="min-h-[40px] px-3 py-2 rounded-xl text-sm font-bold text-green-800 bg-[#edf3ed] flex items-center gap-1 whitespace-nowrap">
                <span>{t('openDetails')}</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>

            {weather ? (
              <>
                <div className="flex items-baseline justify-between gap-4 pb-4 border-b border-emerald-950/10">
                  <div>
                    <div className="text-4xl font-bold tabular-nums text-[#132a1e]">
                      {weather.tempC}°C
                    </div>
                    <p className="text-base font-medium text-[#436050] mt-1">
                      {t(weather.conditionKey as TranslationKey)} · {t('feelsLikeLabel')}{' '}
                      <span className="tabular-nums">{weather.feelsLikeC}°C</span>
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-4 text-center">
                    <div>
                      <Droplets className="w-5 h-5 text-green-700 mx-auto mb-1" aria-hidden="true" />
                      <div className="text-base font-bold tabular-nums">
                        {weather.humidityPercent}%
                      </div>
                      <div className="text-xs text-[#436050]">{t('humidityLabel')}</div>
                    </div>
                    <div>
                      <CloudSun className="w-5 h-5 text-green-700 mx-auto mb-1" aria-hidden="true" />
                      <div className="text-base font-bold tabular-nums">
                        {weather.rainChancePercent}%
                      </div>
                      <div className="text-xs text-[#436050]">{t('rainLabel')}</div>
                    </div>
                    <div>
                      <Wind className="w-5 h-5 text-green-700 mx-auto mb-1" aria-hidden="true" />
                      <div className="text-base font-bold tabular-nums">{weather.windKmh}</div>
                      <div className="text-xs text-[#436050]">{t('windLabel')}</div>
                    </div>
                  </div>
                </div>

                <p className="mt-4 p-3.5 rounded-2xl bg-[#f6f9f6] text-base font-medium text-[#284736]">
                  {weather.todayAdvice}
                </p>
              </>
            ) : (
              <p className="p-4 rounded-2xl bg-[#f6f9f6] text-base font-medium text-[#436050]">
                {loading ? t('weatherLoadingHint') : t('weatherUnavailableHint')}
              </p>
            )}
          </div>
        </button>

        {/* Card 2: My Crops -> /crops */}
        <section
          onClick={() => navigate('/crops')}
          className="bg-white hover:bg-[#fafcfa] hover:border-green-700/35 rounded-3xl border border-emerald-950/10 p-5 sm:p-6 cursor-pointer transition-all"
        >
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <Sprout className="w-6 h-6 text-green-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-bold text-[#132a1e]">{t('cardCropsTitle')}</h2>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigate('/crops');
              }}
              className="min-h-[40px] px-3 py-2 rounded-xl text-sm font-bold text-green-800 bg-[#edf3ed] hover:bg-[#dfeadd] flex items-center gap-1 whitespace-nowrap"
            >
              <span>{t('viewAll')}</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {myCrops.length > 0 ? (
            <div className="divide-y divide-emerald-950/10">
              {myCrops.slice(0, 3).map((item) => {
                const label = item.cropName[language] || item.cropName.en;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/crops/${item.cropGuideId}`);
                    }}
                    className="w-full py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3 text-left hover:bg-[#f6f9f6] rounded-xl px-2 -mx-2 transition-colors min-h-[64px]"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-14 h-14 rounded-2xl bg-[#edf3ed] overflow-hidden shrink-0 flex items-center justify-center text-green-700">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={label}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Sprout className="w-6 h-6" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-lg font-bold text-[#132a1e] truncate">{label}</div>
                        <div className="text-sm font-medium text-green-800 tabular-nums mt-0.5">
                          {item.daysLeftToHarvest <= 0
                            ? t('cropReadyNowLabel')
                            : `${item.daysLeftToHarvest} ${t('cropDaysLeftLabel')}`}
                        </div>
                        {item.notes && (
                          <div className="text-sm text-[#436050] truncate mt-0.5">{item.notes}</div>
                        )}
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-[#436050] shrink-0" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          ) : crops.length === 0 ? (
            <p className="p-4 rounded-2xl bg-[#f6f9f6] text-base font-medium text-[#436050]">
              {loading ? t('loadingData') : t('emptyCrops')}
            </p>
          ) : (
            <div className="divide-y divide-emerald-950/10">
              {crops.slice(0, 3).map((crop) => (
                <button
                  key={crop.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate('/crops');
                  }}
                  className="w-full py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3 text-left hover:bg-[#f6f9f6] rounded-xl px-2 -mx-2 transition-colors min-h-[64px]"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-14 h-14 rounded-2xl bg-[#edf3ed] overflow-hidden shrink-0 flex items-center justify-center text-green-700">
                      {crop.imageUrl ? (
                        <img
                          src={crop.imageUrl}
                          alt={t(crop.nameKey as TranslationKey)}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Sprout className="w-6 h-6" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-lg font-bold text-[#132a1e] truncate">
                        {t(crop.nameKey as TranslationKey)}
                      </div>
                      <div className="text-sm text-[#436050] truncate">
                        {t(stageKeyToTranslation(crop.stageKey))} ·{' '}
                        <span className="tabular-nums">{crop.plantedDaysAgo}</span> {t('daysAgo')}
                      </div>
                      <div className="text-sm font-medium text-green-800 truncate mt-0.5">
                        {t(crop.nextActionKey as TranslationKey)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 text-sm font-semibold">
                    {crop.healthStatus === 'healthy' ? (
                      <span className="flex items-center gap-1 text-green-700">
                        <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span className="hidden sm:inline">{t('healthyLabel')}</span>
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-amber-700">
                        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span className="hidden sm:inline">{t('attentionLabel')}</span>
                      </span>
                    )}
                    <ChevronRight className="w-5 h-5 text-[#436050]" aria-hidden="true" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Card 3: Alerts -> /notifications */}
        <button
          type="button"
          onClick={() => navigate('/notifications')}
          className="w-full text-left bg-white hover:bg-[#fafcfa] hover:border-green-700/35 active:scale-[0.995] rounded-3xl border border-emerald-950/10 p-5 sm:p-6 flex flex-col justify-start transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
        >
          <div className="w-full flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <Bell className="w-6 h-6 text-green-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-bold text-[#132a1e]">{t('cardAlertsTitle')}</h2>
            </div>
            <span className="min-h-[40px] px-3 py-2 rounded-xl text-sm font-bold text-green-800 bg-[#edf3ed] flex items-center gap-1 whitespace-nowrap">
              <span>{t('viewAll')}</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>

          {alerts.length > 0 ? (
            <div className="w-full divide-y divide-emerald-950/10">
              {alerts.map((alert) => {
                const isUrgent = alert.severity === 'urgent' || alert.severity === 'warning';
                const severityText =
                  alert.severity === 'urgent'
                    ? t('severityUrgent')
                    : alert.severity === 'warning'
                      ? t('severityWarning')
                      : t('severityInfo');
                return (
                  <div
                    key={alert.id}
                    className="w-full py-3.5 first:pt-1 last:pb-1 flex items-start gap-3"
                  >
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                        isUrgent
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-[#edf3ed] text-green-700'
                      }`}
                    >
                      {isUrgent ? (
                        <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                      ) : (
                        <Bell className="w-5 h-5" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#436050]">
                        <span className={isUrgent ? 'text-amber-800' : 'text-green-800'}>
                          {severityText}
                        </span>{' '}
                        · {t(alert.timeAgoKey as TranslationKey)}
                      </div>
                      <div className="text-base font-bold text-[#132a1e] mt-0.5">
                        {t(alert.titleKey as TranslationKey)}
                      </div>
                      <p className="text-sm text-[#436050] mt-0.5">
                        {t(alert.messageKey as TranslationKey)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="w-full p-4 rounded-2xl bg-[#f6f9f6] text-base font-medium text-[#436050]">
              {loading ? t('loadingData') : t('emptyAlerts')}
            </p>
          )}
        </button>

        {/* Card 4: Market Prices -> /prices */}
        <button
          type="button"
          onClick={() => navigate('/prices')}
          className="w-full text-left bg-white hover:bg-[#fafcfa] hover:border-green-700/35 active:scale-[0.995] rounded-3xl border border-emerald-950/10 p-5 sm:p-6 flex flex-col justify-start transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
        >
          <div className="w-full flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <IndianRupee className="w-6 h-6 text-green-700 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-xl font-bold text-[#132a1e]">{t('cardPricesTitle')}</h2>
                {data && (
                  <p className="text-xs font-medium text-[#436050]">
                    {data.pricesAreSampleData ? t('sampleDataLabel') : t('liveDataLabel')}
                  </p>
                )}
              </div>
            </div>
            <span className="min-h-[40px] px-3 py-2 rounded-xl text-sm font-bold text-green-800 bg-[#edf3ed] flex items-center gap-1 whitespace-nowrap">
              <span>{t('viewAll')}</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </span>
          </div>

          {marketPrices.length > 0 ? (
            <div className="w-full divide-y divide-emerald-950/10">
              {marketPrices.slice(0, 4).map((item) => (
                <div
                  key={item.id}
                  className="w-full py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3 min-h-[56px]"
                >
                  <div className="min-w-0">
                    <div className="text-base font-bold text-[#132a1e] truncate">
                      {item.cropKey ? t(item.cropKey as TranslationKey) : item.cropName}
                    </div>
                    <div className="text-sm text-[#436050] truncate tabular-nums">
                      {item.marketName} · {item.priceDate}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-bold tabular-nums text-[#132a1e]">
                      ₹{item.pricePerKg}{' '}
                      <span className="text-xs font-medium text-[#436050]">
                        {t(item.unitKey as TranslationKey)}
                      </span>
                    </div>
                    <div
                      className={`text-xs font-bold tabular-nums flex items-center justify-end gap-0.5 ${
                        item.trend === 'up'
                          ? 'text-green-700'
                          : item.trend === 'down'
                            ? 'text-amber-700'
                            : 'text-[#436050]'
                      }`}
                    >
                      {item.trend === 'up' && (
                        <>
                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>+{item.changePercent}%</span>
                        </>
                      )}
                      {item.trend === 'down' && (
                        <>
                          <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>-{item.changePercent}%</span>
                        </>
                      )}
                      {item.trend === 'flat' && (
                        <>
                          <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>0%</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="w-full p-4 rounded-2xl bg-[#f6f9f6] text-base font-medium text-[#436050]">
              {loading ? t('loadingData') : t('emptyPrices')}
            </p>
          )}
        </button>
      </div>
    </div>
  );
}
