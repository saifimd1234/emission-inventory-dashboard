/* Web Worker host for the grid engine. Loads the road network and the
   junction list once, then answers compute / inspect / compare requests. */
import { selectCity } from '../data/selectCity';
import type { CityId } from '../data/cities';
import { GridEngine, type Baseline, type JunctionSpec, type ModelParams, type RoadsFile, type ViewParams } from './engine';

type Msg =
  | { type: 'init'; city: CityId; roadsUrl: string; junctionsUrl: string }
  | { type: 'compute'; reqId: number; model: ModelParams; baseline: Baseline | null; view: ViewParams }
  | { type: 'inspect'; reqId: number; row: number; col: number }
  | { type: 'area'; reqId: number; area: [number, number, number, number] }
  | { type: 'compare'; reqId: number; model: ModelParams; sizes: number[] };

const post = (m: unknown, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, transfer);

let engine: GridEngine | null = null;
let pending: Msg | null = null;

function handle(m: Msg) {
  if (!engine) { if (m.type === 'compute') pending = m; return; }
  try {
    if (m.type === 'compute') {
      const res = engine.compute(m.reqId, m.model, m.baseline, m.view);
      const transfer: Transferable[] = [res.values.buffer, res.rgba.buffer];
      if (res.baseValues && res.baseValues.buffer !== res.values.buffer) transfer.push(res.baseValues.buffer);
      post(res, transfer);
    } else if (m.type === 'inspect') {
      post({ type: 'inspect', reqId: m.reqId, result: engine.inspect(m.row, m.col) });
    } else if (m.type === 'area') {
      post({ type: 'area', reqId: m.reqId, result: engine.areaStats(m.area[0], m.area[1], m.area[2], m.area[3]) });
    } else if (m.type === 'compare') {
      post({ type: 'compare', reqId: m.reqId, rows: engine.compare(m.model, m.sizes) });
    }
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
}

self.onmessage = async (e: MessageEvent<Msg>) => {
  const m = e.data;
  if (m.type !== 'init') return handle(m);
  selectCity(m.city);
  try {
    const [roads, junc] = await Promise.all([
      fetch(m.roadsUrl).then(r => { if (!r.ok) throw new Error('roads ' + r.status); return r.json() as Promise<RoadsFile>; }),
      fetch(m.junctionsUrl).then(r => { if (!r.ok) throw new Error('junctions ' + r.status); return r.json() as Promise<{ junctions: JunctionSpec[] }>; })
    ]);
    engine = new GridEngine(roads, junc.junctions);
    post({
      type: 'ready',
      junctions: engine.junctions.map(j => ({ id: j.id, name: j.name, lat: j.lat, lng: j.lng, veh: j.veh, heavy: j.heavy, corridor: !!j.corridor, snapM: j.snapM, road: j.road })),
      ways: roads.ways.length
    });
    if (pending) { const p = pending; pending = null; handle(p); }
  } catch (err) {
    post({ type: 'error', message: 'Could not load map data: ' + (err instanceof Error ? err.message : String(err)) });
  }
};
