/**
 * Dashboard for crop buyers, agriculture traders and middlemen.
 *
 * One card per farmer: each crop they grow, and under it every variety with its land
 * and available quantity, plus when it is ready. From the card the buyer can chat with
 * the farmer, make an in-app audio call, or see the farmer's location on a map.
 */
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  ExternalLink,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  RotateCcw,
  Search,
  Sprout,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { CropVisual } from '../components/CropVisual';
import { useAuth } from '../context/AuthContext';
import { useComms } from '../context/CommsContext';
import { useLanguage } from '../context/LanguageContext';
import type { LanguageCode, LocalizedString, MarketFarmerListing } from '../types';
import { distanceKm } from '../utils/geoLocation';
import { BUYER_TYPE_LABELS, directionsUrl, formatAmount, formatDay, formatQuantity, mapsSearchUrl, toKg } from '../utils/market';

const PointMap = lazy(() => import('../components/PointMap'));

const TEXT: Record<LanguageCode, Record<string, string>> = {
  te: {
    welcome: 'నమస్కారం',
    title: 'రైతులు, వారి పంటలు',
    subtitle: 'ఒక్కో రైతు పండిస్తున్న పంటలు, ప్రతి రకం పరిమాణం. సందేశం పంపండి, యాప్‌లోనే కాల్ చేయండి.',
    allCrops: 'అన్ని పంటలు',
    search: 'రైతు పేరు లేదా ఊరు వెతకండి',
    land: 'భూమి',
    acres: 'ఎకరాలు',
    notGiven: 'పరిమాణం తెలపలేదు',
    noVarieties: 'రకాలు ఇంకా తెలపలేదు',
    readyNow: 'కోతకు సిద్ధం',
    readyIn: 'కోత',
    days: 'రోజుల్లో',
    total: 'మొత్తం',
    chat: 'సందేశం',
    call: 'కాల్',
    location: 'లొకేషన్',
    hideLocation: 'మ్యాప్ మూసివేయి',
    directions: 'Google Maps లో దారి',
    openMaps: 'Google Maps లో చూడండి',
    noCoords: 'ఈ రైతు మ్యాప్ లొకేషన్ ఇవ్వలేదు. చాట్‌లో లొకేషన్ అడగండి.',
    away: 'కి.మీ దూరం',
    you: 'మీరు',
    noListings: 'ఈ ఎంపికకు సరిపోయే రైతులు లేరు.',
    noFarmersYet: 'రైతులు ఇంకా పంటలు నమోదు చేయలేదు.',
    error: 'ఏదో తప్పు జరిగింది. మళ్ళీ ప్రయత్నించండి.',
    retry: 'మళ్ళీ ప్రయత్నించు',
    farmers: 'రైతులు',
  },
  hi: {
    welcome: 'नमस्ते',
    title: 'किसान और उनकी फसलें',
    subtitle: 'हर किसान की फसलें और हर किस्म की मात्रा। संदेश भेजें, ऐप में ही कॉल करें।',
    allCrops: 'सभी फसलें',
    search: 'किसान का नाम या गांव खोजें',
    land: 'ज़मीन',
    acres: 'एकड़',
    notGiven: 'मात्रा नहीं बताई',
    noVarieties: 'किस्में अभी नहीं बताईं',
    readyNow: 'कटाई के लिए तैयार',
    readyIn: 'कटाई',
    days: 'दिन में',
    total: 'कुल',
    chat: 'संदेश',
    call: 'कॉल',
    location: 'लोकेशन',
    hideLocation: 'मैप बंद करें',
    directions: 'Google Maps में रास्ता',
    openMaps: 'Google Maps में देखें',
    noCoords: 'इस किसान ने मैप लोकेशन नहीं दी। चैट में लोकेशन मांगें।',
    away: 'कि.मी. दूर',
    you: 'आप',
    noListings: 'इस चुनाव के लिए कोई किसान नहीं।',
    noFarmersYet: 'किसानों ने अभी फसलें नहीं जोड़ी हैं।',
    error: 'कुछ गलत हुआ। फिर कोशिश करें।',
    retry: 'फिर कोशिश करें',
    farmers: 'किसान',
  },
  en: {
    welcome: 'Welcome',
    title: 'Farmers and their crops',
    subtitle: 'What each farmer grows and how much of every variety. Message them or call inside the app.',
    allCrops: 'All crops',
    search: 'Search farmer or village',
    land: 'Land',
    acres: 'acres',
    notGiven: 'Quantity not given',
    noVarieties: 'Varieties not added yet',
    readyNow: 'Ready to harvest',
    readyIn: 'Harvest in',
    days: 'days',
    total: 'Total',
    chat: 'Chat',
    call: 'Call',
    location: 'Location',
    hideLocation: 'Hide map',
    directions: 'Directions in Google Maps',
    openMaps: 'Open in Google Maps',
    noCoords: 'This farmer has not shared a map location. Ask for it in chat.',
    away: 'km away',
    you: 'You',
    noListings: 'No farmers match this choice.',
    noFarmersYet: 'Farmers have not added crops yet.',
    error: 'Something went wrong. Please try again.',
    retry: 'Try again',
    farmers: 'farmers',
  },
};

const localized = (name: LocalizedString, language: LanguageCode) => name[language] || name.en;

export function BuyerDashboard() {
  const { user, authFetch } = useAuth();
  const { language } = useLanguage();
  const { startCall } = useComms();
  const navigate = useNavigate();
  const text = TEXT[language] || TEXT.en;

  const [farmers, setFarmers] = useState<MarketFarmerListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cropFilter, setCropFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [mapOpenFor, setMapOpenFor] = useState<string | null>(null);
  const [busyFarmer, setBusyFarmer] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/buyer/dashboard');
      const json = (await res.json().catch(() => ({}))) as { farmers?: MarketFarmerListing[]; error?: string };
      if (!res.ok || !Array.isArray(json.farmers)) throw new Error(json.error || text.error);
      setFarmers(json.farmers);
    } catch (err) {
      setError(err instanceof Error ? err.message : text.error);
    } finally {
      setLoading(false);
    }
  }, [authFetch, text.error]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Crops that appear in at least one farmer's list, most common first. */
  const cropOptions = useMemo(() => {
    const counts = new Map<string, { name: LocalizedString; count: number }>();
    for (const farmer of farmers) {
      for (const crop of farmer.crops) {
        const entry = counts.get(crop.cropGuideId) ?? { name: crop.cropName, count: 0 };
        entry.count += 1;
        counts.set(crop.cropGuideId, entry);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1].count - a[1].count);
  }, [farmers]);

  const myPoint =
    user?.latitude !== undefined && user?.longitude !== undefined ? { latitude: user.latitude, longitude: user.longitude } : null;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = farmers
      .map((farmer) => ({
        ...farmer,
        crops: cropFilter === 'all' ? farmer.crops : farmer.crops.filter((c) => c.cropGuideId === cropFilter),
        distance:
          myPoint && farmer.latitude !== undefined && farmer.longitude !== undefined
            ? distanceKm(myPoint.latitude, myPoint.longitude, farmer.latitude, farmer.longitude)
            : undefined,
      }))
      .filter((farmer) => farmer.crops.length > 0)
      .filter((farmer) => !q || farmer.farmerName.toLowerCase().includes(q) || farmer.farmerLocation.toLowerCase().includes(q));
    // Nearest first when both have a distance; otherwise keep the server order.
    return rows.sort((a, b) => (a.distance !== undefined && b.distance !== undefined ? a.distance - b.distance : 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farmers, cropFilter, query, myPoint?.latitude, myPoint?.longitude]);

  /** Opens (or reuses) the chat with a farmer and returns its id. */
  const openConversation = async (farmerId: string): Promise<string | null> => {
    setBusyFarmer(farmerId);
    try {
      const res = await authFetch('/api/chat/conversations', { method: 'POST', body: JSON.stringify({ farmerId }) });
      const json = (await res.json().catch(() => ({}))) as { conversation?: { id: string }; error?: string };
      if (!res.ok || !json.conversation) throw new Error(json.error || text.error);
      return json.conversation.id;
    } catch (err) {
      setError(err instanceof Error ? err.message : text.error);
      return null;
    } finally {
      setBusyFarmer(null);
    }
  };

  const handleChat = async (farmer: MarketFarmerListing) => {
    const id = await openConversation(farmer.farmerId);
    if (id) navigate(`/messages/${id}`);
  };

  const handleCall = async (farmer: MarketFarmerListing) => {
    const id = await openConversation(farmer.farmerId);
    if (id) void startCall(id, farmer.farmerName);
  };

  const businessName = user?.businessName || user?.name || '';
  const typeLabel = user?.buyerType ? BUYER_TYPE_LABELS[language][user.buyerType] : '';

  return (
    <div className="space-y-5">
      {/* Greeting */}
      <section className="rounded-3xl bg-gradient-to-br from-[#4a3426] to-[#2b1d14] text-white p-5 shadow-md">
        <p className="text-sm text-[#e8dccb]">{text.welcome},</p>
        <h1 className="text-2xl font-bold break-words">{businessName}</h1>
        {typeLabel && <p className="text-sm text-[#e8dccb] mt-0.5">{typeLabel}{user?.location ? ` · ${user.location}` : ''}</p>}
      </section>

      <section aria-labelledby="farmers-heading" className="space-y-3">
        <div className="px-1">
          <h2 id="farmers-heading" className="text-xl font-bold text-[#2b1d14]">
            {text.title}
          </h2>
          <p className="text-sm text-[#6b5444]">{text.subtitle}</p>
        </div>

        {/* Search */}
        <label className="relative block">
          <span className="sr-only">{text.search}</span>
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-[#8a7564]" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={text.search}
            className="w-full min-h-[48px] pl-11 pr-3.5 rounded-2xl border border-emerald-950/15 bg-white text-base text-[#2b1d14] focus:outline-2 focus:outline-green-700"
          />
        </label>

        {/* Crop filter */}
        {cropOptions.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" role="group" aria-label={text.allCrops}>
            {[['all', null] as const, ...cropOptions.map(([id, v]) => [id, v] as const)].map(([id, v]) => {
              const active = cropFilter === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCropFilter(id)}
                  className={`shrink-0 min-h-[40px] px-3.5 rounded-full text-sm font-bold border transition-colors ${
                    active ? 'bg-green-700 border-green-700 text-white' : 'bg-white border-emerald-950/15 text-[#4a3426] hover:bg-[#f3ece3]'
                  }`}
                >
                  {v ? `${localized(v.name, language)} (${v.count})` : text.allCrops}
                </button>
              );
            })}
          </div>
        )}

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
        ) : visible.length === 0 ? (
          <div className="p-8 rounded-3xl bg-white border border-emerald-950/10 text-center text-[#6b5444]">
            <Sprout className="w-10 h-10 mx-auto text-green-700/60 mb-2" aria-hidden="true" />
            {farmers.length === 0 ? text.noFarmersYet : text.noListings}
          </div>
        ) : (
          <>
            <p className="px-1 text-sm font-semibold text-[#6b5444]">
              {visible.length} {text.farmers}
            </p>
            <ul className="space-y-4">
              {visible.map((farmer) => {
                const hasCoords = farmer.latitude !== undefined && farmer.longitude !== undefined;
                const mapOpen = mapOpenFor === farmer.farmerId;
                const busy = busyFarmer === farmer.farmerId;
                return (
                  <li key={farmer.farmerId} className="rounded-3xl bg-white border border-emerald-950/10 shadow-sm overflow-hidden">
                    {/* Farmer */}
                    <div className="p-4 flex items-start gap-3">
                      <div className="w-12 h-12 rounded-full bg-green-700 text-white flex items-center justify-center text-xl font-bold shrink-0">
                        {farmer.farmerName.trim().charAt(0).toUpperCase() || '?'}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-lg font-bold text-[#2b1d14] break-words">{farmer.farmerName}</p>
                        <p className="text-sm text-[#6b5444] flex items-center gap-1">
                          <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span className="truncate">{farmer.farmerLocation}</span>
                          {farmer.distance !== undefined && (
                            <span className="shrink-0 font-semibold text-green-800">
                              · {formatAmount(Math.round(farmer.distance * 10) / 10, language)} {text.away}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    {/* Crops and varieties */}
                    <ul className="px-4 space-y-3">
                      {farmer.crops.map((crop) => {
                        const name = localized(crop.cropName, language);
                        const withQty = crop.varieties.filter((v) => v.quantity !== undefined);
                        const unit = withQty[0]?.unit;
                        const sameUnit = withQty.length > 1 && withQty.every((v) => v.unit === unit);
                        const totalKg = withQty.reduce((sum, v) => sum + toKg(v.quantity!, v.unit), 0);
                        return (
                          <li key={crop.myCropId} className="rounded-2xl bg-[#faf6f0] p-3">
                            <div className="flex items-center gap-3">
                              <CropVisual iconKey={crop.iconKey} imageUrl={crop.imageUrl} alt={name} sizeClass="w-12 h-12 rounded-xl" />
                              <div className="min-w-0 flex-1">
                                <p className="text-base font-bold text-[#2b1d14]">{name}</p>
                                <p className="text-xs font-semibold text-[#6b5444] inline-flex items-center gap-1">
                                  <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                                  {crop.daysLeftToHarvest <= 0
                                    ? text.readyNow
                                    : `${text.readyIn} ${crop.daysLeftToHarvest} ${text.days} · ${formatDay(crop.expectedHarvestDate, language)}`}
                                </p>
                              </div>
                            </div>
                            {crop.varieties.length === 0 ? (
                              <p className="mt-2 text-sm text-[#8a7564]">{text.noVarieties}</p>
                            ) : (
                              <ul className="mt-2.5 divide-y divide-emerald-950/10 rounded-xl bg-white border border-emerald-950/10">
                                {crop.varieties.map((variety) => (
                                  <li key={variety.id} className="px-3 py-2 flex items-center justify-between gap-3">
                                    <div className="min-w-0">
                                      <p className="text-sm font-bold text-[#2b1d14] break-words">{variety.name || name}</p>
                                      {variety.landAcres !== undefined && (
                                        <p className="text-xs text-[#6b5444]">
                                          {text.land}: {formatAmount(variety.landAcres, language)} {text.acres}
                                        </p>
                                      )}
                                    </div>
                                    <p
                                      className={`shrink-0 text-sm font-bold tabular-nums ${
                                        variety.quantity !== undefined ? 'text-green-800' : 'text-[#8a7564]'
                                      }`}
                                    >
                                      {variety.quantity !== undefined ? formatQuantity(variety.quantity, variety.unit, language) : text.notGiven}
                                    </p>
                                  </li>
                                ))}
                                {sameUnit && unit && (
                                  <li className="px-3 py-2 flex items-center justify-between gap-3 bg-[#f3ece3]/60">
                                    <p className="text-xs font-bold uppercase tracking-wide text-[#6b5444]">{text.total}</p>
                                    <p className="text-sm font-bold tabular-nums text-[#2b1d14]">
                                      {formatQuantity(totalKg / toKg(1, unit), unit, language)}
                                    </p>
                                  </li>
                                )}
                              </ul>
                            )}
                          </li>
                        );
                      })}
                    </ul>

                    {/* Location */}
                    {mapOpen && (
                      <div className="px-4 pt-3 space-y-2">
                        {hasCoords ? (
                          <>
                            <Suspense fallback={<div className="h-[200px] rounded-xl bg-[#efe7dc] animate-pulse" />}>
                              <PointMap
                                height={200}
                                points={[
                                  { latitude: farmer.latitude!, longitude: farmer.longitude!, label: farmer.farmerName, tone: 'main' },
                                  ...(myPoint ? [{ ...myPoint, label: text.you, tone: 'me' as const }] : []),
                                ]}
                              />
                            </Suspense>
                            <a
                              href={directionsUrl(farmer.latitude!, farmer.longitude!)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[44px] w-full rounded-xl bg-[#f3ece3] hover:bg-[#e8dccb] text-green-900 text-sm font-bold inline-flex items-center justify-center gap-1.5"
                            >
                              <Navigation className="w-4 h-4" aria-hidden="true" />
                              {text.directions}
                            </a>
                          </>
                        ) : (
                          <div className="p-3 rounded-xl bg-[#faf6f0] text-sm text-[#6b5444] space-y-2">
                            <p>{text.noCoords}</p>
                            <a
                              href={mapsSearchUrl(farmer.farmerLocation)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-bold text-green-900"
                            >
                              <ExternalLink className="w-4 h-4" aria-hidden="true" />
                              {text.openMaps}
                            </a>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Actions */}
                    <div className="p-4 grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleChat(farmer)}
                        className="min-h-[48px] rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <MessageCircle className="w-4 h-4" aria-hidden="true" />}
                        {text.chat}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCall(farmer)}
                        aria-label={`${text.call} ${farmer.farmerName}`}
                        className="min-h-[48px] rounded-2xl bg-[#f3ece3] hover:bg-[#e8dccb] disabled:opacity-60 text-green-900 text-sm font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <Phone className="w-4 h-4" aria-hidden="true" />
                        {text.call}
                      </button>
                      <button
                        type="button"
                        aria-expanded={mapOpen}
                        onClick={() => setMapOpenFor(mapOpen ? null : farmer.farmerId)}
                        className={`min-h-[48px] rounded-2xl text-sm font-bold inline-flex items-center justify-center gap-1.5 ${
                          mapOpen ? 'bg-[#4a3426] text-white' : 'bg-[#f3ece3] hover:bg-[#e8dccb] text-green-900'
                        }`}
                      >
                        <MapPin className="w-4 h-4" aria-hidden="true" />
                        {mapOpen ? text.hideLocation : text.location}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
