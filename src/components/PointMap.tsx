/**
 * A small read-only map with one or two pins (OpenStreetMap via Leaflet).
 * Used for shared locations in chat and for a farmer's location on the buyer dashboard.
 * Load it lazily: Leaflet is large.
 */
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface MapPoint {
  latitude: number;
  longitude: number;
  label?: string;
  /** 'main' is green (the place being shown), 'me' is blue (the viewer). */
  tone?: 'main' | 'me';
}

const pin = (color: string) =>
  L.divIcon({
    className: '',
    html: `<div style="width:24px;height:24px;border-radius:50% 50% 50% 0;background:${color};border:3px solid #fff;transform:rotate(-45deg);box-shadow:0 2px 6px rgba(0,0,0,.35)"></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 24],
    popupAnchor: [0, -22],
  });

export default function PointMap({ points, height = 180, zoom = 13 }: { points: MapPoint[]; height?: number; zoom?: number }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const key = points.map((p) => `${p.latitude.toFixed(5)},${p.longitude.toFixed(5)}`).join('|');

  useEffect(() => {
    const el = containerRef.current;
    if (!el || points.length === 0) return;
    const map = L.map(el, { zoomControl: true, attributionControl: true, scrollWheelZoom: false, dragging: !L.Browser.mobile || points.length > 1 });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);
    const latLngs: L.LatLngExpression[] = [];
    for (const point of points) {
      const latLng: L.LatLngExpression = [point.latitude, point.longitude];
      latLngs.push(latLng);
      const marker = L.marker(latLng, { icon: pin(point.tone === 'me' ? '#2563eb' : '#15803d'), keyboard: false }).addTo(map);
      if (point.label) marker.bindTooltip(point.label, { direction: 'top', offset: [0, -20] });
    }
    if (latLngs.length > 1) map.fitBounds(L.latLngBounds(latLngs), { padding: [28, 28], maxZoom: 14 });
    else map.setView(latLngs[0], zoom);
    // The map may be drawn inside a container that just opened.
    const timer = window.setTimeout(() => map.invalidateSize(), 150);
    return () => {
      window.clearTimeout(timer);
      map.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, zoom]);

  return <div ref={containerRef} style={{ height }} className="w-full rounded-xl overflow-hidden border border-emerald-950/10 bg-[#efe7dc] z-0" />;
}

