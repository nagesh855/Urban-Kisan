/**
 * Offline changes (Android app): when there is no internet, a farmer's changes such as
 * adding a crop, editing notes, reminders or marking notifications read are saved on the
 * phone and the page updates at once. When the internet comes back they are sent to the
 * server in the same order. Temporary ids of crops added offline are swapped for the
 * server's real ids before later changes to those crops are sent.
 */
import type { FarmerMyCropItem } from '../types';
import { readCachedJson, writeCachedText } from './responseCache';

const OUTBOX_KEY = 'urbankisan:outbox';
const ID_MAP_KEY = 'urbankisan:outbox-ids';
const MY_CROPS = '/api/farmer/my-crops';

interface QueuedWrite {
  id: string;
  method: string;
  path: string;
  body?: string;
  authorization?: string;
  queuedAt: number;
}

type Json = Record<string, unknown>;

function readOutbox(): QueuedWrite[] {
  try {
    const value = JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]') as QueuedWrite[];
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function writeOutbox(items: QueuedWrite[]): void {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
  } catch {
    // Storage full: the change stays only on screen.
  }
}

export function pendingChanges(): number {
  return readOutbox().length;
}

/** Writes that can wait for the internet. Logins, admin work and AI requests cannot. */
export function canQueue(method: string, path: string): boolean {
  if (method === 'GET') return false;
  if (path.startsWith('/api/farmer/ai/')) return false;
  if (path === '/api/farmer/push/subscribe') return false;
  return path.startsWith('/api/farmer/') || path === '/api/auth/language';
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'X-UrbanKisan-Queued': '1' },
  });

function cachedMyCrops(): FarmerMyCropItem[] {
  return readCachedJson<{ myCrops?: FarmerMyCropItem[] }>(MY_CROPS)?.myCrops || [];
}

function saveMyCrops(items: FarmerMyCropItem[]): void {
  writeCachedText(MY_CROPS, JSON.stringify({ myCrops: items }));
}

function parse(body?: string): Json {
  try {
    return body ? (JSON.parse(body) as Json) : {};
  } catch {
    return {};
  }
}

/** Saves the change for later and answers the page the way the server would. */
export async function queueWrite(method: string, path: string, body: string | undefined, authorization: string | undefined): Promise<Response> {
  const data = parse(body);
  const now = new Date().toISOString();
  let reply: Response = json({ ok: true, queued: true, offline: true }, 202);

  if (method === 'POST' && path === MY_CROPS) {
    // Loaded only now, so the crop guide stays out of the first download.
    const { findCrop } = await import('./knowledge');
    const guide = findCrop(String(data.cropGuideId || ''));
    if (!guide) return json({ error: 'Crop not found in the offline crop guide.' }, 404);
    const sowingDate = /^\d{4}-\d{2}-\d{2}$/.test(String(data.sowingDate || '')) ? String(data.sowingDate) : now.slice(0, 10);
    const daysSince = Math.max(0, Math.floor((Date.now() - new Date(sowingDate).getTime()) / 86_400_000));
    const tempId = `offline-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const item: FarmerMyCropItem = {
      id: tempId,
      farmerId: '',
      cropGuideId: guide.id,
      cropName: guide.name,
      season: guide.season,
      imageUrl: guide.imageUrl,
      iconKey: guide.iconKey,
      sowingDate,
      daysToHarvest: guide.daysToHarvest,
      daysLeftToHarvest: Math.max(0, guide.daysToHarvest - daysSince),
      notes: typeof data.notes === 'string' ? data.notes : '',
      wateringReminderEnabled: false,
      fertilizerReminderEnabled: false,
      createdAt: now,
      updatedAt: now,
    };
    saveMyCrops([item, ...cachedMyCrops()]);
    data.__tempId = tempId;
    reply = json({ myCrop: item, queued: true }, 201);
  } else {
    const crop = path.match(/^\/api\/farmer\/my-crops\/([^/]+)$/);
    if (crop && method === 'PATCH') {
      const id = decodeURIComponent(crop[1]);
      let updated: FarmerMyCropItem | undefined;
      saveMyCrops(
        cachedMyCrops().map((item) => {
          if (item.id !== id) return item;
          updated = {
            ...item,
            ...(typeof data.notes === 'string' ? { notes: data.notes } : {}),
            ...(typeof data.sowingDate === 'string' ? { sowingDate: data.sowingDate } : {}),
            ...(typeof data.wateringReminderEnabled === 'boolean' ? { wateringReminderEnabled: data.wateringReminderEnabled } : {}),
            ...(typeof data.fertilizerReminderEnabled === 'boolean' ? { fertilizerReminderEnabled: data.fertilizerReminderEnabled } : {}),
            updatedAt: now,
          };
          return updated;
        })
      );
      reply = updated ? json({ myCrop: updated, notificationCreated: false, queued: true }) : json({ error: 'Tracked crop not found.' }, 404);
    } else if (crop && method === 'DELETE') {
      const id = decodeURIComponent(crop[1]);
      saveMyCrops(cachedMyCrops().filter((item) => item.id !== id));
      reply = json({ deleted: true, queued: true });
    }
  }

  const items = readOutbox();
  items.push({
    id: `${Date.now()}-${items.length}`,
    method,
    path,
    body: Object.keys(data).length ? JSON.stringify(data) : body,
    authorization,
    queuedAt: Date.now(),
  });
  writeOutbox(items);
  return reply;
}

let flushing = false;

/**
 * Sends saved changes in order once online. Stops at the first network/server failure
 * (tries again later); drops a change the server rejects (4xx) so it cannot block the rest.
 */
export async function flushOutbox(send: typeof fetch, origin: string): Promise<number> {
  if (flushing || !navigator.onLine) return 0;
  flushing = true;
  let sent = 0;
  try {
    let ids: Record<string, string> = {};
    try {
      ids = JSON.parse(localStorage.getItem(ID_MAP_KEY) || '{}') as Record<string, string>;
    } catch {
      ids = {};
    }
    for (;;) {
      const [next] = readOutbox();
      if (!next) break;
      const path = next.path.replace(/offline-[\w-]+/g, (temp) => ids[temp] || temp);
      if (/offline-[\w-]+/.test(path)) {
        // Refers to a crop whose "add" never reached the server: nothing to change.
        writeOutbox(readOutbox().slice(1));
        continue;
      }
      const data = parse(next.body);
      const tempId = typeof data.__tempId === 'string' ? data.__tempId : '';
      delete data.__tempId;
      let response: Response;
      try {
        response = await send(`${origin}${path}`, {
          method: next.method,
          headers: {
            'Content-Type': 'application/json',
            ...(next.authorization ? { Authorization: next.authorization } : {}),
          },
          body: next.method === 'DELETE' ? undefined : JSON.stringify(data),
          signal: AbortSignal.timeout(20_000),
        });
      } catch {
        break; // still offline or the server is waking up: retry later
      }
      if (response.status >= 500) break;
      if (response.ok && tempId) {
        const created = (await response.json().catch(() => ({}))) as { myCrop?: { id?: string } };
        if (created.myCrop?.id) {
          ids[tempId] = created.myCrop.id;
          localStorage.setItem(ID_MAP_KEY, JSON.stringify(ids));
        }
      }
      writeOutbox(readOutbox().slice(1));
      sent += 1;
    }
    if (!readOutbox().length) localStorage.removeItem(ID_MAP_KEY);
  } finally {
    flushing = false;
  }
  return sent;
}
