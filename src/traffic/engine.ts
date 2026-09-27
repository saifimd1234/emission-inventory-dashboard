/* Traffic grid engine. Pure computation, runs inside a Web Worker.

   TomTom flow tiles → road segments in the grid's metric CRS → per-cell sums
   by road class (primary / secondary / tertiary) → vehicles, speed and
   emission per cell.

   1  Flow      q = C · φ(r)   veh/hr per direction, in PCU
                φ = 4r(1 − r)                  r ≤ ½  (congested branch, Greenshields)
                φ = f + (1 − f) · 4r(1 − r)    r > ½  (free branch, floor f at free flow)
                r = current / free-flow speed from TomTom, C = lanes × capacity per lane.
                Or, in the counts mode, q = V_road-class · h, as on the QGIS map.
   2  Activity  VKT_c = Σ q · ℓ / PCU̅ · s_c · k_c          veh-km/hr per class
   3  Emission  E = Σ_c VKT_c · EF_c                      fixed factor — the total
                E = Σ_c VKT_c · EF_c · SCF(v)             speed-based factor
   ℓ is direction-km in the cell (a two-way line counts twice), s_c the class
   split for the road class, k_c the lever scale, v the TomTom speed. */
import type { ClassKey, SpeciesKey } from '../data/emissionData';
import { CLASS_KEYS, ROAD_SPLIT } from '../gis/params';
import { gridBounds, gridGeom, toLatLng, toXY, type GridGeom } from '../gis/projection';
import { buildDivergingLut, buildLut, makeScale, niceChangeDomain } from '../gis/colorScale';
import type { MvtLayer } from './mvt';
import { tileLat, tileLng } from './tomtom';
import {
  CONGESTED_RATIO, GROUPS, MAX_CELLS_PER_SIDE, PCU, RATIO_MIN, ROAD_TYPES, UNKNOWN_ROAD_TYPE, speedFactor
} from './params';

export type Vehicle = 'all' | ClassKey;
export type Metric = 'congestion' | 'speed' | 'vkt' | 'present' | 'emission' | 'uplift';
export type FlowMode = 'speed' | 'counts';
export type EfMode = 'fixed' | 'speed';

export interface TrafficParams {
  domainKm: number;
  cellM: number;
  species: SpeciesKey;
  vehicle: Vehicle;
  ef: Record<ClassKey, number>;          /* fleet-weighted g/km at the reference speed */
  classScale: Record<ClassKey, number>;  /* count multiplier per class, from the levers */
  flowMode: FlowMode;
  floor: number;                         /* share of capacity moving at free flow */
  hourFactor: number;                    /* counts mode only */
  efMode: EfMode;
  metric: Metric;
}

/* Segments from one tile, clipped to the tile square, in local metres. */
export interface TileSegs { xy: number[]; type: number[]; level: number[]; dirs: number[]; closed: number[] }
interface SegStore { n: number; xy: Float64Array; type: Uint8Array; level: Float32Array; dirs: Uint8Array; closed: Uint8Array }

const G = GROUPS.length;
const NC = CLASS_KEYS.length;
const TYPE_INDEX = new Map<string, number>(ROAD_TYPES.map((t, i) => [t.name, i]));
const SPLIT = GROUPS.map(g => CLASS_KEYS.map(c => ROAD_SPLIT[g.split][c]));
const PCU_BAR = SPLIT.map(row => row.reduce((s, x, ci) => s + x * PCU[CLASS_KEYS[ci]], 0));

/* ── tile ingestion ──────────────────────────────────────────────────── */

/* Liang–Barsky clip of one segment to the square [0, E]², so the buffer
   each tile carries past its edge is not counted twice. */
function clip(x0: number, y0: number, x1: number, y1: number, E: number): [number, number, number, number] | null {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  const p = [-dx, dx, -dy, dy], q = [x0, E - x0, y0, E - y0];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return null; continue; }
    const t = q[i] / p[i];
    if (p[i] < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
}

export function tileSegments(layers: MvtLayer[], z: number, tx: number, ty: number): TileSegs {
  const out: TileSegs = { xy: [], type: [], level: [], dirs: [], closed: [] };
  for (const layer of layers) {
    const E = layer.extent;
    const toM = (px: number, py: number) => toXY(tileLat(ty + py / E, z), tileLng(tx + px / E, z));
    for (const f of layer.features) {
      const level = Number(f.props.traffic_level);
      if (!isFinite(level)) continue;
      const type = TYPE_INDEX.get(String(f.props.road_type)) ?? UNKNOWN_ROAD_TYPE;
      const dirs = f.props.traffic_road_coverage === 'one_side' ? 1 : 2;
      const closed = f.props.road_closure === true ? 1 : 0;
      for (const line of f.lines) {
        for (let i = 0; i + 3 < line.length; i += 2) {
          const c = clip(line[i], line[i + 1], line[i + 2], line[i + 3], E);
          if (!c || (c[0] === c[2] && c[1] === c[3])) continue;
          const [ax, ay] = toM(c[0], c[1]), [bx, by] = toM(c[2], c[3]);
          out.xy.push(ax, ay, bx, by);
          out.type.push(type); out.level.push(level); out.dirs.push(dirs); out.closed.push(closed);
        }
      }
    }
  }
  return out;
}

function pack(list: TileSegs[]): SegStore {
  const n = list.reduce((s, t) => s + t.type.length, 0);
  const st: SegStore = { n, xy: new Float64Array(n * 4), type: new Uint8Array(n), level: new Float32Array(n), dirs: new Uint8Array(n), closed: new Uint8Array(n) };
  let k = 0;
  for (const t of list) {
    st.xy.set(t.xy, k * 4); st.type.set(t.type, k); st.level.set(t.level, k); st.dirs.set(t.dirs, k); st.closed.set(t.closed, k);
    k += t.type.length;
  }
  return st;
}

/* ── per-cell sums ───────────────────────────────────────────────────── */

type Field = 'W' | 'RW' | 'G' | 'CAPHI' | 'GHI' | 'CNT' | 'SPW' | 'VW' | 'WA' | 'CL';
const FIELDS: Field[] = ['W', 'RW', 'G', 'CAPHI', 'GHI', 'CNT', 'SPW', 'VW', 'WA', 'CL'];

interface GroupSums { lenKm: number; W: number; RW: number; RINV: number; CONG: number; CL: number; VW: number; WA: number }

/* Per road class, per cell:
     W     open direction-km               RW    Σ r · w
     G     Σ C · 4r(1 − r) · w             CAPHI, GHI  the same two on the free branch only
     CNT   Σ V/2 · w (count volume)        SPW   Σ v_ff,assumed · r · w
     VW,WA Σ v · w and Σ w from the absolute-speed tiles
     CL    closed direction-km */
interface Acc extends GridGeom {
  f: Record<Field, Float32Array[]>;
  sums: GroupSums[];
  roadCells: number;
}

export interface ClassTotals { vk: number; ef: number; es: number; present: number }
export interface GroupStats {
  key: string; lenKm: number; dirKm: number; closedKm: number;
  meanRatio: number;        /* length-weighted current / free-flow speed */
  congestionLevel: number;  /* extra travel time against free flow, TomTom style */
  congestedShare: number;   /* share of direction-km below half of free-flow speed */
  meanSpeed: number;        /* length-weighted TomTom speed, km/h */
  freeFlow: number;
  vktSpeed: number;         /* vehicle-km weighted speed — the one the emission sees */
  byClass: ClassTotals[];
}

export interface TrafficResult {
  type: 'result';
  reqId: number;
  geom: GridGeom;
  bounds: [[number, number], [number, number]];
  px: number;
  rgba: Uint8ClampedArray;
  values: Float32Array;     /* the mapped metric; −1 where the cell has no road */
  fields: Record<Metric, Float32Array>;
  legend: { t: number; v: number }[];
  changeDomain: number;
  peak: { value: number; row: number; col: number };
  groups: GroupStats[];
  roadCells: number;
  ms: number;
}

export class TrafficEngine {
  private rel: SegStore | null = null;
  private abs: SegStore | null = null;
  private snap = 0;
  private acc: Acc | null = null;
  private accKey = '';
  private last: TrafficParams | null = null;
  private lut = buildLut();
  private divLut = buildDivergingLut();

  setSegments(rel: TileSegs[], abs: TileSegs[]) {
    this.rel = pack(rel); this.abs = pack(abs);
    this.snap++;
  }

  get segmentCount() { return (this.rel?.n || 0) + (this.abs?.n || 0); }

  private rasterise(domainKm: number, cellM: number): Acc {
    const g = gridGeom(domainKm, cellM, MAX_CELLS_PER_SIDE);
    const { n, cell, xmin, ymax } = g, N = n * n;
    const f = {} as Record<Field, Float32Array[]>;
    FIELDS.forEach(k => { f[k] = GROUPS.map(() => new Float32Array(N)); });
    const sums: GroupSums[] = GROUPS.map(() => ({ lenKm: 0, W: 0, RW: 0, RINV: 0, CONG: 0, CL: 0, VW: 0, WA: 0 }));
    const h = Math.min(cell / 3, 30);
    const xmax = xmin + n * cell, ymin = ymax - n * cell;

    const walk = (st: SegStore, each: (s: number, idx: number, dl: number) => void) => {
      for (let s = 0; s < st.n; s++) {
        const x0 = st.xy[s * 4], y0 = st.xy[s * 4 + 1], x1 = st.xy[s * 4 + 2], y1 = st.xy[s * 4 + 3];
        if ((x0 < xmin && x1 < xmin) || (x0 > xmax && x1 > xmax) || (y0 < ymin && y1 < ymin) || (y0 > ymax && y1 > ymax)) continue;
        const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
        if (L === 0) continue;
        const steps = Math.ceil(L / h), dl = L / steps / 1000;
        for (let k = 0; k < steps; k++) {
          const t = (k + 0.5) / steps;
          const col = Math.floor((x0 + t * dx - xmin) / cell), row = Math.floor((ymax - (y0 + t * dy)) / cell);
          if (row >= 0 && row < n && col >= 0 && col < n) each(s, row * n + col, dl);
        }
      }
    };

    if (this.rel) {
      const st = this.rel;
      walk(st, (s, i, dl) => {
        const rt = ROAD_TYPES[st.type[s]], gi = rt.group, w = dl * st.dirs[s], S = sums[gi];
        S.lenKm += dl;
        if (st.closed[s]) { f.CL[gi][i] += w; S.CL += w; return; }
        const r = Math.max(RATIO_MIN, Math.min(1, st.level[s]));
        const cap = rt.lanes * rt.capLane, phi = 4 * r * (1 - r);
        f.W[gi][i] += w; f.RW[gi][i] += r * w;
        f.G[gi][i] += cap * phi * w;
        if (r > CONGESTED_RATIO) { f.CAPHI[gi][i] += cap * w; f.GHI[gi][i] += cap * phi * w; } else S.CONG += w;
        f.CNT[gi][i] += rt.volume / 2 * w;
        f.SPW[gi][i] += rt.freeFlow * r * w;
        S.W += w; S.RW += r * w; S.RINV += w / r;
      });
    }
    if (this.abs) {
      const st = this.abs;
      walk(st, (s, i, dl) => {
        if (st.closed[s]) return;
        const gi = ROAD_TYPES[st.type[s]].group, w = dl * st.dirs[s];
        f.VW[gi][i] += st.level[s] * w; f.WA[gi][i] += w;
        sums[gi].VW += st.level[s] * w; sums[gi].WA += w;
      });
    }
    let roadCells = 0;
    for (let i = 0; i < N; i++) {
      for (let gi = 0; gi < G; gi++) if (f.W[gi][i] > 0 || f.CL[gi][i] > 0) { roadCells++; break; }
    }
    return { ...g, f, sums, roadCells };
  }

  private geometry(p: TrafficParams) {
    const key = this.snap + '|' + p.domainKm + '|' + p.cellM;
    if (!this.acc || key !== this.accKey) { this.acc = this.rasterise(p.domainKm, p.cellM); this.accKey = key; }
    return this.acc;
  }

  /* Speed in one cell for one road class: TomTom absolute speed where the
     absolute tile covers it, else the ratio times an assumed free-flow speed. */
  private static speedAt(a: Acc, gi: number, i: number) {
    const wa = a.f.WA[gi][i];
    if (wa > 0) return a.f.VW[gi][i] / wa;
    const w = a.f.W[gi][i];
    return w > 0 ? a.f.SPW[gi][i] / w : -1;
  }

  /* Vehicles (not PCU) × km per hour on one road class in one cell. */
  private static vehKm(a: Acc, gi: number, i: number, p: TrafficParams) {
    if (p.flowMode === 'counts') return a.f.CNT[gi][i] * p.hourFactor;
    return (a.f.G[gi][i] + p.floor * (a.f.CAPHI[gi][i] - a.f.GHI[gi][i])) / PCU_BAR[gi];
  }

  compute(reqId: number, p: TrafficParams): TrafficResult {
    const t0 = performance.now();
    const a = this.geometry(p);
    this.last = p;
    const { n } = a, N = n * n;
    const on = CLASS_KEYS.map(c => p.vehicle === 'all' || p.vehicle === c);

    const fields: Record<Metric, Float32Array> = {
      congestion: new Float32Array(N).fill(-1), speed: new Float32Array(N).fill(-1),
      vkt: new Float32Array(N), present: new Float32Array(N), emission: new Float32Array(N), uplift: new Float32Array(N).fill(NaN)
    };
    const tot = GROUPS.map(() => CLASS_KEYS.map(() => ({ vk: 0, ef: 0, es: 0, present: 0 })));
    const vktV = GROUPS.map(() => ({ vk: 0, vv: 0 }));

    for (let i = 0; i < N; i++) {
      let W = 0, RW = 0, sv = 0, sw = 0, vk = 0, pres = 0, ef = 0, es = 0;
      for (let gi = 0; gi < G; gi++) {
        const w = a.f.W[gi][i];
        if (w === 0 && a.f.WA[gi][i] === 0) continue;
        W += w; RW += a.f.RW[gi][i];
        const v = TrafficEngine.speedAt(a, gi, i);
        if (v >= 0) { const wt = w || a.f.WA[gi][i]; sv += v * wt; sw += wt; }
        const q = TrafficEngine.vehKm(a, gi, i, p);
        if (!(q > 0)) continue;
        const scf = speedFactor(p.species, v), vs = Math.max(v, 3);
        let gv = 0;
        for (let ci = 0; ci < NC; ci++) {
          const c = CLASS_KEYS[ci];
          const x = q * SPLIT[gi][ci] * p.classScale[c];
          if (!x) continue;
          const e = x * p.ef[c], T = tot[gi][ci];
          T.vk += x; T.ef += e; T.es += e * scf; T.present += x / vs;
          gv += x;
          if (!on[ci]) continue;
          vk += x; pres += x / vs; ef += e; es += e * scf;
        }
        vktV[gi].vk += gv; vktV[gi].vv += gv * v;
      }
      if (W > 0) fields.congestion[i] = 1 - RW / W;
      if (sw > 0) fields.speed[i] = sv / sw;
      fields.vkt[i] = vk; fields.present[i] = pres;
      fields.emission[i] = p.efMode === 'speed' ? es : ef;
      if (ef > 0) fields.uplift[i] = es / ef - 1;
    }

    /* colour the chosen metric */
    const vals = fields[p.metric];
    let peak = 0, arg = -1;
    const lower = p.metric === 'speed';
    for (let i = 0; i < N; i++) {
      const x = vals[i];
      if (!(x >= 0)) continue;
      if (arg < 0 || (lower ? x < peak : x > peak)) { peak = x; arg = i; }
    }
    const rgba = new Uint8ClampedArray(N * 4);
    let legend: { t: number; v: number }[] = [];
    let D = 0.25;
    const put = (i: number, table: Uint8ClampedArray, t: number) => {
      const li = Math.round(Math.max(0, Math.min(1, t)) * 255) * 4, o = i * 4;
      rgba[o] = table[li]; rgba[o + 1] = table[li + 1]; rgba[o + 2] = table[li + 2]; rgba[o + 3] = table[li + 3];
    };
    if (p.metric === 'congestion') {
      const top = 0.8;
      for (let i = 0; i < N; i++) if (vals[i] >= 0) put(i, this.lut, vals[i] / top);
      legend = [0, 0.25, 0.5, 0.75, 1].map(t => ({ t, v: t * top }));
    } else if (p.metric === 'speed') {
      const top = 60;
      for (let i = 0; i < N; i++) if (vals[i] >= 0) put(i, this.lut, 1 - vals[i] / top);
      legend = [0, 0.25, 0.5, 0.75, 1].map(t => ({ t, v: (1 - t) * top }));
    } else if (p.metric === 'uplift') {
      const abs: number[] = [];
      const stride = Math.max(1, Math.floor(N / 100000));
      for (let i = 0; i < N; i += stride) if (isFinite(vals[i])) abs.push(Math.abs(vals[i]));
      abs.sort((x, y) => x - y);
      if (abs.length) D = niceChangeDomain(abs[Math.floor(0.98 * (abs.length - 1))]);
      for (let i = 0; i < N; i++) if (isFinite(vals[i])) put(i, this.divLut, (Math.max(-1, Math.min(1, vals[i] / D)) + 1) / 2);
      legend = [-1, -0.5, 0, 0.5, 1].map(c => ({ t: (c + 1) / 2, v: c * D }));
      let best = 0; arg = -1;
      for (let i = 0; i < N; i++) if (isFinite(vals[i]) && Math.abs(vals[i]) > best) { best = Math.abs(vals[i]); arg = i; }
      peak = arg >= 0 ? vals[arg] : 0;
    } else {
      const scale = makeScale('log', peak);
      for (let i = 0; i < N; i++) {
        const t = scale.t(vals[i]);
        if (t >= 0) put(i, this.lut, t);
      }
      legend = [0, 0.25, 0.5, 0.75, 1].map(t => ({ t, v: scale.valueAt(t) }));
    }

    const groups: GroupStats[] = GROUPS.map((gr, gi) => {
      const S = a.sums[gi];
      const meanRatio = S.W ? S.RW / S.W : 0, meanSpeed = S.WA ? S.VW / S.WA : 0;
      return {
        key: gr.key, lenKm: S.lenKm, dirKm: S.W + S.CL, closedKm: S.CL,
        meanRatio, congestionLevel: S.W ? S.RINV / S.W - 1 : 0, congestedShare: S.W ? S.CONG / S.W : 0,
        meanSpeed, freeFlow: meanRatio > 0 ? meanSpeed / meanRatio : 0,
        vktSpeed: vktV[gi].vk ? vktV[gi].vv / vktV[gi].vk : 0,
        byClass: tot[gi]
      };
    });

    return {
      type: 'result', reqId, geom: { n, cell: a.cell, xmin: a.xmin, ymax: a.ymax },
      bounds: gridBounds(a), px: n, rgba, values: vals, fields, legend, changeDomain: D,
      peak: { value: peak, row: arg >= 0 ? Math.floor(arg / n) : -1, col: arg >= 0 ? arg % n : -1 },
      groups, roadCells: a.roadCells, ms: Math.round(performance.now() - t0)
    };
  }

  /* One cell, road class by road class, with the flow and the class split. */
  inspect(row: number, col: number) {
    const a = this.acc, p = this.last;
    if (!a || !p || row < 0 || col < 0 || row >= a.n || col >= a.n) return null;
    const i = row * a.n + col;
    const groups = GROUPS.map((gr, gi) => {
      const w = a.f.W[gi][i], cl = a.f.CL[gi][i];
      const v = TrafficEngine.speedAt(a, gi, i);
      const q = w > 0 ? TrafficEngine.vehKm(a, gi, i, p) : 0;
      const scf = v >= 0 ? speedFactor(p.species, v) : 1;
      const byClass = CLASS_KEYS.map((c, ci) => {
        const x = q * SPLIT[gi][ci] * p.classScale[c];
        return { vk: x, ef: x * p.ef[c], es: x * p.ef[c] * scf };
      });
      const vk = byClass.reduce((s, x) => s + x.vk, 0);
      return {
        key: gr.key, dirKm: w + cl, closedKm: cl,
        ratio: w > 0 ? a.f.RW[gi][i] / w : null,
        speed: v >= 0 ? v : null, measured: a.f.WA[gi][i] > 0,
        flow: w > 0 ? vk / w : 0, vk, scf, byClass
      };
    });
    const [lat, lng] = toLatLng(a.xmin + (col + 0.5) * a.cell, a.ymax - (row + 0.5) * a.cell);
    return { row, col, lat, lng, groups };
  }
}

export type TrafficInspect = NonNullable<ReturnType<TrafficEngine['inspect']>>;
