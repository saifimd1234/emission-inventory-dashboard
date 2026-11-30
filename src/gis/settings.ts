/* The city grid's settings and the model inputs they make. Shared by the QGIS
   map page and the dashboard's copy of the map, so both draw the same grid. */
import { classes, diurnal, type ClassKey, type SpeciesKey } from '../data/emissionData';
import { fleetEF, type Fleet } from '../model/inventory';
import { CLASS_KEYS } from './params';
import type { Appearance, Baseline, Display, Layer, ModelParams, Vehicle, ViewParams } from './engine';
import type { ScaleMode } from './colorScale';

export type SideTab = 'scenario' | 'map' | 'spread';

export interface Settings {
  domainKm: number; cellM: number; vehicle: Vehicle; layer: Layer; scale: ScaleMode;
  perKm2: boolean; lockScale: boolean; opacity: number;
  sigmaM: number; localShare: number; windSpeed: number; windDir: number; congestion: number;
  roadsOn: boolean; junctionsOn: boolean;
  showRoads: boolean; showGrid: boolean; showJunctions: boolean; applyLevers: boolean;
  display: Display; appearance: Appearance; smoothness: number; tab: SideTab;
}

export const DEFAULTS: Settings = {
  domainKm: 40, cellM: 200, vehicle: 'all', layer: 'dispersed', scale: 'log',
  perKm2: false, lockScale: true, opacity: 0.82,
  sigmaM: 400, localShare: 0.35, windSpeed: 0, windDir: 240, congestion: 1,
  roadsOn: true, junctionsOn: true,
  showRoads: true, showGrid: true, showJunctions: true, applyLevers: true,
  display: 'load', appearance: 'grid', smoothness: 0.4, tab: 'scenario'
};

/* Survives leaving the page and coming back. */
let saved: Settings = DEFAULTS;
export const savedSettings = () => saved;
export const saveSettings = (s: Settings) => (saved = s);

export function gridModel(s: Settings, species: SpeciesKey, hr: number, scenFleet: Fleet, baseFleet: Fleet): ModelParams {
  const fl = s.applyLevers ? scenFleet : baseFleet;
  const ef = {} as Record<ClassKey, number>, classScale = {} as Record<ClassKey, number>;
  CLASS_KEYS.forEach(c => {
    ef[c] = fleetEF(fl, c, species);
    classScale[c] = fl[c].count / classes.find(k => k.key === c)!.count;
  });
  return {
    domainKm: s.domainKm, cellM: s.cellM, species, vehicle: s.vehicle, ef, classScale,
    hourFactor: diurnal[hr] / 100, congestion: s.congestion, sigmaM: s.sigmaM,
    windSpeed: s.windSpeed, windDir: s.windDir, localShare: s.localShare, layer: s.layer,
    roads: s.roadsOn, junctions: s.junctionsOn
  };
}

/* The no-lever run the scenario is coloured against, or null when no lever applies. */
export function gridBaseline(scenarioOn: boolean, species: SpeciesKey, baseFleet: Fleet): Baseline | null {
  if (!scenarioOn) return null;
  const ef = {} as Record<ClassKey, number>, classScale = {} as Record<ClassKey, number>;
  CLASS_KEYS.forEach(c => { ef[c] = fleetEF(baseFleet, c, species); classScale[c] = 1; });
  return { ef, classScale };
}

export const gridView = (s: Settings): ViewParams => ({
  scale: s.scale, perKm2: s.perKm2, lockScale: s.lockScale, display: s.display, appearance: s.appearance, smoothness: s.smoothness
});
