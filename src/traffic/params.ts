/* Constants for the TomTom emission grid. Placeholders in the shape of the
   real model — replace with the lane inventory, the classified counts and
   the agreed road-type split. */
import type { ClassKey } from '../data/emissionData';

/* Road types by designation — how the total emission is split.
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

/* Share of the total emission per road type, ROAD_GROUPS order. */
export const DEFAULT_SHARES = [0.6, 0.2, 0.2];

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
