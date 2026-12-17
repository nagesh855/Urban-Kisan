import { useCallback, useEffect, useState } from 'react';
import {
  CloudRain,
  CloudSun,
  Droplets,
  MapPin,
  Sun,
  Wind,
} from 'lucide-react';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import type { LanguageCode, WeatherSnapshot } from '../types';

function WeatherConditionIcon({
  conditionKey,
  className = 'w-7 h-7',
}: {
  conditionKey: 'partlyCloudy' | 'sunny' | 'lightRain' | 'rain';
  className?: string;
}) {
  if (conditionKey === 'sunny') {
    return <Sun className={`${className} text-amber-600`} aria-hidden="true" />;
  }
  if (conditionKey === 'rain' || conditionKey === 'lightRain') {
    return <CloudRain className={`${className} text-sky-700`} aria-hidden="true" />;
  }
  return <CloudSun className={`${className} text-green-700`} aria-hidden="true" />;
}

const SOURCE_NAME = { 'open-meteo': 'Open-Meteo', weatherapi: 'WeatherAPI.com', openweather: 'OpenWeather' } as const;

const RISK_TEXT: Record<
  LanguageCode,
  { title: string; none: string; uv: string; aqi: string; gust: string; official: string; sourceLabel: string }
> = {
  te: {
    title: 'ముందస్తు హెచ్చరికలు (వచ్చే 48 గంటలు)',
    none: 'వచ్చే 48 గంటల్లో భారీ వర్షం, అధిక ఎండ, బలమైన గాలులు, పిడుగుల ప్రమాదం కనిపించడం లేదు.',
    uv: 'ఎండ తీవ్రత (UV)',
    aqi: 'గాలి నాణ్యత (AQI)',
    gust: 'గాలి వేగం (గరిష్టం)',
    official: 'అధికారిక హెచ్చరిక',
    sourceLabel: 'వాతావరణ సమాచారం',
  },
  hi: {
    title: 'अग्रिम चेतावनियां (अगले 48 घंटे)',
    none: 'अगले 48 घंटों में भारी बारिश, तेज़ धूप, तेज़ हवा या बिजली गिरने का खतरा नहीं दिख रहा।',
    uv: 'धूप की तीव्रता (UV)',
    aqi: 'वायु गुणवत्ता (AQI)',
    gust: 'हवा के झोंके (अधिकतम)',
    official: 'आधिकारिक चेतावनी',
    sourceLabel: 'मौसम जानकारी स्रोत',
  },
  en: {
    title: 'Advance alerts (next 48 hours)',
    none: 'No heavy rain, extreme heat, strong wind or lightning risk in the next 48 hours.',
    uv: 'UV index (max)',
    aqi: 'Air quality (AQI)',
    gust: 'Wind gusts (max)',
    official: 'Official warning',
    sourceLabel: 'Weather data',
  },
};

export function WeatherPage() {
  const { language, t } = useLanguage();
  const { authFetch } = useAuth();
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingGps, setUpdatingGps] = useState(false);
  const riskText = RISK_TEXT[language] || RISK_TEXT.en;

  const loadWeather = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch(`/api/farmer/weather?lang=${language}`);
      const json = (await res.json()) as { weather?: WeatherSnapshot; error?: string };
      if (!res.ok || !json.weather) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setWeather(json.weather);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [authFetch, language, t]);

  useEffect(() => {
    void loadWeather();
  }, [loadWeather]);

  const handleUseGps = () => {
    if (!('geolocation' in navigator)) {
      setError(t('weatherGpsUnavailable'));
      return;
    }
    setUpdatingGps(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await authFetch('/api/farmer/location', {
            method: 'PATCH',
            body: JSON.stringify({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              language,
            }),
          });
          const json = (await res.json()) as { weather?: WeatherSnapshot; error?: string };
          if (!res.ok) {
            throw new Error(json.error || t('errorGeneric'));
          }
          if (json.weather) {
            setWeather(json.weather);
          } else {
            await loadWeather();
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : t('errorGeneric'));
        } finally {
          setUpdatingGps(false);
        }
      },
      () => {
        setUpdatingGps(false);
        setError(t('weatherGpsUnavailable'));
      },
      { timeout: 8000 }
    );
  };

  const formatDayLabel = (isoDate: string) => {
    try {
      const locale = language === 'te' ? 'te-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
      return new Date(`${isoDate}T00:00:00`).toLocaleDateString(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
    } catch {
      return isoDate;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <BackButton />
          <h1 className="text-2xl sm:text-3xl font-bold text-[#132a1e]">
            {t('weatherPageTitle')}
          </h1>
          <p className="text-base text-[#436050] mt-1">{t('weatherPageSubtitle')}</p>
        </div>

        <button
          type="button"
          onClick={handleUseGps}
          disabled={updatingGps}
          className="min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#edf3ed] hover:bg-[#dce9dc] text-[#132a1e] text-sm font-bold inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap"
        >
          <MapPin className="w-4 h-4 text-green-700 shrink-0" aria-hidden="true" />
          <span>{updatingGps ? t('weatherUpdatingGps') : t('weatherUseGpsBtn')}</span>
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
            onClick={() => void loadWeather()}
            className="min-h-[40px] px-4 py-1.5 rounded-xl bg-amber-800 text-white text-sm font-bold shrink-0"
          >
            {t('retryBtn')}
          </button>
        </div>
      )}

      {loading || !weather ? (
        <div className="bg-white rounded-3xl border border-emerald-950/10 p-8 text-center text-base text-[#436050]">
          {t('loadingData')}
        </div>
      ) : (
        <>
          {/* Current Weather & Today's Advice */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-6 bg-white rounded-3xl border border-emerald-950/10 p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-[#436050] flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-green-700" aria-hidden="true" />
                    <span>{weather.location}</span>
                  </p>
                  <div className="text-5xl font-bold tabular-nums text-[#132a1e] mt-1">
                    {weather.tempC}°C
                  </div>
                  <p className="text-lg font-medium text-[#436050] mt-1">
                    {t(weather.conditionKey as TranslationKey)} · {t('feelsLikeLabel')}{' '}
                    <span className="tabular-nums">{weather.feelsLikeC}°C</span>
                  </p>
                </div>
                <WeatherConditionIcon conditionKey={weather.conditionKey} className="w-16 h-16" />
              </div>

              <div className="grid grid-cols-3 gap-4 pt-4 border-t border-emerald-950/10">
                <div>
                  <Droplets className="w-5 h-5 text-green-700 mb-1" aria-hidden="true" />
                  <div className="text-xl font-bold tabular-nums">
                    {weather.humidityPercent}%
                  </div>
                  <div className="text-sm text-[#436050]">{t('humidityLabel')}</div>
                </div>
                <div>
                  <CloudRain className="w-5 h-5 text-sky-700 mb-1" aria-hidden="true" />
                  <div className="text-xl font-bold tabular-nums">
                    {weather.rainChancePercent}%
                  </div>
                  <div className="text-sm text-[#436050]">{t('rainLabel')}</div>
                </div>
                <div>
                  <Wind className="w-5 h-5 text-green-700 mb-1" aria-hidden="true" />
                  <div className="text-xl font-bold tabular-nums">{weather.windKmh} km/h</div>
                  <div className="text-sm text-[#436050]">{t('windLabel')}</div>
                </div>
              </div>
            </section>

            {/* Today's Advice */}
            <section className="lg:col-span-6 bg-white rounded-3xl border border-emerald-950/10 p-6 flex flex-col justify-between space-y-4">
              <div>
                <h2 className="text-lg font-bold text-green-800">
                  {t('weatherTodayAdviceLabel')}
                </h2>
                <p className="text-xl sm:text-2xl font-bold text-[#132a1e] mt-2 leading-snug">
                  {weather.todayAdvice}
                </p>
              </div>
              <div className="pt-4 border-t border-emerald-950/10 text-sm text-[#436050] space-y-1.5">
                <p>{t('weatherWaterDay1')}</p>
                <p>{t('weatherWaterDay2')}</p>
              </div>
            </section>
          </div>

          {/* Advance alerts: rain, heat, wind, lightning (next 48 hours) */}
          <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6">
            <h2 className="text-xl font-bold text-[#132a1e] mb-3">{riskText.title}</h2>
            {weather.officialAlerts && weather.officialAlerts.length > 0 && (
              <ul className="mb-3 space-y-3">
                {weather.officialAlerts.map((alert) => (
                  <li key={`${alert.headline}-${alert.effective}`} className="rounded-2xl border border-red-300 bg-red-50 p-4">
                    <p className="text-base font-bold text-[#132a1e]">
                      🏛️ {riskText.official}: {alert.event || alert.headline}
                    </p>
                    <p className="mt-1 text-sm leading-6 text-[#284736]">{alert.headline}</p>
                    {alert.description && <p className="mt-1 text-sm leading-6 text-[#284736]">{alert.description}</p>}
                  </li>
                ))}
              </ul>
            )}
            {weather.risks && weather.risks.length > 0 ? (
              <ul className="space-y-3">
                {weather.risks.map((risk) => (
                  <li
                    key={`${risk.type}-${risk.date}`}
                    className={`rounded-2xl border p-4 ${
                      risk.level === 'severe' ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50'
                    }`}
                  >
                    <p className="text-base font-bold text-[#132a1e]">{risk.title}</p>
                    <p className="mt-1 text-sm leading-6 text-[#284736]">{risk.message}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-2xl bg-green-50 p-4 text-base font-medium text-green-900">✅ {riskText.none}</p>
            )}

            {weather.environment && (
              <div className="mt-4 grid grid-cols-3 gap-3 border-t border-emerald-950/10 pt-4">
                <div>
                  <div className="text-xl font-bold tabular-nums">{weather.environment.uvIndexMax}</div>
                  <div className="text-sm text-[#436050]">{riskText.uv}</div>
                </div>
                <div>
                  <div className="text-xl font-bold tabular-nums">{weather.environment.aqi ?? '—'}</div>
                  <div className="text-sm text-[#436050]">{riskText.aqi}</div>
                </div>
                <div>
                  <div className="text-xl font-bold tabular-nums">{weather.environment.maxGustKmh} km/h</div>
                  <div className="text-sm text-[#436050]">{riskText.gust}</div>
                </div>
              </div>
            )}
            {weather.source && (
              <p className="mt-3 text-xs text-[#436050]">
                {riskText.sourceLabel}: {SOURCE_NAME[weather.source]} · {new Date(weather.fetchedAt).toLocaleTimeString()}
              </p>
            )}
          </section>

          {/* Hourly Rain Chance Chart for Today */}
          <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6">
            <h2 className="text-xl font-bold text-[#132a1e] mb-4">
              {t('weatherHourlyRainTitle')}
            </h2>

            <div className="overflow-x-auto pb-2">
              <div className="min-w-[640px] grid grid-cols-12 gap-2 items-end h-44 pt-4">
                {weather.hourlyToday
                  .filter((_, idx) => idx % 2 === 0)
                  .slice(0, 12)
                  .map((pt) => {
                    const barHeight = Math.max(8, pt.rainChancePercent);
                    const highRain = pt.rainChancePercent >= 50;
                    return (
                      <div key={pt.hourLabel} className="flex flex-col items-center h-full justify-end gap-1.5">
                        <span className="text-xs font-bold tabular-nums text-[#284736]">
                          {pt.rainChancePercent}%
                        </span>
                        <div className="w-full max-w-[32px] h-28 bg-[#edf3ed] rounded-xl flex items-end overflow-hidden">
                          <div
                            style={{ height: `${barHeight}%` }}
                            className={`w-full rounded-t-xl transition-all ${
                              highRain ? 'bg-sky-600' : 'bg-green-700'
                            }`}
                          />
                        </div>
                        <span className="text-[11px] font-semibold text-[#436050] whitespace-nowrap">
                          {pt.hourLabel}
                        </span>
                      </div>
                    );
                  })}
              </div>
            </div>
          </section>

          {/* 7-Day Forecast */}
          <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6">
            <h2 className="text-xl font-bold text-[#132a1e] mb-4">
              {t('weather7DayTitle')}
            </h2>

            <div className="divide-y divide-emerald-950/10">
              {weather.dailyForecast.map((day) => (
                <div
                  key={day.date}
                  className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-[130px]">
                    <WeatherConditionIcon conditionKey={day.conditionKey} className="w-7 h-7 shrink-0" />
                    <div>
                      <div className="text-base font-bold text-[#132a1e]">
                        {formatDayLabel(day.date)}
                      </div>
                      <div className="text-xs text-[#436050]">
                        {t(day.conditionKey as TranslationKey)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 sm:gap-6 text-sm font-semibold tabular-nums">
                    <span className="text-sky-800 whitespace-nowrap">
                      {day.rainChancePercent}% · {day.rainMm} {t('weatherRainMm')}
                    </span>
                    <span className="hidden sm:inline text-amber-800 whitespace-nowrap">
                      {day.sunshineHours} {t('weatherSunHours')}
                    </span>
                    <span className="text-base font-bold text-[#132a1e] whitespace-nowrap">
                      {day.maxTempC}° / {day.minTempC}°
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
