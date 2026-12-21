import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Sprout,
} from 'lucide-react';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import type { AppRoute, CropItem } from '../types';

interface PlaceholderPageProps {
  navigate: (route: AppRoute) => void;
}

export function CropsPage({ navigate }: PlaceholderPageProps) {
  const { t } = useLanguage();
  const { authFetch } = useAuth();
  const [crops, setCrops] = useState<CropItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    authFetch('/api/farmer/crops')
      .then((res) => res.json())
      .then((json: { crops?: CropItem[] }) => {
        if (json.crops) setCrops(json.crops);
      })
      .finally(() => setLoading(false));
  }, [authFetch]);

  return (
    <div>
      <div className="mb-6">
        <BackButton />
        <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">{t('cropsPageTitle')}</h1>
        <p className="text-base text-[#6b5444] mt-1">{t('cropsPageSubtitle')}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6">
          {loading ? (
            <p className="text-base text-[#6b5444]">{t('loadingData')}</p>
          ) : (
            <div className="divide-y divide-emerald-950/10">
              {crops.map((crop) => (
                <div
                  key={crop.id}
                  className="py-4 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-16 h-16 rounded-2xl bg-[#f3ece3] overflow-hidden shrink-0 flex items-center justify-center text-green-700">
                      {crop.imageUrl ? (
                        <img
                          src={crop.imageUrl}
                          alt={t(crop.nameKey as TranslationKey)}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Sprout className="w-7 h-7" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-lg font-bold text-[#2b1d14]">
                        {t(crop.nameKey as TranslationKey)}
                      </div>
                      <div className="text-sm text-[#6b5444]">
                        {crop.variety} · {crop.containerType}
                      </div>
                      <div className="text-sm font-medium text-green-800 mt-1">
                        {t(crop.nextActionKey as TranslationKey)}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm font-bold tabular-nums text-[#2b1d14]">
                      {crop.plantedDaysAgo} {t('daysAgo')}
                    </div>
                    <div className="mt-1 inline-flex items-center gap-1 text-sm font-semibold">
                      {crop.healthStatus === 'healthy' ? (
                        <span className="text-green-700 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                          {t('healthyLabel')}
                        </span>
                      ) : (
                        <span className="text-amber-700 inline-flex items-center gap-1">
                          <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                          {t('attentionLabel')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Calendar className="w-6 h-6 text-green-700 shrink-0" aria-hidden="true" />
            <h2 className="text-xl font-bold text-[#2b1d14]">{t('sowGuideTitle')}</h2>
          </div>
          <div className="aspect-[4/3] rounded-2xl overflow-hidden bg-[#f3ece3]">
            <img
              src="/src/assets/images/crop_leafy_greens_1796722820764.jpg"
              alt="Fresh spinach and coriander in cocopeat grow bags"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="space-y-3 text-base text-[#4a3426]">
            <p className="p-3.5 rounded-2xl bg-[#faf6f0]">{t('sowSeasonSummer')}</p>
            <p className="p-3.5 rounded-2xl bg-[#faf6f0]">{t('sowSeasonMonsoon')}</p>
            <p className="p-3.5 rounded-2xl bg-[#faf6f0]">{t('sowSeasonWinter')}</p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/sow')}
            className="w-full min-h-[52px] px-5 py-3 rounded-2xl bg-green-700 hover:bg-green-800 text-white font-bold text-base flex items-center justify-center gap-2 transition-colors"
          >
            <Calendar className="w-5 h-5" aria-hidden="true" />
            <span>{t('actionBestSow')}</span>
          </button>
        </section>
      </div>
    </div>
  );
}


