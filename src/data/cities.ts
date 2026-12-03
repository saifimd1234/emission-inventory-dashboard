/* Cities the dashboard covers, and everything that differs between them:
   map centre, road and junction files, the camera corridor, its counts and
   published totals, the time-of-day profile and the fleet's engine-stage mix.
   Emission factors, stage multipliers and road-type constants are shared.

   Every count, total, profile and mix below is a placeholder in the shape of
   the real model (see docs/references/), like the Bengaluru values it sits
   beside. Delhi's corridor totals are set so its calibration factor per
   pollutant equals Bengaluru's: total = Delhi bottom-up × (Bengaluru total ÷
   Bengaluru bottom-up). */
import type { ClassKey, CorridorJunction, SpeciesKey } from './emissionData';
import type { Mix } from './inventoryData';

export type CityId = 'blr' | 'del';

export interface CityConfig {
  id: CityId;
  name: string;
  state: string;
  slug: string;                       /* file names: public/data/<slug>-roads.json */
  centre: { lat: number; lng: number };
  roadsFile: string;
  junctionsFile: string;
  corridor: { name: string; tag: string; from: string; to: string };
  defaultJunction: string;
  junctions: CorridorJunction[];      /* the six camera cells on the corridor */
  counts: Record<ClassKey, number>;   /* veh/hr on the corridor */
  totals: Record<SpeciesKey, number>; /* published corridor totals, g/hr */
  diurnal: number[];                  /* 0–100 by hour */
  mix: Record<ClassKey, Mix>;         /* fleet share by engine stage */
  fleetNote: string;
}

const BLR: CityConfig = {
  id: 'blr', name: 'Bengaluru', state: 'Karnataka', slug: 'bengaluru',
  centre: { lat: 12.9716, lng: 77.5946 },
  roadsFile: 'data/bengaluru-roads.json', junctionsFile: 'data/junctions.json',
  corridor: { name: 'Outer Ring Road', tag: 'ORR', from: 'Marathahalli', to: 'Central Silk Board' },
  defaultJunction: 'csb',
  junctions: [
    { id: 'mrt', name: 'Marathahalli Bridge', lat: 12.9569, lng: 77.7011, pm25: 112, veh: 10400, heavy: 0.052 },
    { id: 'kdb', name: 'Kadubeesanahalli', lat: 12.9376, lng: 77.6952, pm25: 54, veh: 7100, heavy: 0.031 },
    { id: 'dvb', name: 'Devarabeesanahalli', lat: 12.9299, lng: 77.6848, pm25: 74, veh: 8300, heavy: 0.038 },
    { id: 'ibl', name: 'Ibblur Junction', lat: 12.9210, lng: 77.6740, pm25: 94, veh: 9200, heavy: 0.061 },
    { id: 'agr', name: 'Agara Junction', lat: 12.9224, lng: 77.6398, pm25: 86, veh: 8900, heavy: 0.047 },
    { id: 'csb', name: 'Central Silk Board', lat: 12.9176, lng: 77.6229, pm25: 128, veh: 9750, heavy: 0.074 }
  ],
  counts: { '2w': 26800, car: 19400, '3w': 3600, lcv: 2050, bus: 1080, hcv: 720 },
  totals: { pm25: 548, pm10: 731, nox: 24600, co: 41300, voc: 9800, bc: 263, oc: 148, so2: 412 },
  diurnal: [12, 8, 7, 8, 14, 26, 44, 68, 88, 96, 78, 66, 62, 60, 58, 64, 72, 86, 100, 94, 74, 52, 34, 20],
  mix: {
    '2w': { pre: 0.21, bs4: 0.44, bs6: 0.34, cng: 0.00, ev: 0.01 },
    car: { pre: 0.12, bs4: 0.41, bs6: 0.44, cng: 0.02, ev: 0.01 },
    '3w': { pre: 0.18, bs4: 0.22, bs6: 0.09, cng: 0.49, ev: 0.02 },
    lcv: { pre: 0.26, bs4: 0.42, bs6: 0.28, cng: 0.04, ev: 0.00 },
    bus: { pre: 0.19, bs4: 0.46, bs6: 0.29, cng: 0.02, ev: 0.04 },
    hcv: { pre: 0.31, bs4: 0.45, bs6: 0.24, cng: 0.00, ev: 0.00 }
  },
  fleetNote: 'Diesel city buses and petrol / LPG / CNG autos; two-wheelers dominate the count.'
};

/* Delhi: the southern Ring Road, Dhaula Kuan to Ashram Chowk. The fleet mix
   reflects Delhi's rules in shape only: city buses and autos run on CNG or
   battery, diesel cars over 10 years and petrol over 15 are deregistered, and
   heavy goods vehicles are kept out of the city by day (more of them at night). */
const DEL: CityConfig = {
  id: 'del', name: 'Delhi', state: 'NCT of Delhi', slug: 'delhi',
  centre: { lat: 28.6139, lng: 77.2090 },
  roadsFile: 'data/delhi-roads.json', junctionsFile: 'data/delhi-junctions.json',
  corridor: { name: 'Ring Road', tag: 'Ring Rd', from: 'Dhaula Kuan', to: 'Ashram Chowk' },
  defaultJunction: 'ash',
  junctions: [
    { id: 'dkn', name: 'Dhaula Kuan', lat: 28.5918, lng: 77.1617, pm25: 64, veh: 9800, heavy: 0.046 },
    { id: 'mtb', name: 'Moti Bagh', lat: 28.5776, lng: 77.1760, pm25: 44, veh: 7400, heavy: 0.032 },
    { id: 'bcp', name: 'Bhikaji Cama Place', lat: 28.5685, lng: 77.1870, pm25: 48, veh: 8100, heavy: 0.030 },
    { id: 'aim', name: 'AIIMS', lat: 28.5672, lng: 77.2100, pm25: 62, veh: 9600, heavy: 0.038 },
    { id: 'mlc', name: 'Moolchand', lat: 28.5650, lng: 77.2370, pm25: 50, veh: 8700, heavy: 0.034 },
    { id: 'ash', name: 'Ashram Chowk', lat: 28.5726, lng: 77.2588, pm25: 52, veh: 10900, heavy: 0.058 }
  ],
  counts: { '2w': 21500, car: 24800, '3w': 4200, lcv: 2600, bus: 1450, hcv: 480 },
  totals: { pm25: 320, pm10: 492, nox: 19090, co: 32790, voc: 6990, bc: 143, oc: 93, so2: 328 },
  diurnal: [22, 18, 16, 16, 20, 30, 46, 70, 92, 100, 86, 72, 66, 64, 62, 68, 78, 92, 98, 90, 72, 54, 40, 30],
  mix: {
    '2w': { pre: 0.14, bs4: 0.42, bs6: 0.41, cng: 0.00, ev: 0.03 },
    car: { pre: 0.06, bs4: 0.36, bs6: 0.50, cng: 0.06, ev: 0.02 },
    '3w': { pre: 0.00, bs4: 0.00, bs6: 0.00, cng: 0.92, ev: 0.08 },
    lcv: { pre: 0.10, bs4: 0.34, bs6: 0.36, cng: 0.20, ev: 0.00 },
    bus: { pre: 0.00, bs4: 0.00, bs6: 0.00, cng: 0.62, ev: 0.38 },
    hcv: { pre: 0.12, bs4: 0.40, bs6: 0.48, cng: 0.00, ev: 0.00 }
  },
  fleetNote: 'CNG and electric buses, CNG autos, age limits on cars, and heavy trucks kept out by day.'
};

export const CITIES: Record<CityId, CityConfig> = { blr: BLR, del: DEL };
export const CITY_IDS = Object.keys(CITIES) as CityId[];
export const DEFAULT_CITY: CityId = 'blr';
export const isCityId = (x: unknown): x is CityId => typeof x === 'string' && x in CITIES;

export const corridorTitle = (c: CityConfig) => `${c.corridor.name} · ${c.corridor.from} to ${c.corridor.to}`;

/* Shown on the India map as next in line; not modelled yet. */
export const UPCOMING: { name: string; lat: number; lng: number; labelLeft?: boolean }[] = [
  { name: 'Mumbai', lat: 19.0760, lng: 72.8777, labelLeft: true },
  { name: 'Chennai', lat: 13.0827, lng: 80.2707 },
  { name: 'Kolkata', lat: 22.5726, lng: 88.3639 },
  { name: 'Hyderabad', lat: 17.3850, lng: 78.4867 },
  { name: 'Pune', lat: 18.5204, lng: 73.8567 },
  { name: 'Ahmedabad', lat: 23.0225, lng: 72.5714 },
  { name: 'Kanpur', lat: 26.4499, lng: 80.3319 }
];
