import type { LanguageCode } from '../types';

/**
 * Telugu and Hindi names for crops whose name arrives in English only
 * (for example prices an admin typed in), so the farmer sees their own language.
 */
const NAMES: Array<[RegExp, string, string]> = [
  [/^tomato/i, 'టమాటా', 'टमाटर'],
  [/^onion/i, 'ఉల్లిపాయ', 'प्याज़'],
  [/^potato/i, 'బంగాళాదుంప', 'आलू'],
  [/^sweet potato/i, 'చిలగడదుంప', 'शकरकंद'],
  [/^(brinjal|eggplant)/i, 'వంకాయ', 'बैंगन'],
  [/^(okra|bhindi|lady'?s? finger)/i, 'బెండకాయ', 'भिंडी'],
  [/^capsicum|shimla/i, 'క్యాప్సికం', 'शिमला मिर्च'],
  [/chill?i|mirchi/i, 'పచ్చిమిర్చి', 'हरी मिर्च'],
  [/^cabbage/i, 'క్యాబేజీ', 'पत्ता गोभी'],
  [/^cauliflower|gobi/i, 'క్యాలీఫ్లవర్', 'फूलगोभी'],
  [/^cucumber/i, 'దోసకాయ', 'खीरा'],
  [/beans/i, 'బీన్స్', 'बीन्स'],
  [/^bottle gourd|lauki/i, 'సొరకాయ', 'लौकी'],
  [/^bitter gourd|karela/i, 'కాకరకాయ', 'करेला'],
  [/^ridge gourd/i, 'బీరకాయ', 'तोरई'],
  [/^carrot/i, 'క్యారెట్', 'गाजर'],
  [/^beet/i, 'బీట్‌రూట్', 'चुकंदर'],
  [/^radish|mooli/i, 'ముల్లంగి', 'मूली'],
  [/^spinach|palak/i, 'పాలకూర', 'पालक'],
  [/^coriander|dhaniya/i, 'కొత్తిమీర', 'धनिया'],
  [/^drumstick/i, 'మునగకాయ', 'सहजन'],
  [/^pumpkin/i, 'గుమ్మడికాయ', 'कद्दू'],
  [/^garlic/i, 'వెల్లుల్లి', 'लहसुन'],
  [/^ginger/i, 'అల్లం', 'अदरक'],
  [/peas/i, 'పచ్చి బఠాణీ', 'मटर'],
  [/^banana/i, 'అరటి', 'केला'],
  [/^mango/i, 'మామిడి', 'आम'],
  [/^(rice|paddy)/i, 'వరి', 'धान'],
  [/^cotton/i, 'పత్తి', 'कपास'],
  [/^groundnut|peanut/i, 'వేరుశనగ', 'मूंगफली'],
  [/^maize|corn/i, 'మొక్కజొన్న', 'मक्का'],
];

export function localCropName(name: string, language: LanguageCode): string {
  if (language === 'en' || !name) return name;
  const hit = NAMES.find(([pattern]) => pattern.test(name.trim()));
  if (!hit) return name;
  return language === 'te' ? hit[1] : hit[2];
}
