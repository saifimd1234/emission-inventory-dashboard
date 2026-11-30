/* India overview: every modelled city on one map. Picking a city drills the
   map down to it (road network, analysis grid, camera corridor, tracked
   junctions) and the panel offers its pages. The rest of the app follows the
   same state.city, so the header dropdown, the sidebar and this map agree. */
import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import type { SetState } from '../App';
import { CITIES, CITY_IDS, corridorTitle, UPCOMING, type CityConfig, type CityId } from '../data/cities';
import { species as SPECIES, type ClassKey } from '../data/emissionData';
import { cityPatch, type AppState, type NavKey } from '../model/buildView';
import { pollutionColor, pollutionGradient } from '../gis/pollutionColor';
import Haze, { hazeHandoff } from '../components/Haze';
import { BASEMAPS, BHUVAN_ATTR, BHUVAN_TILES, type BasemapId } from '../gis/basemaps';

/* Mainland India and the islands, south-west to north-east. */
const INDIA: L.LatLngBoundsExpression = [[6.5, 68.0], [37.2, 97.5]];
const ACCENT = '#1d5fbf', INK = '#141414';
const BASEMAP_KEY = 'india-basemap', BORDER_KEY = 'india-borders';
function savedBasemap(): BasemapId {
  try { const v = localStorage.getItem(BASEMAP_KEY); if (v && v in BASEMAPS) return v as BasemapId; } catch { /* storage blocked */ }
  return 'streets';
}
function savedBorders(): boolean {
  try { return localStorage.getItem(BORDER_KEY) !== '0'; } catch { return true; }
}

const ALERT_G_HR = 300;  /* city totals above this get an exclamation mark */
const GRID_KM = 40;  /* the default analysis grid on the city pages */
const FILE_KM = 60;   /* the road file covers 60 × 60 km */

type Way = [number, number[], string, string?];
interface RoadsFile { ways: Way[] }
interface JunctionRow { id: string; name: string; lat: number; lng: number; veh: number; heavy: number; corridor?: boolean }

/* Loaded once per session. */
const roadsCache = new Map<CityId, Promise<RoadsFile>>();
const junctionCache = new Map<CityId, Promise<JunctionRow[]>>();
const base = () => new URL(import.meta.env.BASE_URL, window.location.href);
const loadRoads = (id: CityId) => {
  if (!roadsCache.has(id)) roadsCache.set(id, fetch(new URL(CITIES[id].roadsFile, base()).href).then(r => r.json()));
  return roadsCache.get(id)!;
};
const loadJunctions = (id: CityId) => {
  if (!junctionCache.has(id)) {
    junctionCache.set(id, fetch(new URL(CITIES[id].junctionsFile, base()).href).then(r => r.json()).then(d => d.junctions));
  }
  return junctionCache.get(id)!;
};

/* [[s, w], [n, e]] of a square of side km around the city centre. */
function box(c: CityConfig, km: number): [[number, number], [number, number]] {
  const dLat = km / 2 / 111.32, dLng = km / 2 / (111.32 * Math.cos(c.centre.lat * Math.PI / 180));
  return [[c.centre.lat - dLat, c.centre.lng - dLng], [c.centre.lat + dLat, c.centre.lng + dLng]];
}

/* Mapped road length inside the default analysis grid, km. */
function roadKm(c: CityConfig, f: RoadsFile) {
  const [[s, w], [n, e]] = box(c, GRID_KM);
  const kx = 111.32 * Math.cos(c.centre.lat * Math.PI / 180);
  let km = 0;
  for (const way of f.ways) {
    const p = way[1];
    for (let i = 0; i + 3 < p.length; i += 2) {
      const la = (p[i] + p[i + 2]) / 2e5, ln = (p[i + 1] + p[i + 3]) / 2e5;
      if (la < s || la > n || ln < w || ln > e) continue;
      km += Math.hypot((p[i + 3] - p[i + 1]) / 1e5 * kx, (p[i + 2] - p[i]) / 1e5 * 111.32);
    }
  }
  return km;
}

const ROAD_STYLE = [
  { weight: 2.2, opacity: 0.75 }, /* motorway */
  { weight: 1.9, opacity: 0.7 },  /* trunk */
  { weight: 1.4, opacity: 0.55 }, /* primary */
  { weight: 0.9, opacity: 0.35 }, /* secondary */
  { weight: 0.6, opacity: 0.18 }  /* tertiary */
];

const fmt = (n: number) => Math.round(n).toLocaleString('en-IN');
const CLASS_SHADES: Record<ClassKey, string> = {
  '2w': '#b45309', car: '#e0a100', '3w': '#65a30d', lcv: '#0f766e', bus: '#7c3aed', hcv: '#9d174d'
};
const CLASS_LABEL: Record<ClassKey, string> = { '2w': '2W', car: 'Car', '3w': '3W', lcv: 'LCV', bus: 'Bus', hcv: 'HCV' };

export default function IndiaPage({ state, setState }: { state: AppState; setState: SetState }) {
  const el = useRef<HTMLDivElement>(null);
  const refs = useRef<{ map: L.Map; cities: L.LayerGroup; detail: L.LayerGroup; renderer: L.Canvas; base: L.TileLayer[]; roads: L.Polyline[] } | null>(null);
  const [basemap, setBasemap] = useState<BasemapId>(savedBasemap);
  const darkRef = useRef(BASEMAPS[basemap].dark);
  darkRef.current = BASEMAPS[basemap].dark;
  const [borders, setBorders] = useState(savedBorders);
  const bordersOn = borders && !BASEMAPS[basemap].official;
  const [junctions, setJunctions] = useState<Partial<Record<CityId, JunctionRow[]>>>({});
  const [km, setKm] = useState<Partial<Record<CityId, number>>>({});
  const [loading, setLoading] = useState(false);
  const [haze, setHaze] = useState(false);
  const spec = SPECIES.find(s => s.key === state.species) || SPECIES[0];
  const focus = state.focus ? state.city : null;
  const pick = useRef<(id: CityId) => void>(() => {});
  const autoOpen = useRef(false);   /* Bengaluru, once clicked, opens its QGIS map when the zoom ends */
  const openGis = useRef<() => void>(() => {});
  openGis.current = () => setState({ nav: 'gis' });
  pick.current = (id: CityId) => {
    autoOpen.current = id === 'blr';
    setState({ ...cityPatch(id), focus: true });
  };

  /* ── map, once ───────────────────────────────────────────────────── */
  useEffect(() => {
    const map = L.map(el.current!, { zoomControl: true, scrollWheelZoom: true, minZoom: 4, zoomSnap: 0.25 });
    /* Basemap tiles are added by the style effect below. */
    map.fitBounds(INDIA, { padding: [8, 8] });
    const renderer = L.canvas({ padding: 0.5 });
    const cities = L.layerGroup().addTo(map), detail = L.layerGroup().addTo(map);
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el.current!);
    /* The Bhuvan map laid over a third-party style: blended so its white land
       drops out and only India's official boundaries and state lines show. */
    const bp = map.createPane('bordersPane');
    bp.style.zIndex = '250'; bp.style.pointerEvents = 'none';
    refs.current = { map, cities, detail, renderer, base: [], roads: [] };
    CITY_IDS.forEach(id => loadJunctions(id).then(j => setJunctions(x => ({ ...x, [id]: j }))).catch(() => {}));
    return () => { ro.disconnect(); map.remove(); refs.current = null; };
  }, []);

  /* ── basemap style ─────────────────────────────────────────────────── */
  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.base.forEach(l => l.remove());
    const st = BASEMAPS[basemap];
    r.base = st.layers();
    r.base.forEach(l => l.addTo(r.map));
    r.map.getPane('tilePane')!.style.filter = st.filter;
    r.map.getContainer().classList.toggle('india-map-dark', st.dark);
    r.roads.forEach(l => l.setStyle({ color: st.dark ? '#f4efe6' : INK }));
    try { localStorage.setItem(BASEMAP_KEY, basemap); } catch { /* storage blocked */ }
  }, [basemap]);

  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    const pane = r.map.getPane('bordersPane')!, dark = BASEMAPS[basemap].dark;
    pane.style.mixBlendMode = dark ? 'screen' : 'multiply';
    pane.style.filter = dark ? 'grayscale(1) invert(1) contrast(1.4)' : 'grayscale(1) contrast(1.25)';
    try { localStorage.setItem(BORDER_KEY, borders ? '1' : '0'); } catch { /* storage blocked */ }
    if (!bordersOn) return;
    const layer = L.tileLayer(BHUVAN_TILES, { pane: 'bordersPane', attribution: BHUVAN_ATTR, minZoom: 4, maxZoom: 9, maxNativeZoom: 9, opacity: 0.9 }).addTo(r.map);
    return () => { layer.remove(); };
  }, [bordersOn, borders, basemap]);

  /* ── city markers, sized by the corridor total of the pollutant ────── */
  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.cities.clearLayers();
    UPCOMING.forEach(c => {
      L.circleMarker([c.lat, c.lng], { radius: 5, color: '#5f6368', weight: 2, fillColor: '#fff', fillOpacity: 1 })
        .bindTooltip(`${c.name}<span>Not modelled yet</span>`, { permanent: true, direction: c.labelLeft ? 'left' : 'right', offset: [c.labelLeft ? -8 : 8, 0], className: 'india-label india-label-soon' })
        .addTo(r.cities);
    });
    const max = Math.max(...CITY_IDS.map(id => CITIES[id].totals[state.species]));
    CITY_IDS.forEach(id => {
      const c = CITIES[id], v = c.totals[state.species];
      /* Colour is the pollution intensity: dark green (low) to maroon (high). */
      const col = pollutionColor(0.2 + 0.8 * (v / max));
      const m = L.circleMarker([c.centre.lat, c.centre.lng], {
        radius: 9 + 13 * Math.sqrt(v / max), color: '#fff', weight: 2, fillColor: col, fillOpacity: 0.92, className: 'india-glow'
      });
      m.bindTooltip(`${c.name}<span>${fmt(v)} g/hr ${spec.label}</span>`, { permanent: true, direction: 'right', offset: [12, 0], className: 'india-label' });
      m.on('click', () => pick.current(id));
      m.addTo(r.cities);
      (m.getElement() as SVGElement | undefined)?.style.setProperty('--glow', col);
      /* Over the alert level: an exclamation mark sits above the dot. */
      if (v > ALERT_G_HR) {
        const r0 = m.options.radius ?? 10;
        L.marker([c.centre.lat, c.centre.lng], {
          icon: L.divIcon({
            className: 'india-alert-wrap', iconSize: [20, 20], iconAnchor: [10, 20 + r0 + 3],
            html: '<div class="india-alert" role="img" aria-label="Above 300 g/hr">!</div>'
          }),
          keyboard: false, zIndexOffset: 500
        }).on('click', () => pick.current(id)).addTo(r.cities);
      }
    });
  }, [state.species, spec.label]);

  /* ── drill down / back out ──────────────────────────────────────── */
  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    let alive = true;
    r.detail.clearLayers();
    r.roads = [];
    if (!focus) {
      setHaze(false);
      if (!r.map.hasLayer(r.cities)) r.cities.addTo(r.map);
      r.map.flyToBounds(INDIA, { padding: [8, 8], duration: 1.1 });
      return;
    }
    const c = CITIES[focus];
    r.map.removeLayer(r.cities);
    r.map.flyToBounds(box(c, GRID_KM + 6), { duration: 1.4 });

    /* A smog haze rolls in over the zoom. When the camera lands it either
       clears (road network underneath) or, for Bengaluru, holds a moment and
       hands over to the QGIS map, which clears it there. */
    setHaze(true);
    const auto = autoOpen.current;
    let arrived = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const arrive = () => {
      if (arrived || !alive) return;
      arrived = true;
      if (autoOpen.current) {
        autoOpen.current = false;
        timers.push(setTimeout(() => { hazeHandoff.pending = true; openGis.current(); }, 700));
      } else timers.push(setTimeout(() => alive && setHaze(false), 500));
    };
    r.map.once('moveend', arrive);
    timers.push(setTimeout(arrive, 2200));   /* in case the map is already there and never moves */
    setLoading(true);
    Promise.all([loadRoads(focus), loadJunctions(focus)]).then(([roads, junc]) => {
      if (!alive || !refs.current) return;
      setKm(x => ({ ...x, [focus]: roadKm(c, roads) }));
      if (auto) { setLoading(false); return; }   /* no dark network behind the haze on the way to the QGIS map */
      const byClass: [number, number][][][] = [[], [], [], [], []];
      roads.ways.forEach(w => {
        const rc = w[0] % 10, p = w[1], line: [number, number][] = [];
        for (let i = 0; i < p.length; i += 2) line.push([p[i] / 1e5, p[i + 1] / 1e5]);
        if (rc <= 4) byClass[rc].push(line);
      });
      for (let rc = 4; rc >= 0; rc--) {
        if (byClass[rc].length) r.roads.push(L.polyline(byClass[rc], { renderer: r.renderer, color: darkRef.current ? '#f4efe6' : INK, interactive: false, ...ROAD_STYLE[rc] }).addTo(r.detail));
      }
      L.rectangle(box(c, FILE_KM), { color: '#858a91', weight: 1, dashArray: '2 4', fill: false, interactive: false }).addTo(r.detail);
      L.rectangle(box(c, GRID_KM), { color: INK, weight: 1.5, dashArray: '6 5', fill: false, interactive: false })
        .bindTooltip(`Default analysis grid · ${GRID_KM} × ${GRID_KM} km`, { sticky: true, className: 'gis-tip' }).addTo(r.detail);
      L.polyline(c.junctions.map(j => [j.lat, j.lng] as [number, number]), { color: ACCENT, weight: 5, opacity: 0.85, lineCap: 'round' })
        .bindTooltip(`<b>${c.corridor.name}</b><br>${c.corridor.from} to ${c.corridor.to} · camera corridor`, { sticky: true, className: 'gis-tip' })
        .addTo(r.detail);
      junc.forEach(j => {
        L.circleMarker([j.lat, j.lng], {
          radius: j.corridor ? 6 : 4.5, color: '#fff', weight: 1.5, fillColor: j.corridor ? ACCENT : INK, fillOpacity: 1
        }).bindTooltip(`<b>${j.name}</b><br>${fmt(j.veh)} veh/hr peak · heavy ${(j.heavy * 100).toFixed(1)}%${j.corridor ? `<br>On the ${c.corridor.name} corridor` : ''}`,
          { direction: 'top', offset: [0, -6], className: 'gis-tip' }).addTo(r.detail);
      });
      setLoading(false);
    }).catch(() => setLoading(false));
    return () => { alive = false; timers.forEach(clearTimeout); r.map.off('moveend', arrive); };
  }, [focus]);

  const go = (nav: NavKey) => setState({ nav });
  const back = () => setState({ focus: false });

  return (
    <div className="india-grid">
      <div className="blueprint panel india-map-panel" style={{ padding: 0 }}>
        <div className="india-map-head">
          <nav className="crumbs" aria-label="Map level">
            {focus ? <button type="button" className="crumb-link" onClick={back}>India</button> : <span className="crumb-on">India</span>}
            {focus && <><span className="crumb-sep" aria-hidden="true">›</span><span className="crumb-on">{CITIES[focus].name}</span></>}
          </nav>
          <div className="meta">
            {focus
              ? (loading ? 'Loading the road network…' : 'Major roads from OpenStreetMap · camera corridor in blue · click a junction for its count')
              : 'Circle size: corridor ' + spec.label + ' per hour · click a city to drill down'}
          </div>
        </div>
        <div className="india-map-wrap">
          <div ref={el} className="india-map" role="region" aria-label={focus ? CITIES[focus].name + ' map' : 'Map of India'} />
          <div className="india-style">
            <label className="india-style-row">
              <span>Map style</span>
              <select className="field-select sm" value={basemap} onChange={e => setBasemap(e.target.value as BasemapId)}>
                {(Object.keys(BASEMAPS) as BasemapId[]).map(k => <option key={k} value={k}>{BASEMAPS[k].label}</option>)}
              </select>
            </label>
            {!BASEMAPS[basemap].official && (
              <label className="india-style-check">
                <input type="checkbox" checked={borders} onChange={e => setBorders(e.target.checked)} />
                Official boundaries overlay (Bhuvan)
              </label>
            )}
          </div>
          <Haze on={haze} />
        </div>
        <div className="india-map-legend">
          {focus ? <>
            <span><i className="lg-line" style={{ background: ACCENT }} />{CITIES[focus].corridor.name} corridor</span>
            <span><i className="lg-dot" style={{ background: ACCENT }} />Corridor junction</span>
            <span><i className="lg-dot" style={{ background: INK }} />Tracked junction</span>
            <span><i className="lg-box" />{GRID_KM} km analysis grid</span>
          </> : <>
            <span className="lg-ramp"><i className="lg-bar" style={{ background: pollutionGradient() }} />Lower → higher pollution</span>
            <span><i className="lg-dot lg-dot-lg" style={{ background: pollutionColor(0.6) }} />Modelled city</span>
            <span><i className="lg-dot lg-dot-soon" />Not modelled yet</span>
          </>}
        </div>
      </div>

      <aside className="india-side">
        {focus ? (
          <CityDetail
            c={CITIES[focus]} spec={spec} junctions={junctions[focus]} km={km[focus]}
            onGo={go} onBack={back}
          />
        ) : (
          <div className="blueprint panel">
            <div className="panel-head" style={{ marginBottom: 'var(--space-3)' }}>
              <h4>Cities modelled</h4>
              <span className="meta">{CITY_IDS.length} of {CITY_IDS.length + UPCOMING.length}</span>
            </div>
            <div className="stack" style={{ gap: 'var(--space-3)' }}>
              {CITY_IDS.map(id => {
                const c = CITIES[id], veh = Object.values(c.counts).reduce((a, b) => a + b, 0);
                return (
                  <button key={id} type="button" className="city-card" onClick={() => pick.current(id)}>
                    <div className="city-card-top">
                      <div>
                        <div className="hd" style={{ fontSize: 16 }}>{c.name}</div>
                        <div className="meta">{c.state} · {c.corridor.name}</div>
                      </div>
                      <span className="city-card-go" aria-hidden="true">→</span>
                    </div>
                    <div className="city-stats">
                      <div><div className="city-stat-v">{fmt(c.totals[state.species])}</div><div className="meta">g/hr {spec.label}</div></div>
                      <div><div className="city-stat-v">{fmt(veh)}</div><div className="meta">veh/hr counted</div></div>
                      <div><div className="city-stat-v">{junctions[id]?.length ?? '–'}</div><div className="meta">junctions</div></div>
                    </div>
                    <MixBar counts={c.counts} />
                  </button>
                );
              })}
            </div>
            <div style={{ marginTop: 'var(--space-5)' }}>
              <div className="eyebrow" style={{ marginBottom: 6 }}>Next in line</div>
              <div className="soon-list">{UPCOMING.map(c => <span key={c.name} className="gis-tag" style={{ marginLeft: 0 }}>{c.name}</span>)}</div>
            </div>
            <p className="meta pretty" style={{ margin: 'var(--space-5) 0 0' }}>
              Corridor figures are the published totals the dashboard calibrates to, at the peak hour; all are placeholders.
              {BASEMAPS[basemap].official
                ? <>National basemap: Bhuvan, ISRO/NRSC, which shows India&apos;s official boundary. City-level views: © OpenStreetMap contributors.</>
                : bordersOn
                  ? <>Basemap from a third-party provider, with Bhuvan (ISRO/NRSC) laid over it at the national zoom for India&apos;s official boundary and state lines.</>
                  : <>This style comes from a third-party provider and may not draw India&apos;s official boundary; turn on the Bhuvan overlay or pick a Bhuvan style for that.</>}
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}

function MixBar({ counts }: { counts: Record<ClassKey, number> }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const keys = Object.keys(counts) as ClassKey[];
  return (
    <div>
      <div className="mix-bar" role="img" aria-label={'Vehicle mix: ' + keys.map(k => `${CLASS_LABEL[k]} ${(counts[k] / total * 100).toFixed(0)}%`).join(', ')}>
        {keys.map(k => <span key={k} style={{ flexGrow: counts[k], background: CLASS_SHADES[k] }} title={`${CLASS_LABEL[k]} ${(counts[k] / total * 100).toFixed(1)}%`} />)}
      </div>
      <div className="mix-legend">
        {keys.map(k => <span key={k}><i style={{ background: CLASS_SHADES[k] }} />{CLASS_LABEL[k]} {(counts[k] / total * 100).toFixed(0)}%</span>)}
      </div>
    </div>
  );
}

function CityDetail({ c, spec, junctions, km, onGo, onBack }: {
  c: CityConfig; spec: { key: string; label: string }; junctions?: JunctionRow[]; km?: number;
  onGo: (nav: NavKey) => void; onBack: () => void;
}) {
  const veh = Object.values(c.counts).reduce((a, b) => a + b, 0);
  const total = c.totals[spec.key as keyof CityConfig['totals']];
  const peakHour = c.diurnal.indexOf(Math.max(...c.diurnal));
  const stats = useMemo(() => [
    { v: fmt(total), u: 'g/hr', l: `Corridor ${spec.label}, published total` },
    { v: fmt(veh), u: 'veh/hr', l: 'Counted on the corridor' },
    { v: junctions ? String(junctions.length) : '–', u: '', l: `Tracked junctions (${c.junctions.length} on the corridor)` },
    { v: km != null ? fmt(km) : '–', u: 'km', l: `Mapped road in the ${GRID_KM} km grid` }
  ], [total, spec.label, veh, junctions, km, c.junctions.length]);

  return (
    <div className="blueprint panel">
      <div className="eyebrow">{c.state}</div>
      <h2 className="city-title">{c.name}</h2>
      <div className="meta pretty">{corridorTitle(c)} · peak hour {String(peakHour).padStart(2, '0')}:00</div>

      <div className="city-detail-stats">
        {stats.map(s => (
          <div key={s.l}>
            <div><span className="city-stat-v">{s.v}</span> <span className="meta">{s.u}</span></div>
            <div className="meta pretty">{s.l}</div>
          </div>
        ))}
      </div>

      <div className="eyebrow" style={{ margin: 'var(--space-5) 0 6px' }}>Vehicle mix on the corridor</div>
      <MixBar counts={c.counts} />
      <p className="meta pretty" style={{ margin: 'var(--space-3) 0 0' }}>{c.fleetNote}</p>

      <div className="city-actions">
        <button type="button" className="btn btn-primary" onClick={() => onGo('dashboard')}>Open {c.name} dashboard</button>
        <div className="city-actions-row">
          <button type="button" className="btn" onClick={() => onGo('gis')}>Emission grid</button>
          <button type="button" className="btn" onClick={() => onGo('traffic')}>Live traffic</button>
          <button type="button" className="btn" onClick={() => onGo('levers')}>Control levers</button>
        </div>
        <button type="button" className="crumb-link" style={{ alignSelf: 'flex-start' }} onClick={onBack}>← Back to India</button>
      </div>
    </div>
  );
}
