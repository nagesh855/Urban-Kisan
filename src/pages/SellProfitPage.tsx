import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  IndianRupee,
  Loader2,
  Save,
  Sparkles,
  Square,
  Store,
  TrendingDown,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import type {
  MarketPriceItem,
  SellAdviceResult,
  SellProfitCosts,
  SellProfitHistoryItem,
} from '../types';
import { speakText, stopSpeaking } from '../utils/mediaAndSpeech';

interface NavPrefillState {
  cropId?: string;
  cropLabel?: string;
  pricePerKg?: number;
  marketName?: string;
  priceTrend?: 'rising' | 'falling' | 'stable';
}

function ProfitBarChart({
  totalCost,
  expectedIncome,
  netProfit,
  costLabel,
  incomeLabel,
  profitLabel,
}: {
  totalCost: number;
  expectedIncome: number;
  netProfit: number;
  costLabel: string;
  incomeLabel: string;
  profitLabel: string;
}) {
  const width = 480;
  const height = 210;
  const padLeft = 24;
  const padRight = 24;
  const padTop = 28;
  const padBottom = 38;
  const plotH = height - padTop - padBottom;

  const maxAbs = Math.max(100, totalCost, expectedIncome, Math.abs(netProfit));
  const zeroY = netProfit < 0 ? padTop + plotH * 0.68 : padTop + plotH;
  const maxBarAbove = zeroY - padTop;
  const maxBarBelow = padTop + plotH - zeroY;

  const bars = [
    {
      label: costLabel,
      value: totalCost,
      color: '#d97706',
      x: 68,
    },
    {
      label: incomeLabel,
      value: expectedIncome,
      color: '#7f5636',
      x: 204,
    },
    {
      label: profitLabel,
      value: netProfit,
      color: netProfit >= 0 ? '#42772e' : '#b45309',
      x: 340,
    },
  ];
  const barWidth = 72;

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block"
        role="img"
        aria-label="Total cost, expected income, and estimated profit bar chart"
      >
        <line
          x1={padLeft}
          y1={zeroY}
          x2={width - padRight}
          y2={zeroY}
          stroke="#d9c9b3"
          strokeWidth="1.5"
        />

        {bars.map((bar) => {
          const isNeg = bar.value < 0;
          const scaledHeight = isNeg
            ? Math.max(8, (Math.abs(bar.value) / maxAbs) * Math.max(24, maxBarBelow - 16))
            : Math.max(bar.value > 0 ? 8 : 2, (bar.value / maxAbs) * maxBarAbove);
          const y = isNeg ? zeroY : zeroY - scaledHeight;
          const labelY = isNeg ? zeroY + scaledHeight + 14 : y - 8;

          return (
            <g key={bar.label}>
              <rect
                x={bar.x}
                y={y}
                width={barWidth}
                height={scaledHeight}
                rx="10"
                fill={bar.color}
              />
              <text
                x={bar.x + barWidth / 2}
                y={labelY}
                textAnchor="middle"
                fontSize="12"
                fontWeight="700"
                fill="#2b1d14"
              >
                {bar.value < 0 ? `-₹${Math.abs(bar.value).toLocaleString('en-IN')}` : `₹${bar.value.toLocaleString('en-IN')}`}
              </text>
              <text
                x={bar.x + barWidth / 2}
                y={height - 8}
                textAnchor="middle"
                fontSize="12"
                fontWeight="600"
                fill="#6b5444"
              >
                {bar.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function SellProfitPage() {
  const routerNavigate = useNavigate();
  const location = useLocation();
  const prefill = (location.state as NavPrefillState | null) || null;
  const { language, t } = useLanguage();
  const { authFetch } = useAuth();

  const [marketRates, setMarketRates] = useState<MarketPriceItem[]>([]);
  const [selectedCropId, setSelectedCropId] = useState<string>(prefill?.cropId || 'tomato');
  const [cropName, setCropName] = useState<string>(prefill?.cropLabel || t('cropTomato'));
  const [quantityKg, setQuantityKg] = useState<string>('25');
  const [pricePerKg, setPricePerKg] = useState<string>(
    prefill?.pricePerKg ? String(prefill.pricePerKg) : '42'
  );
  const [marketName, setMarketName] = useState<string>(prefill?.marketName || 'Local Mandi');
  const [priceTrend, setPriceTrend] = useState<'rising' | 'falling' | 'stable'>(
    prefill?.priceTrend || 'stable'
  );
  const [costs, setCosts] = useState<SellProfitCosts>({
    seed: 120,
    fertilizer: 180,
    labour: 150,
    transport: 100,
    other: 50,
  });

  const [advice, setAdvice] = useState<SellAdviceResult | null>(null);
  const [history, setHistory] = useState<SellProfitHistoryItem[]>([]);
  const [loadingAdvice, setLoadingAdvice] = useState(false);
  const [savingCalc, setSavingCalc] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');
  const [isSpeaking, setIsSpeaking] = useState(false);

  const loadInitialData = useCallback(async () => {
    try {
      const [pricesRes, historyRes] = await Promise.all([
        authFetch(`/api/farmer/prices?lang=${encodeURIComponent(language)}`),
        authFetch('/api/farmer/sell-profit/history'),
      ]);
      if (pricesRes.ok) {
        const pricesJson = (await pricesRes.json()) as { marketPrices?: MarketPriceItem[] };
        if (Array.isArray(pricesJson.marketPrices)) {
          setMarketRates(pricesJson.marketPrices);
          if (!prefill?.pricePerKg && pricesJson.marketPrices.length > 0) {
            const match =
              pricesJson.marketPrices.find((p) => p.cropId === 'tomato') ||
              pricesJson.marketPrices[0];
            setSelectedCropId(match.cropId || 'tomato');
            setCropName(match.cropKey ? t(match.cropKey as TranslationKey) : match.cropName);
            setPricePerKg(String(match.pricePerKg));
            setMarketName(match.marketName);
            setPriceTrend(
              match.trend === 'up' ? 'rising' : match.trend === 'down' ? 'falling' : 'stable'
            );
          }
        }
      }
      if (historyRes.ok) {
        const histJson = (await historyRes.json()) as { history?: SellProfitHistoryItem[] };
        if (Array.isArray(histJson.history)) {
          setHistory(histJson.history);
        }
      }
    } catch {
      // Non-blocking background preload
    }
  }, [authFetch, language, prefill?.pricePerKg, t]);

  useEffect(() => {
    void loadInitialData();
    return () => {
      stopSpeaking();
    };
  }, [loadInitialData]);

  const parsedQty = Math.max(0, Number(quantityKg) || 0);
  const parsedPrice = Math.max(0, Number(pricePerKg) || 0);
  const totalCost = Math.round(
    (costs.seed + costs.fertilizer + costs.labour + costs.transport + costs.other) * 100
  ) / 100;
  const expectedIncome = Math.round(parsedQty * parsedPrice * 100) / 100;
  const netProfit = Math.round((expectedIncome - totalCost) * 100) / 100;

  const handleSelectCropOption = (item: MarketPriceItem) => {
    setSelectedCropId(item.cropId || item.id);
    setCropName(item.cropKey ? t(item.cropKey as TranslationKey) : item.cropName);
    setPricePerKg(String(item.pricePerKg));
    setMarketName(item.marketName);
    setPriceTrend(
      item.trend === 'up' ? 'rising' : item.trend === 'down' ? 'falling' : 'stable'
    );
    setStatusMsg('');
    setError('');
  };

  const handleCostChange = (field: keyof SellProfitCosts, rawVal: string) => {
    const clean = Math.max(0, Number(rawVal) || 0);
    setCosts((prev) => ({ ...prev, [field]: clean }));
  };

  const validateNumericInputs = () => {
    if (!cropName.trim() || parsedQty <= 0 || parsedPrice <= 0) {
      setError(t('validationMissingFields'));
      return false;
    }
    return true;
  };

  const handleSaveCalculation = async () => {
    setError('');
    setStatusMsg('');
    if (!validateNumericInputs()) return;

    setSavingCalc(true);
    try {
      const res = await authFetch('/api/farmer/sell-profit/history', {
        method: 'POST',
        body: JSON.stringify({
          crop: cropName.trim(),
          quantityKg: parsedQty,
          pricePerKg: parsedPrice,
          costs,
          marketName,
          priceTrend,
          language,
        }),
      });
      const json = (await res.json()) as {
        record?: SellProfitHistoryItem;
        error?: string;
      };
      if (!res.ok || !json.record) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setHistory((prev) => [json.record!, ...prev.filter((item) => item.id !== json.record!.id)]);
      setStatusMsg(t('sellSavedSuccess'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setSavingCalc(false);
    }
  };

  const handleGetSellingAdvice = async () => {
    setError('');
    setStatusMsg('');
    if (!validateNumericInputs()) return;

    stopSpeaking();
    setIsSpeaking(false);
    setLoadingAdvice(true);

    try {
      const res = await authFetch('/api/farmer/ai/sell-advice', {
        method: 'POST',
        body: JSON.stringify({
          crop: cropName.trim(),
          quantityKg: parsedQty,
          pricePerKg: parsedPrice,
          costs,
          marketName,
          priceTrend,
          language,
        }),
      });
      const json = (await res.json()) as {
        advice?: SellAdviceResult;
        savedRecord?: SellProfitHistoryItem;
        error?: string;
      };
      if (!res.ok || !json.advice) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setAdvice(json.advice);
      if (json.savedRecord) {
        setHistory((prev) => [
          json.savedRecord!,
          ...prev.filter((item) => item.id !== json.savedRecord!.id),
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setLoadingAdvice(false);
    }
  };

  const handleListenToggle = () => {
    if (!advice) return;
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }

    const whereText = advice.whereToSell
      .map((w) => `${w.channel}. ${w.why}. ${w.expectedPriceTip}`)
      .join('. ');
    const speechBody = [
      advice.summary,
      `${t('sellWhereToSellTitle')}: ${whereText}`,
      `${t('sellBetterPriceTitle')}: ${advice.howToGetBetterPrice.join('. ')}`,
      `${t('sellIncreaseProfitTitle')}: ${advice.howToIncreaseProfit.join('. ')}`,
    ]
      .filter(Boolean)
      .join(' ');

    const started = speakText(speechBody, language, {
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
    });
    if (!started) setIsSpeaking(false);
  };

  const handleLoadHistoryItem = (item: SellProfitHistoryItem) => {
    stopSpeaking();
    setIsSpeaking(false);
    setError('');
    setStatusMsg('');
    setSelectedCropId('');
    setCropName(item.crop);
    setQuantityKg(String(item.quantityKg));
    setPricePerKg(String(item.pricePerKg));
    setCosts(item.costs);
    setMarketName(item.marketName);
    setPriceTrend(item.priceTrend);
    setAdvice(item.advice || null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <BackButton />
          <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">
            {t('sellProfitPageTitle')}
          </h1>
          <p className="text-base text-[#6b5444] mt-1">{t('sellProfitPageSubtitle')}</p>
        </div>

        <button
          type="button"
          onClick={() => routerNavigate('/prices')}
          className="min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#f3ece3] hover:bg-[#e8dccb] text-green-900 text-sm sm:text-base font-bold inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap"
        >
          <IndianRupee className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t('sellCheckMandiBtn')}</span>
        </button>
      </div>

      {/* Main Calculator + Chart Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Crop, Quantity & Cost Inputs */}
        <section className="lg:col-span-6 bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-5">
          {marketRates.length > 0 && (
            <div>
              <span className="block text-sm font-bold text-[#6b5444] mb-2">
                {t('pricesSelectCrop')}
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {marketRates.slice(0, 9).map((item) => {
                  const active = selectedCropId === item.cropId;
                  const label = item.cropKey
                    ? t(item.cropKey as TranslationKey)
                    : item.cropName;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectCropOption(item)}
                      className={`min-h-[44px] px-3 py-2 rounded-2xl text-sm font-bold border text-left transition-colors ${
                        active
                          ? 'bg-green-700 text-white border-green-700'
                          : 'bg-[#faf6f0] text-[#2b1d14] border-emerald-950/12 hover:bg-[#f3ece3]'
                      }`}
                    >
                      <div className="truncate">{label}</div>
                      <div
                        className={`text-xs tabular-nums ${
                          active ? 'text-emerald-100' : 'text-[#6b5444]'
                        }`}
                      >
                        ₹{item.pricePerKg} {t('perKg')}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-1">
              <label
                htmlFor="sell-crop-name"
                className="block text-sm font-bold text-[#2b1d14] mb-1.5"
              >
                {t('sellCropLabel')}
              </label>
              <input
                id="sell-crop-name"
                type="text"
                value={cropName}
                onChange={(e) => {
                  setSelectedCropId('');
                  setCropName(e.target.value);
                }}
                className="w-full min-h-[48px] px-3.5 py-2.5 text-base bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] focus:outline-2 focus:outline-green-700"
              />
            </div>

            <div>
              <label
                htmlFor="sell-quantity"
                className="block text-sm font-bold text-[#2b1d14] mb-1.5"
              >
                {t('sellQuantityLabel')}
              </label>
              <input
                id="sell-quantity"
                type="number"
                min="0"
                step="0.5"
                value={quantityKg}
                onChange={(e) => setQuantityKg(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2.5 text-base tabular-nums bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] focus:outline-2 focus:outline-green-700"
              />
            </div>

            <div>
              <label
                htmlFor="sell-price"
                className="block text-sm font-bold text-[#2b1d14] mb-1.5"
              >
                {t('sellPricePerKgLabel')}
              </label>
              <input
                id="sell-price"
                type="number"
                min="0"
                step="1"
                value={pricePerKg}
                onChange={(e) => setPricePerKg(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2.5 text-base tabular-nums bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] focus:outline-2 focus:outline-green-700"
              />
            </div>
          </div>

          {/* 5 Cost Fields */}
          <div className="pt-2 border-t border-emerald-950/10">
            <h2 className="text-base font-bold text-[#2b1d14] mb-3">
              {t('sellCostsHeading')}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
              {(
                [
                  { key: 'seed', label: t('costSeed') },
                  { key: 'fertilizer', label: t('costFertilizer') },
                  { key: 'labour', label: t('costLabour') },
                  { key: 'transport', label: t('costTransport') },
                  { key: 'other', label: t('costOther') },
                ] as const
              ).map((item) => (
                <div key={item.key}>
                  <label
                    htmlFor={`cost-${item.key}`}
                    className="block text-xs font-bold text-[#6b5444] mb-1"
                  >
                    {item.label}
                  </label>
                  <input
                    id={`cost-${item.key}`}
                    type="number"
                    min="0"
                    value={costs[item.key]}
                    onChange={(e) => handleCostChange(item.key, e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-base tabular-nums bg-[#faf6f0] border border-emerald-950/15 rounded-xl text-[#2b1d14] focus:outline-2 focus:outline-green-700"
                  />
                </div>
              ))}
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
              className="p-4 rounded-2xl bg-[#f3ece3] border border-green-700/20 text-green-900 text-base font-semibold flex items-center gap-2"
            >
              <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
              <span>{statusMsg}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={() => void handleGetSellingAdvice()}
              disabled={loadingAdvice}
              className="flex-1 min-h-[54px] px-5 py-3 rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white text-base sm:text-lg font-bold flex items-center justify-center gap-2 transition-colors"
            >
              {loadingAdvice ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin shrink-0" aria-hidden="true" />
                  <span>{t('sellGettingAdvice')}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{t('sellGetAdviceBtn')}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleSaveCalculation()}
              disabled={savingCalc}
              className="min-h-[54px] px-5 py-3 rounded-2xl bg-[#f3ece3] hover:bg-[#e8dccb] disabled:opacity-60 text-green-900 text-base font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Save className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>{t('sellSaveCalcBtn')}</span>
            </button>
          </div>
        </section>

        {/* Right: Financial Summary & Bar Chart */}
        <section className="lg:col-span-6 bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="p-4 rounded-2xl bg-[#faf6f0] border border-emerald-950/10">
              <div className="text-xs font-bold text-[#6b5444]">{t('sellTotalCost')}</div>
              <div className="text-2xl font-bold tabular-nums text-amber-800 mt-1">
                ₹{totalCost.toLocaleString('en-IN')}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#faf6f0] border border-emerald-950/10">
              <div className="text-xs font-bold text-[#6b5444]">{t('sellExpectedIncome')}</div>
              <div className="text-2xl font-bold tabular-nums text-[#2b1d14] mt-1">
                ₹{expectedIncome.toLocaleString('en-IN')}
              </div>
            </div>

            <div
              className={`p-4 rounded-2xl border ${
                netProfit >= 0
                  ? 'bg-[#f3ece3] border-green-700/25 text-green-900'
                  : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              <div className="text-xs font-bold flex items-center gap-1">
                {netProfit >= 0 ? (
                  <TrendingUp className="w-3.5 h-3.5 text-green-700 shrink-0" aria-hidden="true" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {netProfit >= 0 ? t('sellEstimatedProfit') : t('sellEstimatedLoss')}
                </span>
              </div>
              <div className="text-2xl font-bold tabular-nums mt-1">
                {netProfit < 0
                  ? `-₹${Math.abs(netProfit).toLocaleString('en-IN')}`
                  : `₹${netProfit.toLocaleString('en-IN')}`}
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-emerald-950/10">
            <h2 className="text-lg font-bold text-[#2b1d14] mb-2">{t('sellChartTitle')}</h2>
            <ProfitBarChart
              totalCost={totalCost}
              expectedIncome={expectedIncome}
              netProfit={netProfit}
              costLabel={t('sellTotalCost')}
              incomeLabel={t('sellExpectedIncome')}
              profitLabel={netProfit >= 0 ? t('sellEstimatedProfit') : t('sellEstimatedLoss')}
            />
          </div>
        </section>
      </div>

      {/* Gemini Selling Advice Section */}
      {advice && (
        <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-emerald-950/10">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-[#2b1d14]">
                {cropName} · {t('sellGetAdviceBtn')}
              </h2>
              <p className="text-base text-[#4a3426] mt-1">{advice.summary}</p>
            </div>

            <button
              type="button"
              onClick={handleListenToggle}
              className={`min-h-[48px] px-5 py-2.5 rounded-2xl text-base font-bold inline-flex items-center gap-2 shrink-0 transition-colors ${
                isSpeaking
                  ? 'bg-amber-700 hover:bg-amber-800 text-white'
                  : 'bg-[#f3ece3] hover:bg-[#e8dccb] text-green-900'
              }`}
            >
              {isSpeaking ? (
                <>
                  <Square className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t('scanStopListenBtn')}</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{t('scanListenBtn')}</span>
                </>
              )}
            </button>
          </div>

          {/* Where to Sell */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Store className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
              <h3 className="text-lg font-bold text-[#2b1d14]">
                {t('sellWhereToSellTitle')}
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {advice.whereToSell.map((item, idx) => (
                <div
                  key={`${item.channel}-${idx}`}
                  className="p-4 rounded-2xl bg-[#faf6f0] border border-emerald-950/10 space-y-1.5"
                >
                  <div className="text-base font-bold text-[#2b1d14]">{item.channel}</div>
                  <p className="text-sm text-[#6b5444] leading-relaxed">{item.why}</p>
                  <p className="text-sm font-semibold text-green-800 pt-1">
                    {item.expectedPriceTip}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Better Price & Increase Profit */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="p-5 rounded-2xl bg-[#f3ece3]/70 border border-emerald-950/10 space-y-3">
              <h3 className="text-lg font-bold text-[#2b1d14]">
                {t('sellBetterPriceTitle')}
              </h3>
              <ul className="space-y-2 text-base text-[#4a3426]">
                {advice.howToGetBetterPrice.map((tip, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2
                      className="w-5 h-5 text-green-700 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="p-5 rounded-2xl bg-[#faf6f0] border border-emerald-950/10 space-y-3">
              <h3 className="text-lg font-bold text-[#2b1d14]">
                {t('sellIncreaseProfitTitle')}
              </h3>
              <ul className="space-y-2 text-base text-[#4a3426]">
                {advice.howToIncreaseProfit.map((tip, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <TrendingUp
                      className="w-5 h-5 text-green-700 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* Past Calculations History */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6">
        <div className="flex items-center gap-2 mb-4">
          <Clock className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
          <h2 className="text-xl font-bold text-[#2b1d14]">{t('sellHistoryTitle')}</h2>
        </div>

        {history.length === 0 ? (
          <p className="text-base text-[#6b5444]">{t('sellHistoryEmpty')}</p>
        ) : (
          <div className="divide-y divide-emerald-950/10">
            {history.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleLoadHistoryItem(item)}
                className="w-full py-4 first:pt-2 last:pb-2 px-3 -mx-3 rounded-2xl hover:bg-[#faf6f0] flex items-center justify-between gap-4 text-left transition-colors min-h-[64px]"
              >
                <div className="min-w-0">
                  <div className="text-lg font-bold text-[#2b1d14] truncate">
                    {item.crop} ·{' '}
                    <span className="tabular-nums">{item.quantityKg} kg</span>
                  </div>
                  <div className="text-sm text-[#6b5444] truncate">
                    {formatDate(item.createdAt)} · {item.marketName} · ₹{item.pricePerKg}{' '}
                    {t('perKg')}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div
                    className={`text-lg font-bold tabular-nums ${
                      item.netProfit >= 0 ? 'text-green-700' : 'text-amber-700'
                    }`}
                  >
                    {item.netProfit < 0
                      ? `-₹${Math.abs(item.netProfit).toLocaleString('en-IN')}`
                      : `+₹${item.netProfit.toLocaleString('en-IN')}`}
                  </div>
                  <div className="text-xs font-semibold text-[#6b5444]">
                    {item.advice ? t('sellGetAdviceBtn') : t('sellTotalCost') + `: ₹${item.totalCost}`}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
