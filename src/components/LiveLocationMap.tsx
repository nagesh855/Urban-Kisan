/**
 * Live map for choosing the farmer's location (OpenStreetMap tiles via Leaflet, no key).
 *
 * - Follows the phone's GPS in real time while `follow` is on: the pin and the accuracy
 *   circle move as the farmer moves.
 * - A place searched in the City / Locality box (`target`) moves the pin there.
 * - The farmer can drag the pin or tap the map to set the exact farm spot; that turns
 *   follow off until "Follow my live location" is pressed.
 * - A rough fix (laptop / network location, ±km) is shown zoomed out with an amber badge,
 *   instead of pretending to know the street.
 * - Every real change (a move of more than ~30 m, or a manual pick) is reported with a
 *   readable place name, so the City / Locality field stays in step with the map.
 */
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair } from 'lucide-react';
import type { LanguageCode } from '../types';
import { APPROXIMATE_ACCURACY_M, distanceKm, placeNameFor } from '../utils/geoLocation';

export interface PickedLocation {
  latitude: number;
  longitude: number;
  label: string;
  source: 'gps' | 'manual';
  /** GPS accuracy in metres (only for source 'gps'). */
  accuracyM?: number;
}

export interface MapTarget {
  latitude: number;
  longitude: number;
  /** Changes on every search pick, so picking the same place again still moves the map. */
  nonce: number;
}

const MAP_TEXT: Record<LanguageCode, { hint: string; follow: string; live: string; accuracy: string; noGps: string }> = {
  te: {
    hint: 'పిన్‌ను లాగండి లేదా మ్యాప్‌పై తాకి మీ పొలం సరైన స్థానం ఎంచుకోండి.',
    follow: 'నా లైవ్ లొకేషన్ చూపించు',
    live: 'లైవ్',
    accuracy: 'ఖచ్చితత్వం',
    noGps: 'GPS అందడం లేదు. పైన మీ ఊరి పేరు వెతకండి లేదా మ్యాప్‌పై తాకి మీ స్థానం ఎంచుకోండి.',
  },
  hi: {
    hint: 'पिन खींचें या मैप पर टैप करके अपने खेत की सही जगह चुनें।',
    follow: 'मेरी लाइव लोकेशन दिखाएं',
    live: 'लाइव',
    accuracy: 'सटीकता',
    noGps: 'GPS नहीं मिल रहा। ऊपर अपने गांव का नाम खोजें या मैप पर टैप करके जगह चुनें।',
  },
  en: {
    hint: 'Drag the pin or tap the map to set your exact farm location.',
    follow: 'Follow my live location',
    live: 'Live',
    accuracy: 'Accuracy',
    noGps: 'GPS is not available. Search your village above or tap the map to choose your location.',
  },
};

const INDIA_CENTER: L.LatLngExpression = [20.59, 78.96];
const MOVE_THRESHOLD_KM = 0.03;

// A CSS pin (Leaflet's default image icons break under bundlers).
const pinIcon = L.divIcon({
  className: '',
  html: '<div style="width:26px;height:26px;border-radius:50% 50% 50% 0;background:#15803d;border:3px solid #fff;transform:rotate(-45deg);box-shadow:0 2px 6px rgba(0,0,0,.35)"></div>',
  iconSize: [26, 26],
  iconAnchor: [13, 26],
});

const formatAccuracy = (m: number) => (m >= 1000 ? `${Math.round(m / 1000)} km` : `${m} m`);

export function LiveLocationMap(props: {
  language: LanguageCode;
  /** Where to start (e.g. the position already detected). */
  initial?: { latitude: number; longitude: number } | null;
  /** Follow the live GPS position. */
  follow: boolean;
  onFollowChange: (follow: boolean) => void;
  /** A place picked from the search; moves the pin there. */
  target?: MapTarget | null;
  onChange: (place: PickedLocation) => void;
}) {
  const text = MAP_TEXT[props.language] || MAP_TEXT.en;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const followRef = useRef(props.follow);
  const firstFixRef = useRef(true);
  const lastGpsRef = useRef<{ latitude: number; longitude: number; accuracy: number } | null>(null);
  const lastReportedRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const onChangeRef = useRef(props.onChange);
  onChangeRef.current = props.onChange;
  const onFollowChangeRef = useRef(props.onFollowChange);
  onFollowChangeRef.current = props.onFollowChange;
  const reportSeq = useRef(0);

  const [accuracyM, setAccuracyM] = useState<number | null>(null);
  const [gpsFailed, setGpsFailed] = useState(false);

  /** Names the place and tells the parent; a newer report wins over a slower older one. */
  const report = async (latitude: number, longitude: number, source: PickedLocation['source'], accuracy?: number) => {
    const last = lastReportedRef.current;
    if (source === 'gps' && last && distanceKm(last.latitude, last.longitude, latitude, longitude) < MOVE_THRESHOLD_KM) return;
    lastReportedRef.current = { latitude, longitude };
    const seq = ++reportSeq.current;
    const label = await placeNameFor(latitude, longitude);
    if (seq === reportSeq.current) {
      onChangeRef.current({ latitude, longitude, label, source, accuracyM: accuracy === undefined ? undefined : Math.round(accuracy) });
    }
  };

  const showCircle = (visible: boolean) =>
    circleRef.current?.setStyle(visible ? { opacity: 1, fillOpacity: 0.1 } : { opacity: 0, fillOpacity: 0 });

  const placePin = (latitude: number, longitude: number, accuracy?: number) => {
    const map = mapRef.current;
    if (!map) return;
    const at: L.LatLngExpression = [latitude, longitude];
    if (!markerRef.current) {
      markerRef.current = L.marker(at, { icon: pinIcon, draggable: true, autoPan: true }).addTo(map);
      markerRef.current.on('dragend', () => {
        const pos = markerRef.current!.getLatLng();
        stopFollowing();
        void report(pos.lat, pos.lng, 'manual');
      });
    } else {
      markerRef.current.setLatLng(at);
    }
    if (typeof accuracy === 'number') {
      if (!circleRef.current) {
        circleRef.current = L.circle(at, { radius: accuracy, color: '#15803d', weight: 1, fillOpacity: 0.1, interactive: false }).addTo(map);
      } else {
        circleRef.current.setLatLng(at).setRadius(accuracy);
      }
      showCircle(true);
    }
  };

  /** Shows a GPS fix: street level when precise, zoomed out to the whole circle when rough. */
  const showGpsFix = (gps: { latitude: number; longitude: number; accuracy: number }, recenter: boolean) => {
    const map = mapRef.current;
    if (!map) return;
    placePin(gps.latitude, gps.longitude, gps.accuracy);
    if (gps.accuracy > APPROXIMATE_ACCURACY_M) {
      if (recenter && circleRef.current) map.fitBounds(circleRef.current.getBounds(), { maxZoom: 13, animate: true });
    } else if (recenter) {
      map.setView([gps.latitude, gps.longitude], 16, { animate: true });
    } else {
      map.panTo([gps.latitude, gps.longitude], { animate: true });
    }
  };

  const stopFollowing = () => {
    followRef.current = false;
    showCircle(false);
    onFollowChangeRef.current(false);
  };

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current) return;
    const start = props.target || props.initial;
    const map = L.map(containerRef.current, {
      center: start ? [start.latitude, start.longitude] : INDIA_CENTER,
      zoom: start ? 15 : 5,
      zoomControl: true,
      attributionControl: true,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);
    mapRef.current = map;
    if (start) {
      placePin(start.latitude, start.longitude);
      lastReportedRef.current = { latitude: start.latitude, longitude: start.longitude };
    }

    map.on('click', (event: L.LeafletMouseEvent) => {
      stopFollowing();
      placePin(event.latlng.lat, event.latlng.lng);
      void report(event.latlng.lat, event.latlng.lng, 'manual');
    });

    // The map may mount inside a just-revealed area: let it measure its real size.
    const sizeTimer = window.setTimeout(() => map.invalidateSize(), 150);

    // Real-time GPS.
    let watchId: number | null = null;
    if ('geolocation' in navigator) {
      watchId = navigator.geolocation.watchPosition(
        (position) => {
          const { latitude, longitude, accuracy } = position.coords;
          const gps = { latitude, longitude, accuracy };
          lastGpsRef.current = gps;
          setGpsFailed(false);
          setAccuracyM(Math.round(accuracy));
          if (!followRef.current) return;
          showGpsFix(gps, firstFixRef.current);
          firstFixRef.current = false;
          void report(latitude, longitude, 'gps', accuracy);
        },
        () => setGpsFailed(true),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
      );
    } else {
      setGpsFailed(true);
    }

    return () => {
      window.clearTimeout(sizeTimer);
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow switched by the parent (Detect button, typing) or the button on the map.
  useEffect(() => {
    followRef.current = props.follow;
    if (!props.follow) {
      showCircle(false);
      return;
    }
    const gps = lastGpsRef.current;
    if (gps) {
      showGpsFix(gps, true);
      lastReportedRef.current = null;
      void report(gps.latitude, gps.longitude, 'gps', gps.accuracy);
    } else {
      firstFixRef.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.follow]);

  // A place picked from the search box.
  useEffect(() => {
    const target = props.target;
    const map = mapRef.current;
    if (!target || !map) return;
    followRef.current = false;
    showCircle(false);
    placePin(target.latitude, target.longitude);
    map.setView([target.latitude, target.longitude], 15, { animate: true });
    // The parent already has this place's name; only a later move is reported.
    lastReportedRef.current = { latitude: target.latitude, longitude: target.longitude };
    reportSeq.current++;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.target?.nonce]);

  const rough = props.follow && accuracyM !== null && accuracyM > APPROXIMATE_ACCURACY_M;
  // A rough fix is explained above the map by the form; the amber badge marks it here.
  const message = gpsFailed ? text.noGps : text.hint;

  return (
    <div className="mt-3">
      {/* isolate keeps Leaflet's z-indexes below the app header and the voice avatar. */}
      <div className="relative isolate overflow-hidden rounded-2xl border border-emerald-950/10">
        <div ref={containerRef} className="h-64 w-full bg-[#f3ece3]" role="application" aria-label={text.hint} />
        {props.follow && accuracyM !== null && (
          <span
            className={`pointer-events-none absolute right-2 top-2 z-[1000] inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold shadow ${
              rough ? 'text-amber-800' : 'text-[#15803d]'
            }`}
          >
            <span className={`h-2 w-2 animate-pulse rounded-full ${rough ? 'bg-amber-500' : 'bg-[#15803d]'}`} aria-hidden="true" />
            {text.live} · {text.accuracy} ±{formatAccuracy(accuracyM)}
          </span>
        )}
        {!props.follow && (
          <button
            type="button"
            onClick={() => props.onFollowChange(true)}
            className="absolute bottom-3 left-1/2 z-[1000] inline-flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-xl bg-white px-3 py-2 text-sm font-semibold text-[#2b1d14] shadow hover:bg-[#f3ece3]"
          >
            <Crosshair className="h-4 w-4 text-[#15803d]" aria-hidden="true" />
            {text.follow}
          </button>
        )}
      </div>
      <p role="status" className={`mt-1.5 text-sm ${gpsFailed ? 'text-amber-800' : 'text-[#6b5444]'}`}>
        {message}
      </p>
    </div>
  );
}
