/**
 * Network bridge for the Android app.
 *
 * The app's screens are now bundled inside the APK (they open with no internet), so
 * every relative "/api/..." call is sent to the UrbanKisan server here. On top of that:
 *  - good GET answers are saved on the phone and shown again when offline;
 *  - AI requests go to the phone's own model (Gemma) when offline, when the farmer chose
 *    "Phone AI", or when Gemini fails; otherwise Gemini answers as before.
 * In a normal browser nothing is patched.
 */
import { isNativeApp } from '../native/platform';
import { getAiMode, isPhoneAiReady, shouldUsePhoneAi } from './offlineAi';
// The offline AI handlers and the bundled crop guide load only when first needed,
// so they do not slow down the first screen.
const handlers = () => import('./handlers');
const knowledge = () => import('./knowledge');
import { readCachedText, writeCachedText, readCachedAnyLanguage, clearCachedPrefix } from './responseCache';
import type { CropGuideItem } from '../types';

const DEFAULT_ORIGIN = 'https://urbankisan-ai.onrender.com';

/** Where the app's server lives ("" in the browser: same origin as the page). */
export const API_ORIGIN: string = isNativeApp
  ? ((import.meta.env.VITE_API_ORIGIN as string | undefined) || DEFAULT_ORIGIN).replace(/\/+$/, '')
  : '';

/** Absolute URL for an /api path in the app, unchanged in the browser. */
export function apiUrl(path: string): string {
  return path.startsWith('/api/') ? `${API_ORIGIN}${path}` : path;
}

/** ws(s)://host for the live voice socket. */
export function apiSocketUrl(path: string): string {
  if (!API_ORIGIN) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}${path}`;
  }
  return `${API_ORIGIN.replace(/^http/, 'ws')}${path}`;
}

type Json = Record<string, unknown>;
type AiHandler = (body: Json) => Promise<unknown>;

const AI_ROUTES: Record<string, AiHandler> = {
  '/api/farmer/ai/scan': async (body) => (await handlers()).offlinePlantScan(body),
  '/api/farmer/ai/sow-advice': async (body) => (await handlers()).offlineSowAdvice(body),
  '/api/farmer/ai/sell-advice': async (body) => (await handlers()).offlineSellAdvice(body),
  '/api/farmer/ai/space-plan': async (body) => (await handlers()).offlineSpacePlan(body),
  '/api/public-ai/ask': async (body) => (await handlers()).offlineAskRoute(body),
};

export type AiSource = 'phone' | 'cloud';

function announceSource(source: AiSource, path: string) {
  window.dispatchEvent(new CustomEvent('urbankisan:ai-source', { detail: { source, path } }));
}

const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...extra },
  });

const OFFLINE_ERROR =
  'No internet connection. This needs internet — please try again when you are online. (ఇంటర్నెట్ లేదు. ఆన్‌లైన్‌లో ఉన్నప్పుడు మళ్ళీ ప్రయత్నించండి.)';

async function runOnPhone(path: string, handler: AiHandler, body: Json): Promise<Response> {
  try {
    const data = await handler(body);
    announceSource('phone', path);
    return json(data, 200, { 'X-UrbanKisan-AI': 'phone' });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'The offline AI could not answer.' }, 502);
  }
}

/** Offline answers for GET routes: saved copy first, then the bundled crop guide. */
async function offlineGet(path: string, search: string): Promise<Response> {
  const cached = readCachedAnyLanguage(path + search);
  if (cached) return new Response(cached.body, { status: 200, headers: { 'Content-Type': 'application/json', 'X-UrbanKisan-Cache': String(cached.savedAt) } });

  if (path === '/api/farmer/crop-guide') {
    const params = new URLSearchParams(search);
    const q = (params.get('q') || '').trim().toLowerCase();
    const season = params.get('season');
    let crops = (await knowledge()).getCropCatalog();
    if (season === 'summer' || season === 'monsoon' || season === 'winter') {
      crops = crops.filter((c) => c.season === season || c.seasons?.includes(season));
    }
    if (q) {
      crops = crops.filter((c) => [c.slug, c.name.en, c.name.te, c.name.hi].some((n) => n.toLowerCase().includes(q)));
    }
    return json({ crops });
  }
  const guide = path.match(/^\/api\/farmer\/crop-guide\/([^/]+)$/);
  if (guide) {
    const id = decodeURIComponent(guide[1]);
    const crop = (await knowledge()).getCropCatalog().find((c) => c.id === id || c.slug === id);
    return crop ? json({ crop }) : json({ error: 'Crop guide not found.' }, 404);
  }
  if (path === '/api/farmer/fertilizers') return json({ fertilizers: (await handlers()).offlineFertilizerCatalog() });
  if (path === '/api/farmer/notifications/unread-count') return json({ count: 0, unreadCount: 0 });
  if (path === '/api/farmer/my-crops' || path === '/api/farmer/scans' || path === '/api/farmer/sell-profit/history') {
    return json({ crops: [], myCrops: [], scans: [], history: [], items: [], notifications: [] });
  }
  return json({ error: OFFLINE_ERROR, offline: true }, 503);
}

function authorizationOf(init?: RequestInit): string | undefined {
  const headers = new Headers(init?.headers);
  return headers.get('Authorization') || undefined;
}

function readBody(init?: RequestInit): Json {
  if (typeof init?.body !== 'string') return {};
  try {
    return JSON.parse(init.body) as Json;
  } catch {
    return {};
  }
}

import { canQueue, flushOutbox, queueWrite } from './outbox';

let installed = false;
let primedFor = '';

/**
 * Right after login (and whenever the internet comes back) quietly saves every farmer
 * page, so all of them open offline later, even pages the farmer never visited online.
 */
export async function primeOfflineCache(token: string, language: string): Promise<void> {
  if (!isNativeApp || !navigator.onLine || !token) return;
  const stamp = `${token.slice(-12)}:${language}:${new Date().toISOString().slice(0, 13)}`;
  if (primedFor === stamp) return; // at most once an hour per farmer and language
  primedFor = stamp;
  const lang = encodeURIComponent(language);
  const pages = [
    `/api/farmer/dashboard?lang=${lang}`,
    `/api/farmer/weather?lang=${lang}`,
    `/api/farmer/prices?lang=${lang}`,
    '/api/farmer/my-crops',
    '/api/farmer/crops',
    '/api/farmer/crop-guide',
    '/api/farmer/fertilizers',
    '/api/farmer/notifications',
    '/api/farmer/scans',
    '/api/farmer/sell-profit/history',
  ];
  for (const page of pages) {
    try {
      // Goes through the bridge above, which saves each good answer.
      await window.fetch(page, { headers: { Authorization: `Bearer ${token}` } });
    } catch {
      // Best effort: skip a page that fails.
    }
  }
}

/** Logout: remove the farmer's saved pages from this phone. */
export function forgetFarmerPages(): void {
  primedFor = '';
  clearCachedPrefix('/api/farmer/');
}

/**
 * The free server sleeps after ~15 minutes and needs ~30 s to wake. Wake it as soon as the
 * app opens (while the farmer is still looking at the first screen) and keep it awake
 * while the app is in use, so "Kisan" answers fast.
 */
function keepServerAwake(nativeFetch: typeof fetch): void {
  const ping = () => {
    if (!navigator.onLine || document.hidden) return;
    void nativeFetch(`${API_ORIGIN}/api/health`, { cache: 'no-store' }).catch(() => undefined);
  };
  ping();
  window.setInterval(ping, 10 * 60 * 1000);
  window.addEventListener('online', ping);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) ping();
  });
}

export function installApiBridge(): void {
  if (!isNativeApp || installed) return;
  installed = true;
  const nativeFetch = window.fetch.bind(window);
  keepServerAwake(nativeFetch);
  // Send changes saved while offline: now (if online) and whenever the internet returns.
  const flush = () => void flushOutbox(nativeFetch, API_ORIGIN);
  window.setTimeout(flush, 3000);
  window.addEventListener('online', () => window.setTimeout(flush, 1500));

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    let path: string;
    let search = '';
    if (rawUrl.startsWith('/api/')) {
      const parsed = new URL(rawUrl, 'https://app.local');
      path = parsed.pathname;
      search = parsed.search;
    } else if (API_ORIGIN && rawUrl.startsWith(`${API_ORIGIN}/api/`)) {
      const parsed = new URL(rawUrl);
      path = parsed.pathname;
      search = parsed.search;
    } else {
      return nativeFetch(input, init);
    }

    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const target = `${API_ORIGIN}${path}${search}`;
    const aiHandler = method === 'POST' ? AI_ROUTES[path] : undefined;

    if (aiHandler && (await shouldUsePhoneAi())) {
      return runOnPhone(path, aiHandler, readBody(init));
    }

    // Phone says it has no network at all: answer from the phone straight away.
    if (!navigator.onLine) {
      if (aiHandler && getAiMode() !== 'cloud' && (await isPhoneAiReady())) return runOnPhone(path, aiHandler, readBody(init));
      if (method === 'GET') return offlineGet(path, search);
      if (canQueue(method, path)) return queueWrite(method, path, typeof init?.body === 'string' ? init.body : undefined, authorizationOf(init));
      return json({ error: OFFLINE_ERROR, offline: true }, 503);
    }

    try {
      const signal = init?.signal ?? AbortSignal.timeout(aiHandler ? 45_000 : 15_000);
      const response = await nativeFetch(input instanceof Request ? new Request(target, input) : target, { ...init, signal });

      if (method === 'GET' && response.ok) {
        const copy = response.clone();
        void copy.text().then((body) => {
          writeCachedText(path + search, body);
          if (path === '/api/farmer/crop-guide' && !search.includes('q=')) {
            try {
              const crops = (JSON.parse(body) as { crops?: CropGuideItem[] }).crops || [];
              void knowledge().then((k) => k.rememberServerCatalog(crops));
            } catch {
              // Ignore a malformed body.
            }
          }
        });
      }

      // Server waking up or failing (Render returns 502 while it starts): show the saved copy.
      if (method === 'GET' && response.status >= 500 && readCachedAnyLanguage(path + search)) {
        return offlineGet(path, search);
      }

      // Gemini failed (quota, outage): let the phone answer instead.
      if (aiHandler && response.status >= 500 && getAiMode() !== 'cloud' && (await isPhoneAiReady())) {
        return runOnPhone(path, aiHandler, readBody(init));
      }
      if (aiHandler && response.ok) announceSource('cloud', path);
      return response;
    } catch (err) {
      if (init?.signal?.aborted) throw err;
      if (aiHandler && getAiMode() !== 'cloud' && (await isPhoneAiReady())) return runOnPhone(path, aiHandler, readBody(init));
      if (method === 'GET') return offlineGet(path, search);
      if (canQueue(method, path)) return queueWrite(method, path, typeof init?.body === 'string' ? init.body : undefined, authorizationOf(init));
      return json({ error: OFFLINE_ERROR, offline: true }, 503);
    }
  };
}
