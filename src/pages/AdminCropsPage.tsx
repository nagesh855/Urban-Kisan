import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Pencil,
  Plus,
  Search,
  Sprout,
  Trash2,
} from 'lucide-react';
import { BackButton } from '../components/BackButton';
import { CropVisual, seasonToTranslationKey } from '../components/CropVisual';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { CropGuideItem, CropSeason, LocalizedString } from '../types';

function emptyLocalized(): LocalizedString {
  return { en: '', te: '', hi: '' };
}

interface CropFormState {
  season: CropSeason;
  daysToHarvest: string;
  iconKey: string;
  name: LocalizedString;
  sowingMonths: LocalizedString;
  spacing: LocalizedString;
  containerTips: LocalizedString;
  soil: LocalizedString;
  watering: LocalizedString;
  fertilizer: LocalizedString;
  pestsAndPrevention: LocalizedString;
}

function createEmptyForm(): CropFormState {
  return {
    season: 'monsoon',
    daysToHarvest: '60',
    iconKey: 'leafy',
    name: emptyLocalized(),
    sowingMonths: emptyLocalized(),
    spacing: emptyLocalized(),
    containerTips: emptyLocalized(),
    soil: emptyLocalized(),
    watering: emptyLocalized(),
    fertilizer: emptyLocalized(),
    pestsAndPrevention: emptyLocalized(),
  };
}

export function AdminCropsPage() {
  const { authFetch } = useAuth();
  const { language, t } = useLanguage();

  const [crops, setCrops] = useState<CropGuideItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<CropFormState>(createEmptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const loadCrops = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/admin/crops-catalog');
      const json = (await res.json()) as { crops?: CropGuideItem[]; error?: string };
      if (!res.ok || !Array.isArray(json.crops)) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setCrops(json.crops);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [authFetch, t]);

  useEffect(() => {
    void loadCrops();
  }, [loadCrops]);

  const resetForm = () => {
    setEditingId(null);
    setForm(createEmptyForm());
  };

  const handleEdit = (item: CropGuideItem) => {
    setError('');
    setStatusMsg('');
    setEditingId(item.id);
    setForm({
      season: item.season,
      daysToHarvest: String(item.daysToHarvest),
      iconKey: item.iconKey || 'leafy',
      name: { ...item.name },
      sowingMonths: { ...item.sowingMonths },
      spacing: { ...item.spacing },
      containerTips: { ...item.containerTips },
      soil: { ...item.soil },
      watering: { ...item.watering },
      fertilizer: { ...item.fertilizer },
      pestsAndPrevention: { ...item.pestsAndPrevention },
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const updateLocalized = (
    field: keyof Pick<
      CropFormState,
      | 'name'
      | 'sowingMonths'
      | 'spacing'
      | 'containerTips'
      | 'soil'
      | 'watering'
      | 'fertilizer'
      | 'pestsAndPrevention'
    >,
    lang: keyof LocalizedString,
    value: string
  ) => {
    setForm((prev) => ({
      ...prev,
      [field]: {
        ...prev[field],
        [lang]: value,
      },
    }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setStatusMsg('');
    setSaving(true);

    try {
      const payload = {
        season: form.season,
        daysToHarvest: Number(form.daysToHarvest),
        iconKey: form.iconKey,
        name: form.name,
        sowingMonths: form.sowingMonths,
        spacing: form.spacing,
        containerTips: form.containerTips,
        soil: form.soil,
        watering: form.watering,
        fertilizer: form.fertilizer,
        pestsAndPrevention: form.pestsAndPrevention,
      };
      const url = editingId
        ? `/api/admin/crops-catalog/${encodeURIComponent(editingId)}`
        : '/api/admin/crops-catalog';
      const method = editingId ? 'PUT' : 'POST';

      const res = await authFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { crop?: CropGuideItem; error?: string };
      if (!res.ok || !json.crop) {
        throw new Error(json.error || t('errorGeneric'));
      }
      await loadCrops();
      resetForm();
      setStatusMsg(t('adminCropsSavedMsg'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError('');
    setStatusMsg('');
    try {
      const res = await authFetch(`/api/admin/crops-catalog/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const json = (await res.json()) as { error?: string };
        throw new Error(json.error || t('errorGeneric'));
      }
      setCrops((prev) => prev.filter((c) => c.id !== id));
      if (editingId === id) resetForm();
      setStatusMsg(t('adminCropsDeletedMsg'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    }
  };

  const filteredCrops = crops.filter((crop) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      crop.name.en.toLowerCase().includes(q) ||
      crop.name.te.toLowerCase().includes(q) ||
      crop.name.hi.toLowerCase().includes(q)
    );
  });

  const localizedFields: Array<{
    key: keyof Pick<
      CropFormState,
      | 'name'
      | 'sowingMonths'
      | 'spacing'
      | 'containerTips'
      | 'soil'
      | 'watering'
      | 'fertilizer'
      | 'pestsAndPrevention'
    >;
    label: string;
  }> = [
    { key: 'name', label: t('adminCropsFieldName') },
    { key: 'sowingMonths', label: t('adminCropsFieldSowingMonths') },
    { key: 'spacing', label: t('adminCropsFieldSpacing') },
    { key: 'containerTips', label: t('adminCropsFieldContainerTips') },
    { key: 'soil', label: t('adminCropsFieldSoil') },
    { key: 'watering', label: t('adminCropsFieldWatering') },
    { key: 'fertilizer', label: t('adminCropsFieldFertilizer') },
    { key: 'pestsAndPrevention', label: t('adminCropsFieldPests') },
  ];

  return (
    <div className="space-y-6">
      <div>
        <BackButton fallback="/admin" />
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#edf3ed] text-green-700 flex items-center justify-center shrink-0">
            <Sprout className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#132a1e]">
              {t('adminCropsTitle')}
            </h1>
            <p className="text-base text-[#436050]">{t('adminCropsSubtitle')}</p>
          </div>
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
          className="p-4 rounded-2xl bg-[#edf3ed] border border-green-700/20 text-green-900 text-base font-semibold flex items-center gap-2.5"
        >
          <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Add / Edit Multilingual Crop Form */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-5">
        <h2 className="text-xl font-bold text-[#132a1e]">
          {editingId ? t('adminCropsEditHeading') : t('adminCropsAddHeading')}
        </h2>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="crop-season"
                className="block text-sm font-bold text-[#132a1e] mb-1.5"
              >
                {t('adminCropsSeasonLabel')}
              </label>
              <select
                id="crop-season"
                value={form.season}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, season: e.target.value as CropSeason }))
                }
                className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl border border-emerald-950/15 bg-[#f6f9f6] text-base text-[#132a1e] focus:outline-2 focus:outline-green-700"
              >
                <option value="summer">{t('seasonSummer')}</option>
                <option value="monsoon">{t('seasonMonsoon')}</option>
                <option value="winter">{t('seasonWinter')}</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="crop-days"
                className="block text-sm font-bold text-[#132a1e] mb-1.5"
              >
                {t('adminCropsDaysLabel')}
              </label>
              <input
                id="crop-days"
                type="number"
                min={10}
                max={365}
                required
                value={form.daysToHarvest}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, daysToHarvest: e.target.value }))
                }
                className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl border border-emerald-950/15 bg-[#f6f9f6] text-base tabular-nums text-[#132a1e] focus:outline-2 focus:outline-green-700"
              />
            </div>

            <div>
              <label
                htmlFor="crop-icon"
                className="block text-sm font-bold text-[#132a1e] mb-1.5"
              >
                {t('adminCropsIconLabel')}
              </label>
              <select
                id="crop-icon"
                value={form.iconKey}
                onChange={(e) => setForm((prev) => ({ ...prev, iconKey: e.target.value }))}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl border border-emerald-950/15 bg-[#f6f9f6] text-base text-[#132a1e] focus:outline-2 focus:outline-green-700"
              >
                <option value="leafy">Leafy Green</option>
                <option value="tomato">Tomato / Fruit</option>
                <option value="chilli">Chilli / Capsicum</option>
                <option value="gourd">Gourd / Vine</option>
                <option value="pod">Pod / Beans</option>
                <option value="root">Root / Bulb</option>
                <option value="brassica">Cauliflower / Brassica</option>
              </select>
            </div>
          </div>

          {/* 3-Language Fields */}
          <div className="space-y-4">
            {localizedFields.map((field) => (
              <div key={field.key} className="p-4 rounded-2xl bg-[#f6f9f6] space-y-2.5">
                <div className="text-sm font-bold text-[#132a1e]">{field.label}</div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor={`f-${field.key}-en`}
                      className="block text-xs font-bold text-[#436050] mb-1"
                    >
                      English
                    </label>
                    <input
                      id={`f-${field.key}-en`}
                      type="text"
                      required
                      value={form[field.key].en}
                      onChange={(e) => updateLocalized(field.key, 'en', e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-emerald-950/15 bg-white text-sm text-[#132a1e] focus:outline-2 focus:outline-green-700"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`f-${field.key}-te`}
                      className="block text-xs font-bold text-[#436050] mb-1"
                    >
                      తెలుగు
                    </label>
                    <input
                      id={`f-${field.key}-te`}
                      type="text"
                      required
                      value={form[field.key].te}
                      onChange={(e) => updateLocalized(field.key, 'te', e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-emerald-950/15 bg-white text-sm text-[#132a1e] focus:outline-2 focus:outline-green-700"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`f-${field.key}-hi`}
                      className="block text-xs font-bold text-[#436050] mb-1"
                    >
                      हिन्दी
                    </label>
                    <input
                      id={`f-${field.key}-hi`}
                      type="text"
                      required
                      value={form[field.key].hi}
                      onChange={(e) => updateLocalized(field.key, 'hi', e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-emerald-950/15 bg-white text-sm text-[#132a1e] focus:outline-2 focus:outline-green-700"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[48px] px-6 py-3 rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white text-base font-bold inline-flex items-center gap-2 transition-colors"
            >
              <Plus className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>{editingId ? t('adminCropsUpdateBtn') : t('adminCropsSaveBtn')}</span>
            </button>

            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="min-h-[48px] px-5 py-3 rounded-2xl bg-[#edf3ed] hover:bg-[#dce9dc] text-[#132a1e] text-base font-bold transition-colors"
              >
                {t('managePricesCancelEditBtn')}
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Catalog List */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 className="text-xl font-bold text-[#132a1e]">
            {t('cropGuideTabTitle')} ({filteredCrops.length})
          </h2>

          <div className="relative w-full sm:w-80">
            <Search
              className="w-4 h-4 text-[#436050] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('adminCropsSearchPlaceholder')}
              className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm sm:text-base bg-[#f6f9f6] border border-emerald-950/15 rounded-2xl text-[#132a1e] focus:outline-2 focus:outline-green-700"
            />
          </div>
        </div>

        {loading ? (
          <p className="text-base text-[#436050] py-4">{t('loadingData')}</p>
        ) : (
          <div className="divide-y divide-emerald-950/10">
            {filteredCrops.map((crop) => {
              const displayName = crop.name[language] || crop.name.en;
              return (
                <div
                  key={crop.id}
                  className="py-4 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <CropVisual
                      iconKey={crop.iconKey}
                      imageUrl={crop.imageUrl}
                      alt={displayName}
                      sizeClass="w-12 h-12 rounded-2xl"
                    />
                    <div className="min-w-0">
                      <div className="text-lg font-bold text-[#132a1e] truncate">
                        {crop.name.en} · {crop.name.te} · {crop.name.hi}
                      </div>
                      <div className="text-sm text-[#436050] tabular-nums">
                        {t(seasonToTranslationKey(crop.season))} · {crop.daysToHarvest}{' '}
                        {t('cropDaysShort')}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEdit(crop)}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#edf3ed] hover:bg-[#dce9dc] text-green-900 text-sm font-bold inline-flex items-center gap-1.5"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('managePricesEditBtn')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(crop.id)}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 text-sm font-bold inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('managePricesDeleteBtn')}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
