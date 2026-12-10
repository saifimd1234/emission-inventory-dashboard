/* The map pieces the two SAFAR pages share, each one layer the user can
   switch on and off on its own. Panes, bottom to top:

     tiles          base map
     safarGrid      the emission grid (gridLayer.ts)            350
     safarFlow      TomTom's traffic lines                      440
     safarRoads     roads reference, above the grid             445
     safarBorders   Bhuvan official boundaries                  450
     safarNames     place names reference, above the grid       455
     safarOutline   dataset outline, live window, the pin       460
     safarPlaces    schools, hospitals, parks …                 470
     safarHot       hotspot outlines and numbers, above places  480   */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import L from 'leaflet';
import { BASEMAPS, BHUVAN_ATTR, BHUVAN_TILES, namesOnTop, roadsOnTop, type BasemapId } from '../gis/basemaps';
import { SafarGridLayer, type GridPaint } from './gridLayer';
import { cellBounds, outlineOf, type Dataset } from './safar';
import type { Hotspots } from './hotspots';
import { KIND_BY, type Place } from './places';
import { svgIcon, type IconName } from './icons';

export interface MapRefs { map: L.Map; grid: SafarGridLayer }

const PANES: [string, number, boolean][] = [
  ['safarGrid', 350, false], ['safarFlow', 440, false], ['safarRoads', 445, false], ['safarBorders', 450, false],
  ['safarNames', 455, false], ['safarOutline', 460, false], ['safarPlaces', 470, true], ['safarHot', 480, true]
];

/* The map, once: panes, the grid layer, hover and click on cells. */
export function useSafarMap(
  el: RefObject<HTMLDivElement | null>, start: L.LatLngBoundsExpression,
  cellAt: (ll: L.LatLng) => number | null,
  on: { hover: (i: number | null) => void; click: (i: number | null) => void; view: (b: L.LatLngBounds, z: number) => void }
) {
  const [refs, setRefs] = useState<MapRefs | null>(null);
  const cb = useRef({ cellAt, ...on });
  cb.current = { cellAt, ...on };
  useEffect(() => {
    const map = L.map(el.current!, { zoomControl: true, scrollWheelZoom: true, minZoom: 4, maxZoom: 18, zoomSnap: 0.25, wheelPxPerZoomLevel: 90 });
    map.fitBounds(start);
    for (const [name, z, events] of PANES) {
      const p = map.createPane(name);
      p.style.zIndex = String(z);
      if (!events) p.style.pointerEvents = 'none';
    }
    const grid = new SafarGridLayer({ pane: 'safarGrid', tileSize: 256, updateWhenZooming: false, keepBuffer: 2 });
    grid.addTo(map);
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el.current!);
    let pend: number | null = null, raf = 0;
    map.on('mousemove', e => {
      pend = cb.current.cellAt(e.latlng);
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; cb.current.hover(pend); });
    });
    map.on('mouseout', () => { pend = null; cb.current.hover(null); });
    map.on('click', e => cb.current.click(cb.current.cellAt(e.latlng)));
    map.on('moveend', () => cb.current.view(map.getBounds(), map.getZoom()));
    cb.current.view(map.getBounds(), map.getZoom());
    setRefs({ map, grid });
    /* dev builds only: the map, for checking cell placement from the console */
    if (import.meta.env.DEV) (window as unknown as { __safarMap?: L.Map }).__safarMap = map;
    return () => { cancelAnimationFrame(raf); ro.disconnect(); map.remove(); setRefs(null); };
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, []);
  return refs;
}

export interface BaseOpts { basemap: BasemapId; borders: boolean; roads: boolean; names: boolean }

/* Base map, and the reference layers that sit above the grid. */
export function useBaseLayers(r: MapRefs | null, o: BaseOpts) {
  const st = BASEMAPS[o.basemap];
  useEffect(() => {
    if (!r) return;
    const layers = st.layers();
    layers.forEach(l => l.addTo(r.map));
    r.map.getPane('tilePane')!.style.filter = st.filter;
    return () => { layers.forEach(l => l.remove()); };
  }, [r, o.basemap]);
  useEffect(() => {
    if (!r || !o.borders || st.official) return;
    const pane = r.map.getPane('safarBorders')!;
    pane.style.mixBlendMode = st.dark ? 'screen' : 'multiply';
    pane.style.filter = st.dark ? 'grayscale(1) invert(1) contrast(1.4)' : 'grayscale(1) contrast(1.25)';
    const layer = L.tileLayer(BHUVAN_TILES, { pane: 'safarBorders', attribution: BHUVAN_ATTR, minZoom: 4, maxZoom: 9, maxNativeZoom: 9, opacity: 0.9 }).addTo(r.map);
    return () => { layer.remove(); };
  }, [r, o.borders, st.official, st.dark]);
  useEffect(() => {
    if (!r || !o.roads) return;
    const l = roadsOnTop('safarRoads').addTo(r.map);
    return () => { l.remove(); };
  }, [r, o.roads]);
  useEffect(() => {
    if (!r || !o.names) return;
    const l = namesOnTop(o.basemap, 'safarNames').addTo(r.map);
    return () => { l.remove(); };
  }, [r, o.names, o.basemap]);
}

export function useGrid(r: MapRefs | null, paint: GridPaint | null, visible: boolean, opacity: number) {
  useEffect(() => { r?.grid.setPaint(visible ? paint : null); }, [r, paint, visible]);
  useEffect(() => { r?.grid.setOpacity(opacity); }, [r, opacity]);
}

/* The selected cell: its true 0.004° (or 0.1°) box. */
export function usePin(r: MapRefs | null, ds: Dataset | null, pinned: number | null, dark: boolean) {
  useEffect(() => {
    if (!r || !ds || pinned == null) return;
    const box = L.rectangle(cellBounds(ds, pinned), { pane: 'safarOutline', color: dark ? '#fff' : '#141414', weight: 2.5, fill: false, interactive: false }).addTo(r.map);
    return () => { box.remove(); };
  }, [r, ds, pinned, dark]);
}

export const HOT_COLOR = '#c8231b';

/* Hotspot zones: their cells' outline and a numbered label each. */
export function useHotspotLayer(r: MapRefs | null, ds: Dataset | null, hot: Hotspots | null, visible: boolean, selected: number | null, pick: (id: number) => void) {
  const pickRef = useRef(pick);
  pickRef.current = pick;
  useEffect(() => {
    if (!r || !ds || !hot || !visible || !hot.zones.length) return;
    const mask = new Uint8Array(ds.cols * ds.rows);
    for (let i = 0; i < mask.length; i++) mask[i] = hot.zoneOf[i] ? 1 : 0;
    const g = L.layerGroup().addTo(r.map);
    L.polyline(outlineOf(ds, mask), { pane: 'safarHot', color: '#fff', weight: 5, opacity: 0.85, interactive: false, smoothFactor: 0 }).addTo(g);
    L.polyline(outlineOf(ds, mask), { pane: 'safarHot', color: HOT_COLOR, weight: 2.25, interactive: false, smoothFactor: 0 }).addTo(g);
    for (const z of hot.zones) {
      const m = L.marker([z.lat, z.lng], {
        pane: 'safarHot', keyboard: true, title: `Hotspot ${z.id}`,
        icon: L.divIcon({ className: 'hot-pin-wrap', html: `<span class="hot-pin${selected === z.id ? ' on' : ''}">${z.id}</span>`, iconSize: [24, 24], iconAnchor: [12, 12] })
      }).addTo(g);
      m.on('click', () => pickRef.current(z.id));
    }
    return () => { g.remove(); };
  }, [r, ds, hot, visible, selected]);
}

/* Below this zoom only the places in focus (at or near a hotspot) are drawn;
   thousands of dots over a whole city hide the grid. */
export const ALL_PLACES_ZOOM = 14;
/* Places closer than this on screen merge into one count bubble; from
   CLUSTER_OFF_ZOOM in, every place has its own pin. */
const CLUSTER_PX = 52;
export const CLUSTER_OFF_ZOOM = 17;

const fmtCount = (n: number) => n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n);

/* A place pin: a map-marker drop in the kind's group colour with its Lucide
   icon in white, its tip on the place. A pin whose cell is at a severe
   emission level is outlined in red; a selected one turns black. */
const pinH = (w: number) => Math.round(w * 1.3);
export function pinSvg(color: string, icon: IconName, w: number, cls = ''): string {
  const h = pinH(w), g = Math.round(w * 0.52);
  return `<span class="pl-pin${cls}" style="--c:${color};width:${w}px;height:${h}px">` +
    `<svg class="pl-drop" viewBox="0 0 24 31" width="${w}" height="${h}" aria-hidden="true"><path d="M12 29.5C12 29.5 22 20 22 12A10 10 0 0 0 2 12C2 20 12 29.5 12 29.5Z"/></svg>` +
    `<span class="pl-glyph" style="top:${(w * 0.5 - g / 2).toFixed(1)}px">${svgIcon(icon, g, 2.6)}</span></span>`;
}
export function PlacePin({ color, icon, w = 14, alert }: { color: string; icon: IconName; w?: number; alert?: boolean }) {
  return <span className="pl-key" aria-hidden="true" dangerouslySetInnerHTML={{ __html: pinSvg(color, icon, w, alert ? ' alert' : '') }} />;
}

/* Places of the kinds switched on, as pins (pinSvg). Only pins inside the view are in the
   DOM; below ALL_PLACES_ZOOM only the places in focus are drawn. A pin whose
   cell is at a high emission level carries a red ring.

   Pins that would overlap on screen are merged into a count bubble, its ring
   split by the colour groups inside it; clicking one zooms to its places.
   With `only` set (a selected hotspot), just those places are drawn, at
   every zoom. */
export function usePlacesLayer(
  r: MapRefs | null, places: Place[] | null, on: Record<string, boolean>, visible: boolean,
  tip: (p: Place) => string, open: (p: Place) => void, focus: ((p: Place) => boolean) | null,
  alert: ((p: Place) => boolean) | null, selected: number | null, only: ((p: Place) => boolean) | null = null
) {
  const fns = useRef({ tip, open });
  fns.current = { tip, open };
  useEffect(() => {
    if (!r || !places || !visible) return;
    const map = r.map;
    const g = L.layerGroup().addTo(map);
    const list = places.filter(p => on[p.kind] && (!only || only(p)));
    const made = new Map<string, L.Marker>();
    const pinHtml = (p: Place, size: number) => {
      const k = KIND_BY[p.kind];
      return pinSvg(k.color, k.icon, size, (alert?.(p) ? ' alert' : '') + (selected === p.i ? ' on' : ''));
    };
    const clusterHtml = (ps: Place[], size: number, hot: number) => {
      /* ring: one arc per colour group, in proportion */
      const by = new Map<string, number>();
      for (const p of ps) { const c = KIND_BY[p.kind].color; by.set(c, (by.get(c) ?? 0) + 1); }
      let at = 0;
      const stops = [...by].sort((a, b) => b[1] - a[1]).map(([c, n]) => { const a = at; at += n / ps.length * 360; return `${c} ${a.toFixed(1)}deg ${at.toFixed(1)}deg`; });
      return `<span class="pl-clu${hot ? ' alert' : ''}" style="width:${size}px;height:${size}px;background:conic-gradient(${stops.join(',')})"><b>${fmtCount(ps.length)}</b></span>`;
    };
    const clusterTip = (ps: Place[], hot: number) => {
      const by = new Map<string, number>();
      for (const p of ps) by.set(p.kind, (by.get(p.kind) ?? 0) + 1);
      const rows = [...by].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} × ${KIND_BY[k as Place['kind']].one.toLowerCase()}`);
      return `<b>${ps.length} places</b><br>${rows.join('<br>')}${hot ? `<br><span class="gis-tip-alert">${hot} in severe emission cells</span>` : ''}<br><span class="meta">Click to zoom in</span>`;
    };
    const sync = () => {
      const z = map.getZoom(), all = !!only || z >= ALL_PLACES_ZOOM, view = map.getBounds().pad(0.2);
      const size = z < 12 ? 15 : z < 15 ? 18 : 22;
      const shown = list.filter(p => (all || !focus || focus(p)) && view.contains([p.lat, p.lng]));

      /* bin by screen position at this zoom; the selected place stays alone */
      const bins = new Map<string, Place[]>();
      const singles: Place[] = [];
      if (z >= CLUSTER_OFF_ZOOM) singles.push(...shown);
      else for (const p of shown) {
        if (p.i === selected) { singles.push(p); continue; }
        const pt = map.project([p.lat, p.lng], z);
        const key = Math.floor(pt.x / CLUSTER_PX) + ':' + Math.floor(pt.y / CLUSTER_PX);
        const b = bins.get(key);
        if (b) b.push(p); else bins.set(key, [p]);
      }

      const want = new Set<string>();
      for (const p of singles) addPin(p, size, want);
      for (const [key, ps] of bins) {
        if (ps.length === 1) { addPin(ps[0], size, want); continue; }
        const id = `c${z}:${key}:${ps.length}`;
        want.add(id);
        if (made.has(id)) continue;
        let la = 0, lo = 0, hot = 0;
        for (const p of ps) { la += p.lat; lo += p.lng; if (alert?.(p)) hot++; }
        const cs = Math.round(22 + Math.min(12, Math.log2(ps.length) * 2));
        const m = L.marker([la / ps.length, lo / ps.length], {
          pane: 'safarPlaces', keyboard: false, riseOnHover: true,
          icon: L.divIcon({ className: 'pl-pin-wrap', html: clusterHtml(ps, cs, hot), iconSize: [cs, cs], iconAnchor: [cs / 2, cs / 2] })
        });
        m.bindTooltip(clusterTip(ps, hot), { className: 'gis-tip', direction: 'top', offset: [0, -cs / 2] });
        m.on('click', () => {
          const b = L.latLngBounds(ps.map(p => [p.lat, p.lng] as [number, number]));
          const to = Math.min(CLUSTER_OFF_ZOOM, Math.max(map.getBoundsZoom(b.pad(0.15)), map.getZoom() + 1));
          map.flyTo(b.getCenter(), to, { duration: 0.6 });
        });
        m.addTo(g);
        made.set(id, m);
      }
      for (const [id, m] of made) if (!want.has(id)) { g.removeLayer(m); made.delete(id); }
    };
    const addPin = (p: Place, size: number, want: Set<string>) => {
      const id = `p${p.i}:${size}`;
      want.add(id);
      if (made.has(id)) return;
      const h = pinH(size);
      const m = L.marker([p.lat, p.lng], {
        pane: 'safarPlaces', keyboard: false, riseOnHover: true, zIndexOffset: selected === p.i ? 1000 : 0,
        icon: L.divIcon({ className: 'pl-pin-wrap', html: pinHtml(p, size), iconSize: [size, h], iconAnchor: [size / 2, h] })
      });
      m.bindTooltip(() => fns.current.tip(p), { className: 'gis-tip', direction: 'top', offset: [0, -h] });
      m.on('click', () => fns.current.open(p));
      m.addTo(g);
      made.set(id, m);
    };
    sync();
    map.on('moveend', sync);
    return () => { map.off('moveend', sync); g.remove(); };
  }, [r, places, on, visible, focus, alert, selected, only]);
}

/* Two map buttons under the zoom control: fit the map to the data, and
   full screen for the map panel (time bar, legend and inspector included). */
export function useMapTools(r: MapRefs | null, fit: () => L.LatLngBoundsExpression | null, full: RefObject<HTMLElement | null>) {
  const fitRef = useRef(fit);
  fitRef.current = fit;
  useEffect(() => {
    if (!r) return;
    const Tools = L.Control.extend({
      onAdd() {
        const bar = L.DomUtil.create('div', 'leaflet-bar map-tools');
        const mk = (title: string, icon: string, on: () => void) => {
          const a = L.DomUtil.create('a', '', bar) as HTMLAnchorElement;
          a.href = '#'; a.title = title; a.setAttribute('role', 'button'); a.setAttribute('aria-label', title);
          a.innerHTML = icon;
          L.DomEvent.on(a, 'click', e => { L.DomEvent.preventDefault(e); L.DomEvent.stopPropagation(e); on(); });
          return a;
        };
        mk('Fit the map to the data', svgIcon('fit', 16), () => { const b = fitRef.current(); if (b) r.map.flyToBounds(b, { padding: [16, 16], duration: 0.6 }); });
        /* the browser's full screen where it is allowed; where it is refused
           (an embedded view, a locked-down browser) the panel fills the window */
        const theMap = r.map;
        const expanded = () => !!full.current?.classList.contains('is-full');
        const setExpanded = (on: boolean) => { full.current?.classList.toggle('is-full', on); document.body.classList.toggle('has-full-map', on); sync(); };
        const fs = mk('Full screen', svgIcon('fullscreen', 16), () => {
          const el = full.current;
          if (!el) return;
          if (document.fullscreenElement) { document.exitFullscreen(); return; }
          if (expanded()) { setExpanded(false); return; }
          const req = el.requestFullscreen?.();
          if (!req) setExpanded(true); else req.catch(() => setExpanded(true));
        });
        function sync() {
          const on = !!document.fullscreenElement || expanded();
          fs.innerHTML = svgIcon(on ? 'exitFullscreen' : 'fullscreen', 16);
          fs.title = on ? 'Leave full screen' : 'Full screen';
          fs.setAttribute('aria-label', fs.title);
          setTimeout(() => theMap.invalidateSize(), 60);
        }
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && expanded()) setExpanded(false); };
        document.addEventListener('fullscreenchange', sync);
        document.addEventListener('keydown', onKey);
        (bar as unknown as { _off: () => void })._off = () => {
          document.removeEventListener('fullscreenchange', sync);
          document.removeEventListener('keydown', onKey);
          if (expanded()) setExpanded(false);
        };
        L.DomEvent.disableClickPropagation(bar);
        return bar;
      },
      onRemove(this: { getContainer(): HTMLElement | undefined }) { (this.getContainer() as unknown as { _off?: () => void })?._off?.(); }
    });
    const c = new Tools({ position: 'topleft' }).addTo(r.map);
    return () => { c.remove(); };
  }, [r, full]);
}

/* ── small controls ─────────────────────────────────────────────────── */

export function Seg<T extends string | number>({ value, set, items, label, disabled }: {
  value: T; set: (v: T) => void; items: [T, string][]; label: string; disabled?: (v: T) => boolean
}) {
  return (
    <div className="seg-row" role="group" aria-label={label}>
      {items.map(([k, l]) => (
        <button key={String(k)} type="button" className={'tab tab-xs' + (value === k ? ' on' : '')} aria-pressed={value === k}
          disabled={disabled?.(k)} onClick={() => set(k)}>{l}</button>
      ))}
    </div>
  );
}

/* One layer in the layer list: a switch, its name, and its own settings
   underneath while it is on. */
export function LayerRow({ on, set, name, swatch, note, disabled, children }: {
  on: boolean; set: (v: boolean) => void; name: ReactNode; swatch?: ReactNode; note?: ReactNode; disabled?: boolean; children?: ReactNode
}) {
  return (
    <div className={'lyr' + (on ? ' on' : '') + (disabled ? ' off' : '')}>
      <label className="lyr-head">
        <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={e => set(e.target.checked)} />
        <span className="lyr-sw" aria-hidden="true" />
        {swatch}<span className="lyr-name">{name}</span>
        {note && <span className="lyr-note">{note}</span>}
      </label>
      {on && children && <div className="lyr-body">{children}</div>}
    </div>
  );
}

/* A range input with a visible track, filled up to the value. */
export function Range({ value, min, max, step, set, label, id, color = '#141414' }: {
  value: number; min: number; max: number; step: number; set: (v: number) => void; label?: string; id?: string; color?: string
}) {
  const p = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return <input id={id} className="rng" type="range" min={min} max={max} step={step} value={value} aria-label={label}
    style={{ ['--p' as string]: p + '%', ['--fill' as string]: color }} onChange={e => set(Number(e.target.value))} />;
}

/* A labelled 0–100% opacity slider. */
export function Opacity({ value, set, label }: { value: number; set: (v: number) => void; label: string }) {
  return (
    <label className="lyr-range">
      <span>{label}</span>
      <Range value={value} min={0.1} max={1} step={0.05} set={set} label={label} />
      <b>{Math.round(value * 100)}%</b>
    </label>
  );
}
