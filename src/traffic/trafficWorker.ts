/* Web Worker host for the traffic grid. Loads the OpenStreetMap road network
   once, fetches TomTom vector flow tiles (relative and absolute speed) for the
   grid's footprint, keeps them for the session, and answers compute / inspect /
   road requests against the snapshot. */
import { readMvt } from './mvt';
import { TrafficEngine, tileSegments, type RoadsFile, type TileSegs, type TrafficParams } from './engine';
import { httpMessage, vectorFlowUrl, type FlowStyle } from './tomtom';
import { FETCH_CONCURRENCY } from './params';

type Msg =
  | { type: 'load'; reqId: number; key: string; z: number; tiles: [number, number][]; refresh: boolean; roadsUrl: string }
  | { type: 'compute'; reqId: number; params: TrafficParams }
  | { type: 'inspect'; row: number; col: number }
  | { type: 'road'; lat: number; lng: number };

interface Cached { segs: TileSegs; bytes: number; features: number; at: number }

const post = (m: unknown, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, transfer);

const STYLES: FlowStyle[] = ['relative', 'absolute'];
const engine = new TrafficEngine();
const cache = new Map<string, Cached>();
let loaded = false;
let latestLoad = 0;
let pending: Extract<Msg, { type: 'compute' }> | null = null;
let roads: Promise<void> | null = null;

class FatalError extends Error {}

async function fetchTile(style: FlowStyle, z: number, x: number, y: number, key: string): Promise<Cached> {
  const res = await fetch(vectorFlowUrl(style, z, x, y, key));
  if (!res.ok) {
    const msg = httpMessage(res.status);
    throw res.status === 401 || res.status === 403 || res.status === 429 ? new FatalError(msg) : new Error(msg);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  const layers = readMvt(buf);
  return { segs: tileSegments(layers, z, x, y), bytes: buf.length, features: layers.reduce((s, l) => s + l.features.length, 0), at: Date.now() };
}

async function load(m: Extract<Msg, { type: 'load' }>) {
  latestLoad = m.reqId;
  roads ??= fetch(m.roadsUrl).then(r => {
    if (!r.ok) throw new Error('road network ' + r.status);
    return r.json() as Promise<RoadsFile>;
  }).then(f => engine.setRoads(f)).catch(e => { roads = null; throw e; });
  if (m.refresh) cache.clear();
  const jobs: { id: string; style: FlowStyle; x: number; y: number }[] = [];
  for (const style of STYLES) for (const [x, y] of m.tiles) jobs.push({ id: `${style}/${m.z}/${x}/${y}`, style, x, y });
  const todo = jobs.filter(j => !cache.has(j.id));
  let done = jobs.length - todo.length, failed = 0, fatal: string | null = null, next = 0;
  post({ type: 'progress', reqId: m.reqId, done, total: jobs.length });

  const worker = async () => {
    while (next < todo.length && !fatal) {
      const j = todo[next++];
      try {
        cache.set(j.id, await fetchTile(j.style, m.z, j.x, j.y, m.key));
      } catch (e) {
        if (e instanceof FatalError) fatal = e.message;
        failed++;
      }
      done++;
      if (m.reqId === latestLoad) post({ type: 'progress', reqId: m.reqId, done, total: jobs.length });
    }
  };
  await Promise.all(Array.from({ length: FETCH_CONCURRENCY }, worker));
  await roads;
  if (m.reqId !== latestLoad) return;
  if (fatal) { post({ type: 'error', message: fatal }); return; }

  const got = (style: FlowStyle) => jobs.filter(j => j.style === style).map(j => cache.get(j.id)).filter((c): c is Cached => !!c);
  const rel = got('relative'), abs = got('absolute');
  if (!rel.length) { post({ type: 'error', message: 'No TomTom flow tiles could be loaded' }); return; }
  engine.setSegments(rel.map(c => c.segs), abs.map(c => c.segs));
  loaded = true;
  const all = rel.concat(abs);
  post({
    type: 'loaded', reqId: m.reqId, tiles: m.tiles.length, requests: jobs.length, failed,
    bytes: all.reduce((s, c) => s + c.bytes, 0), features: all.reduce((s, c) => s + c.features, 0),
    segments: engine.segmentCount,
    fetchedFrom: Math.min(...all.map(c => c.at)), fetchedTo: Math.max(...all.map(c => c.at))
  });
  if (pending) { const p = pending; pending = null; handle(p); }
}

function handle(m: Msg) {
  try {
    if (m.type === 'compute') {
      if (!loaded) { pending = m; return; }
      const res = engine.compute(m.reqId, m.params);
      post(res, [res.rgba.buffer, ...Object.values(res.fields).map(f => f.buffer)]);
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
    load(m).catch(err => post({ type: 'error', message: 'Could not load TomTom traffic: ' + (err instanceof Error ? err.message : String(err)) }));
  } else handle(m);
};
