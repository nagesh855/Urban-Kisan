/**
 * Farming knowledge the phone's model can use with no internet.
 *
 * The built-in crop guide (the same data the server seeds) is bundled into the app.
 * For every question the matching crops' facts are put into the prompt, so the small
 * on-phone model answers from UrbanKisan's own verified guide instead of guessing
 * (retrieval-augmented generation: the model is "taught" without retraining it).
 */
import { createSeedCropCatalog } from '../../server/cropCatalogSeed';
import type { CropGuideItem, LanguageCode } from '../types';

let catalog: CropGuideItem[] | null = null;

/** Built-in crop guide, merged with any newer copy the server sent while online. */
export function getCropCatalog(): CropGuideItem[] {
  if (!catalog) {
    const seed = createSeedCropCatalog() as unknown as CropGuideItem[];
    const fromServer = readCachedCatalog();
    const byId = new Map<string, CropGuideItem>();
    for (const item of seed) byId.set(item.id, item);
    for (const item of fromServer) byId.set(item.id, item);
    catalog = [...byId.values()];
  }
  return catalog;
}

/** Called by the API bridge whenever the server returns the crop guide online. */
export function rememberServerCatalog(items: CropGuideItem[]): void {
  if (!Array.isArray(items) || items.length === 0) return;
  try {
    localStorage.setItem('urbankisan:offline-catalog', JSON.stringify(items));
  } catch {
    // Storage full: the bundled guide is still available.
  }
  catalog = null;
}

function readCachedCatalog(): CropGuideItem[] {
  try {
    const raw = localStorage.getItem('urbankisan:offline-catalog');
    const parsed = raw ? (JSON.parse(raw) as CropGuideItem[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function findCrop(idOrSlug: string): CropGuideItem | undefined {
  const key = idOrSlug.trim().toLowerCase();
  return getCropCatalog().find((item) => item.id === idOrSlug || item.slug === key);
}

const normalize = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ');

/** Everyday names farmers use (spoken, or Telugu/Hindi typed in English letters). */
const CROP_ALIASES: Record<string, string[]> = {
  tomato: ['tamata', 'tamato', 'tomatoes'],
  'green-chilli': ['chilli', 'chili', 'chillies', 'mirchi', 'mirapa', 'mirapakaya', 'మిర్చి', 'మిరప', 'మిరప్పకాయ', 'मिर्च'],
  'spinach-palak': ['spinach', 'palak', 'palakura'],
  coriander: ['kothimeera', 'dhaniya'],
  'okra-bhindi': ['okra', 'bhindi', 'bendakaya', 'lady finger', 'ladies finger'],
  brinjal: ['eggplant', 'vankaya', 'baingan'],
  'fenugreek-methi': ['fenugreek', 'methi', 'menthi', 'మెంతి'],
  'mint-pudina': ['mint', 'pudina'],
  'amaranthus-thotakura': ['amaranthus', 'thotakura'],
  'curry-leaves': ['karivepaku', 'curry leaf'],
  'bottle-gourd': ['sorakaya', 'lauki'],
  'ridge-gourd': ['beerakaya'],
  'bitter-gourd': ['kakarakaya', 'karela'],
  'cluster-beans': ['goruchikkudu', 'gavar'],
  cucumber: ['dosakaya'],
  radish: ['mullangi', 'mooli'],
  cauliflower: ['gobi', 'gobhi'],
  onion: ['ullipaya', 'ulli', 'ఉల్లి'],
  capsicum: ['shimla mirch', 'bangalore mirchi', 'బెంగళూరు మిర్చి'],
};

/** Crops from the guide that the text mentions (English, Telugu or Hindi names). */
export function findCropsInText(text: string, limit = 2): CropGuideItem[] {
  const haystack = ` ${normalize(text)} `;
  const hits: CropGuideItem[] = [];
  for (const item of getCropCatalog()) {
    // "Spinach (Palak)" also matches "spinach" and "palak" on their own.
    const parts = [item.slug, item.name.en, item.name.te, item.name.hi, ...(CROP_ALIASES[item.slug] || [])]
      .filter(Boolean)
      .flatMap((name) => [name, ...name.split(/[()]/)]);
    const names = parts.map((name) => normalize(name).trim()).filter((name) => name.length >= 2);
    if (names.some((name) => (/^[a-z ]+$/.test(name) ? haystack.includes(` ${name} `) || haystack.includes(` ${name}s `) : haystack.includes(name)))) hits.push(item);
    if (hits.length >= limit) break;
  }
  return hits;
}

/** Compact fact sheet for the prompt, in the farmer's language where available. */
export function cropFacts(item: CropGuideItem, language: LanguageCode): string {
  const pick = (value: { en: string; te: string; hi: string }) => value[language] || value.en;
  return [
    `Crop: ${item.name.en} (${pick(item.name)})`,
    `Season: ${item.season}${item.seasons?.length ? ` (${item.seasons.join(', ')})` : ''}; harvest in about ${item.daysToHarvest} days`,
    `Sowing months: ${pick(item.sowingMonths)}`,
    `Spacing: ${pick(item.spacing)}`,
    `Container: ${pick(item.containerTips)}`,
    `Soil: ${pick(item.soil)}`,
    `Watering: ${pick(item.watering)}`,
    `Fertilizer: ${pick(item.fertilizer)}`,
    `Pests and prevention: ${pick(item.pestsAndPrevention)}`,
  ].join('\n');
}

export function knowledgeFor(text: string, language: LanguageCode): string {
  const crops = findCropsInText(text);
  if (crops.length === 0) return '';
  return `UrbanKisan crop guide (verified; prefer these facts):\n${crops.map((crop) => cropFacts(crop, language)).join('\n\n')}`;
}

export function languageInstruction(language: LanguageCode): string {
  switch (language) {
    case 'te':
      return 'Telugu (తెలుగు) in simple everyday Telugu script';
    case 'hi':
      return 'Hindi (हिन्दी) in simple everyday Devanagari script';
    default:
      return 'simple Indian English';
  }
}
