/* Hotspots on a SAFAR grid: the cells in the top share of the emission shown
   on the map, joined into zones of touching cells (8 neighbours), ranked by
   the emission they hold. A zone is the unit a measure is aimed at (a
   junction, an industrial estate, a stretch of highway); its cells are what
   the numbers are summed over. */
import { cellIndex, type Dataset } from './safar';
import type { Place } from './places';

export interface Zone {
  id: number;                 /* rank, 1 = the most emission */
  cells: number[];
  total: number;              /* sum of the field over the zone */
  peak: number;
  peakCell: number;
  lat: number; lng: number;   /* emission-weighted centre */
  best: number;               /* layer index of the zone's main source */
}
export interface Hotspots {
  zones: Zone[];
  zoneOf: Int16Array;         /* zone id per cell, 0 = none */
  threshold: number;          /* field value a cell must reach */
  dist: Float32Array;         /* metres from each cell to the nearest hotspot cell */
  near: Int16Array;           /* the zone that nearest hotspot cell belongs to */
}

/* The hotspot threshold: the top share of emitting cells, in percent. */
export const TOP_MIN = 0.5, TOP_MAX = 20, TOP_STEP = 0.5, TOP_DEFAULT = 3;

export const MAX_ZONES = 40;

export function findHotspots(
  d: Dataset, field: Float32Array, mask: Uint8Array | null, level: number,
  layers: Float32Array | null, nLayers: number
): Hotspots {
  const n = d.cols * d.rows;
  const vals: number[] = [];
  for (let i = 0; i < n; i++) if ((!mask || mask[i]) && field[i] > 0) vals.push(field[i]);
  vals.sort((a, b) => a - b);
  const threshold = vals.length ? vals[Math.min(vals.length - 1, Math.floor(level * (vals.length - 1)))] : Infinity;

  /* connected components of the cells at or above the threshold */
  const comp = new Int32Array(n).fill(-1), groups: number[][] = [];
  const hot = (i: number) => (!mask || mask[i]) && field[i] >= threshold && field[i] > 0;
  for (let i = 0; i < n; i++) {
    if (comp[i] >= 0 || !hot(i)) continue;
    const g: number[] = [], stack = [i];
    comp[i] = groups.length;
    while (stack.length) {
      const j = stack.pop()!, r = Math.floor(j / d.cols), c = j % d.cols;
      g.push(j);
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= d.rows || cc >= d.cols) continue;
        const k = rr * d.cols + cc;
        if (comp[k] < 0 && hot(k)) { comp[k] = groups.length; stack.push(k); }
      }
    }
    groups.push(g);
  }

  const zones: Zone[] = groups.map(cells => {
    let total = 0, peak = -1, peakCell = cells[0], la = 0, lo = 0;
    const by = new Array(nLayers).fill(0);
    for (const i of cells) {
      const v = field[i];
      total += v;
      if (v > peak) { peak = v; peakCell = i; }
      la += v * (d.lat0 + Math.floor(i / d.cols) * d.dlat);
      lo += v * (d.lon0 + (i % d.cols) * d.dlon);
      if (layers) for (let s = 0; s < nLayers; s++) by[s] += layers[s * n + i];
    }
    const best = by.indexOf(Math.max(...by));
    return { id: 0, cells, total, peak, peakCell, lat: total > 0 ? la / total : 0, lng: total > 0 ? lo / total : 0, best: Math.max(0, best) };
  }).sort((a, b) => b.total - a.total).slice(0, MAX_ZONES);
  zones.forEach((z, k) => { z.id = k + 1; });

  const zoneOf = new Int16Array(n);
  for (const z of zones) for (const i of z.cells) zoneOf[i] = z.id;

  /* distance to the nearest hotspot cell, by a two-pass chamfer transform on
     the grid in metres (cells are dlon × dlat apart) */
  const kmX = d.dlon * 111.32 * Math.cos((d.lat0 + d.rows * d.dlat / 2) * Math.PI / 180) * 1000;
  const kmY = d.dlat * 111.32 * 1000, diag = Math.hypot(kmX, kmY);
  const dist = new Float32Array(n).fill(Infinity), near = new Int16Array(n);
  for (let i = 0; i < n; i++) if (zoneOf[i]) { dist[i] = 0; near[i] = zoneOf[i]; }
  const relax = (i: number, j: number, w: number) => { if (dist[j] + w < dist[i]) { dist[i] = dist[j] + w; near[i] = near[j]; } };
  for (let r = 0; r < d.rows; r++) for (let c = 0; c < d.cols; c++) {
    const i = r * d.cols + c;
    if (c > 0) relax(i, i - 1, kmX);
    if (r > 0) { relax(i, i - d.cols, kmY); if (c > 0) relax(i, i - d.cols - 1, diag); if (c < d.cols - 1) relax(i, i - d.cols + 1, diag); }
  }
  for (let r = d.rows - 1; r >= 0; r--) for (let c = d.cols - 1; c >= 0; c--) {
    const i = r * d.cols + c;
    if (c < d.cols - 1) relax(i, i + 1, kmX);
    if (r < d.rows - 1) { relax(i, i + d.cols, kmY); if (c < d.cols - 1) relax(i, i + d.cols + 1, diag); if (c > 0) relax(i, i + d.cols - 1, diag); }
  }
  return { zones, zoneOf, threshold, dist, near };
}

/* Places inside a hotspot or within bufferM of one (measured cell to cell,
   so "0 m" means the place's own cell is a hotspot cell), most exposed first:
   by the emission of the cell they stand in. */
export interface Exposed { p: Place; cell: number; value: number; zone: number; dist: number }
export function exposedPlaces(d: Dataset, hot: Hotspots, places: Place[], field: Float32Array, bufferM: number, on: Record<string, boolean>): Exposed[] {
  const out: Exposed[] = [];
  for (const p of places) {
    if (!on[p.kind]) continue;
    const cell = cellIndex(d, p.lat, p.lng);
    if (cell == null || !hot.near[cell]) continue;
    const dist = hot.dist[cell];
    if (dist > bufferM) continue;
    out.push({ p, cell, value: field[cell], zone: hot.near[cell], dist });
  }
  return out.sort((a, b) => a.dist - b.dist || b.value - a.value);
}

/* ── severity: where a cell's emission ranks among the grid's emitting cells.
   These are emission levels, not air-quality (concentration) bands. Status
   colours always ship with an icon and a label. ─────────────────────────── */
export type SeverityKey = 'severe' | 'high' | 'elevated' | 'moderate';
export const SEVERITY: { k: SeverityKey; label: string; min: number; color: string; ink: string; note: string }[] = [
  { k: 'severe', label: 'Severe', min: 0.99, color: '#d03b3b', ink: '#7f1d1d', note: 'top 1% of cells' },
  { k: 'high', label: 'High', min: 0.95, color: '#ec835a', ink: '#8a3412', note: 'top 5% of cells' },
  { k: 'elevated', label: 'Elevated', min: 0.8, color: '#fab219', ink: '#7a4d00', note: 'top 20% of cells' },
  { k: 'moderate', label: 'Moderate', min: 0, color: '#a9aeb5', ink: '#33363a', note: 'the other 80%' }
];

/* Sorted emitting values of the grid, for ranking any value against them. */
export function ranker(field: Float32Array, mask: Uint8Array | null) {
  const xs: number[] = [];
  for (let i = 0; i < field.length; i++) if ((!mask || mask[i]) && field[i] > 0) xs.push(field[i]);
  const v = Float64Array.from(xs).sort();
  /* share of emitting cells below x, 0–1 */
  const rank = (x: number) => {
    if (!v.length || !(x > 0)) return 0;
    let lo = 0, hi = v.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] < x) lo = m + 1; else hi = m; }
    return lo / v.length;
  };
  const severity = (x: number) => { const q = rank(x); return SEVERITY.find(s => q >= s.min) ?? SEVERITY[SEVERITY.length - 1]; };
  return { rank, severity, n: v.length };
}

/* Distance bands from the nearest hotspot cell, nearest first. */
export const BANDS = [
  { max: 0, label: 'Inside' }, { max: 250, label: '≤ 250 m' }, { max: 500, label: '250–500 m' },
  { max: 1000, label: '0.5–1 km' }, { max: 2000, label: '1–2 km' }, { max: Infinity, label: '> 2 km' }
];
export const bandOf = (m: number) => BANDS.findIndex(b => m <= b.max);

/* Metres from a point to the nearest cell box of a zone (0 inside it). */
export function distToZone(d: Dataset, z: Zone, lat: number, lng: number): number {
  const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110574;
  let best = Infinity;
  for (const i of z.cells) {
    const cl = d.lon0 + (i % d.cols) * d.dlon, ca = d.lat0 + Math.floor(i / d.cols) * d.dlat;
    const dx = Math.max(0, Math.abs(lng - cl) - d.dlon / 2) * kx, dy = Math.max(0, Math.abs(lat - ca) - d.dlat / 2) * ky;
    const m = Math.hypot(dx, dy);
    if (m < best) best = m;
  }
  return best;
}

/* Metres from every cell to the nearest cell where src(i) holds (0 there),
   by the same two-pass chamfer transform: used for one selected hotspot. */
export function distanceFrom(d: Dataset, src: (i: number) => boolean): Float32Array {
  const n = d.cols * d.rows;
  const kmX = d.dlon * 111.32 * Math.cos((d.lat0 + d.rows * d.dlat / 2) * Math.PI / 180) * 1000;
  const kmY = d.dlat * 111.32 * 1000, diag = Math.hypot(kmX, kmY);
  const dist = new Float32Array(n).fill(Infinity);
  for (let i = 0; i < n; i++) if (src(i)) dist[i] = 0;
  const relax = (i: number, j: number, w: number) => { if (dist[j] + w < dist[i]) dist[i] = dist[j] + w; };
  for (let r = 0; r < d.rows; r++) for (let c = 0; c < d.cols; c++) {
    const i = r * d.cols + c;
    if (c > 0) relax(i, i - 1, kmX);
    if (r > 0) { relax(i, i - d.cols, kmY); if (c > 0) relax(i, i - d.cols - 1, diag); if (c < d.cols - 1) relax(i, i - d.cols + 1, diag); }
  }
  for (let r = d.rows - 1; r >= 0; r--) for (let c = d.cols - 1; c >= 0; c--) {
    const i = r * d.cols + c;
    if (c < d.cols - 1) relax(i, i + 1, kmX);
    if (r < d.rows - 1) { relax(i, i + d.cols, kmY); if (c < d.cols - 1) relax(i, i + d.cols + 1, diag); if (c > 0) relax(i, i + d.cols - 1, diag); }
  }
  return dist;
}
