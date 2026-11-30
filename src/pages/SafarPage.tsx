/* SAFAR gridded emission inventory, base year 2018: India on a 0.1° (~10 km)
   grid and Delhi NCR on a 0.004° (~400 m) grid, PM2.5 and PM10, six source
   sectors each. The grids are built from the workbooks in data/ by
   scripts/build-safar.py and drawn here as one image overlay, one pixel per
   cell, resampled to Web Mercator rows so cells sit where they belong at any
   latitude.

   Sectors can be switched off, and transport can be scaled. The scaling is the
   hook for the planned live coupling: every other sector stays at its SAFAR
   value while the transport layer comes from the live traffic model. */
import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { BASEMAPS, BHUVAN_ATTR, BHUVAN_TILES, type BasemapId } from '../gis/basemaps';
import { buildLut, makeScale, rampHex, type Scale, type ScaleMode } from '../gis/colorScale';
import { Check } from '../components/PanelBits';
import Slider from '../components/Slider';

type SectorKey = 'TRN' | 'WB' | 'IND' | 'TPP' | 'RES' | 'OTH';
type Totals = Record<SectorKey, number>;
interface Dataset {
  id: string; region: string; res: string; pollutant: string; bin: string;
  cols: number; rows: number; lon0: number; lat0: number; dlon: number; dlat: number;
  sectors: SectorKey[]; totals: Totals; source: string;
  compare?: { dataset: string; cells: number; totals: Totals };
}
interface SafarIndex { year: number; unit: string; datasets: Dataset[] }

const SECTORS: { k: SectorKey; label: string; note: string; color: string }[] = [
  { k: 'TRN', label: 'Transport', note: 'Vehicle exhaust', color: '#2f6fd0' },
  { k: 'WB', label: 'Road dust', note: 'Wind-blown and resuspended road dust', color: '#b8893f' },
  { k: 'IND', label: 'Industry', note: 'Industrial point and area sources', color: '#7a4fb5' },
  { k: 'TPP', label: 'Thermal power plants', note: 'Coal-fired power stations', color: '#4b5563' },
  { k: 'RES', label: 'Residential', note: 'Household cooking, slums, street vendors, DG sets, crop residue, cow dung', color: '#e0692b' },
  { k: 'OTH', label: 'Other', note: 'Waste burning, waste-to-energy, construction, crematoria, incense, brick kilns, aviation', color: '#3f8f5a' }
];
const ALL_ON: Record<SectorKey, boolean> = { TRN: true, WB: true, IND: true, TPP: true, RES: true, OTH: true };

type ColorBy = 'load' | 'dominant' | 'share';
type Unit = 'cell' | 'km2';
type Area = 'view' | 'all';

/* ── data loading, once per session ─────────────────────────────────── */
const base = () => new URL(import.meta.env.BASE_URL, window.location.href);
let indexP: Promise<SafarIndex> | null = null;
const loadIndex = () => {
  indexP ??= fetch(new URL('data/safar/index.json', base()).href)
    .then(r => { if (!r.ok) throw new Error('index.json: HTTP ' + r.status); return r.json(); })
    .catch(e => { indexP = null; throw e; });
  return indexP;
};
const grids = new Map<string, Promise<Float32Array>>();
const loadGrid = (d: Dataset) => {
  if (!grids.has(d.id)) {
    grids.set(d.id, fetch(new URL('data/safar/' + d.bin, base()).href)
      .then(r => { if (!r.ok) throw new Error(d.bin + ': HTTP ' + r.status); return r.arrayBuffer(); })
      .then(b => new Float32Array(b))
      .catch(e => { grids.delete(d.id); throw e; }));
  }
  return grids.get(d.id)!;
};

/* ── saved view settings (per browser, optional) ─────────────────────── */
const SAVE_KEY = 'safar-view';
interface Saved { ds?: string; basemap?: BasemapId; borders?: boolean }
function readSaved(): Saved {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') as Saved; } catch { return {}; }
}

/* ── geometry ───────────────────────────────────────────────────────── */
const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
const invMerc = (y: number) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;
const KM_PER_DEG = 111.32;

function gridBounds(d: Dataset): L.LatLngBounds {
  return L.latLngBounds(
    [d.lat0 - d.dlat / 2, d.lon0 - d.dlon / 2],
    [d.lat0 + (d.rows - 0.5) * d.dlat, d.lon0 + (d.cols - 0.5) * d.dlon]
  );
}
const cellArea = (d: Dataset, row: number) =>
  (d.dlat * KM_PER_DEG) * (d.dlon * KM_PER_DEG * Math.cos((d.lat0 + row * d.dlat) * Math.PI / 180));
function cellBounds(d: Dataset, i: number): L.LatLngBounds {
  const r = Math.floor(i / d.cols), c = i % d.cols;
  const lat = d.lat0 + r * d.dlat, lng = d.lon0 + c * d.dlon;
  return L.latLngBounds([lat - d.dlat / 2, lng - d.dlon / 2], [lat + d.dlat / 2, lng + d.dlon / 2]);
}
function cellAt(d: Dataset, ll: L.LatLng): number | null {
  const c = Math.round((ll.lng - d.lon0) / d.dlon), r = Math.round((ll.lat - d.lat0) / d.dlat);
  return c >= 0 && c < d.cols && r >= 0 && r < d.rows ? r * d.cols + c : null;
}

/* ── colour ─────────────────────────────────────────────────────────── */
const hexRgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const SHARE_STOPS: [number, string][] = [[0, '#f3efe6'], [0.25, '#bccfea'], [0.5, '#6f9ad8'], [0.75, '#2f6fd0'], [1, '#0d2f6b']];
function shareRgb(t: number): number[] {
  const x = Math.max(0, Math.min(1, t));
  for (let i = 1; i < SHARE_STOPS.length; i++) {
    const [t1, c1] = SHARE_STOPS[i];
    if (x <= t1) {
      const [t0, c0] = SHARE_STOPS[i - 1], f = (x - t0) / (t1 - t0), a = hexRgb(c0), b = hexRgb(c1);
      return a.map((v, k) => Math.round(v + (b[k] - v) * f));
    }
  }
  return hexRgb(SHARE_STOPS[SHARE_STOPS.length - 1][1]);
}
const shareGradient = 'linear-gradient(90deg,' + SHARE_STOPS.map(([t, c]) => `${c} ${t * 100}%`).join(',') + ')';
const SECTOR_RGB = SECTORS.map(s => hexRgb(s.color));
const LUT = buildLut();

/* The grid as an image: one pixel column per grid column, rows resampled to
   Mercator so the overlay's linear stretch lands every cell on its latitude. */
function renderGrid(d: Dataset, data: Float32Array, field: Float32Array, scale: Scale, colorBy: ColorBy, fac: number[]): HTMLCanvasElement {
  const n = d.cols * d.rows;
  const cell = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const t = scale.t(field[i]);
    if (t < 0) continue;
    const o = i * 4;
    if (colorBy === 'load') {
      const k = Math.round(t * 255) * 4;
      cell[o] = LUT[k]; cell[o + 1] = LUT[k + 1]; cell[o + 2] = LUT[k + 2]; cell[o + 3] = LUT[k + 3];
      continue;
    }
    let best = 0, bestV = -1, sum = 0;
    for (let s = 0; s < 6; s++) {
      const v = fac[s] * data[s * n + i];
      sum += v;
      if (v > bestV) { bestV = v; best = s; }
    }
    const rgb = colorBy === 'dominant' ? SECTOR_RGB[best] : shareRgb(sum > 0 ? fac[0] * data[i] / sum : 0);
    cell[o] = rgb[0]; cell[o + 1] = rgb[1]; cell[o + 2] = rgb[2];
    cell[o + 3] = Math.round(255 * (0.3 + 0.7 * Math.min(1, t * 1.6)));
  }
  const b = gridBounds(d), ms = merc(b.getSouth()), mn = merc(b.getNorth());
  const H = d.rows * (d.rows * d.dlat > 5 ? 4 : 2), W = d.cols;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const lat = invMerc(mn - (y + 0.5) / H * (mn - ms));
    const r = Math.max(0, Math.min(d.rows - 1, Math.floor((lat - b.getSouth()) / d.dlat)));
    img.data.set(cell.subarray(r * W * 4, (r + 1) * W * 4), y * W * 4);
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/* ── numbers ────────────────────────────────────────────────────────── */
function fmtMass(t: number): string {
  if (t >= 1e6) return (t / 1e6).toFixed(2) + ' Mt';
  if (t >= 1e4) return Math.round(t / 1e3).toLocaleString('en-IN') + ' kt';
  if (t >= 1e3) return (t / 1e3).toFixed(1) + ' kt';
  if (t >= 10) return Math.round(t).toLocaleString('en-IN') + ' t';
  if (t >= 0.01) return t.toPrecision(2) + ' t';
  return t > 0 ? '< 0.01 t' : '0 t';
}
const fmtVal = (v: number, unit: Unit) => fmtMass(v) + (unit === 'km2' ? '/km²' : '');
const fmtPct = (x: number) => (x >= 0.995 ? Math.round(x * 100) : x >= 0.1 ? (x * 100).toFixed(0) : (x * 100).toFixed(1)) + '%';
const dsLabel = (d: Dataset) => `${d.region} · ${d.res} · ${d.pollutant}`;

function percentile(field: Float32Array, p: number): number {
  const stride = Math.max(1, Math.floor(field.length / 60000));
  const xs: number[] = [];
  for (let i = 0; i < field.length; i += stride) if (field[i] > 0) xs.push(field[i]);
  if (!xs.length) return 1;
  xs.sort((a, b) => a - b);
  return xs[Math.min(xs.length - 1, Math.floor(p * (xs.length - 1)))];
}

export default function SafarPage() {
  const saved = useRef(readSaved()).current;
  const el = useRef<HTMLDivElement>(null);
  const refs = useRef<{ map: L.Map; overlay: L.ImageOverlay | null; base: L.TileLayer[]; pin: L.Rectangle | null } | null>(null);

  const [index, setIndex] = useState<SafarIndex | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [dsId, setDsId] = useState(saved.ds ?? 'delhi-pm25');
  const [grid, setGrid] = useState<{ id: string; data: Float32Array } | null>(null);
  const [on, setOn] = useState<Record<SectorKey, boolean>>(ALL_ON);
  const [trnPct, setTrnPct] = useState(100);
  const [dustFollows, setDustFollows] = useState(false);
  const [colorBy, setColorBy] = useState<ColorBy>('load');
  const [unit, setUnit] = useState<Unit>('cell');
  const [mode, setMode] = useState<ScaleMode>('log');
  const [opacity, setOpacity] = useState(0.8);
  const [basemap, setBasemap] = useState<BasemapId>(saved.basemap && saved.basemap in BASEMAPS ? saved.basemap : 'light');
  const [borders, setBorders] = useState(saved.borders ?? true);
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const [area, setArea] = useState<Area>('view');
  const [viewBox, setViewBox] = useState<L.LatLngBounds | null>(null);

  const ds = index?.datasets.find(d => d.id === dsId) ?? null;
  const data = grid && grid.id === dsId ? grid.data : null;
  const dsRef = useRef(ds);
  dsRef.current = ds;
  const bordersOn = borders && !BASEMAPS[basemap].official;

  /* Factor applied to each sector: 0 when off, the transport scaling on
     transport (and on road dust when it is set to follow transport). */
  const fac = useMemo(() => SECTORS.map(s =>
    !on[s.k] ? 0 : s.k === 'TRN' || (s.k === 'WB' && dustFollows) ? trnPct / 100 : 1
  ), [on, trnPct, dustFollows]);

  useEffect(() => { loadIndex().then(setIndex).catch(e => setErr(String(e.message || e))); }, []);
  useEffect(() => {
    if (!ds) return;
    let alive = true;
    setErr(null);
    loadGrid(ds).then(g => alive && setGrid({ id: ds.id, data: g })).catch(e => alive && setErr(String(e.message || e)));
    return () => { alive = false; };
  }, [ds]);
  useEffect(() => {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ ds: dsId, basemap, borders })); } catch { /* storage blocked */ }
  }, [dsId, basemap, borders]);

  /* ── map, once ─────────────────────────────────────────────────────── */
  useEffect(() => {
    const map = L.map(el.current!, { zoomControl: true, scrollWheelZoom: true, minZoom: 4, maxZoom: 16, zoomSnap: 0.25 });
    map.fitBounds([[6.5, 68.0], [37.2, 97.5]]);
    const bp = map.createPane('safarBorders');
    bp.style.zIndex = '450'; bp.style.pointerEvents = 'none';
    refs.current = { map, overlay: null, base: [], pin: null };
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el.current!);

    let pend: number | null = null, raf = 0;
    map.on('mousemove', e => {
      const d = dsRef.current;
      pend = d ? cellAt(d, e.latlng) : null;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; setHover(pend); });
    });
    map.on('mouseout', () => { pend = null; setHover(null); });
    map.on('click', e => { const d = dsRef.current; setPinned(d ? cellAt(d, e.latlng) : null); });
    map.on('moveend', () => setViewBox(map.getBounds()));
    setViewBox(map.getBounds());
    return () => { cancelAnimationFrame(raf); ro.disconnect(); map.remove(); refs.current = null; };
  }, []);

  /* ── basemap and boundaries ────────────────────────────────────────── */
  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.base.forEach(l => l.remove());
    const st = BASEMAPS[basemap];
    r.base = st.layers();
    r.base.forEach(l => l.addTo(r.map));
    r.map.getPane('tilePane')!.style.filter = st.filter;
  }, [basemap]);

  useEffect(() => {
    const r = refs.current;
    if (!r || !bordersOn) return;
    const pane = r.map.getPane('safarBorders')!, dark = BASEMAPS[basemap].dark;
    pane.style.mixBlendMode = dark ? 'screen' : 'multiply';
    pane.style.filter = dark ? 'grayscale(1) invert(1) contrast(1.4)' : 'grayscale(1) contrast(1.25)';
    const layer = L.tileLayer(BHUVAN_TILES, { pane: 'safarBorders', attribution: BHUVAN_ATTR, minZoom: 4, maxZoom: 9, maxNativeZoom: 9, opacity: 0.9 }).addTo(r.map);
    return () => { layer.remove(); };
  }, [bordersOn, basemap]);

  /* ── a new dataset: frame it, drop the old selection. Between India and
     Delhi the jump is instant: a long fly leaves tiles of the old zoom
     showing as a seam in the basemap. ──────────────────────────────── */
  const lastRegion = useRef<string | null>(null);
  useEffect(() => {
    const r = refs.current;
    if (!r || !ds) return;
    setPinned(null);
    setHover(null);
    if (lastRegion.current === ds.region) r.map.flyToBounds(gridBounds(ds), { padding: [12, 12], duration: 0.6 });
    else r.map.fitBounds(gridBounds(ds), { padding: [12, 12], animate: false });
    lastRegion.current = ds.region;
  }, [ds]);

  /* ── the field on the map: enabled sectors × factor, per cell or km² ─ */
  const field = useMemo(() => {
    if (!ds || !data) return null;
    const n = ds.cols * ds.rows, f = new Float32Array(n);
    for (let s = 0; s < 6; s++) {
      const k = fac[s];
      if (!k) continue;
      for (let i = 0, o = s * n; i < n; i++) f[i] += k * data[o + i];
    }
    if (unit === 'km2') {
      for (let r = 0; r < ds.rows; r++) {
        const a = cellArea(ds, r);
        for (let i = r * ds.cols, e = i + ds.cols; i < e; i++) f[i] /= a;
      }
    }
    return f;
  }, [ds, data, fac, unit]);

  const scale = useMemo(() => {
    if (!field) return null;
    return makeScale(colorBy === 'load' ? mode : 'log', percentile(field, 0.998), mode === 'quantile' && colorBy === 'load' ? field : undefined);
  }, [field, mode, colorBy]);

  useEffect(() => {
    const r = refs.current;
    if (!r || !ds || !data || !field || !scale) return;
    const url = renderGrid(ds, data, field, scale, colorBy, fac).toDataURL();
    if (r.overlay) { r.overlay.setUrl(url); r.overlay.setBounds(gridBounds(ds)); }
    else r.overlay = L.imageOverlay(url, gridBounds(ds), { opacity, className: 'safar-grid', interactive: false }).addTo(r.map);
    /* opacity is left out on purpose: its own effect applies it */
  }, [ds, data, field, scale, colorBy, fac]);

  useEffect(() => { refs.current?.overlay?.setOpacity(opacity); }, [opacity]);

  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.pin?.remove();
    r.pin = ds && pinned != null
      ? L.rectangle(cellBounds(ds, pinned), { color: '#141414', weight: 2, fill: false, interactive: false }).addTo(r.map)
      : null;
  }, [ds, pinned]);

  /* ── totals over the area (map view or whole grid) ─────────────────── */
  const stats = useMemo(() => {
    if (!ds || !data || !field) return null;
    let c0 = 0, c1 = ds.cols - 1, r0 = 0, r1 = ds.rows - 1;
    if (area === 'view' && viewBox) {
      c0 = Math.max(c0, Math.ceil((viewBox.getWest() - ds.lon0) / ds.dlon));
      c1 = Math.min(c1, Math.floor((viewBox.getEast() - ds.lon0) / ds.dlon));
      r0 = Math.max(r0, Math.ceil((viewBox.getSouth() - ds.lat0) / ds.dlat));
      r1 = Math.min(r1, Math.floor((viewBox.getNorth() - ds.lat0) / ds.dlat));
    }
    const n = ds.cols * ds.rows;
    const raw = [0, 0, 0, 0, 0, 0];
    const top: { i: number; v: number }[] = [];
    let cells = 0;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * ds.cols + c;
        cells++;
        for (let s = 0; s < 6; s++) raw[s] += data[s * n + i];
        const v = field[i];
        if (v > 0 && (top.length < 8 || v > top[top.length - 1].v)) {
          top.push({ i, v });
          top.sort((a, b) => b.v - a.v);
          if (top.length > 8) top.pop();
        }
      }
    }
    const scaled = raw.map((v, s) => v * fac[s]);
    const total = scaled.reduce((a, b) => a + b, 0);
    return { cells, raw, scaled, total, top };
  }, [ds, data, field, fac, area, viewBox]);

  /* ── a single cell: hovered or pinned ──────────────────────────────── */
  const cellInfo = (i: number | null) => {
    if (!ds || !data || i == null) return null;
    const n = ds.cols * ds.rows, r = Math.floor(i / ds.cols), c = i % ds.cols;
    const vals = SECTORS.map((_, s) => data[s * n + i] * fac[s]);
    const total = vals.reduce((a, b) => a + b, 0);
    const best = vals.indexOf(Math.max(...vals));
    return { r, c, lat: ds.lat0 + r * ds.dlat, lng: ds.lon0 + c * ds.dlon, area: cellArea(ds, r), vals, total, best };
  };
  const hov = cellInfo(hover);
  const pin = cellInfo(pinned);

  const flyToCell = (i: number) => {
    const r = refs.current;
    if (!r || !ds) return;
    setPinned(i);
    r.map.flyToBounds(cellBounds(ds, i).pad(ds.dlat > 0.05 ? 6 : 12), { duration: 0.8 });
  };

  const setAll = (keys: SectorKey[]) => setOn({ TRN: false, WB: false, IND: false, TPP: false, RES: false, OTH: false, ...Object.fromEntries(keys.map(k => [k, true])) });
  const resetScenario = () => { setTrnPct(100); setDustFollows(false); setOn(ALL_ON); };
  const enabled = SECTORS.filter(s => on[s.k]).length;
  const unitLabel = unit === 'km2' ? 't/km² per year' : 't per cell per year';
  const loading = !err && (!ds || !data);

  return (
    <div className="india-grid">
      <div className="safar-main">
      <div className="blueprint panel india-map-panel" style={{ padding: 0 }}>
        <div className="india-map-head">
          <div className="crumbs"><span className="crumb-on">{ds ? dsLabel(ds) : 'SAFAR inventory'}</span></div>
          <div className="meta">
            {err ? 'Could not load the SAFAR grids: ' + err
              : loading ? 'Loading the grid…'
              : `${index?.year} · ${unitLabel} · ${enabled} of 6 sectors${trnPct !== 100 && on.TRN ? ` · transport ×${(trnPct / 100).toFixed(2)}` : ''} · hover a cell, click to pin it`}
          </div>
        </div>
        <div className="india-map-wrap">
          <div ref={el} className="india-map safar-map" role="region" aria-label="SAFAR emission grid map" />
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
          {hov && ds && (
            <div className="safar-hover" aria-live="polite">
              <div className="meta">{hov.lat.toFixed(3)}° N, {hov.lng.toFixed(3)}° E</div>
              <div className="gis-hover-v">{fmtVal(unit === 'km2' ? hov.total / hov.area : hov.total, unit)}</div>
              <div className="meta" style={{ marginBottom: 4 }}>{ds.pollutant} per year, {enabled === 6 ? 'all sectors' : `${enabled} sectors`}</div>
              {hov.total > 0 && SECTORS.map((s, k) => ({ s, v: hov.vals[k] })).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 3).map(x => (
                <div key={x.s.k} className="safar-hover-row">
                  <i style={{ background: x.s.color }} />{x.s.label}<b>{fmtPct(x.v / hov.total)}</b>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="india-map-legend">
          {colorBy === 'load' && scale && (
            <div className="safar-ramp">
              <div>{ds?.pollutant} emission, {unitLabel}{mode === 'quantile' ? ' (quantiles)' : mode === 'log' ? ' (log scale)' : ''}</div>
              <i className="safar-ramp-bar" style={{ background: `linear-gradient(90deg, ${[0, 0.2, 0.4, 0.6, 0.8, 1].map(t => rampHex(t)).join(',')})` }} />
              <div className="safar-ramp-ticks">
                {[0, 1 / 3, 2 / 3, 1].map(t => <div key={t}>{(t === 1 ? '≥ ' : '') + fmtVal(scale.valueAt(t), unit)}</div>)}
              </div>
            </div>
          )}
          {colorBy === 'dominant' && SECTORS.filter(s => on[s.k]).map(s => (
            <span key={s.k}><i className="lg-dot" style={{ background: s.color }} />{s.label}</span>
          ))}
          {colorBy === 'dominant' && <span className="meta">Fainter = lower total emission</span>}
          {colorBy === 'share' && (
            <div className="safar-ramp">
              <div>Transport share of the cell&apos;s emission</div>
              <i className="safar-ramp-bar" style={{ background: shareGradient }} />
              <div className="safar-ramp-ticks"><div>0%</div><div>50%</div><div>100%</div></div>
            </div>
          )}
        </div>
      </div>
      <div className="safar-lower">
        <div className="blueprint panel">
          <div className="panel-head"><h4>Selected cell</h4>{pin && <button type="button" className="crumb-link" onClick={() => setPinned(null)}>Clear</button>}</div>
          {pin && ds ? (
            <>
              <div className="meta">{pin.lat.toFixed(4)}° N, {pin.lng.toFixed(4)}° E · row {pin.r + 1}, column {pin.c + 1} · {pin.area < 1 ? (pin.area * 100).toFixed(0) + ' ha' : pin.area.toFixed(0) + ' km²'}</div>
              <div style={{ margin: 'var(--space-3) 0' }}>
                <span className="city-stat-v">{fmtMass(pin.total)}</span> <span className="meta">{ds.pollutant} per year · {fmtVal(pin.total / pin.area, 'km2')}</span>
              </div>
              {pin.total > 0 ? <>
                <div className="meta" style={{ marginBottom: 6 }}>Main source: <b style={{ color: SECTORS[pin.best].color }}>{SECTORS[pin.best].label}</b> ({fmtPct(pin.vals[pin.best] / pin.total)})</div>
                <div className="safar-bars">
                  {SECTORS.map((s, k) => (
                    <div key={s.k} className={'safar-bar' + (on[s.k] ? '' : ' off')}>
                      <span>{s.label}</span>
                      <i><b style={{ width: (pin.vals[k] / Math.max(...pin.vals)) * 100 + '%', background: s.color }} /></i>
                      <span className="r">{on[s.k] ? fmtMass(pin.vals[k]) : 'off'}</span>
                    </div>
                  ))}
                </div>
              </> : <div className="meta">No emission from the sectors switched on.</div>}
            </>
          ) : <p className="meta pretty" style={{ margin: 0 }}>Click a cell on the map, or a hotspot in the next panel, to see its sector breakdown.</p>}
        </div>

        <div className="blueprint panel">
          <div className="panel-head"><h4>Hotspots</h4><span className="meta">{area === 'view' ? 'in the map view' : 'whole grid'}, {unit === 'km2' ? 'per km²' : 'per cell'}</span></div>
          {stats && stats.top.length ? (
            <ol className="safar-hotspots">
              {stats.top.map(({ i, v }) => {
                const c = cellInfo(i)!;
                return (
                  <li key={i}>
                    <button type="button" className={'safar-hot' + (pinned === i ? ' on' : '')} onClick={() => flyToCell(i)}>
                      <span>{c.lat.toFixed(3)}, {c.lng.toFixed(3)}</span>
                      <i style={{ background: SECTORS[c.best].color }} title={'Main source: ' + SECTORS[c.best].label} />
                      <b>{fmtVal(v, unit)}</b>
                    </button>
                  </li>
                );
              })}
            </ol>
          ) : <p className="meta" style={{ margin: 0 }}>{loading ? 'Loading…' : 'No emitting cells in this area.'}</p>}
          <p className="meta pretty" style={{ margin: 'var(--space-3) 0 0' }}>The dot is each cell&apos;s main source. Large single-cell peaks are usually power plants or industrial stacks.</p>
        </div>

        {ds?.compare ? (
          <div className="blueprint panel">
            <div className="panel-head"><h4>Same area, two inventories</h4><span className="meta">{ds.pollutant}, t/yr</span></div>
            <table className="safar-table">
              <thead><tr><th>Sector</th><th className="r">400 m grid</th><th className="r">10 km grid</th></tr></thead>
              <tbody>
                {SECTORS.map(s => (
                  <tr key={s.k}><td><i className="safar-swatch" style={{ background: s.color }} />{s.label}</td><td className="r">{fmtMass(ds.totals[s.k])}</td><td className="r">{fmtMass(ds.compare!.totals[s.k])}</td></tr>
                ))}
                <tr className="safar-table-total"><td>Total</td>
                  <td className="r">{fmtMass(Object.values(ds.totals).reduce((a, b) => a + b, 0))}</td>
                  <td className="r">{fmtMass(Object.values(ds.compare.totals).reduce((a, b) => a + b, 0))}</td></tr>
              </tbody>
            </table>
            <p className="meta pretty" style={{ margin: 'var(--space-3) 0 0' }}>
              The 10 km column adds up the {ds.compare.cells} national cells whose centres fall inside the 400 m domain. The two were built separately,
              so the sector split differs, most of all for industry. Use the 400 m grid inside Delhi NCR and the 10 km grid elsewhere.
            </p>
          </div>
        ) : (
          <div className="blueprint panel">
            <div className="panel-head"><h4>Sector totals, all India</h4><span className="meta">{ds?.pollutant}, t/yr</span></div>
            {ds && (
              <table className="safar-table">
                <tbody>
                  {SECTORS.map(s => {
                    const t = Object.values(ds.totals).reduce((a, b) => a + b, 0);
                    return <tr key={s.k}><td><i className="safar-swatch" style={{ background: s.color }} />{s.label}</td><td className="r">{fmtMass(ds.totals[s.k])}</td><td className="r meta">{fmtPct(ds.totals[s.k] / t)}</td></tr>;
                  })}
                </tbody>
              </table>
            )}
            <p className="meta pretty" style={{ margin: 'var(--space-3) 0 0' }}>As supplied, before any sector is switched off or scaled. Pick a Delhi NCR dataset to compare the two grids over the city.</p>
          </div>
        )}

        <div className="blueprint panel">
          <div className="panel-head"><h4>Toward a near-live estimate</h4><span className="gis-tag" style={{ marginLeft: 0 }}>Planned</span></div>
          <ol className="safar-steps pretty">
            <li><b>Hold the rest constant.</b> Industry, power plants, residential and other sectors stay at their SAFAR {index?.year ?? 2018} values, as on this map.</li>
            <li><b>Feed transport live.</b> The live traffic page already computes transport emission cell by cell. Regridded to these cells, it replaces the {index?.year ?? 2018} transport layer, so the slider above becomes a live input. Road dust can follow it.</li>
            <li><b>Near-live total.</b> The sum gives a current PM2.5 and PM10 emission map, with each cell&apos;s main source.</li>
            <li><b>Short-range outlook.</b> Stored history of the live transport layer gives a time series per cell. Combined with forecast traffic and weather, it supports a few-hours-ahead outlook of emissions and their main source.</li>
          </ol>
          <p className="meta pretty" style={{ margin: 0 }}>These are emissions, not concentrations. Getting to air quality also needs a dispersion and chemistry step driven by weather.</p>
        </div>
      </div>
      </div>

      <aside className="india-side stack" style={{ gap: 'var(--space-4)' }}>
        <div className="blueprint panel gis-panel">
          <label className="gis-field">
            <span className="eyebrow">SAFAR dataset</span>
            <select className="field-select" value={dsId} onChange={e => setDsId(e.target.value)} disabled={!index}>
              {(index?.datasets ?? []).map(d => <option key={d.id} value={d.id}>{dsLabel(d)}</option>)}
              {!index && <option value={dsId}>Loading…</option>}
            </select>
          </label>
          {ds && (
            <div className="meta pretty">
              {ds.cols} × {ds.rows} cells of {ds.dlon}° (about {ds.res}), {ds.region === 'India' ? 'national domain' : '70 × 65 km around Delhi'}.
              Base year {index?.year}, tonnes per cell per year. Source: <code className="safar-code">{ds.source.split('/').pop()}</code>
            </div>
          )}
        </div>

        <div className="blueprint panel gis-panel">
          <div className="panel-head" style={{ marginBottom: 0 }}>
            <h4>Sectors</h4>
            <div className="seg-row" role="group" aria-label="Area the totals cover">
              <button type="button" className={'tab tab-xs' + (area === 'view' ? ' on' : '')} aria-pressed={area === 'view'} onClick={() => setArea('view')}>In view</button>
              <button type="button" className={'tab tab-xs' + (area === 'all' ? ' on' : '')} aria-pressed={area === 'all'} onClick={() => setArea('all')}>Whole grid</button>
            </div>
          </div>
          {stats && stats.total > 0 && (
            <div className="safar-stack" role="img" aria-label={'Sector split: ' + SECTORS.map((s, k) => `${s.label} ${fmtPct(stats.scaled[k] / stats.total)}`).join(', ')}>
              {SECTORS.map((s, k) => stats.scaled[k] > 0 && <span key={s.k} style={{ flexGrow: stats.scaled[k], background: s.color }} title={`${s.label} ${fmtPct(stats.scaled[k] / stats.total)}`} />)}
            </div>
          )}
          <div className="safar-sectors">
            {SECTORS.map((s, k) => (
              <div key={s.k} className={'safar-sector' + (on[s.k] ? '' : ' off')} title={s.note}>
                <Check on={on[s.k]} set={v => setOn(o => ({ ...o, [s.k]: v }))}>
                  <i className="safar-swatch" style={{ background: s.color }} />{s.label}
                  {fac[k] !== 1 && fac[k] !== 0 && <span className="gis-tag">×{fac[k].toFixed(2)}</span>}
                </Check>
                <span className="safar-sector-v">
                  {stats ? fmtMass(on[s.k] ? stats.scaled[k] : stats.raw[k]) : '–'}
                  <small>{stats && on[s.k] && stats.total > 0 ? fmtPct(stats.scaled[k] / stats.total) : on[s.k] ? '' : 'off'}</small>
                </span>
              </div>
            ))}
          </div>
          <div className="safar-total">
            <span>Total, {enabled === 6 ? 'all sectors' : `${enabled} sectors`}</span>
            <b>{stats ? fmtMass(stats.total) : '–'}<small> {ds?.pollutant}/yr</small></b>
          </div>
          <div className="seg-row">
            <button type="button" className="tab tab-xs" onClick={() => setOn(ALL_ON)}>All on</button>
            <button type="button" className="tab tab-xs" onClick={() => setAll(['TRN'])}>Transport only</button>
            <button type="button" className="tab tab-xs" onClick={() => setAll(['TRN', 'WB'])}>Traffic-linked</button>
            <button type="button" className="tab tab-xs" onClick={() => setAll(['WB', 'IND', 'TPP', 'RES', 'OTH'])}>All but transport</button>
          </div>
          <div className="meta pretty">
            {area === 'view' ? `Totals over the ${stats?.cells.toLocaleString('en-IN') ?? '–'} cells in the map view; pan or zoom to change the area.` : 'Totals over every cell in the grid.'}
            {' '}Hover a sector for what it includes.
          </div>
        </div>

        <div className="blueprint panel gis-panel">
          <div className="panel-head" style={{ marginBottom: 0 }}>
            <h4>Transport scenario</h4>
            {(trnPct !== 100 || dustFollows) && <button type="button" className="crumb-link" onClick={resetScenario}>Reset</button>}
          </div>
          <div className="gis-row">
            <div className="gis-row-head"><span>Transport emission</span><b>{trnPct}% of 2018</b></div>
            <Slider value={trnPct} min={0} max={300} step={5} onChange={setTrnPct} label="Transport emission, percent of 2018" />
          </div>
          <Check on={dustFollows} set={setDustFollows}>Road dust follows transport</Check>
          <p className="meta pretty" style={{ margin: 0 }}>
            Road dust is raised by moving vehicles, so it can be scaled with vehicle-km. Every other sector stays at its SAFAR 2018 value.
            This is the slot where the live traffic model plugs in: its per-cell transport emission replaces the 2018 transport layer.
          </p>
        </div>

        <div className="blueprint panel gis-panel">
          <h4 className="h4">Map display</h4>
          <div className="gis-field">
            <span className="eyebrow">Colour cells by</span>
            <div className="seg-row" role="group" aria-label="Colour cells by">
              {([['load', 'Emission'], ['dominant', 'Main source'], ['share', 'Transport share']] as [ColorBy, string][]).map(([k, l]) => (
                <button key={k} type="button" className={'tab tab-xs' + (colorBy === k ? ' on' : '')} aria-pressed={colorBy === k}
                  disabled={k === 'share' && !on.TRN} onClick={() => setColorBy(k)}>{l}</button>
              ))}
            </div>
          </div>
          {colorBy === 'load' && (
            <div className="gis-field">
              <span className="eyebrow">Colour scale</span>
              <div className="seg-row" role="group" aria-label="Colour scale">
                {([['log', 'Log'], ['quantile', 'Quantile'], ['linear', 'Linear']] as [ScaleMode, string][]).map(([k, l]) => (
                  <button key={k} type="button" className={'tab tab-xs' + (mode === k ? ' on' : '')} aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>
                ))}
              </div>
            </div>
          )}
          <div className="gis-field">
            <span className="eyebrow">Unit</span>
            <div className="seg-row" role="group" aria-label="Unit">
              <button type="button" className={'tab tab-xs' + (unit === 'cell' ? ' on' : '')} aria-pressed={unit === 'cell'} onClick={() => setUnit('cell')}>Per cell</button>
              <button type="button" className={'tab tab-xs' + (unit === 'km2' ? ' on' : '')} aria-pressed={unit === 'km2'} onClick={() => setUnit('km2')}>Per km²</button>
            </div>
          </div>
          <div className="gis-row">
            <div className="gis-row-head"><span>Grid opacity</span><b>{Math.round(opacity * 100)}%</b></div>
            <Slider value={opacity} min={0.2} max={1} step={0.05} onChange={setOpacity} label="Grid opacity" />
          </div>
          <p className="meta pretty" style={{ margin: 0 }}>Per km² puts the 10 km and 400 m grids on one footing; per cell is the inventory as supplied.</p>
        </div>
      </aside>
    </div>
  );
}

