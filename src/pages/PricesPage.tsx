import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  Calendar,
  Clock,
  IndianRupee,
  Loader2,
  MapPin,
  Minus,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { localCropName } from '../utils/cropNames';
import type { TranslationKey } from '../i18n/translations';
import type { DetailedMarketPriceResult, MarketPriceItem, PriceHistoryPoint } from '../types';

function PriceHistoryChart({
  history,
  minLabel,
  modalLabel,
  maxLabel,
}: {
  history: PriceHistoryPoint[];
  minLabel: string;
  modalLabel: string;
  maxLabel: string;
}) {
  if (history.length === 0) {
    return null;
  }

  const width = 640;
  const height = 220;

  // When only a single saved date exists, plot clean Min / Modal / Max price bars in ₹/kg
  if (history.length === 1) {
    const pt = history[0];
    const maxVal = Math.max(10, pt.maxPricePerKg * 1.2);
    const padTop = 32;
    const padBottom = 42;
    const plotH = height - padTop - padBottom;
    const baseY = padTop + plotH;

    const bars = [
      { label: minLabel, value: pt.minPricePerKg, color: '#56943c', x: 110 },
      { label: modalLabel, value: pt.modalPricePerKg, color: '#7f5636', x: 280 },
      { label: maxLabel, value: pt.maxPricePerKg, color: '#186ea0', x: 450 },
    ];
    const barW = 80;

    return (
      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block"
          role="img"
          aria-label="Min, modal, and max vegetable price per kg chart"
        >
          <line x1="40" y1={baseY} x2={width - 40} y2={baseY} stroke="#d9c9b3" strokeWidth="1.5" />
          {bars.map((b) => {
            const h = Math.max(10, (b.value / maxVal) * plotH);
            const y = baseY - h;
            return (
              <g key={b.label}>
                <rect x={b.x} y={y} width={barW} height={h} rx="12" fill={b.color} />
                <text
                  x={b.x + barW / 2}
                  y={y - 10}
                  textAnchor="middle"
                  fontSize="14"
                  fontWeight="700"
                  fill="#2b1d14"
                >
                  ₹{b.value}/kg
                </text>
                <text
                  x={b.x + barW / 2}
                  y={height - 14}
                  textAnchor="middle"
                  fontSize="13"
                  fontWeight="600"
                  fill="#6b5444"
                >
                  {b.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  // Multi-date saved price history line chart (₹ / kg)
  const padLeft = 52;
  const padRight = 24;
  const padTop = 24;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const values = history.map((h) => h.modalPricePerKg);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const pad = Math.max(4, Math.round((rawMax - rawMin) * 0.25));
  const minY = Math.max(0, Math.floor(rawMin - pad));
  const maxY = Math.ceil(rawMax + pad);
  const rangeY = Math.max(5, maxY - minY);
  const midY = Math.round((minY + maxY) / 2);

  const points = history.map((point, idx) => {
    const x = padLeft + (idx / (history.length - 1)) * plotW;
    const y = padTop + plotH - ((point.modalPricePerKg - minY) / rangeY) * plotH;
    return { x, y, point };
  });

  const linePoints = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = [
    `M ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)}`,
    ...points.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
    `L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)}`,
    'Z',
  ].join(' ');

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block"
        role="img"
        aria-label="Saved price history chart in rupees per kg"
      >
        <defs>
          <linearGradient id="savedPriceArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7f5636" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#7f5636" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[minY, midY, maxY].map((val) => {
          const y = padTop + plotH - ((val - minY) / rangeY) * plotH;
          return (
            <g key={val}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#e6d9c6"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="11"
                fontWeight="600"
                fill="#6b5444"
              >
                ₹{val}
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill="url(#savedPriceArea)" />
        <polyline
          fill="none"
          stroke="#7f5636"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={linePoints}
        />

        {points.map((p) => (
          <g key={p.point.date}>
            <circle
              cx={p.x}
              cy={p.y}
              r={5}
              fill="#7f5636"
              stroke="#ffffff"
              strokeWidth="2"
            />
            <text
              x={p.x}
              y={Math.max(14, p.y - 10)}
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              fill="#2b1d14"
            >
              ₹{p.point.modalPricePerKg}
            </text>
          </g>
        ))}

        <text x={padLeft} y={height - 10} textAnchor="start" fontSize="11" fill="#6b5444">
          {history[0].date}
        </text>
        <text
          x={width - padRight}
          y={height - 10}
          textAnchor="end"
          fontSize="11"
          fontWeight="700"
          fill="#2b1d14"
        >
          {history[history.length - 1].date}
        </text>
      </svg>
    </div>
  );
}

export function PricesPage() {
  const routerNavigate = useNavigate();
  const { language, t } = useLanguage();
  const { authFetch } = useAuth();

  const [selectedCropQuery, setSelectedCropQuery] = useState<string>('tomato');
  const [customSearchInput, setCustomSearchInput] = useState<string>('');
  const [selectedMarket, setSelectedMarket] = useState<string>('');
  const [detail, setDetail] = useState<DetailedMarketPriceResult | null>(null);
  const [allRates, setAllRates] = useState<MarketPriceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadPrices = useCallback(
    async (cropQuery: string, marketName: string) => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({
          crop: cropQuery,
          lang: language,
        });
        if (marketName) params.set('market', marketName);

        const res = await authFetch(`/api/farmer/prices?${params.toString()}`);
        const json = (await res.json()) as {
          detail?: DetailedMarketPriceResult;
          marketPrices?: MarketPriceItem[];
          error?: string;
        };
        if (!res.ok || !json.detail) {
          throw new Error(json.error || t('errorGeneric'));
        }
        setDetail(json.detail);
        if (Array.isArray(json.marketPrices)) {
          setAllRates(json.marketPrices);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : t('errorGeneric'));
      } finally {
        setLoading(false);
      }
    },
    [authFetch, language, t]
  );

  useEffect(() => {
    void loadPrices(selectedCropQuery, selectedMarket);
  }, [loadPrices, selectedCropQuery, selectedMarket]);

  const handleSelectSavedCrop = (cropId: string) => {
    setSelectedMarket('');
    setSelectedCropQuery(cropId);
  };

  const handleCustomSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = customSearchInput.trim();
    if (!clean) return;
    setSelectedMarket('');
    setSelectedCropQuery(clean);
  };

  const handleOpenSellProfit = () => {
    if (!detail) {
      routerNavigate('/sell-profit');
      return;
    }
    const label = detail.cropKey
      ? t(detail.cropKey as TranslationKey)
      : detail.cropLabel;
    routerNavigate('/sell-profit', {
      state: {
        cropId: detail.cropId,
        cropLabel: label,
        pricePerKg: detail.modalPricePerKg,
        marketName: detail.selectedMarket,
        priceTrend: detail.trend,
      },
    });
  };

  const displayCropTitle = detail
    ? detail.cropKey
      ? t(detail.cropKey as TranslationKey)
      : detail.cropLabel
    : '';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <BackButton />
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">
              {t('pricesPageTitle')}
            </h1>
            {detail && !detail.isAiEstimate && (
              <span className="text-xs font-semibold text-[#6b5444]">
                · {detail.isSampleData ? t('sampleDataLabel') : t('liveDataLabel')}
              </span>
            )}
          </div>
          <p className="text-base text-[#6b5444] mt-1">{t('pricesPageSubtitle')}</p>
        </div>

        <button
          type="button"
          onClick={handleOpenSellProfit}
          className="min-h-[48px] px-5 py-3 rounded-2xl bg-green-700 hover:bg-green-800 text-white text-base font-bold inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap transition-colors"
        >
          <Calculator className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{t('pricesGoSellProfit')}</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-base font-medium flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadPrices(selectedCropQuery, selectedMarket)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-900 text-white text-sm font-bold"
          >
            {t('retryBtn')}
          </button>
        </div>
      )}

      {/* Search any other crop (triggers Gemini estimate if not in saved DB) */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-5">
        <form onSubmit={handleCustomSearchSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search
              className="w-5 h-5 text-[#6b5444] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={customSearchInput}
              onChange={(e) => setCustomSearchInput(e.target.value)}
              placeholder={t('pricesSearchPlaceholder')}
              className="w-full min-h-[52px] pl-12 pr-4 py-3 text-base bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] focus:outline-2 focus:outline-green-700"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !customSearchInput.trim()}
            className="min-h-[52px] px-6 py-3 rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white text-base font-bold inline-flex items-center justify-center gap-2 shrink-0"
          >
            {loading ? (
              <Loader2 className="w-5 h-5 animate-spin shrink-0" aria-hidden="true" />
            ) : (
              <Search className="w-5 h-5 shrink-0" aria-hidden="true" />
            )}
            <span>{t('pricesCheckBtn')}</span>
          </button>
        </form>

        {detail && detail.availableCrops.length > 0 && (
          <div>
            <h2 className="text-base font-bold text-[#2b1d14] mb-3">
              {t('pricesSelectCrop')} ({detail.availableCrops.length})
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2.5">
              {detail.availableCrops.map((crop) => {
                const active = !detail.isAiEstimate && detail.cropId === crop.id;
                const label = crop.cropKey
                  ? t(crop.cropKey as TranslationKey)
                  : localCropName(crop.cropName, language);
                return (
                  <button
                    key={crop.id}
                    type="button"
                    onClick={() => handleSelectSavedCrop(crop.id)}
                    className={`min-h-[44px] px-3 py-2 rounded-2xl text-sm font-bold border text-left truncate transition-colors ${
                      active
                        ? 'bg-green-700 text-white border-green-700'
                        : 'bg-[#faf6f0] text-[#2b1d14] border-emerald-950/12 hover:bg-[#f3ece3]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {detail && !detail.isAiEstimate && detail.availableMarkets.length > 1 && (
          <div>
            <div className="flex items-center gap-2 mb-2.5">
              <MapPin className="w-4 h-4 text-green-700 shrink-0" aria-hidden="true" />
              <h2 className="text-base font-bold text-[#2b1d14]">{t('pricesSelectMandi')}</h2>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {detail.availableMarkets.map((mkt) => {
                const active = detail.selectedMarket === mkt;
                return (
                  <button
                    key={mkt}
                    type="button"
                    onClick={() => setSelectedMarket(mkt)}
                    className={`min-h-[44px] px-4 py-2 rounded-2xl text-sm font-bold border transition-colors ${
                      active
                        ? 'bg-[#f3ece3] border-green-700 text-green-900'
                        : 'bg-[#faf6f0] border-emerald-950/12 text-[#2b1d14] hover:bg-[#f3ece3]'
                    }`}
                  >
                    {mkt}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {loading && !detail ? (
        <div className="bg-white rounded-3xl border border-emerald-950/10 p-8 text-center text-base text-[#6b5444]">
          {t('loadingData')}
        </div>
      ) : (
        detail && (
          <>
            {/* AI Estimate Notice when crop was not in saved DB */}
            {detail.isAiEstimate && (
              <div
                role="status"
                className="p-4 sm:p-5 rounded-3xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-3"
              >
                <Sparkles className="w-6 h-6 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-lg font-bold">
                    {detail.aiEstimateNote || t('pricesAiEstimateLabel')}
                  </div>
                  <p className="text-sm sm:text-base mt-1">{detail.sellReason}</p>
                </div>
              </div>
            )}

            {/* Price Summary + Chart */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <section className="lg:col-span-5 bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 flex flex-col justify-between gap-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#6b5444]">
                      {displayCropTitle} · {detail.selectedMarket}
                    </span>
                    <span className="text-xs font-semibold text-[#6b5444]">
                      {detail.isAiEstimate
                        ? t('pricesAiEstimateLabel')
                        : detail.isSampleData
                          ? t('sampleDataLabel')
                          : t('liveDataLabel')}
                    </span>
                  </div>

                  <div className="mt-3 flex items-baseline gap-2">
                    <span className="text-4xl sm:text-5xl font-bold tabular-nums text-[#2b1d14]">
                      ₹{detail.modalPricePerKg}
                    </span>
                    <span className="text-lg font-semibold text-[#6b5444]">
                      {t('perKg')}
                    </span>
                  </div>

                  <div className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-[#6b5444]">
                    <Calendar className="w-4 h-4 text-green-700 shrink-0" aria-hidden="true" />
                    <span>
                      {t('pricesDateLabel')}:{' '}
                      <strong className="tabular-nums text-[#2b1d14]">
                        {detail.priceDate}
                      </strong>
                    </span>
                  </div>

                  <div className="mt-4 pt-4 border-t border-emerald-950/10 grid grid-cols-2 gap-4">
                    <div>
                      <div className="text-xs font-semibold text-[#6b5444]">
                        {t('pricesMinMaxRange')}
                      </div>
                      <div className="text-base font-bold tabular-nums text-[#2b1d14] mt-0.5">
                        ₹{detail.minPricePerKg} – ₹{detail.maxPricePerKg} {t('perKg')}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-[#6b5444]">
                        {t('pricesTodayRate')}
                      </div>
                      <div
                        className={`text-base font-bold tabular-nums inline-flex items-center gap-1 mt-0.5 ${
                          detail.trend === 'rising'
                            ? 'text-green-700'
                            : detail.trend === 'falling'
                              ? 'text-amber-700'
                              : 'text-[#6b5444]'
                        }`}
                      >
                        {detail.trend === 'rising' && (
                          <>
                            <TrendingUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>
                              {t('pricesTrendRising')} (+{detail.changePercent}%)
                            </span>
                          </>
                        )}
                        {detail.trend === 'falling' && (
                          <>
                            <TrendingDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>
                              {t('pricesTrendFalling')} (-{detail.changePercent}%)
                            </span>
                          </>
                        )}
                        {detail.trend === 'stable' && (
                          <>
                            <Minus className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>{t('pricesTrendStable')}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {!detail.isAiEstimate && (
                  <div
                    className={`p-4 rounded-2xl border ${
                      detail.sellSuggestion === 'sell_now'
                        ? 'bg-[#f3ece3] border-green-700/25 text-[#2b1d14]'
                        : 'bg-amber-50 border-amber-300 text-amber-950'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-lg font-bold">
                      {detail.sellSuggestion === 'sell_now' ? (
                        <TrendingUp className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
                      ) : (
                        <Clock className="w-5 h-5 text-amber-700 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {detail.sellSuggestion === 'sell_now'
                          ? t('pricesSellNow')
                          : t('pricesWait')}
                      </span>
                    </div>
                    <p className="text-sm sm:text-base mt-1.5 leading-relaxed">
                      {detail.sellReason}
                    </p>
                  </div>
                )}
              </section>

              <section className="lg:col-span-7 bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 className="text-lg sm:text-xl font-bold text-[#2b1d14]">
                    {t('prices30DayChartTitle')}
                  </h2>
                  <span className="text-xs font-semibold text-[#6b5444] tabular-nums">
                    {displayCropTitle} · {detail.priceDate}
                  </span>
                </div>

                <PriceHistoryChart
                  history={detail.historyPoints}
                  minLabel={t('pricesMinPrice')}
                  modalLabel={t('pricesModalPrice')}
                  maxLabel={t('pricesMaxPrice')}
                />

                <div className="mt-4 pt-3 border-t border-emerald-950/10 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#f3ece3] text-green-700 flex items-center justify-center shrink-0">
                    <IndianRupee className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <p className="text-sm text-[#6b5444] leading-relaxed">
                    <strong className="text-[#2b1d14]">{t('pricesProfitTipTitle')}: </strong>
                    {t('pricesProfitTipBody')}
                  </p>
                </div>
              </section>
            </div>

            {/* All 20+ Saved Vegetable Prices */}
            <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h2 className="text-xl font-bold text-[#2b1d14]">
                  {t('pricesOtherMandisTitle')}
                </h2>
                <span className="text-xs font-semibold text-[#6b5444]">
                  {allRates.every((r) => r.isSampleData)
                    ? t('sampleDataLabel')
                    : t('liveDataLabel')}
                </span>
              </div>

              <div className="divide-y divide-emerald-950/10">
                {allRates.map((item) => {
                  const isSelected = !detail.isAiEstimate && item.cropId === detail.cropId;
                  const label = item.cropKey
                    ? t(item.cropKey as TranslationKey)
                    : localCropName(item.cropName, language);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectSavedCrop(item.cropId)}
                      className={`w-full py-4 first:pt-2 last:pb-2 px-3 -mx-3 rounded-2xl flex items-center justify-between gap-4 text-left transition-colors min-h-[64px] ${
                        isSelected ? 'bg-[#f3ece3]' : 'hover:bg-[#faf6f0]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-lg font-bold text-[#2b1d14] truncate">
                          {label}
                        </div>
                        <div className="text-sm text-[#6b5444] truncate tabular-nums">
                          {item.marketName} · {item.priceDate} · ₹{item.minPricePerKg}–₹
                          {item.maxPricePerKg}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xl font-bold tabular-nums text-[#2b1d14]">
                          ₹{item.pricePerKg}{' '}
                          <span className="text-sm font-medium text-[#6b5444]">
                            {t(item.unitKey as TranslationKey)}
                          </span>
                        </div>
                        <div
                          className={`text-sm font-bold tabular-nums inline-flex items-center gap-0.5 ${
                            item.trend === 'up'
                              ? 'text-green-700'
                              : item.trend === 'down'
                                ? 'text-amber-700'
                                : 'text-[#6b5444]'
                          }`}
                        >
                          {item.trend === 'up' && (
                            <>
                              <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                              <span>+{item.changePercent}%</span>
                            </>
                          )}
                          {item.trend === 'down' && (
                            <>
                              <ArrowDownRight className="w-4 h-4" aria-hidden="true" />
                              <span>-{item.changePercent}%</span>
                            </>
                          )}
                          {item.trend === 'flat' && (
                            <>
                              <Minus className="w-4 h-4" aria-hidden="true" />
                              <span>{t('pricesTrendStable')}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        )
      )}
    </div>
  );
}
