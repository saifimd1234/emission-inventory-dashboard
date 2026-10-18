/* Congestion data sources for the traffic page: what each provider gives,
   its key, and where the key comes from. Every source is read as a speed
   ratio r = current / free-flow speed on the roads it covers; one of them,
   the network source, also supplies the road network the vehicles are
   estimated on. See docs/congestion-data-sources.md. */
import { GOOGLE_PROBE_KM } from './params';

export type SourceId = 'tomtom' | 'here' | 'mapbox' | 'google';
export type SourceChoice = SourceId | 'aggregated';

export interface SourceDef {
  id: SourceId;
  label: string;
  /* can carry the road network: covers every road at once, not just probe routes */
  network: boolean;
  env: string;
  keyName: string;
  signup: string;
  data: string;
  attribution: string;
}

export const SOURCES: SourceDef[] = [
  {
    id: 'tomtom', label: 'TomTom', network: true, env: 'VITE_TOMTOM_API_KEY', keyName: 'API key',
    signup: 'https://developer.tomtom.com', attribution: 'Traffic © TomTom',
    data: 'Vector flow tiles: speed ratio and speed on every road segment'
  },
  {
    id: 'here', label: 'HERE', network: true, env: 'VITE_HERE_API_KEY', keyName: 'API key',
    signup: 'https://platform.here.com', attribution: 'Traffic © HERE',
    data: 'Traffic API v7 flow: speed, free-flow speed and jam factor per road'
  },
  {
    id: 'mapbox', label: 'Mapbox', network: true, env: 'VITE_MAPBOX_TOKEN', keyName: 'access token',
    signup: 'https://account.mapbox.com', attribution: 'Traffic © Mapbox',
    data: 'Traffic v1 vector tiles: congestion class (low → severe) per road'
  },
  {
    id: 'google', label: 'Google', network: false, env: 'VITE_GOOGLE_MAPS_API_KEY', keyName: 'API key',
    signup: 'https://console.cloud.google.com/google/maps-apis', attribution: 'Traffic © Google',
    data: 'Routes API: traffic speed class along probe routes across the grid'
  }
];

export const SOURCE: Record<SourceId, SourceDef> = Object.fromEntries(SOURCES.map(s => [s.id, s])) as Record<SourceId, SourceDef>;
export const SOURCE_IDS = SOURCES.map(s => s.id);
/* Which source carries the road network when several have a key. */
export const NETWORK_ORDER: SourceId[] = ['tomtom', 'here', 'mapbox'];

export const choiceLabel = (c: SourceChoice) => c === 'aggregated' ? 'Aggregated' : SOURCE[c].label;

/* Build-time keys (VITE_* in .env.local or the deploy secrets), else one
   pasted into the page and kept in this browser only. */
export const BUILD_KEYS: Record<SourceId, string> = {
  tomtom: (import.meta.env.VITE_TOMTOM_API_KEY || '').trim(),
  here: (import.meta.env.VITE_HERE_API_KEY || '').trim(),
  mapbox: (import.meta.env.VITE_MAPBOX_TOKEN || '').trim(),
  google: (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim()
};

/* TomTom keeps the storage name it had before the other sources existed. */
const storeName = (id: SourceId) => id === 'tomtom' ? 'tomtom-api-key' : id + '-api-key';

export function storedKey(id: SourceId) {
  try { return localStorage.getItem(storeName(id)) || ''; } catch { return ''; }
}
export function storeKey(id: SourceId, k: string) {
  try { if (k) localStorage.setItem(storeName(id), k); else localStorage.removeItem(storeName(id)); } catch { /* private mode */ }
}
export const initialKeys = () =>
  Object.fromEntries(SOURCE_IDS.map(id => [id, BUILD_KEYS[id] || storedKey(id)])) as Record<SourceId, string>;

/* The network source for a set of keys: the first in NETWORK_ORDER with one. */
export const networkFor = (keys: Record<SourceId, string>) => NETWORK_ORDER.find(id => !!keys[id]) || null;

/* The sources a choice needs loaded: the network plus the chosen one, or every
   source with a key for the aggregate. */
export function neededSources(choice: SourceChoice, keys: Record<SourceId, string>): SourceId[] {
  const net = networkFor(keys);
  if (!net) return [];
  if (choice === 'aggregated') return SOURCE_IDS.filter(id => !!keys[id]);
  return keys[choice] && choice !== net ? [net, choice] : [net];
}

/* Routes between neighbouring points of a lattice over the grid, along its
   rows (west → east) and columns (south → north). Google only reports traffic on the routes asked
   for, so it is a congestion sample, never the road network. */
export function googleProbes(b: [[number, number], [number, number]]): [[number, number], [number, number]][] {
  const [[s, w], [n, e]] = b;
  const latKm = 111.32, lngKm = 111.32 * Math.cos((s + n) / 2 * Math.PI / 180);
  const rows = Math.max(2, Math.round((n - s) * latKm / GOOGLE_PROBE_KM)), cols = Math.max(2, Math.round((e - w) * lngKm / GOOGLE_PROBE_KM));
  const pt = (i: number, j: number): [number, number] => [s + (n - s) * (i + 0.5) / rows, w + (e - w) * (j + 0.5) / cols];
  const out: [[number, number], [number, number]][] = [];
  for (let i = 0; i < rows; i++) for (let j = 0; j + 1 < cols; j++) out.push([pt(i, j), pt(i, j + 1)]);
  for (let j = 0; j < cols; j++) for (let i = 0; i + 1 < rows; i++) out.push([pt(i, j), pt(i + 1, j)]);
  return out;
}

export function httpMessage(status: number, name = 'TomTom') {
  if (status === 401 || status === 403) return `${name} rejected the key (HTTP ${status})`;
  if (status === 429) return `${name} rate limit reached (HTTP 429) — wait a minute and refresh`;
  if (status === 400) return name === 'TomTom' ? 'No road found here (HTTP 400)' : `${name} rejected the request (HTTP 400)`;
  return `${name} request failed (HTTP ${status})`;
}
