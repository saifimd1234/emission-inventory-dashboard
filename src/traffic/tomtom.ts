/* TomTom Traffic API: key lookup, web-Mercator tile maths and the three
   endpoints the traffic page uses — raster flow tiles for the map, vector
   flow tiles for the grid, and flow segment data for a clicked point. */

const API = 'https://api.tomtom.com/traffic';
const DEG = Math.PI / 180;
const STORE = 'tomtom-api-key';

/* Build-time key (VITE_TOMTOM_API_KEY in .env.local or the deploy secret),
   else one pasted into the page and kept in this browser only. */
export const BUILD_KEY: string = (import.meta.env.VITE_TOMTOM_API_KEY || '').trim();

export function storedKey() {
  try { return localStorage.getItem(STORE) || ''; } catch { return ''; }
}
export function storeKey(k: string) {
  try { if (k) localStorage.setItem(STORE, k); else localStorage.removeItem(STORE); } catch { /* private mode */ }
}

export const tileX = (lng: number, z: number) => (lng + 180) / 360 * 2 ** z;
export const tileY = (lat: number, z: number) => {
  const r = lat * DEG;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z;
};
export const tileLng = (x: number, z: number) => x / 2 ** z * 360 - 180;
export const tileLat = (y: number, z: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) / DEG;

/* Every tile touching [[south, west], [north, east]]. */
export function tilesFor(bounds: [[number, number], [number, number]], z: number): [number, number][] {
  const [[s, w], [n, e]] = bounds;
  const x0 = Math.floor(tileX(w, z)), x1 = Math.floor(tileX(e, z));
  const y0 = Math.floor(tileY(n, z)), y1 = Math.floor(tileY(s, z));
  const out: [number, number][] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push([x, y]);
  return out;
}

export type FlowStyle = 'relative' | 'absolute';

/* relative: traffic_level = current / free-flow speed, 0..1.
   absolute: traffic_level = current speed, km/h, in 1 km/h steps. */
export const vectorFlowUrl = (style: FlowStyle, z: number, x: number, y: number, key: string) =>
  `${API}/map/4/tile/flow/${style}/${z}/${x}/${y}.pbf?key=${encodeURIComponent(key)}${style === 'absolute' ? '&trafficLevelStep=1' : ''}`;

export const rasterFlowUrl = (key: string) =>
  `${API}/map/4/tile/flow/relative/{z}/{x}/{y}.png?key=${encodeURIComponent(key)}&tileSize=256&thickness=4`;

export interface FlowSegment {
  frc: string; currentSpeed: number; freeFlowSpeed: number;
  currentTravelTime: number; freeFlowTravelTime: number;
  confidence: number; roadClosure: boolean;
  coords: [number, number][];
}

export async function fetchFlowSegment(lat: number, lng: number, key: string, zoom = 14): Promise<FlowSegment> {
  const url = `${API}/services/4/flowSegmentData/absolute/${zoom}/json?key=${encodeURIComponent(key)}&point=${lat.toFixed(6)},${lng.toFixed(6)}&unit=KMPH`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(httpMessage(res.status));
  const d = (await res.json()).flowSegmentData;
  return {
    frc: d.frc, currentSpeed: d.currentSpeed, freeFlowSpeed: d.freeFlowSpeed,
    currentTravelTime: d.currentTravelTime, freeFlowTravelTime: d.freeFlowTravelTime,
    confidence: d.confidence, roadClosure: !!d.roadClosure,
    coords: (d.coordinates?.coordinate || []).map((c: { latitude: number; longitude: number }) => [c.latitude, c.longitude])
  };
}

export function httpMessage(status: number) {
  if (status === 401 || status === 403) return `TomTom rejected the API key (HTTP ${status})`;
  if (status === 429) return 'TomTom rate limit reached (HTTP 429) — wait a minute and refresh';
  if (status === 400) return 'No road found here (HTTP 400)';
  return `TomTom request failed (HTTP ${status})`;
}
