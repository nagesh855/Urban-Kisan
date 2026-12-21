import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  IndianRupee,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import type { AdminPriceEntry } from '../types';

const COMMON_VEG_SUGGESTIONS = [
  'Tomato',
  'Onion',
  'Potato',
  'Spinach (Palak)',
  'Green Chilli',
  'Coriander',
  'Okra (Bhindi)',
  'Brinjal',
  'Cauliflower',
  'Cabbage',
  'Carrot',
  'French Beans',
  'Bottle Gourd',
  'Ridge Gourd',
  'Bitter Gourd',
  'Cucumber',
  'Capsicum',
  'Fenugreek (Methi)',
  'Radish',
  'Mint (Pudina)',
];

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function AdminManagePricesPage() {
  const { authFetch } = useAuth();
  const { t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [prices, setPrices] = useState<AdminPriceEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [crop, setCrop] = useState('');
  const [market, setMarket] = useState('Bowenpally Mandi');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [modalPrice, setModalPrice] = useState('');
  const [date, setDate] = useState(getTodayIso());

  const [submitting, setSubmitting] = useState(false);
  const [csvUploading, setCsvUploading] = useState(false);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const loadPrices = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/admin/prices');
      const json = (await res.json()) as { prices?: AdminPriceEntry[]; error?: string };
      if (!res.ok) {
        throw new Error(json.error || t('errorGeneric'));
      }
      if (Array.isArray(json.prices)) {
        setPrices(json.prices);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [authFetch, t]);

  useEffect(() => {
    void loadPrices();
  }, [loadPrices]);

  const resetForm = () => {
    setEditingId(null);
    setCrop('');
    setMarket('Bowenpally Mandi');
    setMinPrice('');
    setMaxPrice('');
    setModalPrice('');
    setDate(getTodayIso());
  };

  const handleEditRow = (entry: AdminPriceEntry) => {
    setError('');
    setStatusMessage('');
    setEditingId(entry.id);
    setCrop(entry.crop);
    setMarket(entry.market);
    setMinPrice(String(entry.minPricePerKg));
    setMaxPrice(String(entry.maxPricePerKg));
    setModalPrice(String(entry.modalPricePerKg));
    setDate(entry.date);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setStatusMessage('');

    const payload = {
      crop: crop.trim(),
      market: market.trim(),
      minPricePerKg: Number(minPrice),
      maxPricePerKg: Number(maxPrice),
      modalPricePerKg: Number(modalPrice),
      date,
    };

    setSubmitting(true);
    try {
      const url = editingId
        ? `/api/admin/prices/${encodeURIComponent(editingId)}`
        : '/api/admin/prices';
      const method = editingId ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { entry?: AdminPriceEntry; error?: string };
      if (!res.ok || !json.entry) {
        throw new Error(json.error || t('errorGeneric'));
      }
      await loadPrices();
      resetForm();
      setStatusMessage(t('managePricesSavedMsg'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError('');
    setStatusMessage('');
    try {
      const res = await authFetch(`/api/admin/prices/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const json = (await res.json()) as { error?: string };
        throw new Error(json.error || t('errorGeneric'));
      }
      setPrices((prev) => prev.filter((p) => p.id !== id));
      if (editingId === id) resetForm();
      setStatusMessage(t('managePricesDeletedMsg'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    }
  };

  const handleCsvFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setStatusMessage('');
    setCsvUploading(true);

    try {
      const csvText = await file.text();
      const res = await authFetch('/api/admin/prices/csv', {
        method: 'POST',
        body: JSON.stringify({ csvText }),
      });
      const json = (await res.json()) as {
        addedOrUpdated?: number;
        skippedCount?: number;
        prices?: AdminPriceEntry[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || t('errorGeneric'));
      }
      if (Array.isArray(json.prices)) {
        setPrices(json.prices);
      } else {
        await loadPrices();
      }
      const summary = `${t('managePricesCsvSuccess')} (${json.addedOrUpdated ?? 0})`;
      setStatusMessage(summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setCsvUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDownloadSampleCsv = () => {
    const today = getTodayIso();
    const lines = [
      'crop,market,min,max,modal,date',
      `Tomato,Bowenpally Mandi,38,48,44,${today}`,
      `Onion,Gudimalkapur Mandi,32,42,36,${today}`,
      `Spinach (Palak),Erragadda Rythu Bazaar,30,40,35,${today}`,
    ].join('\n');
    const blob = new Blob([lines], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'urbankisan-prices-sample.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const filteredPrices = prices.filter((entry) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const translated = entry.cropKey
      ? t(entry.cropKey as TranslationKey).toLowerCase()
      : '';
    return (
      entry.crop.toLowerCase().includes(q) ||
      entry.market.toLowerCase().includes(q) ||
      translated.includes(q) ||
      entry.date.includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div>
        <BackButton fallback="/admin" />
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#f3ece3] text-green-700 flex items-center justify-center shrink-0">
            <IndianRupee className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">
              {t('managePricesTitle')}
            </h1>
            <p className="text-base text-[#6b5444]">{t('managePricesSubtitle')}</p>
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

      {statusMessage && (
        <div
          role="status"
          className="p-4 rounded-2xl bg-[#f3ece3] border border-green-700/20 text-green-900 text-base font-semibold flex items-center gap-2.5"
        >
          <CheckCircle2 className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Manual Add / Edit Form */}
        <section className="lg:col-span-7 bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-4">
          <h2 className="text-xl font-bold text-[#2b1d14]">
            {editingId ? t('managePricesEditHeading') : t('managePricesAddHeading')}
          </h2>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="price-crop"
                  className="block text-sm font-bold text-[#2b1d14] mb-1.5"
                >
                  {t('managePricesCrop')}
                </label>
                <input
                  id="price-crop"
                  type="text"
                  list="common-vegetables-list"
                  required
                  value={crop}
                  onChange={(e) => setCrop(e.target.value)}
                  placeholder="Tomato"
                  className="w-full min-h-[48px] px-4 py-2.5 text-base bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] focus:outline-2 focus:outline-green-700"
                />
                <datalist id="common-vegetables-list">
                  {COMMON_VEG_SUGGESTIONS.map((veg) => (
                    <option key={veg} value={veg} />
                  ))}
                </datalist>
              </div>

              <div>
                <label
                  htmlFor="price-market"
                  className="block text-sm font-bold text-[#2b1d14] mb-1.5"
                >
                  {t('managePricesMarket')}
                </label>
                <input
                  id="price-market"
                  type="text"
                  required
                  value={market}
                  onChange={(e) => setMarket(e.target.value)}
                  placeholder="Bowenpally Mandi"
                  className="w-full min-h-[48px] px-4 py-2.5 text-base bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] focus:outline-2 focus:outline-green-700"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              <div>
                <label
                  htmlFor="price-min"
                  className="block text-xs font-bold text-[#6b5444] mb-1.5"
                >
                  {t('managePricesMin')}
                </label>
                <input
                  id="price-min"
                  type="number"
                  min="1"
                  step="0.5"
                  required
                  value={minPrice}
                  onChange={(e) => setMinPrice(e.target.value)}
                  placeholder="32"
                  className="w-full min-h-[48px] px-3.5 py-2.5 text-base tabular-nums bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] focus:outline-2 focus:outline-green-700"
                />
              </div>

              <div>
                <label
                  htmlFor="price-modal"
                  className="block text-xs font-bold text-[#6b5444] mb-1.5"
                >
                  {t('managePricesModal')}
                </label>
                <input
                  id="price-modal"
                  type="number"
                  min="1"
                  step="0.5"
                  required
                  value={modalPrice}
                  onChange={(e) => setModalPrice(e.target.value)}
                  placeholder="40"
                  className="w-full min-h-[48px] px-3.5 py-2.5 text-base tabular-nums bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] focus:outline-2 focus:outline-green-700"
                />
              </div>

              <div>
                <label
                  htmlFor="price-max"
                  className="block text-xs font-bold text-[#6b5444] mb-1.5"
                >
                  {t('managePricesMax')}
                </label>
                <input
                  id="price-max"
                  type="number"
                  min="1"
                  step="0.5"
                  required
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="48"
                  className="w-full min-h-[48px] px-3.5 py-2.5 text-base tabular-nums bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] focus:outline-2 focus:outline-green-700"
                />
              </div>

              <div>
                <label
                  htmlFor="price-date"
                  className="block text-xs font-bold text-[#6b5444] mb-1.5"
                >
                  {t('managePricesDate')}
                </label>
                <input
                  id="price-date"
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full min-h-[48px] px-3 py-2.5 text-sm sm:text-base tabular-nums bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] focus:outline-2 focus:outline-green-700"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[48px] px-6 py-3 rounded-2xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white text-base font-bold inline-flex items-center gap-2 transition-colors"
              >
                <Plus className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>
                  {editingId ? t('managePricesUpdateBtn') : t('managePricesSaveBtn')}
                </span>
              </button>

              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="min-h-[48px] px-5 py-3 rounded-2xl bg-[#f3ece3] hover:bg-[#e8dccb] text-[#2b1d14] text-base font-bold transition-colors"
                >
                  {t('managePricesCancelEditBtn')}
                </button>
              )}
            </div>
          </form>
        </section>

        {/* CSV Upload Card */}
        <section className="lg:col-span-5 bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#f3ece3] text-green-700 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-[#2b1d14]">
                {t('managePricesCsvHeading')}
              </h2>
              <p className="text-sm text-[#6b5444] mt-1">{t('managePricesCsvHint')}</p>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => void handleCsvFileChange(e)}
            className="sr-only"
            id="csv-price-upload"
          />

          <div className="flex flex-col sm:flex-row lg:flex-col gap-3">
            <label
              htmlFor="csv-price-upload"
              className={`min-h-[52px] px-5 py-3 rounded-2xl bg-green-700 hover:bg-green-800 text-white text-base font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                csvUploading ? 'opacity-60 pointer-events-none' : ''
              }`}
            >
              <Upload className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>{t('managePricesCsvUploadBtn')}</span>
            </label>

            <button
              type="button"
              onClick={handleDownloadSampleCsv}
              className="min-h-[48px] px-5 py-3 rounded-2xl bg-[#f3ece3] hover:bg-[#e8dccb] text-green-900 text-base font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>{t('managePricesCsvSampleBtn')}</span>
            </button>
          </div>
        </section>
      </div>

      {/* Saved Prices List */}
      <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 className="text-xl font-bold text-[#2b1d14]">
            {t('managePricesTotalEntries')} ({filteredPrices.length})
          </h2>

          <div className="relative w-full sm:w-80">
            <Search
              className="w-4 h-4 text-[#6b5444] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('managePricesSearchPlaceholder')}
              className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm sm:text-base bg-[#faf6f0] border border-emerald-950/15 rounded-2xl text-[#2b1d14] focus:outline-2 focus:outline-green-700"
            />
          </div>
        </div>

        {loading ? (
          <p className="text-base text-[#6b5444] py-4">{t('loadingData')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-emerald-950/10 text-sm font-bold text-[#6b5444]">
                  <th className="py-3 pr-4">{t('managePricesCrop')}</th>
                  <th className="py-3 pr-4">{t('managePricesMarket')}</th>
                  <th className="py-3 pr-4 text-right">{t('pricesMinPrice')}</th>
                  <th className="py-3 pr-4 text-right">{t('pricesModalPrice')}</th>
                  <th className="py-3 pr-4 text-right">{t('pricesMaxPrice')}</th>
                  <th className="py-3 pr-4">{t('managePricesDate')}</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-950/10 text-base">
                {filteredPrices.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#faf6f0]">
                    <td className="py-3.5 pr-4 font-bold text-[#2b1d14]">
                      <div>{entry.crop}</div>
                      {entry.isSampleData && (
                        <div className="text-xs font-medium text-[#6b5444]">
                          {t('sampleDataLabel')}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 pr-4 text-[#4a3426]">{entry.market}</td>
                    <td className="py-3.5 pr-4 text-right tabular-nums text-[#6b5444]">
                      ₹{entry.minPricePerKg}
                    </td>
                    <td className="py-3.5 pr-4 text-right font-bold tabular-nums text-green-800">
                      ₹{entry.modalPricePerKg}
                    </td>
                    <td className="py-3.5 pr-4 text-right tabular-nums text-[#6b5444]">
                      ₹{entry.maxPricePerKg}
                    </td>
                    <td className="py-3.5 pr-4 tabular-nums text-sm text-[#4a3426]">
                      {entry.date}
                    </td>
                    <td className="py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleEditRow(entry)}
                          aria-label={`${t('managePricesEditBtn')} ${entry.crop}`}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#f3ece3] hover:bg-[#e8dccb] text-green-900 text-sm font-bold inline-flex items-center gap-1"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t('managePricesEditBtn')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(entry.id)}
                          aria-label={`${t('managePricesDeleteBtn')} ${entry.crop}`}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 text-sm font-bold inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t('managePricesDeleteBtn')}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
