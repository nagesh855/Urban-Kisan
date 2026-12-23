import { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import type { FertilizerCategory, FertilizerSuggestion, LanguageCode } from '../types';

const CATEGORY_ICON: Record<FertilizerCategory, string> = {
  organic: '🌱',
  bio: '🦠',
  chemical: '🧪',
  micronutrient: '💎',
  pest_control: '🐛',
};

const TEXT: Record<string, Record<LanguageCode, string>> = {
  title: { en: 'What to buy', te: 'ఏమి కొనాలి', hi: 'क्या खरीदें' },
  show: { en: 'Show to shopkeeper', te: 'షాపులో చూపించండి', hi: 'दुकानदार को दिखाएं' },
  close: { en: 'Close', te: 'మూసివేయి', hi: 'बंद करें' },
  howToUse: { en: 'How to use', te: 'ఎలా వాడాలి', hi: 'कैसे उपयोग करें' },
  pack: { en: 'Pack', te: 'ప్యాక్', hi: 'पैक' },
  free: { en: 'Make at home', te: 'ఇంట్లో తయారు చేయవచ్చు', hi: 'घर पर बनाएं' },
  label: {
    en: 'Always follow the dose on the product label. Prices are approximate; confirm at the shop.',
    te: 'ఎప్పుడూ ప్యాకెట్ పై ఉన్న మోతాదునే పాటించండి. ధరలు సుమారుగా ఉంటాయి; షాపులో నిర్ధారించుకోండి.',
    hi: 'हमेशा पैकेट पर लिखी मात्रा का पालन करें। कीमतें अनुमानित हैं; दुकान पर पुष्टि करें।',
  },
};

const rupees = (min: number, max: number) =>
  max <= 0 ? '' : min === max || Math.round(min) === Math.round(max) ? `₹${Math.round(max).toLocaleString('en-IN')}` : `₹${min.toLocaleString('en-IN')} – ₹${max.toLocaleString('en-IN')}`;

function ProductImage({ suggestion, size }: { suggestion: FertilizerSuggestion; size: 'small' | 'large' }) {
  const [broken, setBroken] = useState(false);
  const { product } = suggestion;
  const box = size === 'large' ? 'h-56 w-full text-7xl' : 'h-20 w-20 text-4xl';
  if (product.imageUrl && !broken) {
    return (
      <img
        src={product.imageUrl}
        alt={product.name.en}
        loading="lazy"
        onError={() => setBroken(true)}
        className={`${size === 'large' ? 'h-56 w-full' : 'h-20 w-20'} shrink-0 rounded-xl bg-white object-contain`}
      />
    );
  }
  return (
    <div className={`${box} flex shrink-0 items-center justify-center rounded-xl bg-[#f3ece3]`} aria-hidden="true">
      {CATEGORY_ICON[product.category] || '🌿'}
    </div>
  );
}

/**
 * Products that fit the farmer's problem, with photo, pack size and price, so they can
 * buy the right thing. Products come only from the admin-managed catalog.
 */
export function FertilizerCards({ suggestions }: { suggestions?: FertilizerSuggestion[] | null }) {
  const { language } = useLanguage();
  const [shown, setShown] = useState<FertilizerSuggestion | null>(null);
  if (!suggestions?.length) return null;
  const t = (key: string) => TEXT[key][language] || TEXT[key].en;

  return (
    <section className="mt-4 rounded-2xl border border-green-100 bg-white p-4 shadow-sm" aria-label={t('title')}>
      <h3 className="text-lg font-bold text-green-900">🛒 {t('title')}</h3>
      <div className="mt-3 space-y-3">
        {suggestions.map((suggestion) => {
          const { product } = suggestion;
          const price = rupees(product.priceMin, product.priceMax);
          return (
            <div key={product.id} className="rounded-xl border border-gray-200 p-3">
              <div className="flex gap-3">
                <ProductImage suggestion={suggestion} size="small" />
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-gray-900">{product.name[language] || product.name.en}</p>
                  {language !== 'en' && <p className="text-xs text-gray-500">{product.name.en}</p>}
                  <p className="mt-1 text-sm text-green-800">{suggestion.reason}</p>
                  <p className="mt-1 text-sm">
                    <span className="font-bold text-amber-800">{price || t('free')}</span>
                    <span className="text-gray-600"> · {t('pack')}: {product.packSize}</span>
                    {product.npk && <span className="text-gray-600"> · NPK {product.npk}</span>}
                  </p>
                  <p className="text-xs text-gray-500">{!product.priceNote || /^approximate shop price$/i.test(product.priceNote) ? PRICE_NOTE[language] : product.priceNote}</p>
                </div>
              </div>
              <p className="mt-2 text-sm text-gray-700">
                <span className="font-semibold">{t('howToUse')}: </span>
                {product.usage[language] || product.usage.en}
              </p>
              {product.safety && <p className="mt-1 text-xs font-semibold text-red-700">⚠️ {product.safety[language] || product.safety.en}</p>}
              {product.packSize !== 'Home-made' && (
                <button
                  type="button"
                  onClick={() => setShown(suggestion)}
                  className="mt-2 min-h-[44px] w-full rounded-lg bg-green-700 px-3 py-2 text-sm font-bold text-white"
                >
                  🏪 {t('show')}
                </button>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-gray-500">{t('label')}</p>

      {shown && (
        <div className="fixed inset-0 z-[100] flex flex-col bg-white p-5" role="dialog" aria-modal="true">
          <ProductImage suggestion={shown} size="large" />
          <p className="mt-5 text-center text-3xl font-extrabold text-gray-900">{shown.product.name[language] || shown.product.name.en}</p>
          <p className="mt-1 text-center text-2xl font-bold text-gray-700">{shown.product.name.en}</p>
          <p className="mt-3 text-center text-xl text-gray-800">
            {shown.product.packSize}
            {shown.product.npk ? ` · NPK ${shown.product.npk}` : ''}
          </p>
          <p className="mt-1 text-center text-xl font-bold text-amber-800">{rupees(shown.product.priceMin, shown.product.priceMax)}</p>
          <button
            type="button"
            onClick={() => setShown(null)}
            className="mt-auto min-h-[56px] rounded-xl border-2 border-gray-300 text-lg font-bold"
          >
            {t('close')}
          </button>
        </div>
      )}
    </section>
  );
}

const PRICE_NOTE: Record<'te' | 'hi' | 'en', string> = {
  te: 'సుమారు షాపు ధర',
  hi: 'लगभग दुकान का दाम',
  en: 'Approximate shop price',
};
