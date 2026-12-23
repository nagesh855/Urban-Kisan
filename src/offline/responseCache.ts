/**
 * Last good server answers, saved on the phone so pages still show data offline
 * (crop guide, my crops, prices, weather, notifications...).
 */
const PREFIX = 'urbankisan:cache:';
const MAX_ENTRY_CHARS = 300_000; // skip huge payloads (e.g. scan history photos)

/** Cache key: path + query, without the server origin. */
export function cacheKey(url: string): string {
  try {
    const parsed = new URL(url, 'https://app.local');
    return parsed.pathname + parsed.search;
  } catch {
    return url;
  }
}

export function writeCachedText(url: string, body: string): void {
  if (body.length > MAX_ENTRY_CHARS) return;
  const key = PREFIX + cacheKey(url);
  const value = JSON.stringify({ savedAt: Date.now(), body });
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage full: drop the oldest half of the cache and try once more.
    pruneCache();
    try {
      localStorage.setItem(key, value);
    } catch {
      // Give up quietly: caching is best-effort.
    }
  }
}

export function readCachedText(url: string): { body: string; savedAt: number } | null {
  try {
    const raw = localStorage.getItem(PREFIX + cacheKey(url));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt: number; body: string };
    return typeof parsed.body === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export function readCachedJson<T>(url: string): T | null {
  const hit = readCachedText(url);
  if (!hit) return null;
  try {
    return JSON.parse(hit.body) as T;
  } catch {
    return null;
  }
}

function pruneCache(): void {
  const entries: Array<{ key: string; savedAt: number }> = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key?.startsWith(PREFIX)) continue;
    try {
      entries.push({ key, savedAt: (JSON.parse(localStorage.getItem(key) || '{}') as { savedAt?: number }).savedAt || 0 });
    } catch {
      entries.push({ key, savedAt: 0 });
    }
  }
  entries.sort((a, b) => a.savedAt - b.savedAt);
  entries.slice(0, Math.ceil(entries.length / 2)).forEach((entry) => localStorage.removeItem(entry.key));
}
