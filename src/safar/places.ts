/* Sensitive and gathering places from OpenStreetMap (scripts/fetch-places.mjs):
   where people are most exposed, or most crowded, set against the hotspots. */

import type { IconName } from './icons';

export type PlaceKind = 'school' | 'hospital' | 'elderly' | 'park' | 'market' | 'transit' | 'stadium';
export interface Place { i: number; kind: PlaceKind; lat: number; lng: number; name: string }

/* Three colour groups (the reference palette's first three slots, the only
   three that stay apart for every colour-vision type when scattered over a
   map); the icon tells the kinds within a group apart. */
export const PLACE_GROUPS = {
  learn: { label: 'Education', color: '#2a78d6' },
  care: { label: 'Health and care', color: '#eb6834' },
  public: { label: 'Public gathering', color: '#1baf7a' }
} as const;

export const PLACE_KINDS: { k: PlaceKind; label: string; one: string; group: keyof typeof PLACE_GROUPS; icon: IconName; color: string; sensitive: boolean; action: string }[] = ([
  { k: 'school', label: 'Schools and colleges', one: 'School / college', group: 'learn', icon: 'school', sensitive: true,
    action: 'Move sport and assembly indoors in the worst hours, a no-idling zone at the gate, staggered dismissal, a clean-route walk to school.' },
  { k: 'hospital', label: 'Hospitals and clinics', one: 'Hospital / clinic', group: 'care', icon: 'hospital', sensitive: true,
    action: 'Filtered ventilation in wards, keep ambulance approaches free of standing traffic, patient advisories on bad days.' },
  { k: 'elderly', label: 'Elderly care', one: 'Elderly care', group: 'care', icon: 'elderly', sensitive: true,
    action: 'Indoor air cleaning, move outdoor time to the cleanest hours, health check-ins during episodes.' },
  { k: 'park', label: 'Parks and gardens', one: 'Park / garden', group: 'public', icon: 'park', sensitive: false,
    action: 'Air-quality signboards at the gates, morning-walk advisories, green buffers along the busy edge.' },
  { k: 'market', label: 'Markets and malls', one: 'Market / mall', group: 'public', icon: 'market', sensitive: false,
    action: 'Peak-hour vehicle restrictions and loading windows, pedestrian streets, vendor awareness drives.' },
  { k: 'transit', label: 'Stations and bus terminals', one: 'Station / terminal', group: 'public', icon: 'transit', sensitive: false,
    action: 'Electric feeder buses, no idling at the bays, covered waiting areas away from the kerb.' },
  { k: 'stadium', label: 'Stadiums', one: 'Stadium', group: 'public', icon: 'stadium', sensitive: false,
    action: 'Schedule events away from peak traffic, shuttle and metro tie-ups, crowd advisories.' }
] as const).map(k => ({ ...k, color: PLACE_GROUPS[k.group].color }));
export const KIND_BY: Record<PlaceKind, (typeof PLACE_KINDS)[number]> =
  Object.fromEntries(PLACE_KINDS.map(k => [k.k, k])) as Record<PlaceKind, (typeof PLACE_KINDS)[number]>;

interface PlacesFile { kinds: PlaceKind[]; places: [number, number, number, string][]; source: string }

const cache = new Map<string, Promise<Place[]>>();
export function loadPlaces(region: string): Promise<Place[]> {
  if (!cache.has(region)) {
    const url = new URL(`data/${region}-places.json`, new URL(import.meta.env.BASE_URL, window.location.href)).href;
    cache.set(region, fetch(url)
      .then(r => { if (!r.ok) throw new Error(`${region}-places.json: HTTP ${r.status}`); return r.json() as Promise<PlacesFile>; })
      .then(f => f.places.map(([k, la, lo, name], i) => ({ i, kind: f.kinds[k], lat: la / 1e5, lng: lo / 1e5, name })))
      .catch(e => { cache.delete(region); throw e; }));
  }
  return cache.get(region)!;
}

/* The places file for a SAFAR region, or null when there is none. */
export const placesRegion = (region: string) => region === 'Delhi NCR' ? 'delhi' : region === 'Mumbai' ? 'mumbai' : null;
