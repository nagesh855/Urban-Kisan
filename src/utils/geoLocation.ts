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

export async function detectPlace(): Promise<DetectedPlace> {
  const position = await getCurrentPosition();
  const { latitude, longitude } = position.coords;
  return { latitude, longitude, label: await placeNameFor(latitude, longitude) };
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
