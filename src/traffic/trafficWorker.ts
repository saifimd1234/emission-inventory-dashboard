/* Web Worker host for the traffic grid. Loads the OpenStreetMap road network
   once, fetches each congestion source the page needs for the grid's
   footprint (TomTom flow tiles, HERE flow, Mapbox traffic tiles, Google
   probe routes), keeps every response for the session, and answers compute /
   inspect / road requests against the snapshot. */
import { selectCity } from '../data/selectCity';
import { setCentre } from '../gis/projection';
import type { CityId } from '../data/cities';
import { TrafficEngine, type RoadsFile, type TileSegs, type TrafficParams } from './engine';
import { FatalError, planJobs, type Part } from './providers';
import { SOURCE, type SourceId } from './sources';
import { FETCH_CONCURRENCY } from './params';

type Bounds = [[number, number], [number, number]];
type Msg =
  /* roadsUrl null: no OpenStreetMap roads (every segment is unmapped, which
     only affects the road-type split). centre: the grid's centre when it is
     not the city's, e.g. a SAFAR domain. A worker keeps one centre for its
     life, since loaded tiles are stored in its local metres. */
  | { type: 'load'; reqId: number; need: { id: SourceId; key: string }[]; z: number; tiles: [number, number][]; bounds: Bounds; refresh: boolean; roadsUrl: string | null; city: CityId; centre?: { lat: number; lng: number } }
  | { type: 'compute'; reqId: number; params: TrafficParams }
  | { type: 'inspect'; row: number; col: number }
  | { type: 'road'; lat: number; lng: number };

/* What one source's load gave, for the page. */
export interface SourceLoad {
  id: SourceId; requests: number; failed: number; bytes: number; features: number; segments: number;
  fetchedFrom: number; fetchedTo: number; error: string;
}

const post = (m: unknown, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, transfer);

const engine = new TrafficEngine();
const cache = new Map<string, Part>();
let loaded = false;
let loading = 0;
let latestLoad = 0;
let pending: Extract<Msg, { type: 'compute' }> | null = null;
let roads: Promise<void> | null = null;

async function load(m: Extract<Msg, { type: 'load' }>) {
  latestLoad = m.reqId;
  selectCity(m.city);
  if (m.centre) setCentre(m.centre, 'Grid');
  const url = m.roadsUrl;
  roads ??= (url
    ? fetch(url).then(r => {
      if (!r.ok) throw new Error('road network ' + r.status);
      return r.json() as Promise<RoadsFile>;
    })
    : Promise.resolve<RoadsFile>({ ways: [] })
  ).then(f => engine.setRoads(f)).catch(e => { roads = null; throw e; });
  if (m.refresh) cache.clear();

  const jobs = m.need.flatMap(({ id, key }) => planJobs(id, m.z, m.tiles, m.bounds).map(j => ({ ...j, source: id, key })));
  const todo = jobs.filter(j => !cache.has(j.id));
  const fatal = new Map<SourceId, string>(), failed = new Map<SourceId, number>(), lastError = new Map<SourceId, string>();
  let done = jobs.length - todo.length, next = 0;
  post({ type: 'progress', reqId: m.reqId, done, total: jobs.length });

  const worker = async () => {
    while (next < todo.length) {
      const j = todo[next++];
      if (!fatal.has(j.source)) {
        try {
          cache.set(j.id, await j.run(j.key));
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (e instanceof FatalError) fatal.set(j.source, msg);
          lastError.set(j.source, msg);
          failed.set(j.source, (failed.get(j.source) || 0) + 1);
        }
      } else failed.set(j.source, (failed.get(j.source) || 0) + 1);
      done++;
      if (m.reqId === latestLoad) post({ type: 'progress', reqId: m.reqId, done, total: jobs.length });
    }
  };
  await Promise.all(Array.from({ length: FETCH_CONCURRENCY }, worker));
  await roads;
  if (m.reqId !== latestLoad) return;

  const sources: SourceLoad[] = m.need.map(({ id }) => {
    const parts = jobs.filter(j => j.source === id).map(j => cache.get(j.id)).filter((c): c is Part => !!c);
    const rel = parts.map(p => p.rel).filter((x): x is TileSegs => !!x);
    const abs = parts.map(p => p.abs).filter((x): x is TileSegs => !!x);
    const any = rel.some(t => t.type.length > 0);
    const error = fatal.get(id) || (!any ? lastError.get(id) || `No ${SOURCE[id].label} traffic in this area` : '');
    if (fatal.has(id) || !any) engine.dropSource(id); else engine.setSource(id, rel, abs);
    const at = parts.map(p => p.at);
    return {
      id, requests: jobs.filter(j => j.source === id).length, failed: failed.get(id) || 0,
      bytes: parts.reduce((s, p) => s + p.bytes, 0), features: parts.reduce((s, p) => s + p.features, 0),
      segments: engine.segments(id), fetchedFrom: at.length ? Math.min(...at) : 0, fetchedTo: at.length ? Math.max(...at) : 0, error
    };
  });
  /* Nothing to estimate vehicles on: every source that can carry the road
     network failed. The engine falls back to the next one that loaded. */
  if (!sources.some(x => SOURCE[x.id].network && !x.error)) {
    post({ type: 'error', message: sources.find(x => x.error)?.error || 'No congestion source' });
    return;
  }
  loaded = true;
  post({ type: 'loaded', reqId: m.reqId, tiles: m.tiles.length, sources });
}

function handle(m: Msg) {
  try {
    if (m.type === 'compute') {
      if (!loaded || loading) { pending = m; return; }
      const res = engine.compute(m.reqId, m.params);
      post(res, [res.rgba.buffer, ...Object.values(res.fields).map(f => f.buffer), ...(res.target ? [res.target.buffer] : [])]);
    } else if (m.type === 'inspect') {
      post({ type: 'inspect', result: engine.inspect(m.row, m.col) });
    } else if (m.type === 'road') {
      post({ type: 'road', result: engine.road(m.lat, m.lng) });
    }
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
}

self.onmessage = (e: MessageEvent<Msg>) => {
  const m = e.data;
  if (m.type === 'load') {
    loading++;
    load(m)
      .catch(err => post({ type: 'error', message: 'Could not load traffic: ' + (err instanceof Error ? err.message : String(err)) }))
      .finally(() => {
        loading--;
        if (!loading && pending) { const p = pending; pending = null; handle(p); }
      });
  } else handle(m);
};
