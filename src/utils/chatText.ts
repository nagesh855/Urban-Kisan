/** Words for the buyer <-> farmer chat screens. */
import type { DirectMessage, LanguageCode } from '../types';
import { BUYER_TYPE_LABELS } from './market';
import type { ChatPerson } from '../types';

export const CHAT_TEXT: Record<LanguageCode, Record<string, string>> = {
  te: {
    title: 'సందేశాలు',
    subtitleFarmer: 'కొనుగోలుదారులు, వ్యాపారులతో మీ సంభాషణలు.',
    subtitleBuyer: 'రైతులతో మీ సంభాషణలు.',
    emptyFarmer: 'కొనుగోలుదారులు సందేశం పంపినప్పుడు ఇక్కడ కనిపిస్తాయి. పంటల పేజీలో మీ పంట రకాలు, పరిమాణం నమోదు చేయండి.',
    emptyBuyer: 'డాష్‌బోర్డ్‌లో ఒక రైతును ఎంచుకుని సందేశం పంపండి.',
    openDashboard: 'రైతులను చూడండి',
    myCrops: 'నా పంటలు',
    online: 'ఆన్‌లైన్',
    offline: 'ఆఫ్‌లైన్',
    farmer: 'రైతు',
    placeholder: 'సందేశం టైప్ చేయండి…',
    send: 'పంపు',
    shareLocation: 'నా లొకేషన్ పంపు',
    sharing: 'లొకేషన్ తీసుకుంటోంది…',
    locationFallback: 'GPS అందలేదు. మీరు నమోదు చేసిన స్థలం పంపాం.',
    locationFailed: 'లొకేషన్ దొరకలేదు. ఫోన్‌లో లొకేషన్ ఆన్ చేసి మళ్ళీ ప్రయత్నించండి.',
    location: 'లొకేషన్',
    directions: 'దారి చూడు',
    call: 'ఆడియో కాల్',
    callCompleted: 'ఆడియో కాల్',
    callMissed: 'మిస్డ్ కాల్',
    callDeclined: 'కాల్ తిరస్కరించారు',
    callFailed: 'కాల్ కనెక్ట్ కాలేదు',
    you: 'మీరు',
    today: 'ఈరోజు',
    yesterday: 'నిన్న',
    startHint: 'మొదటి సందేశం పంపండి. పంట, పరిమాణం, ధర గురించి అడగండి.',
    error: 'ఏదో తప్పు జరిగింది. మళ్ళీ ప్రయత్నించండి.',
    notFound: 'ఈ సంభాషణ దొరకలేదు.',
    retry: 'మళ్ళీ ప్రయత్నించు',
  },
  hi: {
    title: 'संदेश',
    subtitleFarmer: 'खरीदारों और व्यापारियों से आपकी बातचीत।',
    subtitleBuyer: 'किसानों से आपकी बातचीत।',
    emptyFarmer: 'खरीदार संदेश भेजेंगे तो यहां दिखेंगे। फसल पेज पर अपनी फसल की किस्में और मात्रा भरें।',
    emptyBuyer: 'डैशबोर्ड पर किसी किसान को चुनकर संदेश भेजें।',
    openDashboard: 'किसान देखें',
    myCrops: 'मेरी फसलें',
    online: 'ऑनलाइन',
    offline: 'ऑफ़लाइन',
    farmer: 'किसान',
    placeholder: 'संदेश लिखें…',
    send: 'भेजें',
    shareLocation: 'मेरी लोकेशन भेजें',
    sharing: 'लोकेशन ली जा रही है…',
    locationFallback: 'GPS नहीं मिला। आपकी दर्ज की गई जगह भेजी गई।',
    locationFailed: 'लोकेशन नहीं मिली। फ़ोन में लोकेशन चालू करके फिर कोशिश करें।',
    location: 'लोकेशन',
    directions: 'रास्ता देखें',
    call: 'ऑडियो कॉल',
    callCompleted: 'ऑडियो कॉल',
    callMissed: 'मिस्ड कॉल',
    callDeclined: 'कॉल मना की गई',
    callFailed: 'कॉल नहीं जुड़ी',
    you: 'आप',
    today: 'आज',
    yesterday: 'कल',
    startHint: 'पहला संदेश भेजें। फसल, मात्रा और भाव के बारे में पूछें।',
    error: 'कुछ गलत हुआ। फिर कोशिश करें।',
    notFound: 'यह बातचीत नहीं मिली।',
    retry: 'फिर कोशिश करें',
  },
  en: {
    title: 'Messages',
    subtitleFarmer: 'Your chats with buyers and traders.',
    subtitleBuyer: 'Your chats with farmers.',
    emptyFarmer: 'Messages from buyers will appear here. Add your crop varieties and quantities on the Crops page.',
    emptyBuyer: 'Pick a farmer on your dashboard and send a message.',
    openDashboard: 'See farmers',
    myCrops: 'My crops',
    online: 'Online',
    offline: 'Offline',
    farmer: 'Farmer',
    placeholder: 'Type a message…',
    send: 'Send',
    shareLocation: 'Send my location',
    sharing: 'Getting location…',
    locationFallback: 'GPS was not available, so your registered place was sent.',
    locationFailed: 'Could not get your location. Turn on location and try again.',
    location: 'Location',
    directions: 'Directions',
    call: 'Audio call',
    callCompleted: 'Audio call',
    callMissed: 'Missed call',
    callDeclined: 'Call declined',
    callFailed: 'Call did not connect',
    you: 'You',
    today: 'Today',
    yesterday: 'Yesterday',
    startHint: 'Send the first message. Ask about the crop, quantity and price.',
    error: 'Something went wrong. Please try again.',
    notFound: 'This chat was not found.',
    retry: 'Try again',
  },
};

const LOCALES: Record<LanguageCode, string> = { te: 'te-IN', hi: 'hi-IN', en: 'en-IN' };

/** Name to show for the other person: business name for buyers. */
export function personTitle(person: ChatPerson | undefined): string {
  if (!person) return '';
  return person.role === 'buyer' && person.businessName ? person.businessName : person.name;
}

/** Second line under the name: buyer type or "Farmer", and the place. */
export function personSubtitle(person: ChatPerson | undefined, language: LanguageCode): string {
  if (!person) return '';
  const text = CHAT_TEXT[language] || CHAT_TEXT.en;
  const kind = person.role === 'buyer' ? BUYER_TYPE_LABELS[language][person.buyerType || 'buyer'] : text.farmer;
  const extra = person.role === 'buyer' && person.businessName && person.businessName !== person.name ? ` · ${person.name}` : '';
  return [kind + extra, person.location].filter(Boolean).join(' · ');
}

export function callLabel(message: DirectMessage, language: LanguageCode): string {
  const text = CHAT_TEXT[language] || CHAT_TEXT.en;
  switch (message.callStatus) {
    case 'missed':
      return text.callMissed;
    case 'declined':
      return text.callDeclined;
    case 'failed':
      return text.callFailed;
    default:
      return text.callCompleted;
  }
}

/** One-line preview of a message for the chat list. */
export function messagePreview(message: DirectMessage | undefined, language: LanguageCode): string {
  if (!message) return '';
  const text = CHAT_TEXT[language] || CHAT_TEXT.en;
  if (message.kind === 'location') return `📍 ${message.text || text.location}`;
  if (message.kind === 'call') return `📞 ${callLabel(message, language)}`;
  return message.text || '';
}

export function formatClock(iso: string, language: LanguageCode): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString(LOCALES[language], { hour: 'numeric', minute: '2-digit' });
}

/** Time for today, "Yesterday", or a short date. */
export function formatListTime(iso: string, language: LanguageCode): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const text = CHAT_TEXT[language] || CHAT_TEXT.en;
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  if (date >= startOfToday) return formatClock(iso, language);
  if (date.getTime() >= startOfToday.getTime() - 86_400_000) return text.yesterday;
  return date.toLocaleDateString(LOCALES[language], { day: 'numeric', month: 'short' });
}

/** Heading above a day's messages. */
export function formatDayHeading(iso: string, language: LanguageCode): string {
  const date = new Date(iso);
  const text = CHAT_TEXT[language] || CHAT_TEXT.en;
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  if (date >= startOfToday) return text.today;
  if (date.getTime() >= startOfToday.getTime() - 86_400_000) return text.yesterday;
  return date.toLocaleDateString(LOCALES[language], { day: 'numeric', month: 'long', year: 'numeric' });
}
