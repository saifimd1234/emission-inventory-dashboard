/* TomTom emission grid engine. Pure computation, runs inside a Web Worker.

   1  Traffic    TomTom flow tiles give every road segment its speed ratio r
                 (current / free flow) and its speed v. Vehicles are estimated
                 from them — TomTom does not publish counts or vehicle types:
                   q = C · φ(r),  φ = 4r(1 − r) for r ≤ ½,  f + (1 − f)·4r(1 − r) above
                 (Greenshields, C = lanes × PCU per lane), turned into vehicles
                 of each type with the vehicle mix for that kind of road.
   2  Grid       E_cell = Σ_c VK_c,cell × EF_c
                 bottom-up: VK_c,cell the vehicle-km per hour of type c on the
                 road segments inside the cell, EF_c the constant emission
                 factor for the type. A cell carries its own traffic only.
   3  Total      E = Σ_cell E_cell = Σ_c N_c × VKT_c × EF_c   over the chosen area
                 N_c = VK_c / v vehicles of type c on the road, VKT_c = v the
                 km each travels in the hour.
   4  Road type  E_g = Σ over the segments of type g of VK × EF — an output.
                 Each TomTom segment takes the type of the OpenStreetMap way it
                 runs along: national highways / state and district highways /
                 other roads, from the way's route number; unmapped when no way
                 is near. e_g = E_g / L_g, L_g the OSM road length of the type.
   Source        r comes from the network source's segments (TomTom when it
                 has a key). Another source, or the aggregate of all, scales r
                 on each 500 m block: r' = r × R_source / R_network, where R is
                 a source's length-weighted mean ratio on the block.        */
import type { ClassKey, SpeciesKey } from '../data/emissionData';
import { CLASS_KEYS, ROAD_SPLIT } from '../gis/params';
import { gridBounds, gridGeom, toLatLng, toXY, type GridGeom } from '../gis/projection';
import { buildLut, makeScale } from '../gis/colorScale';
import type { MvtLayer } from './mvt';
import { tileLat, tileLng } from './tomtom';
import {
  CONGESTED_RATIO, FLOW_FLOOR, MATCH_M, MATCH_MIN_KM, MAX_CELLS_PER_SIDE, OSM_MATCH_COS, OSM_MATCH_M, PCU, RATIO_MIN, ROAD_GROUPS, ROAD_TYPES,
  SPLIT_GROUPS, UNKNOWN_ROAD_TYPE, designation, refTokens
} from './params';
import { NETWORK_ORDER, SOURCE_IDS, type SourceChoice, type SourceId } from './sources';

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
  area: Area | null;                    /* null: the whole grid */
  metric: Metric;
  source: SourceChoice;                  /* congestion source, or the aggregate */
  network: SourceId | null;              /* source carrying the road network */
  weights: Record<SourceId, number>;     /* per source, in the aggregate */
  /* A latitude/longitude grid (e.g. a SAFAR inventory) to also file the
     emission on, segment by segment, so its cells get exactly the traffic
     inside them. Cell centres at lat0 + r·dlat, lon0 + c·dlon. */
  target?: TargetGrid | null;
}

export interface TargetGrid { lon0: number; lat0: number; dlon: number; dlat: number; cols: number; rows: number }

/* ways: [code, flat lat/lng × 1e5, name, OSM ref when present] */
export interface RoadsFile { ways: [number, number[], string, string?][] }

/* Segments from one tile, clipped to the tile square, in local metres. */
export interface TileSegs { xy: number[]; type: number[]; level: number[]; dirs: number[]; closed: number[] }
interface SegStore { n: number; xy: Float64Array; type: Uint8Array; level: Float32Array; dirs: Uint8Array; closed: Uint8Array }

const G = ROAD_GROUPS.length;
const GS = SPLIT_GROUPS.length;   /* G road types + unmapped (index G) */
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

/* OpenStreetMap roads with their designation, in local metres. vway gives
   the way of each vertex; idx lists, per BUCKET_M square, the segments
   (by first vertex) passing through it. */
interface Osm {
  wayStart: Uint32Array; wayCount: Uint32Array; vx: Float64Array; vy: Float64Array; vway: Int32Array;
  group: Uint8Array; name: string[]; ref: string[]; tokens: string[][]; flat: number[][];
  idx: Map<number, number[]>;
}

const BUCKET_M = 100;
const bucketKey = (bx: number, by: number) => (bx + 4096) * 8192 + by + 4096;

function buildOsm(file: RoadsFile): Osm {
  const ways = file.ways;
  let nv = 0;
  for (const w of ways) nv += w[1].length / 2;
  const o: Osm = {
    wayStart: new Uint32Array(ways.length), wayCount: new Uint32Array(ways.length), vx: new Float64Array(nv), vy: new Float64Array(nv), vway: new Int32Array(nv),
    group: new Uint8Array(ways.length), name: [], ref: [], tokens: [], flat: [], idx: new Map()
  };
  let k = 0;
  ways.forEach((w, wi) => {
    o.wayStart[wi] = k; o.wayCount[wi] = w[1].length / 2;
    o.group[wi] = designation(w[3]);
    o.name.push(w[3] && w[2] === w[3] ? '' : w[2]); o.ref.push(w[3] || ''); o.tokens.push(refTokens(w[3])); o.flat.push(w[1]);
    for (let i = 0; i < w[1].length; i += 2) {
      const [x, y] = toXY(w[1][i] / 1e5, w[1][i + 1] / 1e5);
      o.vx[k] = x; o.vy[k] = y; o.vway[k] = wi; k++;
    }
  });
  /* Sampled every half bucket: a point within OSM_MATCH_M (< BUCKET_M / 2)
     of a segment always has one of its samples in the 3 × 3 buckets around it. */
  for (let wi = 0; wi < ways.length; wi++) {
    const a = o.wayStart[wi], cnt = o.wayCount[wi];
    for (let v = a; v < a + cnt - 1; v++) {
      const x0 = o.vx[v], y0 = o.vy[v], dx = o.vx[v + 1] - x0, dy = o.vy[v + 1] - y0;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (BUCKET_M / 2)));
      for (let s = 0; s <= steps; s++) {
        const key = bucketKey(Math.floor((x0 + dx * s / steps) / BUCKET_M), Math.floor((y0 + dy * s / steps) / BUCKET_M));
        const list = o.idx.get(key);
        if (!list) o.idx.set(key, [v]); else if (list[list.length - 1] !== v) list.push(v);
      }
    }
  }
  return o;
}

/* The OSM way a TomTom segment runs along: the nearest way within
   OSM_MATCH_M of its midpoint (else of its quarter points) whose direction is
   within ~45° of the segment's. −1 when there is none. */
function matchWay(o: Osm, x0: number, y0: number, x1: number, y1: number) {
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
  if (L === 0) return -1;
  for (const t of [0.5, 0.25, 0.75]) {
    const px = x0 + t * dx, py = y0 + t * dy, bx = Math.floor(px / BUCKET_M), by = Math.floor(py / BUCKET_M);
    let best = -1, bd = OSM_MATCH_M;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = o.idx.get(bucketKey(bx + i, by + j));
      if (!list) continue;
      for (const v of list) {
        const ax = o.vx[v], ay = o.vy[v], ex = o.vx[v + 1] - ax, ey = o.vy[v + 1] - ay, l2 = ex * ex + ey * ey;
        if (l2 === 0 || Math.abs(ex * dx + ey * dy) < OSM_MATCH_COS * Math.sqrt(l2) * L) continue;
        const u = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / l2));
        const d = Math.hypot(ax + u * ex - px, ay + u * ey - py);
        if (d < bd) { bd = d; best = v; }
      }
    }
    if (best >= 0) return o.vway[best];
  }
  return -1;
}

/* Walk a segment in steps of at most h metres; each step's midpoint that
   falls in a square of g is reported with its index, the step in km and the
   midpoint. */
function sampleSeg(g: GridGeom, h: number, x0: number, y0: number, x1: number, y1: number, each: (i: number, dl: number, x: number, y: number) => void) {
  const { n, cell, xmin, ymax } = g, xmax = xmin + n * cell, ymin = ymax - n * cell;
  if ((x0 < xmin && x1 < xmin) || (x0 > xmax && x1 > xmax) || (y0 < ymin && y1 < ymin) || (y0 > ymax && y1 > ymax)) return;
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
  if (L === 0) return;
  const steps = Math.ceil(L / h), dl = L / steps / 1000;
  for (let k = 0; k < steps; k++) {
    const t = (k + 0.5) / steps, x = x0 + t * dx, y = y0 + t * dy;
    const col = Math.floor((x - xmin) / cell), row = Math.floor((ymax - y) / cell);
    if (row >= 0 && row < n && col >= 0 && col < n) each(row * n + col, dl, x, y);
  }
}

const walkSegs = (st: SegStore, g: GridGeom, h: number, each: (s: number, i: number, dl: number, x: number, y: number) => void) => {
  for (let s = 0; s < st.n; s++) sampleSeg(g, h, st.xy[s * 4], st.xy[s * 4 + 1], st.xy[s * 4 + 2], st.xy[s * 4 + 3], (i, dl, x, y) => each(s, i, dl, x, y));
};
const ratioOf = (level: number) => Math.max(RATIO_MIN, Math.min(1, level));

const kindOf = (token: string) => /^N[HE]\d/.test(token) ? 0 : /^(SH\d|MDR|ODR)/.test(token) ? 1 : 2;

/* ── per-cell sums ───────────────────────────────────────────────────── */

type Field = 'W' | 'RW' | 'RINV' | 'CONG' | 'CL' | 'SPW' | 'VW' | 'WA';
const FIELDS: Field[] = ['W', 'RW', 'RINV', 'CONG', 'CL', 'SPW', 'VW', 'WA'];

/* Per cell:
     VKG[g·NC + c]  TomTom-estimated vehicle-km per hour of vehicle type c on
                    segments matched to road type g (g = G: unmapped)
     W, RW, RINV, CONG   open direction-km, Σ r·w, Σ w/r, congested direction-km
     CL      closed direction-km          SPW  Σ v_ff,assumed · r · w
     VW, WA  Σ v · w and Σ w from the absolute-speed tiles
     LEN[g]  OpenStreetMap road length of road type g, km
   per OSM way, the cells it crosses with the length in each; and wv, the
   vehicle-km matched to each OSM way in each cell (NC values per entry). */
interface WayVk { way: Int32Array; cell: Int32Array; vk: Float32Array }
interface Acc extends GridGeom {
  f: Record<Field, Float32Array>;
  vkg: Float32Array[];
  wv: WayVk;
  len: Float32Array[];
  sampStart: Uint32Array; sampCell: Int32Array; sampLen: Float32Array;
  roadCells: number;
}

/* Per source, open direction-km W and Σ r·w on each block of MATCH_M. */
interface Blocks extends GridGeom { by: Map<SourceId, { W: Float32Array; RW: Float32Array }> }

/* One source over the grid: how much road it reports, its mean speed ratio,
   and the share of the network's road it has a reading for. */
export interface SourceStat {
  id: SourceId; loaded: boolean; dirKm: number; meanRatio: number; coverage: number; weight: number; used: boolean;
}

export interface GroupResult {
  key: string;
  lenKm: number;            /* L_g in the area (0 for unmapped) */
  vk: number;               /* vehicle-km per hour on it, selected types */
  share: number;            /* E_g / E — the split that comes out of the traffic */
  emission: number;         /* E_g, g/hr */
  perKm: number;            /* e_g = E_g / L_g, g/hr per km (0 without length) */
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
  traffic: TrafficSummary;
  roadCells: number;
  network: SourceId | null;
  sources: SourceStat[];
  missing: boolean;         /* the chosen source is not loaded — the network's congestion is used */
  /* E per cell of params.target, g/hr, row 0 the southern row; null without a target */
  target: Float32Array | null;
  ms: number;
}

export class TrafficEngine {
  private src = new Map<SourceId, { rel: SegStore; abs: SegStore }>();
  private osm: Osm | null = null;
  private osmSnap = 0;
  private srcSnap = 0;
  private roadAcc: Pick<Acc, 'len' | 'sampStart' | 'sampCell' | 'sampLen' | 'roadCells'> | null = null;
  private roadKey = '';
  private blk: Blocks | null = null;
  private blkKey = '';
  private acc: Acc | null = null;
  private accKey = '';
  private match: Int32Array | null = null;   /* OSM way of each network segment, −1 unmapped */
  private adjNow: Float32Array | null = null; /* the block factors of the grid in acc */
  private matchKey = '';
  private stats: { sources: SourceStat[]; network: SourceId | null; missing: boolean } = { sources: [], network: null, missing: false };
  private last: TrafficParams | null = null;
  private area: Area = [0, 0, 0, 0];
  private lut = buildLut();

  setRoads(file: RoadsFile) { this.osm = buildOsm(file); this.osmSnap++; }

  setSource(id: SourceId, rel: TileSegs[], abs: TileSegs[]) {
    this.src.set(id, { rel: pack(rel), abs: pack(abs) });
    this.srcSnap++;
  }
  dropSource(id: SourceId) { if (this.src.delete(id)) this.srcSnap++; }
  segments(id: SourceId) { const x = this.src.get(id); return x ? x.rel.n + x.abs.n : 0; }

  /* The network source: the one asked for if loaded, else the first loaded. */
  private networkOf(p: TrafficParams) {
    if (p.network && this.src.get(p.network)?.rel.n) return p.network;
    return NETWORK_ORDER.find(id => this.src.get(id)?.rel.n) || null;
  }

  /* OpenStreetMap road length per cell, and the cells each way crosses. */
  private rasteriseRoads(g: GridGeom) {
    const N = g.n * g.n, h = Math.min(g.cell / 3, 30);
    const len = ROAD_GROUPS.map(() => new Float32Array(N));
    const o = this.osm;
    const nw = o ? o.wayStart.length : 0;
    const sampStart = new Uint32Array(nw + 1), cells: number[] = [], lens: number[] = [];
    for (let wi = 0; wi < nw; wi++) {
      sampStart[wi] = cells.length;
      const gi = o!.group[wi], a = o!.wayStart[wi], cnt = o!.wayCount[wi];
      for (let v = a; v < a + cnt - 1; v++) {
        sampleSeg(g, h, o!.vx[v], o!.vy[v], o!.vx[v + 1], o!.vy[v + 1], (i, dl) => { len[gi][i] += dl; cells.push(i); lens.push(dl); });
      }
    }
    sampStart[nw] = cells.length;
    let roadCells = 0;
    for (let i = 0; i < N; i++) if (len[0][i] + len[1][i] + len[2][i] > 0) roadCells++;
    return { len, sampStart, sampCell: Int32Array.from(cells), sampLen: Float32Array.from(lens), roadCells };
  }

  /* Every loaded source's congestion on blocks of MATCH_M over the grid. */
  private rasteriseBlocks(g: GridGeom): Blocks {
    const nb = Math.ceil(g.n * g.cell / MATCH_M);
    const bg: GridGeom = { n: nb, cell: MATCH_M, xmin: g.xmin, ymax: g.ymax };
    const by: Blocks['by'] = new Map();
    for (const [id, { rel }] of this.src) {
      const W = new Float32Array(nb * nb), RW = new Float32Array(nb * nb);
      walkSegs(rel, bg, 30, (s, i, dl) => {
        if (rel.closed[s]) return;
        const w = dl * rel.dirs[s];
        W[i] += w; RW[i] += ratioOf(rel.level[s]) * w;
      });
      by.set(id, { W, RW });
    }
    return { ...bg, by };
  }

  /* The factor on each block that turns the network's ratio into the chosen
     source's — or into the weighted mean of every source with a reading on
     the block. A single source with no reading on a block uses its
     area-wide factor against the network there. */
  private adjust(p: TrafficParams, net: SourceId, B: Blocks) {
    const N = B.by.get(net)!, nb2 = N.W.length;
    const obs = (x: { W: Float32Array }, b: number) => x.W[b] >= MATCH_MIN_KM;
    const R = (x: { W: Float32Array; RW: Float32Array }, b: number) => x.RW[b] / x.W[b];
    const sources: SourceStat[] = SOURCE_IDS.map(id => {
      const x = B.by.get(id), weight = Math.max(0, p.weights[id] ?? 1);
      if (!x) return { id, loaded: false, dirKm: 0, meanRatio: 0, coverage: 0, weight, used: false };
      let dk = 0, rw = 0, cov = 0, tot = 0;
      for (let b = 0; b < nb2; b++) {
        dk += x.W[b]; rw += x.RW[b];
        if (obs(N, b)) { tot += N.W[b]; if (obs(x, b)) cov += N.W[b]; }
      }
      return { id, loaded: true, dirKm: dk, meanRatio: dk ? rw / dk : 0, coverage: tot ? cov / tot : 0, weight, used: false };
    });
    const stat = (id: SourceId) => sources.find(x => x.id === id)!;

    let adj: Float32Array | null = null;
    if (p.source === 'aggregated') {
      adj = new Float32Array(nb2).fill(1);
      const live = sources.filter(x => x.loaded && x.weight > 0);
      live.forEach(x => { x.used = true; });
      for (let b = 0; b < nb2; b++) {
        if (!obs(N, b)) continue;
        let num = 0, den = 0;
        for (const x of live) { const d = B.by.get(x.id)!; if (obs(d, b)) { num += x.weight * R(d, b); den += x.weight; } }
        if (den > 0) adj[b] = num / den / R(N, b);
      }
    } else if (p.source !== net && B.by.has(p.source)) {
      const S = B.by.get(p.source)!;
      let a = 0, c = 0;
      for (let b = 0; b < nb2; b++) if (obs(N, b) && obs(S, b)) { a += N.W[b] * R(S, b); c += N.RW[b]; }
      const F = c > 0 ? a / c : 1;
      adj = new Float32Array(nb2).fill(1);
      for (let b = 0; b < nb2; b++) if (obs(N, b)) adj[b] = obs(S, b) ? R(S, b) / R(N, b) : F;
      stat(p.source).used = true;
    } else {
      stat(net).used = true;
    }
    return { adj, sources };
  }

  /* OSM way of every segment of a source, −1 where none runs alongside. */
  private matchSegments(st: SegStore) {
    const m = new Int32Array(st.n).fill(-1), o = this.osm;
    if (o) for (let s = 0; s < st.n; s++) if (!st.closed[s]) m[s] = matchWay(o, st.xy[s * 4], st.xy[s * 4 + 1], st.xy[s * 4 + 2], st.xy[s * 4 + 3]);
    return m;
  }

  /* Traffic per cell from the network source, its ratio scaled by adj, each
     segment's vehicle-km filed under the road type of its matched OSM way. */
  private rasteriseTraffic(g: GridGeom, net: { rel: SegStore; abs: SegStore } | null, adj: Float32Array | null, bg: GridGeom, match: Int32Array | null): Pick<Acc, 'f' | 'vkg' | 'wv'> {
    const N = g.n * g.n, h = Math.min(g.cell / 3, 30);
    const f = {} as Record<Field, Float32Array>;
    FIELDS.forEach(k => { f[k] = new Float32Array(N); });
    const vkg = SPLIT_GROUPS.flatMap(() => CLASS_KEYS.map(() => new Float32Array(N)));
    const wWay: number[] = [], wCell: number[] = [], wVk: number[] = [];
    const o = this.osm;
    const factor = (x: number, y: number) => {
      if (!adj) return 1;
      const bc = Math.floor((x - bg.xmin) / bg.cell), br = Math.floor((bg.ymax - y) / bg.cell);
      return bc >= 0 && br >= 0 && bc < bg.n && br < bg.n ? adj[br * bg.n + bc] : 1;
    };

    if (net) {
      const st = net.rel;
      walkSegs(st, g, h, (s, i, dl, x, y) => {
        const rt = ROAD_TYPES[st.type[s]], w = dl * st.dirs[s];
        if (st.closed[s]) { f.CL[i] += w; return; }
        let r = ratioOf(st.level[s]);
        if (adj) r = ratioOf(r * factor(x, y));
        const phi4 = 4 * r * (1 - r), phi = r > CONGESTED_RATIO ? FLOW_FLOOR + (1 - FLOW_FLOOR) * phi4 : phi4;
        const veh = rt.lanes * rt.capLane * phi / PCU_BAR[rt.mix] * w;   /* vehicle-km per hour */
        const mix = MIX[rt.mix];
        const way = match ? match[s] : -1, row = (way >= 0 && o ? o.group[way] : G) * NC;
        for (let c = 0; c < NC; c++) vkg[row + c][i] += veh * mix[c];
        if (way >= 0) {
          /* steps of one segment come in order, so a way's run through a cell is one entry */
          const k = wWay.length - 1;
          if (k < 0 || wWay[k] !== way || wCell[k] !== i) { wWay.push(way); wCell.push(i); for (let c = 0; c < NC; c++) wVk.push(0); }
          const base = (wWay.length - 1) * NC;
          for (let c = 0; c < NC; c++) wVk[base + c] += veh * mix[c];
        }
        f.W[i] += w; f.RW[i] += r * w; f.RINV[i] += w / r; f.SPW[i] += rt.freeFlow * r * w;
        if (r <= CONGESTED_RATIO) f.CONG[i] += w;
      });
      const ab = net.abs;
      walkSegs(ab, g, h, (s, i, dl, x, y) => {
        if (ab.closed[s]) return;
        const w = dl * ab.dirs[s];
        f.VW[i] += ab.level[s] * factor(x, y) * w; f.WA[i] += w;
      });
    }
    return { f, vkg, wv: { way: Int32Array.from(wWay), cell: Int32Array.from(wCell), vk: Float32Array.from(wVk) } };
  }

  private geometry(p: TrafficParams): Acc {
    const g = gridGeom(p.domainKm, p.cellM, MAX_CELLS_PER_SIDE);
    const gk = p.domainKm + '|' + p.cellM;
    if (!this.roadAcc || this.roadKey !== this.osmSnap + '|' + gk) { this.roadAcc = this.rasteriseRoads(g); this.roadKey = this.osmSnap + '|' + gk; }
    if (!this.blk || this.blkKey !== this.srcSnap + '|' + gk) { this.blk = this.rasteriseBlocks(g); this.blkKey = this.srcSnap + '|' + gk; }
    const net = this.networkOf(p);
    const missing = p.source !== 'aggregated' && !this.src.has(p.source);
    const choice: SourceChoice | null = missing ? net : p.source;
    const mk = this.osmSnap + '|' + this.srcSnap + '|' + net;
    if (this.matchKey !== mk) { this.match = net ? this.matchSegments(this.src.get(net)!.rel) : null; this.matchKey = mk; }
    const key = this.osmSnap + '|' + this.blkKey + '|' + net + '|' + choice + (choice === 'aggregated' ? '|' + JSON.stringify(p.weights) : '');
    if (!this.acc || key !== this.accKey) {
      const { adj, sources } = net && choice ? this.adjust({ ...p, source: choice }, net, this.blk) : { adj: null, sources: [] as SourceStat[] };
      this.stats = { sources, network: net, missing };
      this.adjNow = adj;
      this.acc = { ...g, ...this.rasteriseTraffic(g, net ? this.src.get(net)! : null, adj, this.blk, this.match), ...this.roadAcc };
      this.accKey = key;
    }
    /* A missing source falls back to the network's grid, which may be cached. */
    this.stats = { ...this.stats, missing };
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

  /* The emission on a latitude/longitude grid, filed straight from the road
     segments: each step of at most STEP_M metres goes to the target cell
     under its midpoint, so a cell holds the traffic inside its own edges
     and nothing from its neighbours. The vehicles, mixes and factors are the
     ones the metric grid uses, so both grids sum to the same total over the
     same roads. */
  private onTarget(p: TrafficParams, t: TargetGrid): Float32Array {
    const out = new Float32Array(t.cols * t.rows);
    const net = this.networkOf(p), st = net ? this.src.get(net)!.rel : null;
    if (!st) return out;
    const STEP_M = 20, bg = this.blk!, adj = this.adjNow;
    const on = CLASS_KEYS.map(c => p.vehicle === 'all' || p.vehicle === c);
    const k = CLASS_KEYS.map((c, ci) => on[ci] ? p.classScale[c] * p.ef[c] : 0);
    /* g per vehicle-km of each mix row, for the selected types */
    const gPerVk = MIX.map(row => row.reduce((s, x, ci) => s + x * k[ci], 0));
    const w0 = t.lon0 - t.dlon / 2, s0 = t.lat0 - t.dlat / 2;
    for (let s = 0; s < st.n; s++) {
      if (st.closed[s]) continue;
      const x0 = st.xy[s * 4], y0 = st.xy[s * 4 + 1], x1 = st.xy[s * 4 + 2], y1 = st.xy[s * 4 + 3];
      const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
      if (L === 0) continue;
      const rt = ROAD_TYPES[st.type[s]], steps = Math.ceil(L / STEP_M), dl = L / steps / 1000;
      for (let q = 0; q < steps; q++) {
        const f = (q + 0.5) / steps, x = x0 + f * dx, y = y0 + f * dy;
        let r = ratioOf(st.level[s]);
        if (adj) {
          const bc = Math.floor((x - bg.xmin) / bg.cell), br = Math.floor((bg.ymax - y) / bg.cell);
          if (bc >= 0 && br >= 0 && bc < bg.n && br < bg.n) r = ratioOf(r * adj[br * bg.n + bc]);
        }
        const phi4 = 4 * r * (1 - r), phi = r > CONGESTED_RATIO ? FLOW_FLOOR + (1 - FLOW_FLOOR) * phi4 : phi4;
        const veh = rt.lanes * rt.capLane * phi / PCU_BAR[rt.mix] * dl * st.dirs[s];
        const [lat, lng] = toLatLng(x, y);
        const c = Math.floor((lng - w0) / t.dlon), rr = Math.floor((lat - s0) / t.dlat);
        if (c >= 0 && c < t.cols && rr >= 0 && rr < t.rows) out[rr * t.cols + c] += veh * gPerVk[rt.mix];
      }
    }
    return out;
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
    const ef = CLASS_KEYS.map(c => p.ef[c]);

    const fields: TrafficResult['fields'] = {
      emission: new Float32Array(N), roadtype: new Float32Array(N).fill(-1), vehicles: new Float32Array(N),
      congestion: new Float32Array(N).fill(-1), length: new Float32Array(N), speed: new Float32Array(N).fill(-1)
    };

    /* Each cell from its own traffic: E_cell = Σ_c VK_c,cell · EF_c. The area
       sums of the same numbers give the vehicle-type and road-type tables, so
       every table adds back to the cells. */
    const vkC = CLASS_KEYS.map(() => 0), nC = CLASS_KEYS.map(() => 0), L = ROAD_GROUPS.map(() => 0);
    const gVk = SPLIT_GROUPS.map(() => 0), gE = SPLIT_GROUPS.map(() => 0);
    const T = { W: 0, RW: 0, RINV: 0, CONG: 0, CL: 0, VW: 0, WA: 0 };
    let peak = 0, vpeak = 0;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const i = r * n + c;
      const v = TrafficEngine.speedAt(a, i), vs = Math.max(v, 3);
      let nSel = 0, e = 0;
      for (let gi = 0; gi < GS; gi++) for (let ci = 0; ci < NC; ci++) {
        const x = a.vkg[gi * NC + ci][i] * scale[ci];
        if (!x) continue;
        vkC[ci] += x; nC[ci] += x / vs;
        if (!on[ci]) continue;
        const ex = x * ef[ci];
        nSel += x / vs; e += ex; gVk[gi] += x; gE[gi] += ex;
      }
      fields.vehicles[i] = nSel; fields.emission[i] = e;
      if (e > peak) peak = e;
      if (nSel > vpeak) vpeak = nSel;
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
    const classes: ClassResult[] = CLASS_KEYS.map((c, ci) => ({ n: nC[ci], vk: vkC[ci], ef: ef[ci], emission: vkC[ci] * ef[ci] }));
    const total = classes.reduce((s, x, ci) => s + (on[ci] ? x.emission : 0), 0);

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
    const groups: GroupResult[] = SPLIT_GROUPS.map((gr, gi) => {
      const lenKm = gi < G ? L[gi] : 0, names = gi < G ? byName[gi] : new Map<string, number>();
      return {
        key: gr.key, lenKm, vk: gVk[gi], share: total > 0 ? gE[gi] / total : 0, emission: gE[gi], perKm: lenKm > 0 ? gE[gi] / lenKm : 0,
        roads: [...names.entries()].sort((x, y) => y[1] - x[1]).slice(0, 6).map(([name, lenKm]) => ({ name, lenKm })),
        roadCount: names.size
      };
    });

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
      groups, classes, total,
      traffic: {
        meanSpeed, freeFlow: meanRatio > 0 ? meanSpeed / meanRatio : 0,
        congestionLevel: T.W ? T.RINV / T.W - 1 : 0, congestedShare: T.W ? T.CONG / T.W : 0, closedKm: T.CL, dirKm: T.W + T.CL
      },
      roadCells: a.roadCells, ...this.stats, target: p.target ? this.onTarget(p, p.target) : null,
      ms: Math.round(performance.now() - t0)
    };
  }

  /* One cell: its vehicle-km by road type and vehicle type × emission factor,
     and the traffic in it. */
  inspect(row: number, col: number) {
    const a = this.acc, p = this.last;
    if (!a || !p || row < 0 || col < 0 || row >= a.n || col >= a.n) return null;
    const i = row * a.n + col;
    const v = TrafficEngine.speedAt(a, i), vs = Math.max(v, 3);
    const [lat, lng] = toLatLng(a.xmin + (col + 0.5) * a.cell, a.ymax - (row + 0.5) * a.cell);
    const groups = SPLIT_GROUPS.map((_, gi) => {
      const vk = CLASS_KEYS.map((c, ci) => a.vkg[gi * NC + ci][i] * p.classScale[c]);
      return { lenKm: gi < G ? a.len[gi][i] : 0, vk, e: vk.map((x, ci) => x * p.ef[CLASS_KEYS[ci]]) };   /* per vehicle type */
    });
    const vk = CLASS_KEYS.map((_, ci) => groups.reduce((s, g) => s + g.vk[ci], 0));
    return {
      row, col, lat, lng, inArea: this.inArea(i),
      groups,                            /* SPLIT_GROUPS order */
      vehicles: vk.map(x => x / vs),
      vk,
      speed: v >= 0 ? v : null, measured: a.f.WA[i] > 0,
      congestion: a.f.W[i] > 0 ? 1 - a.f.RW[i] / a.f.W[i] : null
    };
  }

  /* The road nearest a point (≤ 80 m): every OSM way with the same route
     number — or, for other roads, the same name — its length in the area,
     and the emission of the traffic matched to it there. */
  road(lat: number, lng: number) {
    const a = this.acc, o = this.osm, p = this.last;
    if (!a || !o || !p) return null;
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
    const byClass = CLASS_KEYS.map(() => 0), vkByClass = CLASS_KEYS.map(() => 0);
    const isMember = new Set(members), { wv } = a;
    for (let k = 0; k < wv.way.length; k++) {
      if (!isMember.has(wv.way[k]) || !this.inArea(wv.cell[k])) continue;
      CLASS_KEYS.forEach((c, ci) => {
        const x = wv.vk[k * NC + ci] * p.classScale[c];
        vkByClass[ci] += x; byClass[ci] += x * p.ef[c];
      });
    }
    const lines: [number, number][][] = [];
    members.forEach(wi => {
      const l = this.wayLen(a, wi);
      if (!l) return;
      lenKm += l;
      const f = o.flat[wi], line: [number, number][] = [];
      for (let k = 0; k < f.length; k += 2) line.push([f[k] / 1e5, f[k + 1] / 1e5]);
      lines.push(line);
    });
    return {
      label: token || name || 'Unnamed road', name: token ? name : '', ref: o.ref[best], group: gi,
      lenKm, ways: lines.length, distM: bd, byClass, vkByClass, lines
    };
  }
}

export type TrafficInspect = NonNullable<ReturnType<TrafficEngine['inspect']>>;
export type RoadInfo = NonNullable<ReturnType<TrafficEngine['road']>>;
