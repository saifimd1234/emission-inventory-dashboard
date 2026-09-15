/* Colour scales for grid values: a 256-step lookup table built from the
   ramp stops, three ways to map a load onto it, and a diverging table for
   change against the no-lever baseline. */
import { RAMP_STOPS } from './params';

export type ScaleMode = 'log' | 'linear' | 'quantile';

const LOG_DECADES = 3;

/* Change vs baseline: green where the scenario is lower, neutral grey where
   it is unchanged, red → maroon where it is higher. */
export const DIVERGING_STOPS: [number, string][] = [
  [0.00, '#1f6b3a'],
  [0.25, '#74b27c'],
  [0.50, '#cfcfd2'],
  [0.75, '#e07a5f'],
  [1.00, '#7b1418']
];

function hexRgb(h: string): [number, number, number] {
  const v = parseInt(h.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function interp(stops: [number, string][], t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i];
    if (x <= t1) {
      const [t0, c0] = stops[i - 1];
      const k = t1 > t0 ? (x - t0) / (t1 - t0) : 0;
      const a = hexRgb(c0), b = hexRgb(c1);
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k].map(Math.round) as [number, number, number];
    }
  }
  return hexRgb(stops[stops.length - 1][1]);
}

export const rampColor = (t: number) => interp(RAMP_STOPS, t);

export function rampHex(t: number) {
  const [r, g, b] = rampColor(t);
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

/* RGBA lookup: the lowest steps fade in so thin background load reads as
   a wash over the basemap rather than a solid green field. */
export function buildLut(): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    const [r, g, b] = rampColor(t);
    lut[i * 4] = r; lut[i * 4 + 1] = g; lut[i * 4 + 2] = b;
    lut[i * 4 + 3] = Math.round(255 * Math.min(1, 0.28 + t * 6));
  }
  return lut;
}

/* Diverging lookup, index 0 = full decrease, 255 = full increase. Unchanged
   cells are a faint grey wash so the basemap still reads. */
export function buildDivergingLut(): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    const [r, g, b] = interp(DIVERGING_STOPS, t);
    lut[i * 4] = r; lut[i * 4 + 1] = g; lut[i * 4 + 2] = b;
    lut[i * 4 + 3] = Math.round(255 * Math.min(1, 0.2 + 0.8 * Math.pow(Math.abs(2 * t - 1), 0.6)));
  }
  return lut;
}

const CHANGE_STEPS = [0.02, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1, 1.5, 2, 3];

/* Symmetric ± range for the change map, rounded up to a readable step. */
export function niceChangeDomain(x: number) {
  for (const s of CHANGE_STEPS) if (x <= s) return s;
  return CHANGE_STEPS[CHANGE_STEPS.length - 1];
}

export interface Scale {
  mode: ScaleMode;
  max: number;
  floor: number;
  /** position on the ramp, 0..1, or −1 when the value is below the visible floor */
  t(v: number): number;
  valueAt(t: number): number;
}

export function makeScale(mode: ScaleMode, max: number, values?: Float32Array): Scale {
  const top = max > 0 ? max : 1;
  if (mode === 'linear') {
    const floor = top * 0.002;
    return { mode, max: top, floor, t: v => (v <= floor ? -1 : Math.min(1, v / top)), valueAt: t => t * top };
  }
  if (mode === 'quantile' && values) {
    const floor = top * 1e-4;
    const stride = Math.max(1, Math.floor(values.length / 120000));
    const sample: number[] = [];
    for (let i = 0; i < values.length; i += stride) if (values[i] > floor) sample.push(values[i]);
    sample.sort((a, b) => a - b);
    if (sample.length > 1) {
      const breaks = new Float32Array(256);
      for (let k = 0; k < 256; k++) breaks[k] = sample[Math.floor(k / 255 * (sample.length - 1))];
      return {
        mode, max: top, floor,
        t: v => {
          if (v <= floor) return -1;
          let lo = 0, hi = 255;
          while (lo < hi) { const mid = (lo + hi) >> 1; if (breaks[mid] < v) lo = mid + 1; else hi = mid; }
          return lo / 255;
        },
        valueAt: t => breaks[Math.round(Math.max(0, Math.min(1, t)) * 255)]
      };
    }
  }
  const floor = top / Math.pow(10, LOG_DECADES);
  return {
    mode: mode === 'quantile' ? 'quantile' : 'log', max: top, floor,
    t: v => (v <= floor ? -1 : Math.min(1, Math.log10(v / floor) / LOG_DECADES)),
    valueAt: t => floor * Math.pow(10, t * LOG_DECADES)
  };
}
