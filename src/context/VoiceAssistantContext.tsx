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
import UrbanFarmingAssistant from '../components/UrbanFarmingAssistant';
import { useAuth } from './AuthContext';
import { useLanguage } from './LanguageContext';
import type { LanguageCode } from '../types';
import { waitForCameraController } from '../voice/cameraBridge';
import { listScreenButtons, pressScreenButton } from '../voice/screenControl';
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
  /** End the conversation and go back to listening for "Kisan". */
  endConversation: () => void;
}

const VoiceAssistantContext = createContext<VoiceAssistantValue | undefined>(undefined);

// ---------------------------------------------------------------- helpers

const detectLanguage = (text: string): LanguageCode => {
  if (/[ఀ-౿]/u.test(text)) return 'te';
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
  return ['kisan', 'kisaan', 'kissan', 'కిసాన్', 'కిసను', 'किसान', 'किसन'].includes(normalized);
};

const isKisanGreetingText = (text: string) => {
  const normalized = compact(text);
  return [
    'hikisan',
    'hellokisan',
    'హాయ్కిసాన్',
    'namastekisan',
    'నమస్కారంకిసాన్',
  ].includes(normalized);
};

const isGreetingOnlyText = (text: string) =>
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
  ask_ai: { path: '/ask-ai', farmerOnly: false },
  login: { path: '/login', farmerOnly: false },
  register: { path: '/register', farmerOnly: false },
};

// ---------------------------------------------------------------- provider

export function VoiceAssistantProvider({ children }: { children: ReactNode }) {
  const { language } = useLanguage();
  const { isAuthenticated, user, authFetch, syncLanguagePreference } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const isAdmin = user?.role === 'admin';
  const isFarmer = isAuthenticated && !!user && !isAdmin;
  // The assistant is for farmers and visitors; admins do not get it.
  const enabled = !isAdmin;

  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [messages, setMessages] = useState<VoiceMessage[]>([]);
  const [error, setError] = useState('');
  const [currentLanguage, setCurrentLanguage] = useState<LanguageCode>(language);
  const [permissionStatus, setPermissionStatus] = useState('Checking microphone permission');
  const [liveStatus, setLiveStatus] = useState('Wake word standby');
  const [active, setActive] = useState(false);
  const [wakeStatus, setWakeStatus] = useState<WakeStatus>('starting');
  const [wakeHeard, setWakeHeard] = useState('');
  // Browsers block sound/microphone processing until the page has been tapped once.
  const [needsTap, setNeedsTap] = useState(() => {
    const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    return activation ? !activation.hasBeenActive : false;
  });

  // Latest values for callbacks that outlive a render (socket, audio, timers).
  const latest = useRef({ language, isFarmer, authFetch, navigate, syncLanguagePreference });
  latest.current = { language, isFarmer, authFetch, navigate, syncLanguagePreference };

  const activeRef = useRef(false);
  const mountedRef = useRef(false);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const socketRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micReaderRef = useRef<MicReader | null>(null);
  const voiceRecognitionRef = useRef<{ start: () => void; stop: () => void } | null>(null);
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
  const speechFallbackTimerRef = useRef<number | null>(null);
  const receivedLiveAudioRef = useRef(false);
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
  const speakWithBrowserFallback = (text: string, language: LanguageCode) => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = localeOf(language);
    utterance.rate = 0.95;
    utterance.onstart = () => setVoiceState('speaking');
    utterance.onend = () => {
      if (activeRef.current) setVoiceState('listening');
    };
    window.speechSynthesis.speak(utterance);
  };

  const nextId = () => {
    idCounterRef.current += 1;
    return Date.now() * 100 + idCounterRef.current;
  };

  const ensurePlaybackAudio = () => {
    let context = playbackContextRef.current;
    if (!context) {
      context = new AudioContext();
      playbackContextRef.current = context;
    }
    if (context.state === 'suspended') void context.resume().catch(() => undefined);
    return context;
  };

  const playSpeechAudio = async (base64: string, mimeType: string, language: LanguageCode) => {
    const context = playbackContextRef.current || ensurePlaybackAudio();
    try {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const decoded = await context.decodeAudioData(bytes.buffer.slice(0));
      const source = context.createBufferSource();
      source.buffer = decoded;
      source.connect(context.destination);
      setVoiceState('speaking');
      source.onended = () => {
        if (activeRef.current) setVoiceState('listening');
      };
      source.start();
    } catch {
      speakWithBrowserFallback('I could not play the voice answer.', language);
    }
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

  const speakGreeting = (greeting: string) => {
    const language = detectLanguage(greeting);
    const answer =
      language === 'te'
        ? 'నమస్కారం! నేను కిసాన్. మీకు ఏ విధంగా సహాయం చేయగలను?'
        : language === 'hi'
          ? 'नमस्ते! मैं किसन हूं। मैं आपकी खेती में किस प्रकार सहायता कर सकता हूं?'
          : "Hi! I'm Kisan. How can I help you with your farming today?";
    const id = nextId();
    setMessages((previous) => [
      ...previous,
      { id, role: 'user', text: greeting, language },
      { id: nextId(), role: 'assistant', text: answer, language },
    ]);
    speakWithBrowserFallback(answer, language);
  };

  // ------------------------------------------------------------ session teardown

  const releaseResources = () => {
    clearSpeechFallbackTimer();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    stopPlayback();
    voiceRecognitionRef.current?.stop();
    voiceRecognitionRef.current = null;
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
    releaseResources();
    setLiveStatus('Disconnected');
    setPermissionStatus('Session ended');
    lastEndedAtRef.current = Date.now();
    if (failure) {
      setError(failure);
      setVoiceState('error');
    } else {
      if (!options?.keepMessages) setMessages([]);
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

  const runTool = async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const {
      isFarmer: farmer,
      authFetch: fetchWithAuth,
      navigate: go,
      language: lang,
      syncLanguagePreference,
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
        await syncLanguagePreference(requested);
        setCurrentLanguage(requested);
        handledLanguageSwitchRef.current = requested;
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
        go(page.path);
        return { ok: true, opened: args.page };
      }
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
      case 'press_button':
        return pressScreenButton(String(args.label || ''));
      case 'list_screen_buttons':
        return { page: window.location.pathname, buttons: listScreenButtons() };
      case 'get_weather': {
        if (!farmer) return needLogin();
        const response = await fetchWithAuth(`/api/farmer/weather?lang=${encodeURIComponent(lang)}`);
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
            resolve(alternatives.find((text) => isExactKisanWakeText(text) || isKisanGreetingText(text)) || alternatives[0] || '');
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
        if ((isExactKisanWakeText(heard) || isKisanGreetingText(heard)) && !coolingDown && !isStopPhrase(heard) && wakeRef.current && !activeRef.current) {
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

  const startConversation = async (wakeText: string) => {
    if (activeRef.current || !enabledRef.current) return;
    stopWake(); // one microphone at a time
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
      setError(TE_ERRORS.noSupport);
      setVoiceState('error');
      return;
    }

    // First turn sent once Gemini is ready: a question said together with the name is
    // answered directly; the name alone gets the acknowledgement "చెప్పండి రైతు గారు, నేను వింటున్నాను."
    setCurrentLanguage('te');
    const remainder = wakeText
      .replace(/^.*?(kisaa?n|kissaa?n|కిసాన్|కిసాను|కిసన్|किसान|किसन)[\s,.!?]*/iu, '')
      .trim();
    if (isExactKisanWakeText(wakeText)) {
      pendingFirstTurnRef.current = null;
    } else if (isKisanGreetingText(wakeText) || isGreetingOnlyText(remainder) || isGreetingOnlyText(wakeText)) {
      pendingFirstTurnRef.current = 'Hi';
    } else if (remainder) {
      pendingFirstTurnRef.current = wakeText.trim();
    } else {
      pendingFirstTurnRef.current = null;
    }

    activeRef.current = true;
    setActive(true);
    setError('');
    setMessages([]);
    lastAssistantTextRef.current = '';
    micMutedUntilRef.current = 0;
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

    const speechWindow = window as Window & {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (Recognition) {
      const recognition = new Recognition();
      recognition.lang = 'en-IN';
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.onresult = (event) => {
        for (let i = event.results.length - 1; i >= 0; i -= 1) {
          const result = event.results[i];
          const first = result[0];
          if (!first?.transcript) continue;
          const transcript = first.transcript.trim();
          if (!transcript) continue;
          const language = /[ఀ-౿]/u.test(transcript)
            ? 'te'
            : /[ऀ-ॿ]/u.test(transcript)
              ? 'hi'
              : 'en';
          void processVoiceUtterance([], transcript, language);
          break;
        }
      };
      recognition.onerror = () => undefined;
      recognition.onend = () => {
        if (activeRef.current) {
          try {
            recognition.start();
          } catch {
            // Recognition may be suspended while the browser is speaking.
          }
        }
      };
      voiceRecognitionRef.current = recognition;
      try {
        recognition.start();
      } catch {
        voiceRecognitionRef.current = null;
      }
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}/api/live`);
    socketRef.current = socket;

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
        setLiveStatus('Connected');
        setVoiceState('listening');
        receivedLiveAudioRef.current = false;
        const firstTurn = pendingFirstTurnRef.current;
        pendingFirstTurnRef.current = null;
        if (firstTurn && socket.readyState === WebSocket.OPEN) {
          if (isGreetingOnlyText(firstTurn)) {
            speakGreeting(firstTurn);
          } else {
            awaitingResponseRef.current = true;
            playedAudioChunksRef.current.clear();
            lastOutputChunkRef.current = '';
            socket.send(JSON.stringify({ type: 'text', text: firstTurn }));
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
          playedAudioChunksRef.current.clear();
          outputTextRef.current = '';
          outputMessageIdRef.current = null;
          lastOutputChunkRef.current = '';
        }
        awaitingResponseRef.current = true;
        inputTurnTextRef.current = `${inputTurnTextRef.current}${message.text}`;
        const text = inputTurnTextRef.current.trim();
        if (isStopPhrase(text)) {
          // "కిసాన్ ఆపు": stop at once (also cuts off any reply) and listen for the name again.
          endSession(undefined, { keepMessages: true });
          return;
        }
        // Goodbye ("సరే ఉంటాను", "బై", "ధన్యవాదములు", "thank you"): end once the farmer stops there.
        clearGoodbyeTimer();
        if (isGoodbye(text)) {
          goodbyeTimerRef.current = window.setTimeout(() => {
            goodbyeTimerRef.current = null;
            if (socketRef.current === socket && activeRef.current) endSession(undefined, { keepMessages: true });
          }, GOODBYE_CONFIRM_MS);
        }
        const detected = detectLanguage(text);
        setCurrentLanguage(detected);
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
        decodeAndQueuePcm(message.audioBase64, message.mimeType || 'audio/pcm;rate=24000');
      } else if (message.type === 'tool_call' && message.calls?.length) {
        void handleToolCalls(socket, message.calls);
      } else if (message.type === 'turn_complete') {
        awaitingResponseRef.current = false;
        outputTextRef.current = '';
        outputMessageIdRef.current = null;
        inputMessageIdRef.current = null;
        inputTurnTextRef.current = '';
        lastOutputChunkRef.current = '';
        handledLanguageSwitchRef.current = null;
        if (playbackSourcesRef.current.size === 0) setVoiceState('listening');
      } else if (message.type === 'error') {
        // Technical detail goes to the console; the farmer sees one stable Telugu message.
        console.error('[Kisan] voice service error:', message.message);
        endSession(TE_ERRORS.disconnected);
      }
    };

    // Connection failures show one stable message; nothing is retried automatically.
    socket.onerror = () => {
      if (socketRef.current === socket && activeRef.current) {
        endSession(TE_ERRORS.connect);
      }
    };
    socket.onclose = (event) => {
      if (socketRef.current === socket && activeRef.current) {
        console.error('[Kisan] voice socket closed:', event.code, event.reason);
        endSession(TE_ERRORS.disconnected);
      }
    };

    const playbackContext = new AudioContext();
    playbackContextRef.current = playbackContext;
    resumeWhenAllowed(playbackContext);
    const playbackAnalyser = playbackContext.createAnalyser();
    playbackAnalyser.fftSize = 1024;
    playbackAnalyser.smoothingTimeConstant = 0.6;
    playbackAnalyser.connect(playbackContext.destination);
    playbackAnalyserRef.current = playbackAnalyser;
    analyserBufferRef.current = new Float32Array(playbackAnalyser.fftSize);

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

    let restNoise = 0.01;
    let restSpeaking = false;
    let restSpeechMs = 0;
    let restSilenceMs = 0;
    let restChunks: Float32Array[] = [];
    let restPreRoll: Float32Array[] = [];
    let restInFlight = false;

    micReaderRef.current = startMicReader(stream, 2048, (input, sampleRate) => {
      if (!activeRef.current) return;
      const ratio = sampleRate / 16000;
      const down = new Float32Array(Math.floor(input.length / ratio));
      let sum = 0;
      for (let i = 0; i < down.length; i += 1) {
        const sample = input[Math.round(i * ratio)] || 0;
        down[i] = sample;
        sum += sample * sample;
      }
      const rms = Math.sqrt(sum / Math.max(1, down.length));
      const frameMs = (down.length / 16000) * 1000;
      const threshold = Math.max(0.02, restNoise * 3);

      if (!restSpeaking) {
        restPreRoll.push(down);
        if (restPreRoll.length > 3) restPreRoll.shift();
        if (rms > threshold) {
          restSpeaking = true;
          restChunks = [...restPreRoll];
          restSpeechMs = frameMs;
          restSilenceMs = 0;
        } else {
          restNoise = restNoise * 0.95 + rms * 0.05;
        }
        return;
      }

      restChunks.push(down);
      restSpeechMs += frameMs;
      restSilenceMs = rms > threshold * 0.6 ? 0 : restSilenceMs + frameMs;
      if (restSilenceMs >= 600 || restSpeechMs >= 6000) {
        const voicedMs = restSpeechMs - restSilenceMs;
        const utteranceChunks = restChunks;
        restSpeaking = false;
        restChunks = [];
        restPreRoll = [];
        restSpeechMs = 0;
        restSilenceMs = 0;
        if (voicedMs >= 250 && !restInFlight && !voiceRecognitionRef.current) {
          restInFlight = true;
          void processVoiceUtterance(utteranceChunks).finally(() => {
            restInFlight = false;
          });
        }
      }
    });
  };
  startConversationRef.current = (wakeText: string) => {
    void startConversation(wakeText);
  };

  const processVoiceUtterance = async (
    chunks: Float32Array[],
    spokenTranscript?: string,
    spokenLanguage?: LanguageCode
  ) => {
    if (!activeRef.current) return;
    setVoiceState('processing');
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    if (!spokenTranscript && total < 1600) {
      if (activeRef.current) setVoiceState('listening');
      return;
    }

    let transcript = spokenTranscript?.trim() || '';
    let language: LanguageCode = spokenLanguage || 'en';

    if (!transcript) {
      const wavBase64 = encodeWavBase64(chunks, 16000);
      try {
        const transcribeResponse = await fetch('/api/public-ai/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audioBase64: wavBase64, mimeType: 'audio/wav' }),
        });
        if (transcribeResponse.ok) {
          const result = (await transcribeResponse.json()) as { transcript?: string; language?: LanguageCode };
          transcript = result.transcript?.trim() || '';
          if (result.language === 'te' || result.language === 'hi' || result.language === 'en') {
            language = result.language;
          }
        }
      } catch {
        transcript = '';
      }
    }

    if (!transcript) {
      if (activeRef.current) setVoiceState('listening');
      return;
    }

    setCurrentLanguage(language);
    setMessages((previous) => [
      ...previous,
      { id: nextId(), role: 'user', text: transcript, language },
    ]);

    try {
      const askResponse = await fetch('/api/public-ai/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: transcript, language }),
      });
      const askData = (await askResponse.json()) as { answer?: string; error?: string };
      const answer = askData.answer?.trim();
      if (!askResponse.ok || !answer) throw new Error(askData.error || 'Could not get answer.');

      setMessages((previous) => [
        ...previous,
        { id: nextId(), role: 'assistant', text: answer, language },
      ]);

      const speechResponse = await fetch('/api/public-ai/speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: answer, language }),
      });
      if (speechResponse.ok) {
        const speechData = (await speechResponse.json()) as { audioBase64?: string; mimeType?: string };
        if (speechData.audioBase64) {
          await playSpeechAudio(speechData.audioBase64, speechData.mimeType || 'audio/wav', language);
          return;
        }
      }
      speakWithBrowserFallback(answer, language);
    } catch (error) {
      console.error('[Kisan] Voice REST flow failed:', error);
      speakWithBrowserFallback(
        language === 'te'
          ? 'క్షమించండి, ఇప్పుడు వివరంగా చెప్పలేకపోతున్నాను.'
          : language === 'hi'
            ? 'क्षमा करें, अभी विस्तृत उत्तर नहीं दे सकता हूं।'
            : 'Sorry, I could not get the answer right now.',
        language
      );
    }
  };

  // ------------------------------------------------------------ lifecycle

  useEffect(() => {
    mountedRef.current = true;
    const unlockAudio = () => {
      for (const context of [micReaderRef.current?.context, playbackContextRef.current, wakeRef.current?.reader.context]) {
        if (context && context.state === 'suspended') void context.resume().catch(() => undefined);
      }
      setNeedsTap(false);
      if (!activeRef.current && !wakeRef.current) startWakeRef.current();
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

  // Wake listening on for farmers/visitors, off for admins.
  useEffect(() => {
    if (enabled) {
      if (!activeRef.current) startWakeRef.current();
    } else {
      stopWake();
      if (activeRef.current) endSession();
      setWakeStatus('off');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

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
    endConversation: () => {
      if (activeRef.current) endSession(undefined, { keepMessages: true });
    },
  };

  // Farmer pages have a bottom navigation bar and the "AI Copilot" button bottom-right,
  // so the avatar sits above them there.
  const raised = isFarmer && location.pathname !== '/';

  return (
    <VoiceAssistantContext.Provider value={value}>
      {children}
      {enabled && (
        <UrbanFarmingAssistant
          voiceState={voiceState}
          active={active}
          getOutputLevel={getOutputLevel}
          raised={raised}
          onActivate={() => {
            setNeedsTap(false);
            if (!activeRef.current) startConversationRef.current('Kisan');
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
