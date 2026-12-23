import type {
  DailyForecastItem,
  HourlyRainPoint,
  LanguageCode,
  UserRecord,
  WeatherSnapshot,
} from './types.ts';
import { updateUserCoordinates } from './db.ts';
import { describeFarmRisk, detectFarmRisks, type RawRisk } from './farmRisks.ts';
import { fetchForecastWithFallback } from './weatherProviders.ts';

type ForecastPayload = Omit<WeatherSnapshot, 'location' | 'todayAdvice' | 'risks'> & { rawRisks: RawRisk[] };

interface CachedForecastEntry {
  expiresAt: number;
  payload: ForecastPayload;
}

/** Adds the per-language parts (place name, today's advice, risk wording) to a cached forecast. */
function finalizeSnapshot(payload: ForecastPayload, locationLabel: string, language: LanguageCode): WeatherSnapshot {
  const { rawRisks, ...rest } = payload;
  return {
    ...rest,
    location: locationLabel,
    todayAdvice: buildTodayAdvice(payload.hourlyToday, payload.dailyForecast[0], language),
    risks: rawRisks.map((risk) => describeFarmRisk(risk, language, locationLabel)),
  };
}

/** Current US AQI and PM2.5 (Open-Meteo air quality). Never throws. */
async function fetchAirQuality(latitude: number, longitude: number): Promise<{ aqi: number | null; pm25: number | null }> {
  try {
    const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
    url.searchParams.set('latitude', String(latitude));
    url.searchParams.set('longitude', String(longitude));
    url.searchParams.set('current', 'us_aqi,pm2_5');
    url.searchParams.set('timezone', 'auto');
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return { aqi: null, pm25: null };
    const data = (await res.json()) as { current?: { us_aqi?: number; pm2_5?: number } };
    const aqi = data.current?.us_aqi;
    const pm25 = data.current?.pm2_5;
    return {
      aqi: typeof aqi === 'number' ? Math.round(aqi) : null,
      pm25: typeof pm25 === 'number' ? Math.round(pm25) : null,
    };
  } catch {
    return { aqi: null, pm25: null };
  }
}

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const forecastCache = new Map<string, CachedForecastEntry>();

const DEFAULT_COORDS = { latitude: 17.385, longitude: 78.4867 }; // Hyderabad fallback

export function mapWmoCodeToCondition(
  code: number
): 'partlyCloudy' | 'sunny' | 'lightRain' | 'rain' {
  if (code === 0 || code === 1) return 'sunny';
  if (code === 2 || code === 3 || code === 45 || code === 48) return 'partlyCloudy';
  if ((code >= 51 && code <= 57) || code === 80) return 'lightRain';
  if (code >= 61) return 'rain';
  return 'partlyCloudy';
}

interface GeocodeHit {
  latitude: number;
  longitude: number;
  name: string;
  admin1?: string;
  admin2?: string;
  country_code?: string;
}

const normalizePlace = (value: string | undefined) =>
  (value || '').toLowerCase().replace(/[^a-z]/g, '');

/**
 * Finds a place (Open-Meteo / GeoNames). Indian results come first; when a state or
 * district is known, a result inside it is preferred, so "Kothapeta, Andhra Pradesh"
 * does not land on a Kothapeta in Telangana.
 */
async function geocodePlace(
  query: string,
  hints: { state?: string; district?: string } = {}
): Promise<GeocodeHit | null> {
  const clean = query.trim();
  if (!clean) return null;

  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', clean);
  url.searchParams.set('count', '10');
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');

  const res = await fetch(url.toString(), {
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;

  const data = (await res.json()) as { results?: GeocodeHit[] };
  if (!Array.isArray(data.results) || data.results.length === 0) return null;

  const indian = data.results.filter((r) => r.country_code === 'IN');
  const pool = indian.length > 0 ? indian : data.results;
  const state = normalizePlace(hints.state);
  const district = normalizePlace(hints.district);
  const inDistrict = district
    ? pool.find((r) => normalizePlace(r.admin2).includes(district) || district.includes(normalizePlace(r.admin2) || '#'))
    : undefined;
  const inState = state
    ? pool.find((r) => normalizePlace(r.admin1).includes(state) || state.includes(normalizePlace(r.admin1) || '#'))
    : undefined;
  return inDistrict || inState || pool[0];
}

async function geocodePlaceName(
  query: string
): Promise<{ latitude: number; longitude: number } | null> {
  const hit = await geocodePlace(query);
  return hit ? { latitude: hit.latitude, longitude: hit.longitude } : null;
}

export interface WeatherPlaceQuery {
  /** Town or village name in English letters, e.g. "Bhimavaram". */
  place: string;
  district?: string;
  state?: string;
}

/**
 * Weather for a place the farmer named ("Guntur lo vana padutunda?"), not their saved
 * location. Returns null when the place cannot be found. Tries the place, then the
 * district (small villages are often missing from the gazetteer).
 */
export async function getWeatherForPlace(
  query: WeatherPlaceQuery,
  language: LanguageCode
): Promise<WeatherSnapshot | null> {
  const hints = { state: query.state, district: query.district };
  let hit: GeocodeHit | null = null;
  let label = '';
  // "West Godāvari District" -> "West Godavari", so the name reads well aloud.
  const plain = (value?: string) =>
    (value || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+District$/i, '').trim();
  try {
    hit = await geocodePlace(query.place, hints);
    if (hit) {
      const name = plain(hit.name);
      const district = plain(hit.admin2);
      label = [name, district && district !== name ? district : '', plain(hit.admin1)].filter(Boolean).join(', ');
    } else if (query.district) {
      hit = await geocodePlace(query.district, { state: query.state });
      if (hit) label = `${query.place} (${[plain(hit.name), plain(hit.admin1)].filter(Boolean).join(', ')})`;
    }
  } catch {
    hit = null;
  }
  if (!hit) return null;
  return getWeatherByCoordinates({
    latitude: hit.latitude,
    longitude: hit.longitude,
    locationLabel: label || query.place,
    language,
  });
}

export async function resolveFarmerCoordinates(
  user: UserRecord
): Promise<{ latitude: number; longitude: number }> {
  if (
    typeof user.latitude === 'number' &&
    Number.isFinite(user.latitude) &&
    typeof user.longitude === 'number' &&
    Number.isFinite(user.longitude)
  ) {
    return { latitude: user.latitude, longitude: user.longitude };
  }

  let coords: { latitude: number; longitude: number } | null = null;
  try {
    coords = await geocodePlaceName(user.location);
    if (!coords && user.location.includes(',')) {
      const parts = user.location
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const cityCandidate = parts[parts.length - 1];
      if (cityCandidate) {
        coords = await geocodePlaceName(cityCandidate);
      }
    }
  } catch {
    coords = null;
  }

  const finalCoords = coords || DEFAULT_COORDS;
  await updateUserCoordinates(user.id, finalCoords.latitude, finalCoords.longitude);
  return finalCoords;
}

function formatHourLabel(isoTime: string): string {
  const hourPart = Number(isoTime.slice(11, 13));
  if (Number.isNaN(hourPart)) return isoTime.slice(11, 16);
  if (hourPart === 0) return '12 AM';
  if (hourPart < 12) return `${hourPart} AM`;
  if (hourPart === 12) return '12 PM';
  return `${hourPart - 12} PM`;
}

export function buildTodayAdvice(
  hourlyToday: HourlyRainPoint[],
  todayForecast: DailyForecastItem | undefined,
  language: LanguageCode
): string {
  // Check remaining or daytime hours for highest rain chance
  const nowHour = new Date().getHours();
  const upcomingHours = hourlyToday.filter((_, idx) => idx >= nowHour);
  const scanHours = upcomingHours.length > 0 ? upcomingHours : hourlyToday;

  let peakRainHour: HourlyRainPoint | null = null;
  for (const pt of scanHours) {
    if (!peakRainHour || pt.rainChancePercent > peakRainHour.rainChancePercent) {
      peakRainHour = pt;
    }
  }

  const maxTemp = todayForecast?.maxTempC ?? 30;
  const peakProb = peakRainHour?.rainChancePercent ?? 0;
  const peakTime = peakRainHour?.hourLabel ?? '4 PM';

  if (peakProb >= 55) {
    if (language === 'te') {
      return `${peakTime} సమయంలో వర్షం వచ్చే అవకాశం ఉంది (${peakProb}%), ఈరోజు నీరు పోయవద్దు.`;
    }
    if (language === 'hi') {
      return `${peakTime} के आसपास बारिश की संभावना है (${peakProb}%), आज पानी न दें।`;
    }
    return `Rain expected around ${peakTime} (${peakProb}%), do not water today.`;
  }

  if (maxTemp >= 35) {
    if (language === 'te') {
      return `ఈరోజు ఎండ ఎక్కువగా (${maxTemp}°C) ఉంటుంది — ఉదయం 8 లోపు నీరు పోసి మొక్కలను నీడలో ఉంచండి.`;
    }
    if (language === 'hi') {
      return `आज तेज गर्मी (${maxTemp}°C) रहेगी — सुबह 8 बजे से पहले पानी दें और पौधों को छांव में रखें।`;
    }
    return `Hot afternoon up to ${maxTemp}°C — water pots before 8 AM and keep greens shaded.`;
  }

  if (language === 'te') {
    return `ఈరోజు వాతావరణం అనుకూలంగా ఉంది — ఉదయం 6 నుండి 8 గంటల మధ్య తేలికగా నీరు పోయండి.`;
  }
  if (language === 'hi') {
    return `आज मौसम साफ है — सुबह 6 से 8 बजे के बीच गमलों में हल्का पानी दें।`;
  }
  return `Clear weather today — water pots lightly between 6 AM and 8 AM.`;
}

export async function getWeatherByCoordinates(params: {
  latitude: number;
  longitude: number;
  locationLabel: string;
  language: LanguageCode;
}): Promise<WeatherSnapshot> {
  const cacheKey = `${params.latitude.toFixed(2)},${params.longitude.toFixed(2)}`;
  const now = Date.now();
  const cached = forecastCache.get(cacheKey);

  if (cached && cached.expiresAt > now) {
    return finalizeSnapshot(cached.payload, params.locationLabel, params.language);
  }

  try {
    // Open-Meteo first; WeatherAPI.com / OpenWeather when their keys are set and it fails.
    const [provider, airQuality] = await Promise.all([
      fetchForecastWithFallback(params.latitude, params.longitude),
      fetchAirQuality(params.latitude, params.longitude),
    ]);
    const data = provider.forecast;

    const currentTemp = Math.round(data.current?.temperature_2m ?? 28);
    const feelsLike = Math.round(data.current?.apparent_temperature ?? currentTemp);
    const humidity = Math.round(data.current?.relative_humidity_2m ?? 60);
    const wind = Math.round(data.current?.wind_speed_10m ?? 10);
    const currentCode = data.current?.weather_code ?? 2;

    const hourlyTimes = data.hourly?.time ?? [];
    const hourlyRain = data.hourly?.precipitation_probability ?? [];
    const hourlyTemps = data.hourly?.temperature_2m ?? [];
    const hourlyCodes = data.hourly?.weather_code ?? [];

    const hourlyToday: HourlyRainPoint[] = hourlyTimes.slice(0, 24).map((t, i) => ({
      hourLabel: formatHourLabel(t),
      rainChancePercent: Math.round(hourlyRain[i] ?? 0),
      tempC: Math.round(hourlyTemps[i] ?? currentTemp),
      weatherCode: hourlyCodes[i] ?? currentCode,
    }));

    const dailyTimes = data.daily?.time ?? [];
    const dailyCodes = data.daily?.weather_code ?? [];
    const dailyMax = data.daily?.temperature_2m_max ?? [];
    const dailyMin = data.daily?.temperature_2m_min ?? [];
    const dailyRainSum = data.daily?.precipitation_sum ?? [];
    const dailyRainProb = data.daily?.precipitation_probability_max ?? [];
    const dailySunSec = data.daily?.sunshine_duration ?? [];

    const dailyForecast: DailyForecastItem[] = dailyTimes.slice(0, 7).map((d, i) => {
      const code = dailyCodes[i] ?? 2;
      return {
        date: d,
        weatherCode: code,
        conditionKey: mapWmoCodeToCondition(code),
        maxTempC: Math.round(dailyMax[i] ?? currentTemp + 3),
        minTempC: Math.round(dailyMin[i] ?? currentTemp - 5),
        rainMm: Number((dailyRainSum[i] ?? 0).toFixed(1)),
        rainChancePercent: Math.round(dailyRainProb[i] ?? 0),
        sunshineHours: Number(((dailySunSec[i] ?? 28800) / 3600).toFixed(1)),
      };
    });

    const todayRainMax =
      dailyForecast[0]?.rainChancePercent ??
      Math.max(0, ...hourlyToday.map((h) => h.rainChancePercent));

    // Local time at the farm (Open-Meteo returns local times with timezone=auto).
    const nowLocalHour = new Date(now + (data.utc_offset_seconds ?? 19800) * 1000).toISOString().slice(0, 13);
    const rawRisks = detectFarmRisks({
      hourlyTimes,
      hourlyCodes,
      hourlyCape: data.hourly?.cape ?? [],
      hourlyGusts: data.hourly?.wind_gusts_10m ?? [],
      hourlyRainChance: hourlyRain,
      dailyTimes,
      dailyMaxTemp: dailyMax,
      dailyRainMm: dailyRainSum,
      dailyRainChance: dailyRainProb,
      nowLocalHour,
    });

    const payload: ForecastPayload = {
      latitude: params.latitude,
      longitude: params.longitude,
      tempC: currentTemp,
      feelsLikeC: feelsLike,
      humidityPercent: humidity,
      windKmh: wind,
      rainChancePercent: todayRainMax,
      weatherCode: currentCode,
      conditionKey: mapWmoCodeToCondition(currentCode),
      hourlyToday,
      dailyForecast,
      fetchedAt: new Date(now).toISOString(),
      environment: {
        uvIndexMax: Number((data.daily?.uv_index_max?.[0] ?? 0).toFixed(1)),
        maxGustKmh: Math.round(data.daily?.wind_gusts_10m_max?.[0] ?? wind),
        aqi: airQuality.aqi,
        pm25: airQuality.pm25,
      },
      source: provider.source,
      officialAlerts: provider.officialAlerts,
      rawRisks,
    };

    forecastCache.set(cacheKey, {
      expiresAt: now + CACHE_TTL_MS,
      payload,
    });

    return finalizeSnapshot(payload, params.locationLabel, params.language);
  } catch (err) {
    if (cached) {
      return finalizeSnapshot(cached.payload, params.locationLabel, params.language);
    }
    throw err;
  }
}

export async function getRealWeatherForFarmer(
  user: UserRecord,
  language: LanguageCode = user.preferredLanguage
): Promise<WeatherSnapshot> {
  const coords = await resolveFarmerCoordinates(user);
  return getWeatherByCoordinates({
    latitude: coords.latitude,
    longitude: coords.longitude,
    locationLabel: user.location || 'Hyderabad',
    language,
  });
}
