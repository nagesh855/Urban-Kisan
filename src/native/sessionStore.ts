/** Saved login for the Android app (Capacitor Preferences = app-private storage). */
import { Preferences } from '@capacitor/preferences';
import type { PublicUser } from '../types';

const KEY = 'urbankisan.session';

export interface StoredSession {
  token: string;
  user: PublicUser;
}

export async function loadStoredSession(): Promise<StoredSession | null> {
  try {
    const { value } = await Preferences.get({ key: KEY });
    if (!value) return null;
    const parsed = JSON.parse(value) as Partial<StoredSession>;
    return typeof parsed.token === 'string' && parsed.user ? { token: parsed.token, user: parsed.user } : null;
  } catch {
    return null;
  }
}

export async function saveStoredSession(session: StoredSession): Promise<void> {
  await Preferences.set({ key: KEY, value: JSON.stringify(session) }).catch(() => undefined);
}

export async function clearStoredSession(): Promise<void> {
  await Preferences.remove({ key: KEY }).catch(() => undefined);
}
