'use client';

// OpenStreetMap + Leaflet: kalitsiz, tanlangan nuqtani saqlashga ruxsat bor.
import 'leaflet/dist/leaflet.css';
import type { CircleMarker, Map } from 'leaflet';
import { useEffect, useRef } from 'react';

export type Point = { latitude: number; longitude: number };

const TASHKENT: [number, number] = [41.3111, 69.2797];

export default function MapPicker({ value, onPick }: { value: Point | null; onPick: (point: Point) => void }) {
  const element = useRef<HTMLDivElement>(null);
  // Xarita bir marta yaratiladi; bosilganda eng so'nggi `onPick` chaqiriladi.
  const latest = useRef({ value, onPick });
  latest.current = { value, onPick };

  useEffect(() => {
    let map: Map | undefined;
    let cancelled = false;
    // Leaflet `window` talab qiladi, shuning uchun faqat brauzerda yuklanadi.
    void import('leaflet').then(({ default: L }) => {
      if (cancelled || !element.current) return;
      const start = latest.current.value;
      const center: [number, number] = start ? [start.latitude, start.longitude] : TASHKENT;
      map = L.map(element.current).setView(center, start ? 16 : 12);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);

      let marker: CircleMarker | undefined;
      const place = (at: [number, number]) => {
        marker ??= L.circleMarker(at, { radius: 10, weight: 4 }).addTo(map!);
        marker.setLatLng(at);
      };
      if (start) place(center);
      map.on('click', (event) => {
        const { lat, lng } = event.latlng.wrap();
        place([lat, lng]);
        latest.current.onPick({ latitude: Number(lat.toFixed(6)), longitude: Number(lng.toFixed(6)) });
      });
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, []);

  return <div ref={element} className="map" />;
}
