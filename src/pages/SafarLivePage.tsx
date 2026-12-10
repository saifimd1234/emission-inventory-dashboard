/* SAFAR + TomTom: a near-real-time emission inventory on the SAFAR grid.

   Every sector but transport stays at its SAFAR 2018 value; transport comes
   from live TomTom traffic, computed bottom-up (vehicle-km of each type on
   each road segment × its emission factor) and filed straight onto the SAFAR
   cells: each 20 m step of every road segment goes to the 0.004° (or 0.1°)
   cell whose edges hold it, so a cell's live transport is exactly the traffic
   inside that cell (TrafficEngine.onTarget).

   Time: every live result is recorded in this browser by date and hour
   (safar/history.ts). Pick a date and slide through its 24 hours; hours with
   no recording are estimated from the day's recorded pattern (or, with none,
   SAFAR 2018 transport) on the city's hourly traffic profile, and say so.

   Units: SAFAR's tonnes per cell per year become an average-hour rate,
   kg/hr = t/yr × 1000 / 8760, so the 2018 sectors and the live hour add up. */
import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { BASEMAPS, type BasemapId } from '../gis/basemaps';
import { makeScale, rampHex, type ScaleMode } from '../gis/colorScale';
import { CLASS_KEYS } from '../gis/params';
import { CITIES, type CityId } from '../data/cities';
import type { ClassKey, SpeciesKey } from '../data/emissionData';
import { ef as BASE_EF, stageMult, stages } from '../data/inventoryData';
import type { TrafficParams, TrafficResult } from '../traffic/engine';
import type { SourceLoad } from '../traffic/trafficWorker';
import { rasterFlowUrl, tilesFor } from '../traffic/tomtom';
import { BUILD_KEYS, initialKeys, storeKey } from '../traffic/sources';
import { MAX_CELLS_PER_SIDE, MAX_TILES } from '../traffic/params';
import {
  LUT, SECTORS, cellArea, cellBounds, cellColors, cellIndex, dsLabel, fmtMass, fmtPct, footprint, gridBounds, hexRgb, loadGrid, loadIndex,
  outlineLayer, outlineOf, percentile, shareGradient, type ColorBy, type Dataset, type SafarIndex, type SectorKey
} from '../safar/safar';
import { BANDS, MAX_ZONES, distanceFrom, TOP_DEFAULT, TOP_MAX, TOP_MIN, TOP_STEP, bandOf, exposedPlaces, findHotspots, ranker } from '../safar/hotspots';
import Inspector, { type Selection } from '../safar/Inspector';
import ControlSidebar from '../safar/ControlSidebar';
import { MapMenu, MapToolbar, MenuGroup } from '../safar/MapToolbar';
import { BandRows, type HourDatum } from '../safar/charts';
import { Icon } from '../safar/icons';
import { KIND_BY, PLACE_KINDS, loadPlaces, placesRegion, type Place, type PlaceKind } from '../safar/places';
import { dateKey, loadDay, recordedDays, saveSnapshot, type Snapshot } from '../safar/history';
import { ALL_PLACES_ZOOM, LayerRow, Range, useMapTools, Opacity, Seg, useBaseLayers, useGrid, useHotspotLayer, usePin, usePlacesLayer, useSafarMap } from '../safar/mapKit';
import type { GridPaint } from '../safar/gridLayer';

/* ── layers: the six SAFAR sectors, then live transport ─────────────── */
const LIVE = 6;
const LIVE_COLOR = '#0f9b8e';
const LAYERS = [
  ...SECTORS.map(s => ({ k: s.k as string, label: s.k === 'TRN' ? 'Transport, SAFAR 2018' : s.label, note: s.note, color: s.color })),
  { k: 'LIVE', label: 'Transport, TomTom', note: 'Vehicle exhaust from TomTom traffic, computed bottom-up on each cell', color: LIVE_COLOR }
];
const LAYER_RGB = LAYERS.map(l => hexRgb(l.color));
const ONES = LAYERS.map(() => 1);
const SHARE = [0, LIVE];
const OTHER_ON: Record<SectorKey, boolean> = { TRN: false, WB: true, IND: true, TPP: true, RES: true, OTH: true };
const NONE_ON: Record<SectorKey, boolean> = { TRN: false, WB: false, IND: false, TPP: false, RES: false, OTH: false };
const ALL_ON: Record<SectorKey, boolean> = { TRN: true, WB: true, IND: true, TPP: true, RES: true, OTH: true };
type Overlay = 'rt' | 'safar' | 'tomtom' | 'custom';
const OVERLAY_LABEL: Record<Overlay, string> = { rt: 'SAFAR + TomTom', safar: 'SAFAR 2018 only', tomtom: 'TomTom only', custom: 'Custom' };
const OVERLAY_NOTE: Record<Overlay, string> = { rt: 'real-time inventory', safar: 'all six sectors', tomtom: 'transport', custom: '' };
const sameOn = (a: Record<SectorKey, boolean>, b: Record<SectorKey, boolean>) => (Object.keys(b) as SectorKey[]).every(k => a[k] === b[k]);

/* t/yr → kg in an average hour of the year */
const KGH_PER_TYR = 1000 / 8760;

type Unit = 'cell' | 'km2';
type Rate = 'hr' | 'yr';
type Area = 'view' | 'all';
type Calib = 'bottomup' | 'matched';
type Pick = 'del' | 'mum' | 'blr';
type HourKind = 'live' | 'recorded' | 'modelled' | 'later';

/* ── formatting: values are kg/hr, shown per hour or annualised ──────── */
function fmtKg(kg: number): string {
  if (kg >= 1000) return fmtMass(kg / 1000);
  if (kg >= 10) return Math.round(kg).toLocaleString('en-IN') + ' kg';
  if (kg >= 0.1) return kg.toPrecision(2) + ' kg';
  if (kg > 0) return (kg * 1000).toPrecision(2) + ' g';
  return '0 kg';
}
const toRate = (kgh: number, rate: Rate) => rate === 'hr' ? kgh : kgh * 8760 / 1000;
const fmtRate = (v: number, rate: Rate) => rate === 'hr' ? fmtKg(v) + '/hr' : fmtMass(v) + '/yr';
const fmtVal = (v: number, rate: Rate, unit: Unit) => fmtRate(v, rate) + (unit === 'km2' ? ' per km²' : '');
const clock = (t: number) => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
const hh = (h: number) => String(h).padStart(2, '0') + ':00';
const fmtRatio = (x: number) => !isFinite(x) || x <= 0 ? '–' : x >= 10 ? '×' + x.toFixed(0) : '×' + x.toFixed(2);
const fmtDist = (m: number) => m <= 0 ? 'inside' : m < 1000 ? `${Math.round(m / 50) * 50} m` : `${(m / 1000).toFixed(1)} km`;
const fmtDate = (d: string) => new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/* ── the live window ────────────────────────────────────────────────── */
type Bounds = [[number, number], [number, number]];
interface LiveWindow {
  id: string; label: string; centre: { lat: number; lng: number };
  n: number; cellM: number; z: number; tiles: [number, number][]; bounds: Bounds;
  mixCity: CityId; mixNote: string;
}
const A = 6378137, DEG = Math.PI / 180;
const CELL_STEPS = [100, 150, 200, 250, 300, 400, 500];
const mPerDeg = (lat: number) => ({ kx: A * Math.cos(lat * DEG) * DEG, ky: A * DEG });

/* A square of traffic covering [[s, w], [n, e]] with a 500 m margin, at the
   finest cell that fits the engine and the most detailed zoom whose tiles
   fit the request budget. */
function makeWindow(label: string, b: Bounds, mixCity: CityId, mixNote: string): LiveWindow {
  const [[s, w], [nn, e]] = b;
  const centre = { lat: (s + nn) / 2, lng: (w + e) / 2 };
  const { kx, ky } = mPerDeg(centre.lat);
  const sideM = Math.max((e - w) * kx, (nn - s) * ky) + 1000;
  const cellM = CELL_STEPS.find(c => Math.ceil(sideM / c) <= MAX_CELLS_PER_SIDE) ?? 500;
  const n = Math.ceil(sideM / cellM), half = n * cellM / 2;
  const bounds: Bounds = [[centre.lat - half / ky, centre.lng - half / kx], [centre.lat + half / ky, centre.lng + half / kx]];
  let z = 13, tiles = tilesFor(bounds, z);
  while (tiles.length > MAX_TILES && z > 10) { z--; tiles = tilesFor(bounds, z); }
  return { id: [centre.lat.toFixed(5), centre.lng.toFixed(5), n, cellM, z].join('|'), label, centre, n, cellM, z, tiles, bounds, mixCity, mixNote };
}
const toBounds = (lb: L.LatLngBounds): Bounds => [[lb.getSouth(), lb.getWest()], [lb.getNorth(), lb.getEast()]];
const MUMBAI_NOTE = 'Mumbai has no fleet mix of its own in the model yet; Bengaluru’s stands in.';
const PICKS: [Pick, string][] = [['del', 'Delhi NCR'], ['mum', 'Mumbai'], ['blr', 'Bengaluru']];

function windowFor(ds: Dataset, index: SafarIndex, pick: Pick): LiveWindow {
  if (ds.region === 'Delhi NCR') return makeWindow('Delhi NCR', toBounds(gridBounds(ds)), 'del', '');
  if (ds.region === 'Mumbai') return makeWindow('Mumbai', toBounds(gridBounds(ds)), 'blr', MUMBAI_NOTE);
  const grid = (id: string) => index.datasets.find(d => d.id === id);
  if (pick === 'del' && grid('delhi-pm25')) return makeWindow('Delhi NCR', toBounds(gridBounds(grid('delhi-pm25')!)), 'del', '');
  if (pick === 'mum' && grid('mumbai-pm25')) return makeWindow('Mumbai', toBounds(gridBounds(grid('mumbai-pm25')!)), 'blr', MUMBAI_NOTE);
  const c = CITIES.blr.centre, { kx, ky } = mPerDeg(c.lat), h = 20000;
  return makeWindow('Bengaluru', [[c.lat - h / ky, c.lng - h / kx], [c.lat + h / ky, c.lng + h / kx]], 'blr', '');
}

/* Fleet-weighted emission factor of each vehicle type, g/km, for a city's mix. */
function fleetEFs(city: CityId, sp: SpeciesKey): Record<ClassKey, number> {
  const mix = CITIES[city].mix;
  return Object.fromEntries(CLASS_KEYS.map(c => [c, stages.reduce((t, st) => t + mix[c][st.key] * BASE_EF[c][sp] * stageMult[st.key][sp], 0)])) as Record<ClassKey, number>;
}

/* SAFAR cells that take live transport: wholly inside the live window and
   inside the dataset's outline. */
function coverOf(ds: Dataset, win: LiveWindow, mask: Uint8Array) {
  const covered = new Uint8Array(ds.cols * ds.rows);
  const [[s, w], [nn, e]] = win.bounds, eps = 1e-9;
  let cells = 0;
  for (let r = 0; r < ds.rows; r++) {
    const la0 = ds.lat0 + (r - 0.5) * ds.dlat, la1 = la0 + ds.dlat;
    if (la0 < s - eps || la1 > nn + eps) continue;
    for (let c = 0; c < ds.cols; c++) {
      const i = r * ds.cols + c, lo0 = ds.lon0 + (c - 0.5) * ds.dlon, lo1 = lo0 + ds.dlon;
      if (mask[i] && lo0 >= w - eps && lo1 <= e + eps) { covered[i] = 1; cells++; }
    }
  }
  return { covered, cells };
}

/* ── saved view settings (per browser, optional) ─────────────────────── */
const SAVE_KEY = 'safar-live-view-2';
interface Saved {
  ds?: string; basemap?: BasemapId; borders?: boolean; outline?: boolean; flow?: boolean; pick?: Pick; smooth?: boolean; lines?: boolean;
  roads?: boolean; names?: boolean; hotOn?: boolean; placesOn?: boolean; kinds?: Record<string, boolean>; opacity?: number
}
function readSaved(): Saved {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') as Saved; } catch { return {}; }
}
const DEFAULT_KINDS: Record<PlaceKind, boolean> = { school: true, hospital: true, elderly: true, park: false, market: true, transit: true, stadium: false };

interface LoadState { progress: { done: number; total: number } | null; info: { tiles: number; sources: SourceLoad[] } | null; error: string }

export default function SafarLivePage() {
  const saved = useRef(readSaved()).current;
  const el = useRef<HTMLDivElement>(null);
  const mapPanel = useRef<HTMLElement>(null);

  const [index, setIndex] = useState<SafarIndex | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [dsId, setDsId] = useState(saved.ds ?? 'delhi-pm25');
  const [grid, setGrid] = useState<{ id: string; data: Float32Array } | null>(null);
  const [pick, setPick] = useState<Pick>(saved.pick ?? 'del');

  /* what is summed */
  const [liveOn, setLiveOn] = useState(true);
  const [on, setOn] = useState<Record<SectorKey, boolean>>(OTHER_ON);
  const [fillOutside, setFillOutside] = useState(true);
  const [calib, setCalib] = useState<Calib>('bottomup');
  const [dustFollows, setDustFollows] = useState(false);

  /* how it is drawn */
  const [colorBy, setColorBy] = useState<ColorBy>('load');
  const [unit, setUnit] = useState<Unit>('cell');
  const [rate, setRate] = useState<Rate>('hr');
  const [mode, setMode] = useState<ScaleMode>('log');
  const [gridOn, setGridOn] = useState(true);
  const [opacity, setOpacity] = useState(saved.opacity ?? 0.7);
  const [smooth, setSmooth] = useState(saved.smooth ?? false);
  const [lines, setLines] = useState(saved.lines ?? true);
  const [basemap, setBasemap] = useState<BasemapId>(saved.basemap && saved.basemap in BASEMAPS ? saved.basemap : 'esri');
  const [borders, setBorders] = useState(saved.borders ?? true);
  const [roads, setRoads] = useState(saved.roads ?? true);
  const [names, setNames] = useState(saved.names ?? true);
  const [outline, setOutline] = useState(saved.outline ?? true);
  const [flow, setFlow] = useState(saved.flow ?? false);
  const [flowOpacity, setFlowOpacity] = useState(0.6);
  const [hotOn, setHotOn] = useState(saved.hotOn ?? true);
  const [topPct, setTopPct] = useState(TOP_DEFAULT);
  const [placesOn, setPlacesOn] = useState(saved.placesOn ?? true);
  const [kinds, setKinds] = useState<Record<string, boolean>>({ ...DEFAULT_KINDS, ...saved.kinds });
  const [bufferM, setBufferM] = useState(500);

  /* selection and view */
  const [hover, setHover] = useState<number | null>(null);
  const [sel, setSel] = useState<Selection | null>(null);
  const [area, setArea] = useState<Area>('all');
  const [viewBox, setViewBox] = useState<L.LatLngBounds | null>(null);
  const [zoom, setZoom] = useState(10);

  /* live traffic */
  const [keys, setKeys] = useState(initialKeys);
  const key = keys.tomtom;
  const [keyDraft, setKeyDraft] = useState('');
  const [load, setLoad] = useState<LoadState>({ progress: null, info: null, error: '' });
  const [result, setResult] = useState<{ win: string; species: SpeciesKey; res: TrafficResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const worker = useRef<Worker | null>(null);
  const loadReq = useRef(0);
  const reqId = useRef(0);
  const [loadedSeq, setLoadedSeq] = useState(0);

  /* time */
  const [now, setNow] = useState(() => Date.now());
  const [follow, setFollow] = useState(true);
  const [date, setDate] = useState(() => dateKey(Date.now()));
  const [hour, setHour] = useState(() => new Date().getHours());
  const [day, setDay] = useState<(Snapshot | null)[]>(() => new Array(24).fill(null));
  const [days, setDays] = useState<Map<string, number[]>>(new Map());
  const [histSeq, setHistSeq] = useState(0);
  const [playing, setPlaying] = useState(false);

  const ds = index?.datasets.find(d => d.id === dsId) ?? null;
  const data = grid && grid.id === dsId ? grid.data : null;
  const dsRef = useRef(ds);
  dsRef.current = ds;
  const st = BASEMAPS[basemap];
  const dark = st.dark;
  const species: SpeciesKey = ds?.pollutant === 'PM10' ? 'pm10' : 'pm25';
  const today = dateKey(now), nowHour = new Date(now).getHours();

  const win = useMemo(() => (ds && index ? windowFor(ds, index, pick) : null), [ds, index, pick]);
  const winRef = useRef(win);
  winRef.current = win;

  useEffect(() => { loadIndex().then(setIndex).catch(e => setErr(String(e.message || e))); }, []);
  useEffect(() => {
    if (!ds) return;
    let alive = true;
    setErr(null);
    loadGrid(ds).then(g => alive && setGrid({ id: ds.id, data: g })).catch(e => alive && setErr(String(e.message || e)));
    return () => { alive = false; };
  }, [ds]);
  useEffect(() => {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ ds: dsId, basemap, borders, outline, flow, pick, smooth, lines, roads, names, hotOn, placesOn, kinds, opacity }));
    } catch { /* storage blocked */ }
  }, [dsId, basemap, borders, outline, flow, pick, smooth, lines, roads, names, hotOn, placesOn, kinds, opacity]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);
  /* following live: the slider sits on today, this hour */
  useEffect(() => { if (follow) { setDate(today); setHour(nowHour); } }, [follow, today, nowHour]);

  /* ── live traffic: one worker per window, since its tiles are stored in
     metres about the window's centre. PM2.5 and PM10 of one grid share it. */
  const params: TrafficParams | null = useMemo(() => {
    if (!win || !ds) return null;
    const one = Object.fromEntries(CLASS_KEYS.map(c => [c, 1])) as Record<ClassKey, number>;
    return {
      domainKm: win.n * win.cellM / 1000, cellM: win.cellM, species, vehicle: 'all', ef: fleetEFs(win.mixCity, species), classScale: one,
      area: null, metric: 'emission', source: 'tomtom', network: 'tomtom', weights: { tomtom: 1, here: 0, mapbox: 0, google: 0 },
      target: { lon0: ds.lon0, lat0: ds.lat0, dlon: ds.dlon, dlat: ds.dlat, cols: ds.cols, rows: ds.rows }
    };
  }, [win, species, ds]);

  const postLoad = (w: Worker, lw: LiveWindow, k: string, refresh: boolean) => {
    loadReq.current += 1;
    setLoad(l => ({ ...l, progress: { done: 0, total: 0 }, error: '' }));
    w.postMessage({
      type: 'load', reqId: loadReq.current, need: [{ id: 'tomtom', key: k }], z: lw.z, tiles: lw.tiles, bounds: lw.bounds,
      refresh, roadsUrl: null, city: lw.mixCity, centre: lw.centre
    });
  };

  const speciesReq = useRef<SpeciesKey>('pm25');
  useEffect(() => {
    if (!win || !key) return;
    const w = new Worker(new URL('../traffic/trafficWorker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    const winId = win.id;
    setResult(null);
    setLoad({ progress: null, info: null, error: '' });
    w.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'progress') {
        if (m.reqId === loadReq.current) setLoad(l => ({ ...l, progress: { done: m.done, total: m.total } }));
      } else if (m.type === 'loaded') {
        if (m.reqId !== loadReq.current) return;
        setLoad({ progress: null, info: { tiles: m.tiles, sources: m.sources }, error: '' });
        setLoadedSeq(x => x + 1);
      } else if (m.type === 'result') {
        if (m.reqId !== reqId.current) return;
        setResult({ win: winId, species: speciesReq.current, res: m as TrafficResult });
        setBusy(false);
      } else if (m.type === 'error') {
        setLoad(l => ({ ...l, progress: null, error: m.message }));
        setBusy(false);
      }
    };
    postLoad(w, win, key, false);
    return () => { w.terminate(); if (worker.current === w) worker.current = null; };
  }, [win?.id, key]);

  useEffect(() => {
    if (!loadedSeq || !params || !worker.current) return;
    reqId.current += 1;
    speciesReq.current = params.species;
    setBusy(true);
    worker.current.postMessage({ type: 'compute', reqId: reqId.current, params });
  }, [loadedSeq, params]);

  const refresh = () => { const w = worker.current, lw = winRef.current; if (w && lw && key) postLoad(w, lw, key, true); };
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    if (!autoRefresh) return;
    const t = setInterval(() => refreshRef.current(), 10 * 60 * 1000);
    return () => clearInterval(t);
  }, [autoRefresh]);

  const res = result && win && result.win === win.id && result.species === species ? result.res : null;
  const fetchedAt = load.info?.sources[0]?.fetchedTo || 0;
  const liveNow = res?.target && ds && res.target.length === ds.cols * ds.rows ? res.target : null;

  /* record every live result under its date and hour */
  useEffect(() => {
    if (!liveNow || !ds || !res) return;
    const at = fetchedAt || Date.now();
    saveSnapshot({ ds: ds.id, date: dateKey(at), hour: new Date(at).getHours(), at, live: liveNow, meanSpeed: res.traffic.meanSpeed, congested: res.traffic.congestedShare })
      .then(() => setHistSeq(x => x + 1)).catch(() => { /* private mode: no recording */ });
  }, [liveNow]);
  useEffect(() => {
    if (!ds) return;
    let alive = true;
    recordedDays(ds.id).then(m => alive && setDays(m)).catch(() => {});
    loadDay(ds.id, date).then(d => alive && setDay(d)).catch(() => alive && setDay(new Array(24).fill(null)));
    return () => { alive = false; };
  }, [ds, date, histSeq]);

  /* ── map ───────────────────────────────────────────────────────────── */
  const r = useSafarMap(el, [[28.29, 76.79], [28.95, 77.59]], ll => { const d = dsRef.current; return d ? cellIndex(d, ll.lat, ll.lng) : null; }, {
    hover: setHover,
    click: i => setSel(i == null ? null : { type: 'cell', i }),
    view: (b, z) => { setViewBox(b); setZoom(z); }
  });
  useBaseLayers(r, { basemap, borders: borders && !st.official, roads, names });

  useEffect(() => {
    if (!r || !flow || !key) return;
    const layer = L.tileLayer(rasterFlowUrl(key), { pane: 'safarFlow', attribution: 'Traffic flow © TomTom', maxZoom: 18, opacity: flowOpacity }).addTo(r.map);
    return () => { layer.remove(); };
  }, [r, flow, key, flowOpacity]);

  /* a new dataset or window: frame it, drop the old selection */
  const lastFrame = useRef('');
  useEffect(() => {
    if (!r || !ds || !win) return;
    const frame = ds.region === 'India' ? 'india|' + win.id : ds.region;
    if (frame === lastFrame.current) return;
    setSel(null); setHover(null);
    r.map.fitBounds(ds.region === 'India' ? L.latLngBounds(win.bounds) : gridBounds(ds), { padding: [12, 12], animate: false });
    lastFrame.current = frame;
  }, [r, ds, win]);

  /* ── the inventory: SAFAR sectors + live transport, kg/hr per cell ─── */
  const mask = useMemo(() => (ds && data ? footprint(ds, data) : null), [ds, data]);
  const cover = useMemo(() => (ds && mask && win ? coverOf(ds, win, mask) : null), [ds, mask, win]);
  const diurnal = win ? CITIES[win.mixCity].diurnal : [];
  const prof = useMemo(() => {
    const m = diurnal.reduce((a, b) => a + b, 0) / (diurnal.length || 1);
    return diurnal.map(v => v / m);
  }, [diurnal]);

  /* Hours with no recording: the day's recorded pattern (each recording
     divided by its hour's profile, averaged) on this hour's profile; with no
     recording that day, SAFAR 2018 transport on the profile. g/hr per cell. */
  const basis = useMemo(() => {
    if (!ds || !data || !cover) return null;
    const n = ds.cols * ds.rows, rec = day.filter((s): s is Snapshot => !!s && s.live.length === n);
    const out = new Float32Array(n);
    if (rec.length) {
      for (const s of rec) { const f = prof[s.hour] || 1; for (let i = 0; i < n; i++) if (cover.covered[i]) out[i] += s.live[i] / f / rec.length; }
      return { cells: out, from: 'recorded' as const, count: rec.length };
    }
    for (let i = 0; i < n; i++) if (cover.covered[i]) out[i] = data[i] * KGH_PER_TYR * 1000;
    return { cells: out, from: 'safar' as const, count: 0 };
  }, [ds, data, cover, day, prof]);

  const kindOfHour = (h: number): HourKind => {
    if (date === today && h === nowHour && liveNow) return 'live';
    if (day[h]) return 'recorded';
    if (date === today && h > nowHour) return 'later';
    return 'modelled';
  };
  const hourKind = follow && liveNow ? 'live' : kindOfHour(hour);

  /* transport of the shown hour on every SAFAR cell, g/hr */
  const liveCells = useMemo(() => {
    if (!ds || !basis) return null;
    if (hourKind === 'live') return liveNow;
    if (hourKind === 'recorded' && day[hour] && day[hour]!.live.length === ds.cols * ds.rows) return day[hour]!.live;
    const f = prof[hour] ?? 1, out = new Float32Array(basis.cells.length);
    for (let i = 0; i < out.length; i++) out[i] = basis.cells[i] * f;
    return out;
  }, [ds, basis, hourKind, liveNow, day, hour, prof]);

  /* the 24-hour strip: transport over the covered cells, kg/hr */
  const strip = useMemo(() => {
    if (!ds || !basis || !cover) return null;
    const n = ds.cols * ds.rows;
    const sum = (a: Float32Array) => { let s = 0; for (let i = 0; i < n; i++) if (cover.covered[i]) s += a[i]; return s / 1000; };
    const base = sum(basis.cells);
    return Array.from({ length: 24 }, (_, h) => {
      const k = kindOfHour(h);
      const v = k === 'live' && liveNow ? sum(liveNow) : k === 'recorded' ? sum(day[h]!.live) : k === 'later' ? 0 : base * (prof[h] ?? 1);
      return { h, k, v };
    });
  }, [ds, basis, cover, day, liveNow, prof, date, today, nowHour]);

  const coverStats = useMemo(() => {
    if (!ds || !data || !cover || !liveCells) return null;
    let safar = 0, live = 0;
    for (let i = 0; i < cover.covered.length; i++) if (cover.covered[i]) { safar += data[i] * KGH_PER_TYR; live += liveCells[i] / 1000; }
    return { safar, live, k: live > 0 ? safar / live : 1 };
  }, [ds, data, cover, liveCells]);
  const liveK = calib === 'matched' && coverStats ? coverStats.k : 1;
  const liveUsed = coverStats ? coverStats.live * liveK : 0;
  const dustK = dustFollows && liveOn && coverStats && coverStats.safar > 0 ? liveUsed / coverStats.safar : 1;
  const hasGaps = !!(cover && mask && cover.cells < mask.reduce((a, b) => a + b, 0));
  const liveAvailable = !!liveCells;

  const layers = useMemo(() => {
    if (!ds || !data || !mask) return null;
    const n = ds.cols * ds.rows, out = new Float32Array(LAYERS.length * n);
    const cov = cover?.covered;
    for (let i = 0; i < n; i++) {
      if (!mask[i]) continue;
      const c = !!(cov && cov[i] && liveCells);
      for (let s = 0; s < 6; s++) {
        let v = data[s * n + i] * KGH_PER_TYR;
        if (s === 0) { if (!(on.TRN || (liveOn && fillOutside && !c))) v = 0; }
        else if (!on[SECTORS[s].k]) v = 0;
        else if (s === 1 && c) v *= dustK;
        out[s * n + i] = v;
      }
      if (liveOn && c && liveCells) out[LIVE * n + i] = liveCells[i] / 1000 * liveK;
    }
    return out;
  }, [ds, data, mask, cover, liveCells, on, liveOn, fillOutside, liveK, dustK]);

  const field = useMemo(() => {
    if (!ds || !layers) return null;
    const n = ds.cols * ds.rows, f = new Float32Array(n), m = rate === 'hr' ? 1 : 8760 / 1000;
    for (let s = 0; s < LAYERS.length; s++) for (let i = 0, o = s * n; i < n; i++) f[i] += layers[o + i];
    for (let rr = 0; rr < ds.rows; rr++) {
      const a = unit === 'km2' ? cellArea(ds, rr) : 1;
      for (let i = rr * ds.cols, e = i + ds.cols; i < e; i++) f[i] = f[i] * m / a;
    }
    return f;
  }, [ds, layers, unit, rate]);

  const scale = useMemo(() => {
    if (!field) return null;
    return makeScale(colorBy === 'load' ? mode : 'log', percentile(field, 0.998), mode === 'quantile' && colorBy === 'load' ? field : undefined);
  }, [field, mode, colorBy]);

  const paint: GridPaint | null = useMemo(() => {
    if (!ds || !layers || !field || !scale) return null;
    const { rgba, t } = cellColors(ds, field, scale, colorBy, layers, ONES, LAYER_RGB, SHARE);
    return { ds, rgba, t: colorBy === 'load' ? t : null, lut: LUT, smooth, lines, dark };
  }, [ds, layers, field, scale, colorBy, smooth, lines, dark]);
  useGrid(r, paint, gridOn, opacity);
  const pinned = sel?.type === 'cell' ? sel.i : sel?.type === 'place' && ds ? cellIndex(ds, sel.p.lat, sel.p.lng) : null;
  usePin(r, ds, pinned, dark);

  /* the dataset's outline, and the cells taking live transport */
  useEffect(() => {
    if (!r || !ds || !mask || !outline) return;
    const layer = outlineLayer(ds, mask, 'safarOutline', dark).addTo(r.map);
    return () => { layer.remove(); };
  }, [r, ds, mask, outline, dark]);
  const coveredOutline = useMemo(() => (ds && cover && hasGaps ? outlineOf(ds, cover.covered) : null), [ds, cover, hasGaps]);
  useEffect(() => {
    if (!r || !coveredOutline || !liveOn) return;
    const layer = L.polyline(coveredOutline, { pane: 'safarOutline', color: LIVE_COLOR, weight: 2, dashArray: '6 4', interactive: false, smoothFactor: 0 }).addTo(r.map);
    return () => { layer.remove(); };
  }, [r, coveredOutline, liveOn]);

  /* ── hotspots and places ───────────────────────────────────────────── */
  const hot = useMemo(() => (ds && field && mask ? findHotspots(ds, field, mask, 1 - topPct / 100, layers, LAYERS.length) : null), [ds, field, mask, topPct, layers]);
  const rk = useMemo(() => (field && mask ? ranker(field, mask) : null), [field, mask]);
  const region = ds ? placesRegion(ds.region === 'India' ? (pick === 'del' ? 'Delhi NCR' : pick === 'mum' ? 'Mumbai' : '') : ds.region) : null;
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [placesErr, setPlacesErr] = useState('');
  useEffect(() => {
    setPlaces(null); setPlacesErr('');
    if (!region) return;
    let alive = true;
    loadPlaces(region).then(p => alive && setPlaces(p)).catch(e => alive && setPlacesErr(String(e.message || e)));
    return () => { alive = false; };
  }, [region]);

  const exposed = useMemo(() => (ds && hot && places && field ? exposedPlaces(ds, hot, places, field, bufferM, kinds) : []), [ds, hot, places, field, bufferM, kinds]);
  const zoneName = useMemo(() => {
    const out = new Map<number, string>();
    if (!hot || !places) return out;
    for (const z of hot.zones) {
      let best = '', bd = Infinity;
      const kx = Math.cos(z.lat * DEG);
      for (const p of places) {
        if (!p.name) continue;
        const d = (p.lat - z.lat) ** 2 + ((p.lng - z.lng) * kx) ** 2;
        if (d < bd) { bd = d; best = p.name; }
      }
      if (best && Math.sqrt(bd) * 111.32 < 2) out.set(z.id, best);
    }
    return out;
  }, [hot, places]);

  const fieldRef = useRef(field);
  fieldRef.current = field;
  const hotRef = useRef(hot);
  hotRef.current = hot;
  const placeTip = (p: Place) => {
    const d = dsRef.current, f = fieldRef.current, h = hotRef.current;
    const i = d ? cellIndex(d, p.lat, p.lng) : null;
    const v = i != null && f ? f[i] : 0;
    const z = i != null && h ? h.zoneOf[i] : 0;
    const near = i != null && h && !z && h.dist[i] < Infinity ? `${fmtDist(h.dist[i])} from hotspot ${h.near[i]}` : '';
    const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    return `<b>${esc(p.name || KIND_BY[p.kind].one)}</b><br>${KIND_BY[p.kind].one}<br>Cell: ${esc(fmtVal(v, rate, unit))}${z ? `<br><span class="gis-tip-alert">Inside hotspot ${z}</span>` : near ? `<br>${near}` : ''}`;
  };
  const openPlace = (p: Place) => setSel({ type: 'place', p });
  const zoneSel = sel?.type === 'zone' ? sel.id : null;
  useHotspotLayer(r, ds, hot, hotOn, zoneSel, id => flyToZone(id));
  /* a selected hotspot: only the places inside it */
  const placeOnly = useMemo(() => (ds && hot && zoneSel != null ? (p: Place) => { const i = cellIndex(ds, p.lat, p.lng); return i != null && hot.zoneOf[i] === zoneSel; } : null), [ds, hot, zoneSel]);
  const insideCount = useMemo(() => (placeOnly && places ? places.filter(p => kinds[p.kind] && placeOnly(p)).length : 0), [placeOnly, places, kinds]);
  const placeFocus = useMemo(() => { const ids = new Set(exposed.map(x => x.p.i)); return (p: Place) => ids.has(p.i); }, [exposed]);
  /* places whose cell is at a high or severe emission level */
  const placeLevel = useMemo(() => {
    const m = new Map<number, ReturnType<NonNullable<typeof rk>['severity']>>();
    if (!ds || !places || !field || !rk) return m;
    for (const p of places) { const i = cellIndex(ds, p.lat, p.lng); if (i != null) m.set(p.i, rk.severity(field[i])); }
    return m;
  }, [ds, places, field, rk]);
  const placeAlert = useMemo(() => (p: Place) => placeLevel.get(p.i)?.k === 'severe', [placeLevel]);
  const placeHigh = useMemo(() => (p: Place) => placeLevel.get(p.i)?.k === 'high', [placeLevel]);
  usePlacesLayer(r, places, kinds, placesOn, placeTip, openPlace, placeFocus, placeAlert, sel?.type === 'place' ? sel.p.i : null, placeOnly);

  /* distance from the selected hotspot alone, when one is selected */
  const zoneDist = useMemo(() => (ds && hot && zoneSel != null ? distanceFrom(ds, i => hot.zoneOf[i] === zoneSel) : null), [ds, hot, zoneSel]);
  const distNow = zoneDist ?? hot?.dist ?? null;
  /* places within the chosen distance: of any hotspot, or of the selected one */
  const exposedNow = useMemo(() => {
    if (!zoneDist || !ds || !places || !field) return exposed;
    const out: typeof exposed = [];
    for (const p of places) {
      if (!kinds[p.kind]) continue;
      const i = cellIndex(ds, p.lat, p.lng);
      if (i == null || zoneDist[i] > bufferM) continue;
      out.push({ p, cell: i, value: field[i], zone: zoneSel!, dist: zoneDist[i] });
    }
    return out.sort((a, b) => a.dist - b.dist || b.value - a.value);
  }, [zoneDist, exposed, ds, places, field, kinds, bufferM, zoneSel]);
  /* how close each kind of place is to a hotspot (or the selected one), in distance bands */
  const proximity = useMemo(() => {
    if (!ds || !distNow || !places) return null;
    const rows = PLACE_KINDS.filter(k => kinds[k.k]).map(k => ({ k, counts: BANDS.map(() => 0) }));
    const by = new Map(rows.map(x => [x.k.k as string, x]));
    for (const p of places) {
      const row = by.get(p.kind);
      if (!row) continue;
      const i = cellIndex(ds, p.lat, p.lng);
      if (i == null) continue;
      row.counts[bandOf(distNow[i])]++;
    }
    return rows;
  }, [ds, distNow, places, kinds]);
  const atRisk = useMemo(() => (places ?? []).filter(p => kinds[p.kind] && KIND_BY[p.kind].sensitive && placeAlert(p)), [places, kinds, placeAlert]);
  const atHigh = useMemo(() => (places ?? []).filter(p => kinds[p.kind] && KIND_BY[p.kind].sensitive && placeHigh(p)).length, [places, kinds, placeHigh]);

  /* ── totals over the area (map view or whole grid), kg/hr ──────────── */
  const stats = useMemo(() => {
    if (!ds || !layers || !field || !mask) return null;
    let c0 = 0, c1 = ds.cols - 1, r0 = 0, r1 = ds.rows - 1;
    if (area === 'view' && viewBox) {
      c0 = Math.max(c0, Math.ceil((viewBox.getWest() - ds.lon0) / ds.dlon - 0.5));
      c1 = Math.min(c1, Math.floor((viewBox.getEast() - ds.lon0) / ds.dlon + 0.5));
      r0 = Math.max(r0, Math.ceil((viewBox.getSouth() - ds.lat0) / ds.dlat - 0.5));
      r1 = Math.min(r1, Math.floor((viewBox.getNorth() - ds.lat0) / ds.dlat + 0.5));
    }
    const n = ds.cols * ds.rows, by = LAYERS.map(() => 0);
    let cells = 0;
    for (let rr = r0; rr <= r1; rr++) for (let c = c0; c <= c1; c++) {
      const i = rr * ds.cols + c;
      if (!mask[i]) continue;
      cells++;
      for (let s = 0; s < LAYERS.length; s++) by[s] += layers[s * n + i];
    }
    return { cells, by, total: by.reduce((a, b) => a + b, 0) };
  }, [ds, layers, field, mask, area, viewBox]);

  /* ── a single cell: hovered or pinned ──────────────────────────────── */
  const cellInfo = (i: number | null) => {
    if (!ds || !layers || i == null || !mask?.[i]) return null;
    const n = ds.cols * ds.rows, rr = Math.floor(i / ds.cols), c = i % ds.cols;
    const vals = LAYERS.map((_, s) => layers[s * n + i]);
    const total = vals.reduce((a, b) => a + b, 0);
    const best = vals.indexOf(Math.max(...vals));
    return { r: rr, c, lat: ds.lat0 + rr * ds.dlat, lng: ds.lon0 + c * ds.dlon, area: cellArea(ds, rr), vals, total, best, covered: !!cover?.covered[i] && !!liveCells, zone: hot?.zoneOf[i] ?? 0 };
  };
  const hov = cellInfo(hover);
  const pin = cellInfo(pinned);
  const shown = (kgh: number, a = 1) => fmtVal(toRate(kgh, rate) / (unit === 'km2' ? a : 1), rate, unit);

  const flyToZone = (id: number) => {
    const z = hot?.zones.find(x => x.id === id);
    if (!z || !ds) return;
    setSel({ type: 'zone', id });
    let b = cellBounds(ds, z.cells[0]);
    for (const i of z.cells) b = b.extend(cellBounds(ds, i));
    /* keep the zone clear of the Inspector panel, which overlays the map's right side */
    const side = r && r.map.getSize().x > 760 ? 400 : 24;
    r?.map.flyToBounds(b.pad(0.15), { duration: 0.7, maxZoom: 15, paddingTopLeft: [24, 24], paddingBottomRight: [side, 24] });
  };
  const flyToPlace = (p: Place) => { openPlace(p); r?.map.flyTo([p.lat, p.lng], Math.max(r.map.getZoom(), 15), { duration: 0.7 }); };

  const preset = (live: boolean, sectors: Record<SectorKey, boolean>) => { setLiveOn(live); setOn(sectors); };
  const saveKey = () => { const k = keyDraft.trim(); if (!k) return; storeKey('tomtom', k); setKeys(p => ({ ...p, tomtom: k })); setKeyDraft(''); };
  const forgetKey = () => { storeKey('tomtom', ''); setKeys(p => ({ ...p, tomtom: BUILD_KEYS.tomtom })); };

  /* ── time controls ─────────────────────────────────────────────────── */
  const goLive = () => { setPlaying(false); setFollow(true); };
  const setHourManual = (h: number) => { setFollow(false); setHour(h); };
  const setDateManual = (d: string) => { if (!d) return; setFollow(false); setDate(d); if (d === today && hour > nowHour) setHour(nowHour); };
  const maxHour = date === today ? nowHour : 23;
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setHour(h => (h >= maxHour ? 0 : h + 1)), 900);
    return () => clearInterval(t);
  }, [playing, maxHour]);
  const peak = strip ? strip.filter(x => x.k !== 'later').reduce((a, b) => (b.v > a.v ? b : a), { h: 0, v: -1, k: 'modelled' as HourKind }) : null;
  const low = strip ? strip.filter(x => x.k !== 'later').reduce((a, b) => (b.v < a.v ? b : a), { h: 0, v: Infinity, k: 'modelled' as HourKind }) : null;
  const avgDay = strip ? (() => { const xs = strip.filter(x => x.k !== 'later'); return xs.reduce((a, b) => a + b.v, 0) / (xs.length || 1); })() : 0;
  const stripMax = strip ? Math.max(...strip.map(x => x.v), 1e-9) : 1;
  const recDays = [...days.keys()].sort().reverse().slice(0, 6);
  const shownSnap = hourKind === 'recorded' ? day[hour] : null;

  const loading = !err && (!ds || !data);
  const bothTransport = liveOn && on.TRN && liveAvailable;
  const overlayNow: Overlay = liveOn && sameOn(on, OTHER_ON) ? 'rt' : !liveOn && sameOn(on, ALL_ON) ? 'safar' : liveOn && sameOn(on, NONE_ON) ? 'tomtom' : 'custom';
  const enabledSafar = SECTORS.filter(s => on[s.k]).length;
  const unitLabel = (rate === 'hr' ? 'kg/hr' : 't/yr annualised') + (unit === 'km2' ? ' per km²' : ' per cell');

  const liveStatus = !key ? 'No TomTom key: transport hours are estimated'
    : load.error ? load.error
    : load.progress ? `Loading TomTom traffic, ${load.progress.done} of ${load.progress.total || '…'} tiles`
    : busy ? 'Computing transport on every cell'
    : res && fetchedAt ? `TomTom traffic at ${clock(fetchedAt)}`
    : 'Waiting for traffic';
  const dotClass = load.error ? 'err' : load.progress || busy ? 'busy' : '';
  const hourLine = hourKind === 'live' ? `Live, TomTom at ${clock(fetchedAt || now)}`
    : hourKind === 'recorded' ? `Recorded TomTom at ${clock(shownSnap!.at)}`
    : basis?.from === 'recorded' ? `Estimated: this day's ${basis.count} recorded hour${basis.count === 1 ? '' : 's'} on ${win?.label}'s hourly profile`
    : `Estimated: SAFAR 2018 transport on ${win?.label ?? 'the city'}'s hourly profile`;

  const topZone = hot?.zones[0];
  const sensitiveNear = exposed.filter(x => KIND_BY[x.p.kind].sensitive).length;
  const finding = !hot || !stats ? '' : !hot.zones.length ? 'No hotspot zones at this threshold.'
    : `Hotspot 1${zoneName.get(1) ? ` near ${zoneName.get(1)}` : ''} holds ${fmtPct(topZone!.total / (field ? field.reduce((a, b) => a + b, 0) : 1))} of the ${ds?.pollutant} on the map` +
      (places ? `; ${sensitiveNear} school${sensitiveNear === 1 ? '' : 's'}, hospital${sensitiveNear === 1 ? '' : 's'} and care home${sensitiveNear === 1 ? '' : 's'} lie within ${fmtDist(bufferM)} of a hotspot.` : '.');

  const byKind = PLACE_KINDS.map(k => ({ k, inside: exposedNow.filter(x => x.p.kind === k.k && x.dist === 0).length, near: exposedNow.filter(x => x.p.kind === k.k).length, all: places?.filter(p => p.kind === k.k).length ?? 0 }));

  /* the shown day at some cells, kg/hr: the 2018 sectors as set, plus the
     transport of each hour (live, recorded or estimated) */
  const profileFor = (cs: number[]): HourDatum[] => {
    const n = ds ? ds.cols * ds.rows : 0;
    let base = 0;
    if (layers) for (const i of cs) for (let s = 0; s < 6; s++) base += layers[s * n + i];
    return Array.from({ length: 24 }, (_, h) => {
      const k = kindOfHour(h);
      if (k === 'later') return { h, v: null, k };
      let t = 0;
      if (liveOn && cover && basis) {
        const src = k === 'live' ? liveNow : k === 'recorded' ? day[h]!.live : null, f = prof[h] ?? 1;
        for (const i of cs) if (cover.covered[i]) t += src ? src[i] : basis.cells[i] * f;
        t = t / 1000 * liveK;
      }
      return { h, v: base + t, k };
    });
  };
  const fieldTotal = field ? field.reduce((a, b) => a + b, 0) : 0;
  useMapTools(r, () => (ds ? (ds.region === 'India' && win ? win.bounds : gridBounds(ds)) : null), mapPanel);
  const threshold = hot && (
    <div className="thr">
      <label className="thr-head" htmlFor="thr-range"><span>Hotspot: cells in the top</span><b>{topPct}%</b></label>
      <Range id="thr-range" min={TOP_MIN} max={TOP_MAX} step={TOP_STEP} value={topPct} set={setTopPct} color="#c8231b" />
      <div className="thr-scale meta"><span>{TOP_MIN}%, fewer</span><span>{TOP_MAX}%, more</span></div>
      <div className="meta">At or above {fmtVal(hot.threshold, rate, unit)} · {hot.zones.length} zone{hot.zones.length === 1 ? '' : 's'}{hot.zones.length >= MAX_ZONES ? ` (the ${MAX_ZONES} largest)` : ''}</div>
    </div>
  );

  return (
    <div className="sl-page">
    <div className="sl">
      <div className="sl-main">
        <section ref={mapPanel} className="blueprint panel sl-map-panel" aria-label="Emission map">
          <header className="sl-head">
            <div className="sl-title">
              <h2>{ds ? `${ds.region} ${ds.pollutant} emission` : 'SAFAR + TomTom emission'}</h2>
              <p className="sl-finding pretty">{err ? 'Could not load the SAFAR grids: ' + err : loading ? 'Loading the grid…' : finding}</p>
              {atRisk.length > 0 && (
                <button type="button" className="sl-alert" onClick={() => document.getElementById('proximity')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                  <Icon name="alert" size={16} />
                  <span><b>{atRisk.length} sensitive place{atRisk.length === 1 ? '' : 's'}</b> stand in severe {ds?.pollutant} emission cells (top 1%) at {hh(hour)}: {PLACE_KINDS.filter(k => k.sensitive).map(k => { const c = atRisk.filter(p => p.kind === k.k).length; return c ? `${c} ${k.label.toLowerCase().split(' ')[0]}` : ''; }).filter(Boolean).join(', ')}{atHigh ? `; ${atHigh} more in high cells (top 5%)` : ''}.</span>
                </button>
              )}
            </div>
            <div className="sl-status">
              <span className={'gis-dot ' + dotClass} aria-hidden="true" />
              <span>{liveStatus}</span>
              {key && <button type="button" className="tab tab-xs" onClick={refresh} disabled={!!load.progress}>Refresh</button>}
            </div>
          </header>

          <MapToolbar label="Map settings">
            <MapMenu id="dataset" icon="data" title="Dataset" value={ds ? `${ds.region} ${ds.pollutant}` : 'Loading…'} width={340}>
              <MenuGroup title="SAFAR data to overlay" note={index ? `${index.datasets.length} grids` : ''}>
                <div className="mtb-opts" role="radiogroup" aria-label="SAFAR dataset">
                  {(index?.datasets ?? []).map(d => (
                    <button key={d.id} type="button" role="radio" aria-checked={d.id === dsId} className={'mtb-opt' + (d.id === dsId ? ' on' : '')} onClick={() => setDsId(d.id)}>
                      <span className="mtb-radio" aria-hidden="true" />
                      <span className="mtb-opt-t">{d.region} · {d.pollutant}</span>
                      <span className="meta">{d.res}</span>
                    </button>
                  ))}
                  {!index && <span className="meta">Loading…</span>}
                </div>
              </MenuGroup>
              {ds?.region === 'India' && (
                <MenuGroup title="TomTom live window">
                  <Seg value={pick} set={setPick} label="Live traffic window" items={PICKS} />
                </MenuGroup>
              )}
              {ds && win && <p className="meta pretty" style={{ margin: 0 }}>{ds.cols} × {ds.rows} cells of {ds.dlon}°. TomTom window: {win.label}, {(win.n * win.cellM / 1000).toFixed(0)} km square, {win.tiles.length} tiles.</p>}
            </MapMenu>

            <MapMenu id="layers" icon="layers" title="Map layers" value={`${[gridOn, flow, outline, roads, names].filter(Boolean).length} on · ${BASEMAPS[basemap].label}`} width={330}>
              <MenuGroup title="Base map">
                <select className="field-select" value={basemap} onChange={e => setBasemap(e.target.value as BasemapId)} aria-label="Base map">
                  {(Object.keys(BASEMAPS) as BasemapId[]).map(k => <option key={k} value={k}>{BASEMAPS[k].label}</option>)}
                </select>
              </MenuGroup>
              <MenuGroup title="Layers">
                <div className="lyr-list">
                  <LayerRow on={gridOn} set={setGridOn} name={`Emission grid, ${ds?.res ?? '400 m'}`}>
                    <Opacity value={opacity} set={setOpacity} label="Opacity" />
                    <div className="lyr-line"><span>Cells</span><Seg value={smooth ? 'smooth' : 'sharp'} set={v => setSmooth(v === 'smooth')} label="Cell drawing" items={[['sharp', 'Sharp'], ['smooth', 'Smooth']]} /></div>
                    <label className="lyr-check"><input type="checkbox" checked={lines} onChange={e => setLines(e.target.checked)} />Cell edges when zoomed in</label>
                  </LayerRow>
                  <LayerRow on={flow} set={setFlow} name="TomTom traffic lines" swatch={<i className="tt-key-flow" />} disabled={!key} note={key ? '' : 'needs key'}>
                    <Opacity value={flowOpacity} set={setFlowOpacity} label="Opacity" />
                  </LayerRow>
                  <LayerRow on={outline} set={setOutline} name="Dataset outline" swatch={<i className="live-key-outline" />} />
                  <LayerRow on={roads} set={setRoads} name="Roads above the grid" />
                  <LayerRow on={names} set={setNames} name="Place names above the grid" />
                  {!st.official && <LayerRow on={borders} set={setBorders} name="Official boundaries (Bhuvan)" note="national zoom" />}
                </div>
              </MenuGroup>
            </MapMenu>

            <MapMenu id="places" icon="pin" title="Places" value={`${hotOn ? 'Hotspots' : 'No hotspots'} · ${placesOn ? PLACE_KINDS.filter(k => kinds[k.k]).length + ' kinds' : 'no places'}`} width={330}>
              <div className="lyr-list">
                <LayerRow on={hotOn} set={setHotOn} name="Hotspots" swatch={<i className="sl-key-hot" />} note={hot ? `${hot.zones.length} zones` : ''}>{threshold}</LayerRow>
                <LayerRow on={placesOn} set={setPlacesOn} name="Gathering and sensitive places" note={places ? places.length.toLocaleString('en-IN') : region ? '' : 'Delhi, Mumbai'} disabled={!region}>
                  <div className="mtb-row">
                    <button type="button" className="crumb-link" onClick={() => setKinds(Object.fromEntries(PLACE_KINDS.map(k => [k.k, true])))}>All</button>
                    <button type="button" className="crumb-link" onClick={() => setKinds(Object.fromEntries(PLACE_KINDS.map(k => [k.k, false])))}>None</button>
                    <button type="button" className="crumb-link" onClick={() => setKinds(Object.fromEntries(PLACE_KINDS.map(k => [k.k, k.sensitive])))}>Sensitive only</button>
                  </div>
                  <div className="lyr-kinds">
                    {PLACE_KINDS.map(k => (
                      <label key={k.k} className="lyr-check">
                        <input type="checkbox" checked={!!kinds[k.k]} onChange={e => setKinds(x => ({ ...x, [k.k]: e.target.checked }))} />
                        <Icon name={k.icon} size={14} style={{ color: k.color }} />{k.label}
                        {places && <span className="meta mtb-count">{places.filter(p => p.kind === k.k).length.toLocaleString('en-IN')}</span>}
                      </label>
                    ))}
                  </div>
                </LayerRow>
              </div>
              <MenuGroup title="Distance from a hotspot">
                <Seg value={bufferM} set={setBufferM} label="Distance from a hotspot" items={[[0, 'Inside'], [500, '500 m'], [1000, '1 km'], [2000, '2 km']]} />
              </MenuGroup>
            </MapMenu>

            <MapMenu id="view" icon="palette" title="Overlay & colour" value={`${OVERLAY_LABEL[overlayNow]} · ${colorBy === 'load' ? 'Emission' : colorBy === 'dominant' ? 'Main source' : 'Transport share'}`} width={380} align="right">
              <MenuGroup title="Overlay on the grid">
                <div className="mtb-opts" role="radiogroup" aria-label="Overlay">
                  {(['rt', 'safar', 'tomtom'] as const).map(k => (
                    <button key={k} type="button" role="radio" aria-checked={overlayNow === k} className={'mtb-opt' + (overlayNow === k ? ' on' : '')}
                      onClick={() => (k === 'rt' ? preset(true, OTHER_ON) : k === 'safar' ? preset(false, ALL_ON) : preset(true, NONE_ON))}>
                      <span className="mtb-radio" aria-hidden="true" />
                      <span className="mtb-opt-t">{OVERLAY_LABEL[k]}</span>
                      <span className="meta">{OVERLAY_NOTE[k]}</span>
                    </button>
                  ))}
                </div>
                <div className="mtb-checks">
                  <label className="lyr-check"><input type="checkbox" checked={liveOn} onChange={e => setLiveOn(e.target.checked)} /><i className="safar-swatch" style={{ background: LIVE_COLOR }} />TomTom transport</label>
                  {SECTORS.map((s, k) => (
                    <label key={s.k} className="lyr-check"><input type="checkbox" checked={on[s.k]} onChange={e => setOn(o => ({ ...o, [s.k]: e.target.checked }))} /><i className="safar-swatch" style={{ background: s.color }} />{LAYERS[k].label}</label>
                  ))}
                </div>
                {bothTransport && <div className="live-warn pretty">Both transport layers are on, so transport is counted twice in the live cells.</div>}
              </MenuGroup>
              <MenuGroup title="Colour cells by">
                <Seg value={colorBy} set={setColorBy} label="Colour cells by" items={[['load', 'Emission'], ['dominant', 'Main source'], ['share', 'Transport share']]} />
                {colorBy === 'load' && <Seg value={mode} set={setMode} label="Colour scale" items={[['log', 'Log'], ['quantile', 'Quantile'], ['linear', 'Linear']]} />}
              </MenuGroup>
              <div className="mtb-two">
                <MenuGroup title="Rate"><Seg value={rate} set={setRate} label="Rate" items={[['hr', 'kg/hr'], ['yr', 't/yr']]} /></MenuGroup>
                <MenuGroup title="Unit"><Seg value={unit} set={setUnit} label="Unit" items={[['cell', 'Per cell'], ['km2', 'Per km²']]} /></MenuGroup>
              </div>
              <MenuGroup title="TomTom transport level">
                <Seg value={calib} set={setCalib} label="TomTom transport level" items={[['bottomup', 'Bottom-up'], ['matched', 'Matched to SAFAR']]} />
              </MenuGroup>
              <MenuGroup title="Source split" note={<Seg value={area} set={setArea} label="Area the totals cover" items={[['view', 'In view'], ['all', 'Whole grid']]} />}>
                {stats && stats.total > 0 ? (
                  <>
                    <div className="safar-stack" role="img" aria-label={'Source split: ' + LAYERS.map((l, k) => `${l.label} ${fmtPct(stats.by[k] / stats.total)}`).join(', ')}>
                      {LAYERS.map((l, k) => stats.by[k] > 0 && <span key={l.k} style={{ flexGrow: stats.by[k], background: l.color }} title={`${l.label} ${fmtPct(stats.by[k] / stats.total)}`} />)}
                    </div>
                    <div className="mtb-split">
                      {LAYERS.map((l, k) => ({ l, v: stats.by[k] })).filter(x => x.v > 0).sort((a, b) => b.v - a.v).map(x => (
                        <span key={x.l.k}><i className="safar-swatch" style={{ background: x.l.color }} />{x.l.label}<b>{fmtPct(x.v / stats.total)}</b></span>
                      ))}
                    </div>
                    <div className="safar-total"><span>Total</span><b>{fmtRate(toRate(stats.total, rate), rate)}<small> {ds?.pollutant}</small></b></div>
                  </>
                ) : <span className="meta">Nothing switched on.</span>}
              </MenuGroup>
            </MapMenu>
          </MapToolbar>

          <div className={'sl-map-wrap' + (sel ? ' has-insp' : '')}>
            <div ref={el} className="sl-map safar-map" role="region" aria-label="SAFAR and TomTom emission map" />
            <div className="sl-legend">
              {colorBy === 'load' && scale && (
                <div className="safar-ramp">
                  <div className="sl-legend-t">{ds?.pollutant}, {unitLabel}{mode === 'quantile' ? ', quantiles' : mode === 'log' ? ', log scale' : ''}</div>
                  <i className="safar-ramp-bar" style={{ background: `linear-gradient(90deg, ${[0, 0.2, 0.4, 0.6, 0.8, 1].map(t => rampHex(t)).join(',')})` }} />
                  <div className="safar-ramp-ticks">
                    {[0, 1 / 3, 2 / 3, 1].map(t => <div key={t}>{(t === 1 ? '≥ ' : '') + fmtVal(scale.valueAt(t), rate, unit).replace(' per km²', '')}</div>)}
                  </div>
                </div>
              )}
              {colorBy === 'dominant' && (
                <div className="sl-legend-keys">
                  {LAYERS.filter((_l, k) => (k === LIVE ? liveOn : on[SECTORS[k].k] || (k === 0 && liveOn && fillOutside && hasGaps))).map(l => (
                    <span key={l.k}><i className="lg-dot" style={{ background: l.color }} />{l.label}</span>
                  ))}
                </div>
              )}
              {colorBy === 'share' && (
                <div className="safar-ramp">
                  <div className="sl-legend-t">Transport share of each cell</div>
                  <i className="safar-ramp-bar" style={{ background: shareGradient }} />
                  <div className="safar-ramp-ticks"><div>0%</div><div>50%</div><div>100%</div></div>
                </div>
              )}
              <div className="sl-legend-keys">
                {hotOn && hot && hot.zones.length > 0 && <span><i className="sl-key-hot" />Hotspot, top {topPct}% of cells</span>}
                {placesOn && places && PLACE_KINDS.filter(k => kinds[k.k]).map(k => <span key={k.k}><span className="pl-key" style={{ color: k.color }}><Icon name={k.icon} size={11} stroke={2.25} /></span>{k.one}</span>)}
                {placesOn && places && <span><span className="pl-key alert" />Severe emission at the place</span>}
                {placesOn && places && <span><span className="pl-key clu" />Count of places close together, click to zoom</span>}
                {placesOn && places && (placeOnly
                  ? <span className="meta">{insideCount ? `Only the ${insideCount} place${insideCount === 1 ? '' : 's'} inside hotspot ${zoneSel}` : `No places inside hotspot ${zoneSel}`}</span>
                  : zoom < ALL_PLACES_ZOOM && <span className="meta">Zoomed out: places near hotspots only</span>)}
                {flow && key && <span><i className="tt-key-flow" />TomTom traffic</span>}
              </div>
            </div>
            {sel && ds && field && layers && (
              <Inspector
                key={sel.type + (sel.type === 'zone' ? sel.id : sel.type === 'place' ? sel.p.i : sel.i)}
                ds={ds} sel={sel} onClose={() => setSel(null)} onZone={flyToZone} onPlace={flyToPlace}
                pollutant={ds.pollutant} field={field} fmtField={v => fmtVal(v, rate, unit)} fieldTotal={fieldTotal}
                parts={i => LAYERS.map((l, s) => ({ label: l.label, color: l.color, v: toRate(layers[s * ds.cols * ds.rows + i], rate) }))}
                fmtPart={v => fmtRate(v, rate)} hot={hot} rk={rk} places={places} kinds={kinds} bufferM={bufferM}
                profile={profileFor} fmtProfile={v => fmtKg(v) + '/hr'} hour={hour} dayLabel={date === today ? 'Today' : fmtDate(date)}
                historyFor={ds.id} fmtTransport={g => fmtKg(g / 1000) + '/hr'}
              />
            )}
            {hov && ds && (
              <div className="safar-hover" aria-live="polite">
                <div className="meta">{hov.lat.toFixed(3)}° N, {hov.lng.toFixed(3)}° E{hov.zone ? ` · hotspot ${hov.zone}` : ''}</div>
                <div className="gis-hover-v">{shown(hov.total, hov.area)}</div>
                <div className="meta" style={{ marginBottom: 4 }}>{ds.pollutant}, {hov.covered && liveOn ? `2018 sectors + transport ${hh(hour)}` : 'SAFAR 2018'}</div>
                {hov.total > 0 && LAYERS.map((l, k) => ({ l, v: hov.vals[k] })).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 3).map(x => (
                  <div key={x.l.k} className="safar-hover-row"><i style={{ background: x.l.color }} />{x.l.label}<b>{fmtPct(x.v / hov.total)}</b></div>
                ))}
              </div>
            )}
          </div>
          <div className="tb" aria-label="Time">
            <div className="tb-top">
              <div className="seg-row" role="group" aria-label="Time mode">
                <button type="button" className={'tab tab-xs' + (follow ? ' on' : '')} aria-pressed={follow} onClick={goLive}>
                  <span className={'tb-live' + (follow && liveNow ? ' on' : '')} aria-hidden="true" />Live now
                </button>
                <button type="button" className={'tab tab-xs' + (!follow ? ' on' : '')} aria-pressed={!follow} onClick={() => setFollow(false)}>Replay</button>
              </div>
              <label className="tb-date">
                <span>Date</span>
                <input type="date" className="field-select sm" value={date} max={today} onChange={e => setDateManual(e.target.value)} />
              </label>
              {recDays.length > 0 && (
                <div className="tb-days" aria-label="Recorded days">
                  <span className="meta">Recorded</span>
                  {recDays.map(d => (
                    <button key={d} type="button" className={'chip' + (d === date && !follow ? ' on' : '')} onClick={() => setDateManual(d)} title={`${days.get(d)!.length} hours recorded`}>
                      {d === today ? 'Today' : fmtDate(d)}<small>{days.get(d)!.length}h</small>
                    </button>
                  ))}
                </div>
              )}
              <div className="tb-read">
                <b>{hh(hour)}</b><span className="meta">{hourLine}</span>
              </div>
            </div>
            {strip && (
              <div className="tb-chart">
                <div className="tb-strip" role="group" aria-label="Transport emission by hour">
                  {strip.map(x => (
                    <button key={x.h} type="button" className={`tb-bar k-${x.k}` + (x.h === hour ? ' sel' : '')} disabled={x.k === 'later'}
                      onClick={() => setHourManual(x.h)} title={`${hh(x.h)} · ${x.k === 'later' ? 'later today' : fmtKg(x.v) + '/hr, ' + x.k}`}
                      aria-label={`${hh(x.h)}, ${x.k === 'later' ? 'later today' : fmtKg(x.v) + ' per hour, ' + x.k}`}>
                      <i style={{ height: x.k === 'later' ? '6%' : Math.max(4, (x.v / stripMax) * 100) + '%' }} />
                    </button>
                  ))}
                </div>
                <div className="tb-axis" aria-hidden="true">{[0, 3, 6, 9, 12, 15, 18, 21].map(h => <span key={h} style={{ left: `${(h + 0.5) / 24 * 100}%` }}>{hh(h)}</span>)}</div>
                <div className="tb-slider">
                  <button type="button" className="tab tab-xs tb-play" onClick={() => { setFollow(false); setPlaying(p => !p); }} aria-label={playing ? 'Pause' : 'Play the day hour by hour'}>
                    {playing ? 'Pause' : 'Play'}
                  </button>
                  <Range min={0} max={23} step={1} value={hour} set={v => setHourManual(Math.min(maxHour, v))} label="Hour of the day" />
                </div>
                <div className="tb-sum meta">
                  <span><i className="tb-key k-recorded" />Recorded</span>
                  <span><i className="tb-key k-modelled" />Estimated</span>
                  {peak && peak.v >= 0 && <span>Peak <b>{hh(peak.h)}</b> {fmtKg(peak.v)}/hr</span>}
                  {low && isFinite(low.v) && <span>Lowest <b>{hh(low.h)}</b> {fmtKg(low.v)}/hr</span>}
                  <span>Day average <b>{fmtKg(avgDay)}/hr</b></span>
                  <span className="tb-sum-note">Transport over the live cells; the other sectors are 2018 averages at every hour.</span>
                </div>
              </div>
            )}
          </div>

        </section>

      </div>

      <ControlSidebar
        storeKey="safar-live-controls"
        title="Controls"
        subtitle="Data, map layers and what is added up"
        sections={[
          { id: 'data', icon: 'data', title: 'Dataset and live traffic', open: true,
            summary: ds ? `${dsLabel(ds)} · ${res && fetchedAt ? 'TomTom ' + clock(fetchedAt) : key ? 'waiting for TomTom' : 'no TomTom key'}` : 'Loading…',
            body: <>
          <label className="gis-field">
            <span className="eyebrow">SAFAR dataset</span>
            <select className="field-select" value={dsId} onChange={e => setDsId(e.target.value)} disabled={!index}>
              {(index?.datasets ?? []).map(d => <option key={d.id} value={d.id}>{dsLabel(d)}</option>)}
              {!index && <option value={dsId}>Loading…</option>}
            </select>
          </label>
          {ds?.region === 'India' && (
            <div className="gis-field">
              <span className="eyebrow">Live window</span>
              <Seg value={pick} set={setPick} label="Live traffic window" items={PICKS} />
            </div>
          )}
          {ds && win && (
            <div className="meta pretty">
              {ds.cols} × {ds.rows} cells of {ds.dlon}° (about {ds.res}). TomTom window: {win.label}, {(win.n * win.cellM / 1000).toFixed(0)} km square, {win.tiles.length} tiles at zoom {win.z}.
            </div>
          )}
          {key ? (
            <>
              {res && (
                <div className="live-stats">
                  <div><span>Mean speed</span><b>{Math.round(res.traffic.meanSpeed)} km/h</b></div>
                  <div><span>Congested road</span><b>{Math.round(res.traffic.congestedShare * 100)}%</b></div>
                  <div><span>Road covered</span><b>{Math.round(res.traffic.dirKm).toLocaleString('en-IN')} km</b></div>
                  <div><span>Transport now</span><b>{fmtKg(res.total / 1000)}/hr</b></div>
                </div>
              )}
              <LayerRow on={autoRefresh} set={setAutoRefresh} name="Record every 10 minutes" note="while open" />
              <div className="gis-row-head">
                <span className="small">{BUILD_KEYS.tomtom ? 'TomTom key from the build' : 'TomTom key saved in this browser'}</span>
                {!BUILD_KEYS.tomtom && <button type="button" className="tab tab-xs" onClick={forgetKey}>Forget</button>}
              </div>
            </>
          ) : (
            <form className="tt-key-row" onSubmit={e => { e.preventDefault(); saveKey(); }}>
              <span>TomTom</span>
              <input className="tt-input" value={keyDraft} onChange={e => setKeyDraft(e.target.value)} placeholder="API key" autoComplete="off" spellCheck={false} aria-label="TomTom API key" />
              <button type="submit" className="tab tab-xs" disabled={!keyDraft.trim()}>Add</button>
            </form>
          )}
          {win?.mixNote && <p className="meta pretty" style={{ margin: 0 }}>{win.mixNote}</p>}

            </> },
          { id: 'layers', icon: 'layers', title: 'Map layers', open: true,
            summary: `${[gridOn, hotOn, placesOn, flow, outline, roads, names].filter(Boolean).length} on · ${BASEMAPS[basemap].label}`,
            body: <>
          <div className="lyr-list">
            <LayerRow on={gridOn} set={setGridOn} name={`Emission grid, ${ds?.res ?? '400 m'}`}>
              <Opacity value={opacity} set={setOpacity} label="Opacity" />
              <div className="lyr-line"><span>Cells</span><Seg value={smooth ? 'smooth' : 'sharp'} set={v => setSmooth(v === 'smooth')} label="Cell drawing" items={[['sharp', 'Sharp'], ['smooth', 'Smooth']]} /></div>
              <label className="lyr-check"><input type="checkbox" checked={lines} onChange={e => setLines(e.target.checked)} />Cell edges when zoomed in</label>
            </LayerRow>
            <LayerRow on={hotOn} set={setHotOn} name="Hotspots" swatch={<i className="sl-key-hot" />}>{threshold}</LayerRow>
            <LayerRow on={placesOn} set={setPlacesOn} name="Gathering and sensitive places" note={places ? places.length.toLocaleString('en-IN') : region ? '' : 'Delhi, Mumbai'} disabled={!region}>
              <div className="lyr-kinds">
                {PLACE_KINDS.map(k => (
                  <label key={k.k} className="lyr-check">
                    <input type="checkbox" checked={!!kinds[k.k]} onChange={e => setKinds(x => ({ ...x, [k.k]: e.target.checked }))} />
                    <Icon name={k.icon} size={14} style={{ color: k.color }} />{k.label}
                  </label>
                ))}
              </div>
            </LayerRow>
            <LayerRow on={flow} set={setFlow} name="TomTom traffic lines" swatch={<i className="tt-key-flow" />} disabled={!key}>
              <Opacity value={flowOpacity} set={setFlowOpacity} label="Opacity" />
            </LayerRow>
            <LayerRow on={outline} set={setOutline} name="Dataset outline" swatch={<i className="live-key-outline" />} />
            <LayerRow on={roads} set={setRoads} name="Roads above the grid" />
            <LayerRow on={names} set={setNames} name="Place names above the grid" />
            {!st.official && <LayerRow on={borders} set={setBorders} name="Official boundaries (Bhuvan)" note="national zoom" />}
          </div>
          <label className="gis-field">
            <span className="eyebrow">Base map</span>
            <select className="field-select" value={basemap} onChange={e => setBasemap(e.target.value as BasemapId)}>
              {(Object.keys(BASEMAPS) as BasemapId[]).map(k => <option key={k} value={k}>{BASEMAPS[k].label}</option>)}
            </select>
          </label>

            </> },
          { id: 'sum', icon: 'sum', title: 'Sources in the sum', open: true,
            summary: stats ? `${fmtRate(toRate(stats.total, rate), rate)} ${ds?.pollutant ?? ''}, ${liveOn ? 'TomTom + ' : ''}${enabledSafar} SAFAR sector${enabledSafar === 1 ? '' : 's'}` : '–',
            body: <>
          <Seg value={area} set={setArea} label="Area the totals cover" items={[['view', 'In view'], ['all', 'Whole grid']]} />
          {stats && stats.total > 0 && (
            <div className="safar-stack" role="img" aria-label={'Source split: ' + LAYERS.map((l, k) => `${l.label} ${fmtPct(stats.by[k] / stats.total)}`).join(', ')}>
              {LAYERS.map((l, k) => stats.by[k] > 0 && <span key={l.k} style={{ flexGrow: stats.by[k], background: l.color }} title={`${l.label} ${fmtPct(stats.by[k] / stats.total)}`} />)}
            </div>
          )}
          <div className="safar-sectors">
            <div className={'safar-sector live-row' + (liveOn ? '' : ' off')} title={LAYERS[LIVE].note}>
              <label className="gis-check">
                <input type="checkbox" checked={liveOn} onChange={e => setLiveOn(e.target.checked)} />
                <span><i className="safar-swatch" style={{ background: LIVE_COLOR }} />Transport, TomTom {hh(hour)}</span>
              </label>
              <span className="safar-sector-v">
                {stats && liveOn ? fmtRate(toRate(stats.by[LIVE], rate), rate) : liveOn ? '–' : 'off'}
                <small>{stats && liveOn && stats.total > 0 ? fmtPct(stats.by[LIVE] / stats.total) : ''}</small>
              </span>
            </div>
            {SECTORS.map((s, k) => {
              const shownOn = on[s.k] || (k === 0 && stats != null && stats.by[0] > 0);
              return (
                <div key={s.k} className={'safar-sector' + (shownOn ? '' : ' off')} title={s.note}>
                  <label className="gis-check">
                    <input type="checkbox" checked={on[s.k]} onChange={e => setOn(o => ({ ...o, [s.k]: e.target.checked }))} />
                    <span><i className="safar-swatch" style={{ background: s.color }} />{LAYERS[k].label}{k === 1 && dustK !== 1 && on.WB && <span className="gis-tag">×{dustK.toFixed(2)}</span>}</span>
                  </label>
                  <span className="safar-sector-v">
                    {stats && shownOn ? fmtRate(toRate(stats.by[k], rate), rate) : 'off'}
                    <small>{stats && shownOn && stats.total > 0 ? fmtPct(stats.by[k] / stats.total) : ''}</small>
                  </span>
                </div>
              );
            })}
          </div>
          <div className="safar-total">
            <span>Total, {liveOn ? 'TomTom transport + ' : ''}{enabledSafar} SAFAR sector{enabledSafar === 1 ? '' : 's'}</span>
            <b>{stats ? fmtRate(toRate(stats.total, rate), rate) : '–'}<small> {ds?.pollutant}</small></b>
          </div>
          {bothTransport && <div className="live-warn pretty">Both transport layers are on, so transport is counted twice in the live cells. Switch one off.</div>}
          <div className="seg-row">
            <button type="button" className="tab tab-xs" onClick={() => preset(true, OTHER_ON)}>Real-time inventory</button>
            <button type="button" className="tab tab-xs" onClick={() => preset(false, ALL_ON)}>SAFAR 2018</button>
            <button type="button" className="tab tab-xs" onClick={() => preset(true, NONE_ON)}>TomTom transport only</button>
          </div>
          {hasGaps && liveOn && !on.TRN && <LayerRow on={fillOutside} set={setFillOutside} name="Outside the live window, keep 2018 transport" />}

            </> },
          { id: 'colour', icon: 'palette', title: 'Colour and units',
            summary: `${colorBy === 'load' ? 'Emission' : colorBy === 'dominant' ? 'Main source' : 'Transport share'} · ${unitLabel}`,
            body: <>
          <div className="gis-field"><span className="eyebrow">Colour cells by</span>
            <Seg value={colorBy} set={setColorBy} label="Colour cells by" items={[['load', 'Emission'], ['dominant', 'Main source'], ['share', 'Transport share']]} /></div>
          {colorBy === 'load' && <div className="gis-field"><span className="eyebrow">Colour scale</span>
            <Seg value={mode} set={setMode} label="Colour scale" items={[['log', 'Log'], ['quantile', 'Quantile'], ['linear', 'Linear']]} /></div>}
          <div className="gis-field"><span className="eyebrow">Rate</span>
            <Seg value={rate} set={setRate} label="Rate" items={[['hr', 'kg per hour'], ['yr', 't per year']]} /></div>
          <div className="gis-field"><span className="eyebrow">Unit</span>
            <Seg value={unit} set={setUnit} label="Unit" items={[['cell', 'Per cell'], ['km2', 'Per km²']]} /></div>
          <p className="meta pretty" style={{ margin: 0 }}>t per year annualises the hour: the hour as if it lasted all year, on the same footing as SAFAR&apos;s annual totals.</p>

            </> },
          { id: 'level', icon: 'gauge', title: 'TomTom transport level',
            summary: calib === 'bottomup' ? 'Bottom-up' : 'Matched to the SAFAR total',
            body: <>
          <Seg value={calib} set={setCalib} label="TomTom transport level" items={[['bottomup', 'Bottom-up'], ['matched', 'Matched to SAFAR total']]} />
          <LayerRow on={dustFollows} set={setDustFollows} name="Road dust follows TomTom traffic" disabled={!liveOn} />
          <p className="meta pretty" style={{ margin: 0 }}>
            Bottom-up is the traffic model&apos;s own figure. Matched keeps the TomTom pattern, where the traffic is, and scales its total to SAFAR 2018 transport over the same cells.
          </p>

            </> }
        ]}
      />
    </div>

      <div className="sl-lower">
        <section className="blueprint panel sl-wide">
          <div className="panel-head">
            <h4>Hotspots</h4>
            <span className="meta">{hot ? `${hot.zones.length} zone${hot.zones.length === 1 ? '' : 's'}, cells ≥ ${fmtVal(hot.threshold, rate, unit)}, largest first` : ''}</span>
          </div>
          <div className="hot-scroll">
            {hot && hot.zones.length ? (
              <table className="hot-table">
                <thead><tr><th>Zone</th><th>Main source</th><th className="r">Cells</th><th className="r">Area</th><th className="r">Emission</th><th className="r">Share</th><th className="r" title="Schools, hospitals and elderly care within the chosen distance">Sensitive near</th></tr></thead>
                <tbody>
                  {hot.zones.map(z => {
                    const sens = exposed.filter(x => x.zone === z.id && KIND_BY[x.p.kind].sensitive).length;
                    const km2 = z.cells.reduce((acc, i) => acc + cellArea(ds!, Math.floor(i / ds!.cols)), 0);
                    return (
                      <tr key={z.id} className={zoneSel === z.id ? 'on' : ''} onClick={() => flyToZone(z.id)}>
                        <td><button type="button" className="hot-name" onClick={e => { e.stopPropagation(); flyToZone(z.id); }}>
                          <span className="hot-n">{z.id}</span>
                          <span className="hot-txt">{zoneName.get(z.id) ? `Near ${zoneName.get(z.id)}` : `${z.lat.toFixed(3)}° N, ${z.lng.toFixed(3)}° E`}</span>
                        </button></td>
                        <td><i className="safar-swatch" style={{ background: LAYERS[z.best].color }} />{LAYERS[z.best].label}</td>
                        <td className="r">{z.cells.length}</td>
                        <td className="r">{km2 < 1 ? Math.round(km2 * 100) + ' ha' : km2.toFixed(1) + ' km²'}</td>
                        <td className="r">{fmtVal(z.total, rate, unit).replace(' per km²', '')}</td>
                        <td className="r">{fmtPct(z.total / (fieldTotal || 1))}</td>
                        <td className="r">{places ? sens : '–'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : <p className="meta" style={{ margin: 0 }}>{loading ? 'Loading…' : 'No hotspot zones at this threshold.'}</p>}
          </div>
          <div className="hot-foot">
            {threshold}
            <p className="meta pretty">A hotspot is a group of touching cells in the top share of the emission on the map now, ranked by the emission it holds. Move the slider to widen or narrow what counts as a hotspot; click a row or a number on the map for its details.</p>
          </div>
        </section>

        <section className="blueprint panel sl-wide" id="proximity">
          <div className="panel-head">
            <h4>{zoneSel != null ? `How close places are to hotspot ${zoneSel}` : 'How close places are to hotspots'}</h4>
            <Seg value={bufferM} set={setBufferM} label="Distance from a hotspot" items={[[0, 'Inside'], [500, '500 m'], [1000, '1 km'], [2000, '2 km']]} />
          </div>
          {!region ? <p className="meta pretty" style={{ margin: 0 }}>Places are mapped for Delhi NCR and Mumbai. Pick one of them, or one as the live window on the India grid.</p>
            : placesErr ? <p className="meta pretty" style={{ margin: 0 }}>The places file is not built yet ({placesErr}). Run <code>npm run fetch-places -- {region}</code>.</p>
            : !places ? <p className="meta" style={{ margin: 0 }}>Loading places…</p>
            : (
              <>
                <div className="prox-scope">
                  {zoneSel != null
                    ? <><span className="hot-n">{zoneSel}</span><span>Distances to hotspot {zoneSel} only{zoneName.get(zoneSel) ? `, near ${zoneName.get(zoneSel)}` : ''}.</span><button type="button" className="crumb-link" onClick={() => setSel(null)}>All hotspots</button></>
                    : <span>Distances to the nearest of all {hot?.zones.length ?? 0} hotspots. Select a hotspot to see its own.</span>}
                </div>
                <div className="prox-grid">
                  <div className="prox-col">
                    <p className="meta" style={{ margin: 0 }}>Every mapped place of each kind, split by distance; the figure is the share within 500 m.</p>
                    {proximity && proximity.length > 0
                      ? <BandRows labels={BANDS.map(b => b.label)} rows={proximity.map(x => ({
                        key: x.k.k, counts: x.counts,
                        label: <><Icon name={x.k.icon} size={14} style={{ color: x.k.color }} />{x.k.label}</>
                      }))} />
                      : <p className="meta" style={{ margin: 0 }}>Switch on a kind of place in Map layers.</p>}
                  </div>
                  <div className="prox-col">
                    <table className="expo-kinds">
                      <thead><tr><th>Kind</th><th className="r">Inside</th><th className="r">Within {fmtDist(bufferM) === 'inside' ? 'zone' : fmtDist(bufferM)}</th><th className="r">Mapped</th></tr></thead>
                      <tbody>
                        {byKind.filter(x => kinds[x.k.k]).map(x => (
                          <tr key={x.k.k}><td><Icon name={x.k.icon} size={14} style={{ color: x.k.color, marginRight: 6 }} />{x.k.label}</td><td className="r">{x.inside}</td><td className="r">{x.near}</td><td className="r meta">{x.all.toLocaleString('en-IN')}</td></tr>
                        ))}
                      </tbody>
                    </table>
                    <h5 className="prox-sub">Closest places{zoneSel != null ? ` to hotspot ${zoneSel}` : ''}</h5>
                    {exposedNow.length > 0 ? (
                      <ol className="expo-list">
                        {exposedNow.slice(0, 6).map(x => (
                          <li key={x.p.i}>
                            <button type="button" onClick={() => flyToPlace(x.p)}>
                              <Icon name={KIND_BY[x.p.kind].icon} size={14} style={{ color: KIND_BY[x.p.kind].color }} />
                              <span className="expo-name">{x.p.name || KIND_BY[x.p.kind].one}</span>
                              <span className="meta">{x.dist === 0 ? `in hotspot ${x.zone}` : `${fmtDist(x.dist)} from ${x.zone}`}</span>
                              <b>{fmtVal(x.value, rate, unit).replace(' per km²', '')}</b>
                            </button>
                          </li>
                        ))}
                      </ol>
                    ) : <p className="meta" style={{ margin: 0 }}>No places of the kinds switched on are this close{zoneSel != null ? ` to hotspot ${zoneSel}` : ' to a hotspot'}.</p>}
                  </div>
                </div>
              </>
            )}
        </section>

        <div className="sl-trio sl-wide">
          <section className="blueprint panel trio-a">
            <div className="panel-head"><h4>Transport, 2018 against {hh(hour)}</h4><span className="meta">{ds?.pollutant}, live cells</span></div>
            {coverStats ? (
              <>
                <table className="safar-table">
                  <tbody>
                    <tr><td><i className="safar-swatch" style={{ background: SECTORS[0].color }} />SAFAR 2018, average hour</td><td className="r">{fmtKg(coverStats.safar)}/hr</td></tr>
                    <tr><td><i className="safar-swatch" style={{ background: SECTORS[0].color, opacity: 0.5 }} />SAFAR 2018 on the {hh(hour)} profile</td><td className="r">{fmtKg(coverStats.safar * (prof[hour] ?? 1))}/hr</td></tr>
                    <tr><td><i className="safar-swatch" style={{ background: LIVE_COLOR }} />TomTom bottom-up, {hourKind === 'live' ? 'live' : hourKind}</td><td className="r">{fmtKg(coverStats.live)}/hr</td></tr>
                    <tr className="safar-table-total"><td>TomTom ÷ 2018 average</td><td className="r">{fmtRatio(coverStats.live / coverStats.safar)}</td></tr>
                  </tbody>
                </table>
                <p className="meta pretty" style={{ margin: 0 }}>
                  Over the {cover!.cells.toLocaleString('en-IN')} cells taking TomTom transport. {calib === 'matched'
                    ? `The map uses the TomTom pattern matched to the 2018 total (×${coverStats.k.toPrecision(2)}).`
                    : 'The map uses the bottom-up figure as computed.'}
                </p>
              </>
            ) : <p className="meta pretty" style={{ margin: 0 }}>{liveStatus}.</p>}
          </section>

          <section className="blueprint panel trio-b">
            <div className="panel-head"><h4>What can be done at these places</h4><span className="meta">{zoneSel != null ? `near hotspot ${zoneSel}` : `within ${fmtDist(bufferM) === 'inside' ? 'a hotspot' : fmtDist(bufferM) + ' of a hotspot'}`}</span></div>
            <ul className="act-list">
              {PLACE_KINDS.filter(k => kinds[k.k]).map(k => {
                const n = exposedNow.filter(x => x.p.kind === k.k).length;
                return (
                  <li key={k.k} className={n ? '' : 'quiet'}>
                    <Icon name={k.icon} size={16} style={{ color: k.color }} />
                    <div><b>{k.label}</b><span className="meta"> · {n ? `${n} near` : 'none near'}</span><p>{k.action}</p></div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="blueprint panel trio-c">
            <div className="panel-head"><h4>How the two inventories are joined</h4></div>
            <ol className="safar-steps pretty">
              <li><b>Outline.</b> The dataset&apos;s outline is traced from its own cells: the cells with emission and any empty cells they enclose. Everything stays inside it.</li>
              <li><b>Transport on each cell.</b> TomTom flow tiles over the live window give each road segment its speed. Vehicles of each type are estimated from it and multiplied by their emission factors. Each segment is walked in 20 m steps and every step is filed in the SAFAR cell whose {ds?.res ?? '400 m'} edges hold it, so each cell carries exactly the traffic inside it.</li>
              <li><b>Add up.</b> SAFAR&apos;s t/yr become an average-hour rate (× 1000 / 8760 kg/hr) and are added to the transport hour: real-time PM = the five other 2018 sectors + TomTom transport.</li>
              <li><b>Hotspots and places.</b> Hotspots are touching cells in the chosen top share of that sum. Distances run cell to cell from each place&apos;s cell to the nearest hotspot cell.</li>
              <li><b>Hours.</b> Every live result is recorded in this browser by date and hour. Hours with no recording are estimated, and marked so on the strip.</li>
            </ol>
            <p className="meta pretty" style={{ margin: 0 }}>The traffic model&apos;s vehicle numbers and emission factors are placeholders in the shape of the real model, so read the TomTom layer for its pattern first and its level second. These are emissions, not concentrations.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
