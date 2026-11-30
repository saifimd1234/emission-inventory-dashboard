/* Traffic and dispersion constants for the city emission grid.
   Placeholders in the shape of the real model — replace with the ATC
   counts, the classified volume survey and the agreed dispersion set. */
import type { ClassKey, SpeciesKey } from '../data/emissionData';

export const CLASS_KEYS: ClassKey[] = ['2w', 'car', '3w', 'lcv', 'bus', 'hcv'];

/* OSM road classes, index-aligned with the roads file. volume = peak-hour
   vehicles on a two-way road; one-way carriageways carry half. */
export const ROAD_CLASSES = [
  { key: 'motorway', label: 'Motorway / expressway', volume: 7000 },
  { key: 'trunk', label: 'Trunk (NH, ring roads)', volume: 5200 },
  { key: 'primary', label: 'Primary arterial', volume: 3400 },
  { key: 'secondary', label: 'Secondary', volume: 1900 },
  { key: 'tertiary', label: 'Tertiary / collector', volume: 850 }
] as const;

/* Slip roads and ramps carry a fraction of their parent class. */
export const LINK_FACTOR = 0.35;

/* Vehicle split by road class. Freight and buses keep to the arterials;
   two-wheelers and autos fill the collectors. Rows sum to 1. */
export const ROAD_SPLIT: Record<ClassKey, number>[] = [
  { '2w': 0.28, car: 0.38, '3w': 0.02, lcv: 0.12, bus: 0.06, hcv: 0.14 },
  { '2w': 0.38, car: 0.33, '3w': 0.05, lcv: 0.09, bus: 0.06, hcv: 0.09 },
  { '2w': 0.50, car: 0.31, '3w': 0.07, lcv: 0.05, bus: 0.05, hcv: 0.02 },
  { '2w': 0.56, car: 0.28, '3w': 0.09, lcv: 0.04, bus: 0.025, hcv: 0.005 },
  { '2w': 0.62, car: 0.24, '3w': 0.10, lcv: 0.03, bus: 0.01, hcv: 0.00 }
];

/* Junction class split before the heavy tilt — the corridor camera share of
   the selected city (Bengaluru: 2W 0.4995, car 0.3616, 3W 0.0671, LCV 0.0382,
   bus 0.0201, HCV 0.0134). Live bindings, set by setJunctionBaseSplit(). */
export let JUNCTION_BASE_SPLIT: Record<ClassKey, number> = { '2w': 0.4995, car: 0.3616, '3w': 0.0671, lcv: 0.0382, bus: 0.0201, hcv: 0.0134 };
export let HEAVY_BASE = 0.0335; /* bus + HCV share in the base split */
export function setJunctionBaseSplit(counts: Record<ClassKey, number>) {
  const total = CLASS_KEYS.reduce((t, c) => t + counts[c], 0);
  JUNCTION_BASE_SPLIT = Object.fromEntries(CLASS_KEYS.map(c => [c, counts[c] / total])) as Record<ClassKey, number>;
  HEAVY_BASE = JUNCTION_BASE_SPLIT.bus + JUNCTION_BASE_SPLIT.hcv;
}

export const JUNCTION = {
  queueKm: 0.35,          /* equivalent stop-go length per vehicle, both approaches */
  splatSigmaM: 120,       /* queue spill along the approaches */
  influenceRadiusM: 1000, /* busy junctions lift the volume on nearby road */
  influenceGain: 0.6,
  refVeh: 8000
};

/* Stop-go multiplier on the cruise factor at a signalised junction:
   idling and hard acceleration push CO and VOC furthest. */
export const STOP_GO: Record<SpeciesKey, number> = { pm25: 2.4, pm10: 2.8, nox: 2.0, co: 3.2, voc: 3.5, bc: 2.6, oc: 2.4, so2: 1.7 };

/* Spread multiplier on the dispersion length: coarse PM10 settles out
   near the road, CO and SO2 travel furthest. */
export const DISPERSION_MULT: Record<SpeciesKey, number> = { pm25: 1.0, pm10: 0.75, nox: 1.1, co: 1.3, voc: 1.2, bc: 0.9, oc: 1.0, so2: 1.2 };

/* Downwind tail e-folding length, metres per m/s of wind. */
export const WIND_TAIL_M_PER_MS = 150;

export const CELL_SIZES = [50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000];
export const DOMAIN_MIN_KM = 10;
export const DOMAIN_MAX_KM = 60; /* the roads file covers 60 × 60 km */
export const MAX_CELLS_PER_SIDE = 1200;

/* Colour ramp for the grid, green → yellow → orange → red → maroon. */
export const RAMP_STOPS: [number, string][] = [
  [0.00, '#2e9d4f'],
  [0.20, '#8cc63f'],
  [0.40, '#f2c53d'],
  [0.60, '#ee8b2b'],
  [0.78, '#d8412f'],
  [0.90, '#9c2a1f'],
  [1.00, '#5c0f12']
];
