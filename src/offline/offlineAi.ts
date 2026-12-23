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
      await OfflineAi.load({ gpu: true });
    } catch (err) {
      console.warn('[OfflineAi] warm-up skipped', err);
    } finally {
      warming = null;
    }
  })();
  return warming;
}

/** Call once at app start: warm up after the first screen, and again whenever the phone goes offline. */
export function schedulePhoneAiWarmUp(): void {
  if (!isNativeApp) return;
  window.setTimeout(() => void warmUpPhoneAi(), 4000);
  window.addEventListener('offline', () => void warmUpPhoneAi());
}
