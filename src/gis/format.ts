/* Number formatting for grid values, and the files handed to QGIS. */
import type { GridGeom } from './projection';
import { centreY } from './projection';

export function fmtG(v: number) {
  if (!isFinite(v) || v <= 0) return '0 g';
  if (v >= 1e6) return (v / 1e6).toFixed(2) + ' t';
  if (v >= 1e4) return Math.round(v / 1000).toLocaleString('en-IN') + ' kg';
  if (v >= 1000) return (v / 1000).toFixed(1) + ' kg';
  if (v >= 100) return Math.round(v) + ' g';
  if (v >= 10) return v.toFixed(1) + ' g';
  if (v >= 0.1) return v.toFixed(2) + ' g';
  return v.toPrecision(2) + ' g';
}

export const fmtInt = (n: number) => Math.round(n).toLocaleString('en-IN');

/* Signed relative change: +12%, −3.4%, 0%. */
export function fmtChange(x: number | null | undefined) {
  if (x == null || !isFinite(x)) return '—';
  const a = Math.abs(x);
  if (a < 0.0005) return '0%';
  return (x > 0 ? '+' : '−') + (a * 100).toFixed(a < 0.1 ? 1 : 0) + '%';
}
export const fmtPct = (x: number, d = 0) => (x * 100).toFixed(d) + '%';

/* ESRI ASCII grid in the local EQC metres (see projection.ts). */
export function toAsc(values: Float32Array, g: GridGeom) {
  const out: string[] = [
    'ncols ' + g.n, 'nrows ' + g.n,
    'xllcorner ' + g.xmin.toFixed(3),
    'yllcorner ' + (centreY() + g.ymax - g.n * g.cell).toFixed(3),
    'cellsize ' + g.cell,
    'NODATA_value -9999'
  ];
  for (let r = 0; r < g.n; r++) {
    const row = new Array<string>(g.n);
    for (let c = 0; c < g.n; c++) {
      const v = values[r * g.n + c];
      row[c] = v === 0 ? '0' : String(+v.toPrecision(5));
    }
    out.push(row.join(' '));
  }
  return out.join('\n') + '\n';
}

export function download(name: string, text: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
