/**
 * Kisan's own command reader: clear app commands are carried out at once, in every
 * voice mode (Gemini Live, backup AI, phone AI offline), without waiting for the AI.
 *
 *   "డాష్‌బోర్డ్‌కి వెళ్ళు", "dashboard ki vellu", "open weather", "मौसम खोलो"  -> open that page
 *   "లాగౌట్", "logout cheyyi", "sign out"                              -> log out
 *   "వెనక్కి వెళ్ళు", "go back"                                         -> previous page
 *   "కిందకి జరుపు", "scroll down", "పైకి"                                -> scroll
 *   "కెమెరా తెరువు", "ఫోటో తీయి", "కెమెరా మూసివేయి"                        -> camera
 *   "Save బటన్ నొక్కు", "press Save", "click Chat"                      -> press that button
 *
 * Each command becomes the same tool call Gemini would make (see runTool in
 * VoiceAssistantContext), so both paths behave the same.
 */
import type { LanguageCode } from '../types';

export interface ParsedCommand {
  tool: string;
  args: Record<string, unknown>;
}

/** Page names Kisan understands, longest phrases first within each page. */
const PAGE_WORDS: Array<[page: string, words: string[]]> = [
  ['my_crops', ['my crops', 'my crop', 'naa pantalu', 'na pantalu', 'naa panta', 'నా పంటలు', 'నా పంట', 'मेरी फसलें', 'मेरी फसल']],
  ['sowing_advice', ['best time to sow', 'sowing advice', 'sowing', 'sow', 'vittanam', 'vithanam', 'vittanalu', 'విత్తనం', 'విత్తనాలు', 'విత్తు', 'నాట్లు', 'बुवाई', 'बुआई']],
  ['sell_profit', ['sell profit', 'sell', 'selling', 'profit', 'ammakam', 'ammu', 'labham', 'అమ్మకం', 'అమ్ము', 'లాభం', 'बेचना', 'बिक्री', 'मुनाफा', 'मुनाफ़ा']],
  ['market_prices', ['market prices', 'market price', 'mandi', 'market', 'prices', 'price', 'rates', 'dharalu', 'dharala', 'ధరలు', 'ధర', 'మార్కెట్', 'रेट', 'भाव', 'कीमत', 'दाम', 'मंडी', 'बाज़ार', 'बाजार']],
  ['camera_scan', ['plant scan', 'leaf scan', 'scan', 'skan', 'స్కాన్', 'स्कैन']],
  ['weather', ['weather', 'vatavaranam', 'vaatavaranam', 'వాతావరణం', 'వెదర్', 'मौसम']],
  ['notifications', ['notifications', 'notification', 'alerts', 'నోటిఫికేషన్లు', 'నోటిఫికేషన్స్', 'నోటిఫికేషన్', 'అలర్ట్స్', 'సూచనలు', 'सूचनाएं', 'सूचना', 'नोटिफिकेशन']],
  ['messages', ['messages', 'message', 'chats', 'chat', 'sandeshalu', 'సందేశాలు', 'సందేశం', 'మెసేజెస్', 'మెసేజ్', 'చాట్', 'संदेश', 'मैसेज', 'चैट']],
  ['offline_ai', ['offline ai', 'phone ai', 'ఆఫ్‌లైన్', 'ఆఫ్లైన్', 'ऑफलाइन']],
  ['crops', ['crop guide', 'pantala guide', 'panta guide', 'పంటల గైడ్', 'పంట గైడ్', 'పంటల సమాచారం', 'फसल गाइड', 'guide', 'గైడ్', 'crops', 'crop', 'pantalu', 'panta', 'పంటలు', 'పంట', 'फसलें', 'फसल']],
  ['dashboard', ['dashboard', 'dash board', 'dashbord', 'డాష్‌బోర్డ్', 'డాష్ బోర్డ్', 'డాష్బోర్డ్', 'డ్యాష్‌బోర్డ్', 'డ్యాష్ బోర్డ్', 'डैशबोर्ड']],
  ['home', ['home page', 'homepage', 'home', 'హోమ్', 'హోం', 'होम']],
  ['register', ['register', 'registration', 'sign up', 'signup', 'రిజిస్టర్', 'రిజిస్ట్రేషన్', 'నమోదు', 'रजिस्टर', 'पंजीकरण']],
  ['login', ['login', 'log in', 'sign in', 'లాగిన్', 'లాగ్ ఇన్', 'लॉगिन', 'लॉग इन']],
];

/** Words that mean "open / go to / show". */
const OPEN_WORDS = [
  'open', 'opan', 'go to', 'goto', 'go', 'take me', 'show', 'display', 'navigate',
  'vellu', 'vellandi', 'velli', 'vellu', 'vel', 'veluu', 'po', 'poo', 'teruvu', 'teravu', 'terichi', 'tericheyi',
  'chupinchu', 'choopinchu', 'chupinchandi', 'chupi', 'chupu', 'kholo', 'kholiye', 'khol', 'jao', 'jaiye', 'chalo', 'dikhao', 'dikhaiye', 'le chalo',
  'వెళ్ళు', 'వెళ్లు', 'వెళ్ళండి', 'వెళ్లండి', 'వెళ్ళి', 'వెళ్లి', 'వెళ్', 'పో', 'పోవు', 'తెరువు', 'తెరవు', 'తెరిచి', 'తెరవండి', 'ఓపెన్', 'చూపించు', 'చూపించండి', 'చూపు', 'చూపి',
  'खोलो', 'खोलिए', 'खोल', 'जाओ', 'जाइए', 'चलो', 'दिखाओ', 'दिखाइए', 'ले चलो', 'ओपन',
];

const LOGOUT_WORDS = ['logout', 'log out', 'log-out', 'sign out', 'signout', 'లాగౌట్', 'లాగ్ అవుట్', 'లాగ్అవుట్', 'లాగ్ ఔట్', 'लॉगआउट', 'लॉग आउट', 'साइन आउट'];
const BACK_WORDS = ['go back', 'back', 'previous page', 'venakki', 'venukki', 'వెనక్కి', 'వెనుకకు', 'వెనక్కు', 'ముందు పేజీ', 'वापस', 'पीछे'];
const SCROLL_DOWN = ['scroll down', 'down', 'kindaki', 'kindiki', 'kinda', 'కిందకి', 'కిందికి', 'కిందకు', 'క్రిందకు', 'नीचे'];
const SCROLL_UP = ['scroll up', 'up', 'paiki', 'paina', 'పైకి', 'పైన', 'ऊपर'];
const SCROLL_TOP = ['top', 'modatiki', 'మొదటికి', 'పైకంటా', 'सबसे ऊपर'];
const SCROLL_BOTTOM = ['bottom', 'chivariki', 'చివరికి', 'చివరకు', 'सबसे नीचे'];
const SCROLL_HINT = ['scroll', 'jarupu', 'jarugu', 'జరుపు', 'జరుగు', 'స్క్రోల్', 'स्क्रॉल', 'vellu', 'వెళ్ళు', 'వెళ్లు', 'jao', 'जाओ', 'chudu', 'చూడు'];
const PRESS_WORDS = ['press', 'click', 'tap', 'nokku', 'nokkandi', 'nokkey', 'నొక్కు', 'నొక్కండి', 'నొక్కి', 'క్లిక్', 'प्रेस', 'दबाओ', 'दबाइए', 'क्लिक'];
const BUTTON_WORDS = ['button', 'బటన్', 'बटन', 'cheyyi', 'cheyi', 'cheyu', 'చేయి', 'చెయ్యి', 'చేయండి', 'karo', 'करो', 'కి', 'ki', 'meeda', 'మీద', 'पर'];
const CAMERA_WORDS = ['camera', 'kemera', 'కెమెరా', 'कैमरा'];
const PHOTO_WORDS = ['photo', 'foto', 'picture', 'ఫోటో', 'ఫొటో', 'फोटो', 'फ़ोटो', 'तस्वीर'];
const TAKE_WORDS = ['teeyi', 'tiyyi', 'tiyi', 'teeyu', 'take', 'capture', 'theeyi', 'తీయి', 'తీయండి', 'తియ్యి', 'తీసి', 'लो', 'लीजिए', 'खींचो'];
const CLOSE_WORDS = ['close', 'stop', 'off', 'band', 'moosi', 'musi', 'మూసి', 'మూసివేయి', 'మూయి', 'ఆపు', 'ఆఫ్', 'बंद'];
const CAMERA_OPEN_WORDS = ['open', 'on', 'start', 'teruvu', 'teravu', 'తెరువు', 'తెరవు', 'ఓపెన్', 'ఆన్', 'खोलो', 'चालू', 'ऑन'];

/** Lower case, punctuation as spaces, Telugu case endings split off ("డాష్‌బోర్డ్‌కి" -> "డాష్‌బోర్డ్ కి"). */
export function normalizeCommand(text: string): string {
  return ` ${text
    .toLowerCase()
    .replace(/[\u200c\u200d]/g, '')
    .replace(/[.,!?।|"'“”‘’:;()\-]/g, ' ')
    // Telugu postpositions glued to the word: కి / కు / లో / ని / ను.
    .replace(/([\u0C00-\u0C7F]{2,})(కి|కు|లో|ని|ను|పై)(?=\s|$)/g, '$1 $2')
    // Romanized: "dashboardki", "weatherpage" etc.
    .replace(/\b([a-z]{3,}?)(ki|ku|lo|ni|ku)\b/g, (match, word: string, suffix: string) =>
      ['loki', 'tiki', 'paki'].includes(match) ? match : `${word} ${suffix}`
    )
    .replace(/\s+/g, ' ')
    .trim()} `;
}

/** Same as normalizeCommand but without the zero-width joiners removed from the phrase list. */
const norm = (word: string) => normalizeCommand(word).trim();

const has = (text: string, words: string[]) => words.some((word) => text.includes(` ${norm(word)} `));
const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

/** The page named in the text (longest matching phrase wins), or null. */
function findPage(text: string): string | null {
  let best: { page: string; length: number } | null = null;
  for (const [page, words] of PAGE_WORDS) {
    for (const word of words) {
      const phrase = norm(word);
      if (text.includes(` ${phrase} `) && (!best || phrase.length > best.length)) best = { page, length: phrase.length };
    }
  }
  return best?.page ?? null;
}

/** "Save బటన్ నొక్కు" -> "save" (from the text as spoken, not split into case endings). */
function buttonLabel(raw: string): string {
  const drop = new Set([...PRESS_WORDS, ...BUTTON_WORDS, 'the', 'on'].map((w) => w.toLowerCase()));
  return raw
    .toLowerCase()
    .replace(/[\u200c\u200d]/g, '')
    .replace(/[.,!?।|"'“”‘’:;()]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !drop.has(w))
    .join(' ')
    .trim();
}

/**
 * The app command in what the farmer said, or null for a normal question.
 * Only short, clear commands count, so questions such as
 * "dashboard lo weather enduku raledu?" still go to the AI.
 */
export function parseVoiceCommand(raw: string): ParsedCommand | null {
  const text = normalizeCommand(raw);
  const words = wordCount(text);
  if (!words || words > 9) return null;

  // Log out
  if (has(text, LOGOUT_WORDS) && words <= 6) return { tool: 'logout', args: {} };

  // Camera
  if (has(text, PHOTO_WORDS) && has(text, TAKE_WORDS) && words <= 6) return { tool: 'take_photo', args: {} };
  if (has(text, CAMERA_WORDS) && words <= 6) {
    if (has(text, CLOSE_WORDS)) return { tool: 'close_camera', args: {} };
    if (has(text, CAMERA_OPEN_WORDS) || words <= 2) return { tool: 'open_camera', args: {} };
  }

  // Scroll
  if (words <= 5) {
    const scrollAsked = has(text, SCROLL_HINT) || words <= 2;
    if (scrollAsked && has(text, SCROLL_BOTTOM)) return { tool: 'scroll_page', args: { direction: 'bottom' } };
    if (scrollAsked && has(text, SCROLL_TOP)) return { tool: 'scroll_page', args: { direction: 'top' } };
    if (scrollAsked && has(text, SCROLL_DOWN) && !findPage(text)) return { tool: 'scroll_page', args: { direction: 'down' } };
    if (scrollAsked && has(text, SCROLL_UP) && !findPage(text)) return { tool: 'scroll_page', args: { direction: 'up' } };
  }

  // Back
  if (has(text, BACK_WORDS) && words <= 5 && !findPage(text)) return { tool: 'go_back', args: {} };

  // Press a button by its label
  if (has(text, PRESS_WORDS) && words <= 7) {
    const label = buttonLabel(raw);
    if (label) return { tool: 'press_button', args: { label } };
  }

  // Open a page: a page name and an "open / go" word ("weather open cheyyi"),
  // or just the page name said alone ("డాష్‌బోర్డ్", "dashboard page").
  const page = findPage(text);
  if (page) {
    const pageOnly = words <= 2 || (words <= 3 && has(text, ['page', 'పేజీ', 'పేజ్', 'पेज', 'screen']));
    if (has(text, OPEN_WORDS) || pageOnly) return { tool: 'open_page', args: { page } };
  }

  return null;
}

const PAGE_NAMES: Record<string, Record<LanguageCode, string>> = {
  home: { te: 'హోమ్ పేజీ', hi: 'होम पेज', en: 'the home page' },
  dashboard: { te: 'డాష్‌బోర్డ్', hi: 'डैशबोर्ड', en: 'the dashboard' },
  camera_scan: { te: 'స్కాన్ పేజీ', hi: 'स्कैन पेज', en: 'the plant scan page' },
  weather: { te: 'వాతావరణం పేజీ', hi: 'मौसम पेज', en: 'the weather page' },
  market_prices: { te: 'మార్కెట్ ధరల పేజీ', hi: 'मंडी भाव पेज', en: 'market prices' },
  sell_profit: { te: 'అమ్మకం, లాభం పేజీ', hi: 'बिक्री और मुनाफा पेज', en: 'the sell and profit page' },
  crops: { te: 'పంటల గైడ్', hi: 'फसल गाइड', en: 'the crop guide' },
  my_crops: { te: 'నా పంటలు', hi: 'मेरी फसलें', en: 'my crops' },
  sowing_advice: { te: 'విత్తన సలహా పేజీ', hi: 'बुवाई सलाह पेज', en: 'sowing advice' },
  notifications: { te: 'నోటిఫికేషన్లు', hi: 'सूचनाएं', en: 'notifications' },
  messages: { te: 'సందేశాలు', hi: 'संदेश', en: 'messages' },
  ask_ai: { te: 'AI పేజీ', hi: 'AI पेज', en: 'the AI page' },
  offline_ai: { te: 'ఫోన్ AI పేజీ', hi: 'फ़ोन AI पेज', en: 'the phone AI page' },
  login: { te: 'లాగిన్ పేజీ', hi: 'लॉगिन पेज', en: 'the login page' },
  register: { te: 'నమోదు పేజీ', hi: 'पंजीकरण पेज', en: 'the register page' },
};

/** What Kisan says after carrying out a command itself (backup / offline voice). */
export function commandReply(command: ParsedCommand, result: Record<string, unknown>, language: LanguageCode): string {
  const ok = result.ok !== false;
  const say = (te: string, hi: string, en: string) => (language === 'te' ? te : language === 'hi' ? hi : en);
  if (!ok) {
    if (result.error === 'login_required') return say('ముందు లాగిన్ అవ్వండి. లాగిన్ పేజీ తెరిచాను.', 'पहले लॉगिन करें। लॉगिन पेज खोल दिया है।', 'Please log in first. I opened the login page.');
    if (command.tool === 'press_button') return say('ఆ బటన్ ఈ పేజీలో కనిపించలేదు.', 'वह बटन इस पेज पर नहीं मिला।', 'I could not find that button on this page.');
    return say('అది చేయలేకపోయాను. మళ్ళీ చెప్పండి.', 'वह नहीं कर पाया। फिर से बोलिए।', 'I could not do that. Please say it again.');
  }
  switch (command.tool) {
    case 'open_page': {
      const name = PAGE_NAMES[String(command.args.page)]?.[language] ?? '';
      return say(`${name} తెరిచాను.`, `${name} खोल दिया।`, `Opened ${name}.`);
    }
    case 'logout':
      return say('లాగౌట్ చేశాను.', 'लॉगआउट कर दिया।', 'You are logged out.');
    case 'go_back':
      return say('వెనక్కి వెళ్ళాను.', 'पीछे चला गया।', 'Went back.');
    case 'scroll_page':
      return say('సరే.', 'ठीक है।', 'Okay.');
    case 'open_camera':
      return say('కెమెరా తెరిచాను. మొక్క వైపు చూపించి "ఫోటో తీయి" అనండి.', 'कैमरा खोल दिया। पौधे की ओर करके "फोटो लो" बोलिए।', 'Camera is open. Point it at the plant and say "take photo".');
    case 'close_camera':
      return say('కెమెరా మూసివేశాను.', 'कैमरा बंद कर दिया।', 'Camera closed.');
    case 'take_photo':
      return typeof result.summary === 'string' && result.summary
        ? String(result.summary)
        : say('ఫోటో తీశాను. ఫలితం స్క్రీన్‌పై ఉంది.', 'फोटो ले ली। नतीजा स्क्रीन पर है।', 'Photo taken. The result is on the screen.');
    case 'press_button':
      return say(`${String(result.pressed || '')} నొక్కాను.`, `${String(result.pressed || '')} दबा दिया।`, `Pressed ${String(result.pressed || '')}.`);
    default:
      return say('సరే, చేశాను.', 'ठीक है, कर दिया।', 'Done.');
  }
}
