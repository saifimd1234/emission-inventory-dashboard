/* One colour ramp for "how polluted": dark green (clean) through yellow-green,
   amber and red to maroon (worst). Shared by the India map and the junction
   points on the QGIS map so the two read the same. */
export const POLLUTION_STOPS: [number, string][] = [
  [0, '#0b6b34'], [0.25, '#6fae2c'], [0.5, '#f2c200'], [0.75, '#e0452b'], [1, '#7a0f1a']
];

const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

/* t in 0..1 → '#rrggbb'. */
export function pollutionColor(t: number): string {
  const x = Math.max(0, Math.min(1, t));
  for (let i = 1; i < POLLUTION_STOPS.length; i++) {
    const [t1, c1] = POLLUTION_STOPS[i];
    if (x <= t1) {
      const [t0, c0] = POLLUTION_STOPS[i - 1];
      const f = (x - t0) / (t1 - t0), a = rgb(c0), b = rgb(c1);
      return '#' + a.map((v, k) => Math.round(v + (b[k] - v) * f).toString(16).padStart(2, '0')).join('');
    }
  }
  return POLLUTION_STOPS[POLLUTION_STOPS.length - 1][1];
}

export const pollutionGradient = () =>
  'linear-gradient(90deg,' + POLLUTION_STOPS.map(([t, c]) => `${c} ${t * 100}%`).join(',') + ')'; // taste-skill-ignore
