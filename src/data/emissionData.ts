/* Vehicular emission inventory for the selected city's camera corridor.
   Dummy values in the shape of the real model: junction camera counts →
   Vahan lookup (age / fuel / BS stage) → emission factor → g per hour.
   The per-city numbers live in ./cities.ts; the exports below that depend on
   the city are live bindings, reassigned by setCityEmissionData() when the
   city changes (see ./selectCity.ts). */
import { CITIES, corridorTitle, DEFAULT_CITY, type CityConfig } from './cities';

export type SpeciesKey = 'pm25' | 'pm10' | 'nox' | 'co' | 'voc' | 'bc' | 'oc' | 'so2';
export type ClassKey = '2w' | 'car' | '3w' | 'lcv' | 'bus' | 'hcv';

export interface CorridorJunction {
  id: string; name: string; lat: number; lng: number;
  pm25: number; veh: number; heavy: number;
}

const SPECIES: { key: SpeciesKey; label: string; plain: string }[] = [
  { key: 'pm25', label: 'PM2.5', plain: 'Soot fine enough to reach deep into your lungs' },
  { key: 'pm10', label: 'PM10', plain: 'Coarser road dust and grit you feel in your throat' },
  { key: 'nox', label: 'NOx', plain: 'Exhaust gas that stings the airways and builds smog' },
  { key: 'co', label: 'CO', plain: 'Carbon monoxide — starves the blood of oxygen' },
  { key: 'voc', label: 'VOC', plain: 'Fuel vapour that cooks into smog in sunlight' },
  { key: 'bc', label: 'BC', plain: 'Black carbon — the black half of soot; also warms the air' },
  { key: 'oc', label: 'OC', plain: 'Organic carbon — the oily half of soot' },
  { key: 'so2', label: 'SO2', plain: 'Sulphur gas from fuel — sharp smelling, irritates lungs' }
];

const CLASSES: { key: ClassKey; name: string; short: string }[] = [
  { key: '2w', name: '2-Wheeler', short: '2W' },
  { key: 'car', name: 'Car', short: 'Car' },
  { key: '3w', name: '3-Wheeler', short: '3W' },
  { key: 'lcv', name: 'Light commercial', short: 'LCV' },
  { key: 'bus', name: 'Bus', short: 'Bus' },
  { key: 'hcv', name: 'Heavy commercial', short: 'HCV' }
];

/* ── city-dependent (live bindings) ─────────────────────────────────── */
export let junctions: CorridorJunction[] = [];
/* total = the published corridor figure for the hour, g/hr. */
export let species: { key: SpeciesKey; label: string; total: number; plain: string }[] = [];
/* Six transport categories, counted vehicles per hour on the corridor. */
export let classes: { key: ClassKey; name: string; short: string; count: number }[] = [];
/* Diurnal index for the corridor, 0–100. */
export let diurnal: number[] = [];
export let corridor = '';

export function setCityEmissionData(c: CityConfig) {
  junctions = c.junctions;
  species = SPECIES.map(s => ({ ...s, total: c.totals[s.key] }));
  classes = CLASSES.map(k => ({ ...k, count: c.counts[k.key] }));
  diurnal = c.diurnal;
  corridor = corridorTitle(c);
}
setCityEmissionData(CITIES[DEFAULT_CITY]);

/* Assumed vehicle-kilometres travelled per day, from the survey ranges. */
export const vkt: Record<ClassKey, string> = { '2w': '30–40', '3w': '150–200', car: '40–55', lcv: '~200', bus: '~400', hcv: '~200' };

const HEAVY_TILT: Record<SpeciesKey, number> = { nox: 3.2, bc: 3.0, pm10: 1.4, so2: 1.1, pm25: 0, oc: 0, co: -2.4, voc: -2.6 };

/* Junction share of a species: its PM2.5 share, tilted by how heavy its
   traffic mix is — a freight-heavy junction gets more NOx and BC. */
function junctionShare(j: CorridorJunction, key: SpeciesKey) {
  const avgHeavy = junctions.reduce((s, x) => s + x.heavy, 0) / junctions.length;
  const pmTotal = junctions.reduce((s, x) => s + x.pm25, 0);
  const base = j.pm25 / pmTotal;
  const tilt = 1 + (HEAVY_TILT[key] || 0) * (j.heavy - avgHeavy);
  return base * Math.max(0.25, tilt);
}

export function junctionValue(j: CorridorJunction, key: SpeciesKey, total: number) {
  const norm = junctions.reduce((s, k) => s + junctionShare(k, key), 0);
  return (junctionShare(j, key) / norm) * total;
}

export const cellSize = 200;
export const ramp = ['#a9dd7c', '#5fbe4f', '#f2c53d', '#ee8b2b', '#d8412f', '#7b1418'];
