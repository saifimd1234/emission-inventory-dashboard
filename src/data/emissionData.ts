/* Vehicular emission inventory — Outer Ring Road corridor, Bengaluru.
   Dummy values in the shape of the real model: junction camera counts →
   Vahan lookup (age / fuel / BS stage) → emission factor → g per hour.
   Replace the numbers here when the survey workbook lands. */

export type SpeciesKey = 'pm25' | 'pm10' | 'nox' | 'co' | 'voc' | 'bc' | 'oc' | 'so2';
export type ClassKey = '2w' | 'car' | '3w' | 'lcv' | 'bus' | 'hcv';

export interface CorridorJunction {
  id: string; name: string; lat: number; lng: number;
  pm25: number; veh: number; heavy: number;
}

export const junctions: CorridorJunction[] = [
  { id: 'mrt', name: 'Marathahalli Bridge', lat: 12.9569, lng: 77.7011, pm25: 112, veh: 10400, heavy: 0.052 },
  { id: 'kdb', name: 'Kadubeesanahalli', lat: 12.9376, lng: 77.6952, pm25: 54, veh: 7100, heavy: 0.031 },
  { id: 'dvb', name: 'Devarabeesanahalli', lat: 12.9299, lng: 77.6848, pm25: 74, veh: 8300, heavy: 0.038 },
  { id: 'ibl', name: 'Ibblur Junction', lat: 12.9210, lng: 77.6740, pm25: 94, veh: 9200, heavy: 0.061 },
  { id: 'agr', name: 'Agara Junction', lat: 12.9224, lng: 77.6398, pm25: 86, veh: 8900, heavy: 0.047 },
  { id: 'csb', name: 'Central Silk Board', lat: 12.9176, lng: 77.6229, pm25: 128, veh: 9750, heavy: 0.074 }
];

export const species: { key: SpeciesKey; label: string; total: number; plain: string }[] = [
  { key: 'pm25', label: 'PM2.5', total: 548, plain: 'Soot fine enough to reach deep into your lungs' },
  { key: 'pm10', label: 'PM10', total: 731, plain: 'Coarser road dust and grit you feel in your throat' },
  { key: 'nox', label: 'NOx', total: 24600, plain: 'Exhaust gas that stings the airways and builds smog' },
  { key: 'co', label: 'CO', total: 41300, plain: 'Carbon monoxide — starves the blood of oxygen' },
  { key: 'voc', label: 'VOC', total: 9800, plain: 'Fuel vapour that cooks into smog in sunlight' },
  { key: 'bc', label: 'BC', total: 263, plain: 'Black carbon — the black half of soot; also warms the air' },
  { key: 'oc', label: 'OC', total: 148, plain: 'Organic carbon — the oily half of soot' },
  { key: 'so2', label: 'SO2', total: 412, plain: 'Sulphur gas from fuel — sharp smelling, irritates lungs' }
];

/* Six transport categories, counted vehicles per hour on the corridor. */
export const classes: { key: ClassKey; name: string; short: string; count: number }[] = [
  { key: '2w', name: '2-Wheeler', short: '2W', count: 26800 },
  { key: 'car', name: 'Car', short: 'Car', count: 19400 },
  { key: '3w', name: '3-Wheeler', short: '3W', count: 3600 },
  { key: 'lcv', name: 'Light commercial', short: 'LCV', count: 2050 },
  { key: 'bus', name: 'Bus', short: 'Bus', count: 1080 },
  { key: 'hcv', name: 'Heavy commercial', short: 'HCV', count: 720 }
];

/* Assumed vehicle-kilometres travelled per day, from the survey ranges. */
export const vkt: Record<ClassKey, string> = { '2w': '30–40', '3w': '150–200', car: '40–55', lcv: '~200', bus: '~400', hcv: '~200' };

/* Diurnal index for the corridor, 0–100, peaking in the evening. */
export const diurnal = [12, 8, 7, 8, 14, 26, 44, 68, 88, 96, 78, 66,
  62, 60, 58, 64, 72, 86, 100, 94, 74, 52, 34, 20];

const HEAVY_TILT: Record<SpeciesKey, number> = { nox: 3.2, bc: 3.0, pm10: 1.4, so2: 1.1, pm25: 0, oc: 0, co: -2.4, voc: -2.6 };
const avgHeavy = junctions.reduce((s, j) => s + j.heavy, 0) / junctions.length;
const pmTotal = junctions.reduce((s, j) => s + j.pm25, 0);

/* Junction share of a species: its PM2.5 share, tilted by how heavy its
   traffic mix is — Silk Board runs more freight, so more NOx and BC. */
function junctionShare(j: CorridorJunction, key: SpeciesKey) {
  const base = j.pm25 / pmTotal;
  const tilt = 1 + (HEAVY_TILT[key] || 0) * (j.heavy - avgHeavy);
  return base * Math.max(0.25, tilt);
}

export function junctionValue(j: CorridorJunction, key: SpeciesKey, total: number) {
  const norm = junctions.reduce((s, k) => s + junctionShare(k, key), 0);
  return (junctionShare(j, key) / norm) * total;
}

export const corridor = 'Outer Ring Road · Marathahalli to Central Silk Board';
export const cellSize = 200;
export const ramp = ['#a9dd7c', '#5fbe4f', '#f2c53d', '#ee8b2b', '#d8412f', '#7b1418'];
