/**
 * Phone-AI versions of the server's Gemini endpoints. Each returns the same JSON shape
 * as the matching /api/farmer/ai/* route, so the pages work unchanged offline.
 */
import type {
  LanguageCode,
  PlantScanResult,
  SellAdviceResult,
  SowAdviceResult,
  SpaceGrowingPlan,
} from '../types';
import { loadStoredSession } from '../native/sessionStore';
import { generateJsonOnPhone, generateOnPhone } from './offlineAi';
import { cropFacts, findCrop, knowledgeFor, languageInstruction } from './knowledge';
import { readCachedJson } from './responseCache';
import { createSeedFertilizers, suggestFertilizers } from '../../server/fertilizerCatalog';
import type { FertilizerProduct, FertilizerSuggestion } from '../types';

/** Shop products offline: the last list the server sent (with photos and prices), else the built-in list. */
export function offlineFertilizerCatalog(): FertilizerProduct[] {
  const saved = readCachedJson<{ fertilizers?: FertilizerProduct[] }>('/api/farmer/fertilizers')?.fertilizers;
  return saved && saved.length ? saved : createSeedFertilizers();
}

function pickFertilizers(query: Parameters<typeof suggestFertilizers>[1], language: LanguageCode): FertilizerSuggestion[] {
  try {
    return suggestFertilizers(offlineFertilizerCatalog() as never, query, language) as FertilizerSuggestion[];
  } catch {
    return [];
  }
}

type Json = Record<string, unknown>;

const asLanguage = (value: unknown, fallback: LanguageCode = 'te'): LanguageCode =>
  value === 'te' || value === 'en' || value === 'hi' ? value : fallback;

async function farmerProfile() {
  const session = await loadStoredSession();
  return {
    name: session?.user.name || 'Farmer',
    location: session?.user.location || 'India',
    language: session?.user.preferredLanguage || 'te',
  };
}

interface CachedWeather {
  location: string;
  tempC: number;
  humidityPercent: number;
  rainChancePercent: number;
  todayAdvice: string;
  fetchedAt: string;
  dailyForecast?: Array<{ date: string; minTempC: number; maxTempC: number; rainChancePercent: number; rainMm?: number }>;
}

/** Last forecast saved while online (weather itself cannot be fetched offline). */
function cachedWeather(): CachedWeather | null {
  for (const lang of ['te', 'en', 'hi']) {
    const hit = readCachedJson<{ weather?: CachedWeather }>(`/api/farmer/weather?lang=${lang}`);
    if (hit?.weather) return hit.weather;
  }
  return readCachedJson<{ weather?: CachedWeather }>('/api/farmer/weather')?.weather ?? null;
}

function weatherLine(weather: CachedWeather | null): string {
  if (!weather) return 'No saved weather forecast (phone is offline).';
  const days = (weather.dailyForecast || [])
    .slice(0, 5)
    .map((d) => `${d.date}: ${d.minTempC}-${d.maxTempC}°C, rain ${d.rainChancePercent}%`)
    .join('; ');
  return `Last saved weather for ${weather.location} (saved ${weather.fetchedAt}, may be old): ${weather.tempC}°C, humidity ${weather.humidityPercent}%, rain chance ${weather.rainChancePercent}%. ${days}`;
}

const NO_MARKDOWN = 'Use short simple sentences. Do not use markdown symbols like *, # or **.';

// ------------------------------------------------------------- plant scan

/**
 * The small phone model sometimes invents chemicals or gives the wrong type (in testing
 * it called the insecticide chlorpyrifos a fungicide). Offline we keep a chemical only
 * when it is a common, correct choice for that kind of problem.
 */
const SAFE_CHEMICALS: Record<'disease' | 'pest', RegExp> = {
  disease: /mancozeb|copper oxychloride|carbendazim|hexaconazole|azoxystrobin|propiconazole|wettable sulph|sulfur|sulphur|metalaxyl|chlorothalonil|tebuconazole/i,
  pest: /imidacloprid|thiamethoxam|spinosad|emamectin|acetamiprid|abamectin|fipronil|neem|azadirachtin|dimethoate|bt\b|bacillus thuringiensis/i,
};
const SAFETY_NOTE = 'Wear gloves and a mask. Follow the label dose. Ask a local agriculture officer before using.';

function checkedChemicals(items: PlantScanResult['chemical_treatment'], category: string): PlantScanResult['chemical_treatment'] {
  const allowed = category === 'disease' || category === 'pest' ? SAFE_CHEMICALS[category] : null;
  if (!allowed) return [];
  return items
    .filter((item) => allowed.test(item.name))
    .slice(0, 2)
    .map((item) => ({ ...item, precautions: item.precautions ? `${item.precautions} ${SAFETY_NOTE}` : SAFETY_NOTE }));
}

export async function offlinePlantScan(body: Json): Promise<{ result: PlantScanResult; savedRecord: null; fertilizers: FertilizerSuggestion[] }> {
  const profile = await farmerProfile();
  const language = asLanguage(body.language, profile.language);
  const image = typeof body.imageDataUrl === 'string' ? body.imageDataUrl : '';
  if (!image.includes('base64,')) throw new Error('Please take a clear plant photo first.');

  const lang = languageInstruction(language);
  const parsed = await generateJsonOnPhone<PlantScanResult>({
    system: `You are UrbanKisan AI, a careful plant doctor for Indian terrace and balcony farmers. ${NO_MARKDOWN}`,
    imageBase64: image,
    maxTokens: 700,
    prompt: `Look at this photo.
If it is blurry, too dark, or not a plant, set isPlantClear to false, problemCategory to "unclear" and ask for a close daylight photo in clarificationMessage.
If it is a clear plant, name the crop, describe only the visible problem (or say it looks healthy), give the likely cause, and practical organic treatment first (neem oil spray, buttermilk spray, garlic-chilli spray, hand-picking, pruning, better drainage, vermicompost).
Add chemical_treatment only for medium or high problems, never with a dose: tell the farmer to follow the product label or ask the local agriculture officer.
Write every text value in ${lang}.
Reply with ONLY this JSON:
{"isPlantClear": true, "clarificationMessage": "", "crop": "", "problem": "", "problemCategory": "pest|disease|nutrient_deficiency|healthy|unclear", "cause": "", "severity": "low|medium|high", "organic_treatment": [""], "chemical_treatment": [{"name": "", "usage": "", "precautions": ""}], "prevention": [""]}`,
  });

  const category = parsed.problemCategory;
  const severity = parsed.severity;
  const result: PlantScanResult = {
    isPlantClear: parsed.isPlantClear !== false,
    clarificationMessage: parsed.clarificationMessage || undefined,
    crop: parsed.crop || '',
    problem: parsed.problem || '',
    problemCategory:
      category === 'pest' || category === 'disease' || category === 'nutrient_deficiency' || category === 'healthy' || category === 'unclear'
        ? category
        : parsed.isPlantClear === false
          ? 'unclear'
          : 'disease',
    cause: parsed.cause || '',
    severity: severity === 'high' || severity === 'medium' || severity === 'low' ? severity : 'low',
    organic_treatment: Array.isArray(parsed.organic_treatment) ? parsed.organic_treatment.filter(Boolean) : [],
    chemical_treatment: checkedChemicals(
      Array.isArray(parsed.chemical_treatment) ? parsed.chemical_treatment.filter((item) => item && typeof item.name === 'string') : [],
      typeof category === 'string' ? category : ''
    ),
    prevention: Array.isArray(parsed.prevention) ? parsed.prevention.filter(Boolean) : [],
  };
  const fertilizers = result.isPlantClear
    ? pickFertilizers(
        {
          text: [result.problem, result.cause, ...result.organic_treatment].join(' '),
          problemCategory: result.problemCategory,
          cropSlug: (result.crop || '').toLowerCase().trim(),
        },
        language
      )
    : [];
  // Offline scans are not saved to the server history.
  return { result, savedRecord: null, fertilizers };
}

// ------------------------------------------------------------ sow advice

export async function offlineSowAdvice(body: Json): Promise<{ advice: SowAdviceResult; weather: unknown; fertilizers: FertilizerSuggestion[] }> {
  const profile = await farmerProfile();
  const language = asLanguage(body.language, profile.language);
  const crop = typeof body.crop === 'string' ? body.crop.trim() : '';
  if (crop.length < 2) throw new Error('Please select or enter a valid crop name.');
  const weather = cachedWeather();
  const month = new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const lang = languageInstruction(language);

  const parsed = await generateJsonOnPhone<SowAdviceResult>({
    system: `You are UrbanKisan AI advising an Indian urban terrace or balcony farmer whether to sow a crop now. ${NO_MARKDOWN}`,
    maxTokens: 450,
    prompt: `Crop: ${crop}
Location: ${weather?.location || profile.location}
Current month: ${month}
${weatherLine(weather)}
${knowledgeFor(crop, language)}

Decide verdict: "sow_now", "wait" or "avoid" for container growing, based on the season, sowing months and weather.
Write crop, reason (1-2 sentences), wateringPlan (first 2 weeks) and 2-3 risks in ${lang}.
Reply with ONLY this JSON:
{"crop": "", "verdict": "sow_now|wait|avoid", "reason": "", "wateringPlan": "", "risks": [""]}`,
  });

  const verdict = parsed.verdict === 'sow_now' || parsed.verdict === 'wait' || parsed.verdict === 'avoid' ? parsed.verdict : 'wait';
  return {
    advice: {
      crop: parsed.crop || crop,
      verdict,
      reason: parsed.reason || '',
      wateringPlan: parsed.wateringPlan || '',
      risks: Array.isArray(parsed.risks) ? parsed.risks.filter(Boolean) : [],
    },
    weather,
    fertilizers: pickFertilizers(
      { text: `${crop} ${(Array.isArray(parsed.risks) ? parsed.risks : []).join(' ')}`, cropSlug: crop.toLowerCase(), stage: 'sowing' },
      language
    ),
  };
}

// ----------------------------------------------------------- sell advice

export async function offlineSellAdvice(body: Json): Promise<{ advice: SellAdviceResult; savedRecord: null }> {
  const profile = await farmerProfile();
  const language = asLanguage(body.language, profile.language);
  const crop = typeof body.crop === 'string' ? body.crop.trim() : '';
  const quantityKg = Number(body.quantityKg) || 0;
  const pricePerKg = Number(body.pricePerKg) || 0;
  const costs = (body.costs || {}) as Record<string, number>;
  const totalCost = ['seed', 'fertilizer', 'labour', 'transport', 'other'].reduce((sum, key) => sum + (Number(costs[key]) || 0), 0);
  const income = Math.round(quantityKg * pricePerKg);
  const lang = languageInstruction(language);

  const parsed = await generateJsonOnPhone<SellAdviceResult>({
    system: `You are UrbanKisan AI, a practical agribusiness advisor for Indian urban farmers. ${NO_MARKDOWN}`,
    maxTokens: 900,
    prompt: `Location: ${profile.location}. Nearest mandi: ${String(body.marketName || 'local mandi')}.
Crop: ${crop}, harvest ${quantityKg} kg, mandi rate ₹${pricePerKg}/kg (trend ${String(body.priceTrend || 'stable')}).
Total cost ₹${totalCost}, expected income ₹${income}, net profit ₹${income - totalCost}.

Write in ${lang}:
- whereToSell: 4 channels (nearby mandi, direct to customers, apartments or societies, hotels or restaurants, Rythu Bazaar or weekly market), each with channel, why, expectedPriceTip.
- howToGetBetterPrice: 3 actions (grading, clean packing, best timing).
- howToIncreaseProfit: 3 ways to cut costs or add value.
- summary: 2 encouraging sentences.
Do not invent exact market prices.
Reply with ONLY this JSON:
{"whereToSell": [{"channel": "", "why": "", "expectedPriceTip": ""}], "howToGetBetterPrice": [""], "howToIncreaseProfit": [""], "summary": ""}`,
  });

  return {
    advice: {
      whereToSell: Array.isArray(parsed.whereToSell) ? parsed.whereToSell.filter((item) => item && item.channel) : [],
      howToGetBetterPrice: Array.isArray(parsed.howToGetBetterPrice) ? parsed.howToGetBetterPrice.filter(Boolean) : [],
      howToIncreaseProfit: Array.isArray(parsed.howToIncreaseProfit) ? parsed.howToIncreaseProfit.filter(Boolean) : [],
      summary: parsed.summary || '',
    },
    savedRecord: null,
  };
}

// ------------------------------------------------------------ space plan

export async function offlineSpacePlan(body: Json): Promise<{ plan: SpaceGrowingPlan; fertilizers: FertilizerSuggestion[] }> {
  const profile = await farmerProfile();
  const language = asLanguage(body.language, profile.language);
  const crop = findCrop(typeof body.cropId === 'string' ? body.cropId : '');
  const spaceType = body.spaceType === 'balcony' || body.spaceType === 'small_field' ? body.spaceType : 'terrace';
  if (!crop) throw new Error('Crop guide not found.');
  const today = new Date().toISOString().slice(0, 10);
  const space =
    spaceType === 'terrace'
      ? 'open terrace or rooftop (full sun, wind, grow bags or drums)'
      : spaceType === 'balcony'
        ? 'apartment balcony (partial sun, compact pots or railing planters)'
        : 'small backyard or kitchen garden patch (raised beds or soil)';
  const lang = languageInstruction(language);

  const parsed = await generateJsonOnPhone<SpaceGrowingPlan>({
    system: `You are UrbanKisan AI making simple step-by-step growing plans for Indian home growers. ${NO_MARKDOWN}`,
    maxTokens: 800,
    prompt: `${cropFacts(crop, language)}
Space: ${space}. Location: ${profile.location}. Today: ${today}.

Write in ${lang}: cropName, spaceLabel, containerSize, soilMix, watering, fertilizer (organic schedule), expectedHarvestDate (about ${crop.daysToHarvest} days from today) and 5 short steps from seed to harvest.
Reply with ONLY this JSON:
{"cropName": "", "spaceLabel": "", "containerSize": "", "soilMix": "", "watering": "", "fertilizer": "", "expectedHarvestDate": "", "steps": [""]}`,
  });

  return {
    plan: {
      cropName: parsed.cropName?.trim() || crop.name[language] || crop.name.en,
      spaceType,
      spaceLabel: parsed.spaceLabel?.trim() || spaceType,
      containerSize: parsed.containerSize?.trim() || '',
      soilMix: parsed.soilMix?.trim() || '',
      watering: parsed.watering?.trim() || '',
      fertilizer: parsed.fertilizer?.trim() || '',
      expectedHarvestDate: parsed.expectedHarvestDate?.trim() || '',
      steps: Array.isArray(parsed.steps) ? parsed.steps.filter(Boolean) : [],
    },
    fertilizers: pickFertilizers(
      { cropSlug: crop.slug, text: `${parsed.fertilizer || ''} ${crop.fertilizer.en}`, stage: 'growing' },
      language
    ),
  };
}

// ------------------------------------------------------- Kisan chat / voice

export interface OfflineChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

const REFUSAL: Record<LanguageCode, string> = {
  te: 'క్షమించండి రైతు గారు, నేను వ్యవసాయం మరియు రైతులకు సంబంధించిన విషయాల్లో మాత్రమే సహాయం చేయగలను. మీ పంట లేదా వ్యవసాయ సమస్య గురించి అడగండి.',
  hi: 'क्षमा कीजिए, मैं केवल खेती और किसानों से जुड़े सवालों में मदद कर सकता हूँ। कृपया अपनी फसल या कृषि समस्या के बारे में पूछें।',
  en: 'Sorry, I can only help with agriculture and farming-related questions. Please ask me about your crops or farming problems.',
};

/** Said when the phone model is not sure: a wrong farming answer can ruin a crop. */
const NOT_SURE: Record<LanguageCode, string> = {
  te: 'క్షమించండి రైతు గారు, దీని గురించి నాకు సరిగ్గా తెలియదు. తప్పు చెప్పకూడదు కాబట్టి, ఇంటర్నెట్ వచ్చాక మళ్ళీ అడగండి, లేదా మీ దగ్గరలోని వ్యవసాయ అధికారిని అడగండి.',
  hi: 'माफ़ कीजिए, इसके बारे में मुझे पक्का नहीं पता। गलत जानकारी न हो, इसलिए इंटरनेट आने पर फिर पूछें या अपने नज़दीकी कृषि अधिकारी से पूछें।',
  en: 'Sorry, I am not sure about this, and I do not want to tell you something wrong. Please ask again when the internet is back, or ask your local agriculture officer.',
};

/** Questions the phone cannot answer correctly offline get a fixed, honest reply. */
const OFFLINE_LIMITS: Array<{ test: RegExp; reply: Record<LanguageCode, string> }> = [
  {
    // Today's market price: only the internet has it.
    test: /ధర(?!ి)|రేటు|రేట్|\b(price|prices|rate|bhav|dhara|mandi)\b|भाव|दाम|कीमत|मंडी/iu,
    reply: {
      te: 'ఇంటర్నెట్ లేనందున ఈరోజు మార్కెట్ ధర నాకు తెలియదు. ధరల పేజీలో చివరిగా సేవ్ అయిన ధరలు చూడండి. ఇంటర్నెట్ వచ్చాక ఈరోజు ధర చెబుతాను.',
      hi: 'इंटरनेट नहीं है, इसलिए आज का मंडी भाव मुझे नहीं पता। भाव वाले पेज पर आखिरी सेव किए भाव देखें। इंटरनेट आने पर आज का भाव बताऊँगा।',
      en: 'There is no internet, so I do not know today\'s market price. See the last saved prices on the Prices page. I will tell you today\'s price when the internet is back.',
    },
  },
  {
    // Government schemes: amounts and dates change; never guess them.
    test: /\b(pm ?kisan|schemes?|yojana|subsidy|loans?|insurance)\b|పథకం|పథకా|భరోసా|సబ్సిడీ|రుణం|లోన్|బీమా|योजना|सब्सिडी|ऋण|लोन|बीमा/iu,
    reply: {
      te: 'ప్రభుత్వ పథకాల డబ్బు, తేదీలు తరచూ మారుతాయి. ఇంటర్నెట్ లేకుండా సరైన వివరాలు చెప్పలేను. మీ రైతు భరోసా కేంద్రంలో లేదా వ్యవసాయ అధికారిని అడగండి.',
      hi: 'सरकारी योजनाओं की राशि और तारीखें बदलती रहती हैं। इंटरनेट के बिना सही जानकारी नहीं दे सकता। अपने कृषि अधिकारी या नज़दीकी कृषि केंद्र से पूछें।',
      en: 'Government scheme amounts and dates keep changing, so I cannot give correct details without the internet. Please ask your local agriculture office.',
    },
  },
  {
    // Chemical doses: only the label is safe.
    test: /మందు.{0,30}ఎంత|ఎంత.{0,20}మందు|మోతాదు|ఎంత\s*(ml|మి\.?లీ|గ్రాము)|\b(dose|doses|dosage)\b|how much .*(spray|mix)|मात्रा|कितना .*(मिला|डाल)/iu,
    reply: {
      te: 'మందు మోతాదు ప్రతి కంపెనీకి వేరుగా ఉంటుంది. డబ్బా లేదా ప్యాకెట్ మీద రాసిన మోతాదు మాత్రమే వాడండి. అనుమానం ఉంటే వ్యవసాయ అధికారిని అడగండి. చేతి తొడుగులు, మాస్క్ వేసుకుని పిచికారీ చేయండి.',
      hi: 'दवा की मात्रा हर कंपनी की अलग होती है। केवल डिब्बे या पैकेट पर लिखी मात्रा ही इस्तेमाल करें। शक हो तो कृषि अधिकारी से पूछें। दस्ताने और मास्क पहनकर छिड़काव करें।',
      en: 'The dose is different for every product. Use only the dose written on the bottle or packet, and ask your agriculture officer if unsure. Wear gloves and a mask when spraying.',
    },
  },
];

/** Telugu and Hindi answers should be in their own script; count the English letters. */
const latinShare = (text: string) => {
  const letters = text.match(/\p{L}/gu) || [];
  if (letters.length === 0) return 0;
  return (text.match(/[A-Za-z]/g) || []).length / letters.length;
};

/** English words the small model sometimes drops into Telugu, with the Telugu word. */
const TELUGU_WORDS: Array<[RegExp, string]> = [
  [/officers?/gi, 'అధికారి'],
  [/yellow/gi, 'పసుపు'],
  [/green/gi, 'ఆకుపచ్చ'],
  [/leaves/gi, 'ఆకులు'],
  [/leaf/gi, 'ఆకు'],
  [/water/gi, 'నీరు'],
  [/soil/gi, 'నేల'],
  [/plants?/gi, 'మొక్క'],
  [/fertili[sz]ers?/gi, 'ఎరువు'],
  [/pests?/gi, 'పురుగు'],
  [/diseases?/gi, 'తెగులు'],
  [/spray/gi, 'పిచికారీ'],
  [/neem oil/gi, 'వేపనూనె'],
];
const fixTeluguWords = (text: string) => TELUGU_WORDS.reduce((out, [pattern, word]) => out.replace(pattern, word), text);

/** Kisan's answer from the phone's model; streams partial text to onToken. */
export async function offlineAsk(params: {
  question: string;
  language: LanguageCode;
  history?: OfflineChatTurn[];
  imageBase64?: string;
  onToken?: (textSoFar: string) => void;
}): Promise<string> {
  const limit = OFFLINE_LIMITS.find((rule) => rule.test.test(params.question));
  if (limit) {
    const reply = limit.reply[params.language];
    params.onToken?.(reply);
    return reply;
  }
  const profile = await farmerProfile();
  const lang = languageInstruction(params.language);
  const myCrops = readCachedJson<{ crops?: Array<{ cropName?: { en?: string }; sowingDate?: string }> }>('/api/farmer/my-crops');
  const cropsLine = myCrops?.crops?.length
    ? myCrops.crops.map((c) => `${c.cropName?.en || 'crop'} (sown ${c.sowingDate || '?'})`).join(', ')
    : 'not saved';
  const recentText = [...(params.history || []).slice(-4).map((turn) => turn.text), params.question].join(' ');
  const knowledge = knowledgeFor(recentText, params.language);
  const asksWeather = /weather|rain|వాతావరణ|వర్ష|मौसम|बारिश/iu.test(params.question);

  const system = `You are Kisan, the UrbanKisan AI farming assistant for Indian farmers, running offline on the farmer's phone.
Only answer questions about agriculture, farming, crops, seeds, soil, fertilizer, irrigation, pests, diseases, weather for farming, harvest, storage, livestock, farm schemes and selling produce.
Only when the question has nothing to do with farming, reply exactly: "${REFUSAL[params.language]}"
HONESTY: A wrong answer can ruin a farmer's crop. Say only what you are sure is correct. If you are not sure, or the question needs facts you do not have, reply with exactly one word: NOT_SURE
Never guess numbers, dates, doses, prices or scheme details.
LANGUAGE: Always reply in ${lang}, even if the question uses English or another language.${params.language === 'en' ? '' : ' Write every word in that script; do not write English words (for example write the color, the plant and the pest names in that language).'}
Answer the exact question directly in 2 to 4 short sentences. Do not repeat the question. Do not contradict yourself.
Prefer safe organic methods, and say when the farmer should ask a local agriculture officer.
${NO_MARKDOWN}

Farmer: ${profile.name}, ${profile.location}. Saved crops: ${cropsLine}.
${asksWeather ? weatherLine(cachedWeather()) : ''}
${knowledge}`.trim();

  const ask = (extra = '') =>
    generateOnPhone({
      system: system + extra,
      prompt: params.question,
      history: (params.history || []).slice(-6),
      imageBase64: params.imageBase64,
      temperature: 0.2,
      maxTokens: 500,
      // Hide the NOT_SURE marker while it streams; the honest sentence replaces it.
      onToken: params.onToken
        ? (soFar) => {
            const t = soFar.trim();
            if (!t.includes('NOT_SURE') && !(t.length > 0 && 'NOT_SURE'.startsWith(t))) params.onToken?.(soFar);
          }
        : undefined,
    });
  let answer = await ask();
  // Mostly English in a Telugu/Hindi answer: ask once more, strictly in the farmer's script.
  if (params.language !== 'en' && !/NOT_SURE/.test(answer) && latinShare(answer) > 0.25) {
    answer = await ask(`\nIMPORTANT: Your last answer used English. Answer again ONLY in ${lang}.`);
  }
  if (/NOT_SURE/.test(answer) || !answer.trim()) {
    params.onToken?.(NOT_SURE[params.language]);
    return NOT_SURE[params.language];
  }
  return params.language === 'te' ? fixTeluguWords(answer) : answer;
}

/** POST /api/farmer/ai/ask and /api/public-ai/ask offline. */
export async function offlineAskRoute(body: Json): Promise<{ answer: string; reply: string; language: LanguageCode }> {
  const profile = await farmerProfile();
  const question = typeof body.question === 'string' ? body.question : typeof body.text === 'string' ? body.text : '';
  const language = asLanguage(body.language, profile.language);
  if (!question.trim()) throw new Error('Please ask a farming question.');
  const answer = await offlineAsk({ question, language });
  return { answer, reply: answer, language };
}
