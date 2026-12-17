/**
 * Farm weather risks for the next 48 hours (heavy rain, heat, strong wind, lightning) and
 * the farmer's daily weather briefing, with advice in Telugu, Hindi and English.
 *
 * Thresholds (Open-Meteo data):
 *  - lightning: thunderstorm weather code (95/96/99), or CAPE >= 1000 J/kg with rain chance >= 40%;
 *               severe for hail codes (96/99) or CAPE >= 2500.
 *  - wind:      gusts >= 45 km/h; severe >= 65 km/h.
 *  - heat:      day max >= 38 °C; severe >= 42 °C.
 *  - rain:      day total >= 20 mm, or >= 7.5 mm with chance >= 70%; severe >= 64.5 mm (IMD "heavy").
 */
import type { FarmRisk, FarmRiskType, LanguageCode, WeatherEnvironment } from './types.ts';

export interface RiskInput {
  hourlyTimes: string[];
  hourlyCodes: number[];
  hourlyCape: number[];
  hourlyGusts: number[];
  hourlyRainChance: number[];
  dailyTimes: string[];
  dailyMaxTemp: number[];
  dailyRainMm: number[];
  dailyRainChance: number[];
  /** Local "YYYY-MM-DDTHH" of now at the farm. */
  nowLocalHour: string;
}

export type RawRisk = Omit<FarmRisk, 'title' | 'message'>;

const THUNDER_CODES = new Set([95, 96, 99]);
const HAIL_CODES = new Set([96, 99]);

export function detectFarmRisks(input: RiskInput): RawRisk[] {
  const today = input.nowLocalHour.slice(0, 10);
  const dayOffsetOf = (date: string) => {
    const index = input.dailyTimes.indexOf(date);
    const todayIndex = input.dailyTimes.indexOf(today);
    return index >= 0 && todayIndex >= 0 ? index - todayIndex : 0;
  };

  let start = input.hourlyTimes.findIndex((time) => time.slice(0, 13) >= input.nowLocalHour);
  if (start < 0) start = 0;
  const end = Math.min(input.hourlyTimes.length, start + 48);
  const risks: RawRisk[] = [];

  // Lightning: first risky hour in the next 48 hours.
  for (let i = start; i < end; i += 1) {
    const code = input.hourlyCodes[i] ?? 0;
    const cape = input.hourlyCape[i] ?? 0;
    const chance = input.hourlyRainChance[i] ?? 0;
    if (THUNDER_CODES.has(code) || (cape >= 1000 && chance >= 40)) {
      const date = input.hourlyTimes[i].slice(0, 10);
      risks.push({
        type: 'lightning',
        level: HAIL_CODES.has(code) || cape >= 2500 ? 'severe' : 'warning',
        date,
        dayOffset: dayOffsetOf(date),
        hour: Number(input.hourlyTimes[i].slice(11, 13)),
        value: Math.round(cape),
      });
      break;
    }
  }

  // Wind: strongest gust in the next 48 hours.
  let gustIndex = -1;
  for (let i = start; i < end; i += 1) {
    if (gustIndex < 0 || (input.hourlyGusts[i] ?? 0) > (input.hourlyGusts[gustIndex] ?? 0)) gustIndex = i;
  }
  const maxGust = gustIndex >= 0 ? Math.round(input.hourlyGusts[gustIndex] ?? 0) : 0;
  if (maxGust >= 45) {
    const date = input.hourlyTimes[gustIndex].slice(0, 10);
    risks.push({
      type: 'wind',
      level: maxGust >= 65 ? 'severe' : 'warning',
      date,
      dayOffset: dayOffsetOf(date),
      hour: Number(input.hourlyTimes[gustIndex].slice(11, 13)),
      value: maxGust,
    });
  }

  // Heat and rain: the worse of today and tomorrow.
  const todayIndex = Math.max(0, input.dailyTimes.indexOf(today));
  const days = [todayIndex, todayIndex + 1].filter((d) => d < input.dailyTimes.length);
  const hottest = days.reduce((a, b) => ((input.dailyMaxTemp[b] ?? 0) > (input.dailyMaxTemp[a] ?? 0) ? b : a), days[0]);
  const wettest = days.reduce((a, b) => ((input.dailyRainMm[b] ?? 0) > (input.dailyRainMm[a] ?? 0) ? b : a), days[0]);
  if (hottest !== undefined) {
    const d = hottest;
    const maxTemp = Math.round(input.dailyMaxTemp[d] ?? 0);
    if (maxTemp >= 38) {
      risks.push({
        type: 'heat',
        level: maxTemp >= 42 ? 'severe' : 'warning',
        date: input.dailyTimes[d],
        dayOffset: d - todayIndex,
        hour: null,
        value: maxTemp,
      });
    }
  }
  if (wettest !== undefined) {
    const d = wettest;
    const rainMm = Number((input.dailyRainMm[d] ?? 0).toFixed(1));
    const rainChance = Math.round(input.dailyRainChance[d] ?? 0);
    if (rainMm >= 20 || (rainMm >= 7.5 && rainChance >= 70)) {
      // The hour with the highest rain chance that day.
      let peakHour: number | null = null;
      let peakChance = -1;
      input.hourlyTimes.forEach((time, i) => {
        if (time.slice(0, 10) === input.dailyTimes[d] && time.slice(0, 13) >= input.nowLocalHour) {
          const chance = input.hourlyRainChance[i] ?? 0;
          if (chance > peakChance) {
            peakChance = chance;
            peakHour = Number(time.slice(11, 13));
          }
        }
      });
      risks.push({
        type: 'rain',
        level: rainMm >= 64.5 ? 'severe' : 'warning',
        date: input.dailyTimes[d],
        dayOffset: d - todayIndex,
        hour: peakHour,
        value: rainMm,
        rainChancePercent: rainChance,
      });
    }
  }

  const order: Record<FarmRiskType, number> = { lightning: 0, wind: 1, rain: 2, heat: 3 };
  return risks.sort((a, b) => order[a.type] - order[b.type]);
}

// ------------------------------------------------------------------ wording

function whenText(risk: Pick<RawRisk, 'dayOffset' | 'hour'>, lang: LanguageCode): string {
  const dayWord =
    lang === 'te'
      ? risk.dayOffset <= 0 ? 'ఈరోజు' : risk.dayOffset === 1 ? 'రేపు' : 'ఎల్లుండి'
      : lang === 'hi'
        ? risk.dayOffset <= 0 ? 'आज' : risk.dayOffset === 1 ? 'कल' : 'परसों'
        : risk.dayOffset <= 0 ? 'today' : risk.dayOffset === 1 ? 'tomorrow' : 'the day after tomorrow';
  if (risk.hour === null) return dayWord;
  const h = risk.hour;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  if (lang === 'te') {
    const part = h === 0 ? 'అర్ధరాత్రి' : h < 5 ? 'తెల్లవారుజామున' : h < 12 ? 'ఉదయం' : h < 16 ? 'మధ్యాహ్నం' : h < 19 ? 'సాయంత్రం' : 'రాత్రి';
    return `${dayWord} ${part} ${h12} గంటల సమయంలో`;
  }
  if (lang === 'hi') {
    const part = h === 0 ? 'आधी रात' : h < 5 ? 'तड़के' : h < 12 ? 'सुबह' : h < 16 ? 'दोपहर' : h < 19 ? 'शाम' : 'रात';
    return `${dayWord} ${part} ${h12} बजे के आसपास`;
  }
  return `${dayWord} around ${h12} ${h < 12 ? 'AM' : 'PM'}`;
}

export function describeFarmRisk(risk: RawRisk, lang: LanguageCode, location: string): FarmRisk {
  const when = whenText(risk, lang);
  const severe = risk.level === 'severe';
  let title = '';
  let message = '';

  if (risk.type === 'lightning') {
    if (lang === 'te') {
      title = severe ? '⚡ తీవ్ర పిడుగుల హెచ్చరిక' : '⚡ పిడుగుల హెచ్చరిక';
      message = `${location} లో ${when} ఉరుములు, పిడుగులు పడే అవకాశం ఉంది${severe ? ', వడగళ్ళు కూడా పడవచ్చు' : ''}. ఆ సమయంలో పొలంలో, చెట్ల కింద, బహిరంగ ప్రదేశాల్లో ఉండకండి. మోటార్ పంపులు, విద్యుత్ పరికరాలు ఆపేయండి. పశువులను షెడ్డులో కట్టండి.`;
    } else if (lang === 'hi') {
      title = severe ? '⚡ गंभीर बिजली गिरने की चेतावनी' : '⚡ बिजली गिरने की चेतावनी';
      message = `${location} में ${when} गरज के साथ बिजली गिरने की संभावना है${severe ? ', ओले भी पड़ सकते हैं' : ''}। उस समय खेत, पेड़ों के नीचे या खुले में न रहें। मोटर पंप और बिजली उपकरण बंद करें। पशुओं को शेड में रखें।`;
    } else {
      title = severe ? '⚡ Severe Lightning Alert' : '⚡ Lightning Alert';
      message = `Thunderstorms with lightning are likely in ${location} ${when}${severe ? ', possibly with hail' : ''}. Stay out of open fields and away from trees at that time. Switch off motor pumps and electrical equipment. Keep cattle in the shed.`;
    }
  } else if (risk.type === 'wind') {
    if (lang === 'te') {
      title = severe ? '🌬️ తీవ్ర గాలుల హెచ్చరిక' : '🌬️ బలమైన గాలుల హెచ్చరిక';
      message = `${location} లో ${when} గాలులు గంటకు ${risk.value} కి.మీ. వరకు వీచే అవకాశం ఉంది. అరటి, చెరకు, కూరగాయల మొక్కలకు కర్రల ఆసరా ఇవ్వండి. ఆ సమయంలో పురుగుమందు పిచికారీ చేయకండి. షేడ్ నెట్లు, పాలీహౌస్ షీట్లు గట్టిగా కట్టండి.`;
    } else if (lang === 'hi') {
      title = severe ? '🌬️ गंभीर तेज़ हवा की चेतावनी' : '🌬️ तेज़ हवा की चेतावनी';
      message = `${location} में ${when} हवा ${risk.value} किमी/घंटा तक चल सकती है। केला, गन्ना और सब्ज़ी के पौधों को सहारा दें। उस समय कीटनाशक का छिड़काव न करें। शेड नेट और पॉलीहाउस शीट कसकर बांधें।`;
    } else {
      title = severe ? '🌬️ Severe Wind Alert' : '🌬️ Strong Wind Alert';
      message = `Wind gusts up to ${risk.value} km/h are expected in ${location} ${when}. Stake banana, sugarcane and vegetable plants. Do not spray pesticides then. Tie down shade nets and polyhouse sheets.`;
    }
  } else if (risk.type === 'heat') {
    if (lang === 'te') {
      title = severe ? '☀️ తీవ్ర వడగాలుల హెచ్చరిక' : '☀️ అధిక ఎండ హెచ్చరిక';
      message = `${location} లో ${when} ఉష్ణోగ్రత ${risk.value}°C వరకు చేరుతుంది. ఉదయం 8 లోపు లేదా సాయంత్రం నీరు పెట్టండి, మొక్కల మొదళ్ళ దగ్గర గడ్డి లేదా మల్చింగ్ వేయండి. మధ్యాహ్నం 12 నుండి 3 వరకు పొలం పనులు చేయకండి. పశువులకు నీడ, తాగునీరు ఉంచండి.`;
    } else if (lang === 'hi') {
      title = severe ? '☀️ गंभीर लू की चेतावनी' : '☀️ तेज़ धूप की चेतावनी';
      message = `${location} में ${when} तापमान ${risk.value}°C तक पहुंचेगा। सुबह 8 बजे से पहले या शाम को सिंचाई करें, पौधों की जड़ों के पास मल्चिंग करें। दोपहर 12 से 3 बजे तक खेत का काम न करें। पशुओं को छांव और पानी दें।`;
    } else {
      title = severe ? '☀️ Severe Heat Wave Alert' : '☀️ High Heat Alert';
      message = `Temperatures up to ${risk.value}°C are expected in ${location} ${when}. Irrigate before 8 AM or in the evening and mulch around plants. Avoid field work from 12 to 3 PM. Give cattle shade and drinking water.`;
    }
  } else {
    const chance = risk.rainChancePercent ?? 0;
    if (lang === 'te') {
      title = severe ? '🌧️ అతి భారీ వర్ష హెచ్చరిక' : '🌧️ భారీ వర్ష హెచ్చరిక';
      message = `${location} లో ${when} భారీ వర్షం (${risk.value} మి.మీ., అవకాశం ${chance}%) పడే అవకాశం ఉంది. పొలంలో నీరు నిలవకుండా కాలువలు శుభ్రం చేయండి. ఎరువులు, పురుగుమందులు వేయడం వాయిదా వేయండి. కోసిన పంటను, ధాన్యాన్ని కప్పి ఉంచండి.`;
    } else if (lang === 'hi') {
      title = severe ? '🌧️ अति भारी बारिश की चेतावनी' : '🌧️ भारी बारिश की चेतावनी';
      message = `${location} में ${when} भारी बारिश (${risk.value} मिमी, संभावना ${chance}%) हो सकती है। खेत से पानी निकालने के लिए नालियां साफ करें। खाद और कीटनाशक डालना टाल दें। कटी फसल और अनाज को ढककर रखें।`;
    } else {
      title = severe ? '🌧️ Very Heavy Rain Alert' : '🌧️ Heavy Rain Alert';
      message = `Heavy rain (${risk.value} mm, ${chance}% chance) is expected in ${location} ${when}. Clear field drains so water does not stand. Postpone fertilizer and pesticide application. Cover harvested crops and grain.`;
    }
  }
  return { ...risk, title, message };
}

/** The 6 AM daily weather briefing for one farmer. */
export function buildDailyBriefing(params: {
  lang: LanguageCode;
  location: string;
  maxTempC: number;
  minTempC: number;
  rainChancePercent: number;
  windKmh: number;
  humidityPercent: number;
  environment: WeatherEnvironment;
  todayAdvice: string;
  risks: FarmRisk[];
}): { title: string; message: string } {
  const { lang, environment: env } = params;
  const extra: string[] = [];
  if (env.uvIndexMax >= 8) {
    extra.push(
      lang === 'te' ? 'ఎండ తీవ్రత (UV) ఎక్కువ: టోపీ పెట్టుకోండి, తరచూ నీరు తాగండి.'
      : lang === 'hi' ? 'धूप की तीव्रता (UV) अधिक है: टोपी पहनें, बार-बार पानी पिएं।'
      : 'UV is very high: wear a hat and drink water often.'
    );
  }
  if (env.aqi !== null && env.aqi > 150) {
    extra.push(
      lang === 'te' ? 'గాలి కాలుష్యం ఎక్కువగా ఉంది: పిచికారీ, పొలం పనుల సమయంలో మాస్క్ వాడండి.'
      : lang === 'hi' ? 'हवा प्रदूषित है: छिड़काव और खेत के काम में मास्क पहनें।'
      : 'Air quality is poor: wear a mask while spraying or working in the field.'
    );
  }
  const alerts = params.risks.map((risk) => risk.title.replace(/^\S+\s/, '')).join(', ');
  const aqiText = env.aqi === null ? '' : lang === 'te' ? `, గాలి నాణ్యత (AQI) ${env.aqi}` : lang === 'hi' ? `, वायु गुणवत्ता (AQI) ${env.aqi}` : `, air quality (AQI) ${env.aqi}`;

  if (lang === 'te') {
    return {
      title: `🌤️ ఈరోజు వాతావరణం: ${params.location}`,
      message: `ఈరోజు ${params.location} లో ఉష్ణోగ్రత ${params.maxTempC}°C / ${params.minTempC}°C, వర్షం అవకాశం ${params.rainChancePercent}%, గాలి గంటకు ${params.windKmh} కి.మీ., తేమ ${params.humidityPercent}%, UV ${env.uvIndexMax}${aqiText}. ${params.todayAdvice}${extra.length ? ` ${extra.join(' ')}` : ''}${alerts ? ` జాగ్రత్త: ${alerts}.` : ''}`,
    };
  }
  if (lang === 'hi') {
    return {
      title: `🌤️ आज का मौसम: ${params.location}`,
      message: `आज ${params.location} में तापमान ${params.maxTempC}°C / ${params.minTempC}°C, बारिश की संभावना ${params.rainChancePercent}%, हवा ${params.windKmh} किमी/घंटा, नमी ${params.humidityPercent}%, UV ${env.uvIndexMax}${aqiText}। ${params.todayAdvice}${extra.length ? ` ${extra.join(' ')}` : ''}${alerts ? ` सावधान: ${alerts}।` : ''}`,
    };
  }
  return {
    title: `🌤️ Today's weather: ${params.location}`,
    message: `Today in ${params.location}: ${params.maxTempC}°C / ${params.minTempC}°C, ${params.rainChancePercent}% rain chance, wind ${params.windKmh} km/h, humidity ${params.humidityPercent}%, UV ${env.uvIndexMax}${aqiText}. ${params.todayAdvice}${extra.length ? ` ${extra.join(' ')}` : ''}${alerts ? ` Watch out: ${alerts}.` : ''}`,
  };
}
