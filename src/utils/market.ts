/** Labels and formatting for the buyer dashboard, the crops page and chat. */
import type { BuyerType, LanguageCode, QuantityUnit } from '../types';

export const UNIT_LABELS: Record<LanguageCode, Record<QuantityUnit, string>> = {
  te: { kg: 'కిలోలు', quintal: 'క్వింటాళ్లు', ton: 'టన్నులు' },
  hi: { kg: 'किलो', quintal: 'क्विंटल', ton: 'टन' },
  en: { kg: 'kg', quintal: 'quintal', ton: 'ton' },
};

export const BUYER_TYPE_LABELS: Record<LanguageCode, Record<BuyerType, string>> = {
  te: { buyer: 'పంట కొనుగోలుదారు', trader: 'వ్యవసాయ వ్యాపారి', middleman: 'మధ్యవర్తి' },
  hi: { buyer: 'फसल खरीदार', trader: 'कृषि व्यापारी', middleman: 'बिचौलिया' },
  en: { buyer: 'Crop buyer', trader: 'Agriculture trader', middleman: 'Middleman' },
};

const LOCALES: Record<LanguageCode, string> = { te: 'te-IN', hi: 'hi-IN', en: 'en-IN' };

export function formatAmount(value: number, language: LanguageCode): string {
  return value.toLocaleString(LOCALES[language], { maximumFractionDigits: 2 });
}

export function formatQuantity(value: number, unit: QuantityUnit, language: LanguageCode): string {
  return `${formatAmount(value, language)} ${UNIT_LABELS[language][unit]}`;
}

/** "24 Dec 2026" for a YYYY-MM-DD date. */
export function formatDay(isoDate: string, language: LanguageCode): string {
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString(LOCALES[language], { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Google Maps directions to a point (opens the Maps app on phones). */
export function directionsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;
}

/** Google Maps search for a place name (when there are no coordinates). */
export function mapsSearchUrl(place: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
}

/** Same unit for comparing quantities: kilograms. */
export function toKg(value: number, unit: QuantityUnit): number {
  return unit === 'ton' ? value * 1000 : unit === 'quintal' ? value * 100 : value;
}
