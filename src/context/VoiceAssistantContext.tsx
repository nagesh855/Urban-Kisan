/**
 * Kisan - the app-wide hands-free voice assistant.
 *
 * One provider for the whole app, so the conversation keeps going while Kisan opens
 * pages for the farmer. It owns:
 *  - the single Gemini Live session over the existing /api/live WebSocket
 *    (one microphone stream, PCM in/out, decodeAndQueuePcm playback queue);
 *  - the idle "Kisan" wake-word check (local browser speech recognition so wake
 *    detection does not consume Gemini REST quota);
 *  - the app-control tools Gemini can call: open a page, open the camera, take a photo,
 *    press a button, read the weather and the time;
 *  - the floating avatar, shown on every page.
 *
 * Start: say "Kisan" (కిసాన్). Kisan replies
 * "చెప్పండి రైతు గారు, నేను వింటున్నాను." and the conversation continues in Telugu.
 * End: say "సరే ఉంటాను", "బై", "ధన్యవాదములు", "thank you" or "కిసాన్ ఆపు", or press
 * "End Conversation"; Kisan then listens only for its name again.
 * No click is needed to wake it: the microphone is read with MediaStreamTrackProcessor
 * (Chrome/Edge), which browsers do not pause before the first tap (see voice/micReader.ts).
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { isNativeApp } from '../native/platform';
import { apiSocketUrl } from '../offline/apiBridge';
import { TurnVoiceSession, OFFLINE_NOTICE, NO_INTERNET } from '../offline/offlineVoice';
import { cloudTurnEngine, phoneTurnEngine, type TurnVoiceEngine } from '../voice/turnEngines';

/** Gemini Live must connect within this time, or Kisan uses the backup AI. */
const LIVE_CONNECT_TIMEOUT_MS = 5000;
/** Gemini Live must start answering within this time after the farmer stops speaking. */
const LIVE_REPLY_TIMEOUT_MS = 8000;
import { shouldUsePhoneAi } from '../offline/offlineAi';
import { speakable } from '../utils/speakable';
import {
  ensureNativeSpeechPermission,
  nativeSpeak,
  nativeStopSpeaking,
  startNativeWakeListener,
} from '../native/nativeSpeech';
import UrbanFarmingAssistant from '../components/UrbanFarmingAssistant';
import { KisanCallScreen } from '../components/KisanCallScreen';
import { useAuth } from './AuthContext';
import { useLanguage } from './LanguageContext';
import type { LanguageCode } from '../types';
import { waitForCameraController } from '../voice/cameraBridge';
import { fillScreenField, listScreenButtons, listScreenFields, pressScreenButton, scrollPage } from '../voice/screenControl';
import { commandReply, parseVoiceCommand, type ParsedCommand } from '../voice/voiceCommands';
import { startMicReader, type MicReader } from '../voice/micReader';

export type VoiceState = 'idle' | 'listening' | 'processing' | 'speaking' | 'error';

export interface VoiceMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  language: LanguageCode;
}

interface LiveSocketMessage {
  type:
    | 'ready'
    | 'audio'
    | 'input_text'
    | 'output_text'
    | 'barge_in'
    | 'turn_complete'
    | 'tool_call'
    | 'tool_cancel'
    | 'closed'
    | 'error';
  text?: string;
  audioBase64?: string;
  mimeType?: string;
  message?: string;
  calls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
}

export type WakeStatus = 'starting' | 'waiting' | 'paused' | 'denied' | 'off';

interface VoiceAssistantValue {
  voiceState: VoiceState;
  active: boolean;
  messages: VoiceMessage[];
  error: string;
  liveStatus: string;
  permissionStatus: string;
  currentLanguage: LanguageCode;
  wakeStatus: WakeStatus;
  wakeHeard: string;
  needsTap: boolean;
  /** Start a conversation now (button / avatar tap). */
  sendText: (text: string) => void;
  /** End the conversation and go back to listening for "Kisan". */
  endConversation: () => void;
  /** Big "tap to talk" button: start talking now (no wake word needed; works offline). */
  startTalking: () => void;
  /** Opens the full-screen call (the "AI అడగండి" button); starts talking if needed. */
  openCall: () => void;
}

const VoiceAssistantContext = createContext<VoiceAssistantValue | undefined>(undefined);

const WELCOME_SESSION_KEY = 'urbankisan:kisan-welcome-played';
/** Kisan's welcome, in the language the farmer chose. */
const WELCOME_TEXT: Record<LanguageCode, string> = {
  te: 'స్వాగతం రైతు గారు! నేను కిసాన్. ఏదైనా అడగాలంటే “హే కిసాన్” అని పిలవండి.',
  hi: 'स्वागत है किसान जी! मैं किसान हूँ। कुछ भी पूछना हो तो “हे किसान” बोलिए।',
  en: 'Welcome, farmer! I am Kisan. To ask anything, just say “Hey Kisan”.',
};
let welcomePlayedInModule = false;

// ---------------------------------------------------------------- helpers

const detectLanguage = (text: string): LanguageCode => {
  if (/[ఀ-౿]/u.test(text)) return 'te';
  if (/[஀-௿]/u.test(text)) return 'en';
  if (/[ಕ-೯]/u.test(text)) return 'en';
  if (/[ഀ-ൿ]/u.test(text)) return 'en';
  if (/[ऀ-ॿ]/u.test(text)) return 'hi';
  return 'en';
};

const localeOf = (lang: LanguageCode) => (lang === 'te' ? 'te-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN');

const detectAppLanguageSwitch = (text: string): LanguageCode | null => {
  const flat = compact(text);
  if (
    flat.includes('తెలుగులోమార్చు') ||
    flat.includes('తెలుగుచేయి') ||
    flat.includes('telugulomarachu') ||
    flat.includes('telugulomarchu') ||
    flat.includes('telugutotelugu') ||
    (flat.includes('telugu') && /(switch|change|set|language|marchu|marachu)/u.test(flat))
  ) return 'te';
  if (
    flat.includes('హిందీలోమార్చు') ||
    flat.includes('హిందిచేయి') ||
    flat.includes('hindilomarachu') ||
    flat.includes('hindilomarchu') ||
    (flat.includes('hindi') && /(switch|change|set|language|marchu|marachu)/u.test(flat))
  ) return 'hi';
  if (
    flat.includes('ఇంగ్లిష్లోమార్చు') ||
    flat.includes('englishlomarchu') ||
    flat.includes('englishlochang') ||
    flat.includes('englishtelugu') ||
    (flat.includes('english') && /(switch|change|set|language|marchu|marachu)/u.test(flat))
  ) return 'en';
  return null;
};

// "కిసాన్ ఆపు" ends the conversation. Compared with spaces/punctuation removed,
// because live transcription arrives in pieces.
const STOP_PHRASES = [
  'కిసాన్ఆపు', 'కిసాన్ఆపండి', 'కిసాన్ఆపేయి', 'కిసన్ఆపు', 'కిసన్ఆపండి', 'కిసానుఆపు',
  'kisanaapu', 'kisanapu', 'kisaanaapu', 'kisaanapu', 'kisanaapandi', 'kisanapandi', 'kisanstop',
];
const compact = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}]/gu, '');
const isStopPhrase = (text: string) => {
  const flat = compact(text);
  return STOP_PHRASES.some((phrase) => flat.includes(phrase));
};

// Goodbye words also end the conversation, but only when the farmer's sentence ENDS with
// one ("సరే ఉంటాను", "థాంక్యూ", "బై"), so "నేను అక్కడ ఉంటాను, ఎరువు ఎప్పుడు వేయాలి?" does not.
const GOODBYE_PHRASES = [
  'ఉంటాను', 'ఉంటానండి', 'ఉంటా', 'వెళ్తాను', 'వెళ్ళొస్తాను', 'వెళ్లొస్తాను',
  'బై', 'బాయ్', 'బైబై',
  'ధన్యవాదములు', 'ధన్యవాదాలు', 'ధన్యవాదం', 'థాంక్యూ', 'థాంక్యు', 'థ్యాంక్యూ', 'థ్యాంక్యు', 'థాంక్స్', 'థ్యాంక్స్',
  'untanu', 'untaanu', 'untaa', 'bye', 'byebye', 'goodbye',
  'thankyou', 'thanku', 'thanks', 'dhanyavadamulu', 'dhanyavaadamulu', 'dhanyavadalu', 'dhanyavaadaalu',
  'धन्यवाद', 'बाय', 'थैंक्यू',
];
// Polite endings / the name after the goodbye word: "థాంక్యూ కిసాన్", "ఉంటానండి సార్".
const TRAILING_WORDS = /(అండి|అండీ|గారు|సార్|సోమచ్|వెరీమచ్|కిసాన్|కిసన్|andi|garu|sir|somuch|verymuch|kisaan|kisan|किसान|जी)+$/u;
const isGoodbye = (text: string) => {
  const flat = compact(text);
  const core = flat.replace(TRAILING_WORDS, '') || flat;
  return GOODBYE_PHRASES.some((phrase) => core.endsWith(phrase) || flat.endsWith(phrase));
};
// Wait this long after a goodbye word: if the farmer keeps talking, the conversation continues.
const GOODBYE_CONFIRM_MS = 1200;

// Sent as the first turn when the farmer only called the name. The requested language
// makes Kisan acknowledge in the same language.
const wakeAcknowledgementTurn = (wakeText: string) => {
  const language = detectLanguage(wakeText);
  if (language === 'hi') return 'किसान';
  if (language === 'en') return 'Kisan';
  return 'కిసాన్';
};
export const ACKNOWLEDGEMENT = 'చెప్పండి రైతు గారు, నేను వింటున్నాను.';

// After a conversation ends, wait this long before listening for "Kisan" again, and
// ignore wake detections that come in within it (no duplicate activation).
const WAKE_COOLDOWN_MS = 2500;
/** A "Hey Kisan" session (no call screen) ends after this long with nothing said. */
const BACKGROUND_IDLE_MS = 30000;

const TE_ERRORS = {
  micDenied: 'మైక్రోఫోన్ అనుమతి ఇవ్వలేదు. ఈ సైట్‌కు మైక్ అనుమతి ఇచ్చి, మళ్ళీ "కిసాన్" అని పిలవండి.',
  micFailed: 'మైక్రోఫోన్ ప్రారంభం కాలేదు. మైక్ సరిగా కనెక్ట్ అయిందో చూసి మళ్ళీ ప్రయత్నించండి.',
  noSupport: 'ఈ బ్రౌజర్‌లో వాయిస్ సహాయకుడు పని చేయదు. Chrome లేదా Edge వాడండి.',
  connect: 'కిసాన్ వాయిస్ సేవకు కనెక్ట్ కాలేదు. ఇంటర్నెట్ చూసి, మళ్ళీ "కిసాన్" అని పిలవండి.',
  disconnected: 'కిసాన్ కనెక్షన్ తెగిపోయింది. మళ్ళీ "కిసాన్" అని పిలవండి లేదా బటన్ నొక్కండి.',
};

// Wake detector: utterance length limits (ms).
const WAKE_MIN_SPEECH_MS = 250;
const WAKE_MAX_SPEECH_MS = 6000;
const WAKE_END_SILENCE_MS = 600;

/** Frontend guard: activate only for the exact wake name, never for other speech. */
const isExactKisanWakeText = (text: string) => {
  const normalized = text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return ['kisan', 'కిసాన్', 'किसान'].includes(normalized);
};

const isKisanGreetingWakeText = (text: string) => {
  const normalized = compact(text);
  return [
    'hikisan',
    'hellokisan',
    'goodmorningkisan',
    'goodeveningkisan',
    'గుడ్మార్నింగ్కిసాన్',
    'హాయ్కిసాన్',
    'namastekisan',
    'నమస్కారంకిసాన్',
  ].includes(normalized);
};

const isGreetingText = (text: string) =>
  ['hi', 'hello', 'hey', 'namaste', 'నమస్కారం', 'నమస్తే', 'नमस्ते'].includes(compact(text));

/** 16 kHz mono float samples -> base64 WAV (for the wake check). */
const encodeWavBase64 = (chunks: Float32Array[], sampleRate: number) => {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const buffer = new ArrayBuffer(44 + total * 2);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + total * 2, true);
  writeText(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, total * 2, true);
  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i += 1) {
      const sample = Math.max(-1, Math.min(1, chunk[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

// Pages Kisan can open (names match the open_page tool declared in server.ts).
const PAGES: Record<string, { path: string; farmerOnly: boolean }> = {
  home: { path: '/', farmerOnly: false },
  dashboard: { path: '/dashboard', farmerOnly: true },
  camera_scan: { path: '/scan', farmerOnly: true },
  weather: { path: '/weather', farmerOnly: true },
  market_prices: { path: '/prices', farmerOnly: true },
  sell_profit: { path: '/sell-profit', farmerOnly: true },
  crops: { path: '/crops', farmerOnly: true },
  sowing_advice: { path: '/sow', farmerOnly: true },
  notifications: { path: '/notifications', farmerOnly: true },
  my_crops: { path: '/crops?tab=my-crops', farmerOnly: true },
  messages: { path: '/messages', farmerOnly: true },
  offline_ai: { path: '/offline-ai', farmerOnly: false },
  ask_ai: { path: '/ask-ai', farmerOnly: false },
  login: { path: '/login', farmerOnly: false },
  register: { path: '/register', farmerOnly: false },
};

// ---------------------------------------------------------------- provider

export function VoiceAssistantProvider({ children }: { children: ReactNode }) {
  const { language, t } = useLanguage();
  const { isAuthenticated, user, authFetch, syncLanguagePreference, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const isAdmin = user?.role === 'admin';
  const isBuyer = user?.role === 'buyer';
  const isFarmer = isAuthenticated && !!user && !isAdmin && !isBuyer;
  // The assistant is for farmers and visitors; admins and buyers do not get it (its
  // tools use the farmer API).
  // It also pauses during an in-app audio call with a buyer (CommsContext), so the
  // wake word does not take the microphone.
  const [inPhoneCall, setInPhoneCall] = useState(false);
  useEffect(() => {
    const onCall = (event: Event) => setInPhoneCall(Boolean((event as CustomEvent<{ active: boolean }>).detail?.active));
    window.addEventListener('urbankisan:phone-call', onCall);
    return () => window.removeEventListener('urbankisan:phone-call', onCall);
  }, []);
  const enabled = !isAdmin && !isBuyer && !inPhoneCall;

  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [messages, setMessages] = useState<VoiceMessage[]>([]);
  const [error, setError] = useState('');
  const [currentLanguage, setCurrentLanguage] = useState<LanguageCode>(language);
  const [permissionStatus, setPermissionStatus] = useState('Checking microphone permission');
  const [liveStatus, setLiveStatus] = useState('Wake word standby');
  const [active, setActive] = useState(false);
  // The full-screen call opens only from the "AI అడగండి" button. "Hey Kisan" keeps the
  // farmer on the current screen so commands (open camera, take photo...) stay visible.
  const [callScreen, setCallScreen] = useState(false);
  const [wakeStatus, setWakeStatus] = useState<WakeStatus>('starting');
  const [wakeHeard, setWakeHeard] = useState('');
  // Browsers block sound/microphone processing until the page has been tapped once.
  const [needsTap, setNeedsTap] = useState(() => {
    const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    return activation ? !activation.hasBeenActive : false;
  });

  // Latest values for callbacks that outlive a render (socket, audio, timers).
  const latest = useRef({ language, isFarmer, authFetch, navigate, syncLanguagePreference, logout, isAuthenticated, t });
  latest.current = { language, isFarmer, authFetch, navigate, syncLanguagePreference, logout, isAuthenticated, t };
  /** Actions done in the last few seconds, so Kisan's own command reader and Gemini do not both do one request. */
  const recentActionsRef = useRef(new Map<string, { source: 'local' | 'ai'; at: number }>());
  const commandTimerRef = useRef<number | null>(null);
  const commandTurnRef = useRef('');

  const activeRef = useRef(false);
  const mountedRef = useRef(false);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const socketRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micReaderRef = useRef<MicReader | null>(null);
  const playbackContextRef = useRef<AudioContext | null>(null);
  const playbackAnalyserRef = useRef<AnalyserNode | null>(null);
  const analyserBufferRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const playbackSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const playbackTimeRef = useRef(0);
  const isSpeakingRef = useRef(false);
  const outputMessageIdRef = useRef<number | null>(null);
  const inputMessageIdRef = useRef<number | null>(null);
  const outputTextRef = useRef('');
  const inputTurnTextRef = useRef('');
  const awaitingResponseRef = useRef(false);
  const playedAudioChunksRef = useRef(new Set<string>());
  const lastOutputChunkRef = useRef('');
  const lastAssistantTextRef = useRef('');
  const micMutedUntilRef = useRef(0);
  const handledLanguageSwitchRef = useRef<LanguageCode | null>(null);
  const idCounterRef = useRef(0);
  const pendingFirstTurnRef = useRef<string | null>(null);
  const wakeRef = useRef<{ stream: MediaStream; reader: MicReader } | null>(null);
  const wakeWantedRef = useRef(false);
  const lastEndedAtRef = useRef(0);
  const wakeRestartTimerRef = useRef<number | null>(null);
  const goodbyeTimerRef = useRef<number | null>(null);
  const welcomeRequestRef = useRef(false);
  const welcomePlayingRef = useRef(false);
  const speechFallbackTimerRef = useRef<number | null>(null);
  const receivedLiveAudioRef = useRef(false);
  /** Set while Kisan talks turn by turn (backup AI or phone AI) instead of Gemini Live. */
  const offlineSessionRef = useRef<TurnVoiceSession | null>(null);
  const liveReadyTimerRef = useRef<number | null>(null);
  const replyWatchdogRef = useRef<number | null>(null);
  const messagesRef = useRef<VoiceMessage[]>([]);
  messagesRef.current = messages;
  const currentLanguageRef = useRef<LanguageCode>(language);
  currentLanguageRef.current = currentLanguage;
  const clearGoodbyeTimer = () => {
    if (goodbyeTimerRef.current !== null) {
      window.clearTimeout(goodbyeTimerRef.current);
      goodbyeTimerRef.current = null;
    }
  };
  const clearSpeechFallbackTimer = () => {
    if (speechFallbackTimerRef.current !== null) {
      window.clearTimeout(speechFallbackTimerRef.current);
      speechFallbackTimerRef.current = null;
    }
  };
  const speakWithBrowserFallback = (text: string, language: LanguageCode, onEnd?: () => void) => {
    if (isNativeApp) {
      // Android WebView's speechSynthesis is silent: use the phone's TTS engine.
      void nativeSpeak(text, language, {
        onStart: () => setVoiceState('speaking'),
        onEnd: () => {
          if (activeRef.current) setVoiceState('listening');
          onEnd?.();
        },
      });
      return;
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      if (activeRef.current) setVoiceState('listening');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(speakable(text));
    utterance.lang = localeOf(language);
    utterance.rate = 0.95;
    utterance.onstart = () => setVoiceState('speaking');
    utterance.onend = () => {
      if (activeRef.current) setVoiceState('listening');
      onEnd?.();
    };
    utterance.onerror = () => {
      if (activeRef.current) setVoiceState('listening');
    };
    window.speechSynthesis.speak(utterance);
  };

  const nextId = () => {
    idCounterRef.current += 1;
    return Date.now() * 100 + idCounterRef.current;
  };

  // ------------------------------------------------------------ playback

  const stopPlayback = () => {
    for (const source of playbackSourcesRef.current) {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
    }
    playbackSourcesRef.current.clear();
    playbackTimeRef.current = 0;
    isSpeakingRef.current = false;
    micMutedUntilRef.current = performance.now() + 700;
  };

  const decodeAndQueuePcm = (base64: string, mimeType: string) => {
    if (!awaitingResponseRef.current) return;
    receivedLiveAudioRef.current = true;
    clearSpeechFallbackTimer();
    if (playedAudioChunksRef.current.has(base64)) return;
    playedAudioChunksRef.current.add(base64);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);

    let sampleRate = 24000;
    const rateMatch = /rate=(\d+)/i.exec(mimeType);
    if (rateMatch) sampleRate = Number(rateMatch[1]) || 24000;

    const pcm = new DataView(bytes.buffer);
    const frameCount = Math.floor(bytes.length / 2);
    const samples = new Float32Array(frameCount);
    for (let i = 0; i < frameCount; i += 1) samples[i] = pcm.getInt16(i * 2, true) / 32768;
    if (!samples.length) return;

    const context = playbackContextRef.current;
    if (!context) return;
    const buffer = context.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(playbackAnalyserRef.current ?? context.destination);
    const now = context.currentTime;
    const startAt = Math.max(now, playbackTimeRef.current);
    source.start(startAt);
    playbackTimeRef.current = startAt + buffer.duration;
    playbackSourcesRef.current.add(source);
    isSpeakingRef.current = true;

    // 'speaking' only when this chunk really starts playing (drives the avatar's mouth).
    window.setTimeout(() => {
      if (activeRef.current && playbackSourcesRef.current.has(source)) setVoiceState('speaking');
    }, Math.max(0, (startAt - now) * 1000));

    source.onended = () => {
      playbackSourcesRef.current.delete(source);
      if (playbackSourcesRef.current.size === 0) {
        playbackTimeRef.current = 0;
        isSpeakingRef.current = false;
        micMutedUntilRef.current = performance.now() + 700;
        if (activeRef.current) setVoiceState('listening');
      }
    };
  };

  const playGreetingResponse = async (greeting: string) => {
    setVoiceState('processing');
    awaitingResponseRef.current = true;
    const greetingLanguage = detectLanguage(greeting);
    const greetingMessageId = nextId();
    setMessages((previous) => [
      ...previous,
      { id: greetingMessageId, role: 'user', text: greeting, language: greetingLanguage },
    ]);

    try {
      const language = greetingLanguage;
      const answer =
        language === 'te'
          ? 'నమస్కారం! నేను కిసాన్. మీకు ఏ విధంగా సహాయం చేయగలను?'
          : language === 'hi'
            ? 'नमस्ते! मैं किसन हूं। मैं आपकी खेती में किस प्रकार सहायता कर सकता हूं?'
            : "Hi! I'm Kisan. How can I help you with your farming today?";
      setMessages((previous) => [
        ...previous,
        { id: nextId(), role: 'assistant', text: answer, language },
      ]);

      const speechResponse = await fetch('/api/public-ai/speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: answer, language }),
      });
      if (!speechResponse.ok) throw new Error('Greeting speech failed.');
      const speechData = (await speechResponse.json()) as { audioBase64?: string; mimeType?: string };
      if (speechData.audioBase64) {
        decodeAndQueuePcm(speechData.audioBase64, speechData.mimeType || 'audio/wav');
      } else {
        speakWithBrowserFallback(answer, language);
      }
    } catch (error) {
      console.error('[Kisan] Greeting response failed:', error);
      const language = greetingLanguage;
      const answer =
        language === 'te'
          ? 'నమస్కారం! నేను కిసాన్. మీకు ఏ విధంగా సహాయం చేయగలను?'
          : language === 'hi'
            ? 'नमस्ते! मैं किसन हूं। मैं आपकी खेती में किस प्रकार सहायता कर सकता हूं?'
            : "Hi! I'm Kisan. How can I help you with your farming today?";
      speakWithBrowserFallback(answer, language);
    }
  };

  /** Loudness of the AI audio playing right now (0 = none) - drives the avatar's mouth. */
  const getOutputLevel = useCallback((): number => {
    const analyser = playbackAnalyserRef.current;
    const buffer = analyserBufferRef.current;
    if (!analyser || !buffer || playbackSourcesRef.current.size === 0) return 0;
    analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (let i = 0; i < buffer.length; i += 1) sum += buffer[i] * buffer[i];
    return Math.sqrt(sum / buffer.length);
  }, []);

  // ------------------------------------------------------------ session teardown

  const releaseResources = () => {
    if (liveReadyTimerRef.current !== null) window.clearTimeout(liveReadyTimerRef.current);
    if (replyWatchdogRef.current !== null) window.clearTimeout(replyWatchdogRef.current);
    liveReadyTimerRef.current = null;
    replyWatchdogRef.current = null;
    offlineSessionRef.current?.stop();
    offlineSessionRef.current = null;
    clearSpeechFallbackTimer();
    if (isNativeApp) nativeStopSpeaking();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    stopPlayback();
    micReaderRef.current?.stop();
    micReaderRef.current = null;
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current = null;
    playbackAnalyserRef.current = null;
    analyserBufferRef.current = null;
    if (playbackContextRef.current) {
      void playbackContextRef.current.close().catch(() => undefined);
      playbackContextRef.current = null;
    }
    if (socketRef.current) {
      const socket = socketRef.current;
      socketRef.current = null;
      socket.onopen = null;
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      try {
        socket.close(1000, 'Conversation ended');
      } catch {
        // Already closed.
      }
    }
    outputTextRef.current = '';
    outputMessageIdRef.current = null;
    inputMessageIdRef.current = null;
    inputTurnTextRef.current = '';
    awaitingResponseRef.current = false;
    playedAudioChunksRef.current.clear();
    lastOutputChunkRef.current = '';
    lastAssistantTextRef.current = '';
    pendingFirstTurnRef.current = null;
    clearGoodbyeTimer();
  };

  const startWakeRef = useRef<() => void>(() => undefined);

  /** End the conversation. `failure` keeps a stable error message on screen. */
  const endSession = (failure?: string, options?: { keepMessages?: boolean }) => {
    activeRef.current = false;
    setActive(false);
    setCallScreen(false);
    releaseResources();
    setLiveStatus('Disconnected');
    setPermissionStatus('Session ended');
    lastEndedAtRef.current = Date.now();
    if (failure) {
      setError(failure);
      setVoiceState('error');
    } else {
      setMessages([]);
      setError('');
      setVoiceState('idle');
    }
    // Go back to waiting for "Kisan" after a short cooldown, once the microphone is released.
    if (wakeRestartTimerRef.current !== null) window.clearTimeout(wakeRestartTimerRef.current);
    wakeRestartTimerRef.current = window.setTimeout(() => {
      wakeRestartTimerRef.current = null;
      if (mountedRef.current && !activeRef.current) startWakeRef.current();
    }, WAKE_COOLDOWN_MS);
  };

  // ------------------------------------------------------------ app-control tools

  const ACTION_TOOLS = new Set(['open_page', 'logout', 'go_back', 'press_button', 'open_camera', 'take_photo', 'close_camera', 'scroll_page', 'fill_field']);

  const runTool = async (name: string, args: Record<string, unknown>, source: 'local' | 'ai' = 'ai'): Promise<Record<string, unknown>> => {
    // The same request heard by Kisan's command reader and by Gemini is done once.
    if (ACTION_TOOLS.has(name)) {
      const key = name === 'open_page' ? `open_page:${String(args.page || '')}` : name;
      const recent = recentActionsRef.current.get(key);
      if (recent && recent.source !== source && Date.now() - recent.at < 6000) {
        return { ok: true, note: 'Already done just now.' };
      }
      recentActionsRef.current.set(key, { source, at: Date.now() });
    }
    const {
      isFarmer: farmer,
      authFetch: fetchWithAuth,
      navigate: go,
      language: lang,
      syncLanguagePreference,
      logout: signOut,
      isAuthenticated: signedIn,
      t: translate,
    } = latest.current;
    const needLogin = () => {
      go('/login');
      return {
        ok: false,
        error: 'login_required',
        note: 'Opened the login page. The farmer must log in before using this.',
      };
    };

    switch (name) {
      case 'set_language': {
        const requested = String(args.language || '');
        if (requested !== 'te' && requested !== 'hi' && requested !== 'en') {
          return { ok: false, error: 'Unsupported language.' };
        }
        await syncLanguagePreference(requested as LanguageCode);
        setCurrentLanguage(requested as LanguageCode);
        handledLanguageSwitchRef.current = requested as LanguageCode;
        return {
          ok: true,
          language: requested,
          note: requested === 'te'
            ? 'The entire application is now in Telugu.'
            : requested === 'hi'
              ? 'The entire application is now in Hindi.'
              : 'The entire application is now in English.',
        };
      }
      case 'open_page': {
        const page = PAGES[String(args.page || '')];
        if (!page) return { ok: false, error: 'Unknown page.', pages: Object.keys(PAGES) };
        if (page.farmerOnly && !farmer) return needLogin();
        const onCropsPage = window.location.pathname === '/crops';
        go(page.path);
        // The crops page keeps its tab when only the address changes: press the tab too.
        if (onCropsPage && (args.page === 'my_crops' || args.page === 'crops')) {
          window.setTimeout(() => pressScreenButton(translate(args.page === 'my_crops' ? 'myCropsTabTitle' : 'cropGuideTabTitle')), 150);
        }
        return { ok: true, opened: args.page };
      }
      case 'logout': {
        if (!signedIn) return { ok: true, note: 'The farmer is already logged out.' };
        signOut();
        go('/login');
        return { ok: true, note: 'Logged out. The login page is open.' };
      }
      case 'scroll_page':
        return scrollPage(String(args.direction || 'down'));
      case 'fill_field':
        return fillScreenField(String(args.label || ''), String(args.value ?? ''));
      case 'open_camera':
      case 'take_photo': {
        if (!farmer) return needLogin();
        if (window.location.pathname !== '/scan') go('/scan');
        const camera = await waitForCameraController(8000);
        if (!camera) return { ok: false, error: 'The camera page did not open.' };
        try {
          if (!camera.isOpen()) await camera.open();
        } catch (err) {
          return {
            ok: false,
            error: `Camera could not start: ${err instanceof Error ? err.message : 'permission denied'}. Ask the farmer to allow camera access.`,
          };
        }
        if (name === 'open_camera') {
          return { ok: true, note: 'Live camera is open. Ask the farmer to point it at the plant, then say "take photo".' };
        }
        return { ...(await camera.capture()) };
      }
      case 'close_camera': {
        if (!farmer) return needLogin();
        if (window.location.pathname !== '/scan') go('/scan');
        const camera = await waitForCameraController(8000);
        if (!camera) return { ok: false, error: 'The camera page did not open.' };
        camera.close();
        return { ok: true, note: 'The live camera is closed.' };
      }
      case 'go_back': {
        window.history.back();
        return { ok: true, note: 'Went back to the previous screen.' };
      }
      case 'press_button':
        return pressScreenButton(String(args.label || ''));
      case 'list_screen_buttons':
        return { page: window.location.pathname, buttons: listScreenButtons(), textBoxes: listScreenFields() };
      case 'get_weather': {
        if (!farmer) return needLogin();
        // A place the farmer named ("Guntur lo vana?") gets that place's weather.
        const weatherQuery = new URLSearchParams({ lang });
        for (const key of ['place', 'district', 'state'] as const) {
          const value = typeof args[key] === 'string' ? String(args[key]).trim() : '';
          if (value) weatherQuery.set(key, value);
        }
        const response = await fetchWithAuth(`/api/farmer/weather?${weatherQuery.toString()}`);
        const data = (await response.json()) as {
          weather?: {
            location: string;
            tempC: number;
            feelsLikeC: number;
            humidityPercent: number;
            windKmh: number;
            rainChancePercent: number;
            conditionKey: string;
            todayAdvice: string;
            hourlyToday?: Array<{ hourLabel: string; rainChancePercent: number; tempC: number }>;
            dailyForecast?: Array<Record<string, unknown>>;
            fetchedAt: string;
            risks?: Array<{ title: string; message: string; level: string }>;
            environment?: Record<string, unknown>;
            source?: string;
            officialAlerts?: Array<{ headline: string; event: string; description: string }>;
          };
          error?: string;
        };
        if (!response.ok || !data.weather) return { ok: false, error: data.error || 'Weather is unavailable.' };
        const weather = data.weather;
        return {
          ok: true,
          location: weather.location,
          condition: weather.conditionKey,
          temperatureC: weather.tempC,
          feelsLikeC: weather.feelsLikeC,
          humidityPercent: weather.humidityPercent,
          windKmh: weather.windKmh,
          rainChancePercent: weather.rainChancePercent,
          advice: weather.todayAdvice,
          rainByHourToday: (weather.hourlyToday || []).slice(0, 24),
          nextDays: (weather.dailyForecast || []).slice(0, 4),
          // Heavy rain / heat / strong wind / lightning in the next 48 hours, with advice.
          alertsNext48Hours: (weather.risks || []).map((risk) => ({ level: risk.level, title: risk.title, advice: risk.message })),
          environment: weather.environment,
          // Official government warnings (translate them into Telugu when speaking).
          officialWarnings: weather.officialAlerts || [],
          dataSource: weather.source,
          localTimeNow: new Date().toLocaleString(localeOf(lang), { dateStyle: 'full', timeStyle: 'short' }),
        };
      }
      case 'get_current_time':
        return {
          ok: true,
          localTime: new Date().toLocaleString(localeOf(lang), { dateStyle: 'full', timeStyle: 'short' }),
          iso: new Date().toISOString(),
        };
      default:
        return { ok: false, error: `Unknown tool ${name}.` };
    }
  };

  /**
   * Kisan's own command reader: a clear app command ("డాష్‌బోర్డ్‌కి వెళ్ళు", "logout")
   * is done at once. Returns null for questions (and for a button that is not on screen,
   * so the AI can still try).
   */
  const runLocalCommand = async (text: string): Promise<{ command: ParsedCommand; result: Record<string, unknown> } | null> => {
    const command = parseVoiceCommand(text);
    if (!command) return null;
    let result: Record<string, unknown>;
    try {
      result = await runTool(command.tool, command.args, 'local');
    } catch (err) {
      result = { ok: false, error: err instanceof Error ? err.message : 'Action failed.' };
    }
    console.info('[Kisan] command', text, '->', command, result);
    if (command.tool === 'press_button' && result.ok === false) return null;
    return { command, result };
  };

  const handleToolCalls = async (socket: WebSocket, calls: NonNullable<LiveSocketMessage['calls']>) => {
    setVoiceState('processing');
    const responses = [];
    for (const call of calls) {
      let response: Record<string, unknown>;
      try {
        response = await runTool(call.name || '', call.args || {});
      } catch (err) {
        response = { ok: false, error: err instanceof Error ? err.message : 'Action failed.' };
      }
      console.info('[Kisan] tool', call.name, call.args, '->', response);
      responses.push({ id: call.id, name: call.name, response });
    }
    if (socketRef.current === socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'tool_response', responses }));
    }
  };

  // ------------------------------------------------------------ wake word ("Kisan")

  const stopWake = () => {
    wakeWantedRef.current = false;
    const wake = wakeRef.current;
    wakeRef.current = null;
    if (!wake) return;
    wake.reader.stop();
    wake.stream.getTracks().forEach((track) => track.stop());
  };

  const startConversationRef = useRef<(wakeText: string) => void>(() => undefined);

  /**
  * Idle listener: detects loud speech locally and uses browser speech recognition
  * to accept only the exact "Kisan" wake word.
  */
  const startWake = async () => {
    if (!mountedRef.current || !enabledRef.current || activeRef.current || wakeRef.current) return;
    wakeWantedRef.current = true;
    setPermissionStatus('Requesting microphone permission');
    setLiveStatus('Wake word standby');
    setWakeStatus('starting');

    if (isNativeApp) {
      // Android app: the phone's speech recognizer listens for "Kisan" continuously.
      const granted = await ensureNativeSpeechPermission();
      if (!granted) {
        setPermissionStatus('Microphone permission denied');
        setLiveStatus('Wake word stopped');
        setWakeStatus('denied');
        return;
      }
      if (!wakeWantedRef.current || !mountedRef.current || activeRef.current || wakeRef.current) return;
      const listener = startNativeWakeListener(
        (heard) => {
          setWakeHeard(heard);
          stopWake();
          const coolingDown = Date.now() - lastEndedAtRef.current < WAKE_COOLDOWN_MS;
          if (coolingDown || isStopPhrase(heard) || activeRef.current || !enabledRef.current) {
            window.setTimeout(() => startWakeRef.current(), 800);
            return;
          }
          // Give the recognizer a moment to release the microphone for the live session.
          window.setTimeout(() => startConversationRef.current(heard), 300);
        },
        (text) => {
          console.info('[Kisan] heard:', text);
          setWakeHeard(text);
        }
      );
      wakeRef.current = { stream: new MediaStream(), reader: { stop: listener.stop, context: null } };
      setPermissionStatus('Microphone permission granted');
      setLiveStatus('Waiting for “Kisan”');
      setWakeStatus('waiting');
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setPermissionStatus('Microphone unavailable');
      setLiveStatus('Wake word unavailable');
      setWakeStatus('off');
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (err) {
      const errorName = err instanceof Error ? err.name : '';
      setPermissionStatus(/NotAllowed|Security/i.test(errorName) ? 'Microphone permission denied' : 'Microphone unavailable');
      setLiveStatus('Wake word stopped');
      setWakeStatus(/NotAllowed|Security/i.test(errorName) ? 'denied' : 'off');
      return;
    }
    if (!wakeWantedRef.current || !mountedRef.current || activeRef.current || wakeRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    let noise = 0.01;
    let speaking = false;
    let speechMs = 0;
    let silenceMs = 0;
    let chunks: Float32Array[] = [];
    let preRoll: Float32Array[] = [];
    let inFlight = false;

    const checkUtterance = async (clip: Float32Array[]) => {
      inFlight = true;
      try {
        const speechWindow = window as Window & {
          SpeechRecognition?: new () => {
            lang: string;
            continuous: boolean;
            interimResults: boolean;
            maxAlternatives: number;
            onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
            onerror: (() => void) | null;
            onend: (() => void) | null;
            start: () => void;
          };
          webkitSpeechRecognition?: new () => {
            lang: string;
            continuous: boolean;
            interimResults: boolean;
            maxAlternatives: number;
            onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
            onerror: (() => void) | null;
            onend: (() => void) | null;
            start: () => void;
          };
        };
        const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
        if (!Recognition) {
          setWakeStatus('waiting');
          return;
        }
        const recognition = new Recognition();
        recognition.lang = 'en-IN';
        recognition.continuous = false;
        recognition.interimResults = false;
        recognition.maxAlternatives = 3;
        const heard = await new Promise<string>((resolve) => {
          let resolved = false;
          recognition.onresult = (event) => {
            if (resolved) return;
            resolved = true;
            const alternatives = Array.from(event.results[0] || [])
              .map((result) => result.transcript)
              .filter(Boolean);
            resolve(
              alternatives.find((text) => isExactKisanWakeText(text) || isKisanGreetingWakeText(text)) ||
                alternatives[0] ||
                ''
            );
          };
          recognition.onerror = () => resolve('');
          recognition.onend = () => resolve('');
          try {
            recognition.start();
          } catch {
            resolve('');
          }
        });
        if (heard) setWakeHeard(heard);
        // Cooldown after a conversation, and "కిసాన్ ఆపు" while idle, never start one.
        const coolingDown = Date.now() - lastEndedAtRef.current < WAKE_COOLDOWN_MS;
        if (
          (isExactKisanWakeText(heard) || isKisanGreetingWakeText(heard)) &&
          !coolingDown &&
          !isStopPhrase(heard) &&
          wakeRef.current &&
          !activeRef.current
        ) {
          stopWake();
          startConversationRef.current(heard || 'Kisan');
        }
      } catch {
        // Offline for a moment: the next utterance is checked again.
      } finally {
        inFlight = false;
      }
    };

    // Reads the microphone without needing a click on the page (see micReader.ts).
    const onFrame = (input: Float32Array, sampleRate: number) => {
      if (document.hidden) return; // do not listen while the app is in the background
      const ratio = sampleRate / 16000;
      let sum = 0;
      for (let i = 0; i < input.length; i += 1) sum += input[i] * input[i];
      const rms = Math.sqrt(sum / input.length);
      const frameMs = (input.length / sampleRate) * 1000;
      const down = new Float32Array(Math.floor(input.length / ratio));
      for (let i = 0; i < down.length; i += 1) down[i] = input[Math.round(i * ratio)] || 0;
      const threshold = Math.max(0.02, noise * 3);

      if (!speaking) {
        preRoll.push(down);
        if (preRoll.length > 3) preRoll.shift();
        if (rms > threshold) {
          speaking = true;
          chunks = [...preRoll];
          speechMs = frameMs;
          silenceMs = 0;
        } else {
          noise = noise * 0.95 + rms * 0.05;
        }
        return;
      }
      chunks.push(down);
      speechMs += frameMs;
      silenceMs = rms > threshold * 0.6 ? 0 : silenceMs + frameMs;
      if (silenceMs >= WAKE_END_SILENCE_MS || speechMs >= WAKE_MAX_SPEECH_MS) {
        const voicedMs = speechMs - silenceMs;
        const clip = chunks;
        speaking = false;
        chunks = [];
        preRoll = [];
        if (voicedMs >= WAKE_MIN_SPEECH_MS && !inFlight) void checkUtterance(clip);
      }
    };

    wakeRef.current = { stream, reader: startMicReader(stream, 2048, onFrame) };
    setPermissionStatus('Microphone permission granted');
    setLiveStatus('Waiting for “Kisan”');
    setWakeStatus('waiting');
  };
  startWakeRef.current = () => {
    void startWake();
  };

  // ------------------------------------------------------------ conversation

  const resumeWhenAllowed = (context: AudioContext) => {
    if (context.state !== 'suspended') return;
    void context.resume().catch(() => undefined);
    window.setTimeout(() => {
      if (context.state === 'suspended' && activeRef.current) setNeedsTap(true);
    }, 500);
  };

  const ensurePlaybackAudio = () => {
    let context = playbackContextRef.current;
    if (!context) {
      context = new AudioContext();
      playbackContextRef.current = context;
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.6;
      analyser.connect(context.destination);
      playbackAnalyserRef.current = analyser;
      analyserBufferRef.current = new Float32Array(analyser.fftSize);
    }
    if (context.state === 'suspended') {
      void context.resume().catch(() => undefined);
    }
    return context;
  };

  const playWelcomeVoice = async () => {
    if (!enabledRef.current || welcomePlayedInModule || welcomeRequestRef.current) return;
    try {
      let played = false;
      try {
        played = window.sessionStorage.getItem(WELCOME_SESSION_KEY) === '1';
      } catch {
        // Module guard still prevents repeated playback if sessionStorage is unavailable.
      }
      if (played) {
        welcomePlayedInModule = true;
        // Already greeted in this session: just listen for "Kisan".
        if (!activeRef.current && !wakeRef.current) startWakeRef.current();
        return;
      }

      welcomeRequestRef.current = true;
      const context = ensurePlaybackAudio();
      if (context.state === 'suspended') {
        welcomeRequestRef.current = false;
        setNeedsTap(true);
        // Sound needs a tap first, but listening for "Kisan" does not.
        if (!activeRef.current && !wakeRef.current) startWakeRef.current();
        return;
      }

      welcomePlayedInModule = true;
      try {
        window.sessionStorage.setItem(WELCOME_SESSION_KEY, '1');
      } catch {
        // Module guard remains authoritative for this mount.
      }
      stopWake();
      welcomePlayingRef.current = true;
      setVoiceState('speaking');
      // The app speaks the welcome with the phone voice: instant, and works offline.
      if (isNativeApp || !navigator.onLine) throw new Error('Using the phone voice for the welcome.');
      const response = await fetch('/api/public-ai/speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: WELCOME_TEXT[latest.current.language],
          language: latest.current.language,
        }),
      });
      if (!response.ok) throw new Error('Welcome voice request failed.');
      const data = (await response.json()) as { audioBase64?: string; mimeType?: string };
      if (!data.audioBase64) throw new Error('Welcome voice data missing.');

      const binary = atob(data.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const decoded = await context.decodeAudioData(bytes.buffer.slice(0));
      const source = context.createBufferSource();
      source.buffer = decoded;
      source.connect(context.destination);
      source.onended = () => {
        welcomePlayingRef.current = false;
        welcomePlayedInModule = true;
        try {
          window.sessionStorage.setItem(WELCOME_SESSION_KEY, '1');
        } catch {
          // Module guard still prevents duplicate playback for this mount.
        }
        if (!activeRef.current) setVoiceState('idle');
        if (enabledRef.current && !activeRef.current && !wakeRef.current) startWakeRef.current();
      };
      source.start();
    } catch (error) {
      console.error('[Kisan] Welcome voice failed:', error);
      welcomeRequestRef.current = false;
      welcomePlayingRef.current = false;
      speakWithBrowserFallback(
        WELCOME_TEXT[latest.current.language],
        latest.current.language,
        () => {
          welcomePlayingRef.current = false;
          welcomePlayedInModule = true;
          if (!activeRef.current) setVoiceState('idle');
          if (enabledRef.current && !activeRef.current && !wakeRef.current) startWakeRef.current();
        }
      );
    }
  };

  /** Runs Kisan turn by turn on the given engine (backup AI online, or phone AI offline). */
  const startTurnSession = (
    engine: TurnVoiceEngine,
    sessionLanguage: LanguageCode,
    firstQuestion: string | null,
    options: { retry?: boolean; greeting?: string; history?: Array<{ role: 'user' | 'assistant'; text: string }> } = {}
  ) => {
    // Only one voice session at a time (two would fight over the microphone).
    offlineSessionRef.current?.stop();
    offlineSessionRef.current = null;
    const session = new TurnVoiceSession(
      sessionLanguage,
      engine,
      {
        onState: (state) => setVoiceState(state),
        onStatus: (text) => setLiveStatus(text),
        addMessage: (role, text, messageLanguage) => {
          const id = nextId();
          setMessages((previous) => [...previous, { id, role, text, language: messageLanguage }]);
          return id;
        },
        updateMessage: (id, text) =>
          setMessages((previous) => previous.map((message) => (message.id === id ? { ...message, text } : message))),
        onLanguage: (next) => setCurrentLanguage(next),
        onEnd: (failure) => {
          offlineSessionRef.current = null;
          endSession(failure, { keepMessages: Boolean(failure) });
        },
        isStopPhrase: (text) => isStopPhrase(text) || isGoodbye(text),
        runCommand: async (text) => {
          const handled = await runLocalCommand(text);
          return handled ? commandReply(handled.command, handled.result, sessionLanguage) : null;
        },
      },
      options.history
    );
    offlineSessionRef.current = session;
    if (firstQuestion && options.retry) session.retry(firstQuestion);
    else session.start(firstQuestion, { greeting: options.greeting });
  };

  /**
   * Gemini Live failed (no connection within a few seconds, dropped, quota, or no reply):
   * switch straight to turn-by-turn voice on the backup AI. The conversation stays on
   * screen and an unanswered question is answered without the farmer repeating it.
   */
  const switchToBackupVoice = (reason: string) => {
    if (!activeRef.current || offlineSessionRef.current) return;
    console.warn('[Kisan] switching to backup voice:', reason);
    clearLiveTimers();
    const unanswered = pendingFirstTurnRef.current || (awaitingResponseRef.current ? inputTurnTextRef.current.trim() : '') || null;
    const alreadyOnScreen = !pendingFirstTurnRef.current && Boolean(unanswered);
    // Close the Live socket and microphone, keep the conversation.
    const socket = socketRef.current;
    socketRef.current = null;
    if (socket) {
      socket.onopen = null;
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      try {
        socket.close(1000, 'Switching to backup voice');
      } catch {
        // already closed
      }
    }
    stopPlayback();
    micReaderRef.current?.stop();
    micReaderRef.current = null;
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current = null;
    pendingFirstTurnRef.current = null;
    awaitingResponseRef.current = false;
    inputTurnTextRef.current = '';
    setError('');
    setVoiceState('processing');
    const history = messagesRef.current
      .filter((message) => message.text && message.text !== '…')
      .slice(-6)
      .map((message) => ({ role: message.role, text: message.text }));
    const engine = !navigator.onLine && isNativeApp ? phoneTurnEngine : cloudTurnEngine;
    startTurnSession(engine, currentLanguageRef.current, unanswered, { retry: alreadyOnScreen, history });
  };

  const clearLiveTimers = () => {
    if (liveReadyTimerRef.current !== null) window.clearTimeout(liveReadyTimerRef.current);
    if (replyWatchdogRef.current !== null) window.clearTimeout(replyWatchdogRef.current);
    liveReadyTimerRef.current = null;
    replyWatchdogRef.current = null;
  };

  /** If Gemini Live does not start replying soon after the farmer spoke, use the backup. */
  const armReplyWatchdog = () => {
    if (replyWatchdogRef.current !== null) window.clearTimeout(replyWatchdogRef.current);
    replyWatchdogRef.current = window.setTimeout(() => {
      replyWatchdogRef.current = null;
      if (activeRef.current && awaitingResponseRef.current && !outputTextRef.current && !receivedLiveAudioRef.current) {
        switchToBackupVoice('no reply from Gemini Live');
      }
    }, LIVE_REPLY_TIMEOUT_MS);
  };

  const startConversation = async (wakeText: string) => {
    if (activeRef.current || !enabledRef.current) return;
    stopWake(); // one microphone at a time
    ensurePlaybackAudio();
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
      setError(TE_ERRORS.noSupport);
      setVoiceState('error');
      return;
    }

    // First turn sent once Gemini is ready: a question said together with the name is
    // answered directly; the name alone gets the acknowledgement "చెప్పండి రైతు గారు, నేను వింటున్నాను."
    // Kisan always talks in the language the farmer chose for the app.
    setCurrentLanguage(latest.current.language);
    const remainder = wakeText
      .replace(/^.*?(kisaa?n|kissaa?n|కిసాన్|కిసాను|కిసన్|किसान|किसन)[\s,.!?]*/iu, '')
      .trim();
    pendingFirstTurnRef.current =
      isExactKisanWakeText(wakeText) || !remainder
        ? null
        : remainder;

    if (pendingFirstTurnRef.current) {
      const handled = await runLocalCommand(pendingFirstTurnRef.current);
      if (handled) {
        pendingFirstTurnRef.current = null;
        const lang = latest.current.language;
        const reply = commandReply(handled.command, handled.result, lang);
        let resumed = false;
        const resume = () => {
          if (resumed) return;
          resumed = true;
          if (!activeRef.current) {
            setVoiceState('idle');
            startWakeRef.current();
          }
        };
        setVoiceState('speaking');
        speakWithBrowserFallback(reply, lang, resume);
        window.setTimeout(resume, 7000);
        return;
      }
    }

    // No internet (or the farmer chose "Phone AI"): talk through the phone's own model.
    if (isNativeApp && (await shouldUsePhoneAi())) {
      if (activeRef.current) return;
      const firstQuestion = pendingFirstTurnRef.current;
      pendingFirstTurnRef.current = null;
      const sessionLanguage = latest.current.language;
      activeRef.current = true;
      setActive(true);
      setError('');
      setMessages([]);
      setCurrentLanguage(sessionLanguage);
      setVoiceState('processing');
      setLiveStatus('Phone AI (offline)');
      if (!(await ensureNativeSpeechPermission())) {
        setPermissionStatus('Microphone unavailable');
        if (!firstQuestion) {
          endSession(TE_ERRORS.micDenied);
          return;
        }
      } else {
        setPermissionStatus('Microphone permission granted');
      }
      if (!activeRef.current) return;
      // No internet: tell the farmer once that turning data on gives fast answers.
      startTurnSession(phoneTurnEngine, sessionLanguage, firstQuestion, {
        greeting: navigator.onLine ? undefined : OFFLINE_NOTICE[sessionLanguage],
      });
      return;
    }

    // No internet and no phone AI: ask the farmer to turn the internet on.
    if (!navigator.onLine) {
      const lang = latest.current.language;
      setError(NO_INTERNET[lang]);
      setVoiceState('speaking');
      speakWithBrowserFallback(NO_INTERNET[lang], lang, () => {
        setVoiceState('idle');
        startWakeRef.current();
      });
      return;
    }

    activeRef.current = true;
    setActive(true);
    setError('');
    setMessages([]);
    lastAssistantTextRef.current = '';
    micMutedUntilRef.current = 0;
    receivedLiveAudioRef.current = false;
    playedAudioChunksRef.current.clear();
    inputTurnTextRef.current = '';
    outputTextRef.current = '';
    handledLanguageSwitchRef.current = null;
    setVoiceState('processing');
    setPermissionStatus('Requesting microphone permission');
    setLiveStatus('Connecting…');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setPermissionStatus('Microphone unavailable');
      const errorName = err instanceof Error ? err.name : '';
      endSession(/NotAllowed|Security|permission|denied|not allowed/i.test(`${errorName} ${message}`) ? TE_ERRORS.micDenied : TE_ERRORS.micFailed);
      return;
    }
    if (!activeRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    micStreamRef.current = stream;
    setPermissionStatus('Microphone permission granted');

    const socket = new WebSocket(apiSocketUrl(`/api/live?lang=${latest.current.language}`));
    socketRef.current = socket;
    // Gemini Live must be ready quickly; otherwise the backup AI takes over without waiting.
    clearLiveTimers();
    liveReadyTimerRef.current = window.setTimeout(() => {
      liveReadyTimerRef.current = null;
      if (socketRef.current === socket) switchToBackupVoice('Gemini Live did not connect in time');
    }, LIVE_CONNECT_TIMEOUT_MS);

    socket.onopen = () => setLiveStatus('Connecting to Gemini Live…');

    socket.onmessage = (event) => {
      let message: LiveSocketMessage;
      try {
        message = JSON.parse(String(event.data)) as LiveSocketMessage;
      } catch {
        return;
      }

      if (message.type === 'ready') {
        // "Connected" only after the server confirms the Gemini Live session.
        if (liveReadyTimerRef.current !== null) window.clearTimeout(liveReadyTimerRef.current);
        liveReadyTimerRef.current = null;
        setLiveStatus('Connected');
        setVoiceState('listening');
        receivedLiveAudioRef.current = false;
        const firstTurn = pendingFirstTurnRef.current;
        pendingFirstTurnRef.current = null;
        if (firstTurn && socket.readyState === WebSocket.OPEN) {
          if (isGreetingText(firstTurn)) {
            void playGreetingResponse(firstTurn);
          } else {
            awaitingResponseRef.current = true;
            playedAudioChunksRef.current.clear();
            lastOutputChunkRef.current = '';
            socket.send(JSON.stringify({ type: 'text', text: firstTurn }));
            // Keep the question so the backup can answer it if Gemini stays silent.
            inputTurnTextRef.current = firstTurn;
            armReplyWatchdog();
          }
        }
      } else if (message.type === 'barge_in') {
        stopPlayback();
        awaitingResponseRef.current = true;
        playedAudioChunksRef.current.clear();
        lastOutputChunkRef.current = '';
        outputTextRef.current = '';
        outputMessageIdRef.current = null;
        setVoiceState('listening');
      } else if (message.type === 'input_text' && message.text) {
        if (!message.text.trim()) return;
        const incomingText = `${inputTurnTextRef.current}${message.text}`.trim();
        const incomingFlat = compact(incomingText);
        const assistantFlat = compact(lastAssistantTextRef.current);
        if (
          assistantFlat.length >= 8 &&
          incomingFlat.length >= 8 &&
          (incomingFlat === assistantFlat ||
            incomingFlat.includes(assistantFlat) ||
            assistantFlat.includes(incomingFlat))
        ) {
          return;
        }
        const switchLanguage = detectAppLanguageSwitch(incomingText);
        if (switchLanguage && handledLanguageSwitchRef.current !== switchLanguage) {
          handledLanguageSwitchRef.current = switchLanguage;
          setCurrentLanguage(switchLanguage);
          void syncLanguagePreference(switchLanguage);
        }
        if (inputTurnTextRef.current.length === 0) {
          stopPlayback();
          clearSpeechFallbackTimer();
          receivedLiveAudioRef.current = false;
          playedAudioChunksRef.current.clear();
          outputTextRef.current = '';
          outputMessageIdRef.current = null;
          lastOutputChunkRef.current = '';
        }
        awaitingResponseRef.current = true;
        inputTurnTextRef.current = `${inputTurnTextRef.current}${message.text}`;
        armReplyWatchdog();
        const text = inputTurnTextRef.current.trim();
        if (isStopPhrase(text)) {
          // "కిసాన్ ఆపు": stop at once (also cuts off any reply) and listen for the name again.
          endSession();
          return;
        }
        // App commands: once the farmer pauses, do a clear command at once (Gemini may also
        // call the same tool; runTool does it only once).
        if (commandTimerRef.current !== null) window.clearTimeout(commandTimerRef.current);
        commandTimerRef.current = window.setTimeout(() => {
          commandTimerRef.current = null;
          const turnText = inputTurnTextRef.current.trim();
          if (!activeRef.current || !turnText || commandTurnRef.current === turnText) return;
          commandTurnRef.current = turnText;
          void runLocalCommand(turnText);
        }, 900);
        // Goodbye ("సరే ఉంటాను", "బై", "ధన్యవాదములు", "thank you"): end once the farmer stops there.
        clearGoodbyeTimer();
        if (isGoodbye(text)) {
          goodbyeTimerRef.current = window.setTimeout(() => {
            goodbyeTimerRef.current = null;
            if (socketRef.current === socket && activeRef.current) endSession();
          }, GOODBYE_CONFIRM_MS);
        }
        const detected = detectLanguage(text);
        setMessages((previous) => {
          if (inputMessageIdRef.current !== null) {
            return previous.map((item) =>
              item.id === inputMessageIdRef.current ? { ...item, text, language: detected } : item
            );
          }
          const id = nextId();
          inputMessageIdRef.current = id;
          return [...previous, { id, role: 'user', text, language: detected }];
        });
      } else if (message.type === 'output_text' && message.text) {
        if (!awaitingResponseRef.current) return;
        if (replyWatchdogRef.current !== null) window.clearTimeout(replyWatchdogRef.current);
        replyWatchdogRef.current = null;
        if (message.text === lastOutputChunkRef.current) return;
        lastOutputChunkRef.current = message.text;
        outputTextRef.current = `${outputTextRef.current}${message.text}`;
        const fullText = outputTextRef.current.trim();
        lastAssistantTextRef.current = fullText;
        const detected = detectLanguage(fullText);
        setMessages((previous) => {
          if (outputMessageIdRef.current !== null) {
            return previous.map((item) =>
              item.id === outputMessageIdRef.current ? { ...item, text: fullText, language: detected } : item
            );
          }
          const id = nextId();
          outputMessageIdRef.current = id;
          return [...previous, { id, role: 'assistant', text: fullText, language: detected }];
        });
        clearSpeechFallbackTimer();
        speechFallbackTimerRef.current = window.setTimeout(() => {
          speechFallbackTimerRef.current = null;
          if (activeRef.current && !receivedLiveAudioRef.current && outputTextRef.current.trim()) {
            speakWithBrowserFallback(outputTextRef.current.trim(), detected);
          }
        }, 2200);
        // Text alone never switches to 'speaking'; playback of the audio does.
      } else if (message.type === 'audio' && message.audioBase64) {
        if (replyWatchdogRef.current !== null) window.clearTimeout(replyWatchdogRef.current);
        replyWatchdogRef.current = null;
        decodeAndQueuePcm(message.audioBase64, message.mimeType || 'audio/pcm;rate=24000');
      } else if (message.type === 'tool_call' && message.calls?.length) {
        void handleToolCalls(socket, message.calls);
      } else if (message.type === 'turn_complete') {
        if (replyWatchdogRef.current !== null) window.clearTimeout(replyWatchdogRef.current);
        replyWatchdogRef.current = null;
        awaitingResponseRef.current = false;
        outputTextRef.current = '';
        outputMessageIdRef.current = null;
        inputMessageIdRef.current = null;
        inputTurnTextRef.current = '';
        lastOutputChunkRef.current = '';
        handledLanguageSwitchRef.current = null;
        if (playbackSourcesRef.current.size === 0) setVoiceState('listening');
      } else if (message.type === 'error') {
        // Gemini Live failed (quota, outage): continue at once on the backup AI.
        console.error('[Kisan] voice service error:', message.message);
        switchToBackupVoice(`Gemini Live error: ${message.message || 'unknown'}`);
      }
    };

    // Connection failures switch to the backup AI instead of stopping the conversation.
    socket.onerror = () => {
      if (socketRef.current === socket && activeRef.current) {
        switchToBackupVoice('Gemini Live connection error');
      }
    };
    socket.onclose = (event) => {
      if (socketRef.current === socket && activeRef.current) {
        console.error('[Kisan] voice socket closed:', event.code, event.reason);
        switchToBackupVoice(`Gemini Live closed (${event.code})`);
      }
    };

    const playbackContext = ensurePlaybackAudio();
    resumeWhenAllowed(playbackContext);

    const floatToPcm16 = (input: Float32Array, sampleRate: number) => {
      const downsampleRatio = sampleRate / 16000;
      const outputLength = Math.floor(input.length / downsampleRatio);
      const buffer = new ArrayBuffer(outputLength * 2);
      const view = new DataView(buffer);
      for (let i = 0; i < outputLength; i += 1) {
        const sample = Math.max(-1, Math.min(1, input[Math.round(i * downsampleRatio)] || 0));
        view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      }
      return new Uint8Array(buffer);
    };

    // Do not stream microphone audio while Kisan is talking or during the short echo tail.
    // This prevents the assistant's own voice from becoming a "past answer" user turn.
    micReaderRef.current = startMicReader(stream, 1024, (input, sampleRate) => {
      if (!activeRef.current || socket.readyState !== WebSocket.OPEN) return;
      const pcm = floatToPcm16(input, sampleRate);
      let binary = '';
      for (let i = 0; i < pcm.length; i += 1) binary += String.fromCharCode(pcm[i]);
      socket.send(JSON.stringify({ type: 'audio', audioBase64: btoa(binary) }));
    });
  };
  startConversationRef.current = (wakeText: string) => {
    void startConversation(wakeText);
  };

  const sendText = (text: string) => {
    const cleanText = text.trim();
    if (!cleanText) return;
    if (activeRef.current && offlineSessionRef.current) {
      offlineSessionRef.current.sendText(cleanText);
      return;
    }
    if (isGreetingText(cleanText)) {
      if (!activeRef.current) {
        startConversationRef.current(cleanText);
      } else {
        void playGreetingResponse(cleanText);
      }
      return;
    }
    if (!activeRef.current) {
      startConversationRef.current(cleanText);
      return;
    }
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      // Live is still connecting or gone: answer on the backup instead of dropping the question.
      pendingFirstTurnRef.current = cleanText;
      switchToBackupVoice('typed question while Gemini Live was not ready');
      return;
    }
    // A typed app command is done at once; Gemini still answers (and does not repeat it).
    if (parseVoiceCommand(cleanText)) {
      commandTurnRef.current = cleanText;
      void runLocalCommand(cleanText);
    }
    awaitingResponseRef.current = true;
    playedAudioChunksRef.current.clear();
    lastOutputChunkRef.current = '';
    socket.send(JSON.stringify({ type: 'text', text: cleanText }));
    inputTurnTextRef.current = cleanText;
    armReplyWatchdog();
  };

  // ------------------------------------------------------------ lifecycle

  useEffect(() => {
    mountedRef.current = true;
    const unlockAudio = () => {
      for (const context of [micReaderRef.current?.context, playbackContextRef.current, wakeRef.current?.reader.context]) {
        if (context && context.state === 'suspended') void context.resume().catch(() => undefined);
      }
      setNeedsTap(false);
      if (!welcomePlayedInModule && !welcomePlayingRef.current) {
        void playWelcomeVoice();
      } else if (!activeRef.current && !wakeRef.current) {
        startWakeRef.current();
      }
    };
    const onVisibilityChange = () => {
      if (!document.hidden && !activeRef.current && !wakeRef.current) startWakeRef.current();
    };
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('keydown', unlockAudio);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (wakeRestartTimerRef.current !== null) window.clearTimeout(wakeRestartTimerRef.current);
      stopWake();
      activeRef.current = false;
      releaseResources();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
 
  // Welcome voice is tied to the provider session, not to routes or component re-renders.
  useEffect(() => {
    if (!enabledRef.current) return;
    void playWelcomeVoice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Wake listening on for farmers/visitors, off for admins.
  useEffect(() => {
    if (enabled) {
      if (!welcomePlayedInModule && !welcomePlayingRef.current) {
        void playWelcomeVoice();
      } else if (!activeRef.current) {
        startWakeRef.current();
      }
    } else {
      stopWake();
      if (activeRef.current) endSession();
      setWakeStatus('off');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // Background ("Hey Kisan") sessions end on their own after a quiet spell, then Kisan
  // waits for its name again. The call screen stays open until the farmer ends it.
  useEffect(() => {
    if (!active || callScreen) return;
    const timer = window.setTimeout(() => {
      if (activeRef.current) endSession();
    }, BACKGROUND_IDLE_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, callScreen, messages, voiceState]);

  const value: VoiceAssistantValue = {
    voiceState,
    active,
    messages,
    error,
    liveStatus,
    permissionStatus,
    currentLanguage,
    wakeStatus,
    wakeHeard,
    needsTap,
    sendText,
    endConversation: () => {
      if (activeRef.current) endSession();
    },
    openCall: () => {
      setNeedsTap(false);
      setCallScreen(true);
      ensurePlaybackAudio();
      if (activeRef.current) return;
      stopWake();
      startConversationRef.current('Kisan');
    },
    startTalking: () => {
      setNeedsTap(false);
      ensurePlaybackAudio();
      if (activeRef.current) return;
      stopWake();
      startConversationRef.current('Kisan');
    },
  };

  // Farmer pages have a bottom navigation bar and the "AI Copilot" button bottom-right,
  // so the avatar sits above them there.
  const raised = isFarmer && location.pathname !== '/';

  return (
    <VoiceAssistantContext.Provider value={value}>
      {children}
      {enabled && active && !callScreen && <KisanCaption voiceState={voiceState} messages={messages} raised={raised} />}
      {enabled && active && callScreen && (
        <KisanCallScreen
          voiceState={voiceState}
          messages={messages}
          language={language}
          offline={liveStatus.startsWith('Phone AI') || !navigator.onLine}
          error={error}
          onEnd={() => {
            if (activeRef.current) endSession();
          }}
        />
      )}
      {enabled && (
        <UrbanFarmingAssistant
          voiceState={voiceState}
          active={active}
          big={active && callScreen}
          getOutputLevel={getOutputLevel}
          raised={raised}
          onActivate={() => {
            setNeedsTap(false);
            ensurePlaybackAudio();
            if (!welcomePlayedInModule && !welcomePlayingRef.current) {
              void playWelcomeVoice();
            } else if (!activeRef.current) {
              stopWake();
              startConversationRef.current('Kisan');
            }
          }}
        />
      )}
    </VoiceAssistantContext.Provider>
  );
}

export function useVoiceAssistant(): VoiceAssistantValue {
  const context = useContext(VoiceAssistantContext);
  if (!context) throw new Error('useVoiceAssistant must be used inside VoiceAssistantProvider');
  return context;
}

/** Small bubble above the avatar during a "Hey Kisan" session: what Kisan is doing or said. */
function KisanCaption({ voiceState, messages, raised }: { voiceState: string; messages: { role: string; text: string }[]; raised: boolean }) {
  const last = [...messages].reverse().find((m) => m.text && m.text !== '…');
  const status = voiceState === 'listening' ? '🎤 …' : voiceState === 'processing' ? '⏳ …' : '';
  const text = last ? (last.role === 'user' ? `🗣 ${last.text}` : last.text) : status;
  if (!text) return null;
  return (
    <div
      aria-live="polite"
      className={`fixed right-4 z-40 max-w-[78vw] sm:max-w-sm rounded-2xl bg-white/95 px-4 py-2.5 text-[15px] leading-snug text-[#2b1d14] shadow-lg ring-1 ring-black/5 ${raised ? 'bottom-[15rem]' : 'bottom-[6.5rem]'}`}
    >
      <p className="line-clamp-4">{text}</p>
    </div>
  );
}
