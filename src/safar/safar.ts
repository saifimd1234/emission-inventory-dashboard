/* SAFAR gridded emission inventory, shared by the SAFAR page and the
   SAFAR + TomTom page: the dataset index and binary grids, cell geometry,
   the grid drawn as an image overlay, and the outline of each dataset's
   footprint. Grids are built from the workbooks in data/ by
   scripts/build-safar.py. */
import L from 'leaflet';
import { buildLut, type Scale } from '../gis/colorScale';

export type SectorKey = 'TRN' | 'WB' | 'IND' | 'TPP' | 'RES' | 'OTH';
export type Totals = Record<SectorKey, number>;
export interface Dataset {
  id: string; region: string; res: string; pollutant: string; bin: string;
  cols: number; rows: number; lon0: number; lat0: number; dlon: number; dlat: number;
  sectors: SectorKey[]; totals: Totals; source: string; domain?: string;
  compare?: { dataset: string; cells: number; totals: Totals };
}
export interface SafarIndex { year: number; unit: string; datasets: Dataset[] }

export const SECTORS: { k: SectorKey; label: string; note: string; color: string }[] = [
  { k: 'TRN', label: 'Transport', note: 'Vehicle exhaust', color: '#2f6fd0' },
  { k: 'WB', label: 'Road dust', note: 'Wind-blown and resuspended road dust', color: '#b8893f' },
  { k: 'IND', label: 'Industry', note: 'Industrial point and area sources', color: '#7a4fb5' },
  { k: 'TPP', label: 'Thermal power plants', note: 'Coal-fired power stations', color: '#4b5563' },
  { k: 'RES', label: 'Residential', note: 'Household cooking, slums, street vendors, DG sets, crop residue, cow dung', color: '#e0692b' },
  { k: 'OTH', label: 'Other', note: 'Waste burning, waste-to-energy, construction, crematoria, incense, brick kilns, aviation', color: '#3f8f5a' }
];
export const ALL_ON: Record<SectorKey, boolean> = { TRN: true, WB: true, IND: true, TPP: true, RES: true, OTH: true };

export type ColorBy = 'load' | 'dominant' | 'share';

/* ── data loading, once per session ─────────────────────────────────── */
const base = () => new URL(import.meta.env.BASE_URL, window.location.href);
let indexP: Promise<SafarIndex> | null = null;
export const loadIndex = () => {
  indexP ??= fetch(new URL('data/safar/index.json', base()).href)
    .then(r => { if (!r.ok) throw new Error('index.json: HTTP ' + r.status); return r.json(); })
    .catch(e => { indexP = null; throw e; });
  return indexP;
};
const grids = new Map<string, Promise<Float32Array>>();
export const loadGrid = (d: Dataset) => {
  if (!grids.has(d.id)) {
    grids.set(d.id, fetch(new URL('data/safar/' + d.bin, base()).href)
      .then(r => { if (!r.ok) throw new Error(d.bin + ': HTTP ' + r.status); return r.arrayBuffer(); })
      .then(b => new Float32Array(b))
      .catch(e => { grids.delete(d.id); throw e; }));
  }
  return grids.get(d.id)!;
};

/* ── geometry ───────────────────────────────────────────────────────── */
export const KM_PER_DEG = 111.32;

export function gridBounds(d: Dataset): L.LatLngBounds {
  return L.latLngBounds(
    [d.lat0 - d.dlat / 2, d.lon0 - d.dlon / 2],
    [d.lat0 + (d.rows - 0.5) * d.dlat, d.lon0 + (d.cols - 0.5) * d.dlon]
  );
}
export const cellArea = (d: Dataset, row: number) =>
  (d.dlat * KM_PER_DEG) * (d.dlon * KM_PER_DEG * Math.cos((d.lat0 + row * d.dlat) * Math.PI / 180));
export function cellBounds(d: Dataset, i: number): L.LatLngBounds {
  const r = Math.floor(i / d.cols), c = i % d.cols;
  const lat = d.lat0 + r * d.dlat, lng = d.lon0 + c * d.dlon;
  return L.latLngBounds([lat - d.dlat / 2, lng - d.dlon / 2], [lat + d.dlat / 2, lng + d.dlon / 2]);
}
/* Cell index under a point, or null outside the grid. */
export function cellIndex(d: Dataset, lat: number, lng: number): number | null {
  const c = Math.round((lng - d.lon0) / d.dlon), r = Math.round((lat - d.lat0) / d.dlat);
  return c >= 0 && c < d.cols && r >= 0 && r < d.rows ? r * d.cols + c : null;
}
export const cellAt = (d: Dataset, ll: L.LatLng) => cellIndex(d, ll.lat, ll.lng);

/* ── footprint ──────────────────────────────────────────────────────── */

/* The cells that belong to the dataset: every cell with emission, plus the
   empty cells enclosed by them (a river, a park), so the shape has no holes.
   Empty cells joined to the edge of the grid are outside. */
export function footprint(d: Dataset, data: Float32Array): Uint8Array {
  const n = d.cols * d.rows, layers = data.length / n;
  const has = new Uint8Array(n);
  for (let s = 0; s < layers; s++) for (let i = 0, o = s * n; i < n; i++) if (data[o + i] > 0) has[i] = 1;
  const outside = new Uint8Array(n), stack: number[] = [];
  const seed = (i: number) => { if (!has[i] && !outside[i]) { outside[i] = 1; stack.push(i); } };
  for (let c = 0; c < d.cols; c++) { seed(c); seed((d.rows - 1) * d.cols + c); }
  for (let r = 0; r < d.rows; r++) { seed(r * d.cols); seed(r * d.cols + d.cols - 1); }
  while (stack.length) {
    const i = stack.pop()!, r = Math.floor(i / d.cols), c = i % d.cols;
    if (c > 0) seed(i - 1);
    if (c < d.cols - 1) seed(i + 1);
    if (r > 0) seed(i - d.cols);
    if (r < d.rows - 1) seed(i + d.cols);
  }
  const inside = new Uint8Array(n);
  for (let i = 0; i < n; i++) inside[i] = outside[i] ? 0 : 1;
  return inside;
}

/* The footprint's boundary as straight runs along cell edges, ready for a
   Leaflet multi-polyline. */
export function outlineOf(d: Dataset, mask: Uint8Array): [number, number][][] {
  const at = (r: number, c: number) => r >= 0 && r < d.rows && c >= 0 && c < d.cols && mask[r * d.cols + c] === 1;
  const latEdge = (r: number) => d.lat0 + (r - 0.5) * d.dlat;   /* south edge of row r */
  const lngEdge = (c: number) => d.lon0 + (c - 0.5) * d.dlon;   /* west edge of column c */
  const runs: [number, number][][] = [];
  for (let r = 0; r <= d.rows; r++) {
    let start = -1;
    for (let c = 0; c <= d.cols; c++) {
      const edge = c < d.cols && at(r, c) !== at(r - 1, c);
      if (edge && start < 0) start = c;
      if (!edge && start >= 0) { runs.push([[latEdge(r), lngEdge(start)], [latEdge(r), lngEdge(c)]]); start = -1; }
    }
  }
  for (let c = 0; c <= d.cols; c++) {
    let start = -1;
    for (let r = 0; r <= d.rows; r++) {
      const edge = r < d.rows && at(r, c) !== at(r, c - 1);
      if (edge && start < 0) start = r;
      if (!edge && start >= 0) { runs.push([[latEdge(start), lngEdge(c)], [latEdge(r), lngEdge(c)]]); start = -1; }
    }
  }
  return runs;
}

/* ── colour ─────────────────────────────────────────────────────────── */
export const hexRgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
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
export const shareGradient = 'linear-gradient(90deg,' + SHARE_STOPS.map(([t, c]) => `${c} ${t * 100}%`).join(',') + ')';
export const LUT = buildLut();

/* Each cell's colour for the map (see gridLayer.ts, which draws them at their
   true edges). layers holds fac.length layers of n cells; each is weighted by
   its fac, coloured rgb[layer] when it dominates a cell, and the layers in
   `share` make up the share shown by colorBy 'share'. t is each cell's place
   on the emission ramp (−1 where nothing is drawn), for smooth drawing. */
export function cellColors(
  d: Dataset, field: Float32Array, scale: Scale, colorBy: ColorBy,
  layers: Float32Array, fac: number[], rgb: number[][], share: number[], clip?: Uint8Array
): { rgba: Uint8ClampedArray; t: Float32Array } {
  const n = d.cols * d.rows, nl = fac.length;
  const cell = new Uint8ClampedArray(n * 4), tt = new Float32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (clip && !clip[i]) continue;
    const t = scale.t(field[i]);
    if (t < 0) continue;
    tt[i] = t;
    const o = i * 4;
    if (colorBy === 'load') {
      const k = Math.round(t * 255) * 4;
      cell[o] = LUT[k]; cell[o + 1] = LUT[k + 1]; cell[o + 2] = LUT[k + 2]; cell[o + 3] = Math.max(LUT[k + 3], 1);
      continue;
    }
    let best = 0, bestV = -1, sum = 0, part = 0;
    for (let s = 0; s < nl; s++) {
      const v = fac[s] * layers[s * n + i];
      sum += v;
      if (v > bestV) { bestV = v; best = s; }
    }
    if (colorBy === 'share') for (const s of share) part += fac[s] * layers[s * n + i];
    const c = colorBy === 'dominant' ? rgb[best] : shareRgb(sum > 0 ? part / sum : 0);
    cell[o] = c[0]; cell[o + 1] = c[1]; cell[o + 2] = c[2];
    cell[o + 3] = Math.round(255 * (0.3 + 0.7 * Math.min(1, t * 1.6)));
  }
  return { rgba: cell, t: tt };
}

/* ── numbers ────────────────────────────────────────────────────────── */
export function fmtMass(t: number): string {
  if (t >= 1e6) return (t / 1e6).toFixed(2) + ' Mt';
  if (t >= 1e4) return Math.round(t / 1e3).toLocaleString('en-IN') + ' kt';
  if (t >= 1e3) return (t / 1e3).toFixed(1) + ' kt';
  if (t >= 10) return Math.round(t).toLocaleString('en-IN') + ' t';
  if (t >= 0.01) return t.toPrecision(2) + ' t';
  return t > 0 ? '< 0.01 t' : '0 t';
}
export const fmtPct = (x: number) => (x >= 0.995 ? Math.round(x * 100) : x >= 0.1 ? (x * 100).toFixed(0) : (x * 100).toFixed(1)) + '%';
export const dsLabel = (d: Dataset) => `${d.region} · ${d.res} · ${d.pollutant}`;

export function percentile(field: Float32Array, p: number): number {
  const stride = Math.max(1, Math.floor(field.length / 60000));
  const xs: number[] = [];
  for (let i = 0; i < field.length; i += stride) if (field[i] > 0) xs.push(field[i]);
  if (!xs.length) return 1;
  xs.sort((a, b) => a - b);
  return xs[Math.min(xs.length - 1, Math.floor(p * (xs.length - 1)))];
}

/* ── map layers ─────────────────────────────────────────────────────── */

/* The dataset's outline: its footprint traced along cell edges, over a faint
   dashed frame of the full grid. Drawn in its own pane above the overlay. */
export function outlineLayer(d: Dataset, mask: Uint8Array, pane: string, dark: boolean): L.LayerGroup {
  const ink = dark ? '#f4f1ea' : '#141414';
  return L.layerGroup([
    L.rectangle(gridBounds(d), { pane, color: ink, weight: 1, opacity: 0.45, dashArray: '4 4', fill: false, interactive: false }),
    L.polyline(outlineOf(d, mask), { pane, color: ink, weight: 2, opacity: 0.9, interactive: false, smoothFactor: 0 })
  ]);
}
