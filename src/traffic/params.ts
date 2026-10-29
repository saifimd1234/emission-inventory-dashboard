/* Constants for the TomTom emission grid. Placeholders in the shape of the
   real model — replace with the lane inventory and the classified counts. */
import type { ClassKey } from '../data/emissionData';

/* Road types by designation — how the emission is reported by road.
   Assigned from the OpenStreetMap route reference (ref) of each road. */
export type RoadTypeKey = 'nh' | 'sh' | 'other';
export const ROAD_GROUPS: { key: RoadTypeKey; label: string; name: string; note: string; color: string }[] = [
  { key: 'nh', label: 'Primary', name: 'National highways', note: 'NH and national expressways (NE)', color: '#b53a2e' },
  { key: 'sh', label: 'Secondary', name: 'State and district highways', note: 'SH, MDR and ODR', color: '#e0892b' },
  { key: 'other', label: 'Tertiary', name: 'Other roads', note: 'Arterials and every other mapped road', color: '#2d6fb4' }
];

/* 0 national, 1 state / district, 2 other. A ref such as "NH44;NH48" counts as national. */
export function designation(ref: string | undefined) {
  if (!ref) return 2;
  if (/\bN[HE]\s*-?\s*\d/i.test(ref)) return 0;
  if (/\bSH\s*-?\s*\d/i.test(ref) || /\b(MDR|ODR)/i.test(ref)) return 1;
  return 2;
}

/* The route numbers on a road, normalised: "NH 44;NH48" → ["NH44", "NH48"]. */
export const refTokens = (ref: string | undefined) =>
  (ref || '').split(/[;,]/).map(t => t.replace(/[\s-]+/g, '').toUpperCase()).filter(Boolean);

/* Traffic that matches no mapped road: TomTom roads the OpenStreetMap file
   leaves out (it holds motorway to tertiary only). Reported as its own row
   of the road-type split, after ROAD_GROUPS. */
export const UNMAPPED_GROUP = {
  key: 'unmapped', label: 'Unmapped', name: 'Roads not in the road file',
  note: 'TomTom roads with no mapped motorway–tertiary road alongside', color: '#8a8f98'
} as const;
export const SPLIT_GROUPS = [...ROAD_GROUPS, UNMAPPED_GROUP];

/* A TomTom segment takes the road type of the nearest OpenStreetMap way
   within OSM_MATCH_M metres that runs within ~45° of it (|cos| ≥ OSM_MATCH_COS),
   so a cross street at a junction is not picked. */
export const OSM_MATCH_M = 40;
export const OSM_MATCH_COS = 0.7;

/* TomTom `road_type` values in the flow tiles, FRC order — used only to
   estimate vehicles from TomTom's speeds. lanes are per direction (an
   average); capLane is PCU per lane per hour at capacity, lower on local
   streets for parking and side friction; freeFlow (km/h) stands in where the
   absolute-speed tile has no segment; mix is the row of ROAD_SPLIT
   (src/gis/params.ts) giving the vehicle mix on that kind of road. */
export const ROAD_TYPES = [
  { name: 'Motorway', lanes: 3, capLane: 2000, freeFlow: 70, mix: 0 },
  { name: 'International road', lanes: 3, capLane: 1800, freeFlow: 60, mix: 1 },
  { name: 'Major road', lanes: 2, capLane: 1800, freeFlow: 50, mix: 2 },
  { name: 'Secondary road', lanes: 1.5, capLane: 1500, freeFlow: 42, mix: 3 },
  { name: 'Connecting road', lanes: 1, capLane: 1400, freeFlow: 36, mix: 3 },
  { name: 'Major local road', lanes: 1, capLane: 800, freeFlow: 30, mix: 4 },
  { name: 'Local road', lanes: 1, capLane: 500, freeFlow: 25, mix: 4 },
  { name: 'Minor local road', lanes: 1, capLane: 300, freeFlow: 20, mix: 4 }
] as const;
export const UNKNOWN_ROAD_TYPE = 6; /* anything unlisted is treated as a local road */

/* Passenger car units, IRC:106-1990 (urban roads). */
export const PCU: Record<ClassKey, number> = { '2w': 0.5, car: 1.0, '3w': 1.2, lcv: 1.4, bus: 2.2, hcv: 2.2 };

/* Speed–flow: below this share of free-flow speed a segment counts as
   congested, and the Greenshields curve is on its congested branch. */
export const CONGESTED_RATIO = 0.5;
/* A standstill that is not a closure still crawls; floor the speed ratio. */
export const RATIO_MIN = 0.05;
/* Share of capacity assumed to be moving on a road running at free-flow speed. */
export const FLOW_FLOOR = 0.2;

/* Flow tiles are fetched at one zoom for the whole grid. Higher zoom carries
   more of the minor network and costs about four times the tiles. */
export const DETAIL = [
  { z: 12, label: 'Main roads', note: 'Traffic on arterials down to major local roads' },
  { z: 13, label: 'All roads', note: 'Adds traffic on local and minor streets' }
] as const;
export const MAX_TILES = 150;          /* per style, per load */
export const MAX_CELLS_PER_SIDE = 600;
export const FETCH_CONCURRENCY = 6;

/* ── congestion sources other than TomTom ───────────────────────────────
   Each is turned into the TomTom vocabulary above: a speed ratio r and a
   ROAD_TYPES name. Ratios for category-only sources are placeholders —
   calibrate them against TomTom or HERE speeds on the same roads. */

/* Congestion is compared between sources on blocks of this size (m), coarse
   enough that two providers' drawings of the same road land in one block. */
export const MATCH_M = 500;
/* A source must have this much road in a block (direction-km) to count there. */
export const MATCH_MIN_KM = 0.05;

/* Mapbox Traffic v1: `congestion` class → speed ratio, `class` → road type. */
export const MAPBOX_RATIO: Record<string, number> = { low: 0.85, moderate: 0.6, heavy: 0.35, severe: 0.15 };
export const MAPBOX_ROAD: Record<string, string> = {
  motorway: 'Motorway', motorway_link: 'Motorway', trunk: 'International road', trunk_link: 'International road',
  primary: 'Major road', primary_link: 'Major road', secondary: 'Secondary road', tertiary: 'Connecting road',
  link: 'Connecting road', street: 'Local road', service: 'Minor local road'
};

/* HERE functional class (1–5) → road type; without one, by free-flow speed. */
export const HERE_ROAD: Record<number, string> = { 1: 'Motorway', 2: 'Major road', 3: 'Secondary road', 4: 'Major local road', 5: 'Local road' };
export const hereRoadBySpeed = (kmh: number) =>
  kmh >= 70 ? 'Motorway' : kmh >= 50 ? 'Major road' : kmh >= 40 ? 'Secondary road' : kmh >= 30 ? 'Connecting road' : 'Local road';

/* Google Routes API speed class on a stretch of route → speed ratio. */
export const GOOGLE_RATIO: Record<string, number> = { NORMAL: 0.85, SLOW: 0.5, TRAFFIC_JAM: 0.2 };
/* Probe routes run between neighbouring points of a lattice this far apart (km). */
export const GOOGLE_PROBE_KM = 8;
