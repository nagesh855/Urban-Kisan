import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import type { FertilizerCategory, FertilizerProduct, LocalizedString } from '../types';

const CATEGORIES: Array<{ id: FertilizerCategory; label: string }> = [
  { id: 'organic', label: 'Organic manure' },
  { id: 'bio', label: 'Bio-fertilizer / bio-control' },
  { id: 'chemical', label: 'Chemical fertilizer' },
  { id: 'micronutrient', label: 'Micronutrient' },
  { id: 'pest_control', label: 'Pest control' },
];

const TAG_HELP =
  'nitrogen, phosphorus, potassium, calcium, magnesium, pest, aphids, whitefly, mealybug, mites, caterpillar, fungal, leaf_spot, blight, root_rot, wilt, flowering, fruiting, seedling, soil_health, healthy, all, or crop names (tomato, chilli...)';

const empty = (): LocalizedString => ({ en: '', te: '', hi: '' });

interface FormState {
  name: LocalizedString;
  description: LocalizedString;
  usage: LocalizedString;
  safety: LocalizedString;
  category: FertilizerCategory;
  npk: string;
  goodFor: string;
  packSize: string;
  priceMin: string;
  priceMax: string;
  priceNote: string;
  imageUrl: string;
  active: boolean;
}

const emptyForm = (): FormState => ({
  name: empty(),
  description: empty(),
  usage: empty(),
  safety: empty(),
  category: 'organic',
  npk: '',
  goodFor: 'all',
  packSize: '1 kg',
  priceMin: '0',
  priceMax: '0',
  priceNote: 'Approximate shop price',
  imageUrl: '',
  active: true,
});

const toForm = (item: FertilizerProduct): FormState => ({
  name: item.name,
  description: item.description,
  usage: item.usage,
  safety: item.safety || empty(),
  category: item.category,
  npk: item.npk,
  goodFor: item.goodFor.join(', '),
  packSize: item.packSize,
  priceMin: String(item.priceMin),
  priceMax: String(item.priceMax),
  priceNote: item.priceNote,
  imageUrl: item.imageUrl || '',
  active: item.active !== false,
});

interface AiStatus {
  order: string[];
  providers: Array<{ name: string; configured: boolean; coolingDownForSeconds: number; lastError: string | null; answered: number }>;
  recentCalls: Array<{ at: string; task: string; provider: string; model: string; ms: number; ok: boolean; tried: string[] }>;
}

/** Admin: fertilizer & plant-care products shown to farmers (photo, price, how to use). */
export function AdminFertilizersPage() {
  const { authFetch } = useAuth();
  const [items, setItems] = useState<FertilizerProduct[]>([]);
  const [cloudinary, setCloudinary] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);

  const load = useCallback(async () => {
    const res = await authFetch('/api/admin/fertilizers');
    const json = (await res.json()) as { fertilizers?: FertilizerProduct[]; cloudinary?: boolean; error?: string };
    if (res.ok) {
      setItems(json.fertilizers || []);
      setCloudinary(Boolean(json.cloudinary));
    } else setMessage(json.error || 'Could not load fertilizers.');
  }, [authFetch]);

  const loadAiStatus = useCallback(async () => {
    const res = await authFetch('/api/admin/ai-status');
    if (res.ok) setAiStatus((await res.json()) as AiStatus);
  }, [authFetch]);

  useEffect(() => {
    void load();
    void loadAiStatus();
  }, [load, loadAiStatus]);

  const setLocalized = (field: 'name' | 'description' | 'usage' | 'safety', lang: keyof LocalizedString, value: string) =>
    setForm((prev) => ({ ...prev, [field]: { ...prev[field], [lang]: value } }));

  const pickImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setMessage('Please choose an image under 6 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setForm((prev) => ({ ...prev, imageUrl: String(reader.result || '') }));
    reader.readAsDataURL(file);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    try {
      const res = await authFetch(editingId ? `/api/admin/fertilizers/${encodeURIComponent(editingId)}` : '/api/admin/fertilizers', {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...form,
          safety: form.safety.en || form.safety.te || form.safety.hi ? form.safety : undefined,
          goodFor: form.goodFor.split(','),
          priceMin: Number(form.priceMin),
          priceMax: Number(form.priceMax),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Could not save.');
      setMessage(editingId ? 'Product updated.' : 'Product added.');
      setShowForm(false);
      setEditingId(null);
      setForm(emptyForm());
      void load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: FertilizerProduct) => {
    if (!window.confirm(`Delete ${item.name.en}?`)) return;
    const res = await authFetch(`/api/admin/fertilizers/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
    if (res.ok) void load();
  };

  const input = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm';

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-3 py-4 sm:px-6">
      <BackButton />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#2b1d14]">Fertilizers & plant care</h1>
          <p className="text-sm text-gray-600">
            Farmers see these with photo, pack size and price after a plant scan, sowing advice and growing plans.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setForm(emptyForm());
            setEditingId(null);
            setShowForm(true);
          }}
          className="rounded-lg bg-green-700 px-4 py-2 font-semibold text-white"
        >
          + Add product
        </button>
      </div>

      {!cloudinary && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Cloudinary is not set up, so photos are saved inside the database. Add CLOUDINARY_URL in the server settings to store
          them on Cloudinary (faster and smaller).
        </p>
      )}
      {message && <p className="rounded-lg bg-slate-100 p-3 text-sm">{message}</p>}

      {showForm && (
        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-green-100 bg-white p-4 shadow-sm">
          <h2 className="text-lg font-bold">{editingId ? 'Edit product' : 'New product'}</h2>
          {(['name', 'description', 'usage', 'safety'] as const).map((field) => (
            <fieldset key={field} className="grid gap-2 sm:grid-cols-3">
              <legend className="mb-1 text-sm font-semibold capitalize">
                {field === 'usage' ? 'How to use' : field}
                {field === 'safety' ? ' (optional)' : ''}
              </legend>
              {(['en', 'te', 'hi'] as const).map((lang) => (
                <input
                  key={lang}
                  value={form[field][lang]}
                  onChange={(event) => setLocalized(field, lang, event.target.value)}
                  placeholder={lang === 'en' ? 'English' : lang === 'te' ? 'తెలుగు' : 'हिन्दी'}
                  className={input}
                  required={field !== 'safety'}
                />
              ))}
            </fieldset>
          ))}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm font-semibold">
              Category
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as FertilizerCategory })} className={input}>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-semibold">
              NPK (optional)
              <input value={form.npk} onChange={(e) => setForm({ ...form, npk: e.target.value })} placeholder="19-19-19" className={input} />
            </label>
            <label className="text-sm font-semibold">
              Pack size
              <input value={form.packSize} onChange={(e) => setForm({ ...form, packSize: e.target.value })} className={input} required />
            </label>
            <label className="text-sm font-semibold">
              Price from (₹)
              <input type="number" min="0" value={form.priceMin} onChange={(e) => setForm({ ...form, priceMin: e.target.value })} className={input} required />
            </label>
            <label className="text-sm font-semibold">
              Price to (₹)
              <input type="number" min="0" value={form.priceMax} onChange={(e) => setForm({ ...form, priceMax: e.target.value })} className={input} required />
            </label>
            <label className="text-sm font-semibold">
              Price note
              <input value={form.priceNote} onChange={(e) => setForm({ ...form, priceNote: e.target.value })} className={input} />
            </label>
          </div>
          <label className="block text-sm font-semibold">
            Good for (comma separated)
            <input value={form.goodFor} onChange={(e) => setForm({ ...form, goodFor: e.target.value })} className={input} />
            <span className="text-xs font-normal text-gray-500">{TAG_HELP}</span>
          </label>
          <div className="flex flex-wrap items-center gap-4">
            {form.imageUrl && <img src={form.imageUrl} alt="" className="h-24 w-24 rounded-lg border object-contain" />}
            <label className="text-sm font-semibold">
              Product photo
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={pickImage} className="block text-sm" />
            </label>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
              Show to farmers
            </label>
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={saving} className="rounded-lg bg-green-700 px-4 py-2 font-semibold text-white disabled:opacity-50">
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" onClick={() => setShowForm(false)} className="rounded-lg border px-4 py-2 font-semibold">
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {items.map((item) => (
          <div key={item.id} className={`flex gap-3 rounded-xl border bg-white p-3 ${item.active === false ? 'opacity-50' : ''}`}>
            {item.imageUrl ? (
              <img src={item.imageUrl} alt="" className="h-20 w-20 shrink-0 rounded-lg object-contain" loading="lazy" />
            ) : (
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-[#f3ece3] text-xs text-gray-500">No photo</div>
            )}
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-bold">{item.name.en}</p>
              <p className="text-gray-600">
                {item.packSize} · ₹{item.priceMin}–{item.priceMax} · {item.category}
              </p>
              <p className="truncate text-xs text-gray-500">{item.goodFor.join(', ')}</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setForm(toForm(item));
                    setEditingId(item.id);
                    setShowForm(true);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="rounded border px-2 py-1 text-xs font-semibold"
                >
                  Edit
                </button>
                <button type="button" onClick={() => void remove(item)} className="rounded border border-red-200 px-2 py-1 text-xs font-semibold text-red-700">
                  Delete
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {aiStatus && (
        <section className="rounded-2xl border bg-white p-4 text-sm shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">AI providers</h2>
            <button type="button" onClick={() => void loadAiStatus()} className="rounded border px-2 py-1 text-xs font-semibold">
              Refresh
            </button>
          </div>
          <p className="text-xs text-gray-500">Order: {aiStatus.order.join(' → ')} → phone AI (offline)</p>
          <ul className="mt-2 space-y-1">
            {aiStatus.providers.map((p) => (
              <li key={p.name}>
                <span className="font-semibold">{p.name}</span>:{' '}
                {!p.configured ? '⚪ no key' : p.coolingDownForSeconds > 0 ? `🟡 skipped for ${p.coolingDownForSeconds}s` : '🟢 ready'} · answered{' '}
                {p.answered}
                {p.lastError && <span className="block truncate text-xs text-red-700">{p.lastError}</span>}
              </li>
            ))}
          </ul>
          {aiStatus.recentCalls.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs font-semibold">Recent requests</summary>
              <ul className="mt-1 space-y-0.5 text-xs">
                {aiStatus.recentCalls.map((call, i) => (
                  <li key={i}>
                    {new Date(call.at).toLocaleTimeString()} · {call.task} · {call.ok ? `${call.provider} (${call.ms} ms)` : 'failed'} · tried {call.tried.join(' › ')}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
    </div>
  );
}
