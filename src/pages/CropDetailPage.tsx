import { useCallback, useEffect, useState } from 'react';
import {
  Bug,
  Building2,
  Calendar,
  CheckCircle2,
  Droplets,
  Home,
  Layers,
  Plus,
  Ruler,
  Sparkles,
  Sprout,
  Sun,
  Trees,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { BackButton } from '../components/BackButton';
import { CropVisual, seasonToTranslationKey } from '../components/CropVisual';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { CropGuideItem, FertilizerSuggestion, SpaceGrowingPlan, SpaceType } from '../types';
import { FertilizerCards } from '../components/FertilizerCards';
import { speakText, stopSpeaking } from '../utils/mediaAndSpeech';

export function CropDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const { authFetch } = useAuth();

  const [crop, setCrop] = useState<CropGuideItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [sowingDate, setSowingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [addingMyCrop, setAddingMyCrop] = useState(false);
  const [addedMessage, setAddedMessage] = useState('');

  const [selectedSpace, setSelectedSpace] = useState<SpaceType | null>(null);
  const [plan, setPlan] = useState<SpaceGrowingPlan | null>(null);
  const [fertilizers, setFertilizers] = useState<FertilizerSuggestion[]>([]);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState('');
  const [isSpeaking, setIsSpeaking] = useState(false);

  const loadCropDetail = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const res = await authFetch(`/api/farmer/crop-guide/${encodeURIComponent(id)}`);
      const json = (await res.json()) as { crop?: CropGuideItem; error?: string };
      if (!res.ok || !json.crop) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setCrop(json.crop);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [authFetch, id, t]);

  useEffect(() => {
    void loadCropDetail();
    return () => {
      stopSpeaking();
    };
  }, [loadCropDetail]);

  const handleAddToMyCrops = async () => {
    if (!crop) return;
    setAddingMyCrop(true);
    setAddedMessage('');
    setError('');
    try {
      const res = await authFetch('/api/farmer/my-crops', {
        method: 'POST',
        body: JSON.stringify({
          cropGuideId: crop.id,
          sowingDate,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setAddedMessage(t('cropAddedToMyCropsMsg'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setAddingMyCrop(false);
    }
  };

  const handleSelectSpace = async (spaceType: SpaceType) => {
    if (!crop) return;
    stopSpeaking();
    setIsSpeaking(false);
    setSelectedSpace(spaceType);
    setPlanLoading(true);
    setPlanError('');

    try {
      const res = await authFetch('/api/farmer/ai/space-plan', {
        method: 'POST',
        body: JSON.stringify({
          cropId: crop.id,
          spaceType,
          language,
        }),
      });
      const json = (await res.json()) as { plan?: SpaceGrowingPlan; fertilizers?: FertilizerSuggestion[]; error?: string };
      if (!res.ok || !json.plan) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setPlan(json.plan);
      setFertilizers(json.fertilizers || []);
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setPlanLoading(false);
    }
  };

  const handleToggleSpeak = () => {
    if (!plan) return;
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }

    const spokenText = [
      `${plan.cropName} - ${plan.spaceLabel}`,
      `${t('spaceContainerSize')}: ${plan.containerSize}`,
      `${t('spaceSoilMix')}: ${plan.soilMix}`,
      `${t('spaceWatering')}: ${plan.watering}`,
      `${t('spaceFertilizer')}: ${plan.fertilizer}`,
      `${t('spaceExpectedHarvest')}: ${plan.expectedHarvestDate}`,
      `${t('spaceStepsHeading')}: ${plan.steps.join('. ')}`,
    ].join('. ');

    const started = speakText(spokenText, language, {
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
    });
    if (started) setIsSpeaking(true);
  };

  if (loading) {
    return (
      <div>
        <BackButton fallback="/crops" />
        <div className="bg-white rounded-3xl border border-emerald-950/10 p-8 text-center text-lg font-medium text-[#6b5444]">
          {t('loadingData')}
        </div>
      </div>
    );
  }

  if (error && !crop) {
    return (
      <div>
        <BackButton fallback="/crops" />
        <div className="bg-white rounded-3xl border border-emerald-950/10 p-8 text-center space-y-4">
          <p className="text-lg font-medium text-[#2b1d14]">{error}</p>
          <button
            type="button"
            onClick={() => void loadCropDetail()}
            className="min-h-[48px] px-6 py-3 rounded-2xl bg-green-700 text-white font-bold text-base hover:bg-green-800 transition-colors"
          >
            {t('retryBtn')}
          </button>
        </div>
      </div>
    );
  }

  if (!crop) return null;

  const displayName = crop.name[language] || crop.name.en;
  const pickText = (field: { en: string; te: string; hi: string }) =>
    field[language] || field.en;

  const sections = [
    {
      icon: Calendar,
      title: t('cropSecSeasonMonths'),
      body: `${t(seasonToTranslationKey(crop.season))} · ${pickText(crop.sowingMonths)}`,
    },
    {
      icon: Ruler,
      title: t('cropSecSpacing'),
      body: pickText(crop.spacing),
    },
    {
      icon: Home,
      title: t('cropSecContainerTips'),
      body: pickText(crop.containerTips),
    },
    {
      icon: Layers,
      title: t('cropSecSoil'),
      body: pickText(crop.soil),
    },
    {
      icon: Droplets,
      title: t('cropSecWatering'),
      body: pickText(crop.watering),
    },
    {
      icon: Sparkles,
      title: t('cropSecFertilizer'),
      body: pickText(crop.fertilizer),
    },
    {
      icon: Sprout,
      title: t('cropSecDaysHarvest'),
      body: `${crop.daysToHarvest} ${t('cropDaysShort')}`,
    },
    {
      icon: Bug,
      title: t('cropSecPests'),
      body: pickText(crop.pestsAndPrevention),
    },
  ];

  const spaceButtons: Array<{ type: SpaceType; label: string; icon: typeof Home }> = [
    { type: 'terrace', label: t('spaceTerrace'), icon: Sun },
    { type: 'balcony', label: t('spaceBalcony'), icon: Building2 },
    { type: 'small_field', label: t('spaceSmallField'), icon: Trees },
  ];

  return (
    <div className="space-y-6">
      <div>
        <BackButton fallback="/crops" />
      </div>

      {/* Hero Card + Add to My Crops */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-5">
        <div className="flex items-center gap-4">
          <CropVisual
            iconKey={crop.iconKey}
            imageUrl={crop.imageUrl}
            alt={displayName}
            sizeClass="w-20 h-20 rounded-2xl"
          />
          <div>
            <p className="text-sm font-bold text-green-800">
              {t(seasonToTranslationKey(crop.season))} ·{' '}
              <span className="tabular-nums">
                {crop.daysToHarvest} {t('cropDaysShort')}
              </span>
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14] mt-0.5">
              {displayName}
            </h1>
            <p className="text-sm text-[#6b5444] mt-1">{pickText(crop.sowingMonths)}</p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="detail-sow-date" className="text-xs font-bold text-[#6b5444]">
              {t('cropSowingDateLabel')}
            </label>
            <input
              id="detail-sow-date"
              type="date"
              value={sowingDate}
              onChange={(e) => setSowingDate(e.target.value)}
              className="min-h-[44px] px-3 py-1.5 rounded-xl border border-emerald-950/15 bg-[#faf6f0] text-sm font-semibold tabular-nums text-[#2b1d14]"
            />
          </div>

          <button
            type="button"
            disabled={addingMyCrop}
            onClick={() => void handleAddToMyCrops()}
            className="min-h-[50px] px-5 py-3 rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white text-base font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
          >
            <Plus className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>{t('cropAddToMyCropsBtn')}</span>
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-base font-medium"
        >
          {error}
        </div>
      )}

      {addedMessage && (
        <div
          role="status"
          className="p-4 rounded-2xl bg-[#f3ece3] border border-green-700/20 text-green-900 text-base font-semibold flex flex-wrap items-center justify-between gap-3"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
            <span>{addedMessage}</span>
          </span>
          <button
            type="button"
            onClick={() => navigate('/crops?tab=my-crops')}
            className="min-h-[40px] px-4 py-1.5 rounded-xl bg-green-700 text-white text-sm font-bold hover:bg-green-800"
          >
            {t('myCropsTabTitle')}
          </button>
        </div>
      )}

      {/* How to Grow in My Space (Gemini AI) */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-[#2b1d14]">
              {t('spacePlanTitle')}
            </h2>
            <p className="text-sm sm:text-base text-[#6b5444] mt-1">{t('spacePlanSubtitle')}</p>
          </div>

          {plan && (
            <button
              type="button"
              onClick={handleToggleSpeak}
              className="min-h-[48px] px-5 py-2.5 rounded-2xl bg-[#f3ece3] hover:bg-[#e8dccb] text-green-900 font-bold text-base inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap"
            >
              {isSpeaking ? (
                <>
                  <VolumeX className="w-5 h-5" aria-hidden="true" />
                  <span>{t('scanStopListenBtn')}</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-5 h-5" aria-hidden="true" />
                  <span>{t('scanListenBtn')}</span>
                </>
              )}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {spaceButtons.map((btn) => {
            const Icon = btn.icon;
            const active = selectedSpace === btn.type;
            return (
              <button
                key={btn.type}
                type="button"
                disabled={planLoading}
                onClick={() => void handleSelectSpace(btn.type)}
                className={`min-h-[56px] px-4 py-3 rounded-2xl font-bold text-base inline-flex items-center justify-center gap-2.5 transition-all ${
                  active
                    ? 'bg-green-700 text-white'
                    : 'bg-[#faf6f0] hover:bg-[#f3ece3] border border-emerald-950/10 text-[#2b1d14]'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>{btn.label}</span>
              </button>
            );
          })}
        </div>

        {planLoading && (
          <div className="p-5 rounded-2xl bg-[#faf6f0] text-base font-semibold text-green-800">
            {t('spaceGenerating')}
          </div>
        )}

        {planError && (
          <div
            role="alert"
            className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-base font-medium"
          >
            {planError}
          </div>
        )}

        {plan && !planLoading && (
          <div className="space-y-4 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div className="p-4 rounded-2xl bg-[#faf6f0]">
                <div className="text-xs font-bold text-[#6b5444]">{t('spaceContainerSize')}</div>
                <div className="text-base font-semibold text-[#2b1d14] mt-1">
                  {plan.containerSize}
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-[#faf6f0]">
                <div className="text-xs font-bold text-[#6b5444]">{t('spaceSoilMix')}</div>
                <div className="text-base font-semibold text-[#2b1d14] mt-1">{plan.soilMix}</div>
              </div>
              <div className="p-4 rounded-2xl bg-[#faf6f0]">
                <div className="text-xs font-bold text-[#6b5444]">{t('spaceWatering')}</div>
                <div className="text-base font-semibold text-[#2b1d14] mt-1">{plan.watering}</div>
              </div>
              <div className="p-4 rounded-2xl bg-[#faf6f0]">
                <div className="text-xs font-bold text-[#6b5444]">{t('spaceFertilizer')}</div>
                <div className="text-base font-semibold text-[#2b1d14] mt-1">
                  {plan.fertilizer}
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-[#f3ece3] sm:col-span-2 lg:col-span-2">
                <div className="text-xs font-bold text-green-800">
                  {t('spaceExpectedHarvest')}
                </div>
                <div className="text-lg font-bold text-[#2b1d14] mt-1">
                  {plan.expectedHarvestDate}
                </div>
              </div>
            </div>

            {plan.steps.length > 0 && (
              <div className="p-4 sm:p-5 rounded-2xl bg-[#faf6f0] space-y-2.5">
                <h3 className="text-base font-bold text-[#2b1d14]">
                  {t('spaceStepsHeading')}
                </h3>
                <ol className="space-y-2">
                  {plan.steps.map((step, idx) => (
                    <li
                      key={`${idx}-${step.slice(0, 12)}`}
                      className="flex items-start gap-3 text-base text-[#4a3426]"
                    >
                      <span className="w-7 h-7 rounded-full bg-green-700 text-white text-sm font-bold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
        {plan && !planLoading && <FertilizerCards suggestions={fertilizers} />}
      </section>

      {/* 8 Simple Crop Guide Sections */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sections.map((sec) => {
          const Icon = sec.icon;
          return (
            <section
              key={sec.title}
              className="bg-white rounded-3xl border border-emerald-950/10 p-5 flex items-start gap-3.5"
            >
              <div className="w-11 h-11 rounded-2xl bg-[#f3ece3] text-green-700 flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#2b1d14]">{sec.title}</h2>
                <p className="text-base text-[#4a3426] mt-1 leading-relaxed">{sec.body}</p>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
