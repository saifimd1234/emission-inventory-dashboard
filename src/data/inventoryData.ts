/* Bottom-up inventory parameters for the ORR corridor console.
   Activity (camera counts) × fleet mix (Vahan) × emission factor = mass.
   All figures are placeholders in the shape of the real model — replace
   ef / mix / stageMult when the survey workbook and EF source land. */
import type { ClassKey, SpeciesKey } from './emissionData';

export type StageKey = 'pre' | 'bs4' | 'bs6' | 'cng' | 'ev';
export type LeverKey = 'ev2w' | 'scrap' | 'modal' | 'hcv' | 'traffic';
export type Mix = Record<StageKey, number>;

export const stages: { key: StageKey; label: string; note: string; color: string }[] = [
  { key: 'pre', label: 'Pre-BS-IV', note: 'BS-II / BS-III, 2005–2010 vintage', color: '#7b1418' },
  { key: 'bs4', label: 'BS-IV', note: 'Reference stage for the factors below', color: '#c8402f' },
  { key: 'bs6', label: 'BS-VI', note: 'Post-April 2020 registrations', color: '#ee9a2e' },
  { key: 'cng', label: 'CNG', note: 'Retrofit and factory bi-fuel', color: '#8fd05c' },
  { key: 'ev', label: 'Electric', note: 'Non-exhaust (tyre, brake, road) only', color: '#d3ecb4' }
];

/* Fleet mix per class, fraction of counted vehicles in each stage. */
export const mix: Record<ClassKey, Mix> = {
  '2w': { pre: 0.21, bs4: 0.44, bs6: 0.34, cng: 0.00, ev: 0.01 },
  car: { pre: 0.12, bs4: 0.41, bs6: 0.44, cng: 0.02, ev: 0.01 },
  '3w': { pre: 0.18, bs4: 0.22, bs6: 0.09, cng: 0.49, ev: 0.02 },
  lcv: { pre: 0.26, bs4: 0.42, bs6: 0.28, cng: 0.04, ev: 0.00 },
  bus: { pre: 0.19, bs4: 0.46, bs6: 0.29, cng: 0.02, ev: 0.04 },
  hcv: { pre: 0.31, bs4: 0.45, bs6: 0.24, cng: 0.00, ev: 0.00 }
};

/* Base emission factors, g/km, at the BS-IV reference stage. */
export const ef: Record<ClassKey, Record<SpeciesKey, number>> = {
  '2w': { pm25: 0.026, pm10: 0.030, nox: 0.18, co: 2.90, voc: 0.95, bc: 0.010, oc: 0.009, so2: 0.006 },
  car: { pm25: 0.024, pm10: 0.032, nox: 0.42, co: 1.60, voc: 0.22, bc: 0.012, oc: 0.007, so2: 0.008 },
  '3w': { pm25: 0.048, pm10: 0.056, nox: 0.36, co: 1.90, voc: 0.62, bc: 0.018, oc: 0.014, so2: 0.007 },
  lcv: { pm25: 0.190, pm10: 0.230, nox: 1.35, co: 1.10, voc: 0.28, bc: 0.105, oc: 0.038, so2: 0.021 },
  bus: { pm25: 0.340, pm10: 0.400, nox: 5.20, co: 1.40, voc: 0.35, bc: 0.180, oc: 0.062, so2: 0.048 },
  hcv: { pm25: 0.420, pm10: 0.500, nox: 6.10, co: 1.60, voc: 0.42, bc: 0.225, oc: 0.075, so2: 0.055 }
};

/* Stage multiplier on the BS-IV factor, per species. Electric keeps a
   non-exhaust residual for the particulate species and zero for gases. */
export const stageMult: Record<StageKey, Record<SpeciesKey, number>> = {
  pre: { pm25: 2.60, pm10: 2.20, nox: 1.80, co: 2.30, voc: 2.50, bc: 2.80, oc: 2.40, so2: 1.40 },
  bs4: { pm25: 1.00, pm10: 1.00, nox: 1.00, co: 1.00, voc: 1.00, bc: 1.00, oc: 1.00, so2: 1.00 },
  bs6: { pm25: 0.16, pm10: 0.30, nox: 0.26, co: 0.45, voc: 0.38, bc: 0.14, oc: 0.20, so2: 0.85 },
  cng: { pm25: 0.10, pm10: 0.22, nox: 0.70, co: 0.85, voc: 0.55, bc: 0.05, oc: 0.12, so2: 0.04 },
  ev: { pm25: 0.20, pm10: 0.34, nox: 0.00, co: 0.00, voc: 0.00, bc: 0.03, oc: 0.06, so2: 0.00 }
};

export const levers: { key: LeverKey; label: string; unit: string; min: number; max: number; step: number; note: string }[] = [
  { key: 'ev2w', label: 'Electrify 2-wheelers', unit: '% of 2W fleet',
    min: -60, max: 60, step: 5, note: 'Drag right to electrify (drawn from pre-BS-IV, then BS-IV); drag left to reverse adoption and age the fleet back toward pre-BS-IV.' },
  { key: 'scrap', label: 'Scrap / replace pre-BS-IV', unit: '% of pre-BS-IV stock',
    min: -100, max: 100, step: 10, note: 'Drag right to scrap pre-BS-IV into BS-VI; drag left to age BS-VI stock back to pre-BS-IV.' },
  { key: 'modal', label: 'Shift car trips to bus & metro', unit: '% of car volume',
    min: -30, max: 30, step: 5, note: 'Drag right to shift cars to bus/metro (1.3 passengers per car, 45 per bus); drag left to add more car trips instead.' },
  { key: 'hcv', label: 'Freight night-only window', unit: '% of HCV volume',
    min: -100, max: 100, step: 10, note: 'Drag right to move heavy trucks out of this hour; drag left to add more daytime freight volume.' },
  { key: 'traffic', label: 'Overall traffic volume', unit: '% of all vehicle counts',
    min: -40, max: 40, step: 5, note: 'Scales every class\'s vehicle count up or down together. Drag right to see how added traffic raises the corridor total; drag left to see how less traffic lowers it.' }
];

export const corridorKm = 1.2; /* six 200 m cells */
export const vktDay: Record<ClassKey, number> = { '2w': 35, car: 47, '3w': 175, lcv: 200, bus: 400, hcv: 200 };
export const vktSource: Record<ClassKey, string> = {
  '2w': 'Household travel survey, 30–40 km band',
  car: 'Household travel survey, 40–55 km band',
  '3w': 'Permit-holder survey, 150–200 km band',
  lcv: 'Operator interviews, assumed 200 km',
  bus: 'BMTC schedule duty length',
  hcv: 'Toll-plaza transit assumption'
};
