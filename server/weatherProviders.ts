/**
 * Weather sources, tried in order until one answers:
 *   1. Open-Meteo      (free, no key; models from national weather services: ECMWF, NOAA, DWD…)
 *   2. WeatherAPI.com  (only when WEATHERAPI_KEY is set in .env)
 *   3. OpenWeather     (only when OPENWEATHER_API_KEY is set in .env)
 * Every source is converted to the Open-Meteo response shape (WMO weather codes, local
 * times), so the forecast, risk alerts and advice work the same whichever one answered.
 * WeatherAPI.com also returns official government weather warnings, where published.
 */

export type WeatherSource = 'open-meteo' | 'weatherapi' | 'openweather';

export interface OfficialWeatherAlert {
  headline: string;
  event: string;
  severity: string;
  description: string;
  effective: string;
  expires: string;
  source: string;
}

/** The common forecast shape (Open-Meteo's). */
export interface ProviderForecast {
  utc_offset_seconds?: number;
  current?: {
    temperature_2m?: number;
    apparent_temperature?: number;
    relative_humidity_2m?: number;
    wind_speed_10m?: number;
    weather_code?: number;
  };
  hourly?: {
    time?: string[];
    precipitation_probability?: number[];
    temperature_2m?: number[];
    weather_code?: number[];
    wind_gusts_10m?: number[];
    cape?: number[];
  };
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_sum?: number[];
    precipitation_probability_max?: number[];
    sunshine_duration?: number[];
    wind_gusts_10m_max?: number[];
    uv_index_max?: number[];
  };
}

export interface ProviderResult {
  source: WeatherSource;
  forecast: ProviderForecast;
  officialAlerts: OfficialWeatherAlert[];
}

const TIMEOUT_MS = 7000;

// ------------------------------------------------------------------ Open-Meteo

async function fromOpenMeteo(latitude: number, longitude: number): Promise<ProviderResult> {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', String(latitude));
  url.searchParams.set('longitude', String(longitude));
  url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m');
  url.searchParams.set('hourly', 'precipitation_probability,temperature_2m,weather_code,wind_gusts_10m,cape');
  url.searchParams.set(
    'daily',
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunshine_duration,wind_gusts_10m_max,uv_index_max'
  );
  url.searchParams.set('forecast_days', '7');
  url.searchParams.set('timezone', 'auto');
  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Open-Meteo returned HTTP ${res.status}`);
  return { source: 'open-meteo', forecast: (await res.json()) as ProviderForecast, officialAlerts: [] };
}

// ------------------------------------------------------------------ WeatherAPI.com

/** WeatherAPI.com condition code -> WMO weather code. */
export function weatherApiCodeToWmo(code: number): number {
  if (code === 1000) return 0;
  if (code === 1003) return 2;
  if (code === 1006 || code === 1009) return 3;
  if (code === 1030 || code === 1135 || code === 1147) return 45;
  if ([1087, 1273, 1276, 1279, 1282].includes(code)) return 95; // thunder
  if ([1150, 1153, 1168, 1171].includes(code)) return 51; // drizzle
  if ([1063, 1180, 1183, 1240].includes(code)) return 61; // light / patchy rain
  if ([1186, 1189, 1243].includes(code)) return 63; // moderate rain
  if ([1192, 1195, 1246].includes(code)) return 65; // heavy rain
  if ([1066, 1069, 1072, 1114, 1117, 1198, 1201, 1204, 1207, 1210, 1213, 1216, 1219, 1222, 1225, 1237, 1249, 1252, 1255, 1258, 1261, 1264].includes(code)) return 71;
  return 2;
}

interface WeatherApiResponse {
  location?: { localtime?: string; localtime_epoch?: number };
  current?: { temp_c?: number; feelslike_c?: number; humidity?: number; wind_kph?: number; condition?: { code?: number } };
  forecast?: {
    forecastday?: Array<{
      date: string;
      day?: {
        maxtemp_c?: number;
        mintemp_c?: number;
        totalprecip_mm?: number;
        daily_chance_of_rain?: number;
        uv?: number;
        condition?: { code?: number };
      };
      hour?: Array<{ time: string; temp_c?: number; chance_of_rain?: number; gust_kph?: number; condition?: { code?: number } }>;
    }>;
  };
  alerts?: { alert?: Array<Record<string, string>> };
}

export function mapWeatherApi(data: WeatherApiResponse): ProviderResult {
  // Offset of local time from UTC: "2026-12-15 13:05" vs its epoch.
  let offset = 19800;
  if (data.location?.localtime && data.location.localtime_epoch) {
    const asUtc = Date.parse(`${data.location.localtime.replace(' ', 'T')}:00Z`);
    if (Number.isFinite(asUtc)) offset = Math.round((asUtc / 1000 - data.location.localtime_epoch) / 900) * 900;
  }
  const days = data.forecast?.forecastday || [];
  const hours = days.flatMap((day) => day.hour || []);
  return {
    source: 'weatherapi',
    forecast: {
      utc_offset_seconds: offset,
      current: {
        temperature_2m: data.current?.temp_c,
        apparent_temperature: data.current?.feelslike_c,
        relative_humidity_2m: data.current?.humidity,
        wind_speed_10m: data.current?.wind_kph,
        weather_code: weatherApiCodeToWmo(data.current?.condition?.code ?? 1003),
      },
      hourly: {
        time: hours.map((h) => h.time.replace(' ', 'T')),
        precipitation_probability: hours.map((h) => h.chance_of_rain ?? 0),
        temperature_2m: hours.map((h) => h.temp_c ?? 0),
        weather_code: hours.map((h) => weatherApiCodeToWmo(h.condition?.code ?? 1003)),
        wind_gusts_10m: hours.map((h) => h.gust_kph ?? 0),
        cape: [],
      },
      daily: {
        time: days.map((d) => d.date),
        weather_code: days.map((d) => weatherApiCodeToWmo(d.day?.condition?.code ?? 1003)),
        temperature_2m_max: days.map((d) => d.day?.maxtemp_c ?? 0),
        temperature_2m_min: days.map((d) => d.day?.mintemp_c ?? 0),
        precipitation_sum: days.map((d) => d.day?.totalprecip_mm ?? 0),
        precipitation_probability_max: days.map((d) => d.day?.daily_chance_of_rain ?? 0),
        wind_gusts_10m_max: days.map((d) => Math.max(0, ...(d.hour || []).map((h) => h.gust_kph ?? 0))),
        uv_index_max: days.map((d) => d.day?.uv ?? 0),
      },
    },
    officialAlerts: (data.alerts?.alert || []).map((alert) => ({
      headline: alert.headline || alert.event || '',
      event: alert.event || '',
      severity: alert.severity || '',
      description: (alert.desc || alert.instruction || '').slice(0, 600),
      effective: alert.effective || '',
      expires: alert.expires || '',
      source: 'WeatherAPI.com',
    })),
  };
}

async function fromWeatherApi(latitude: number, longitude: number, key: string): Promise<ProviderResult> {
  const url = new URL('https://api.weatherapi.com/v1/forecast.json');
  url.searchParams.set('key', key);
  url.searchParams.set('q', `${latitude},${longitude}`);
  url.searchParams.set('days', '3');
  url.searchParams.set('alerts', 'yes');
  url.searchParams.set('aqi', 'no');
  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`WeatherAPI.com returned HTTP ${res.status}`);
  return mapWeatherApi((await res.json()) as WeatherApiResponse);
}

/** Only the official warnings from WeatherAPI.com (when Open-Meteo gave the forecast). */
async function weatherApiAlerts(latitude: number, longitude: number, key: string): Promise<OfficialWeatherAlert[]> {
  try {
    const url = new URL('https://api.weatherapi.com/v1/alerts.json');
    url.searchParams.set('key', key);
    url.searchParams.set('q', `${latitude},${longitude}`);
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return [];
    return mapWeatherApi((await res.json()) as WeatherApiResponse).officialAlerts;
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------ OpenWeather

/** OpenWeather condition id -> WMO weather code. */
export function openWeatherIdToWmo(id: number): number {
  if (id >= 200 && id < 300) return 95;
  if (id >= 300 && id < 400) return 51;
  if (id === 500) return 61;
  if (id === 501) return 63;
  if (id >= 502 && id <= 504) return 65;
  if (id === 511) return 66;
  if (id >= 520 && id < 600) return 80;
  if (id >= 600 && id < 700) return 71;
  if (id >= 700 && id < 800) return 45;
  if (id === 800) return 0;
  if (id === 801) return 1;
  if (id === 802) return 2;
  return 3;
}

interface OpenWeatherCurrent {
  main?: { temp?: number; feels_like?: number; humidity?: number };
  wind?: { speed?: number };
  weather?: Array<{ id?: number }>;
  timezone?: number;
}

interface OpenWeatherForecast {
  city?: { timezone?: number };
  list?: Array<{
    dt: number;
    main?: { temp?: number; temp_max?: number; temp_min?: number };
    weather?: Array<{ id?: number }>;
    wind?: { speed?: number; gust?: number };
    pop?: number;
    rain?: { '3h'?: number };
  }>;
}

/** Severity order for picking a day's "worst" weather code. */
const codeRank = (code: number) => (code >= 95 ? 6 : code >= 61 ? 5 : code >= 51 ? 4 : code >= 45 ? 3 : code);

export function mapOpenWeather(current: OpenWeatherCurrent, forecast: OpenWeatherForecast): ProviderResult {
  const offset = forecast.city?.timezone ?? current.timezone ?? 19800;
  const msToKmh = (ms?: number) => (ms ?? 0) * 3.6;
  const hourly = { time: [] as string[], precipitation_probability: [] as number[], temperature_2m: [] as number[], weather_code: [] as number[], wind_gusts_10m: [] as number[], cape: [] as number[] };
  const byDay = new Map<string, { max: number; min: number; rain: number; pop: number; code: number; gust: number }>();

  // The app expects hourly data from local midnight of the first day (index = hour of day).
  // OpenWeather starts at the next 3-hour step, so fill the hours before it (already past).
  const first = forecast.list?.[0];
  if (first) {
    const firstLocal = new Date((first.dt + offset) * 1000).toISOString();
    const firstHour = Number(firstLocal.slice(11, 13));
    for (let h = 0; h < firstHour; h += 1) {
      hourly.time.push(`${firstLocal.slice(0, 10)}T${String(h).padStart(2, '0')}:00`);
      hourly.precipitation_probability.push(Math.round((first.pop ?? 0) * 100));
      hourly.temperature_2m.push(first.main?.temp ?? 0);
      hourly.weather_code.push(openWeatherIdToWmo(first.weather?.[0]?.id ?? 802));
      hourly.wind_gusts_10m.push(msToKmh(first.wind?.gust ?? first.wind?.speed));
    }
  }

  for (const step of forecast.list || []) {
    const code = openWeatherIdToWmo(step.weather?.[0]?.id ?? 802);
    const pop = Math.round((step.pop ?? 0) * 100);
    const gust = msToKmh(step.wind?.gust ?? step.wind?.speed);
    // 3-hour steps -> three hourly points (local time).
    for (let k = 0; k < 3; k += 1) {
      const local = new Date((step.dt + k * 3600 + offset) * 1000).toISOString().slice(0, 16);
      hourly.time.push(local);
      hourly.precipitation_probability.push(pop);
      hourly.temperature_2m.push(step.main?.temp ?? 0);
      hourly.weather_code.push(code);
      hourly.wind_gusts_10m.push(gust);
    }
    const date = new Date((step.dt + offset) * 1000).toISOString().slice(0, 10);
    const day = byDay.get(date) || { max: -99, min: 99, rain: 0, pop: 0, code: 0, gust: 0 };
    day.max = Math.max(day.max, step.main?.temp_max ?? step.main?.temp ?? -99);
    day.min = Math.min(day.min, step.main?.temp_min ?? step.main?.temp ?? 99);
    day.rain += step.rain?.['3h'] ?? 0;
    day.pop = Math.max(day.pop, pop);
    day.gust = Math.max(day.gust, gust);
    if (codeRank(code) > codeRank(day.code)) day.code = code;
    byDay.set(date, day);
  }
  const dates = [...byDay.keys()].sort();
  return {
    source: 'openweather',
    forecast: {
      utc_offset_seconds: offset,
      current: {
        temperature_2m: current.main?.temp,
        apparent_temperature: current.main?.feels_like,
        relative_humidity_2m: current.main?.humidity,
        wind_speed_10m: msToKmh(current.wind?.speed),
        weather_code: openWeatherIdToWmo(current.weather?.[0]?.id ?? 802),
      },
      hourly,
      daily: {
        time: dates,
        weather_code: dates.map((d) => byDay.get(d)!.code),
        temperature_2m_max: dates.map((d) => byDay.get(d)!.max),
        temperature_2m_min: dates.map((d) => byDay.get(d)!.min),
        precipitation_sum: dates.map((d) => byDay.get(d)!.rain),
        precipitation_probability_max: dates.map((d) => byDay.get(d)!.pop),
        wind_gusts_10m_max: dates.map((d) => byDay.get(d)!.gust),
      },
    },
    officialAlerts: [],
  };
}

async function fromOpenWeather(latitude: number, longitude: number, key: string): Promise<ProviderResult> {
  const query = `lat=${latitude}&lon=${longitude}&units=metric&appid=${encodeURIComponent(key)}`;
  const [currentRes, forecastRes] = await Promise.all([
    fetch(`https://api.openweathermap.org/data/2.5/weather?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) }),
    fetch(`https://api.openweathermap.org/data/2.5/forecast?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) }),
  ]);
  if (!currentRes.ok || !forecastRes.ok) {
    throw new Error(`OpenWeather returned HTTP ${currentRes.ok ? forecastRes.status : currentRes.status}`);
  }
  return mapOpenWeather((await currentRes.json()) as OpenWeatherCurrent, (await forecastRes.json()) as OpenWeatherForecast);
}

// ------------------------------------------------------------------ fallback chain

/**
 * A source that answered "429 Too Many Requests" is moved to the end of the list for
 * 30 minutes. Open-Meteo's free limit is per IP address, and on Render many apps share
 * one, so it often refuses; trying it first every time only adds a wasted round trip.
 */
const RATE_LIMIT_SKIP_MS = 30 * 60 * 1000;
const rateLimitedUntil = new Map<string, number>();

const isRateLimited = (name: string) => (rateLimitedUntil.get(name) ?? 0) > Date.now();

export async function fetchForecastWithFallback(latitude: number, longitude: number): Promise<ProviderResult> {
  const weatherApiKey = process.env.WEATHERAPI_KEY?.trim();
  const openWeatherKey = process.env.OPENWEATHER_API_KEY?.trim();
  const attempts: Array<{ name: string; run: () => Promise<ProviderResult> }> = [
    { name: 'Open-Meteo', run: () => fromOpenMeteo(latitude, longitude) },
  ];
  if (weatherApiKey) attempts.push({ name: 'WeatherAPI.com', run: () => fromWeatherApi(latitude, longitude, weatherApiKey) });
  if (openWeatherKey) attempts.push({ name: 'OpenWeather', run: () => fromOpenWeather(latitude, longitude, openWeatherKey) });

  // Sources that recently refused with 429 go last (still tried if all others fail).
  attempts.sort((a, b) => Number(isRateLimited(a.name)) - Number(isRateLimited(b.name)));

  const errors: string[] = [];
  for (const attempt of attempts) {
    try {
      const result = await attempt.run();
      if (!result.forecast.daily?.time?.length) throw new Error('empty forecast');
      if (errors.length) console.warn(`Weather: using ${attempt.name} (earlier sources failed: ${errors.join('; ')})`);
      // Official warnings come from WeatherAPI.com even when another source gave the forecast.
      if (weatherApiKey && result.source !== 'weatherapi') {
        result.officialAlerts = await weatherApiAlerts(latitude, longitude, weatherApiKey);
      }
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/\b429\b/.test(message) && !isRateLimited(attempt.name)) {
        rateLimitedUntil.set(attempt.name, Date.now() + RATE_LIMIT_SKIP_MS);
        console.warn(`Weather: ${attempt.name} is rate-limited (429); using the other sources first for 30 minutes.`);
      }
      errors.push(`${attempt.name}: ${message}`);
    }
  }
  throw new Error(`No weather source answered (${errors.join('; ')})`);
}
