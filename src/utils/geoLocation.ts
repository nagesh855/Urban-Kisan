/**
 * The farmer's current position (browser GPS) and a readable place name for it
 * ("Locality, District, State"), used to fill the registration location automatically
 * and to keep the weather alerts following the farmer's real place.
 */

export interface DetectedPlace {
  latitude: number;
  longitude: number;
  /** e.g. "Vijayawada, NTR district, Andhra Pradesh"; coordinates when no name is found. */
  label: string;
}

export function getCurrentPosition(timeoutMs = 10000): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('unsupported'));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: timeoutMs,
      maximumAge: 5 * 60 * 1000,
    });
  });
}

/** Place name for coordinates (BigDataCloud's free client-side reverse geocoder). */
export async function placeNameFor(latitude: number, longitude: number): Promise<string> {
  const fallback = `${latitude.toFixed(3)}, ${longitude.toFixed(3)}`;
  try {
    const url = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client');
    url.searchParams.set('latitude', String(latitude));
    url.searchParams.set('longitude', String(longitude));
    url.searchParams.set('localityLanguage', 'en');
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return fallback;
    const data = (await res.json()) as {
      city?: string;
      locality?: string;
      principalSubdivision?: string;
      localityInfo?: { administrative?: Array<{ name?: string; adminLevel?: number }> };
    };
    const district = (data.localityInfo?.administrative || []).find(
      (item) => item.adminLevel === 5 && item.name
    )?.name;
    const place = data.locality || data.city;
    const parts = [place, district, data.principalSubdivision].filter(
      (part, index, all): part is string => !!part && all.indexOf(part) === index
    );
    return parts.length ? parts.join(', ').slice(0, 100) : fallback;
  } catch {
    return fallback;
  }
}

export async function detectPlace(): Promise<DetectedPlace & { accuracyM: number }> {
  const position = await getCurrentPosition();
  const { latitude, longitude, accuracy } = position.coords;
  return { latitude, longitude, accuracyM: Math.round(accuracy), label: await placeNameFor(latitude, longitude) };
}

/** GPS fixes worse than this (laptops, network location) are only approximate. */
export const APPROXIMATE_ACCURACY_M = 1000;

export interface PlaceSuggestion {
  latitude: number;
  longitude: number;
  /** "Gajuwaka, Visakhapatnam, Andhra Pradesh" */
  label: string;
}

// "West Godāvari District" -> "West Godavari"
const plainName = (value?: string) =>
  (value || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+district$/i, '').trim();
const simple = (value?: string) => plainName(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function joinLabel(parts: Array<string | undefined>): string {
  const seen = new Set<string>();
  return parts
    .map(plainName)
    .filter((part) => part && !seen.has(part.toLowerCase()) && seen.add(part.toLowerCase()))
    .join(', ');
}

/**
 * Places matching what the farmer typed ("Madhapur, Hyderabad"), best first, Indian
 * places only when there are any. Open-Meteo matches one name, so the first part is
 * searched and the rest ("Hyderabad", a district or state) ranks the results.
 */
async function searchOpenMeteo(query: string): Promise<PlaceSuggestion[]> {
  const parts = query.split(',').map((part) => part.trim()).filter(Boolean);
  const name = parts[0];
  if (!name || name.length < 2) return [];
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', name);
  url.searchParams.set('count', '10');
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');
  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(6000) });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    results?: Array<{ latitude: number; longitude: number; name: string; admin1?: string; admin2?: string; admin3?: string; country_code?: string }>;
  };
  const results = data.results || [];
  const indian = results.filter((r) => r.country_code === 'IN');
  const pool = indian.length ? indian : results;
  const hints = parts.slice(1).map(simple).filter(Boolean);
  const score = (r: (typeof pool)[number]) =>
    hints.filter((hint) => [r.admin1, r.admin2, r.admin3].some((admin) => simple(admin).includes(hint) || (simple(admin) && hint.includes(simple(admin))))).length;
  return pool
    .map((r, index) => ({ r, index, s: score(r) }))
    .sort((a, b) => b.s - a.s || a.index - b.index)
    .slice(0, 5)
    .map(({ r }) => ({ latitude: r.latitude, longitude: r.longitude, label: joinLabel([r.name, r.admin3, r.admin2, r.admin1]) }));
}

/**
 * OpenStreetMap search: knows small villages and Telugu / Hindi script. Used only when
 * the farmer asks to search (Enter / search button), not on every key: its free service
 * allows about one request a second.
 */
async function searchNominatim(query: string): Promise<PlaceSuggestion[]> {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('countrycodes', 'in');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('limit', '5');
  url.searchParams.set('accept-language', 'en');
  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return [];
  const data = (await res.json()) as Array<{
    lat: string;
    lon: string;
    name?: string;
    address?: Record<string, string | undefined>;
  }>;
  return data.map((item) => {
    const a = item.address || {};
    const place = a.village || a.hamlet || a.suburb || a.town || a.city || a.municipality || item.name;
    return {
      latitude: Number(item.lat),
      longitude: Number(item.lon),
      label: joinLabel([place, a.city && a.city !== place ? a.city : undefined, a.state_district || a.county, a.state]),
    };
  });
}

/** Search typed place names. `thorough` (an explicit search) also asks OpenStreetMap. */
export async function searchPlaces(query: string, thorough = false): Promise<PlaceSuggestion[]> {
  const clean = query.trim();
  if (clean.length < 3) return [];
  try {
    const quick = await searchOpenMeteo(clean);
    if (quick.length || !thorough) return quick;
  } catch {
    if (!thorough) return [];
  }
  try {
    return await searchNominatim(clean);
  } catch {
    return [];
  }
}

/** True when the browser has already been allowed to share the location (no prompt needed). */
export async function locationPermissionGranted(): Promise<boolean> {
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
    return status.state === 'granted';
  } catch {
    return false;
  }
}

/** Distance in km between two coordinates. */
export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}
