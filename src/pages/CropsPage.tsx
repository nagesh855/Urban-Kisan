import { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Droplets,
  Plus,
  Search,
  Sparkles,
  Sprout,
  Trash2,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BackButton } from '../components/BackButton';
import { CropVarietiesEditor } from '../components/CropVarietiesEditor';
import { CropVisual, seasonToTranslationKey } from '../components/CropVisual';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { CropGuideItem, CropSeason, FarmerMyCropItem } from '../types';

export function CropsPage() {
  const routerNavigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { language, t } = useLanguage();
  const { authFetch } = useAuth();

  const initialTab = searchParams.get('tab') === 'my-crops' ? 'my-crops' : 'guide';
  const [activeTab, setActiveTab] = useState<'guide' | 'my-crops'>(initialTab);

  const [catalog, setCatalog] = useState<CropGuideItem[]>([]);
  const [myCrops, setMyCrops] = useState<FarmerMyCropItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [seasonFilter, setSeasonFilter] = useState<'all' | CropSeason>('all');
  const [addingCropId, setAddingCropId] = useState<string | null>(null);

  const [notesDrafts, setNotesDrafts] = useState<Record<string, string>>({});
  const [savingNoteId, setSavingNoteId] = useState<string | null>(null);
  const [remindingId, setRemindingId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [guideRes, myRes] = await Promise.all([
        authFetch('/api/farmer/crop-guide'),
        authFetch('/api/farmer/my-crops'),
      ]);
      if (!guideRes.ok || !myRes.ok) {
        throw new Error(t('errorGeneric'));
      }
      const guideJson = (await guideRes.json()) as { crops?: CropGuideItem[] };
      const myJson = (await myRes.json()) as { myCrops?: FarmerMyCropItem[] };
      if (Array.isArray(guideJson.crops)) {
        setCatalog(guideJson.crops);
      }
      if (Array.isArray(myJson.myCrops)) {
        setMyCrops(myJson.myCrops);
        const initialDrafts: Record<string, string> = {};
        for (const item of myJson.myCrops) {
          initialDrafts[item.id] = item.notes || '';
        }
        setNotesDrafts(initialDrafts);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [authFetch, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const switchTab = (tab: 'guide' | 'my-crops') => {
    setActiveTab(tab);
    setSearchParams(tab === 'my-crops' ? { tab: 'my-crops' } : {});
  };

  const handleAddToMyCrops = async (crop: CropGuideItem) => {
    setError('');
    setStatusMsg('');
    setAddingCropId(crop.id);
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const res = await authFetch('/api/farmer/my-crops', {
        method: 'POST',
        body: JSON.stringify({
          cropGuideId: crop.id,
          sowingDate: todayIso,
        }),
      });
      const json = (await res.json()) as { myCrop?: FarmerMyCropItem; error?: string };
      if (!res.ok || !json.myCrop) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setMyCrops((prev) => [json.myCrop!, ...prev]);
      setNotesDrafts((prev) => ({
        ...prev,
        [json.myCrop!.id]: json.myCrop!.notes || '',
      }));
      const cropLabel = crop.name[language] || crop.name.en;
      setStatusMsg(`${cropLabel}: ${t('cropAddedToMyCropsMsg')}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setAddingCropId(null);
    }
  };

  const handleSaveNotes = async (itemId: string) => {
    setError('');
    setStatusMsg('');
    setSavingNoteId(itemId);
    try {
      const res = await authFetch(`/api/farmer/my-crops/${encodeURIComponent(itemId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          notes: notesDrafts[itemId] ?? '',
          language,
        }),
      });
      const json = (await res.json()) as { myCrop?: FarmerMyCropItem; error?: string };
      if (!res.ok || !json.myCrop) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setMyCrops((prev) => prev.map((m) => (m.id === itemId ? json.myCrop! : m)));
      setStatusMsg(t('cropNotesSavedMsg'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setSavingNoteId(null);
    }
  };

  const handleUpdateSowingDate = async (itemId: string, sowingDate: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sowingDate)) return;
    setError('');
    try {
      const res = await authFetch(`/api/farmer/my-crops/${encodeURIComponent(itemId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ sowingDate, language }),
      });
      const json = (await res.json()) as { myCrop?: FarmerMyCropItem; error?: string };
      if (!res.ok || !json.myCrop) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setMyCrops((prev) => prev.map((m) => (m.id === itemId ? json.myCrop! : m)));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    }
  };

  const handleToggleReminder = async (
    item: FarmerMyCropItem,
    kind: 'watering' | 'fertilizer'
  ) => {
    setError('');
    setStatusMsg('');
    const payload =
      kind === 'watering'
        ? { wateringReminderEnabled: !item.wateringReminderEnabled, language }
        : { fertilizerReminderEnabled: !item.fertilizerReminderEnabled, language };

    try {
      const res = await authFetch(`/api/farmer/my-crops/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        myCrop?: FarmerMyCropItem;
        notificationCreated?: boolean;
        error?: string;
      };
      if (!res.ok || !json.myCrop) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setMyCrops((prev) => prev.map((m) => (m.id === item.id ? json.myCrop! : m)));
      if (json.notificationCreated) {
        setStatusMsg(t('cropReminderSentMsg'));
        window.dispatchEvent(new Event('urbankisan:notifications-updated'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    }
  };

  const handleSendReminderNow = async (
    item: FarmerMyCropItem,
    kind: 'watering' | 'fertilizer'
  ) => {
    setError('');
    setStatusMsg('');
    setRemindingId(`${item.id}:${kind}`);
    try {
      const res = await authFetch(`/api/farmer/my-crops/${encodeURIComponent(item.id)}/remind`, {
        method: 'POST',
        body: JSON.stringify({ kind, language }),
      });
      const json = (await res.json()) as { myCrop?: FarmerMyCropItem; error?: string };
      if (!res.ok) {
        throw new Error(json.error || t('errorGeneric'));
      }
      if (json.myCrop) {
        setMyCrops((prev) => prev.map((m) => (m.id === item.id ? json.myCrop! : m)));
      }
      setStatusMsg(t('cropReminderSentMsg'));
      window.dispatchEvent(new Event('urbankisan:notifications-updated'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setRemindingId(null);
    }
  };

  const handleDeleteMyCrop = async (itemId: string) => {
    setError('');
    setStatusMsg('');
    try {
      const res = await authFetch(`/api/farmer/my-crops/${encodeURIComponent(itemId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const json = (await res.json()) as { error?: string };
        throw new Error(json.error || t('errorGeneric'));
      }
      setMyCrops((prev) => prev.filter((m) => m.id !== itemId));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    }
  };

  const filteredCatalog = catalog.filter((crop) => {
    const matchesSeason =
      seasonFilter === 'all' ||
      crop.season === seasonFilter ||
      (Array.isArray(crop.seasons) && crop.seasons.includes(seasonFilter));
    if (!matchesSeason) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      crop.name.en.toLowerCase().includes(q) ||
      crop.name.te.toLowerCase().includes(q) ||
      crop.name.hi.toLowerCase().includes(q) ||
      crop.slug.includes(q)
    );
  });

  const seasonButtons: Array<{ key: 'all' | CropSeason; label: string }> = [
    { key: 'all', label: t('seasonAll') },
    { key: 'summer', label: t('seasonSummer') },
    { key: 'monsoon', label: t('seasonMonsoon') },
    { key: 'winter', label: t('seasonWinter') },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <BackButton />
          <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">{t('cropsPageTitle')}</h1>
          <p className="text-base text-[#6b5444] mt-1">{t('cropsPageSubtitle')}</p>
        </div>

        <button
          type="button"
          onClick={() => routerNavigate('/sow')}
          className="min-h-[48px] px-5 py-3 rounded-2xl bg-[#f3ece3] hover:bg-[#e8dccb] text-green-900 font-bold text-base inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap transition-colors"
        >
          <Calendar className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
          <span>{t('actionBestSow')}</span>
        </button>
      </div>

      {/* Mode Switcher: Crop Guide vs My Crops */}
      <div className="flex items-center gap-2 p-1.5 bg-white border border-emerald-950/10 rounded-2xl w-full sm:w-fit">
        <button
          type="button"
          onClick={() => switchTab('guide')}
          className={`flex-1 sm:flex-none min-h-[48px] px-5 py-2.5 rounded-xl text-base font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
            activeTab === 'guide'
              ? 'bg-green-700 text-white'
              : 'text-[#4a3426] hover:bg-[#f3ece3]'
          }`}
        >
          <BookOpen className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>
            {t('cropGuideTabTitle')} ({catalog.length})
          </span>
        </button>
        <button
          type="button"
          onClick={() => switchTab('my-crops')}
          className={`flex-1 sm:flex-none min-h-[48px] px-5 py-2.5 rounded-xl text-base font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
            activeTab === 'my-crops'
              ? 'bg-green-700 text-white'
              : 'text-[#4a3426] hover:bg-[#f3ece3]'
          }`}
        >
          <Sprout className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>
            {t('myCropsTabTitle')} ({myCrops.length})
          </span>
        </button>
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
          className="p-4 rounded-2xl bg-[#f3ece3] border border-green-700/20 text-green-900 text-base font-semibold flex items-center gap-2.5"
        >
          <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-3xl border border-emerald-950/10 p-8 text-center text-lg font-medium text-[#6b5444]">
          {t('loadingData')}
        </div>
      ) : activeTab === 'guide' ? (
        <div className="space-y-5">
          {/* Search & Season Filter Bar */}
          <section className="bg-white rounded-3xl border border-emerald-950/10 p-4 sm:p-5 space-y-4">
            <div className="relative">
              <Search
                className="w-5 h-5 text-[#6b5444] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('cropGuideSearchPlaceholder')}
                className="w-full min-h-[50px] pl-12 pr-4 py-3 text-base bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] focus:outline-2 focus:outline-green-700"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {seasonButtons.map((btn) => {
                const active = seasonFilter === btn.key;
                return (
                  <button
                    key={btn.key}
                    type="button"
                    onClick={() => setSeasonFilter(btn.key)}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-sm sm:text-base font-bold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-green-700 text-white'
                        : 'bg-[#f3ece3] text-[#2b1d14] hover:bg-[#e8dccb]'
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Crop Guide Cards Grid */}
          {filteredCatalog.length === 0 ? (
            <div className="bg-white rounded-3xl border border-emerald-950/10 p-8 text-center text-base text-[#6b5444]">
              {t('emptyCrops')}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredCatalog.map((crop) => {
                const displayName = crop.name[language] || crop.name.en;
                const isAdding = addingCropId === crop.id;
                const alreadyTracked = myCrops.some((m) => m.cropGuideId === crop.id);

                return (
                  <article
                    key={crop.id}
                    className="bg-white rounded-3xl border border-emerald-950/10 p-5 flex flex-col justify-between gap-4"
                  >
                    <button
                      type="button"
                      onClick={() => routerNavigate(`/crops/${crop.id}`)}
                      className="flex items-start gap-4 text-left group w-full"
                    >
                      <CropVisual
                        iconKey={crop.iconKey}
                        imageUrl={crop.imageUrl}
                        alt={displayName}
                        sizeClass="w-16 h-16 rounded-2xl"
                      />
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl font-bold text-[#2b1d14] group-hover:text-green-800 transition-colors">
                          {displayName}
                        </h2>
                        <p className="text-sm font-semibold text-green-800 mt-1">
                          {t(seasonToTranslationKey(crop.season))} ·{' '}
                          <span className="tabular-nums">
                            {crop.daysToHarvest} {t('cropDaysShort')}
                          </span>
                        </p>
                        <p className="text-sm text-[#6b5444] mt-1 line-clamp-2">
                          {crop.sowingMonths[language] || crop.sowingMonths.en}
                        </p>
                      </div>
                    </button>

                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => routerNavigate(`/crops/${crop.id}`)}
                        className="min-h-[46px] px-3 py-2 rounded-2xl bg-[#f3ece3] hover:bg-[#e8dccb] text-green-900 text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{t('cropViewGuideBtn')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isAdding}
                        onClick={() => void handleAddToMyCrops(crop)}
                        className="min-h-[46px] px-3 py-2 rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        {alreadyTracked ? (
                          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                        )}
                        <span className="truncate">
                          {alreadyTracked ? t('cropAlreadyAddedShort') : t('cropAddToMyCropsBtn')}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* My Crops Tracker Tab */
        <div className="space-y-4">
          {myCrops.length === 0 ? (
            <section className="bg-white rounded-3xl border border-emerald-950/10 p-8 text-center space-y-4">
              <Sprout className="w-12 h-12 text-leaf-700 mx-auto" aria-hidden="true" />
              <p className="text-base text-[#6b5444] max-w-md mx-auto">
                {t('cropMyCropsEmpty')}
              </p>
              <button
                type="button"
                onClick={() => switchTab('guide')}
                className="min-h-[48px] px-6 py-3 rounded-2xl bg-green-700 hover:bg-green-800 text-white text-base font-bold inline-flex items-center gap-2 transition-colors"
              >
                <BookOpen className="w-5 h-5" aria-hidden="true" />
                <span>{t('cropGuideTabTitle')}</span>
              </button>
            </section>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {myCrops.map((item) => {
                const displayName = item.cropName[language] || item.cropName.en;
                const noteDraft = notesDrafts[item.id] ?? item.notes;
                const isSavingNotes = savingNoteId === item.id;
                const isWaterReminding = remindingId === `${item.id}:watering`;
                const isFertReminding = remindingId === `${item.id}:fertilizer`;

                return (
                  <article
                    key={item.id}
                    className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-5"
                  >
                    {/* Header: Crop Name, Days Left, View Guide & Delete */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <CropVisual
                          iconKey={item.iconKey}
                          imageUrl={item.imageUrl}
                          alt={displayName}
                          sizeClass="w-14 h-14 rounded-2xl"
                        />
                        <div className="min-w-0">
                          <h2 className="text-xl font-bold text-[#2b1d14] truncate">
                            {displayName}
                          </h2>
                          <p className="text-sm font-bold text-green-800 tabular-nums mt-0.5">
                            {item.daysLeftToHarvest <= 0
                              ? t('cropReadyNowLabel')
                              : `${item.daysLeftToHarvest} ${t('cropDaysLeftLabel')}`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => routerNavigate(`/crops/${item.cropGuideId}`)}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#f3ece3] hover:bg-[#e8dccb] text-green-900 text-xs sm:text-sm font-bold whitespace-nowrap"
                        >
                          {t('cropViewGuideBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteMyCrop(item.id)}
                          aria-label={`${t('cropRemoveMyCropBtn')} ${displayName}`}
                          className="min-h-[40px] min-w-[40px] rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 flex items-center justify-center"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Sowing Date Picker */}
                    <div className="p-3.5 rounded-2xl bg-[#faf6f0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <label
                        htmlFor={`sow-date-${item.id}`}
                        className="text-sm font-bold text-[#2b1d14]"
                      >
                        {t('cropSowingDateLabel')}
                      </label>
                      <input
                        id={`sow-date-${item.id}`}
                        type="date"
                        value={item.sowingDate}
                        onChange={(e) => void handleUpdateSowingDate(item.id, e.target.value)}
                        className="min-h-[42px] px-3 py-1.5 rounded-xl border border-emerald-950/15 bg-white text-sm font-semibold tabular-nums text-[#2b1d14] focus:outline-2 focus:outline-green-700"
                      />
                    </div>

                    {/* For buyers: varieties with land and quantity */}
                    <CropVarietiesEditor
                      item={item}
                      language={language}
                      authFetch={authFetch}
                      genericError={t('errorGeneric')}
                      onSaved={(myCrop, message) => {
                        setError('');
                        setMyCrops((prev) => prev.map((m) => (m.id === myCrop.id ? myCrop : m)));
                        setStatusMsg(message);
                      }}
                      onError={(message) => {
                        setStatusMsg('');
                        setError(message);
                      }}
                    />

                    {/* Editable Care Notes Box */}
                    <div className="space-y-2">
                      <label
                        htmlFor={`crop-notes-${item.id}`}
                        className="block text-sm font-bold text-[#2b1d14]"
                      >
                        {t('cropNotesLabel')}
                      </label>
                      <textarea
                        id={`crop-notes-${item.id}`}
                        rows={2}
                        value={noteDraft}
                        onChange={(e) =>
                          setNotesDrafts((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        placeholder={t('cropNotesPlaceholder')}
                        className="w-full px-3.5 py-2.5 rounded-2xl border border-emerald-950/15 bg-[#faf6f0] text-base text-[#2b1d14] focus:outline-2 focus:outline-green-700"
                      />
                      <button
                        type="button"
                        disabled={isSavingNotes}
                        onClick={() => void handleSaveNotes(item.id)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#f3ece3] hover:bg-[#e8dccb] disabled:opacity-60 text-green-900 text-sm font-bold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Check className="w-4 h-4" aria-hidden="true" />
                        <span>{t('cropSaveNotesBtn')}</span>
                      </button>
                    </div>

                    {/* Watering & Fertilizer Reminders */}
                    <div className="pt-2 border-t border-emerald-950/10 space-y-3">
                      <p className="text-sm font-bold text-[#6b5444]">
                        {t('cropRemindersHeading')}
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-3.5 rounded-2xl bg-[#faf6f0] space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#2b1d14]">
                              <Droplets className="w-4 h-4 text-sky-700 shrink-0" aria-hidden="true" />
                              <span>{t('cropWateringReminderLabel')}</span>
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={item.wateringReminderEnabled}
                              onClick={() => void handleToggleReminder(item, 'watering')}
                              className={`min-h-[32px] px-3 rounded-lg text-xs font-bold transition-colors ${
                                item.wateringReminderEnabled
                                  ? 'bg-green-700 text-white'
                                  : 'bg-white border border-emerald-950/15 text-[#6b5444]'
                              }`}
                            >
                              {item.wateringReminderEnabled ? 'ON' : 'OFF'}
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={isWaterReminding}
                            onClick={() => void handleSendReminderNow(item, 'watering')}
                            className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white hover:bg-[#f3ece3] border border-emerald-950/10 text-green-900 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
                          >
                            <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>{t('cropSendReminderNowBtn')}</span>
                          </button>
                        </div>

                        <div className="p-3.5 rounded-2xl bg-[#faf6f0] space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#2b1d14]">
                              <Sparkles className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                              <span>{t('cropFertilizerReminderLabel')}</span>
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={item.fertilizerReminderEnabled}
                              onClick={() => void handleToggleReminder(item, 'fertilizer')}
                              className={`min-h-[32px] px-3 rounded-lg text-xs font-bold transition-colors ${
                                item.fertilizerReminderEnabled
                                  ? 'bg-green-700 text-white'
                                  : 'bg-white border border-emerald-950/15 text-[#6b5444]'
                              }`}
                            >
                              {item.fertilizerReminderEnabled ? 'ON' : 'OFF'}
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={isFertReminding}
                            onClick={() => void handleSendReminderNow(item, 'fertilizer')}
                            className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white hover:bg-[#f3ece3] border border-emerald-950/10 text-green-900 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
                          >
                            <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>{t('cropSendReminderNowBtn')}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
