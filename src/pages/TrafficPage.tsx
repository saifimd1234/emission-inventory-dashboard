/* Road traffic and congestion — live TomTom speeds gridded over Bengaluru on
   the same grid as the QGIS map, turned into vehicles, vehicle-km and
   emission (vehicles × vehicle-km × emission factor) by road class and by
   vehicle class, with the factor fixed or speed-based. */
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { SetState } from '../App';
import Slider from '../components/Slider';
import { Check, Row, Tile } from '../components/PanelBits';
import { classes, diurnal, species as SPECIES, type ClassKey, type SpeciesKey } from '../data/emissionData';
import { CATPALETTE, type AppState, type View } from '../model/buildView';
import { fleet, fleetEF, NO_LEVERS } from '../model/inventory';
import { CELL_SIZES, CLASS_KEYS, DOMAIN_MAX_KM, DOMAIN_MIN_KM, RAMP_STOPS, ROAD_SPLIT } from '../gis/params';
import { DIVERGING_STOPS } from '../gis/colorScale';
import { MapController, type HoverInfo } from '../gis/mapController';
import { gridBounds, gridGeom, PRJ_WKT, PROJ4 } from '../gis/projection';
import { download, fmtChange, fmtG, fmtInt, fmtPct, toAsc } from '../gis/format';
import type { EfMode, FlowMode, GroupStats, Metric, TrafficInspect, TrafficParams, TrafficResult, Vehicle } from '../traffic/engine';
import { BUILD_KEY, fetchFlowSegment, rasterFlowUrl, storedKey, storeKey, tilesFor, type FlowSegment } from '../traffic/tomtom';
import {
  CONGESTED_RATIO, DEFAULT_FLOW_FLOOR, DETAIL, GROUPS, MAX_CELLS_PER_SIDE, MAX_TILES, PCU, ROAD_TYPES, SPEED_CURVE, SPEED_REF_KMH, speedFactor
} from '../traffic/params';

type SideTab = 'traffic' | 'grid';

interface Settings {
  domainKm: number; cellM: number; z: number; metric: Metric; efMode: EfMode; flowMode: FlowMode; floor: number;
  vehicle: Vehicle; applyLevers: boolean; opacity: number; showFlow: boolean; flowOpacity: number; showGrid: boolean; tab: SideTab;
}

const DEFAULTS: Settings = {
  domainKm: 40, cellM: 200, z: 12, metric: 'congestion', efMode: 'speed', flowMode: 'speed', floor: DEFAULT_FLOW_FLOOR,
  vehicle: 'all', applyLevers: true, opacity: 0.85, showFlow: true, flowOpacity: 0.45, showGrid: true, tab: 'traffic'
};

/* Survives leaving the page and coming back. */
let saved: Settings = DEFAULTS;

interface LoadInfo { tiles: number; requests: number; failed: number; bytes: number; features: number; segments: number; fetchedFrom: number; fetchedTo: number }
interface SegState { loading: boolean; error: string; seg: FlowSegment | null }

const METRICS: { key: Metric; label: string }[] = [
  { key: 'congestion', label: 'Congestion' }, { key: 'speed', label: 'Speed' }, { key: 'vkt', label: 'Vehicle-km' },
  { key: 'present', label: 'Vehicles' }, { key: 'emission', label: 'Emission' }, { key: 'uplift', label: 'Speed effect' }
];
const METRIC_TITLE: Record<Metric, string> = {
  congestion: 'Congestion', speed: 'Traffic speed', vkt: 'Vehicle-km per hour', present: 'Vehicles on the road',
  emission: 'Emission', uplift: 'Speed-based against fixed factor'
};

const gradient = (stops: [number, string][]) => 'linear-gradient(90deg,' + stops.map(([t, c]) => `${c} ${t * 100}%`).join(',') + ')';
const deltaClass = (x: number | null | undefined) => x == null || !isFinite(x) || Math.abs(x) < 0.0005 ? 'delta' : x < 0 ? 'delta good' : 'delta bad';
const fmtN = (x: number) => !isFinite(x) || x <= 0 ? '0' : x >= 1000 ? fmtInt(x) : x >= 10 ? x.toFixed(0) : x >= 1 ? x.toFixed(1) : x.toFixed(2);
const fmtKmh = (x: number | null | undefined) => x == null || !(x >= 0) ? '—' : Math.round(x) + ' km/h';
const fmtKm = (x: number) => x >= 100 ? fmtInt(x) : x.toFixed(1);
const clock = (t: number) => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

function fmtMetric(m: Metric, x: number) {
  if (m === 'uplift') return fmtChange(x);
  if (!(x >= 0)) return '—';
  if (m === 'congestion') return fmtPct(x);
  if (m === 'speed') return Math.round(x) + ' km/h';
  if (m === 'emission') return fmtG(x);
  return fmtN(x);
}

/* Road-class totals with the vehicle filter applied. */
function summarise(g: GroupStats, on: (c: ClassKey) => boolean) {
  let vk = 0, vkAll = 0, ef = 0, es = 0, present = 0;
  g.byClass.forEach((x, ci) => {
    vkAll += x.vk;
    if (!on(CLASS_KEYS[ci])) return;
    vk += x.vk; ef += x.ef; es += x.es; present += x.present;
  });
  const open = g.dirKm - g.closedKm;
  return { vk, vkAll, ef, es, present, open, flow: open > 0 ? vkAll / open : 0 };
}

export default function TrafficPage({ state, setState, v }: { state: AppState; setState: SetState; v: View }) {
  const [s, setS] = useState<Settings>(saved);
  const set = (patch: Partial<Settings>) => setS(prev => (saved = { ...prev, ...patch }));

  const [key, setKey] = useState(() => BUILD_KEY || storedKey());
  const mapEl = useRef<HTMLDivElement>(null);
  const ctrl = useRef<MapController | null>(null);
  const worker = useRef<Worker | null>(null);
  const reqId = useRef(0);
  const loadReq = useRef(0);
  const refreshNext = useRef(false);
  const resultRef = useRef<TrafficResult | null>(null);
  const selCell = useRef<[number, number] | null>(null);
  const hoverSink = useRef<(h: HoverInfo | null) => void>(() => {});
  const clickRef = useRef<(row: number, col: number, lat: number, lng: number) => void>(() => {});

  const [result, setResult] = useState<TrafficResult | null>(null);
  const [loadInfo, setLoadInfo] = useState<LoadInfo | null>(null);
  const [loadedSeq, setLoadedSeq] = useState(0);
  const [refreshSeq, setRefreshSeq] = useState(0);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [inspect, setInspect] = useState<TrafficInspect | null>(null);
  const [seg, setSeg] = useState<SegState | null>(null);

  const spec = SPECIES.find(x => x.key === state.species)!;
  const vehicleName = s.vehicle === 'all' ? 'All vehicles' : classes.find(c => c.key === s.vehicle)!.name;
  const on = (c: ClassKey) => s.vehicle === 'all' || s.vehicle === c;
  const leversOn = s.applyLevers && v.on;

  /* ── model inputs ─────────────────────────────────────────────────── */
  const baseFleet = useMemo(() => fleet(NO_LEVERS), []);
  const params: TrafficParams = useMemo(() => {
    const fl = s.applyLevers ? v.scenFleet : baseFleet;
    const ef = {} as Record<ClassKey, number>, classScale = {} as Record<ClassKey, number>;
    CLASS_KEYS.forEach(c => {
      ef[c] = fleetEF(fl, c, state.species);
      classScale[c] = fl[c].count / classes.find(k => k.key === c)!.count;
    });
    return {
      domainKm: s.domainKm, cellM: s.cellM, species: state.species, vehicle: s.vehicle, ef, classScale,
      flowMode: s.flowMode, floor: s.floor, hourFactor: diurnal[v.hr] / 100, efMode: s.efMode, metric: s.metric
    };
  }, [s, state.species, v.hr, v.scenFleet, baseFleet]);
  const runKey = JSON.stringify(params);

  const tileSet = useMemo(() => {
    const g = gridGeom(s.domainKm, s.cellM, MAX_CELLS_PER_SIDE);
    const tiles = tilesFor(gridBounds(g), s.z);
    return { tiles, n: g.n, id: s.z + ':' + tiles.map(t => t.join(',')).join(';') };
  }, [s.domainKm, s.cellM, s.z]);
  const tooMany = tileSet.tiles.length > MAX_TILES;

  /* ── mount: map + worker ──────────────────────────────────────────── */
  useEffect(() => {
    const c = new MapController(mapEl.current!, {
      onHover: h => hoverSink.current(h),
      onCellClick: (row, col, lat, lng) => clickRef.current(row, col, lat, lng),
      onJunctionClick: () => {}
    });
    ctrl.current = c;

    const w = new Worker(new URL('../traffic/trafficWorker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'progress') {
        if (m.reqId === loadReq.current) setProgress({ done: m.done, total: m.total });
      } else if (m.type === 'loaded') {
        if (m.reqId !== loadReq.current) return;
        const { type: _t, reqId: _r, ...info } = m;
        setLoadInfo(info as LoadInfo); setProgress(null); setError('');
        setLoadedSeq(x => x + 1);
      } else if (m.type === 'result') {
        const res = m as TrafficResult;
        if (res.reqId !== reqId.current) return;
        resultRef.current = res;
        c.setRaster(res);
        setResult(res); setBusy(false);
        if (selCell.current) {
          const [row, col] = selCell.current;
          if (row < res.geom.n && col < res.geom.n) { c.selectCell(row, col); w.postMessage({ type: 'inspect', row, col }); }
          else { selCell.current = null; c.selectCell(null, null); setInspect(null); }
        }
      } else if (m.type === 'inspect') {
        setInspect(m.result);
      } else if (m.type === 'error') {
        setError(m.message); setProgress(null); setBusy(false);
      }
    };
    return () => { w.terminate(); c.destroy(); ctrl.current = null; worker.current = null; };
  }, []);

  /* ── fetch the flow tiles for the grid footprint ──────────────────── */
  useEffect(() => {
    if (!key || tooMany || !worker.current) return;
    loadReq.current += 1;
    setError('');
    setProgress({ done: 0, total: tileSet.tiles.length * 2 });
    worker.current.postMessage({ type: 'load', reqId: loadReq.current, key, z: s.z, tiles: tileSet.tiles, refresh: refreshNext.current });
    refreshNext.current = false;
  }, [key, tileSet.id, tooMany, refreshSeq]);

  /* ── recompute on any input change, once a snapshot is in ─────────── */
  useEffect(() => {
    if (!loadedSeq) return;
    const t = setTimeout(() => {
      reqId.current += 1;
      setBusy(true);
      worker.current?.postMessage({ type: 'compute', reqId: reqId.current, params });
    }, 60);
    return () => clearTimeout(t);
  }, [runKey, loadedSeq]);

  useEffect(() => { ctrl.current?.setOpacity(s.opacity); }, [s.opacity]);
  useEffect(() => { ctrl.current?.setVisibility({ roads: false, grid: s.showGrid, junctions: false }); }, [s.showGrid]);
  useEffect(() => {
    ctrl.current?.setOverlayTiles(key && s.showFlow ? rasterFlowUrl(key) : null, s.flowOpacity, 'Traffic flow © TomTom');
  }, [key, s.showFlow, s.flowOpacity]);

  clickRef.current = (row, col, lat, lng) => {
    selCell.current = [row, col];
    ctrl.current?.selectCell(row, col);
    worker.current?.postMessage({ type: 'inspect', row, col });
    if (!key) return;
    setSeg({ loading: true, error: '', seg: null });
    ctrl.current?.setHighlight(null);
    fetchFlowSegment(lat, lng, key)
      .then(sg => {
        if (selCell.current?.[0] !== row || selCell.current?.[1] !== col) return;
        setSeg({ loading: false, error: '', seg: sg });
        ctrl.current?.setHighlight(sg.coords);
      })
      .catch(err => setSeg({ loading: false, error: err instanceof Error ? err.message : String(err), seg: null }));
  };

  const refresh = () => { refreshNext.current = true; setRefreshSeq(x => x + 1); };
  const saveKey = (k: string) => { storeKey(k); setKey(k); };
  const forgetKey = () => { storeKey(''); setKey(BUILD_KEY); setLoadInfo(null); setResult(null); ctrl.current?.setOverlayTiles(null); };

  /* ── derived display ──────────────────────────────────────────────── */
  const geom = result?.geom;
  const rows = useMemo(() => result ? result.groups.map((g, gi) => ({ g, gi, ...summarise(g, on) })) : [], [result, s.vehicle]);
  const total = useMemo(() => {
    if (!rows.length) return null;
    const sum = (f: (r: typeof rows[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
    const open = sum(r => r.open), dirKm = sum(r => r.g.dirKm), vkAll = sum(r => r.vkAll);
    const meanRatio = open ? sum(r => r.g.meanRatio * r.open) / open : 0;
    const meanSpeed = dirKm ? sum(r => r.g.meanSpeed * r.g.dirKm) / dirKm : 0;
    return {
      lenKm: sum(r => r.g.lenKm), dirKm, open, closedKm: sum(r => r.g.closedKm),
      meanRatio, meanSpeed, freeFlow: meanRatio > 0 ? meanSpeed / meanRatio : 0,
      congestionLevel: open ? sum(r => (r.g.congestionLevel + 1) * r.open) / open - 1 : 0,
      congestedShare: open ? sum(r => r.g.congestedShare * r.open) / open : 0,
      vktSpeed: vkAll ? sum(r => r.g.vktSpeed * r.vkAll) / vkAll : 0,
      vk: sum(r => r.vk), vkAll, ef: sum(r => r.ef), es: sum(r => r.es), present: sum(r => r.present),
      flow: open ? vkAll / open : 0
    };
  }, [rows]);
  const classRows = useMemo(() => {
    if (!result) return [];
    return classes.map((c, ci) => {
      const t = result.groups.reduce((a, g) => ({ vk: a.vk + g.byClass[ci].vk, ef: a.ef + g.byClass[ci].ef, es: a.es + g.byClass[ci].es, present: a.present + g.byClass[ci].present }), { vk: 0, ef: 0, es: 0, present: 0 });
      return { key: c.key, name: c.name, color: CATPALETTE[ci], active: on(c.key), ...t };
    });
  }, [result, s.vehicle]);
  const classVkSum = classRows.reduce((a, r) => a + r.vk, 0) || 1;
  const classESum = classRows.filter(r => r.active).reduce((a, r) => a + (s.efMode === 'speed' ? r.es : r.ef), 0) || 1;
  const upliftTotal = total && total.ef > 0 ? total.es / total.ef - 1 : null;
  const hourLabel = String(v.hr).padStart(2, '0') + ':00';
  const efLabel = s.efMode === 'speed' ? 'speed-based factor' : 'fixed factor';

  const status = !key ? 'Add a TomTom API key to load live traffic'
    : tooMany ? `${tileSet.tiles.length} tiles a style is over the ${MAX_TILES} limit — shrink the grid or use Main roads`
    : error ? error
    : progress ? `Loading TomTom flow tiles… ${progress.done} / ${progress.total}`
    : busy ? 'Computing grid…'
    : geom && loadInfo ? `${fmtInt(geom.n)} × ${fmtInt(geom.n)} cells · snapshot ${clock(loadInfo.fetchedTo)} · ${result!.ms} ms`
    : 'Waiting for TomTom…';

  const legendFoot: Record<Metric, string> = {
    congestion: '1 − current / free-flow speed, road-length weighted across road classes · TomTom relative flow',
    speed: 'TomTom current speed, road-length weighted across road classes',
    vkt: `veh-km/hr in each cell · ${vehicleName.toLowerCase()} · log scale, 3 decades`,
    present: 'vehicles on the road in each cell now = veh-km/hr ÷ speed · log scale, 3 decades',
    emission: `g/hr per cell · ${efLabel} · log scale, 3 decades`,
    uplift: `green where traffic runs faster than the ${SPEED_REF_KMH} km/h reference (factor falls), red where slower (factor rises)`
  };

  const exportAsc = () => {
    const r = resultRef.current;
    if (!r) return;
    const vals = r.values.map(x => (isFinite(x) && (x >= 0 || s.metric === 'uplift') ? x : -9999));
    const tag = `bengaluru_traffic_${s.metric}${['vkt', 'present', 'emission'].includes(s.metric) ? '_' + s.vehicle : ''}${s.metric === 'emission' ? `_${state.species}_${s.efMode}` : ''}_${r.geom.cell}m`;
    download(tag + '.asc', toAsc(vals, r.geom));
    download(tag + '.prj', PRJ_WKT);
  };
  const exportCsv = () => {
    if (!total) return;
    const head = ['road_class', 'road_km', 'direction_km', 'closed_km', 'mean_speed_kmh', 'vkt_weighted_speed_kmh', 'free_flow_kmh', 'speed_ratio', 'congestion_level', 'congested_share',
      'flow_veh_hr_per_direction', 'veh_km_hr', 'vehicles_on_road', `${state.species}_fixed_g_hr`, `${state.species}_speed_g_hr`];
    const line = (name: string, x: { lenKm: number; dirKm: number; closedKm: number; meanSpeed: number; vktSpeed: number; freeFlow: number; meanRatio: number; congestionLevel: number; congestedShare: number; flow: number; vk: number; present: number; ef: number; es: number }) =>
      [name, x.lenKm, x.dirKm, x.closedKm, x.meanSpeed, x.vktSpeed, x.freeFlow, x.meanRatio, x.congestionLevel, x.congestedShare, x.flow, x.vk, x.present, x.ef, x.es]
        .map(c => typeof c === 'number' ? +c.toPrecision(6) : c).join(',');
    const out = [head.join(','), ...rows.map(r => line(GROUPS[r.gi].key, { ...r.g, ...r })), line('total', total)];
    download(`bengaluru_traffic_by_road_class_${state.species}_${s.vehicle}.csv`, out.join('\n') + '\n', 'text/csv');
  };

  return (
    <div className="stack">
      <div className="blueprint gis-toolbar">
        <label className="gis-field">
          <span className="eyebrow">Pollutant</span>
          <select className="field-select" value={state.species} onChange={e => setState({ species: e.target.value as SpeciesKey })}>
            {SPECIES.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </label>
        <label className="gis-field">
          <span className="eyebrow">Vehicle type</span>
          <select className="field-select" value={s.vehicle} onChange={e => set({ vehicle: e.target.value as Vehicle })}>
            <option value="all">All vehicles</option>
            {classes.map(c => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>
        </label>
        <div className="gis-field">
          <span className="eyebrow">Show</span>
          <div className="seg-row">
            {METRICS.map(m => (
              <button key={m.key} type="button" className={'tab' + (s.metric === m.key ? ' on' : '')} onClick={() => set({ metric: m.key })}>{m.label}</button>
            ))}
          </div>
        </div>
        <div className="gis-status" role="status">
          <span className={'gis-dot' + (progress || busy ? ' busy' : error || tooMany || !key ? ' err' : '')} />
          <span>{status}</span>
          {key && !tooMany && <button type="button" className="tab tab-xs" onClick={refresh} disabled={!!progress}>Refresh</button>}
        </div>
      </div>

      <div className="gis-body">
        <div className="blueprint gis-map-card">
          <div ref={mapEl} className="gis-map" />
          {progress && <div className="tt-progress"><i style={{ width: (progress.total ? progress.done / progress.total * 100 : 0) + '%' }} /></div>}

          <div className="gis-legend">
            <div className="gis-legend-title">
              {METRIC_TITLE[s.metric]}{s.metric === 'emission' || s.metric === 'uplift' ? ' · ' + spec.label : ''}
              {['vkt', 'present', 'emission'].includes(s.metric) ? ' · ' + vehicleName : ''}{leversOn && ['vkt', 'present', 'emission', 'uplift'].includes(s.metric) ? ' · with levers' : ''}
            </div>
            <div className="gis-legend-bar" style={{ background: gradient(s.metric === 'uplift' ? DIVERGING_STOPS : RAMP_STOPS) }} />
            <div className="gis-legend-ticks">
              {(result?.legend || []).map(t => (
                <span key={t.t} style={{ left: t.t * 100 + '%' }}>{fmtMetric(s.metric, t.v)}</span>
              ))}
            </div>
            <div className="gis-legend-foot">{legendFoot[s.metric]} · clear where TomTom has no road</div>
            <div className="gis-legend-keys">
              {s.showFlow && key && <span><i className="tt-key-flow" /> TomTom flow lines, fast → stopped</span>}
              <span><i className="gis-key-frame" /> Grid domain</span>
            </div>
          </div>

          <HoverBox register={fn => { hoverSink.current = fn; }} result={resultRef} metric={s.metric} speciesLabel={spec.label} />
          <button type="button" className="tab tab-xs gis-fit" onClick={() => ctrl.current?.fitGrid()}>Fit grid</button>
          {!key && <KeyForm onSave={saveKey} />}
        </div>

        <div className="gis-side">
          <div className="gis-side-tabs" role="tablist">
            {([['traffic', 'Traffic & emission'], ['grid', 'Map & grid']] as [SideTab, string][]).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={s.tab === k} className={'tab' + (s.tab === k ? ' on' : '')} onClick={() => set({ tab: k })}>{label}</button>
            ))}
          </div>

          {s.tab === 'traffic' && (
            <section className="blueprint gis-panel">
              <div className="kicker">Emission = vehicles × vehicle-km × factor</div>
              <div className="gis-impact">
                <div>
                  <div className="eyebrow">Fixed factor · total</div>
                  <div className="gis-impact-v"><b>{total ? fmtG(total.ef) : '—'}</b><small>/hr</small></div>
                  <div className="delta">{spec.label} · {vehicleName.toLowerCase()}</div>
                </div>
                <div>
                  <div className="eyebrow">Speed-based factor</div>
                  <div className="gis-impact-v"><b>{total ? fmtG(total.es) : '—'}</b><small>/hr</small></div>
                  <div className={deltaClass(upliftTotal)}>{upliftTotal != null ? `${fmtChange(upliftTotal)} at today's speeds` : '—'}</div>
                </div>
              </div>
              <div className="gis-field">
                <span className="eyebrow">Emission factor on the map</span>
                <div className="seg-row">
                  <button type="button" className={'tab' + (s.efMode === 'fixed' ? ' on' : '')} onClick={() => set({ efMode: 'fixed' })}>Fixed · total</button>
                  <button type="button" className={'tab' + (s.efMode === 'speed' ? ' on' : '')} onClick={() => set({ efMode: 'speed' })}>Speed-based</button>
                </div>
              </div>

              <div className="gis-sub">Number of vehicles</div>
              <div className="seg-row">
                <button type="button" className={'tab' + (s.flowMode === 'speed' ? ' on' : '')} onClick={() => set({ flowMode: 'speed' })}>From TomTom speed</button>
                <button type="button" className={'tab' + (s.flowMode === 'counts' ? ' on' : '')} onClick={() => set({ flowMode: 'counts' })}>Road-class counts</button>
              </div>
              {s.flowMode === 'speed' ? (
                <Row label="Flow at free-flow speed" value={fmtPct(s.floor) + ' of capacity'}
                  note="TomTom gives speed, not counts. Flow is read off a speed–flow curve against each road's lane capacity; this sets how busy a road running at free-flow speed is.">
                  <Slider label="Flow at free-flow speed" value={s.floor} min={0} max={0.6} step={0.05} onChange={x => set({ floor: x })} />
                </Row>
              ) : (
                <p className="small pretty" style={{ margin: 0 }}>Peak-hour counts per road class × the diurnal index for {hourLabel} ({diurnal[v.hr]}), as on the QGIS map. Change the hour in the header. TomTom speeds still set congestion and the speed-based factor.</p>
              )}

              <div className="gis-sub">Fleet</div>
              <Check on={s.applyLevers} set={x => set({ applyLevers: x })}>Apply the dashboard levers</Check>
              <p className="small pretty" style={{ margin: 0 }}>
                {v.on ? (s.applyLevers ? 'Levers are active: the engine mix sets each class\'s factor and the traffic sliders scale its vehicle numbers.' : 'Levers are set but not applied here.') : 'No lever set. The factors are the dashboard\'s Vahan-mix factors; move levers on Control levers or the QGIS map.'}
              </p>

              <div className="gis-sub">TomTom layer</div>
              <Check on={s.showFlow} set={x => set({ showFlow: x })} disabled={!key}>Flow lines on the map</Check>
              {s.showFlow && (
                <Row label="Flow line opacity" value={fmtPct(s.flowOpacity)}>
                  <Slider label="Flow line opacity" value={s.flowOpacity} min={0.2} max={1} step={0.05} onChange={x => set({ flowOpacity: x })} />
                </Row>
              )}
              {loadInfo && (
                <dl className="gis-dl">
                  <dt>Snapshot</dt><dd>{clock(loadInfo.fetchedFrom) === clock(loadInfo.fetchedTo) ? clock(loadInfo.fetchedTo) : `${clock(loadInfo.fetchedFrom)}–${clock(loadInfo.fetchedTo)}`}</dd>
                  <dt>Flow tiles</dt><dd>{loadInfo.requests} requests · {(loadInfo.bytes / 1e6).toFixed(1)} MB{loadInfo.failed ? ` · ${loadInfo.failed} failed` : ''}</dd>
                  <dt>Road segments</dt><dd>{fmtInt(loadInfo.segments)}</dd>
                </dl>
              )}
            </section>
          )}

          {s.tab === 'grid' && (
            <section className="blueprint gis-panel">
              <div className="kicker">Grid geometry</div>
              <Row label="Grid extent" value={`${s.domainKm} × ${s.domainKm} km`}>
                <Slider label="Grid extent" value={s.domainKm} min={DOMAIN_MIN_KM} max={DOMAIN_MAX_KM} step={2} onChange={x => set({ domainKm: x })} />
              </Row>
              <Row label="Cell size" value={`${s.cellM} m`}>
                <Slider label="Cell size" value={Math.max(0, CELL_SIZES.indexOf(s.cellM))} min={0} max={CELL_SIZES.length - 1} step={1} onChange={i => set({ cellM: CELL_SIZES[i] })} />
                <div className="gis-ticks">{CELL_SIZES.map((c, i) => <span key={c} style={{ left: (i / (CELL_SIZES.length - 1)) * 100 + '%' }}>{[50, 200, 500, 1000].includes(c) ? (c >= 1000 ? '1 km' : c) : ''}</span>)}</div>
              </Row>
              <div className="gis-field">
                <span className="eyebrow">Road detail</span>
                <div className="seg-row">
                  {DETAIL.map(d => <button key={d.z} type="button" className={'tab' + (s.z === d.z ? ' on' : '')} onClick={() => set({ z: d.z })} title={d.note}>{d.label}</button>)}
                </div>
              </div>
              <dl className="gis-dl">
                <dt>Cells</dt><dd>{fmtInt(tileSet.n)} × {fmtInt(tileSet.n)} = {fmtInt(tileSet.n * tileSet.n)}</dd>
                <dt>Cells on a road</dt><dd>{result ? `${fmtInt(result.roadCells)} (${fmtPct(result.roadCells / (result.geom.n * result.geom.n))})` : '—'}</dd>
                <dt>Flow tiles</dt><dd>{tileSet.tiles.length} × 2 styles, zoom {s.z}</dd>
              </dl>
              <p className="small pretty" style={{ margin: 0 }}>{DETAIL.find(d => d.z === s.z)?.note}. Each load costs {tileSet.tiles.length * 2} of the TomTom tile allowance; clicking a cell costs one flow-segment request.</p>
              {Math.round(s.domainKm * 1000 / s.cellM) > MAX_CELLS_PER_SIDE && <p className="gis-warn">Capped at {MAX_CELLS_PER_SIDE} cells a side — the grid is trimmed to {(MAX_CELLS_PER_SIDE * s.cellM / 1000).toFixed(0)} km at this cell size.</p>}
              {tooMany && <p className="gis-warn">{tileSet.tiles.length} tiles per style is over the {MAX_TILES} limit. Shrink the grid or switch to Main roads.</p>}

              <div className="gis-sub">Layers</div>
              <Check on={s.showGrid} set={x => set({ showGrid: x })}>Cell outlines</Check>
              <Row label="Grid opacity" value={fmtPct(s.opacity)}>
                <Slider label="Grid opacity" value={s.opacity} min={0.2} max={1} step={0.02} onChange={x => set({ opacity: x })} />
              </Row>

              <div className="gis-sub">TomTom API key</div>
              <p className="small pretty" style={{ margin: 0 }}>
                {BUILD_KEY ? 'From the build (VITE_TOMTOM_API_KEY).' : key ? 'Pasted into this browser; not sent anywhere but TomTom.' : 'None yet.'}
              </p>
              {!BUILD_KEY && key && <button type="button" className="tab tab-xs" style={{ alignSelf: 'flex-start' }} onClick={forgetKey}>Forget this key</button>}
              <button type="button" className="tab tab-xs" style={{ alignSelf: 'flex-start' }} onClick={() => { saved = DEFAULTS; setS(DEFAULTS); }}>Reset map settings</button>
            </section>
          )}
        </div>
      </div>

      <div className="gis-grid-3">
        <section className="blueprint panel">
          <div className="panel-head">
            <h4>Network now</h4>
            <span className="meta">{loadInfo ? 'TomTom ' + clock(loadInfo.fetchedTo) : ''} · {spec.label} · {vehicleName}{leversOn ? ' · with levers' : ''}</span>
          </div>
          {total ? (
            <div className="gis-tiles">
              <Tile k="Traffic speed" v={String(Math.round(total.meanSpeed))} u="km/h" sub={`free flow ${Math.round(total.freeFlow)} km/h · ${Math.round(total.vktSpeed)} km/h weighted by vehicle-km`} />
              <Tile k="Congestion level" v={'+' + (total.congestionLevel * 100).toFixed(0)} u="% travel time" sub={`${fmtPct(total.congestedShare)} of road below half of free-flow speed`} />
              <Tile k="Vehicle-km" v={fmtN(total.vk)} u="veh-km/hr" sub={`${fmtN(total.present)} vehicles on the road now`} />
              <Tile k="Vehicles per hour" v={fmtN(total.flow)} u="per direction" sub="mean flow past a point, all classes" />
              <Tile k="Emission, fixed factor" v={fmtG(total.ef)} u="/hr" sub="the total — speed not considered" />
              <Tile k="Emission, speed-based" v={fmtG(total.es)} u="/hr" sub={`${fmtChange(upliftTotal)} against the fixed factor`} />
            </div>
          ) : <p className="meta">{key ? 'Waiting for the first snapshot.' : 'Add a TomTom key to start.'}</p>}
        </section>

        <section className="blueprint panel">
          <div className="panel-head">
            <h4>Cell inspector</h4>
            <span className="meta">{inspect ? `row ${inspect.row} · col ${inspect.col}` : 'click a cell on the map'}</span>
          </div>
          {inspect ? <Inspector r={inspect} seg={seg} speciesLabel={spec.label} efMode={s.efMode} on={on} /> : (
            <p className="meta pretty" style={{ margin: 0 }}>Click any cell to see its roads class by class — TomTom speed, the flow it implies, the vehicle-km by class and the emission at both factors — and TomTom's live reading for the road under the click.</p>
          )}
        </section>

        <section className="blueprint panel">
          <div className="panel-head">
            <h4>Speed and the emission factor</h4>
            <span className="meta">{spec.label} · SCF(v) on the fleet factor</span>
          </div>
          <SpeedCurve species={state.species} marks={rows.filter(r => r.vkAll > 0).map(r => ({ key: r.g.key, letter: GROUPS[r.gi].label[0], label: GROUPS[r.gi].label, v: r.g.vktSpeed }))} />
          <p className="meta pretty" style={{ margin: 'var(--space-2) 0 0' }}>
            The fixed factor holds at {SPEED_REF_KMH} km/h. Stop-go traffic below it burns more per km, so a congested road emits more than its vehicle-km alone suggest; free-running traffic emits less until load at speed takes over.
          </p>
        </section>
      </div>

      <section className="blueprint panel">
        <div className="panel-head">
          <h4>By road class</h4>
          <span className="meta">{spec.label} · {vehicleName} · in the {geom ? `${(geom.n * geom.cell / 1000).toFixed(0)} km` : ''} grid{s.flowMode === 'counts' ? ` · counts at ${hourLabel}` : ' · flow from TomTom speed'}</span>
        </div>
        <div className="gis-table-wrap">
          <table className="gis-table compact">
            <thead>
              <tr>
                <th>Road class</th><th className="r">Road km</th><th className="r">Speed</th><th className="r">Free flow</th><th className="r">Congestion</th>
                <th className="r">Congested</th><th className="r">Veh/hr per dir.</th><th className="r">Veh-km/hr</th><th className="r">On road now</th>
                <th className="r">Fixed factor</th><th className="r">Speed-based</th><th className="r">Change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.g.key}>
                  <td><span className="hd" style={{ fontSize: 12.5 }}>{GROUPS[r.gi].label}</span> <span className="small">{GROUPS[r.gi].note}</span></td>
                  <td className="r">{fmtKm(r.g.lenKm)}</td>
                  <td className="r hd">{fmtKmh(r.g.meanSpeed)}</td>
                  <td className="r">{fmtKmh(r.g.freeFlow)}</td>
                  <td className="r">+{(r.g.congestionLevel * 100).toFixed(0)}%</td>
                  <td className="r">{fmtPct(r.g.congestedShare)}</td>
                  <td className="r">{fmtN(r.flow)}</td>
                  <td className="r">{fmtN(r.vk)}</td>
                  <td className="r">{fmtN(r.present)}</td>
                  <td className={'r' + (s.efMode === 'fixed' ? ' hd' : '')}>{fmtG(r.ef)}</td>
                  <td className={'r' + (s.efMode === 'speed' ? ' hd' : '')}>{fmtG(r.es)}</td>
                  <td className={'r ' + deltaClass(r.ef ? r.es / r.ef - 1 : null)}>{fmtChange(r.ef ? r.es / r.ef - 1 : null)}</td>
                </tr>
              ))}
              {total && (
                <tr className="tt-total">
                  <td className="hd">All roads</td>
                  <td className="r">{fmtKm(total.lenKm)}</td>
                  <td className="r hd">{fmtKmh(total.meanSpeed)}</td>
                  <td className="r">{fmtKmh(total.freeFlow)}</td>
                  <td className="r">+{(total.congestionLevel * 100).toFixed(0)}%</td>
                  <td className="r">{fmtPct(total.congestedShare)}</td>
                  <td className="r">{fmtN(total.flow)}</td>
                  <td className="r">{fmtN(total.vk)}</td>
                  <td className="r">{fmtN(total.present)}</td>
                  <td className={'r' + (s.efMode === 'fixed' ? ' hd' : '')}>{fmtG(total.ef)}</td>
                  <td className={'r' + (s.efMode === 'speed' ? ' hd' : '')}>{fmtG(total.es)}</td>
                  <td className={'r ' + deltaClass(upliftTotal)}>{fmtChange(upliftTotal)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="meta pretty" style={{ margin: 'var(--space-3) 0 0' }}>
          Speed and free flow are road-length weighted (the vehicle-km weighted speed the emission sees is on the speed curve above); congestion is TomTom's measure, extra travel time against free flow; congested is the share of road below {fmtPct(CONGESTED_RATIO)} of free-flow speed.
          {total && total.closedKm > 0 ? ` ${fmtKm(total.closedKm)} direction-km are closed and carry no traffic.` : ''}
        </p>
      </section>

      <section className="blueprint panel">
        <div className="panel-head">
          <h4>By vehicle class</h4>
          <span className="meta">{spec.label} · all roads · the six classes of the dashboard{leversOn ? ' · with levers' : ''}</span>
        </div>
        <div className="gis-table-wrap">
          <table className="gis-table compact">
            <thead>
              <tr>
                <th /><th>Class</th><th className="r">Veh-km/hr</th><th className="r">Share</th><th className="r">On road now</th>
                <th className="r">Factor, g/km</th><th className="r">At today's speeds</th><th className="r">Fixed factor</th><th className="r">Speed-based</th><th className="r">Share of {efLabel}</th>
              </tr>
            </thead>
            <tbody>
              {classRows.map(r => (
                <tr key={r.key} className={r.active ? '' : 'tt-dim'}>
                  <td><span className="gis-sw" style={{ background: r.color }} /></td>
                  <td className="hd">{r.name}</td>
                  <td className="r">{fmtN(r.vk)}</td>
                  <td className="r">{fmtPct(r.vk / classVkSum, 1)}</td>
                  <td className="r">{fmtN(r.present)}</td>
                  <td className="r">{params.ef[r.key].toPrecision(3)}</td>
                  <td className="r">{r.vk ? (r.es / r.vk).toPrecision(3) : '—'}</td>
                  <td className="r">{fmtG(r.ef)}</td>
                  <td className="r">{fmtG(r.es)}</td>
                  <td className="r hd">{r.active ? fmtPct((s.efMode === 'speed' ? r.es : r.ef) / classESum, 1) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="meta pretty" style={{ margin: 'var(--space-3) 0 0' }}>
          Factor is the fleet-weighted {spec.label} factor from the dashboard's Vahan mix (Emission factors page); at today's speeds it is multiplied by SCF at each road's TomTom speed, weighted by where each class drives.
        </p>
      </section>

      <Method species={state.species} speciesLabel={spec.label} onExportAsc={exportAsc} onExportCsv={exportCsv} ready={!!result} />
    </div>
  );
}

/* ── pieces ──────────────────────────────────────────────────────────── */

function KeyForm({ onSave }: { onSave: (k: string) => void }) {
  const [k, setK] = useState('');
  return (
    <div className="tt-key">
      <form className="tt-key-card" onSubmit={e => { e.preventDefault(); if (k.trim()) onSave(k.trim()); }}>
        <div className="kicker">TomTom API key needed</div>
        <p className="small pretty" style={{ margin: 0 }}>
          Put <code>VITE_TOMTOM_API_KEY=…</code> in <code>.env.local</code> and restart the dev server (or set the <code>TOMTOM_API_KEY</code> secret for the deployed site), or paste a key here. A pasted key is kept in this browser only.
        </p>
        <input className="tt-input" value={k} onChange={e => setK(e.target.value)} placeholder="TomTom API key" autoComplete="off" spellCheck={false} />
        <button type="submit" className="tab on" style={{ alignSelf: 'flex-start' }} disabled={!k.trim()}>Use this key</button>
      </form>
    </div>
  );
}

function HoverBox({ register, result, metric, speciesLabel }: {
  register: (fn: (h: HoverInfo | null) => void) => void;
  result: { current: TrafficResult | null }; metric: Metric; speciesLabel: string;
}) {
  const [h, setH] = useState<HoverInfo | null>(null);
  useEffect(() => { register(setH); }, [register]);
  const r = result.current;
  if (!h || !r) return null;
  const i = h.row * r.geom.n + h.col, f = r.fields;
  if (!(f.congestion[i] >= 0) && !(f.speed[i] >= 0)) return null;
  return (
    <div className="gis-hover">
      <div className="eyebrow">Cell {h.row} · {h.col}</div>
      <div className="gis-hover-v">{fmtMetric(metric, f[metric][i])}</div>
      <dl className="gis-dl tt-hover-dl">
        <dt>Speed</dt><dd>{fmtKmh(f.speed[i])}</dd>
        <dt>Congestion</dt><dd>{f.congestion[i] >= 0 ? fmtPct(f.congestion[i]) : '—'}</dd>
        <dt>Veh-km/hr</dt><dd>{fmtN(f.vkt[i])}</dd>
        <dt>{speciesLabel}</dt><dd>{fmtG(f.emission[i])}/hr</dd>
      </dl>
    </div>
  );
}

function Inspector({ r, seg, speciesLabel, efMode, on }: { r: TrafficInspect; seg: SegState | null; speciesLabel: string; efMode: EfMode; on: (c: ClassKey) => boolean }) {
  const groups = r.groups.filter(g => g.dirKm > 0);
  const byClass = classes.map((c, ci) => ({
    key: c.key, name: c.name, color: CATPALETTE[ci], active: on(c.key),
    vk: groups.reduce((a, g) => a + g.byClass[ci].vk, 0),
    e: groups.reduce((a, g) => a + (efMode === 'speed' ? g.byClass[ci].es : g.byClass[ci].ef), 0)
  }));
  const maxE = Math.max(1e-12, ...byClass.map(x => x.e));
  return (
    <div className="gis-insp">
      {groups.length ? (
        <table className="gis-table compact">
          <thead>
            <tr><th>Road</th><th className="r">Speed</th><th className="r">Cong.</th><th className="r">Veh/hr</th><th className="r">Veh-km</th><th className="r">Fixed</th><th className="r">Speed</th></tr>
          </thead>
          <tbody>
            {groups.map(g => {
              const ef = g.byClass.reduce((a, x, ci) => a + (on(CLASS_KEYS[ci]) ? x.ef : 0), 0);
              const es = g.byClass.reduce((a, x, ci) => a + (on(CLASS_KEYS[ci]) ? x.es : 0), 0);
              return (
                <tr key={g.key}>
                  <td className="hd">{GROUPS.find(x => x.key === g.key)!.label}</td>
                  <td className="r" title={g.measured ? 'TomTom absolute speed' : 'TomTom speed ratio × assumed free-flow speed'}>{fmtKmh(g.speed)}{g.measured ? '' : '*'}</td>
                  <td className="r">{g.ratio != null ? fmtPct(1 - g.ratio) : g.closedKm > 0 ? 'closed' : '—'}</td>
                  <td className="r">{fmtN(g.flow)}</td>
                  <td className="r">{fmtN(g.vk)}</td>
                  <td className="r">{fmtG(ef)}</td>
                  <td className="r">{fmtG(es)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : <p className="meta" style={{ margin: 0 }}>No TomTom road in this cell.</p>}

      {groups.length > 0 && (
        <>
          <div className="gis-insp-sub"><span>{speciesLabel} by vehicle class · {efMode === 'speed' ? 'speed-based' : 'fixed'} factor</span></div>
          {byClass.map(x => (
            <div key={x.key} className={'gis-insp-row' + (x.active ? '' : ' dim')}>
              <span className="swatch" style={{ background: x.color }} />
              <span className="gis-insp-name">{x.name}</span>
              <span className="gis-insp-bar"><i style={{ width: (x.e / maxE * 100) + '%', background: x.color }} /></span>
              <span className="r gis-insp-val">{fmtG(x.e)}</span>
            </div>
          ))}
        </>
      )}

      <div className="gis-insp-sub"><span>TomTom, road under the click</span></div>
      {!seg ? <p className="small" style={{ margin: 0 }}>—</p>
        : seg.loading ? <p className="small" style={{ margin: 0 }}>Asking TomTom…</p>
        : seg.error ? <p className="small" style={{ margin: 0 }}>{seg.error}</p>
        : seg.seg && (
          <dl className="gis-dl">
            <dt>Road class</dt><dd>{seg.seg.frc} · {ROAD_TYPES[Math.min(7, Number(seg.seg.frc.replace('FRC', '')) || 0)].name}</dd>
            <dt>Current speed</dt><dd>{seg.seg.roadClosure ? 'closed' : seg.seg.currentSpeed + ' km/h'}</dd>
            <dt>Free-flow speed</dt><dd>{seg.seg.freeFlowSpeed} km/h</dd>
            <dt>Travel time</dt><dd>{seg.seg.currentTravelTime} s vs {seg.seg.freeFlowTravelTime} s free ({fmtChange(seg.seg.freeFlowTravelTime ? seg.seg.currentTravelTime / seg.seg.freeFlowTravelTime - 1 : null)})</dd>
            <dt>Confidence</dt><dd>{fmtPct(seg.seg.confidence)}</dd>
          </dl>
        )}
      <div className="small">{r.lat.toFixed(5)}° N, {r.lng.toFixed(5)}° E{groups.some(g => !g.measured) ? ' · * speed from the ratio × assumed free flow' : ''}</div>
    </div>
  );
}

/* SCF against speed for one pollutant, with the vehicle-km weighted speed of
   each road class marked on the curve. */
function SpeedCurve({ species, marks }: { species: SpeciesKey; marks: { key: string; letter: string; label: string; v: number }[] }) {
  const W = 340, H = 176, m = { l: 34, r: 12, t: 12, b: 28 };
  const x0 = 5, x1 = 80;
  const pts = useMemo(() => {
    const out: [number, number][] = [];
    for (let s = x0; s <= x1; s += 1) out.push([s, speedFactor(species, s)]);
    return out;
  }, [species]);
  const ymax = Math.max(1.5, Math.ceil(Math.max(...pts.map(p => p[1])) * 2) / 2);
  const X = (s: number) => m.l + (s - x0) / (x1 - x0) * (W - m.l - m.r);
  const Y = (y: number) => m.t + (1 - y / ymax) * (H - m.t - m.b);
  const [hv, setHv] = useState<number | null>(null);
  const yStep = ymax > 3 ? 1 : 0.5;
  /* Road classes at nearly the same speed: lift the later badge above the curve. */
  const placed = marks.map(k => {
    const sv = Math.max(x0, Math.min(x1, k.v));
    return { ...k, x: X(sv), y: Y(speedFactor(species, sv)), lift: 0 };
  }).sort((a, b) => a.x - b.x);
  placed.forEach((p, i) => { p.lift = i && p.x - placed[i - 1].x < 17 ? placed[i - 1].lift + 1 : 0; });
  const yTicks: number[] = [];
  for (let y = 0; y <= ymax + 1e-9; y += yStep) yTicks.push(+y.toFixed(2));
  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const sx = (e.clientX - b.left) / b.width * W;
    const s = x0 + (sx - m.l) / (W - m.l - m.r) * (x1 - x0);
    setHv(s >= x0 && s <= x1 ? Math.round(s) : null);
  };
  return (
    <div className="tt-curve">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Speed correction factor against speed; 1 at ${SPEED_REF_KMH} km/h`} onMouseMove={onMove} onMouseLeave={() => setHv(null)}>
        {yTicks.map(y => (
          <g key={y}>
            <line x1={m.l} x2={W - m.r} y1={Y(y)} y2={Y(y)} className={y === 1 ? 'tt-ref' : 'tt-grid'} />
            <text x={m.l - 6} y={Y(y) + 3.5} textAnchor="end">×{y}</text>
          </g>
        ))}
        {[10, 20, 30, 40, 50, 60, 70, 80].map(s => <text key={s} x={X(s)} y={H - m.b + 15} textAnchor="middle">{s}</text>)}
        <text x={W - m.r} y={H - 2} textAnchor="end" className="tt-axis">km/h</text>
        <line x1={X(SPEED_REF_KMH)} x2={X(SPEED_REF_KMH)} y1={m.t} y2={H - m.b} className="tt-grid" />
        <path d={pts.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join(' ')} className="tt-line" />
        {placed.map(k => {
          const by = Math.max(m.t + 8, k.y - 19 * k.lift);
          return (
            <g key={k.key} className="tt-mark">
              <title>{`${k.label} roads: ${Math.round(k.v)} km/h, factor ×${speedFactor(species, k.v).toFixed(2)}`}</title>
              {k.lift > 0 && <><line x1={k.x} x2={k.x} y1={k.y} y2={by} /><circle cx={k.x} cy={k.y} r={3} /></>}
              <circle cx={k.x} cy={by} r={7.5} />
              <text x={k.x} y={by + 3.5} textAnchor="middle">{k.letter}</text>
            </g>
          );
        })}
        {hv != null && (
          <g className="tt-cross">
            <line x1={X(hv)} x2={X(hv)} y1={m.t} y2={H - m.b} />
            <circle cx={X(hv)} cy={Y(speedFactor(species, hv))} r={3.5} />
            <text x={Math.min(X(hv) + 6, W - m.r - 92)} y={m.t + 10}>{hv} km/h · ×{speedFactor(species, hv).toFixed(2)}</text>
          </g>
        )}
      </svg>
      <div className="tt-curve-keys">
        {marks.map(k => <span key={k.key}><b className="tt-letter">{k.letter}</b> {k.label} {Math.round(k.v)} km/h · ×{speedFactor(species, k.v).toFixed(2)}</span>)}
        {!marks.length && <span>Road-class speeds appear once the snapshot loads.</span>}
      </div>
    </div>
  );
}

function Method({ species, speciesLabel, onExportAsc, onExportCsv, ready }: {
  species: SpeciesKey; speciesLabel: string; onExportAsc: () => void; onExportCsv: () => void; ready: boolean;
}) {
  const sc = SPEED_CURVE[species];
  return (
    <section className="blueprint panel">
      <div className="panel-head">
        <h4>How the traffic grid is built</h4>
        <span className="meta">TomTom live speeds · modelled volumes · placeholders in the shape of the real model</span>
      </div>
      <div className="gis-method">
        <div>
          <div className="kicker">1 · Speed and congestion from TomTom</div>
          <pre className="gis-formula">r = v / v<sub>ff</sub>     congestion = 1 − r     level = Σℓ/r ÷ Σℓ − 1</pre>
          <p className="pretty">TomTom's vector flow tiles give every road segment's speed ratio r (relative style) and its current speed v in km/h (absolute style). Each segment is clipped to its tile, sampled every ≤ 30 m and added to the grid cell it crosses, by road class: primary (FRC 0–2), secondary (3–4), tertiary (5–7). A line carrying both directions counts twice.</p>
        </div>
        <div>
          <div className="kicker">2 · Number of vehicles</div>
          <pre className="gis-formula">q = C · φ(r),  φ = 4r(1 − r)  for r ≤ ½,  f + (1 − f)·4r(1 − r)  above</pre>
          <p className="pretty">TomTom reports speed, not counts. Flow per direction comes off the Greenshields speed–flow curve: a road at half its free-flow speed carries its capacity C = lanes × PCU per lane per hour; slower is the jammed branch, faster the free branch, where f sets how busy a free-running road is. PCU are turned into vehicles with the road class's split and IRC:106 PCU factors. <b>Road-class counts</b> instead uses the QGIS map's peak-hour volumes × the diurnal index.</p>
        </div>
        <div>
          <div className="kicker">3 · Emission</div>
          <pre className="gis-formula">E = Σ<sub>c</sub> N<sub>c</sub> · VKT<sub>c</sub> · EF<sub>c</sub>          fixed · the total{'\n'}E = Σ<sub>c</sub> N<sub>c</sub> · VKT<sub>c</sub> · EF<sub>c</sub> · SCF(v)  speed-based</pre>
          <p className="pretty">N<sub>c</sub> · VKT<sub>c</sub> is the vehicle-km per hour of class c in the cell (flow × road length × class share × lever scale); EF<sub>c</sub> is the dashboard's fleet-weighted factor for the six classes. The speed-based run multiplies it by SCF(v) = f(v) / f({SPEED_REF_KMH}), f(v) = a/v + 1 + b·v² — for {speciesLabel} a = {sc.a}, b = {sc.b.toExponential(1)}.</p>
        </div>
        <div>
          <div className="kicker">4 · Reading the map</div>
          <p className="pretty">Cells without a TomTom road stay clear. Congestion and speed are road-length weighted across the classes in a cell; vehicles on the road = vehicle-km per hour ÷ speed. Emission here is the source term only — no dispersion kernel — so it sits on the roads; the QGIS map spreads it. The snapshot is live traffic at the time shown; the header hour only drives the counts mode.</p>
        </div>
      </div>

      <div className="gis-method-tables">
        <table className="gis-table compact">
          <thead>
            <tr><th>TomTom road type</th><th>Class</th><th className="r">Lanes / dir.</th><th className="r">PCU / lane·hr</th><th className="r">Count, veh/hr</th><th className="r">Assumed free flow</th></tr>
          </thead>
          <tbody>
            {ROAD_TYPES.map(t => (
              <tr key={t.name}>
                <td>{t.name}</td><td>{GROUPS[t.group].label}</td><td className="r">{t.lanes}</td><td className="r">{fmtInt(t.capLane)}</td><td className="r">{fmtInt(t.volume)}</td><td className="r">{t.freeFlow} km/h</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table className="gis-table compact">
          <thead>
            <tr><th>Split</th>{classes.map(c => <th key={c.key} className="r">{c.short}</th>)}</tr>
          </thead>
          <tbody>
            {GROUPS.map(g => (
              <tr key={g.key}><td>{g.label}</td>{CLASS_KEYS.map(c => <td key={c} className="r">{(ROAD_SPLIT[g.split][c] * 100).toFixed(1)}%</td>)}</tr>
            ))}
            <tr><td>PCU</td>{CLASS_KEYS.map(c => <td key={c} className="r">{PCU[c]}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <div className="gis-method-tables">
        <table className="gis-table compact">
          <thead>
            <tr><th>Pollutant</th><th className="r">a</th><th className="r">b</th>{[10, 20, 40, 60].map(x => <th key={x} className="r">SCF at {x} km/h</th>)}</tr>
          </thead>
          <tbody>
            {SPECIES.map(x => (
              <tr key={x.key} className={x.key === species ? 'on' : ''}>
                <td>{x.label}</td><td className="r">{SPEED_CURVE[x.key].a}</td><td className="r">{SPEED_CURVE[x.key].b.toExponential(1)}</td>
                {[10, 20, 40, 60].map(v => <td key={v} className="r">×{speedFactor(x.key, v).toFixed(2)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="meta pretty" style={{ margin: 0, alignSelf: 'start' }}>
          All constants live in <code>src/traffic/params.ts</code>. The splits are the QGIS map's road-class splits (<code>src/gis/params.ts</code>). Replace lanes and capacity with the road inventory, and SCF with the agreed speed-dependent factors (COPERT or ARAI curves) when they land.
        </p>
      </div>

      <div className="gis-export">
        <div>
          <div className="kicker">Take it further</div>
          <p className="meta pretty" style={{ margin: '6px 0 0', maxWidth: 640 }}>
            The grid as drawn (the metric on the map) as an ESRI ASCII raster + projection for QGIS — no-road cells are NODATA — and the road-class table as CSV. CRS: <code>{PROJ4}</code>
          </p>
        </div>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignSelf: 'center' }}>
          <button type="button" className="tab" disabled={!ready} onClick={onExportAsc}>Grid raster (.asc + .prj)</button>
          <button type="button" className="tab" disabled={!ready} onClick={onExportCsv}>Road classes (.csv)</button>
        </div>
      </div>
    </section>
  );
}
