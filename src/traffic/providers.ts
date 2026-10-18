/* Congestion fetchers, one per source, run in the traffic worker. Each plans
   its requests as jobs (cached by id for the session) and turns what comes
   back into TileSegs in the TomTom vocabulary: `traffic_level` = speed ratio
   on the relative layer, km/h on the absolute one, `road_type` a ROAD_TYPES
   name. Tiled sources are clipped to their tile, so nothing counts twice. */
import { readMvt, type MvtFeature, type MvtLayer } from './mvt';
import { tileSegments, type TileSegs } from './engine';
import { tileLat, tileLng, tileX, tileY, vectorFlowUrl, type FlowStyle } from './tomtom';
import { googleProbes, httpMessage, SOURCE, type SourceId } from './sources';
import { GOOGLE_RATIO, HERE_ROAD, hereRoadBySpeed, MAPBOX_RATIO, MAPBOX_ROAD, ROAD_TYPES } from './params';
import { toXY } from '../gis/projection';

export interface Part { rel: TileSegs | null; abs: TileSegs | null; bytes: number; features: number; at: number }
export interface Job { id: string; run: (key: string) => Promise<Part> }
type Bounds = [[number, number], [number, number]];

/* A bad key or a rate limit: stop asking this source. */
export class FatalError extends Error {}

async function get(source: SourceId, url: string, init?: RequestInit): Promise<Response | null> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    /* A rejected key often arrives without CORS headers and lands here too. */
    throw new Error(`${SOURCE[source].label} request blocked — check the key, then the network`);
  }
  if (res.status === 404 || res.status === 204) return null;   /* no data here */
  if (!res.ok) {
    const msg = httpMessage(res.status, SOURCE[source].label);
    throw res.status === 401 || res.status === 403 || res.status === 429 ? new FatalError(msg) : new Error(msg);
  }
  return res;
}

const E = 4096;
const empty = (): Part => ({ rel: null, abs: null, bytes: 0, features: 0, at: Date.now() });
const layer = (features: MvtFeature[]): MvtLayer[] => [{ name: 'flow', extent: E, features }];
/* lat/lng → units of tile (x, y) at zoom z, for clipping with tileSegments. */
const toTile = (lat: number, lng: number, z: number, x: number, y: number) => [(tileX(lng, z) - x) * E, (tileY(lat, z) - y) * E];

/* ── TomTom: vector flow tiles, relative and absolute ───────────────── */

function tomtomJobs(z: number, tiles: [number, number][]): Job[] {
  const styles: FlowStyle[] = ['relative', 'absolute'];
  return styles.flatMap(style => tiles.map(([x, y]) => ({
    id: `tomtom/${style}/${z}/${x}/${y}`,
    run: async (key: string) => {
      const res = await get('tomtom', vectorFlowUrl(style, z, x, y, key));
      if (!res) return empty();
      const buf = new Uint8Array(await res.arrayBuffer());
      const layers = readMvt(buf);
      const segs = tileSegments(layers, z, x, y);
      return { rel: style === 'relative' ? segs : null, abs: style === 'absolute' ? segs : null, bytes: buf.length, features: layers.reduce((s, l) => s + l.features.length, 0), at: Date.now() };
    }
  })));
}

/* ── Mapbox: Traffic v1 vector tiles, congestion class per road ─────── */

function mapboxJobs(z: number, tiles: [number, number][]): Job[] {
  return tiles.map(([x, y]) => ({
    id: `mapbox/${z}/${x}/${y}`,
    run: async (key: string) => {
      const res = await get('mapbox', `https://api.mapbox.com/v4/mapbox.mapbox-traffic-v1/${z}/${x}/${y}.vector.pbf?access_token=${encodeURIComponent(key)}`);
      if (!res) return empty();
      const buf = new Uint8Array(await res.arrayBuffer());
      const layers = readMvt(buf).filter(l => l.name === 'traffic');
      /* Mapbox draws each direction as its own line. */
      for (const l of layers) for (const f of l.features) {
        f.props = {
          traffic_level: MAPBOX_RATIO[String(f.props.congestion)] ?? NaN,   /* no class: skipped */
          road_type: MAPBOX_ROAD[String(f.props.class)] ?? 'Local road',
          traffic_road_coverage: 'one_side',
          road_closure: f.props.closed === 'yes'
        };
      }
      return { rel: tileSegments(layers, z, x, y), abs: null, bytes: buf.length, features: layers.reduce((s, l) => s + l.features.length, 0), at: Date.now() };
    }
  }));
}

/* ── HERE: Traffic API v7 flow for each tile's box ──────────────────── */

interface HereLink { points: { lat: number; lng: number }[]; functionalClass?: number }
interface HereResult {
  location?: { shape?: { links?: HereLink[] } };
  currentFlow?: { speed?: number; speedUncapped?: number; freeFlow?: number; traversability?: string };
}

function hereJobs(z: number, tiles: [number, number][]): Job[] {
  /* Main roads ≈ functional classes 1–4; all roads adds class 5. */
  const fc = z <= 12 ? '1,2,3,4' : '1,2,3,4,5';
  return tiles.map(([x, y]) => ({
    id: `here/${z}/${x}/${y}`,
    run: async (key: string) => {
      const w = tileLng(x, z), e = tileLng(x + 1, z), n = tileLat(y, z), s = tileLat(y + 1, z);
      const box = [w, s, e, n].map(v => v.toFixed(6)).join(',');
      const res = await get('here', `https://data.traffic.hereapi.com/v7/flow?in=bbox:${box}&locationReferencing=shape&functionalClasses=${fc}&apiKey=${encodeURIComponent(key)}`);
      if (!res) return empty();
      const text = await res.text();
      const results: HereResult[] = JSON.parse(text).results || [];
      const rel: MvtFeature[] = [], abs: MvtFeature[] = [];
      for (const r of results) {
        const cf = r.currentFlow, links = r.location?.shape?.links;
        if (!cf || !links || !(cf.freeFlow! > 0)) continue;
        const speed = cf.speedUncapped ?? cf.speed ?? 0;          /* m/s */
        const closed = cf.traversability === 'closed';
        for (const link of links) {
          const line = link.points.flatMap(p => toTile(p.lat, p.lng, z, x, y));
          if (line.length < 4) continue;
          const road_type = (link.functionalClass && HERE_ROAD[link.functionalClass]) || hereRoadBySpeed(cf.freeFlow! * 3.6);
          const base = { road_type, traffic_road_coverage: 'one_side', road_closure: closed };
          rel.push({ props: { ...base, traffic_level: Math.min(1, speed / cf.freeFlow!) }, lines: [line] });
          abs.push({ props: { ...base, traffic_level: speed * 3.6 }, lines: [line] });
        }
      }
      return { rel: tileSegments(layer(rel), z, x, y), abs: tileSegments(layer(abs), z, x, y), bytes: text.length, features: results.length, at: Date.now() };
    }
  }));
}

/* ── Google: Routes API probe routes across the grid ────────────────── */

/* Encoded polyline (precision 5) → [lat, lng][]. */
function decodePolyline(s: string) {
  const out: [number, number][] = [];
  let i = 0, lat = 0, lng = 0;
  const next = () => {
    let b, shift = 0, r = 0;
    do { b = s.charCodeAt(i++) - 63; r |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    return r & 1 ? ~(r >> 1) : r >> 1;
  };
  while (i < s.length) { lat += next(); lng += next(); out.push([lat / 1e5, lng / 1e5]); }
  return out;
}

const MAJOR_ROAD = ROAD_TYPES.findIndex(t => t.name === 'Major road');

function googleJobs(b: Bounds): Job[] {
  return googleProbes(b).map(([o, d]) => ({
    id: `google/${o.map(v => v.toFixed(4))}/${d.map(v => v.toFixed(4))}`,
    run: async (key: string) => {
      const ll = ([latitude, longitude]: [number, number]) => ({ location: { latLng: { latitude, longitude } } });
      const res = await get('google', 'https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json', 'X-Goog-Api-Key': key,
          'X-Goog-FieldMask': 'routes.polyline.encodedPolyline,routes.travelAdvisory.speedReadingIntervals'
        },
        body: JSON.stringify({
          origin: ll(o), destination: ll(d), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE',
          extraComputations: ['TRAFFIC_ON_POLYLINE'], polylineQuality: 'HIGH_QUALITY'
        })
      });
      if (!res) return empty();
      const text = await res.text();
      const route = JSON.parse(text).routes?.[0];
      const pts = route?.polyline?.encodedPolyline ? decodePolyline(route.polyline.encodedPolyline) : [];
      const xy = pts.map(([la, ln]) => toXY(la, ln));
      const segs: TileSegs = { xy: [], type: [], level: [], dirs: [], closed: [] };
      for (const iv of route?.travelAdvisory?.speedReadingIntervals || []) {
        const r = GOOGLE_RATIO[iv.speed] ?? GOOGLE_RATIO.NORMAL;
        for (let k = iv.startPolylinePointIndex ?? 0; k < (iv.endPolylinePointIndex ?? 0) && k + 1 < xy.length; k++) {
          segs.xy.push(xy[k][0], xy[k][1], xy[k + 1][0], xy[k + 1][1]);
          segs.type.push(MAJOR_ROAD); segs.level.push(r); segs.dirs.push(1); segs.closed.push(0);
        }
      }
      return { rel: segs, abs: null, bytes: text.length, features: route ? 1 : 0, at: Date.now() };
    }
  }));
}

export function planJobs(source: SourceId, z: number, tiles: [number, number][], bounds: Bounds): Job[] {
  if (source === 'tomtom') return tomtomJobs(z, tiles);
  if (source === 'mapbox') return mapboxJobs(z, tiles);
  if (source === 'here') return hereJobs(z, tiles);
  return googleJobs(bounds);
}
