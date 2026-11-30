/* City emission grid engine. Pure computation, runs inside a Web Worker.

   1  Road line source   E_r(cell) = Σ_roads Σ_c ℓ(road ∩ cell) · V_road · s_c · EF_c · J · h
   2  Junction source    E_j = Σ_c V_j · s_j,c · EF_c · L_q · CF_p · k · h   (spread over σ_q)
   3  Spread             C = λ·E + (1 − λ)·[(1 − β)·(E ⊛ G_σ) + β·P_wind(E ⊛ G_σ)]

   ℓ in km, V in veh/hr, EF in g/km, so every cell carries g/hr. The
   Gaussian kernel is normalised, so the spread moves mass without making
   any: a junction cell stays the darkest, a road stays darker than the
   blocks beside it, and the load fades with distance from both.

   With the control levers on, the same model is run twice — once with the
   scenario fleet, once with the no-lever baseline — and colours are held
   to the baseline so a lever visibly darkens or lightens the map. */
import type { ClassKey, SpeciesKey } from '../data/emissionData';
import {
  CLASS_KEYS, DISPERSION_MULT, HEAVY_BASE, JUNCTION, JUNCTION_BASE_SPLIT, LINK_FACTOR,
  MAX_CELLS_PER_SIDE, ROAD_CLASSES, ROAD_SPLIT, STOP_GO, WIND_TAIL_M_PER_MS
} from './params';
import { gridBounds, gridGeom, toLatLng, toXY, type GridGeom } from './projection';
import { buildDivergingLut, buildLut, makeScale, niceChangeDomain, type ScaleMode } from './colorScale';

/* ways: [code, flat lat/lng × 1e5, name, OSM ref when present] */
export interface RoadsFile { ways: [number, number[], string, string?][] }
export interface JunctionSpec { id: string; name: string; lat: number; lng: number; veh: number; heavy: number; corridor?: boolean }
export interface Junction extends JunctionSpec {
  x: number; y: number; snapM: number; road: string; split: Record<ClassKey, number>;
}

export type Vehicle = 'all' | ClassKey;
export type Layer = 'dispersed' | 'source';
export type Display = 'load' | 'change';
export type Appearance = 'grid' | 'smooth';

export interface ModelParams {
  domainKm: number;
  cellM: number;
  species: SpeciesKey;
  vehicle: Vehicle;
  ef: Record<ClassKey, number>;          /* fleet-weighted g/km for the species */
  classScale: Record<ClassKey, number>;  /* count multiplier per class, from the levers */
  hourFactor: number;
  congestion: number;
  sigmaM: number;
  windSpeed: number;
  windDir: number;                       /* degrees the wind blows from */
  localShare: number;
  layer: Layer;
  roads: boolean;
  junctions: boolean;
}

/* The no-lever fleet, for the comparison run. */
export interface Baseline {
  ef: Record<ClassKey, number>;
  classScale: Record<ClassKey, number>;
}

export interface ViewParams {
  scale: ScaleMode;
  perKm2: boolean;
  lockScale: boolean;
  display: Display;
  appearance: Appearance;
  smoothness: number;                    /* 0..1, smooth appearance only */
}

export interface GridStats {
  totalEmission: number;   /* g/hr emitted inside the domain */
  peak: number; peakRow: number; peakCol: number;
  mean: number;            /* over cells carrying load */
  p95: number;
  top5Share: number;       /* share of the load in the top 5% of loaded cells */
  hotspotCells: number;    /* cells at ≥ 25% of the peak */
  hotspotKm2: number;
  activeCells: number;
  roadCells: number;
}

export interface AreaStats {
  r0: number; c0: number; r1: number; c1: number;
  cells: number; km2: number;
  emitted: number;         /* g/hr emitted inside the box */
  load: number;            /* g/hr of (dispersed) load summed over the box */
  peak: number; peakRow: number; peakCol: number;   /* per cell, g/hr */
  gridEmitted: number;     /* g/hr emitted in the whole grid */
  junctions: string[];     /* ids of tracked junctions inside the box */
  base: { emitted: number; load: number; peak: number } | null;
}

export interface JunctionPaint {
  id: string; row: number; col: number;
  value: number; base: number | null; change: number | null;
  term: number; share: number; t: number; color: string; ink: string;
  load: number;   /* g/hr in the junction's cell, whatever unit the map shows */
}

export interface ComputeResult {
  type: 'result';
  reqId: number;
  geom: GridGeom;
  bounds: [[number, number], [number, number]];
  px: number;                            /* raster side in pixels */
  smooth: boolean;
  display: Display;
  hasBase: boolean;
  changeDomain: number;
  values: Float32Array;                  /* displayed load per cell (smoothed in smooth mode) */
  baseValues: Float32Array | null;       /* baseline, change display only */
  rgba: Uint8ClampedArray;
  stats: GridStats;
  baseStats: GridStats | null;
  legend: { t: number; v: number }[];
  scaleMode: ScaleMode;
  junctions: JunctionPaint[];
  ms: number;
}

const decode = (code: number) => {
  const oneway = code >= 100;
  const rest = code % 100;
  return { oneway, link: rest >= 10, rc: rest % 10 };
};

function junctionSplit(heavy: number): Record<ClassKey, number> {
  const k = Math.max(0.3, heavy / HEAVY_BASE);
  const s = { ...JUNCTION_BASE_SPLIT };
  s.bus *= k; s.hcv *= k; s.lcv *= Math.sqrt(k);
  const heavySum = s.bus + s.hcv + s.lcv;
  const lightBase = JUNCTION_BASE_SPLIT['2w'] + JUNCTION_BASE_SPLIT.car + JUNCTION_BASE_SPLIT['3w'];
  const lightScale = (1 - heavySum) / lightBase;
  s['2w'] *= lightScale; s.car *= lightScale; s['3w'] *= lightScale;
  return s;
}

const toHex = (lut: Uint8ClampedArray, i: number) =>
  '#' + ((1 << 24) + (lut[i] << 16) + (lut[i + 1] << 8) + lut[i + 2]).toString(16).slice(1);

interface Geometry extends GridGeom { len: Float32Array[]; roadCells: number }
interface Run { key: string; raw: Float32Array; src: Float32Array; juncTerm: Float64Array }

export class GridEngine {
  private vx: Float64Array;
  private vy: Float64Array;
  private wayStart: Uint32Array;
  private wayCount: Uint32Array;
  private wayCode: Uint16Array;
  private wayName: string[];
  private segJ: Float32Array;
  readonly junctions: Junction[];
  private lut = buildLut();
  private divLut = buildDivergingLut();

  private geo: Geometry | null = null;
  private geoKey = '';
  private runs: { scen: Run | null; base: Run | null } = { scen: null, base: null };
  private hasBase = false;
  private lastModel: ModelParams | null = null;

  constructor(roads: RoadsFile, specs: JunctionSpec[]) {
    const ways = roads.ways;
    let nv = 0;
    for (const w of ways) nv += w[1].length / 2;
    this.vx = new Float64Array(nv); this.vy = new Float64Array(nv);
    this.wayStart = new Uint32Array(ways.length); this.wayCount = new Uint32Array(ways.length);
    this.wayCode = new Uint16Array(ways.length); this.wayName = [];
    let k = 0;
    ways.forEach((w, wi) => {
      this.wayStart[wi] = k; this.wayCount[wi] = w[1].length / 2; this.wayCode[wi] = w[0]; this.wayName.push(w[2]);
      for (let i = 0; i < w[1].length; i += 2) {
        const [x, y] = toXY(w[1][i] / 1e5, w[1][i + 1] / 1e5);
        this.vx[k] = x; this.vy[k] = y; k++;
      }
    });
    this.junctions = specs.map(s => this.snap(s));
    this.segJ = this.junctionInfluence();
  }

  /* Move each junction onto the nearest arterial (≤ 250 m), else any mapped road (≤ 400 m). */
  private snap(s: JunctionSpec): Junction {
    const [px, py] = toXY(s.lat, s.lng);
    let bestHi = { d: Infinity, x: px, y: py, name: '' }, bestAny = { d: Infinity, x: px, y: py, name: '' };
    for (let w = 0; w < this.wayCode.length; w++) {
      const { rc } = decode(this.wayCode[w]);
      const a = this.wayStart[w], cnt = this.wayCount[w];
      for (let i = a; i < a + cnt - 1; i++) {
        const x0 = this.vx[i], y0 = this.vy[i], dx = this.vx[i + 1] - x0, dy = this.vy[i + 1] - y0;
        if (Math.abs(x0 - px) > 2000 || Math.abs(y0 - py) > 2000) continue;
        const l2 = dx * dx + dy * dy || 1e-9;
        const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / l2));
        const qx = x0 + t * dx, qy = y0 + t * dy, d = Math.hypot(qx - px, qy - py);
        if (d < bestAny.d) bestAny = { d, x: qx, y: qy, name: this.wayName[w] };
        if (rc <= 2 && d < bestHi.d) bestHi = { d, x: qx, y: qy, name: this.wayName[w] };
      }
    }
    const pick = bestHi.d <= 250 ? bestHi : bestAny.d <= 400 ? bestAny : { d: 0, x: px, y: py, name: '' };
    const [lat, lng] = toLatLng(pick.x, pick.y);
    return { ...s, lat, lng, x: pick.x, y: pick.y, snapM: pick.d, road: pick.name, split: junctionSplit(s.heavy) };
  }

  /* J = 1 + g · Σ_j (V_j / V_ref) · exp(−d² / 2R²), per segment midpoint. */
  private junctionInfluence() {
    const J = new Float32Array(this.vx.length).fill(1);
    const R = JUNCTION.influenceRadiusM, cut = 3 * R, twoR2 = 2 * R * R;
    for (let w = 0; w < this.wayCode.length; w++) {
      const a = this.wayStart[w], cnt = this.wayCount[w];
      for (let i = a; i < a + cnt - 1; i++) {
        const mx = (this.vx[i] + this.vx[i + 1]) / 2, my = (this.vy[i] + this.vy[i + 1]) / 2;
        let add = 0;
        for (const j of this.junctions) {
          const dx = mx - j.x, dy = my - j.y;
          if (Math.abs(dx) > cut || Math.abs(dy) > cut) continue;
          add += (j.veh / JUNCTION.refVeh) * Math.exp(-(dx * dx + dy * dy) / twoR2);
        }
        J[i] = 1 + JUNCTION.influenceGain * add;
      }
    }
    return J;
  }

  /* Rasterise the network: weighted road-km per cell, one grid per road class. */
  private buildGeometry(domainKm: number, cellM: number): Geometry {
    const g = gridGeom(domainKm, cellM, MAX_CELLS_PER_SIDE);
    const { n, cell, xmin, ymax } = g;
    const len = ROAD_CLASSES.map(() => new Float32Array(n * n));
    const h = Math.min(cell / 3, 30);
    const xmax = xmin + n * cell, ymin = ymax - n * cell;
    for (let w = 0; w < this.wayCode.length; w++) {
      const { oneway, link, rc } = decode(this.wayCode[w]);
      const mult = (link ? LINK_FACTOR : 1) * (oneway ? 0.5 : 1);
      const grid = len[rc];
      const a = this.wayStart[w], cnt = this.wayCount[w];
      for (let i = a; i < a + cnt - 1; i++) {
        const x0 = this.vx[i], y0 = this.vy[i], x1 = this.vx[i + 1], y1 = this.vy[i + 1];
        if ((x0 < xmin && x1 < xmin) || (x0 > xmax && x1 > xmax) || (y0 < ymin && y1 < ymin) || (y0 > ymax && y1 > ymax)) continue;
        const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
        if (L === 0) continue;
        const steps = Math.ceil(L / h);
        const dl = (L / steps / 1000) * mult * this.segJ[i];
        for (let s = 0; s < steps; s++) {
          const t = (s + 0.5) / steps;
          const col = Math.floor((x0 + t * dx - xmin) / cell), row = Math.floor((ymax - (y0 + t * dy)) / cell);
          if (row >= 0 && row < n && col >= 0 && col < n) grid[row * n + col] += dl;
        }
      }
    }
    let roadCells = 0;
    for (let i = 0; i < n * n; i++) {
      for (let r = 0; r < len.length; r++) if (len[r][i] > 0) { roadCells++; break; }
    }
    return { ...g, len, roadCells };
  }

  private classWeight(p: ModelParams, c: ClassKey) {
    return p.vehicle === 'all' || p.vehicle === c ? p.ef[c] * p.classScale[c] : 0;
  }

  /* Steps 1–3 for one geometry. Returns the load grid and the source grid, g/hr per cell. */
  private run(geo: Geometry, p: ModelParams, juncTerm?: Float64Array) {
    const { n, cell, xmin, ymax } = geo, N = n * n;
    const src = new Float32Array(N);

    if (p.roads) {
      ROAD_CLASSES.forEach((rcDef, rc) => {
        let w = 0;
        CLASS_KEYS.forEach(c => { w += ROAD_SPLIT[rc][c] * this.classWeight(p, c); });
        w *= rcDef.volume * p.hourFactor;
        if (w === 0) return;
        const g = geo.len[rc];
        for (let i = 0; i < N; i++) if (g[i] !== 0) src[i] += g[i] * w;
      });
    }

    if (p.junctions) {
      const sq = JUNCTION.splatSigmaM / cell, rad = Math.ceil(3 * sq), twoS2 = 2 * sq * sq;
      this.junctions.forEach((j, ji) => {
        let e = 0;
        CLASS_KEYS.forEach(c => { e += j.split[c] * this.classWeight(p, c); });
        e *= j.veh * JUNCTION.queueKm * STOP_GO[p.species] * p.congestion * p.hourFactor;
        if (juncTerm) juncTerm[ji] = e;
        const fc = (j.x - xmin) / cell, fr = (ymax - j.y) / cell;
        const col = Math.floor(fc), row = Math.floor(fr);
        if (row < 0 || row >= n || col < 0 || col >= n) { if (juncTerm) juncTerm[ji] = 0; return; }
        if (rad < 1 || sq < 0.35) { src[row * n + col] += e; return; }
        let wsum = 0;
        const ws: number[] = [];
        for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
          const ddx = col + dc + 0.5 - fc, ddy = row + dr + 0.5 - fr;
          const wv = Math.exp(-(ddx * ddx + ddy * ddy) / twoS2);
          ws.push(wv); wsum += wv;
        }
        let k = 0;
        for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
          const rr = row + dr, cc = col + dc, wv = ws[k++];
          if (rr >= 0 && rr < n && cc >= 0 && cc < n) src[rr * n + cc] += e * wv / wsum;
        }
      });
    } else if (juncTerm) juncTerm.fill(0);

    if (p.layer === 'source') return { raw: src, src };

    const sigmaG = (p.sigmaM * DISPERSION_MULT[p.species]) / cell;
    const spread = blur(src, n, sigmaG);
    if (p.windSpeed > 0) {
      const plume = advect(spread, n, cell, p.windDir, p.windSpeed);
      const beta = p.windSpeed / (p.windSpeed + 3);
      for (let i = 0; i < N; i++) spread[i] = (1 - beta) * spread[i] + beta * plume[i];
    }
    const lam = p.localShare;
    const raw = new Float32Array(N);
    for (let i = 0; i < N; i++) raw[i] = lam * src[i] + (1 - lam) * spread[i];
    return { raw, src };
  }

  /* One cached run per slot, so dragging a lever re-runs the scenario only. */
  private cachedRun(slot: 'scen' | 'base', p: ModelParams): Run {
    const key = this.geoKey + '#' + JSON.stringify(p);
    const c = this.runs[slot];
    if (c && c.key === key) return c;
    const juncTerm = new Float64Array(this.junctions.length);
    const out = this.run(this.geo!, p, juncTerm);
    const r: Run = { key, raw: out.raw, src: out.src, juncTerm };
    this.runs[slot] = r;
    return r;
  }

  compute(reqId: number, p: ModelParams, baseline: Baseline | null, view: ViewParams): ComputeResult {
    const t0 = performance.now();
    const gKey = p.domainKm + '|' + p.cellM;
    if (!this.geo || gKey !== this.geoKey) {
      this.geo = this.buildGeometry(p.domainKm, p.cellM);
      this.geoKey = gKey;
    }
    const geo = this.geo, n = geo.n, N = n * n;

    const scen = this.cachedRun('scen', p);
    const baseP: ModelParams | null = baseline ? { ...p, ef: baseline.ef, classScale: baseline.classScale } : null;
    const hasBase = !!baseP && JSON.stringify(baseP) !== JSON.stringify(p);
    const base = hasBase ? this.cachedRun('base', baseP!) : scen;
    this.lastModel = p;
    this.hasBase = hasBase;

    /* Units, statistics (always on the unsmoothed cells), then the displayed field. */
    const area = (geo.cell / 1000) ** 2;
    const perUnit = (a: Float32Array) => (view.perKm2 ? a.map(x => x / area) : a.slice());
    const scenVals = perUnit(scen.raw);
    const baseVals = hasBase ? perUnit(base.raw) : scenVals;
    const stats = gridStats(scenVals, scen.src, geo);
    const baseStats = hasBase ? gridStats(baseVals, base.src, geo) : null;

    const smooth = view.appearance === 'smooth';
    const sig = smooth ? view.smoothness * 3 : 0;
    const dispScen = sig >= 0.3 ? blur(scenVals, n, sig) : scenVals;
    const dispBase = hasBase ? (sig >= 0.3 ? blur(baseVals, n, sig) : baseVals) : dispScen;

    let basePeak = 0;
    for (let i = 0; i < N; i++) if (dispBase[i] > basePeak) basePeak = dispBase[i];
    const scaleMax = view.lockScale && p.hourFactor > 0 ? basePeak / p.hourFactor : basePeak;
    const scale = makeScale(view.scale, scaleMax, dispBase);

    const change = view.display === 'change';
    const floor = basePeak * 1e-3;
    let D = 0.05;
    if (change && hasBase) {
      const stride = Math.max(1, Math.floor(N / 100000));
      const abs: number[] = [];
      for (let i = 0; i < N; i += stride) if (dispBase[i] > floor) abs.push(Math.abs(dispScen[i] / dispBase[i] - 1));
      abs.sort((a, b) => a - b);
      if (abs.length) D = niceChangeDomain(abs[Math.floor(0.98 * (abs.length - 1))]);
    }

    /* Raster: one pixel per cell for the grid look; bilinear upsampling of
       the values (not the colours) for the smooth look. */
    const k = smooth ? Math.max(1, Math.min(16, Math.ceil(1600 / n), Math.floor(2400 / n))) : 1;
    const m = n * k;
    const rgba = new Uint8ClampedArray(m * m * 4);
    const lut = this.lut, dlut = this.divLut;
    const paint = (o: number, vs: number, vb: number) => {
      let li: number, table: Uint8ClampedArray;
      if (change) {
        if (vb <= floor) return;
        const c = Math.max(-1, Math.min(1, (vs / vb - 1) / D));
        li = Math.round((c + 1) * 127.5) * 4; table = dlut;
      } else {
        const t = scale.t(vs);
        if (t < 0) return;
        li = Math.round(t * 255) * 4; table = lut;
      }
      rgba[o] = table[li]; rgba[o + 1] = table[li + 1]; rgba[o + 2] = table[li + 2]; rgba[o + 3] = table[li + 3];
    };
    if (k === 1) {
      for (let i = 0; i < N; i++) paint(i * 4, dispScen[i], dispBase[i]);
    } else {
      const i0 = new Int32Array(m), i1 = new Int32Array(m), fr = new Float32Array(m);
      for (let q = 0; q < m; q++) {
        const u = (q + 0.5) / k - 0.5, a = Math.floor(u);
        fr[q] = u - a;
        i0[q] = Math.max(0, Math.min(n - 1, a));
        i1[q] = Math.max(0, Math.min(n - 1, a + 1));
      }
      for (let oy = 0; oy < m; oy++) {
        const r0 = i0[oy] * n, r1 = i1[oy] * n, fy = fr[oy], gy = 1 - fy;
        for (let ox = 0; ox < m; ox++) {
          const c0 = i0[ox], c1 = i1[ox], fx = fr[ox], gx = 1 - fx;
          const vs = (dispScen[r0 + c0] * gx + dispScen[r0 + c1] * fx) * gy + (dispScen[r1 + c0] * gx + dispScen[r1 + c1] * fx) * fy;
          const vb = change ? (dispBase[r0 + c0] * gx + dispBase[r0 + c1] * fx) * gy + (dispBase[r1 + c0] * gx + dispBase[r1 + c1] * fx) * fy : 0;
          paint((oy * m + ox) * 4, vs, vb);
        }
      }
    }

    let total = 0;
    for (let i = 0; i < N; i++) total += scen.src[i];
    const junctions: JunctionPaint[] = this.junctions.map((j, ji) => {
      const col = Math.floor((j.x - geo.xmin) / geo.cell), row = Math.floor((geo.ymax - j.y) / geo.cell);
      const inside = row >= 0 && row < n && col >= 0 && col < n;
      const idx = row * n + col;
      const value = inside ? scenVals[idx] : 0;
      const bv = inside && hasBase ? baseVals[idx] : null;
      let t = -1, color = '#b7b7ba', ink = '#1d1f20';
      if (inside) {
        if (change) {
          if (dispBase[idx] > floor) {
            const c = Math.max(-1, Math.min(1, (dispScen[idx] / dispBase[idx] - 1) / D));
            t = (c + 1) / 2;
            color = toHex(dlut, Math.round(t * 255) * 4);
            ink = Math.abs(c) > 0.55 ? '#fff' : '#1d1f20';
          }
        } else {
          t = scale.t(dispScen[idx]);
          if (t >= 0) { color = toHex(lut, Math.round(t * 255) * 4); ink = t > 0.52 ? '#fff' : '#1d1f20'; }
        }
      }
      return {
        id: j.id, row: inside ? row : -1, col: inside ? col : -1, value, base: bv,
        change: bv != null && bv > 0 ? value / bv - 1 : null,
        term: scen.juncTerm[ji], share: total ? scen.juncTerm[ji] / total : 0, t, color, ink,
        load: inside ? scen.raw[idx] : 0
      };
    });

    return {
      type: 'result', reqId, geom: { n, cell: geo.cell, xmin: geo.xmin, ymax: geo.ymax },
      bounds: gridBounds(geo), px: m, smooth, display: view.display, hasBase, changeDomain: D,
      values: dispScen,
      baseValues: change && hasBase ? dispBase : null,
      rgba, stats, baseStats,
      legend: change
        ? [-1, -0.5, 0, 0.5, 1].map(c => ({ t: (c + 1) / 2, v: c * D }))
        : [0, 0.25, 0.5, 0.75, 1].map(t => ({ t, v: scale.valueAt(t) })),
      scaleMode: scale.mode, junctions, ms: Math.round(performance.now() - t0)
    };
  }

  /* Totals over a drawn box of cells [r0, c0, r1, c1], from the last run. All
     values are per cell (g/hr); the page converts to per km² if it shows that. */
  areaStats(r0: number, c0: number, r1: number, c1: number): AreaStats | null {
    const geo = this.geo, scen = this.runs.scen;
    if (!geo || !scen) return null;
    const n = geo.n, cl = (i: number) => Math.max(0, Math.min(n - 1, i));
    r0 = cl(r0); c0 = cl(c0); r1 = cl(r1); c1 = cl(c1);
    const base = this.hasBase ? this.runs.base : null;
    let emitted = 0, load = 0, peak = 0, peakRow = r0, peakCol = c0, bEmit = 0, bLoad = 0, bPeak = 0, gridEmitted = 0;
    for (let i = 0; i < n * n; i++) gridEmitted += scen.src[i];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const i = r * n + c;
      emitted += scen.src[i]; load += scen.raw[i];
      if (scen.raw[i] > peak) { peak = scen.raw[i]; peakRow = r; peakCol = c; }
      if (base) { bEmit += base.src[i]; bLoad += base.raw[i]; if (base.raw[i] > bPeak) bPeak = base.raw[i]; }
    }
    const junctions = this.junctions.filter(j => {
      const col = Math.floor((j.x - geo.xmin) / geo.cell), row = Math.floor((geo.ymax - j.y) / geo.cell);
      return row >= r0 && row <= r1 && col >= c0 && col <= c1;
    }).map(j => j.id);
    const cells = (r1 - r0 + 1) * (c1 - c0 + 1);
    return {
      r0, c0, r1, c1, cells, km2: cells * (geo.cell / 1000) ** 2, emitted, load, peak, peakRow, peakCol,
      gridEmitted, junctions, base: base ? { emitted: bEmit, load: bLoad, peak: bPeak } : null
    };
  }

  /* Where one cell's load comes from, by vehicle class, road class and junction.
     Kernel-weighted over the neighbourhood; the wind tail is left out. */
  inspect(row: number, col: number) {
    const geo = this.geo, p = this.lastModel, scen = this.runs.scen;
    if (!geo || !p || !scen) return null;
    const { n, cell } = geo;
    const byClassRoad = {} as Record<ClassKey, number>, byClassJunction = {} as Record<ClassKey, number>;
    CLASS_KEYS.forEach(c => { byClassRoad[c] = 0; byClassJunction[c] = 0; });
    const byRoadClass = ROAD_CLASSES.map(() => 0);
    const dispersed = p.layer === 'dispersed';
    const sigmaG = (p.sigmaM * DISPERSION_MULT[p.species]) / cell;
    const rad = dispersed ? Math.min(90, Math.ceil(3 * Math.max(sigmaG, 0.01))) : 0;
    const twoS2 = 2 * Math.max(sigmaG, 1e-6) ** 2;
    let wsum = 0;
    for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) wsum += Math.exp(-(dr * dr + dc * dc) / twoS2);
    const weight = (dr: number, dc: number) => {
      if (!dispersed) return dr === 0 && dc === 0 ? 1 : 0;
      const g = sigmaG < 0.3 ? (dr === 0 && dc === 0 ? 1 : 0) : Math.exp(-(dr * dr + dc * dc) / twoS2) / wsum;
      return p.localShare * (dr === 0 && dc === 0 ? 1 : 0) + (1 - p.localShare) * g;
    };

    if (p.roads) {
      for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
        const rr = row + dr, cc = col + dc;
        if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
        const wgt = weight(dr, dc);
        if (wgt < 1e-9) continue;
        const idx = rr * n + cc;
        ROAD_CLASSES.forEach((rcDef, rc) => {
          const l = geo.len[rc][idx];
          if (!l) return;
          CLASS_KEYS.forEach(c => {
            const e = wgt * l * rcDef.volume * ROAD_SPLIT[rc][c] * p.ef[c] * p.classScale[c] * p.hourFactor;
            byClassRoad[c] += e; byRoadClass[rc] += p.vehicle === 'all' || p.vehicle === c ? e : 0;
          });
        });
      }
    }
    const nearby: { id: string; name: string; distM: number; contrib: number }[] = [];
    const cx = geo.xmin + (col + 0.5) * cell, cy = geo.ymax - (row + 0.5) * cell;
    this.junctions.forEach(j => {
      const jc = Math.floor((j.x - geo.xmin) / cell), jr = Math.floor((geo.ymax - j.y) / cell);
      const distM = Math.hypot(j.x - cx, j.y - cy);
      const wgt = Math.abs(jr - row) <= rad && Math.abs(jc - col) <= rad ? weight(jr - row, jc - col) : 0;
      let contrib = 0;
      if (p.junctions && wgt > 0) {
        CLASS_KEYS.forEach(c => {
          const e = wgt * j.veh * j.split[c] * p.ef[c] * p.classScale[c] * JUNCTION.queueKm * STOP_GO[p.species] * p.congestion * p.hourFactor;
          byClassJunction[c] += e;
          if (p.vehicle === 'all' || p.vehicle === c) contrib += e;
        });
      }
      if (distM < 3000 || contrib > 0) nearby.push({ id: j.id, name: j.name, distM, contrib });
    });
    nearby.sort((a, b) => a.distM - b.distM);
    const [lat, lng] = toLatLng(cx, cy);
    const idx = row * n + col;
    return {
      row, col, lat, lng, byClassRoad, byClassJunction, byRoadClass,
      roadKm: ROAD_CLASSES.reduce((s, _, rc) => s + geo.len[rc][idx], 0),
      nearby: nearby.slice(0, 4),
      source: scen.src[idx],
      raw: scen.raw[idx],
      baseRaw: this.hasBase && this.runs.base ? this.runs.base.raw[idx] : null
    };
  }

  /* The same model on a ladder of cell sizes, to show how resolution moves the picture. */
  compare(p: ModelParams, sizes: number[]) {
    return sizes.map(cellM => {
      const t0 = performance.now();
      const geo = this.buildGeometry(p.domainKm, cellM);
      const { raw, src } = this.run(geo, { ...p, cellM });
      const area = (geo.cell / 1000) ** 2;
      const st = gridStats(raw, src, geo);
      return {
        cellM, n: geo.n, cells: geo.n * geo.n,
        peak: st.peak, peakDensity: st.peak / area, meanDensity: st.mean / area,
        top5Share: st.top5Share, hotspotKm2: st.hotspotKm2, roadCells: st.roadCells,
        ms: Math.round(performance.now() - t0)
      };
    });
  }
}

export type InspectResult = NonNullable<ReturnType<GridEngine['inspect']>>;
export type CompareRow = ReturnType<GridEngine['compare']>[number];

/* ── kernels ─────────────────────────────────────────────────────────── */

/* Gaussian blur: exact separable kernel for short lengths, three box
   passes (Kovesi) beyond that. Zero padding — load leaves the domain. */
export function blur(src: Float32Array, n: number, sigma: number): Float32Array {
  if (sigma < 0.3) return src.slice();
  const r = Math.ceil(3 * sigma);
  if (r <= 12) {
    const w = new Float32Array(2 * r + 1);
    let s = 0;
    for (let k = -r; k <= r; k++) { w[k + r] = Math.exp(-(k * k) / (2 * sigma * sigma)); s += w[k + r]; }
    for (let k = 0; k < w.length; k++) w[k] /= s;
    const tmp = new Float32Array(n * n), out = new Float32Array(n * n);
    for (let row = 0; row < n; row++) {
      const o = row * n;
      for (let c = 0; c < n; c++) {
        const v = src[o + c];
        if (v === 0) continue;
        const a = Math.max(0, c - r), b = Math.min(n - 1, c + r);
        for (let cc = a; cc <= b; cc++) tmp[o + cc] += v * w[cc - c + r];
      }
    }
    for (let c = 0; c < n; c++) {
      for (let row = 0; row < n; row++) {
        const v = tmp[row * n + c];
        if (v === 0) continue;
        const a = Math.max(0, row - r), b = Math.min(n - 1, row + r);
        for (let rr = a; rr <= b; rr++) out[rr * n + c] += v * w[rr - row + r];
      }
    }
    return out;
  }
  const boxes = boxesForGauss(sigma, 3);
  const a = src.slice(), b = new Float32Array(n * n);
  for (const size of boxes) {
    const br = (size - 1) >> 1;
    boxH(a, b, n, br);
    boxV(b, a, n, br);
  }
  return a;
}

function boxesForGauss(sigma: number, count: number) {
  const wIdeal = Math.sqrt((12 * sigma * sigma / count) + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - count * wl * wl - 4 * count * wl - 3 * count) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  return Array.from({ length: count }, (_, i) => (i < m ? wl : wu));
}

function boxH(src: Float32Array, dst: Float32Array, n: number, r: number) {
  const inv = 1 / (2 * r + 1);
  for (let row = 0; row < n; row++) {
    const o = row * n;
    let acc = 0;
    for (let k = 0; k <= r && k < n; k++) acc += src[o + k];
    for (let c = 0; c < n; c++) {
      dst[o + c] = acc * inv;
      if (c + r + 1 < n) acc += src[o + c + r + 1];
      if (c - r >= 0) acc -= src[o + c - r];
    }
  }
}

function boxV(src: Float32Array, dst: Float32Array, n: number, r: number) {
  const inv = 1 / (2 * r + 1);
  for (let c = 0; c < n; c++) {
    let acc = 0;
    for (let k = 0; k <= r && k < n; k++) acc += src[k * n + c];
    for (let row = 0; row < n; row++) {
      dst[row * n + c] = acc * inv;
      if (row + r + 1 < n) acc += src[(row + r + 1) * n + c];
      if (row - r >= 0) acc -= src[(row - r) * n + c];
    }
  }
}

/* Downwind transport as a first-order recursive filter:
     P(x) = (1 − α)·G(x) + α·P(x − Δ·û),  α = exp(−Δ / L_w),  L_w = 150 m · u
   Cells are swept from upwind to downwind so P(x − Δ·û) is always known;
   Δ is chosen so the upwind point sits on the previous row or column and
   is read by linear interpolation between two cells. */
export function advect(g: Float32Array, n: number, cell: number, windFromDeg: number, u: number): Float32Array {
  const th = (windFromDeg + 180) * Math.PI / 180;
  const dc = Math.sin(th), dr = -Math.cos(th);
  const Lw = WIND_TAIL_M_PER_MS * u;
  const out = new Float32Array(n * n);
  if (Math.abs(dc) >= Math.abs(dr)) {
    const s = 1 / Math.abs(dc), alpha = Math.exp(-(s * cell) / Lw);
    const sx = Math.sign(dc), sy = Math.sign(dr), fr = Math.abs(dr * s);
    for (let ci = 0; ci < n; ci++) {
      const c = sx > 0 ? ci : n - 1 - ci, cu = c - sx;
      for (let r = 0; r < n; r++) {
        let up = 0;
        if (cu >= 0 && cu < n) {
          const a = out[r * n + cu], rr = r - sy;
          const b = rr >= 0 && rr < n ? out[rr * n + cu] : 0;
          up = a * (1 - fr) + b * fr;
        }
        const i = r * n + c;
        out[i] = (1 - alpha) * g[i] + alpha * up;
      }
    }
  } else {
    const s = 1 / Math.abs(dr), alpha = Math.exp(-(s * cell) / Lw);
    const sy = Math.sign(dr), sx = Math.sign(dc), fc = Math.abs(dc * s);
    for (let ri = 0; ri < n; ri++) {
      const r = sy > 0 ? ri : n - 1 - ri, ru = r - sy;
      for (let c = 0; c < n; c++) {
        let up = 0;
        if (ru >= 0 && ru < n) {
          const a = out[ru * n + c], cc = c - sx;
          const b = cc >= 0 && cc < n ? out[ru * n + cc] : 0;
          up = a * (1 - fc) + b * fc;
        }
        const i = r * n + c;
        out[i] = (1 - alpha) * g[i] + alpha * up;
      }
    }
  }
  return out;
}

/* ── statistics ─────────────────────────────────────────────────────── */

function gridStats(values: Float32Array, src: Float32Array, geo: Geometry): GridStats {
  const N = values.length;
  let peak = 0, arg = 0, total = 0, sum = 0;
  for (let i = 0; i < N; i++) {
    const v = values[i];
    if (v > peak) { peak = v; arg = i; }
    total += src[i];
  }
  const floor = peak * 1e-3;
  const NB = 2048, lo = Math.log10(Math.max(floor, 1e-12)), span = 3;
  const cnt = new Float64Array(NB), bsum = new Float64Array(NB);
  let active = 0, hot = 0;
  const hotCut = peak * 0.25;
  for (let i = 0; i < N; i++) {
    const v = values[i];
    if (v <= floor) continue;
    active++; sum += v;
    if (v >= hotCut) hot++;
    const b = Math.min(NB - 1, Math.max(0, Math.floor((Math.log10(v) - lo) / span * NB)));
    cnt[b]++; bsum[b] += v;
  }
  let p95 = 0, top5Share = 0;
  if (active) {
    const target = active * 0.05;
    let c = 0, s = 0;
    for (let b = NB - 1; b >= 0; b--) {
      if (c + cnt[b] >= target) {
        const frac = cnt[b] ? (target - c) / cnt[b] : 0;
        s += bsum[b] * frac;
        p95 = Math.pow(10, lo + (b / NB) * span);
        break;
      }
      c += cnt[b]; s += bsum[b];
    }
    top5Share = sum ? s / sum : 0;
  }
  const area = (geo.cell / 1000) ** 2;
  return {
    totalEmission: total, peak, peakRow: Math.floor(arg / geo.n), peakCol: arg % geo.n,
    mean: active ? sum / active : 0, p95, top5Share,
    hotspotCells: hot, hotspotKm2: hot * area, activeCells: active, roadCells: geo.roadCells
  };
}
