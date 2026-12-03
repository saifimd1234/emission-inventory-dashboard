/* View model for the dashboard pages — a direct port of the design's
   renderVals(). Every key here is a binding in the page templates. */
import type { CSSProperties } from 'react';
import * as D from '../data/emissionData';
import * as V from '../data/inventoryData';
import { conv, emit, fleet, mass, NO_CLASS_TRAFFIC, NO_LEVERS, type ClassTraffic, type Levers, type Transfer, type Unit } from './inventory';
import type { ClassKey, SpeciesKey } from '../data/emissionData';
import type { StageKey } from '../data/inventoryData';
import { CITIES, DEFAULT_CITY, type CityId } from '../data/cities';

export type NavKey = 'india' | 'dashboard' | 'levers' | 'ef' | 'activity' | 'gis' | 'traffic' | 'safar' | 'safarlive';

export interface AppState {
  nav: NavKey;
  sidebarOpen: boolean;
  species: SpeciesKey;
  unit: Unit;
  view: 'matrix' | 'bars';
  selected: string;
  levers: Levers;
  classTraffic: ClassTraffic;
  transfers: Transfer[];
  txClass: ClassKey;
  txSeq: number;
  burdenStage: StageKey;
  now: number;
  city: CityId;
  focus: boolean;  /* India map drilled into state.city */
  hourOverride: number | null;
  date: string | null;
  matrixSort: 'emission' | 'number';
}

export const initialState: AppState = {
  nav: 'india', sidebarOpen: true, focus: false,
  species: 'pm25', unit: 'hr', view: 'matrix', selected: CITIES[DEFAULT_CITY].defaultJunction,
  levers: { ...NO_LEVERS }, classTraffic: { ...NO_CLASS_TRAFFIC }, transfers: [], txClass: '2w', txSeq: 1,
  burdenStage: 'pre', now: Date.now(), city: DEFAULT_CITY, hourOverride: null, date: null,
  matrixSort: 'emission'
};

/* {city} in a blurb is replaced with the selected city's name (pageInfo). */
export const PAGES: Record<NavKey, { label: string; title: string; blurb: string }> = {
  india: { label: 'India overview', title: 'India overview', blurb: 'Every city the dashboard covers, on one map. Pick a city to drill down to its corridor, emission grid and live traffic.' },
  dashboard: { label: 'Dashboard', title: 'Dashboard', blurb: 'The corridor at a glance: headline totals, which sources carry the mass, and where it lands.' },
  levers: { label: 'Control levers', title: 'Control levers', blurb: 'Move a lever and the model re-runs. Source apportionment on the right follows the scenario.' },
  gis: { label: 'QGIS map', title: 'City emission grid', blurb: 'Road network and junction emissions gridded over {city}, with a dispersion kernel so the load fades out from each source.' },
  traffic: { label: 'TomTom traffic', title: 'Traffic emission by road type', blurb: 'Live TomTom traffic over {city}: vehicle-km of each type × emission factor, cell by cell from each cell\'s own traffic, then added up over the area and split across national highways, state and district highways and other roads.' },
  safar: { label: 'SAFAR inventory', title: 'SAFAR gridded emission inventory', blurb: 'All-sector PM2.5 and PM10 emissions for 2018 from SAFAR: India on a 10 km grid and Delhi NCR on a 400 m grid. Switch sectors off to see what is left, or scale transport to preview a live traffic feed.' },
  safarlive: { label: 'SAFAR + TomTom', title: 'Real-time emission inventory', blurb: 'SAFAR 2018 sectors with transport from live TomTom traffic, on the selected SAFAR grid and inside its outline. Switch transport between the 2018 layer and the live one to see the near-real-time inventory.' },
  ef: { label: 'Emission factors', title: 'Emission factors in force', blurb: 'Constants: fleet-weighted factors in g/km and the engine-stage multipliers applied to them.' },
  activity: { label: 'Activity data', title: 'Activity data and assumptions', blurb: 'Constants: counted activity, assumed distances, and the assumptions behind both.' }
};

/* Switching city: point the junction selection at the new corridor and drop
   engine conversions, which are absolute vehicle numbers for one corridor. */
export const cityPatch = (city: CityId): Partial<AppState> =>
  ({ city, selected: CITIES[city].defaultJunction, transfers: [] });

export function pageInfo(nav: NavKey, city: CityId) {
  const p = PAGES[nav];
  return { ...p, blurb: p.blurb.replace('{city}', CITIES[city].name) };
}

export const RAMP = ['#e9f5d5', '#a9dd7c', '#5fbe4f', '#f2c53d', '#ee8b2b', '#d8412f', '#7b1418'];
export const CATPALETTE = ['#7b1418', '#b9483b', '#c9822c', '#3f7d54', '#3f6e91', '#6a4c93'];
const MUTED = 'var(--color-neutral-600)';
const GOOD = 'var(--color-positive)', BAD = 'var(--color-negative)';

export const pad = (n: number) => String(n).padStart(2, '0');

export const tabBtn = (act: boolean): CSSProperties => ({
  font: '500 13px/1 var(--font-body)', padding: '7px 12px', cursor: 'pointer', borderRadius: 'var(--radius-md)',
  border: '1px solid ' + (act ? 'var(--color-ink)' : 'var(--color-control)'),
  background: act ? 'var(--color-ink)' : 'var(--color-surface)', color: act ? '#fff' : 'var(--color-neutral-700)', whiteSpace: 'nowrap'
});

export function currentHour(s: AppState) {
  return s.hourOverride != null ? s.hourOverride : new Date(s.now).getHours();
}

type Set = (patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void;

export function buildView(state: AppState, setState: Set) {
  const key = state.species;
  const unit = state.unit;
  const view = state.view;
  const spec = D.species.find(s => s.key === key) || D.species[0];
  const L = state.levers;
  const tx = state.transfers;
  const txOn = tx.some(t => t.n > 0 && t.from !== t.to);
  const CT = state.classTraffic;
  const ctOn = Object.values(CT).some(x => x !== 0);
  const on = !!(L.ev2w || L.scrap || L.modal || L.hcv || L.traffic || txOn || ctOn);

  const baseFleet = fleet(NO_LEVERS);
  const leverFleet = fleet(L, undefined, CT);
  const scenFleet = fleet(L, tx, CT);
  const base = emit(baseFleet, key);
  const cal = base.total ? spec.total / base.total : 1;
  const noTx = emit(leverFleet, key);
  const run = emit(scenFleet, key);

  const hr = currentHour(state);
  const rateSuffix = ({ hr: '/hr', day: '/day', vkt: '/veh-km', pct: '' } as Record<Unit, string>)[unit];
  const dSum = D.diurnal.reduce((a, b) => a + b, 0);
  const dayFactor = D.diurnal[hr] ? dSum / D.diurnal[hr] : 24;

  const total = run.total * cal;
  const baseTotal = base.total * cal;
  const f = conv(unit, { total, vehKm: run.vehKm, dayFactor });
  const unitLabel = ({ hr: 'g/hr', day: 'kg/day', vkt: 'g/veh-km', pct: '% share' } as Record<Unit, string>)[unit];
  const heat = (t: number) => RAMP[Math.min(RAMP.length - 1, Math.floor(Math.max(0, Math.min(1, t)) * RAMP.length * 0.999))];

  const clsTotals = D.classes.map(c => ({ c, v: run.byClass[c.key] * cal })).sort((a, b) => b.v - a.v);
  const matrixSort = state.matrixSort;
  const matrixOrder = clsTotals.slice().sort((a, b) => matrixSort === 'number'
    ? scenFleet[b.c.key].count - scenFleet[a.c.key].count
    : b.v - a.v);

  const matrixRows = matrixOrder.map(x => {
    const i = D.classes.findIndex(c => c.key === x.c.key);
    const col = CATPALETTE[i % CATPALETTE.length];
    return {
      key: x.c.key,
      name: x.c.name,
      numberLabel: (scenFleet[x.c.key].count / run.allCount * 100).toFixed(1) + '%',
      emissionPctLabel: (x.v / total * 100).toFixed(1) + '%',
      emissionUnitLabel: f(x.v) + rateSuffix,
      color: col
    };
  });

  /* scenario comparison, class by class */
  const scenMax = Math.max(...D.classes.map(c => Math.max(base.byClass[c.key], run.byClass[c.key]))) * cal || 1;
  const scenarioRows = D.classes.map((c, i) => {
    const b = base.byClass[c.key] * cal, s = run.byClass[c.key] * cal;
    const d = s - b, pct = b ? d / b * 100 : 0;
    const up = d > 0.0001, dn = d < -0.0001;
    return {
      key: c.key, name: c.name, color: CATPALETTE[i % CATPALETTE.length],
      countLabel: Math.round(scenFleet[c.key].count).toLocaleString('en-IN') + ' veh/hr' + (Math.abs(scenFleet[c.key].count - baseFleet[c.key].count) >= 1 ? ' (was ' + Math.round(baseFleet[c.key].count).toLocaleString('en-IN') + ')' : ''),
      baseLabel: f(b), scenLabel: f(s),
      sharePct: (s / total * 100).toFixed(1) + '% of total',
      deltaLabel: (!up && !dn) ? '—' : (up ? '+' : '−') + Math.abs(pct).toFixed(1) + '%',
      deltaColor: dn ? GOOD : up ? BAD : MUTED,
      baseW: (b / scenMax * 100).toFixed(1) + '%',
      scenW: (s / scenMax * 100).toFixed(1) + '%'
    };
  });

  const stageScenario = V.stages.map(s => {
    const b = base.byStage[s.key] * cal, g = run.byStage[s.key] * cal;
    const pct = b ? (g - b) / b * 100 : 0;
    return {
      key: s.key, label: s.label, color: s.color,
      valueLabel: f(g),
      shareLabel: (total ? g / total * 100 : 0).toFixed(1) + '%',
      deltaLabel: Math.abs(pct) < 0.05 ? 'unchanged' : (pct > 0 ? '+' : '−') + Math.abs(pct).toFixed(1) + '% vs baseline'
    };
  });

  const barMax = clsTotals[0].v;
  const barRows = clsTotals.map(x => ({
    key: x.c.key, name: x.c.name,
    countLabel: Math.round(scenFleet[x.c.key].count).toLocaleString('en-IN') + ' counted',
    totalLabel: f(x.v),
    shareLabel: (x.v / total * 100).toFixed(1) + '%',
    width: (x.v / barMax * 100).toFixed(1) + '%',
    segs: V.stages.map(s => {
      const g = run.cells[x.c.key][s.key] * cal;
      return { key: s.key, title: s.label + ' · ' + f(g), width: (x.v ? g / x.v * 100 : 0).toFixed(2) + '%', color: s.color };
    })
  }));

  const topCls = clsTotals[0];
  const topCountShare = scenFleet[topCls.c.key].count / run.allCount;
  const preEmShare = run.byStage.pre / run.total;
  const apportionRead = topCls.c.name + 's are ' + (topCountShare * 100).toFixed(0) + '% of the counted traffic and ' +
    (topCls.v / total * 100).toFixed(0) + '% of the ' + spec.label + '. Pre-BS-IV vehicles are ' +
    (run.preShare * 100).toFixed(0) + '% of the fleet and ' + (preEmShare * 100).toFixed(0) +
    '% of it — a factor of ' + (run.preShare ? (preEmShare / run.preShare).toFixed(1) : '—') + '.';

  const marg = {} as Record<V.LeverKey, number>;
  V.levers.forEach(l => {
    const only: Levers = { ...NO_LEVERS, [l.key]: L[l.key] };
    marg[l.key] = (base.total - emit(fleet(only), key).total) * cal;
  });
  const margMax = Math.max(1e-9, ...V.levers.map(l => Math.abs(marg[l.key])));
  const combined = baseTotal - total;

  const fillStyle = (val: number, min: number, max: number): CSSProperties => {
    const center = (0 - min) / (max - min) * 100;
    const pos = (val - min) / (max - min) * 100;
    return { left: Math.min(center, pos) + '%', right: (100 - Math.max(center, pos)) + '%', background: val >= 0 ? 'var(--color-ink)' : 'var(--color-neutral-400)' };
  };
  const allLeverRows = V.levers.map(l => ({
    key: l.key, label: l.label, note: l.note, value: L[l.key], min: l.min, max: l.max, step: l.step,
    fill: fillStyle(L[l.key], l.min, l.max),
    valueLabel: (L[l.key] > 0 ? '+' : '') + L[l.key] + '%',
    set: (v: number) => setState(s => ({ levers: { ...s.levers, [l.key]: v } })),
    abateLabel: L[l.key] ? (marg[l.key] >= 0 ? '−' : '+') + f(Math.abs(marg[l.key])) + ' alone' : 'not applied',
    abateW: (Math.abs(marg[l.key]) / margMax * 100).toFixed(1) + '%',
    abateColor: marg[l.key] >= 0 ? '#4f9a4a' : '#7a7a7d'
  }));

  const classTrafficRows = D.classes.map((c, i) => {
    const pct = CT[c.key];
    const changed = Math.abs(scenFleet[c.key].count - baseFleet[c.key].count) >= 1;
    return {
      key: c.key, name: c.name, short: c.short, color: CATPALETTE[i % CATPALETTE.length],
      value: pct, valueLabel: (pct > 0 ? '+' : '') + pct + '%',
      fill: fillStyle(pct, -100, 100),
      countLabel: Math.round(baseFleet[c.key].count).toLocaleString('en-IN') + (changed ? ' → ' + Math.round(scenFleet[c.key].count).toLocaleString('en-IN') : '') + ' veh/hr',
      set: (x: number) => setState(s => ({ classTraffic: { ...s.classTraffic, [c.key]: x } }))
    };
  });

  const margSum = V.levers.reduce((s, l) => s + marg[l.key], 0);
  const overlapNote = !on
    ? 'No measure applied. Move a slider to re-run the model against this baseline.'
    : 'Applied one at a time the levers save ' + f(Math.abs(margSum)) + '. Applied together they save ' + f(Math.abs(combined)) +
      ' — the gap is overlap, where two measures act on the same vehicles.';

  /* ── Engine conversions, in absolute vehicle numbers ───────────────── */
  const N = (n: number) => Math.round(n).toLocaleString('en-IN');
  const cKey = state.txClass;
  const cObj = D.classes.find(c => c.key === cKey) || D.classes[0];
  const stageLabel = {} as Record<StageKey, string>;
  V.stages.forEach(s => { stageLabel[s.key] = s.label; });
  const setTx = (id: string, patch: Partial<Transfer>) => setState(s => ({
    transfers: s.transfers.map(t => {
      if (t.id !== id) return t;
      const nx = { ...t, ...patch };
      if (patch.from && patch.from === t.to) nx.to = t.from;
      if (patch.to && patch.to === t.from) nx.from = t.to;
      return nx;
    })
  }));
  const stepFor = (m: number) => m > 6000 ? 100 : m > 1200 ? 50 : m > 200 ? 10 : 5;
  const perTypeEmission = (fl: { count: number; mix: V.Mix }, stKey: StageKey) =>
    fl.count * fl.mix[stKey] * V.corridorKm * V.ef[cKey][key] * V.stageMult[stKey][key] * cal;

  const usedFrom: Partial<Record<StageKey, number>> = {};
  const txItems = tx.filter(t => t.cls === cKey).map(t => {
    const stock = leverFleet[t.cls].count * leverFleet[t.cls].mix[t.from];
    const before = usedFrom[t.from] || 0;
    const cap = Math.max(0, Math.round(stock - before));
    usedFrom[t.from] = before + Math.min(t.n, cap);
    const n = Math.min(t.n, cap);
    return {
      id: t.id, from: t.from, to: t.to, n, max: cap, step: stepFor(cap),
      fromOptions: V.stages.map(s => ({ value: s.key, label: s.label + ' · ' + N(leverFleet[t.cls].count * leverFleet[t.cls].mix[s.key]) + ' veh' })),
      toOptions: V.stages.map(s => ({ value: s.key, label: s.label, disabled: s.key === t.from })),
      fillW: (cap ? n / cap * 100 : 0).toFixed(1) + '%',
      note: cap ? N(n) + ' of ' + N(stock) + ' ' + stageLabel[t.from] + ' ' + cObj.name.toLowerCase() + 's converted to ' + stageLabel[t.to] + ' — ' + (stock ? (n / stock * 100).toFixed(0) : '0') + '% of that stock' : 'No ' + stageLabel[t.from] + ' stock left to convert.',
      setFrom: (v: string) => setTx(t.id, { from: v as StageKey }),
      setTo: (v: string) => setTx(t.id, { to: v as StageKey }),
      setN: (v: number) => setTx(t.id, { n: Math.max(0, Math.min(cap, v || 0)) }),
      remove: () => setState(s => ({ transfers: s.transfers.filter(x => x.id !== t.id) }))
    };
  });

  const txRows = V.stages.map(s => {
    const b = leverFleet[cKey].count * leverFleet[cKey].mix[s.key];
    const a = scenFleet[cKey].count * scenFleet[cKey].mix[s.key];
    const eB = perTypeEmission(leverFleet[cKey], s.key), eA = perTypeEmission(scenFleet[cKey], s.key);
    const dc = a - b, de = eA - eB;
    return {
      key: s.key, label: s.label, note: s.note, color: s.color,
      nowLabel: N(b), afterLabel: N(a),
      changeLabel: Math.abs(dc) < 1 ? '—' : (dc > 0 ? '+' : '−') + N(Math.abs(dc)),
      changeColor: Math.abs(dc) < 1 ? MUTED : 'var(--color-text)',
      emissionLabel: f(eA),
      emissionDelta: Math.abs(de) < 0.001 ? 'unchanged' : (de > 0 ? '+' : '−') + f(Math.abs(de)),
      emissionDeltaColor: de < -0.001 ? GOOD : de > 0.001 ? BAD : MUTED
    };
  });
  const txClsBase = leverFleet[cKey].count;
  const txClsEmBase = noTx.byClass[cKey] * cal, txClsEmScen = run.byClass[cKey] * cal;
  const txClsPct = txClsEmBase ? (txClsEmScen - txClsEmBase) / txClsEmBase * 100 : 0;
  const txClassTabs = D.classes.map(c => {
    const nTx = tx.filter(t => t.cls === c.key && t.n > 0).length;
    return {
      key: c.key, label: c.name, active: c.key === cKey, has: nTx > 0,
      pick: () => setState({ txClass: c.key }),
      countLabel: N(leverFleet[c.key].count) + ' veh' + (nTx ? ' · ' + nTx + ' conv' : '')
    };
  });
  const txConvEffect = (noTx.total - run.total) * cal;
  const addTransfer = () => setState(s => {
    const stock = V.stages.map(st => ({ k: st.key, v: leverFleet[cKey].count * leverFleet[cKey].mix[st.key] })).sort((a, b) => b.v - a.v);
    const from = stock[0].k;
    const to: StageKey = from === 'ev' ? 'bs6' : 'ev';
    const startN = Math.max(0, Math.round(stock[0].v * 0.2 / 50) * 50);
    return { txSeq: s.txSeq + 1, transfers: s.transfers.concat([{ id: 'tx' + s.txSeq, cls: cKey, from, to, n: startN }]) };
  });

  const efHead = D.species.map(s => ({ key: s.key, label: s.label, active: s.key === key }));
  const efRows = D.classes.map(c => ({
    key: c.key, name: c.name,
    vktLabel: V.vktDay[c.key] + (D.vkt[c.key] ? ' (' + D.vkt[c.key] + ')' : ''),
    cells: D.species.map(s => {
      let v = 0;
      V.stages.forEach(st => { v += scenFleet[c.key].mix[st.key] * V.ef[c.key][s.key] * V.stageMult[st.key][s.key]; });
      return { key: s.key, label: v >= 1 ? v.toFixed(2) : v.toFixed(3), active: s.key === key };
    })
  }));

  const stageHead = V.stages.map(s => ({
    key: s.key, label: s.label, note: s.note, color: s.color,
    multLabel: '×' + V.stageMult[s.key][key].toFixed(2)
  }));

  const totVehKm = run.vehKm;
  const activityRows = D.classes.map(c => {
    const cnt = scenFleet[c.key].count, d = cnt - c.count;
    return {
      key: c.key, name: c.name,
      countLabel: Math.round(cnt).toLocaleString('en-IN'),
      vehKmLabel: Math.round(cnt * V.corridorKm).toLocaleString('en-IN'),
      shareLabel: (cnt * V.corridorKm / totVehKm * 100).toFixed(1) + '%',
      deltaLabel: Math.abs(d) < 1 ? 'measured' : (d > 0 ? '+' : '−') + Math.round(Math.abs(d)).toLocaleString('en-IN') + ' from levers',
      source: V.vktSource[c.key]
    };
  });

  const hs = D.junctions.map(j => ({ j, v: D.junctionValue(j, key, total) })).sort((a, b) => b.v - a.v);
  const hSum = hs.reduce((s, x) => s + x.v, 0);
  const hotspots = hs.map((x, i) => {
    const cellVehKm = x.j.veh * (V.corridorKm / D.junctions.length);
    return {
      id: x.j.id, name: x.j.name, selected: state.selected === x.j.id,
      meta: x.j.veh.toLocaleString('en-IN') + ' veh/hr · ' + (x.j.heavy * 100).toFixed(1) + '% heavy',
      valueLabel: f(x.v),
      shareLabel: (x.v / hSum * 100).toFixed(1) + '%',
      intensityLabel: (x.v / cellVehKm).toFixed(3),
      pick: () => setState({ selected: x.j.id }),
      color: RAMP[RAMP.length - 1 - i]
    };
  });

  const dMax = Math.max(...D.diurnal);
  let gMin = Infinity, gMax = 0;
  const grid = hs.map(x => D.diurnal.map(d => x.v * (d / D.diurnal[hr] || 0)));
  grid.forEach(r => r.forEach(v => { gMin = Math.min(gMin, v); gMax = Math.max(gMax, v); }));
  const heatRows = hs.map((x, ri) => ({
    id: x.j.id, name: x.j.name, selected: state.selected === x.j.id,
    pick: () => setState({ selected: x.j.id }),
    cells: grid[ri].map((v, ci) => ({
      title: x.j.name + ' · ' + pad(ci) + ':00 · ' + f(v),
      color: heat(gMax > gMin ? (v - gMin) / (gMax - gMin) : 0.5),
      current: ci === hr
    }))
  }));
  const hourHead = D.diurnal.map((_, i) => ({ label: i % 3 === 0 ? pad(i) : '', current: i === hr }));

  const burdenStage = state.burdenStage;
  const burdenStObj = V.stages.find(s => s.key === burdenStage) || V.stages[0];
  const burdenEm = run.byStage[burdenStage] * cal;
  const burdenEmShare = total ? burdenEm / total : 0;
  let burdenCount = 0;
  D.classes.forEach(c => { burdenCount += scenFleet[c.key].count * scenFleet[c.key].mix[burdenStage]; });
  const burdenCountShare = run.allCount ? burdenCount / run.allCount : 0;
  const stageShort: Record<StageKey, string> = { pre: 'Pre', bs4: 'IV', bs6: 'VI', cng: 'CNG', ev: 'EV' };

  const kpis = [
    { kicker: 'Corridor total, ' + spec.label, value: (unit === 'pct' ? mass(total) : f(total)).split(' ')[0], unit: unit === 'pct' ? mass(total).split(' ')[1] || 'g' : unitLabel, sub: on ? 'with the levers as set' : 'baseline, no measures applied', filter: [] as { label: string; pick: () => void; active: boolean }[] },
    { kicker: 'Total number of vehicles', value: Math.round(run.allCount).toLocaleString('en-IN'), unit: 'veh/hr', sub: 'counted across all classes', filter: [] },
    { kicker: 'Largest contributor', value: topCls.c.short, unit: (topCls.v / total * 100).toFixed(0) + '%', sub: topCls.c.name + ', ' + (topCountShare * 100).toFixed(0) + '% of vehicles counted', filter: [] },
    {
      kicker: burdenStObj.label + ' burden', value: (burdenEmShare * 100).toFixed(0), unit: '% of mass',
      sub: 'from ' + (burdenCountShare * 100).toFixed(0) + '% of the vehicles',
      filter: V.stages.map(s => ({ label: stageShort[s.key], pick: () => setState({ burdenStage: s.key }), active: s.key === burdenStage }))
    }
  ];

  const totalPct = baseTotal ? (total - baseTotal) / baseTotal * 100 : 0;

  return {
    hr, cal, spec, on, scenFleet,
    isMatrix: view === 'matrix',
    speciesLabel: spec.label, unitLabel,
    selectedName: (D.junctions.find(j => j.id === state.selected) || { name: 'none' }).name,
    speciesNote: spec.label + ' — ' + spec.plain.charAt(0).toLowerCase() + spec.plain.slice(1) + '.',
    runId: state.city.toUpperCase() + '-' + pad(hr) + '-D' + String(dMax),
    leverStatus: on ? 'Levers active — dashboard and constants reflect the scenario.' : 'Levers at baseline. Nothing is saved between sessions.',
    corridorKmLabel: V.corridorKm.toFixed(1) + ' km',
    apportionMeta: 'Six classes · ' + unitLabel + ' · share of counted vehicles against share of mass',
    apportionRead,
    scenarioMeta: on ? 'Baseline against the levers as set · ' + unitLabel : 'No lever applied yet — both columns read the baseline',
    matrixRows, barRows, stageHead, scenarioRows, stageScenario,
    gridTotalLabel: f(total),
    totalDeltaLabel: Math.abs(totalPct) < 0.05 ? '—' : (totalPct > 0 ? '+' : '−') + Math.abs(totalPct).toFixed(1) + '%',
    totalDeltaColor: totalPct < -0.0001 ? GOOD : totalPct > 0.0001 ? BAD : MUTED,
    efHead, efRows, activityRows, hotspots, heatRows, hourHead,
    heatRangeLabel: f(gMin) + ' to ' + f(gMax),
    legend: RAMP.slice(1),
    allLeverRows, overlapNote,
    txClassTabs, txRows, txItems,
    txClassName: cObj.name, txClassTotal: N(txClsBase),
    txMeta: txOn ? tx.filter(t => t.n > 0).length + ' conversion' + (tx.filter(t => t.n > 0).length === 1 ? '' : 's') + ' applied · ' + unitLabel : 'No conversion yet · ' + unitLabel,
    txClsEmBaseLabel: f(txClsEmBase), txClsEmScenLabel: f(txClsEmScen),
    txClsDeltaLabel: Math.abs(txClsPct) < 0.05 ? '—' : (txClsPct > 0 ? '+' : '−') + Math.abs(txClsPct).toFixed(1) + '%',
    txClsDeltaColor: txClsPct < -0.0001 ? GOOD : txClsPct > 0.0001 ? BAD : MUTED,
    txLeverOnlyLabel: f(noTx.total * cal), txScenarioLabel: f(total),
    txConvEffectLabel: (txConvEffect >= 0 ? '−' : '+') + f(Math.abs(txConvEffect)),
    txConvEffectColor: txConvEffect > 0.0001 ? GOOD : txConvEffect < -0.0001 ? BAD : MUTED,
    txNote: txOn
      ? 'The class count stays at ' + N(txClsBase) + ' vehicles throughout — only the engine mix moves, so the change in mass is the difference between the two engine types’ factors.'
      : 'Add a conversion to move a number of vehicles from one engine or fuel type to another. Counts never leave the fleet.',
    addTransfer,
    clearTransfers: () => setState({ transfers: [] }),
    baselineLabel: f(baseTotal), scenarioTotalLabel: f(total),
    kpis,
    calNote: 'The bottom-up estimate is scaled by ×' + cal.toFixed(2) + ' so the corridor total reconciles with the published ' + spec.label + ' figure for this hour. The factor is carried per species and shown here rather than folded into the numbers.',
    resetLevers: () => setState({ levers: { ...NO_LEVERS }, classTraffic: { ...NO_CLASS_TRAFFIC } }),
    classTrafficRows,
    txCount: tx.filter(t => t.n > 0 && t.from !== t.to).length,
    openMap: () => setState({ nav: 'gis' })
  };
}

export type View = ReturnType<typeof buildView>;
