/* Road traffic constants for the TomTom congestion grid. Placeholders in the
   shape of the real model — replace with the lane inventory, the ATC counts
   and the agreed speed-dependent emission curves. */
import type { ClassKey, SpeciesKey } from '../data/emissionData';

export type GroupKey = 'primary' | 'secondary' | 'tertiary';

/* The three road classes the analysis reports on. `split` is the row of
   ROAD_SPLIT (src/gis/params.ts) used for the vehicle mix, so both maps
   share one set of class splits. */
export const GROUPS: { key: GroupKey; label: string; note: string; split: number; freeFlow: number }[] = [
  { key: 'primary', label: 'Primary', note: 'NH, ORR and major arterials · TomTom FRC 0–2', split: 2, freeFlow: 50 },
  { key: 'secondary', label: 'Secondary', note: 'Secondary and connecting roads · FRC 3–4', split: 3, freeFlow: 38 },
  { key: 'tertiary', label: 'Tertiary', note: 'Collectors and local streets · FRC 5–7', split: 4, freeFlow: 26 }
];

/* TomTom `road_type` values in the flow tiles, FRC order. lanes are per
   direction (an average — 1.5 is a road that is two lanes a side in places);
   capLane is PCU per lane per hour at capacity, lower on local streets for
   parking and side friction; volume is the
   two-way peak-hour count used by the "road-class counts" mode (the first
   five match the QGIS map's road classes); freeFlow (km/h) stands in only
   where the absolute-speed tile has no segment. */
export const ROAD_TYPES = [
  { name: 'Motorway', group: 0, lanes: 3, capLane: 2000, volume: 7000, freeFlow: 70 },
  { name: 'International road', group: 0, lanes: 3, capLane: 1800, volume: 5200, freeFlow: 60 },
  { name: 'Major road', group: 0, lanes: 2, capLane: 1800, volume: 3400, freeFlow: 50 },
  { name: 'Secondary road', group: 1, lanes: 1.5, capLane: 1500, volume: 1900, freeFlow: 42 },
  { name: 'Connecting road', group: 1, lanes: 1, capLane: 1400, volume: 1300, freeFlow: 36 },
  { name: 'Major local road', group: 2, lanes: 1, capLane: 800, volume: 850, freeFlow: 30 },
  { name: 'Local road', group: 2, lanes: 1, capLane: 500, volume: 450, freeFlow: 25 },
  { name: 'Minor local road', group: 2, lanes: 1, capLane: 300, volume: 200, freeFlow: 20 }
] as const;
export const UNKNOWN_ROAD_TYPE = 6; /* anything unlisted is treated as a local road */

/* Passenger car units, IRC:106-1990 (urban roads). */
export const PCU: Record<ClassKey, number> = { '2w': 0.5, car: 1.0, '3w': 1.2, lcv: 1.4, bus: 2.2, hcv: 2.2 };

/* Speed–flow: below this share of free-flow speed a segment counts as congested,
   and the Greenshields curve is on its congested branch. */
export const CONGESTED_RATIO = 0.5;
/* A standstill that is not a closure still crawls; floor the speed ratio. */
export const RATIO_MIN = 0.05;
/* Share of capacity assumed to be moving on a road running at free-flow speed. */
export const DEFAULT_FLOW_FLOOR = 0.2;

/* Speed correction on the fleet emission factor:
     SCF(v) = f(v) / f(v_ref),   f(v) = a / v + 1 + b · v²
   a/v is the stop-go term (idling and re-acceleration spread over fewer km),
   b·v² the load at speed. The dashboard's factors are read as the value at
   v_ref, the mean speed of the urban drive cycle they stand for. */
export const SPEED_REF_KMH = 25;
export const SPEED_MIN_KMH = 5;
export const SPEED_CURVE: Record<SpeciesKey, { a: number; b: number }> = {
  pm25: { a: 25, b: 6e-5 },
  pm10: { a: 18, b: 6e-5 },
  nox: { a: 12, b: 1.2e-4 },
  co: { a: 40, b: 5e-5 },
  voc: { a: 45, b: 4e-5 },
  bc: { a: 28, b: 6e-5 },
  oc: { a: 30, b: 5e-5 },
  so2: { a: 20, b: 8e-5 }
};

export function speedFactor(species: SpeciesKey, v: number) {
  const { a, b } = SPEED_CURVE[species];
  const f = (s: number) => a / s + 1 + b * s * s;
  return f(Math.max(SPEED_MIN_KMH, v)) / f(SPEED_REF_KMH);
}

/* Flow tiles are fetched at one zoom for the whole grid. Higher zoom carries
   more of the minor network and costs about four times the tiles. */
export const DETAIL = [
  { z: 12, label: 'Main roads', note: 'Arterials down to major local roads' },
  { z: 13, label: 'All roads', note: 'Adds local and minor streets' }
] as const;
export const MAX_TILES = 150;          /* per style, per load */
export const MAX_CELLS_PER_SIDE = 600;
export const FETCH_CONCURRENCY = 6;
