import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Droplets,
  Loader2,
  Sprout,
  Square,
  Volume2,
  XCircle,
} from 'lucide-react';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import type { FertilizerSuggestion, SowAdviceResult } from '../types';
import { FertilizerCards } from '../components/FertilizerCards';
import { speakText, stopSpeaking } from '../utils/mediaAndSpeech';

const CROP_CHOICES: Array<{ id: string; labelKey: TranslationKey }> = [
  { id: 'Tomato', labelKey: 'cropTomato' },
  { id: 'Spinach (Palak)', labelKey: 'cropSpinach' },
  { id: 'Green Chilli', labelKey: 'cropChilli' },
  { id: 'Coriander', labelKey: 'cropCoriander' },
  { id: 'Okra (Bhindi)', labelKey: 'cropOkra' },
  { id: 'Brinjal', labelKey: 'sowCropBrinjal' },
  { id: 'Mint', labelKey: 'sowCropMint' },
  { id: 'Fenugreek (Methi)', labelKey: 'sowCropMethi' },
  { id: 'Ridge Gourd', labelKey: 'sowCropRidgeGourd' },
];

export function SowAdvicePage() {
  const { language, t } = useLanguage();
  const { authFetch } = useAuth();

  const [selectedCrop, setSelectedCrop] = useState<string>('');
  const [customCrop, setCustomCrop] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [advice, setAdvice] = useState<SowAdviceResult | null>(null);
  const [fertilizers, setFertilizers] = useState<FertilizerSuggestion[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  const checkCropSowTime = async (cropName: string) => {
    const clean = cropName.trim();
    if (!clean) return;
    setSelectedCrop(clean);
    setLoading(true);
    setError('');
    setAdvice(null);
    stopSpeaking();
    setIsSpeaking(false);

    try {
      const res = await authFetch('/api/farmer/ai/sow-advice', {
        method: 'POST',
        body: JSON.stringify({ crop: clean, language }),
      });
      const json = (await res.json()) as {
        advice?: SowAdviceResult;
        fertilizers?: FertilizerSuggestion[];
        error?: string;
      };
      if (!res.ok || !json.advice) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setAdvice(json.advice);
      setFertilizers(json.fertilizers || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setLoading(false);
    }
  };

  const handleCustomSubmit = (e: FormEvent) => {
    e.preventDefault();
    void checkCropSowTime(customCrop);
  };

  const getVerdictLabel = (verdict: SowAdviceResult['verdict']) => {
    if (verdict === 'sow_now') return t('sowVerdictNow');
    if (verdict === 'avoid') return t('sowVerdictAvoid');
    return t('sowVerdictWait');
  };

  const handleListen = () => {
    if (!advice) return;
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }

    const speechBody = [
      `${advice.crop}. ${getVerdictLabel(advice.verdict)}.`,
      `${t('sowReasonTitle')}: ${advice.reason}`,
      `${t('sowWateringTitle')}: ${advice.wateringPlan}`,
      advice.risks.length > 0 ? `${t('sowRisksTitle')}: ${advice.risks.join('. ')}` : '',
    ]
      .filter(Boolean)
      .join(' ');

    const started = speakText(speechBody, language, {
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
    });
    if (!started) setIsSpeaking(false);
  };

  return (
    <div className="space-y-6">
      <div>
        <BackButton />
        <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">{t('sowPageTitle')}</h1>
        <p className="text-base text-[#6b5444] mt-1">{t('sowPageSubtitle')}</p>
      </div>

      {/* Crop Picker */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Calendar className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
          <h2 className="text-lg font-bold text-[#2b1d14]">{t('sowPickCropLabel')}</h2>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {CROP_CHOICES.map((crop) => {
            const label = t(crop.labelKey);
            const isSelected = selectedCrop === crop.id || selectedCrop === label;
            return (
              <button
                key={crop.id}
                type="button"
                disabled={loading}
                onClick={() => void checkCropSowTime(crop.id)}
                className={`min-h-[56px] px-4 py-3 rounded-2xl text-base font-bold border flex items-center justify-center gap-2 text-center transition-colors ${
                  isSelected
                    ? 'bg-green-700 text-white border-green-700'
                    : 'bg-[#faf6f0] hover:bg-[#f3ece3] text-[#2b1d14] border-emerald-950/12'
                }`}
              >
                <Sprout className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleCustomSubmit} className="flex flex-col sm:flex-row gap-3 pt-2">
          <input
            type="text"
            value={customCrop}
            onChange={(e) => setCustomCrop(e.target.value)}
            placeholder={t('sowCustomCropPlaceholder')}
            className="flex-1 min-h-[52px] px-4 py-3 text-base bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] placeholder:text-[#8a7564] focus:outline-2 focus:outline-green-700"
          />
          <button
            type="submit"
            disabled={loading || !customCrop.trim()}
            className="min-h-[52px] px-6 py-3 rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white text-base font-bold whitespace-nowrap"
          >
            {loading ? t('sowChecking') : t('sowCheckBtn')}
          </button>
        </form>
      </section>

      {loading && (
        <div className="bg-white rounded-3xl border border-emerald-950/10 p-8 flex flex-col items-center justify-center gap-3 text-center">
          <Loader2 className="w-8 h-8 animate-spin text-green-700" aria-hidden="true" />
          <p className="text-lg font-semibold text-[#2b1d14]">{t('sowChecking')}</p>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-base font-medium"
        >
          {error}
        </div>
      )}

      {advice && !loading && (
        <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-emerald-950/10">
            <div className="space-y-1.5">
              <div className="text-sm font-semibold text-[#6b5444]">{advice.crop}</div>
              <div
                className={`inline-flex items-center gap-2.5 text-2xl sm:text-3xl font-bold ${
                  advice.verdict === 'sow_now'
                    ? 'text-green-700'
                    : advice.verdict === 'avoid'
                      ? 'text-red-700'
                      : 'text-amber-700'
                }`}
              >
                {advice.verdict === 'sow_now' && (
                  <CheckCircle2 className="w-8 h-8 shrink-0" aria-hidden="true" />
                )}
                {advice.verdict === 'wait' && (
                  <Clock className="w-8 h-8 shrink-0" aria-hidden="true" />
                )}
                {advice.verdict === 'avoid' && (
                  <XCircle className="w-8 h-8 shrink-0" aria-hidden="true" />
                )}
                <span>{getVerdictLabel(advice.verdict)}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleListen}
              className={`min-h-[52px] px-5 py-3 rounded-2xl text-base font-bold inline-flex items-center justify-center gap-2 shrink-0 transition-colors ${
                isSpeaking
                  ? 'bg-amber-700 hover:bg-amber-800 text-white'
                  : 'bg-green-700 hover:bg-green-800 text-white'
              }`}
            >
              {isSpeaking ? (
                <>
                  <Square className="w-5 h-5" aria-hidden="true" />
                  <span>{t('scanStopListenBtn')}</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-5 h-5" aria-hidden="true" />
                  <span>{t('sowListenBtn')}</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-lg font-bold text-[#2b1d14]">{t('sowReasonTitle')}</h3>
            <p className="text-base sm:text-lg text-[#4a3426] leading-relaxed">{advice.reason}</p>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl bg-[#faf6f0] border border-emerald-950/10 space-y-1.5">
            <div className="flex items-center gap-2 text-green-800">
              <Droplets className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h3 className="text-lg font-bold">{t('sowWateringTitle')}</h3>
            </div>
            <p className="text-base text-[#2b1d14] leading-relaxed">{advice.wateringPlan}</p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2 text-amber-800">
              <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h3 className="text-lg font-bold text-[#2b1d14]">{t('sowRisksTitle')}</h3>
            </div>
            <ul className="space-y-2 text-base text-[#4a3426] list-disc pl-5">
              {advice.risks.map((risk, idx) => (
                <li key={idx}>{risk}</li>
              ))}
            </ul>
          </div>
        </section>
      )}
      {advice && !loading && <FertilizerCards suggestions={fertilizers} />}
    </div>
  );
}
