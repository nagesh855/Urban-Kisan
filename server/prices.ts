import { listAllPriceEntries, toCropSlug } from './db.ts';
import { getAiEstimatedCropPrice } from './gemini.ts';
import type {
  AdminPriceEntry,
  DetailedMarketPriceResult,
  LanguageCode,
  MarketPriceRecord,
  PriceHistoryPoint,
  UserRecord,
} from './types.ts';
import { localCropName } from '../src/utils/cropNames.ts';

function computeTrendFromEntries(entries: AdminPriceEntry[]): {
  trend: 'rising' | 'falling' | 'stable';
  changePercent: number;
} {
  if (entries.length < 2) {
    return { trend: 'stable', changePercent: 0 };
  }
  const sorted = [...entries].sort((a, b) => (a.date > b.date ? 1 : -1));
  const prev = sorted[sorted.length - 2].modalPricePerKg;
  const latest = sorted[sorted.length - 1].modalPricePerKg;
  if (prev <= 0) return { trend: 'stable', changePercent: 0 };

  const pct = ((latest - prev) / prev) * 100;
  const absRounded = Math.round(Math.abs(pct));

  if (pct >= 3) return { trend: 'rising', changePercent: Math.max(1, absRounded) };
  if (pct <= -3) return { trend: 'falling', changePercent: Math.max(1, absRounded) };
  return { trend: 'stable', changePercent: absRounded };
}

function buildSellSuggestion(params: {
  cropLabel: string;
  trend: 'rising' | 'falling' | 'stable';
  changePercent: number;
  modalPrice: number;
  minPrice: number;
  maxPrice: number;
  lang: LanguageCode;
}): { sellSuggestion: 'sell_now' | 'wait'; sellReason: string } {
  const { trend, changePercent, modalPrice, minPrice, maxPrice, lang } = params;
  // Admin-typed prices carry an English name: say it in the farmer's language.
  const cropLabel = localCropName(params.cropLabel, lang);
  const mid = (minPrice + maxPrice) / 2;
  const sellNow = trend === 'rising' || (trend === 'stable' && modalPrice >= mid);

  if (lang === 'te') {
    if (sellNow) {
      return {
        sellSuggestion: 'sell_now',
        sellReason:
          trend === 'rising'
            ? `${cropLabel} ధర గత నమోదు కంటే ${changePercent}% పెరిగింది (₹${modalPrice}/కిలో) — అమ్మడానికి మంచి సమయం.`
            : `${cropLabel} ధర ₹${modalPrice}/కిలో వద్ద స్థిరంగా ఉంది (కనిష్టం ₹${minPrice} – గరిష్టం ₹${maxPrice}) — తాజా పంటను అమ్మండి.`,
      };
    }
    return {
      sellSuggestion: 'wait',
      sellReason: `${cropLabel} ధర ${changePercent}% తగ్గింది (₹${modalPrice}/కిలో); 2–3 రోజులు ఆగండి లేదా అపార్ట్‌మెంట్లలో నేరుగా అమ్మండి.`,
    };
  }

  if (lang === 'hi') {
    if (sellNow) {
      return {
        sellSuggestion: 'sell_now',
        sellReason:
          trend === 'rising'
            ? `${cropLabel} का भाव पिछली प्रविष्टि से ${changePercent}% बढ़ा है (₹${modalPrice}/किलो) — बेचने का अच्छा समय है।`
            : `${cropLabel} का भाव ₹${modalPrice}/किलो पर स्थिर है (न्यूनतम ₹${minPrice} – अधिकतम ₹${maxPrice}) — ताज़ी उपज बेचें।`,
      };
    }
    return {
      sellSuggestion: 'wait',
      sellReason: `${cropLabel} का मंडी भाव ${changePercent}% घटा है; 2–3 दिन रुकें या सीधे अपार्टमेंट ग्राहकों को बेचें।`,
    };
  }

  if (sellNow) {
    return {
      sellSuggestion: 'sell_now',
      sellReason:
        trend === 'rising'
          ? `${cropLabel} price rose ${changePercent}% compared to the earlier saved entry (₹${modalPrice}/kg) — good time to sell.`
          : `${cropLabel} price is steady at ₹${modalPrice}/kg (range ₹${minPrice}–₹${maxPrice}/kg) — good rate for fresh harvest.`,
    };
  }
  return {
    sellSuggestion: 'wait',
    sellReason: `${cropLabel} price dipped ${changePercent}% (₹${modalPrice}/kg); consider waiting 2–3 days or selling directly to apartment buyers.`,
  };
}

function getAiEstimateBadgeText(lang: LanguageCode): string {
  if (lang === 'te') return 'AI అంచనా, అధికారిక ధర కాదు';
  if (lang === 'hi') return 'AI अनुमान, आधिकारिक भाव नहीं';
  return 'AI estimate, not an official price';
}

function collectAvailableCrops(entries: AdminPriceEntry[]): Array<{
  id: string;
  cropName: string;
  cropKey?: string;
}> {
  const bySlug = new Map<string, { id: string; cropName: string; cropKey?: string }>();
  for (const entry of entries) {
    if (!bySlug.has(entry.cropSlug)) {
      bySlug.set(entry.cropSlug, {
        id: entry.cropSlug,
        cropName: entry.crop,
        cropKey: entry.cropKey,
      });
    }
  }
  return Array.from(bySlug.values());
}

function getLatestEntryPerCrop(entries: AdminPriceEntry[]): AdminPriceEntry[] {
  const sorted = [...entries].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return a.updatedAt < b.updatedAt ? 1 : -1;
  });
  const bySlug = new Map<string, AdminPriceEntry>();
  for (const entry of sorted) {
    if (!bySlug.has(entry.cropSlug)) {
      bySlug.set(entry.cropSlug, entry);
    }
  }
  return Array.from(bySlug.values());
}

export async function getDetailedMandiPricesForFarmer(
  user: UserRecord,
  options: {
    cropQuery?: string;
    marketName?: string;
    language: LanguageCode;
  }
): Promise<DetailedMarketPriceResult> {
  const allEntries = listAllPriceEntries();
  const availableCrops = collectAvailableCrops(allEntries);

  const requestedRaw = (options.cropQuery || '').trim();
  const requestedSlug = toCropSlug(requestedRaw);

  let matchingEntries: AdminPriceEntry[] = [];
  if (!requestedRaw) {
    const firstCrop = availableCrops[0];
    if (firstCrop) {
      matchingEntries = allEntries.filter((e) => e.cropSlug === firstCrop.id);
    }
  } else {
    matchingEntries = allEntries.filter(
      (e) =>
        e.cropSlug === requestedSlug ||
        e.crop.toLowerCase() === requestedRaw.toLowerCase() ||
        e.crop.toLowerCase().includes(requestedRaw.toLowerCase()) ||
        (requestedSlug.length >= 3 && e.cropSlug.includes(requestedSlug))
    );
  }

  // If no saved price exists in DB for this crop, ask Gemini for an approximate range
  if (matchingEntries.length === 0 && requestedRaw) {
    const today = new Date().toISOString().slice(0, 10);
    const estimate = await getAiEstimatedCropPrice({
      crop: requestedRaw,
      location: user.location || 'India',
      language: options.language,
    });

    return {
      cropId: requestedSlug || requestedRaw.toLowerCase(),
      cropLabel: estimate.cropLabel || requestedRaw,
      selectedMarket: user.location || 'Local Market',
      availableMarkets: [],
      availableCrops,
      minPricePerKg: estimate.minPricePerKg,
      maxPricePerKg: estimate.maxPricePerKg,
      modalPricePerKg: estimate.modalPricePerKg,
      priceDate: today,
      trend: 'stable',
      changePercent: 0,
      sellSuggestion: 'sell_now',
      sellReason: estimate.note,
      historyPoints: [
        {
          date: today,
          minPricePerKg: estimate.minPricePerKg,
          maxPricePerKg: estimate.maxPricePerKg,
          modalPricePerKg: estimate.modalPricePerKg,
        },
      ],
      isSampleData: false,
      isAiEstimate: true,
      aiEstimateNote: getAiEstimateBadgeText(options.language),
    };
  }

  // Pick target crop slug from matched entries
  const primarySlug = matchingEntries[0]?.cropSlug || '';
  const cropEntries = matchingEntries.filter((e) => e.cropSlug === primarySlug);

  // Distinct markets available for this crop, sorted by latest date first
  const sortedCropEntries = [...cropEntries].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return a.updatedAt < b.updatedAt ? 1 : -1;
  });

  const availableMarkets = Array.from(new Set(sortedCropEntries.map((e) => e.market)));
  const requestedMarket = (options.marketName || '').trim();
  const selectedMarket =
    availableMarkets.find((m) => m.toLowerCase() === requestedMarket.toLowerCase()) ||
    availableMarkets[0] ||
    'Local Mandi';

  const marketEntries = sortedCropEntries.filter(
    (e) => e.market.toLowerCase() === selectedMarket.toLowerCase()
  );
  const activeEntries = marketEntries.length > 0 ? marketEntries : sortedCropEntries;
  const latest = activeEntries[0];

  const chronological = [...activeEntries].sort((a, b) => (a.date > b.date ? 1 : -1));
  const historyPoints: PriceHistoryPoint[] = chronological.map((e) => ({
    date: e.date,
    minPricePerKg: e.minPricePerKg,
    maxPricePerKg: e.maxPricePerKg,
    modalPricePerKg: e.modalPricePerKg,
  }));

  const { trend, changePercent } = computeTrendFromEntries(activeEntries);
  const { sellSuggestion, sellReason } = buildSellSuggestion({
    cropLabel: latest.crop,
    trend,
    changePercent,
    modalPrice: latest.modalPricePerKg,
    minPrice: latest.minPricePerKg,
    maxPrice: latest.maxPricePerKg,
    lang: options.language,
  });

  return {
    cropId: latest.cropSlug,
    cropKey: latest.cropKey,
    cropLabel: latest.crop,
    selectedMarket,
    availableMarkets,
    availableCrops,
    minPricePerKg: latest.minPricePerKg,
    maxPricePerKg: latest.maxPricePerKg,
    modalPricePerKg: latest.modalPricePerKg,
    priceDate: latest.date,
    trend,
    changePercent,
    sellSuggestion,
    sellReason,
    historyPoints,
    isSampleData: Boolean(latest.isSampleData),
    isAiEstimate: false,
  };
}

export function getSavedLatestPricesSummary(): {
  marketPrices: MarketPriceRecord[];
  isSampleData: boolean;
} {
  const allEntries = listAllPriceEntries();
  const latestPerCrop = getLatestEntryPerCrop(allEntries);

  const marketPrices: MarketPriceRecord[] = latestPerCrop.map((entry) => {
    const entriesForSameCropMarket = allEntries.filter(
      (e) =>
        e.cropSlug === entry.cropSlug &&
        e.market.toLowerCase() === entry.market.toLowerCase()
    );
    const { trend, changePercent } = computeTrendFromEntries(entriesForSameCropMarket);
    return {
      id: entry.id,
      cropId: entry.cropSlug,
      cropName: entry.crop,
      cropKey: entry.cropKey,
      marketName: entry.market,
      minPricePerKg: entry.minPricePerKg,
      maxPricePerKg: entry.maxPricePerKg,
      pricePerKg: entry.modalPricePerKg,
      priceDate: entry.date,
      unitKey: 'perKg',
      trend: trend === 'rising' ? 'up' : trend === 'falling' ? 'down' : 'flat',
      changePercent,
      isSampleData: Boolean(entry.isSampleData),
    };
  });

  const isSampleData = marketPrices.length > 0 && marketPrices.every((p) => p.isSampleData);
  return { marketPrices, isSampleData };
}
