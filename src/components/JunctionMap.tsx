/* Leaflet plot of the 200 m camera cells on the ORR corridor (dashboard card). */
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import * as D from '../data/emissionData';

const INK = '#1d1f20', DEEP = '#43090c', STEEL = '#7b1418';

function fmt(v: number) {
  if (v >= 1000) return (v / 1000).toFixed(v >= 10000 ? 0 : 1) + ' kg';
  return Math.round(v) + ' g';
}

export default function JunctionMap({ species, selected, onSelect }: {
  species: D.SpeciesKey; selected: string; onSelect: (id: string) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const refs = useRef<{ map: L.Map; rects: Record<string, L.Rectangle>; marks: Record<string, L.Marker> } | null>(null);
  const pick = useRef(onSelect);
  pick.current = onSelect;

  useEffect(() => {
    const pts = D.junctions.map(j => [j.lat, j.lng] as [number, number]);
    const map = L.map(el.current!, { zoomControl: true, scrollWheelZoom: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors', maxZoom: 19 }).addTo(map);
    map.getPane('tilePane')!.style.filter = 'grayscale(1) brightness(1.07) contrast(0.88)';
    L.polyline(pts, { color: '#9c2a1f', weight: 2, opacity: 0.5, dashArray: '5 5' }).addTo(map);

    const rects: Record<string, L.Rectangle> = {}, marks: Record<string, L.Marker> = {};
    D.junctions.forEach(j => {
      const dLat = (D.cellSize / 2) / 111320;
      const dLng = (D.cellSize / 2) / (111320 * Math.cos(j.lat * Math.PI / 180));
      const rect = L.rectangle([[j.lat - dLat, j.lng - dLng], [j.lat + dLat, j.lng + dLng]],
        { color: DEEP, weight: 1, fillColor: STEEL, fillOpacity: 0.78 }).addTo(map);
      rect.on('click', () => pick.current(j.id));
      rects[j.id] = rect;
      const mark = L.marker([j.lat, j.lng], {
        icon: L.divIcon({ className: 'jm-pin', iconSize: [190, 28], iconAnchor: [14, 14], html: '' }), keyboard: false
      }).addTo(map);
      mark.on('click', () => pick.current(j.id));
      marks[j.id] = mark;
    });
    map.fitBounds(L.latLngBounds(pts).pad(0.28));
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el.current!);
    refs.current = { map, rects, marks };
    return () => { ro.disconnect(); map.remove(); refs.current = null; };
  }, []);

  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    const spec = D.species.find(s => s.key === species) || D.species[0];
    const vals = D.junctions.map(j => D.junctionValue(j, species, spec.total));
    const min = Math.min(...vals), max = Math.max(...vals);
    D.junctions.forEach((j, i) => {
      const t = max > min ? (vals[i] - min) / (max - min) : 0.5;
      const color = D.ramp[Math.min(D.ramp.length - 1, Math.floor(t * D.ramp.length * 0.999))];
      const on = selected === j.id;
      r.rects[j.id].setStyle({ fillColor: color, fillOpacity: on ? 0.92 : 0.78, weight: on ? 2 : 1, color: on ? STEEL : DEEP });
      const elm = r.marks[j.id].getElement();
      if (elm) elm.innerHTML =
        '<div style="display:flex;align-items:center;gap:7px;cursor:pointer">' +
          '<span style="width:26px;height:26px;flex:none;background:' + color + ';border:1px solid ' + (on ? STEEL : DEEP) +
            ';box-shadow:0 0 0 ' + (on ? '3px' : '2px') + ' rgba(242,242,243,.8)' + (on ? ',0 0 0 4px ' + STEEL : '') + '"></span>' +
          '<span style="font:600 12.5px/1.1 \'Barlow Condensed\',sans-serif;letter-spacing:.01em;color:' + INK +
            ';background:rgba(242,242,243,.9);padding:3px 6px;border:1px solid rgba(29,31,32,.18);white-space:nowrap">' + fmt(vals[i]) + '</span>' +
        '</div>';
    });
  }, [species, selected]);

  return <div ref={el} style={{ position: 'absolute', inset: 0, background: '#e9e9ea' }} />;
}
