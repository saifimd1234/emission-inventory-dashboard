/* TomTom emission grid engine. Pure computation, runs inside a Web Worker.

   1  Traffic    TomTom flow tiles give every road segment its speed ratio r
                 (current / free flow) and its speed v. Vehicles are estimated
                 from them — TomTom does not publish counts or vehicle types:
                   q = C · φ(r),  φ = 4r(1 − r) for r ≤ ½,  f + (1 − f)·4r(1 − r) above
                 (Greenshields, C = lanes × PCU per lane), turned into vehicles
                 of each type with the vehicle mix for that kind of road.
   2  Total      E_c = N_c × VKT_c × EF_c,   E = Σ_c E_c    over the chosen area
                 N_c vehicles of type c on the road, VKT_c km each travels in
                 the hour, EF_c the constant emission factor for the type.
   3  Split      E_g = s_g × E,   e_g = E_g / L_g
                 g = national highways / state and district highways / other
                 roads, from each road's route number in OpenStreetMap; L_g the
                 road length of that type in the area.
   4  Grid       E_cell = Σ_g ℓ_g,cell × e_g                               */
import type { ClassKey, SpeciesKey } from '../data/emissionData';
import { CLASS_KEYS, ROAD_SPLIT } from '../gis/params';
import { gridBounds, gridGeom, toLatLng, toXY, type GridGeom } from '../gis/projection';
import { buildLut, makeScale } from '../gis/colorScale';
import type { MvtLayer } from './mvt';
import { tileLat, tileLng } from './tomtom';
import {
  CONGESTED_RATIO, FLOW_FLOOR, MAX_CELLS_PER_SIDE, PCU, RATIO_MIN, ROAD_GROUPS, ROAD_TYPES, UNKNOWN_ROAD_TYPE, designation, refTokens
} from './params';

export type Vehicle = 'all' | ClassKey;
export type Metric = 'emission' | 'roadtype' | 'vehicles' | 'congestion';
/* Inclusive cell range [row0, col0, row1, col1]. */
export type Area = [number, number, number, number];

export interface TrafficParams {
  domainKm: number;
  cellM: number;
  species: SpeciesKey;
  vehicle: Vehicle;
  ef: Record<ClassKey, number>;          /* g/km, constant per vehicle type */
  classScale: Record<ClassKey, number>;  /* count multiplier per type, from the levers */
  shares: number[];                      /* share of the total per road type, ROAD_GROUPS order */
  area: Area | null;                     /* null: the whole grid */
  metric: Metric;
}

/* ways: [code, flat lat/lng × 1e5, name, OSM ref when present] */
export interface RoadsFile { ways: [number, number[], string, string?][] }

/* Segments from one tile, clipped to the tile square, in local metres. */
export interface TileSegs { xy: number[]; type: number[]; level: number[]; dirs: number[]; closed: number[] }
interface SegStore { n: number; xy: Float64Array; type: Uint8Array; level: Float32Array; dirs: Uint8Array; closed: Uint8Array }

const G = ROAD_GROUPS.length;
const NC = CLASS_KEYS.length;
const TYPE_INDEX = new Map<string, number>(ROAD_TYPES.map((t, i) => [t.name, i]));
const MIX = ROAD_SPLIT.map(row => CLASS_KEYS.map(c => row[c]));
const PCU_BAR = MIX.map(row => row.reduce((s, x, ci) => s + x * PCU[CLASS_KEYS[ci]], 0));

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

/* OpenStreetMap roads with their designation, in local metres. */
interface Osm {
  wayStart: Uint32Array; wayCount: Uint32Array; vx: Float64Array; vy: Float64Array;
  group: Uint8Array; name: string[]; ref: string[]; tokens: string[][]; flat: number[][];
}

function buildOsm(file: RoadsFile): Osm {
  const ways = file.ways;
  let nv = 0;
  for (const w of ways) nv += w[1].length / 2;
  const o: Osm = {
    wayStart: new Uint32Array(ways.length), wayCount: new Uint32Array(ways.length), vx: new Float64Array(nv), vy: new Float64Array(nv),
    group: new Uint8Array(ways.length), name: [], ref: [], tokens: [], flat: []
  };
  let k = 0;
  ways.forEach((w, wi) => {
    o.wayStart[wi] = k; o.wayCount[wi] = w[1].length / 2;
    o.group[wi] = designation(w[3]);
    o.name.push(w[3] && w[2] === w[3] ? '' : w[2]); o.ref.push(w[3] || ''); o.tokens.push(refTokens(w[3])); o.flat.push(w[1]);
    for (let i = 0; i < w[1].length; i += 2) {
      const [x, y] = toXY(w[1][i] / 1e5, w[1][i + 1] / 1e5);
      o.vx[k] = x; o.vy[k] = y; k++;
    }
  });
  return o;
}

const kindOf = (token: string) => /^N[HE]\d/.test(token) ? 0 : /^(SH\d|MDR|ODR)/.test(token) ? 1 : 2;

/* ── per-cell sums ───────────────────────────────────────────────────── */

type Field = 'W' | 'RW' | 'RINV' | 'CONG' | 'CL' | 'SPW' | 'VW' | 'WA';
const FIELDS: Field[] = ['W', 'RW', 'RINV', 'CONG', 'CL', 'SPW', 'VW', 'WA'];

/* Per cell:
     VK[c]   TomTom-estimated vehicle-km per hour of vehicle type c
     W, RW, RINV, CONG   open direction-km, Σ r·w, Σ w/r, congested direction-km
     CL      closed direction-km          SPW  Σ v_ff,assumed · r · w
     VW, WA  Σ v · w and Σ w from the absolute-speed tiles
     LEN[g]  OpenStreetMap road length of road type g, km
   and, per OSM way, the cells it crosses with the length in each. */
interface Acc extends GridGeom {
  f: Record<Field, Float32Array>;
  vk: Float32Array[];
  len: Float32Array[];
  sampStart: Uint32Array; sampCell: Int32Array; sampLen: Float32Array;
  roadCells: number;
}

export interface GroupResult {
  key: string;
  lenKm: number;            /* L_g in the area */
  setShare: number;         /* the share asked for */
  share: number;            /* the share used — a type with no road in the area passes its share on */
  emission: number;         /* E_g, g/hr */
  perKm: number;            /* e_g, g/hr per km */
  roads: { name: string; lenKm: number }[];  /* the longest roads of this type in the area */
  roadCount: number;
}
/* One vehicle type over the area: N, VKT, EF and E = N · VKT · EF. */
export interface ClassResult { n: number; vk: number; ef: number; emission: number }
export interface TrafficSummary { meanSpeed: number; freeFlow: number; congestionLevel: number; congestedShare: number; closedKm: number; dirKm: number }

export interface TrafficResult {
  type: 'result';
  reqId: number;
  geom: GridGeom;
  bounds: [[number, number], [number, number]];
  px: number;
  rgba: Uint8ClampedArray;
  values: Float32Array;     /* the mapped metric */
  fields: Record<Metric | 'length' | 'speed', Float32Array>;
  legend: { t: number; v: number }[];
  area: Area;
  areaKm2: number;
  groups: GroupResult[];
  classes: ClassResult[];
  total: number;            /* E over the selected vehicle types, g/hr */
  moved: number;            /* share asked of road types absent from the area, passed to the others */
  traffic: TrafficSummary;
  roadCells: number;
  ms: number;
}

export class TrafficEngine {
  private rel: SegStore | null = null;
  private abs: SegStore | null = null;
  private osm: Osm | null = null;
  private snap = 0;
  private acc: Acc | null = null;
  private accKey = '';
  private last: TrafficParams | null = null;
  private area: Area = [0, 0, 0, 0];
  private rates: number[][] = [];        /* [road type][vehicle type] g/hr per km */
  private lut = buildLut();

  setRoads(file: RoadsFile) { this.osm = buildOsm(file); this.snap++; }

  setSegments(rel: TileSegs[], abs: TileSegs[]) {
    this.rel = pack(rel); this.abs = pack(abs);
    this.snap++;
  }

  get segmentCount() { return (this.rel?.n || 0) + (this.abs?.n || 0); }

  private rasterise(domainKm: number, cellM: number): Acc {
    const g = gridGeom(domainKm, cellM, MAX_CELLS_PER_SIDE);
    const { n, cell, xmin, ymax } = g, N = n * n;
    const f = {} as Record<Field, Float32Array>;
    FIELDS.forEach(k => { f[k] = new Float32Array(N); });
    const vk = CLASS_KEYS.map(() => new Float32Array(N));
    const len = ROAD_GROUPS.map(() => new Float32Array(N));
    const h = Math.min(cell / 3, 30);
    const xmax = xmin + n * cell, ymin = ymax - n * cell;

    const sample = (x0: number, y0: number, x1: number, y1: number, each: (idx: number, dl: number) => void) => {
      if ((x0 < xmin && x1 < xmin) || (x0 > xmax && x1 > xmax) || (y0 < ymin && y1 < ymin) || (y0 > ymax && y1 > ymax)) return;
      const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
      if (L === 0) return;
      const steps = Math.ceil(L / h), dl = L / steps / 1000;
      for (let k = 0; k < steps; k++) {
        const t = (k + 0.5) / steps;
        const col = Math.floor((x0 + t * dx - xmin) / cell), row = Math.floor((ymax - (y0 + t * dy)) / cell);
        if (row >= 0 && row < n && col >= 0 && col < n) each(row * n + col, dl);
      }
    };
    const walk = (st: SegStore, each: (s: number, idx: number, dl: number) => void) => {
      for (let s = 0; s < st.n; s++) sample(st.xy[s * 4], st.xy[s * 4 + 1], st.xy[s * 4 + 2], st.xy[s * 4 + 3], (i, dl) => each(s, i, dl));
    };

    if (this.rel) {
      const st = this.rel;
      walk(st, (s, i, dl) => {
        const rt = ROAD_TYPES[st.type[s]], w = dl * st.dirs[s];
        if (st.closed[s]) { f.CL[i] += w; return; }
        const r = Math.max(RATIO_MIN, Math.min(1, st.level[s]));
        const phi4 = 4 * r * (1 - r), phi = r > CONGESTED_RATIO ? FLOW_FLOOR + (1 - FLOW_FLOOR) * phi4 : phi4;
        const veh = rt.lanes * rt.capLane * phi / PCU_BAR[rt.mix] * w;   /* vehicle-km per hour */
        const mix = MIX[rt.mix];
        for (let c = 0; c < NC; c++) vk[c][i] += veh * mix[c];
        f.W[i] += w; f.RW[i] += r * w; f.RINV[i] += w / r; f.SPW[i] += rt.freeFlow * r * w;
        if (r <= CONGESTED_RATIO) f.CONG[i] += w;
      });
    }
    if (this.abs) {
      const st = this.abs;
      walk(st, (s, i, dl) => {
        if (st.closed[s]) return;
        const w = dl * st.dirs[s];
        f.VW[i] += st.level[s] * w; f.WA[i] += w;
      });
    }

    const o = this.osm;
    const nw = o ? o.wayStart.length : 0;
    const sampStart = new Uint32Array(nw + 1), cells: number[] = [], lens: number[] = [];
    for (let wi = 0; wi < nw; wi++) {
      sampStart[wi] = cells.length;
      const gi = o!.group[wi], a = o!.wayStart[wi], cnt = o!.wayCount[wi];
      for (let v = a; v < a + cnt - 1; v++) {
        sample(o!.vx[v], o!.vy[v], o!.vx[v + 1], o!.vy[v + 1], (i, dl) => { len[gi][i] += dl; cells.push(i); lens.push(dl); });
      }
    }
    sampStart[nw] = cells.length;

    let roadCells = 0;
    for (let i = 0; i < N; i++) if (len[0][i] + len[1][i] + len[2][i] > 0) roadCells++;
    return { ...g, f, vk, len, sampStart, sampCell: Int32Array.from(cells), sampLen: Float32Array.from(lens), roadCells };
  }

  private geometry(p: TrafficParams) {
    const key = this.snap + '|' + p.domainKm + '|' + p.cellM;
    if (!this.acc || key !== this.accKey) { this.acc = this.rasterise(p.domainKm, p.cellM); this.accKey = key; }
    return this.acc;
  }

  private static speedAt(a: Acc, i: number) {
    if (a.f.WA[i] > 0) return a.f.VW[i] / a.f.WA[i];
    return a.f.W[i] > 0 ? a.f.SPW[i] / a.f.W[i] : -1;
  }

  private inArea(i: number) {
    const [r0, c0, r1, c1] = this.area, n = this.acc!.n, r = Math.floor(i / n), c = i % n;
    return r >= r0 && r <= r1 && c >= c0 && c <= c1;
  }

  /* Length of one OSM way inside the area, km. */
  private wayLen(a: Acc, wi: number) {
    let s = 0;
    for (let k = a.sampStart[wi]; k < a.sampStart[wi + 1]; k++) if (this.inArea(a.sampCell[k])) s += a.sampLen[k];
    return s;
  }

  compute(reqId: number, p: TrafficParams): TrafficResult {
    const t0 = performance.now();
    const a = this.geometry(p);
    this.last = p;
    const { n } = a, N = n * n;
    const cl = (x: number) => Math.max(0, Math.min(n - 1, x));
    this.area = p.area ? [cl(p.area[0]), cl(p.area[1]), cl(p.area[2]), cl(p.area[3])] : [0, 0, n - 1, n - 1];
    const [r0, c0, r1, c1] = this.area;
    const on = CLASS_KEYS.map(c => p.vehicle === 'all' || p.vehicle === c);
    const scale = CLASS_KEYS.map(c => p.classScale[c]);

    const fields: TrafficResult['fields'] = {
      emission: new Float32Array(N), roadtype: new Float32Array(N).fill(-1), vehicles: new Float32Array(N),
      congestion: new Float32Array(N).fill(-1), length: new Float32Array(N), speed: new Float32Array(N).fill(-1)
    };

    /* Pass 1 — traffic and road length over the area. */
    const vkC = CLASS_KEYS.map(() => 0), nC = CLASS_KEYS.map(() => 0), L = ROAD_GROUPS.map(() => 0);
    const T = { W: 0, RW: 0, RINV: 0, CONG: 0, CL: 0, VW: 0, WA: 0 };
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const i = r * n + c;
      const v = TrafficEngine.speedAt(a, i), vs = Math.max(v, 3);
      let nSel = 0;
      for (let ci = 0; ci < NC; ci++) {
        const x = a.vk[ci][i] * scale[ci];
        if (!x) continue;
        vkC[ci] += x; nC[ci] += x / vs;
        if (on[ci]) nSel += x / vs;
      }
      fields.vehicles[i] = nSel;
      if (a.f.W[i] > 0) fields.congestion[i] = 1 - a.f.RW[i] / a.f.W[i];
      if (v >= 0) fields.speed[i] = v;
      let lc = 0, best = -1, bestLen = 0;
      for (let gi = 0; gi < G; gi++) {
        const l = a.len[gi][i];
        L[gi] += l; lc += l;
        if (l > bestLen) { bestLen = l; best = gi; }
      }
      fields.length[i] = lc; fields.roadtype[i] = best;
      T.W += a.f.W[i]; T.RW += a.f.RW[i]; T.RINV += a.f.RINV[i]; T.CONG += a.f.CONG[i]; T.CL += a.f.CL[i]; T.VW += a.f.VW[i]; T.WA += a.f.WA[i];
    }

    /* Total: E_c = N_c · VKT_c · EF_c (N_c · VKT_c is the vehicle-km). */
    const classes: ClassResult[] = CLASS_KEYS.map((c, ci) => ({ n: nC[ci], vk: vkC[ci], ef: p.ef[c], emission: vkC[ci] * p.ef[c] }));
    const total = classes.reduce((s, x, ci) => s + (on[ci] ? x.emission : 0), 0);

    /* Split by road type, per km of that type. A type with no road in the
       area passes its share to the types present, in proportion, so the
       whole total is placed. */
    const raw = ROAD_GROUPS.map((_, gi) => Math.max(0, p.shares[gi] || 0));
    const rawSum = raw.reduce((s, x) => s + x, 0) || 1;
    const setShares = raw.map(x => x / rawSum);
    const placed = setShares.reduce((s, x, gi) => s + (L[gi] > 0 ? x : 0), 0);
    const shares = setShares.map((x, gi) => (L[gi] > 0 && placed > 0 ? x / placed : 0));
    const moved = placed > 0 ? 1 - placed : 0;
    this.rates = ROAD_GROUPS.map((_, gi) => classes.map(x => L[gi] > 0 ? shares[gi] * x.emission / L[gi] : 0));
    const rate = this.rates.map(row => row.reduce((s, x, ci) => s + (on[ci] ? x : 0), 0));

    /* Pass 2 — grid: E_cell = Σ_g ℓ_g,cell · e_g. */
    let peak = 0, vpeak = 0;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const i = r * n + c;
      let e = 0;
      for (let gi = 0; gi < G; gi++) e += a.len[gi][i] * rate[gi];
      fields.emission[i] = e;
      if (e > peak) peak = e;
      if (fields.vehicles[i] > vpeak) vpeak = fields.vehicles[i];
    }

    /* The longest roads of each type in the area, by route number or name. */
    const o = this.osm;
    const byName = ROAD_GROUPS.map(() => new Map<string, number>());
    if (o) {
      for (let wi = 0; wi < o.group.length; wi++) {
        const l = this.wayLen(a, wi);
        if (!l) continue;
        const gi = o.group[wi];
        const keys = gi < 2 ? o.tokens[wi].filter(t => kindOf(t) === gi) : [o.name[wi] || ''];
        keys.forEach(k => { if (k) byName[gi].set(k, (byName[gi].get(k) || 0) + l); });
      }
    }
    const groups: GroupResult[] = ROAD_GROUPS.map((gr, gi) => ({
      key: gr.key, lenKm: L[gi], setShare: setShares[gi], share: shares[gi], emission: rate[gi] * L[gi], perKm: rate[gi],
      roads: [...byName[gi].entries()].sort((x, y) => y[1] - x[1]).slice(0, 6).map(([name, lenKm]) => ({ name, lenKm })),
      roadCount: byName[gi].size
    }));

    /* colour the chosen metric, inside the area only */
    const rgba = new Uint8ClampedArray(N * 4);
    const put = (i: number, rgb: ArrayLike<number>, alpha: number) => {
      const o4 = i * 4;
      rgba[o4] = rgb[0]; rgba[o4 + 1] = rgb[1]; rgba[o4 + 2] = rgb[2]; rgba[o4 + 3] = alpha;
    };
    const lutAt = (t: number) => { const li = Math.round(Math.max(0, Math.min(1, t)) * 255) * 4; return this.lut.subarray(li, li + 4); };
    const vals = fields[p.metric];
    let legend: { t: number; v: number }[] = [];
    if (p.metric === 'roadtype') {
      const rgb = ROAD_GROUPS.map(g => { const x = parseInt(g.color.slice(1), 16); return [(x >> 16) & 255, (x >> 8) & 255, x & 255]; });
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const i = r * n + c; if (vals[i] >= 0) put(i, rgb[vals[i]], 230); }
    } else if (p.metric === 'congestion') {
      const top = 0.8;
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const i = r * n + c; if (vals[i] >= 0) { const q = lutAt(vals[i] / top); put(i, q, q[3]); } }
      legend = [0, 0.25, 0.5, 0.75, 1].map(t => ({ t, v: t * top }));
    } else {
      const s = makeScale('log', p.metric === 'emission' ? peak : vpeak);
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const i = r * n + c, t = s.t(vals[i]);
        if (t >= 0) { const q = lutAt(t); put(i, q, q[3]); }
      }
      legend = [0, 0.25, 0.5, 0.75, 1].map(t => ({ t, v: s.valueAt(t) }));
    }

    const meanRatio = T.W ? T.RW / T.W : 0, meanSpeed = T.WA ? T.VW / T.WA : 0;
    return {
      type: 'result', reqId, geom: { n, cell: a.cell, xmin: a.xmin, ymax: a.ymax },
      bounds: gridBounds(a), px: n, rgba, values: vals, fields, legend,
      area: this.area, areaKm2: (r1 - r0 + 1) * (c1 - c0 + 1) * (a.cell / 1000) ** 2,
      groups, classes, total, moved,
      traffic: {
        meanSpeed, freeFlow: meanRatio > 0 ? meanSpeed / meanRatio : 0,
        congestionLevel: T.W ? T.RINV / T.W - 1 : 0, congestedShare: T.W ? T.CONG / T.W : 0, closedKm: T.CL, dirKm: T.W + T.CL
      },
      roadCells: a.roadCells, ms: Math.round(performance.now() - t0)
    };
  }

  /* One cell: road length by type × emission per km, and the traffic in it. */
  inspect(row: number, col: number) {
    const a = this.acc, p = this.last;
    if (!a || !p || row < 0 || col < 0 || row >= a.n || col >= a.n) return null;
    const i = row * a.n + col;
    const v = TrafficEngine.speedAt(a, i), vs = Math.max(v, 3);
    const [lat, lng] = toLatLng(a.xmin + (col + 0.5) * a.cell, a.ymax - (row + 0.5) * a.cell);
    return {
      row, col, lat, lng, inArea: this.inArea(i),
      lenKm: ROAD_GROUPS.map((_, gi) => a.len[gi][i]),
      perKm: this.rates,                 /* [road type][vehicle type] */
      vehicles: CLASS_KEYS.map((c, ci) => a.vk[ci][i] * p.classScale[c] / vs),
      vk: CLASS_KEYS.map((c, ci) => a.vk[ci][i] * p.classScale[c]),
      speed: v >= 0 ? v : null, measured: a.f.WA[i] > 0,
      congestion: a.f.W[i] > 0 ? 1 - a.f.RW[i] / a.f.W[i] : null
    };
  }

  /* The road nearest a point (≤ 80 m): every OSM way with the same route
     number — or, for other roads, the same name — its length in the area,
     and the emission that length carries. */
  road(lat: number, lng: number) {
    const a = this.acc, o = this.osm;
    if (!a || !o) return null;
    const [px, py] = toXY(lat, lng);
    let best = -1, bd = 80;
    for (let wi = 0; wi < o.group.length; wi++) {
      const s = o.wayStart[wi], cnt = o.wayCount[wi];
      for (let v = s; v < s + cnt - 1; v++) {
        const x0 = o.vx[v], y0 = o.vy[v];
        if (Math.abs(x0 - px) > 600 || Math.abs(y0 - py) > 600) continue;
        const dx = o.vx[v + 1] - x0, dy = o.vy[v + 1] - y0, l2 = dx * dx + dy * dy || 1e-9;
        const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / l2));
        const d = Math.hypot(x0 + t * dx - px, y0 + t * dy - py);
        if (d < bd) { bd = d; best = wi; }
      }
    }
    if (best < 0) return null;
    const gi = o.group[best];
    const token = gi < 2 ? o.tokens[best].find(t => kindOf(t) === gi) || '' : '';
    const name = o.name[best];
    const members: number[] = [];
    for (let wi = 0; wi < o.group.length; wi++) {
      if (token ? o.tokens[wi].includes(token) : name ? o.group[wi] === 2 && o.name[wi] === name : wi === best) members.push(wi);
    }
    let lenKm = 0;
    const byClass = CLASS_KEYS.map(() => 0);
    const lines: [number, number][][] = [];
    members.forEach(wi => {
      const l = this.wayLen(a, wi);
      if (!l) return;
      lenKm += l;
      this.rates[o.group[wi]]?.forEach((r, ci) => { byClass[ci] += l * r; });
      const f = o.flat[wi], line: [number, number][] = [];
      for (let k = 0; k < f.length; k += 2) line.push([f[k] / 1e5, f[k + 1] / 1e5]);
      lines.push(line);
    });
    return {
      label: token || name || 'Unnamed road', name: token ? name : '', ref: o.ref[best], group: gi,
      lenKm, ways: lines.length, distM: bd, byClass, lines
    };
  }
}

export type TrafficInspect = NonNullable<ReturnType<TrafficEngine['inspect']>>;
export type RoadInfo = NonNullable<ReturnType<TrafficEngine['road']>>;
