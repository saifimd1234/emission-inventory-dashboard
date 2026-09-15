/* The bottom-up model shared by the dashboard pages and the GIS map:
   fleet (levers + engine conversions) → emissions by class and stage. */
import { classes, type ClassKey, type SpeciesKey } from '../data/emissionData';
import { corridorKm, ef, mix, stageMult, stages, type LeverKey, type Mix, type StageKey } from '../data/inventoryData';

export type Levers = Record<LeverKey, number>;
export const NO_LEVERS: Levers = { ev2w: 0, scrap: 0, modal: 0, hcv: 0, traffic: 0 };

export interface Transfer { id: string; cls: ClassKey; from: StageKey; to: StageKey; n: number }
export type Fleet = Record<ClassKey, { count: number; mix: Mix }>;

export type ClassTraffic = Record<ClassKey, number>;
export const NO_CLASS_TRAFFIC: ClassTraffic = { '2w': 0, car: 0, '3w': 0, lcv: 0, bus: 0, hcv: 0 };

export function fleet(L: Levers, tx?: Transfer[], classPct?: ClassTraffic): Fleet {
  const out = {} as Fleet;
  classes.forEach(c => {
    const m: Mix = { ...mix[c.key] };
    let count = c.count;
    if (L.traffic) count = count * (1 + L.traffic / 100);
    if (c.key === '2w' && L.ev2w) {
      if (L.ev2w > 0) {
        const take = Math.min(m.pre + m.bs4, L.ev2w / 100);
        const fromPre = Math.min(m.pre, take);
        m.pre -= fromPre; m.bs4 -= (take - fromPre); m.ev += take;
      } else {
        const give = Math.min(m.ev + m.bs6, -L.ev2w / 100);
        const fromEv = Math.min(m.ev, give);
        m.ev -= fromEv; m.bs6 -= (give - fromEv); m.pre += give;
      }
    }
    if (L.scrap) {
      if (L.scrap > 0) { const mv = m.pre * (L.scrap / 100); m.pre -= mv; m.bs6 += mv; }
      else { const mv = m.bs6 * (-L.scrap / 100); m.bs6 -= mv; m.pre += mv; }
    }
    if (c.key === 'car' && L.modal) count = c.count * (1 - L.modal / 100);
    if (c.key === 'hcv' && L.hcv) count = c.count * (1 - L.hcv / 100);
    out[c.key] = { count, mix: m };
  });
  if (L.modal) {
    const carBase = classes.find(c => c.key === 'car')!.count * (1 + (L.traffic || 0) / 100);
    const removed = carBase * (L.modal / 100);
    out.bus.count += removed * (1.3 / 45);
  }
  /* Per-class traffic volume, % up or down on top of the levers above. */
  if (classPct) {
    classes.forEach(c => {
      const p = classPct[c.key];
      if (p) out[c.key].count *= Math.max(0, 1 + p / 100);
    });
  }
  /* Engine conversions, in absolute vehicle numbers. The class count is
     untouched — vehicles only move between engine / fuel types. */
  if (tx && tx.length) {
    tx.forEach(t => {
      const o = out[t.cls];
      if (!o || !o.count || !(t.n > 0) || t.from === t.to) return;
      const move = Math.min(o.mix[t.from], t.n / o.count);
      o.mix[t.from] -= move; o.mix[t.to] += move;
    });
  }
  return out;
}

export interface Emission {
  cells: Record<ClassKey, Record<StageKey, number>>;
  byClass: Record<ClassKey, number>;
  byStage: Record<StageKey, number>;
  total: number; vehKm: number; allCount: number; preShare: number;
}

export function emit(fl: Fleet, key: SpeciesKey): Emission {
  const km = corridorKm;
  const cells = {} as Emission['cells'], byClass = {} as Emission['byClass'], byStage = {} as Emission['byStage'];
  let total = 0, vehKm = 0, preCount = 0, allCount = 0;
  stages.forEach(s => { byStage[s.key] = 0; });
  classes.forEach(c => {
    const f = fl[c.key], row = {} as Record<StageKey, number>;
    vehKm += f.count * km; allCount += f.count; preCount += f.count * f.mix.pre;
    let ct = 0;
    stages.forEach(s => {
      const g = f.count * f.mix[s.key] * km * ef[c.key][key] * stageMult[s.key][key];
      row[s.key] = g; ct += g; total += g; byStage[s.key] += g;
    });
    cells[c.key] = row; byClass[c.key] = ct;
  });
  return { cells, byClass, byStage, total, vehKm, allCount, preShare: allCount ? preCount / allCount : 0 };
}

/* Fleet-weighted emission factor, g/km, for one class under a fleet mix. */
export function fleetEF(fl: Fleet, cls: ClassKey, key: SpeciesKey) {
  let v = 0;
  stages.forEach(st => { v += fl[cls].mix[st.key] * ef[cls][key] * stageMult[st.key][key]; });
  return v;
}

export function mass(g: number) {
  if (g >= 1e6) return (g / 1e6).toFixed(2) + ' t';
  if (g >= 1e4) return Math.round(g / 1000).toLocaleString('en-IN') + ' kg';
  if (g >= 1000) return (g / 1000).toFixed(1) + ' kg';
  if (g >= 10) return Math.round(g).toString() + ' g';
  if (g >= 1) return g.toFixed(1) + ' g';
  return g > 0 ? g.toFixed(2) + ' g' : '0';
}

export type Unit = 'hr' | 'day' | 'vkt' | 'pct';

export function conv(unit: Unit, ctx: { total: number; vehKm: number; dayFactor: number }) {
  return (g: number) => {
    if (unit === 'pct') return ctx.total ? (g / ctx.total * 100).toFixed(1) + '%' : '—';
    if (unit === 'vkt') return ctx.vehKm ? (g / ctx.vehKm).toFixed(3) : '—';
    if (unit === 'day') {
      const kg = g * ctx.dayFactor / 1000;
      if (kg >= 1000) return (kg / 1000).toFixed(2) + ' t';
      if (kg >= 100) return Math.round(kg).toLocaleString('en-IN') + ' kg';
      return kg.toFixed(1) + ' kg';
    }
    return mass(g);
  };
}
