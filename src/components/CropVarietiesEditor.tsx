import { useState } from 'react';
import { Check, Plus, Store, Trash2 } from 'lucide-react';
import type { FarmerMyCropItem, LanguageCode, QuantityUnit } from '../types';

/** The "For buyers" part of a tracked crop: its varieties, each with land and quantity. */
const TEXT: Record<
  LanguageCode,
  {
    heading: string;
    hint: string;
    variety: string;
    varietyPlaceholder: string;
    land: string;
    quantity: string;
    unit: string;
    addVariety: string;
    removeVariety: string;
    show: string;
    hidden: string;
    save: string;
    saved: string;
    units: Record<QuantityUnit, string>;
  }
> = {
  te: {
    heading: 'కొనుగోలుదారుల కోసం',
    hint: 'ఈ పంటలో మీ దగ్గర ఉన్న ఒక్కో రకం, దాని భూమి, పరిమాణం నమోదు చేయండి. కొనుగోలుదారులు యాప్‌లోనే మీకు సందేశం పంపగలరు, కాల్ చేయగలరు.',
    variety: 'రకం',
    varietyPlaceholder: 'ఉదా: BPT 5204',
    land: 'భూమి (ఎకరాలు)',
    quantity: 'పరిమాణం',
    unit: 'యూనిట్',
    addVariety: 'మరో రకం జోడించు',
    removeVariety: 'ఈ రకం తీసేయి',
    show: 'కొనుగోలుదారులకు చూపించు',
    hidden: 'కొనుగోలుదారులకు కనిపించదు',
    save: 'సేవ్ చేయి',
    saved: 'కొనుగోలుదారుల వివరాలు సేవ్ అయ్యాయి.',
    units: { kg: 'కిలోలు', quintal: 'క్వింటాళ్లు', ton: 'టన్నులు' },
  },
  hi: {
    heading: 'खरीदारों के लिए',
    hint: 'इस फसल की हर किस्म, उसकी ज़मीन और मात्रा भरें। खरीदार ऐप में ही आपको संदेश भेज सकते हैं और कॉल कर सकते हैं।',
    variety: 'किस्म',
    varietyPlaceholder: 'जैसे: BPT 5204',
    land: 'ज़मीन (एकड़)',
    quantity: 'मात्रा',
    unit: 'इकाई',
    addVariety: 'एक और किस्म जोड़ें',
    removeVariety: 'यह किस्म हटाएं',
    show: 'खरीदारों को दिखाएं',
    hidden: 'खरीदारों को नहीं दिखेगा',
    save: 'सेव करें',
    saved: 'खरीदारों के लिए जानकारी सेव हो गई।',
    units: { kg: 'किलो', quintal: 'क्विंटल', ton: 'टन' },
  },
  en: {
    heading: 'For buyers',
    hint: 'Add each variety of this crop you grow, with its land and quantity. Buyers can message and call you inside the app.',
    variety: 'Variety',
    varietyPlaceholder: 'e.g. BPT 5204',
    land: 'Land (acres)',
    quantity: 'Quantity',
    unit: 'Unit',
    addVariety: 'Add another variety',
    removeVariety: 'Remove this variety',
    show: 'Show to buyers',
    hidden: 'Hidden from buyers',
    save: 'Save',
    saved: 'Details for buyers saved.',
    units: { kg: 'kg', quintal: 'quintal', ton: 'ton' },
  },
};

interface RowDraft {
  id: string;
  name: string;
  land: string;
  quantity: string;
  unit: QuantityUnit;
}

const MAX_ROWS = 20;
let newRowSeq = 0;
const emptyRow = (unit: QuantityUnit = 'quintal'): RowDraft => ({ id: `new-${++newRowSeq}`, name: '', land: '', quantity: '', unit });

const rowsOf = (item: FarmerMyCropItem): RowDraft[] => {
  const rows = (item.varieties || []).map((v) => ({
    id: v.id,
    name: v.name || '',
    land: v.landAcres === undefined ? '' : String(v.landAcres),
    quantity: v.quantity === undefined ? '' : String(v.quantity),
    unit: v.unit || 'quintal',
  }));
  return rows.length ? rows : [emptyRow()];
};

const toNumber = (value: string): number | null => {
  const n = Number(value.trim().replace(',', '.'));
  return value.trim() === '' || !Number.isFinite(n) || n < 0 ? null : n;
};

interface Props {
  item: FarmerMyCropItem;
  language: LanguageCode;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onSaved: (myCrop: FarmerMyCropItem, message: string) => void;
  onError: (message: string) => void;
  genericError: string;
}

export function CropVarietiesEditor({ item, language, authFetch, onSaved, onError, genericError }: Props) {
  const text = TEXT[language] || TEXT.en;
  const [rows, setRows] = useState<RowDraft[]>(() => rowsOf(item));
  const [available, setAvailable] = useState(item.availableForSale !== false);
  const [saving, setSaving] = useState(false);

  const updateRow = (id: string, patch: Partial<RowDraft>) =>
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  const save = async (availableOverride?: boolean) => {
    const nextAvailable = availableOverride ?? available;
    setAvailable(nextAvailable);
    setSaving(true);
    try {
      const varieties = rows
        .map((row) => ({
          id: row.id,
          name: row.name.trim(),
          landAcres: toNumber(row.land),
          quantity: toNumber(row.quantity),
          unit: row.unit,
        }))
        .filter((v) => v.name || v.landAcres !== null || v.quantity !== null);
      const res = await authFetch(`/api/farmer/my-crops/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ varieties, availableForSale: nextAvailable, language }),
      });
      const json = (await res.json().catch(() => ({}))) as { myCrop?: FarmerMyCropItem; error?: string };
      if (!res.ok || !json.myCrop) throw new Error(json.error || genericError);
      setRows(rowsOf(json.myCrop));
      onSaved(json.myCrop, text.saved);
    } catch (err) {
      if (availableOverride !== undefined) setAvailable(!availableOverride);
      onError(err instanceof Error ? err.message : genericError);
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'mt-1 w-full min-h-[42px] px-3 rounded-xl border border-emerald-950/15 bg-white text-base text-[#2b1d14] focus:outline-2 focus:outline-green-700';

  return (
    <div className="p-3.5 rounded-2xl bg-[#faf6f0] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#2b1d14]">
          <Store className="w-4 h-4 text-[#66432a] shrink-0" aria-hidden="true" />
          {text.heading}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={available}
          disabled={saving}
          onClick={() => void save(!available)}
          className={`min-h-[32px] px-3 rounded-lg text-xs font-bold transition-colors ${
            available ? 'bg-green-700 text-white' : 'bg-white border border-emerald-950/15 text-[#6b5444]'
          }`}
        >
          {available ? text.show : text.hidden}
        </button>
      </div>
      <p className="text-xs text-[#6b5444]">{text.hint}</p>

      <ul className="space-y-2.5">
        {rows.map((row, index) => (
          <li key={row.id} className="p-3 rounded-xl bg-white/70 border border-emerald-950/10">
            <div className="flex items-end gap-2">
              <label className="block flex-1 min-w-0 text-xs font-bold text-[#4a3426]">
                {text.variety} {rows.length > 1 ? index + 1 : ''}
                <input
                  type="text"
                  maxLength={60}
                  value={row.name}
                  placeholder={text.varietyPlaceholder}
                  onChange={(e) => updateRow(row.id, { name: e.target.value })}
                  className={inputClass}
                />
              </label>
              {rows.length > 1 && (
                <button
                  type="button"
                  onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
                  aria-label={`${text.removeVariety} ${row.name || index + 1}`}
                  className="min-h-[42px] min-w-[42px] rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 flex items-center justify-center shrink-0"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="mt-2 grid grid-cols-[1fr_1fr_auto] gap-2">
              <label className="block text-xs font-bold text-[#4a3426]">
                {text.land}
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.1"
                  value={row.land}
                  onChange={(e) => updateRow(row.id, { land: e.target.value })}
                  className={`${inputClass} tabular-nums`}
                />
              </label>
              <label className="block text-xs font-bold text-[#4a3426]">
                {text.quantity}
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.1"
                  value={row.quantity}
                  onChange={(e) => updateRow(row.id, { quantity: e.target.value })}
                  className={`${inputClass} tabular-nums`}
                />
              </label>
              <label className="block text-xs font-bold text-[#4a3426]">
                {text.unit}
                <select
                  value={row.unit}
                  onChange={(e) => updateRow(row.id, { unit: e.target.value as QuantityUnit })}
                  className="mt-1 block w-full min-h-[42px] px-2 rounded-xl border border-emerald-950/15 bg-white text-sm font-semibold text-[#2b1d14] focus:outline-2 focus:outline-green-700"
                >
                  {(['kg', 'quintal', 'ton'] as const).map((unit) => (
                    <option key={unit} value={unit}>
                      {text.units[unit]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap gap-2">
        {rows.length < MAX_ROWS && (
          <button
            type="button"
            onClick={() => setRows((prev) => [...prev, emptyRow(prev[prev.length - 1]?.unit)])}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-[#f3ece3] border border-dashed border-emerald-950/25 text-[#4a3426] text-sm font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{text.addVariety}</span>
          </button>
        )}
        <button
          type="button"
          disabled={saving}
          onClick={() => void save()}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white text-sm font-bold inline-flex items-center gap-1.5 transition-colors"
        >
          <Check className="w-4 h-4" aria-hidden="true" />
          <span>{text.save}</span>
        </button>
      </div>
    </div>
  );
}
