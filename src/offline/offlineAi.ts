import type { LanguageCode } from '../types';
/**
 * On-phone farming AI (Gemma 4 E2B running inside the Android app via LiteRT-LM).
 *
 * The app keeps both brains:
 *  - "auto"  : Gemini (cloud) while online, the phone's model when offline or when Gemini fails;
 *  - "phone" : always the phone's model (works in airplane mode, never uses internet for AI);
 *  - "cloud" : always Gemini (old behaviour).
 */
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isNativeApp } from '../native/platform';

export type AiMode = 'auto' | 'phone' | 'cloud';

export interface OfflineAiStatus {
  modelPath: string;
  modelPresent: boolean;
  modelBytes: number;
  partialBytes: number;
  downloading: boolean;
  loaded: boolean;
  loading: boolean;
  backend: string;
  error: string;
  deviceRamMb: number;
}

export interface DownloadProgress {
  bytes: number;
  total?: number;
  done: boolean;
  error?: string;
}

interface OfflineAiPlugin {
  status(options?: { model?: string }): Promise<OfflineAiStatus>;
  download(options?: { url?: string; model?: string }): Promise<{ started: boolean }>;
  cancelDownload(): Promise<void>;
  deleteModel(options?: { model?: string }): Promise<void>;
  load(options?: { model?: string; gpu?: boolean }): Promise<{ loaded: boolean; backend: string }>;
  generate(options: {
    requestId: string;
    system: string;
    prompt: string;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    imageBase64?: string;
    temperature?: number;
    maxTokens?: number;
  }): Promise<{ text: string; backend: string }>;
  cancel(): Promise<void>;
  listen(options: { language: LanguageCode; maxMs?: number; silenceMs?: number }): Promise<{ text: string }>;
  stopListening(): Promise<void>;
  speechPackStatus(options: { locale: string }): Promise<{ supported: boolean; installed: boolean; pending: boolean }>;
  downloadSpeechPack(options: { locale: string }): Promise<{ started: boolean }>;
  addListener(event: 'listenState', fn: (data: { state: 'listening' | 'transcribing' }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'token', fn: (data: { requestId: string; text: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'downloadProgress', fn: (data: DownloadProgress) => void): Promise<PluginListenerHandle>;
}

export const OfflineAi = registerPlugin<OfflineAiPlugin>('OfflineAi');

/** Approximate download size, shown before the farmer starts the download. */
export const MODEL_SIZE_BYTES = 2_481_831_936;
export const MODEL_NAME = 'Gemma 4 E2B';

// ------------------------------------------------------------------ mode

const MODE_KEY = 'urbankisan:ai-mode';

export function getAiMode(): AiMode {
  const value = typeof localStorage !== 'undefined' ? localStorage.getItem(MODE_KEY) : null;
  return value === 'phone' || value === 'cloud' ? value : 'auto';
}

export function setAiMode(mode: AiMode): void {
  localStorage.setItem(MODE_KEY, mode);
  window.dispatchEvent(new CustomEvent('urbankisan:ai-mode', { detail: mode }));
}

// ---------------------------------------------------------------- status

let cachedReady: boolean | null = null;

/** True when this is the Android app and the model file is on the phone. */
export async function isPhoneAiReady(): Promise<boolean> {
  if (!isNativeApp) return false;
  if (cachedReady) return true;
  try {
    const status = await OfflineAi.status();
    cachedReady = status.modelPresent;
    return status.modelPresent;
  } catch {
    return false;
  }
}

export function forgetPhoneAiStatus(): void {
  cachedReady = null;
}

/** Whether the next AI request should go to the phone's model instead of Gemini. */
export async function shouldUsePhoneAi(): Promise<boolean> {
  const mode = getAiMode();
  if (mode === 'cloud') return false;
  if (!(await isPhoneAiReady())) return false;
  return mode === 'phone' || !navigator.onLine;
}

// -------------------------------------------------------------- generate

let requestCounter = 0;

export interface GenerateOptions {
  system: string;
  prompt: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  imageBase64?: string;
  temperature?: number;
  maxTokens?: number;
  onToken?: (textSoFar: string) => void;
}

/** Ask the phone's model. Streams partial text to onToken and resolves with the full answer. */
export async function generateOnPhone(options: GenerateOptions): Promise<string> {
  if (!isNativeApp) throw new Error('The offline AI runs only inside the Android app.');
  const requestId = `r${Date.now()}-${++requestCounter}`;
  let soFar = '';
  const handle = options.onToken
    ? await OfflineAi.addListener('token', (data) => {
        if (data.requestId !== requestId) return;
        soFar += data.text;
        options.onToken?.(soFar);
      })
    : null;
  try {
    const result = await OfflineAi.generate({
      requestId,
      system: options.system,
      prompt: options.prompt,
      history: options.history,
      imageBase64: options.imageBase64,
      temperature: options.temperature ?? 0.4,
      maxTokens: options.maxTokens ?? 1024,
    });
    return cleanModelText(result.text);
  } finally {
    void handle?.remove();
  }
}

/**
 * Offline speech-to-text: records one utterance and the phone model writes it down.
 * Works in Telugu, which Android's own offline recognizer cannot do. '' when silent.
 */
export async function listenOnPhone(
  language: LanguageCode,
  onState?: (state: 'listening' | 'transcribing') => void
): Promise<string> {
  if (!isNativeApp) return '';
  const handle = onState ? await OfflineAi.addListener('listenState', (data) => onState(data.state)) : null;
  try {
    const { text } = await OfflineAi.listen({ language });
    return cleanModelText(text || '');
  } catch {
    return '';
  } finally {
    void handle?.remove();
  }
}

export function stopPhoneListening(): void {
  if (isNativeApp) void OfflineAi.stopListening().catch(() => undefined);
}

export function cancelPhoneAi(): void {
  if (isNativeApp) void OfflineAi.cancel().catch(() => undefined);
}

/** Removes thinking blocks / stray markdown the small model sometimes adds. */
export function cleanModelText(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^#+\s*/gm, '')
    .trim();
}

/** Ask for JSON and parse it, tolerating ```json fences and text around the object. */
export async function generateJsonOnPhone<T>(options: GenerateOptions): Promise<Partial<T>> {
  const raw = await generateOnPhone({ ...options, temperature: options.temperature ?? 0.2 });
  const parsed = extractJson<T>(raw);
  if (parsed) return parsed;
  // One retry, reminding the model of the format.
  const retry = await generateOnPhone({
    ...options,
    temperature: 0.1,
    prompt: `${options.prompt}\n\nReply with ONLY one valid JSON object. No explanation, no markdown.`,
  });
  const second = extractJson<T>(retry);
  if (second) return second;
  throw new Error('The offline AI answer could not be read. Please try again.');
}

export function extractJson<T>(raw: string): Partial<T> | null {
  const text = raw.replace(/```(?:json)?/gi, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  const candidate = text.slice(start, end + 1);
  try {
    return JSON.parse(candidate) as Partial<T>;
  } catch {
    try {
      // Common small-model slip: trailing commas.
      return JSON.parse(candidate.replace(/,\s*([}\]])/g, '$1')) as Partial<T>;
    } catch {
      return null;
    }
  }
}

// --------------------------------------------------------------- warm-up

let warming: Promise<void> | null = null;

const BACKEND_KEY = 'urbankisan:ai-backend';
type Backend = 'gpu' | 'cpu';

/** The faster chip on this phone, measured once (GPU wins on flagships, CPU often on mid-range phones). */
export function preferredBackend(): Backend | null {
  const value = localStorage.getItem(BACKEND_KEY);
  return value === 'gpu' || value === 'cpu' ? value : null;
}

async function timeShortAnswer(gpu: boolean): Promise<number> {
  await OfflineAi.load({ gpu });
  const started = Date.now();
  await OfflineAi.generate({
    requestId: `speedtest-${Date.now()}`,
    system: 'You are a farming assistant. Short simple sentences.',
    prompt: 'How often should I water tomato plants in pots?',
    history: [],
    temperature: 0.2,
    maxTokens: 48,
  });
  return Date.now() - started;
}

/**
 * Loads the model on this phone's faster chip. The first time, it times a short answer on
 * the GPU and on the CPU (about 20 s, once) and remembers the winner.
 */
export async function loadPhoneAi(): Promise<{ loaded: boolean; backend: string }> {
  const known = preferredBackend();
  if (known) return OfflineAi.load({ gpu: known === 'gpu' });
  try {
    const gpuMs = await timeShortAnswer(true);
    const cpuMs = await timeShortAnswer(false);
    const best: Backend = gpuMs < cpuMs ? 'gpu' : 'cpu';
    localStorage.setItem(BACKEND_KEY, best);
    console.info(`[OfflineAi] speed test: gpu ${gpuMs} ms, cpu ${cpuMs} ms -> ${best}`);
    return OfflineAi.load({ gpu: best === 'gpu' });
  } catch (err) {
    console.warn('[OfflineAi] speed test failed, using default', err);
    return OfflineAi.load();
  }
}

/**
 * Loads the phone model in the background so the first offline answer does not wait
 * 10-20 s for it. Only when the model is downloaded, the mode is not "cloud", and
 * either the farmer chose "phone", the phone is offline, or it has RAM to spare.
 */
export function warmUpPhoneAi(): Promise<void> {
  if (!isNativeApp || getAiMode() === 'cloud') return Promise.resolve();
  if (warming) return warming;
  warming = (async () => {
    try {
      const status = await OfflineAi.status();
      cachedReady = status.modelPresent;
      if (!status.modelPresent || status.loaded || status.loading) return;
      const roomy = !status.deviceRamMb || status.deviceRamMb >= 6000;
      if (getAiMode() !== 'phone' && navigator.onLine && !roomy) return;
      await loadPhoneAi();
    } catch (err) {
      console.warn('[OfflineAi] warm-up skipped', err);
    } finally {
      warming = null;
    }
  })();
  return warming;
}

/**
 * While online, makes sure Android can hear "Hey Kisan" (English India pack) and Hindi
 * with no internet later. Telugu has no Android offline pack; the phone model hears it.
 */
export async function ensureOfflineSpeechPacks(): Promise<void> {
  if (!isNativeApp || !navigator.onLine) return;
  const language = localStorage.getItem('urbankisan_lang');
  const locales = language === 'hi' ? ['en-IN', 'hi-IN'] : ['en-IN'];
  for (const locale of locales) {
    try {
      const status = await OfflineAi.speechPackStatus({ locale });
      if (status.supported && !status.installed && !status.pending) {
        await OfflineAi.downloadSpeechPack({ locale });
      }
    } catch {
      // Older Android: the wake word works online only.
    }
  }
}

/** Call once at app start: warm up after the first screen, and again whenever the phone goes offline. */
export function schedulePhoneAiWarmUp(): void {
  if (!isNativeApp) return;
  window.setTimeout(() => void ensureOfflineSpeechPacks(), 8000);
  window.addEventListener('online', () => void ensureOfflineSpeechPacks());
  window.setTimeout(() => void warmUpPhoneAi(), 4000);
  window.addEventListener('offline', () => void warmUpPhoneAi());
}
