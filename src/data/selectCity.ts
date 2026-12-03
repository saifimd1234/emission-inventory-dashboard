/* Point every city-dependent module at one city. Called on the main thread
   when the city changes (App) and by each Web Worker before it builds its
   engine, since a worker has its own copy of every module. */
import { CITIES, DEFAULT_CITY, type CityConfig, type CityId } from './cities';
import { setCityEmissionData } from './emissionData';
import { setCityFleetMix } from './inventoryData';
import { setCentre } from '../gis/projection';
import { setJunctionBaseSplit } from '../gis/params';

let current: CityId | null = null;

/* The city every module is pointed at now. */
export const currentCity = (): CityConfig => CITIES[current ?? DEFAULT_CITY];

export function selectCity(id: CityId) {
  if (id === current) return;
  const c = CITIES[id];
  setCityEmissionData(c);
  setCityFleetMix(c);
  setCentre(c.centre, c.name);
  setJunctionBaseSplit(c.counts);
  current = id;
}
