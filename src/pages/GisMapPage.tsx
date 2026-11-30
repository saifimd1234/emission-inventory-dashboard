/* City emission grid — the road network and tracked junctions gridded over
   the selected city, with a dispersion kernel, the control levers, and live grid
   geometry controls. */
import { CITIES } from '../data/cities';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SetState } from '../App';
import Slider from '../components/Slider';
import AlertNote from '../components/AlertNote';
import Haze, { useArrivalHaze } from '../components/Haze';
import { Check, Row, Tile } from '../components/PanelBits';
import ClassTrafficLevers from '../components/ClassTrafficLevers';
import { classes, diurnal, species as SPECIES } from '../data/emissionData';
import { CATPALETTE, type AppState, type View } from '../model/buildView';
import { fleet, NO_LEVERS } from '../model/inventory';
import {
  CELL_SIZES, CLASS_KEYS, DISPERSION_MULT, DOMAIN_MAX_KM, DOMAIN_MIN_KM, JUNCTION, LINK_FACTOR,
  MAX_CELLS_PER_SIDE, RAMP_STOPS, ROAD_CLASSES, ROAD_SPLIT, STOP_GO, WIND_TAIL_M_PER_MS
} from '../gis/params';
import { MapController, type HoverInfo, type JunctionView } from '../gis/mapController';
import type {
  AreaStats, Baseline, CompareRow, ComputeResult, InspectResult, JunctionPaint, Layer, ModelParams, Vehicle, ViewParams
} from '../gis/engine';
import { DIVERGING_STOPS, type ScaleMode } from '../gis/colorScale';
import { DEFAULTS, gridBaseline, gridModel, gridView, saveSettings, savedSettings, type Settings, type SideTab } from '../gis/settings';
import { download, fmtChange, fmtG, fmtInt, fmtPct, toAsc } from '../gis/format';
import { prjWkt, proj4, toXY } from '../gis/projection';

type ResultMeta = Omit<ComputeResult, 'values' | 'rgba' | 'baseValues'>;
type Bounds = [[number, number], [number, number]];
/* A drawn box mapped onto the grid's cell range; null if it misses the grid. */
function boxCells(b: Bounds | null, g: { n: number; cell: number; xmin: number; ymax: number } | undefined): [number, number, number, number] | null {
  if (!b || !g) return null;
  const [x0, y1] = toXY(b[1][0], b[0][1]), [x1, y0] = toXY(b[0][0], b[1][1]);
  const c0 = Math.floor((x0 - g.xmin) / g.cell), c1 = Math.floor((x1 - g.xmin) / g.cell);
  const r0 = Math.floor((g.ymax - y1) / g.cell), r1 = Math.floor((g.ymax - y0) / g.cell);
  if (c1 < 0 || r1 < 0 || c0 >= g.n || r0 >= g.n) return null;
  const cl = (i: number) => Math.max(0, Math.min(g.n - 1, i));
  return [cl(r0), cl(c0), cl(r1), cl(c1)];
}
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const COMPARE_SIZES = [50, 100, 200, 300, 500, 1000];
/* The legend bar draws the map's colour scale, so it is a gradient by necessity. */
const gradient = (stops: [number, string][]) => 'linear-gradient(90deg,' + stops.map(([t, c]) => `${c} ${t * 100}%`).join(',') + ')'; // taste-skill-ignore
export const deltaClass = (x: number | null | undefined) => x == null || Math.abs(x) < 0.0005 ? 'delta' : x < 0 ? 'delta good' : 'delta bad';

export default function GisMapPage({ state, setState, v }: { state: AppState; setState: SetState; v: View }) {
  const city = CITIES[state.city];
  const [s, setS] = useState<Settings>(savedSettings);
  const set = (patch: Partial<Settings>) => setS(prev => saveSettings({ ...prev, ...patch }));

  const mapEl = useRef<HTMLDivElement>(null);
  const ctrl = useRef<MapController | null>(null);
  const worker = useRef<Worker | null>(null);
  const reqId = useRef(0);
  const resultRef = useRef<ResultMeta | null>(null);
  const lastRes = useRef<JunctionPaint[] | null>(null);
  const selCell = useRef<[number, number] | null>(null);
  const selJ = useRef<string | null>(null);
  const hoverSink = useRef<(h: HoverInfo | null) => void>(() => {});
  const labelRef = useRef<(p: JunctionPaint) => string>(() => '');
  const pickJunction = useRef<(id: string) => void>(() => {});
  const compareKeyRef = useRef('');

  const arrival = useArrivalHaze();
  const [junctions, setJunctions] = useState<JunctionView[]>([]);
  const [result, setResult] = useState<ResultMeta | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [selectedJ, setSelectedJ] = useState<string | null>(null);
  const [inspect, setInspect] = useState<InspectResult | null>(null);
  const [compare, setCompare] = useState<{ rows: CompareRow[] } | null>(null);
  const [comparing, setComparing] = useState(false);
  const [area, setArea] = useState<Bounds | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [areaStats, setAreaStats] = useState<AreaStats | null>(null);
  const [legendOpen, setLegendOpen] = useState(true);

  const spec = SPECIES.find(x => x.key === state.species)!;
  const unitSuffix = s.perKm2 ? '/km²·hr' : '/hr';
  const unitLabel = s.perKm2 ? 'g per km² per hour' : 'g per cell per hour';
  const fv = (x: number) => fmtG(x) + unitSuffix;
  const vehicleName = s.vehicle === 'all' ? 'All vehicles' : classes.find(c => c.key === s.vehicle)!.name;
  const scenarioOn = s.applyLevers && v.on;
  const changeView = s.display === 'change';
  const smooth = s.appearance === 'smooth';

  /* ── model inputs ─────────────────────────────────────────────────── */
  const baseFleet = useMemo(() => fleet(NO_LEVERS), []);
  const model: ModelParams = useMemo(() => gridModel(s, state.species, v.hr, v.scenFleet, baseFleet), [s, state.species, v.hr, v.scenFleet, baseFleet]);
  const baseline: Baseline | null = useMemo(() => gridBaseline(scenarioOn, state.species, baseFleet), [scenarioOn, state.species, baseFleet]);
  const viewP: ViewParams = useMemo(() => gridView(s), [s.scale, s.perKm2, s.lockScale, s.display, s.appearance, s.smoothness]);
  const runKey = JSON.stringify([model, baseline, viewP]);

  labelRef.current = p => `${fv(p.value)} in its cell` + (p.change != null ? ` · ${fmtChange(p.change)} vs no levers` : '') + ` · ${fmtG(p.term)}/hr junction term`;

  /* ── mount: map + worker ──────────────────────────────────────────── */
  useEffect(() => {
    const c = new MapController(mapEl.current!, {
      onHover: h => hoverSink.current(h),
      onCellClick: (row, col) => {
        selJ.current = null; setSelectedJ(null);
        selCell.current = [row, col];
        c.selectCell(row, col);
        worker.current?.postMessage({ type: 'inspect', reqId: 0, row, col });
        if (lastRes.current) c.paintJunctions(lastRes.current, null, labelRef.current);
      },
      onJunctionClick: id => pickJunction.current(id)
    });
    ctrl.current = c;

    const w = new Worker(new URL('../gis/gridWorker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'ready') {
        setJunctions(m.junctions);
        c.setJunctions(m.junctions);
      } else if (m.type === 'result') {
        const res = m as ComputeResult;
        if (res.reqId !== reqId.current) return;
        lastRes.current = res.junctions;
        c.setResult(res, selJ.current, labelRef.current);
        const { values: _v, rgba: _r, baseValues: _b, ...meta } = res;
        resultRef.current = meta;
        setResult(meta);
        setBusy(false); setError('');
        if (selCell.current) {
          const [row, col] = selCell.current;
          if (row < res.geom.n && col < res.geom.n) {
            c.selectCell(row, col);
            w.postMessage({ type: 'inspect', reqId: 0, row, col });
          } else { selCell.current = null; c.selectCell(null, null); setInspect(null); }
        } else if (selJ.current === null && res.stats) {
          /* Until a cell is picked, the inspector reads the busiest one. */
          w.postMessage({ type: 'inspect', reqId: 0, row: res.stats.peakRow, col: res.stats.peakCol });
        }
      } else if (m.type === 'inspect') {
        setInspect(m.result);
      } else if (m.type === 'area') {
        setAreaStats(m.result);
      } else if (m.type === 'compare') {
        setCompare({ rows: m.rows });
        setComparing(false);
      } else if (m.type === 'error') {
        setError(m.message); setBusy(false); setComparing(false);
      }
    };
    const base = new URL(import.meta.env.BASE_URL, window.location.href);
    w.postMessage({ type: 'init', city: city.id, roadsUrl: new URL(city.roadsFile, base).href, junctionsUrl: new URL(city.junctionsFile, base).href });
    fetch(new URL(city.roadsFile, base).href).then(r => r.json()).then(d => ctrl.current === c && c.setRoads(d.ways)).catch(() => {});

    return () => { c.cancelDraw?.(); w.terminate(); c.destroy(); ctrl.current = null; worker.current = null; };
  }, []);

  /* ── recompute on any input change ────────────────────────────────── */
  useEffect(() => {
    const t = setTimeout(() => {
      reqId.current += 1;
      setBusy(true);
      worker.current?.postMessage({ type: 'compute', reqId: reqId.current, model, baseline, view: viewP });
    }, 70);
    return () => clearTimeout(t);
  }, [runKey]);

  useEffect(() => { ctrl.current?.setOpacity(s.opacity); }, [s.opacity]);
  useEffect(() => { ctrl.current?.setArea(area); }, [area]);
  useEffect(() => { ctrl.current?.setVisibility({ roads: s.showRoads, grid: s.showGrid, junctions: s.showJunctions }); }, [s.showRoads, s.showGrid, s.showJunctions]);

  pickJunction.current = (id: string) => {
    const j = junctions.find(x => x.id === id);
    const r = resultRef.current?.junctions.find(x => x.id === id);
    selJ.current = id; setSelectedJ(id);
    if (j) ctrl.current?.flyTo(j.lat, j.lng);
    if (r && r.row >= 0) {
      selCell.current = [r.row, r.col];
      ctrl.current?.selectCell(r.row, r.col);
      worker.current?.postMessage({ type: 'inspect', reqId: 0, row: r.row, col: r.col });
    }
    if (lastRes.current) ctrl.current?.paintJunctions(lastRes.current, id, labelRef.current);
  };

  const runCompare = () => {
    setComparing(true);
    const sizes = COMPARE_SIZES.filter(sz => Math.round(s.domainKm * 1000 / sz) <= MAX_CELLS_PER_SIDE);
    worker.current?.postMessage({ type: 'compare', reqId: 0, model, sizes });
    compareKeyRef.current = JSON.stringify({ ...model, cellM: 0 });
  };
  const compareStale = !!compare && compareKeyRef.current !== JSON.stringify({ ...model, cellM: 0 });

  /* ── derived display ──────────────────────────────────────────────── */
  const geom = result?.geom;
  const areaBox = useMemo(() => boxCells(area, geom), [area, geom]);
  const areaKey = areaBox ? areaBox.join(',') : '';
  /* Area totals follow every run, so they track the levers and the hour. */
  useEffect(() => {
    if (!areaBox) { setAreaStats(null); return; }
    worker.current?.postMessage({ type: 'area', reqId: 0, area: areaBox });
  }, [areaKey, result]);
  const startDraw = () => {
    setDrawing(true);
    ctrl.current?.drawBox(b => { setDrawing(false); if (b) setArea(b); });
  };
  const clearArea = () => { ctrl.current?.cancelDraw?.(); setArea(null); };
  const inspectCell = (row: number, col: number) => {
    selJ.current = null; setSelectedJ(null);
    selCell.current = [row, col];
    ctrl.current?.selectCell(row, col);
    worker.current?.postMessage({ type: 'inspect', reqId: 0, row, col });
    if (lastRes.current) ctrl.current?.paintJunctions(lastRes.current, null, labelRef.current);
  };
  const requestedN = Math.round(s.domainKm * 1000 / s.cellM);
  const capped = requestedN > MAX_CELLS_PER_SIDE;
  const cellIdx = Math.max(0, CELL_SIZES.indexOf(s.cellM));
  const stats = result?.stats;
  const baseStats = result?.baseStats;
  const nameById = (id: string) => junctions.find(j => j.id === id)?.name || id;

  /* Name the busiest cell after a junction when one sits within 250 m (or 1.5 cells). */
  const peakJunction = useMemo(() => {
    if (!result || !stats) return null;
    const g = result.geom;
    const px = g.xmin + (stats.peakCol + 0.5) * g.cell, py = g.ymax - (stats.peakRow + 0.5) * g.cell;
    const reach = Math.max(250, 1.5 * g.cell);
    let best: { id: string; d: number } | null = null;
    junctions.forEach(j => {
      const [x, y] = toXY(j.lat, j.lng);
      const d = Math.hypot(x - px, y - py);
      if (d <= reach && (!best || d < best.d)) best = { id: j.id, d };
    });
    return best as { id: string; d: number } | null;
  }, [result, stats, junctions]);

  const ranking = useMemo(() => {
    if (!result) return [];
    return result.junctions.filter(j => j.row >= 0).slice().sort((a, b) =>
      changeView && result.hasBase ? (a.change ?? 0) - (b.change ?? 0) : b.value - a.value);
  }, [result, changeView]);

  const sigmaEff = s.sigmaM * DISPERSION_MULT[state.species];
  const hourLabel = String(v.hr).padStart(2, '0') + ':00';
  const totalChange = stats && baseStats && baseStats.totalEmission ? stats.totalEmission / baseStats.totalEmission - 1 : null;
  const peakChange = stats && baseStats && baseStats.peak ? stats.peak / baseStats.peak - 1 : null;
  const layerName = s.layer === 'dispersed' ? 'dispersed load' : 'emission source';

  const exportAsc = () => {
    const c = ctrl.current;
    if (!c?.values || !c.geom) return;
    const tag = `${city.slug}_${state.species}_${s.vehicle}_${s.layer}_${c.geom.cell}m${s.perKm2 ? '_km2' : ''}`;
    download(tag + '.asc', toAsc(c.values, c.geom));
    download(tag + '.prj', prjWkt());
  };
  const exportJunctions = () => {
    if (!result) return;
    const fc = {
      type: 'FeatureCollection',
      features: junctions.map(j => {
        const r = result.junctions.find(x => x.id === j.id);
        return {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [+j.lng.toFixed(6), +j.lat.toFixed(6)] },
          properties: {
            id: j.id, name: j.name, veh_hr: j.veh, heavy_share: j.heavy, road: j.road,
            species: state.species, vehicle: s.vehicle, layer: s.layer, cell_m: result.geom.cell,
            levers_applied: scenarioOn,
            cell_row: r?.row, cell_col: r?.col, cell_value: r ? +r.value.toPrecision(5) : null,
            baseline_value: r?.base != null ? +r.base.toPrecision(5) : null,
            change: r?.change != null ? +r.change.toFixed(4) : null,
            cell_units: unitLabel, junction_term_g_hr: r ? +r.term.toPrecision(5) : null
          }
        };
      })
    };
    download(`${city.slug}_junctions.geojson`, JSON.stringify(fc), 'application/geo+json');
  };

  return (
    <div className="stack">
      {/* filters, one row above the map */}
      <div className="blueprint gis-toolbar">
        <label className="gis-field">
          <span className="eyebrow">Pollutant</span>
          <select className="field-select" value={state.species} onChange={e => setState({ species: e.target.value as typeof state.species })}>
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
          <span className="eyebrow">Overlay</span>
          <div className="seg-row">
            <button type="button" className={'tab' + (s.layer === 'dispersed' ? ' on' : '')} onClick={() => set({ layer: 'dispersed' })}>Dispersed load</button>
            <button type="button" className={'tab' + (s.layer === 'source' ? ' on' : '')} onClick={() => set({ layer: 'source' })}>Emission source</button>
          </div>
        </div>
        <div className="gis-field">
          <span className="eyebrow">Show</span>
          <div className="seg-row">
            <button type="button" className={'tab' + (!changeView ? ' on' : '')} onClick={() => set({ display: 'load' })}>Load</button>
            <button type="button" className={'tab' + (changeView ? ' on' : '')} onClick={() => set({ display: 'change', tab: 'scenario' })}>Change vs no levers</button>
          </div>
        </div>
        <div className="gis-field">
          <span className="eyebrow">Appearance</span>
          <div className="seg-row" style={{ alignItems: 'center' }}>
            <button type="button" className={'tab' + (!smooth ? ' on' : '')} onClick={() => set({ appearance: 'grid' })}>Grid</button>
            <button type="button" className={'tab' + (smooth ? ' on' : '')} onClick={() => set({ appearance: 'smooth' })}>Smooth</button>
            {smooth && (
              <div className="gis-inline-slider">
                <span>Smoothness</span>
                <div className="gis-inline-track">
                  <Slider label="Smoothness" value={s.smoothness} min={0} max={1} step={0.05} onChange={x => set({ smoothness: x })} />
                </div>
                <b>{fmtPct(s.smoothness)}</b>
              </div>
            )}
          </div>
        </div>
        <div className="gis-field">
          <span className="eyebrow">Area</span>
          <div className="seg-row">
            <button type="button" className={'tab' + (!area && !drawing ? ' on' : '')} onClick={clearArea}>Whole grid</button>
            <button type="button" className={'tab' + (area || drawing ? ' on' : '')} onClick={startDraw} disabled={drawing}>{area ? 'Redraw area' : 'Draw an area'}</button>
          </div>
        </div>
        <div className="gis-status" role="status">
          <span className={'gis-dot' + (busy ? ' busy' : error ? ' err' : '')} />
          {error ? error : busy ? 'Computing grid…' : geom ? `${fmtInt(geom.n)} × ${fmtInt(geom.n)} cells${smooth ? ', smoothed' : ''} · ${result!.ms} ms` : 'Loading road network…'}
        </div>
      </div>

      <div className="gis-body">
        {/* map */}
        <div className="blueprint gis-map-card">
          <div ref={mapEl} className="gis-map" />
          <Haze on={arrival.on} arriving={arrival.arriving} />
          {drawing && <div className="tt-draw-hint">Drag on the map to draw the area <button type="button" className="tab tab-xs" onClick={() => ctrl.current?.cancelDraw?.()}>Cancel</button></div>}

          <div className={'gis-legend gis-legend-sm' + (legendOpen ? '' : ' closed')}>
            <div className="gis-legend-head">
              <div className="gis-legend-title">
                {spec.label} · {vehicleName} · {changeView ? 'change in ' + layerName : layerName}{!changeView && scenarioOn ? ' · with levers' : ''}
              </div>
              <button type="button" className="gis-legend-toggle" aria-expanded={legendOpen} aria-label={legendOpen ? 'Collapse legend' : 'Expand legend'} onClick={() => setLegendOpen(o => !o)}>{legendOpen ? '−' : '+'}</button>
            </div>
            <div className="gis-legend-bar" style={{ background: gradient(changeView ? DIVERGING_STOPS : RAMP_STOPS) }} />
            <div className="gis-legend-ticks">
              {(result?.legend || []).map(t => (
                <span key={t.t} style={{ left: t.t * 100 + '%' }}>{changeView ? fmtChange(t.v) : fmtG(t.v).replace(' ', ' ')}</span>
              ))}
            </div>
            <div className="gis-legend-foot">
              {changeView
                ? (result?.hasBase
                  ? 'Scenario against the same map with no levers · green is lower, grey unchanged, red higher'
                  : 'No lever is active — move one in the Scenario tab to see the change.')
                : <>
                    {unitLabel} · {s.scale === 'log' ? 'log scale, 3 decades' : s.scale === 'linear' ? 'linear scale' : 'quantile scale'}
                    {scenarioOn ? ' · colours held to the no-lever map' : ''}{s.lockScale ? ' · held at peak hour' : ''} · clear below the floor
                  </>}
            </div>
            <div className="gis-legend-keys">
              <span><i className="gis-key-jn" /> Tracked junction</span>
              {s.showRoads && <span><i className="gis-key-road" /> Road network</span>}
              {!smooth && <span><i className="gis-key-frame" /> Grid domain</span>}
              {area && <span><i className="tt-key-area" /> Drawn area</span>}
            </div>
            <AlertNote junctions={result?.junctions} names={junctions} />
          </div>

          <HoverBox register={fn => { hoverSink.current = fn; }} fmt={fv} />

          <button type="button" className="tab tab-xs gis-fit" onClick={() => ctrl.current?.fitGrid()}>Fit grid</button>
        </div>

        {/* controls */}
        <div className="gis-side">
          <div className="gis-side-tabs" role="tablist">
            {([['scenario', 'Scenario'], ['map', 'Map & grid'], ['spread', 'Spread']] as [SideTab, string][]).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={s.tab === k} className={'tab' + (s.tab === k ? ' on' : '')} onClick={() => set({ tab: k })}>
                {label}{k === 'scenario' && v.on && <span className="gis-tab-dot" />}
              </button>
            ))}
          </div>

          {s.tab === 'scenario' && (
            <section className="blueprint gis-panel">
              <div className="gis-panel-head">
                <div className="kicker">Control levers</div>
                <button type="button" className="tab tab-xs" onClick={v.resetLevers}>Reset</button>
              </div>
              <Check on={s.applyLevers} set={x => set({ applyLevers: x })}>Apply levers to the map</Check>

              <div className="gis-impact">
                <div>
                  <div className="eyebrow">Emitted in the grid</div>
                  {stats && (baseStats
                    ? <div className="gis-impact-v">{fmtG(baseStats.totalEmission)} → <b>{fmtG(stats.totalEmission)}</b><small>/hr</small></div>
                    : <div className="gis-impact-v"><b>{fmtG(stats.totalEmission)}</b><small>/hr</small></div>)}
                  <div className={deltaClass(totalChange)}>{scenarioOn ? `${fmtChange(totalChange)} vs no levers` : 'baseline — no lever applied'}</div>
                </div>
                <div>
                  <div className="eyebrow">Busiest cell</div>
                  {stats && (baseStats
                    ? <div className="gis-impact-v">{fmtG(baseStats.peak)} → <b>{fmtG(stats.peak)}</b><small>{unitSuffix}</small></div>
                    : <div className="gis-impact-v"><b>{fmtG(stats.peak)}</b><small>{unitSuffix}</small></div>)}
                  <div className={deltaClass(peakChange)}>{scenarioOn ? `${fmtChange(peakChange)}` : spec.label + ' · ' + vehicleName}</div>
                </div>
              </div>
              <button type="button" className={'tab' + (changeView ? ' on' : '')} style={{ alignSelf: 'flex-start' }}
                onClick={() => set({ display: changeView ? 'load' : 'change' })}>
                {changeView ? 'Back to the load map' : 'Show the change map'}
              </button>
              {!s.applyLevers && v.on && <p className="gis-warn">Levers are set but not applied to the map.</p>}

              <div className="gis-sub">Fleet measures</div>
              {v.allLeverRows.map(l => (
                <Row key={l.key} label={l.label} value={l.valueLabel}>
                  <Slider label={l.label} value={l.value} min={l.min} max={l.max} step={l.step} onChange={l.set} fill={l.fill} />
                </Row>
              ))}

              <div className="gis-sub">Traffic by vehicle class</div>
              <ClassTrafficLevers v={v} compact />
              <p className="small pretty" style={{ margin: 0 }}>
                Counts are corridor veh/hr; the percentage scales every road and junction for that class.
                {v.txCount > 0 && ` ${v.txCount} engine conversion${v.txCount === 1 ? '' : 's'} from Control levers ${v.txCount === 1 ? 'is' : 'are'} included.`}
              </p>
            </section>
          )}

          {s.tab === 'map' && (
            <section className="blueprint gis-panel">
              <div className="kicker">Grid geometry</div>
              <Row label="Grid extent" value={`${s.domainKm} × ${s.domainKm} km`}>
                <Slider label="Grid extent" value={s.domainKm} min={DOMAIN_MIN_KM} max={DOMAIN_MAX_KM} step={2} onChange={x => set({ domainKm: x })} />
              </Row>
              <Row label="Cell size" value={`${s.cellM} m`}>
                <Slider label="Cell size" value={cellIdx} min={0} max={CELL_SIZES.length - 1} step={1} onChange={i => set({ cellM: CELL_SIZES[i] })} />
                <div className="gis-ticks">{CELL_SIZES.map((c, i) => <span key={c} style={{ left: (i / (CELL_SIZES.length - 1)) * 100 + '%' }}>{[50, 200, 500, 1000].includes(c) ? (c >= 1000 ? '1 km' : c) : ''}</span>)}</div>
              </Row>
              <dl className="gis-dl">
                <dt>Cells</dt><dd>{geom ? `${fmtInt(geom.n)} × ${fmtInt(geom.n)} = ${fmtInt(geom.n * geom.n)}` : '—'}</dd>
                <dt>Cell area</dt><dd>{((s.cellM / 1000) ** 2).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')} km²</dd>
                <dt>Cells on a road</dt><dd>{stats && geom ? `${fmtInt(stats.roadCells)} (${fmtPct(stats.roadCells / (geom.n * geom.n))})` : '—'}</dd>
              </dl>
              {capped && <p className="gis-warn">Capped at {fmtInt(MAX_CELLS_PER_SIDE)} cells a side — the grid is trimmed to {(MAX_CELLS_PER_SIDE * s.cellM / 1000).toFixed(0)} km at this cell size.</p>}

              <div className="gis-sub">Layers</div>
              <div className="gis-checks">
                <Check on={s.showGrid} set={x => set({ showGrid: x })} disabled={smooth}>Cell outlines</Check>
                <Check on={s.showRoads} set={x => set({ showRoads: x })}>Road lines</Check>
                <Check on={s.showJunctions} set={x => set({ showJunctions: x })}>Junction icons</Check>
              </div>
              {smooth && <p className="small pretty" style={{ margin: 0 }}>Smooth appearance hides cell outlines and the grid frame. Switch to Grid in the toolbar to see the cells.</p>}
              <Row label="Overlay opacity" value={fmtPct(s.opacity)}>
                <Slider label="Overlay opacity" value={s.opacity} min={0.2} max={1} step={0.02} onChange={x => set({ opacity: x })} />
              </Row>

              <div className="gis-sub">Colour</div>
              <div className="gis-field">
                <span className="eyebrow">Scale</span>
                <div className="seg-row">
                  {(['log', 'linear', 'quantile'] as ScaleMode[]).map(m => (
                    <button key={m} type="button" className={'tab' + (s.scale === m ? ' on' : '')} disabled={changeView} onClick={() => set({ scale: m })}>{m === 'log' ? 'Log' : m === 'linear' ? 'Linear' : 'Quantile'}</button>
                  ))}
                </div>
              </div>
              <div className="gis-field">
                <span className="eyebrow">Units</span>
                <div className="seg-row">
                  <button type="button" className={'tab' + (!s.perKm2 ? ' on' : '')} onClick={() => set({ perKm2: false })}>Per cell</button>
                  <button type="button" className={'tab' + (s.perKm2 ? ' on' : '')} onClick={() => set({ perKm2: true })}>Per km²</button>
                </div>
              </div>
              <Check on={s.lockScale} set={x => set({ lockScale: x })}>Hold colours at peak hour</Check>
            </section>
          )}

          {s.tab === 'spread' && (
            <section className="blueprint gis-panel">
              <div className="kicker">Sources and spread</div>
              <div className="gis-checks">
                <Check on={s.roadsOn} set={x => set({ roadsOn: x })}>Road line source</Check>
                <Check on={s.junctionsOn} set={x => set({ junctionsOn: x })}>Junction point source</Check>
              </div>
              <Row label="Dispersion length σ" value={`${s.sigmaM} m`} note={s.layer === 'source' ? 'Switch the overlay to dispersed load to use the spread.' : `${spec.label} travels ×${DISPERSION_MULT[state.species].toFixed(2)} → ${Math.round(sigmaEff)} m, ${(sigmaEff / s.cellM).toFixed(1)} cells.`}>
                <Slider label="Dispersion length" value={s.sigmaM} min={0} max={2000} step={50} onChange={x => set({ sigmaM: x })} />
              </Row>
              <Row label="Kept in the source cell λ" value={fmtPct(s.localShare)} note="Near-field share that stays where it is emitted; the rest spreads.">
                <Slider label="Near-field share" value={s.localShare} min={0} max={1} step={0.05} onChange={x => set({ localShare: x })} />
              </Row>
              <Row label="Wind speed" value={s.windSpeed ? `${s.windSpeed.toFixed(1)} m/s` : 'Calm'} note={s.windSpeed ? `Downwind tail e-folds over ${Math.round(WIND_TAIL_M_PER_MS * s.windSpeed)} m.` : 'Calm spreads evenly in every direction.'}>
                <Slider label="Wind speed" value={s.windSpeed} min={0} max={6} step={0.5} onChange={x => set({ windSpeed: x })} />
              </Row>
              <Row label="Wind from" value={`${s.windDir}° ${COMPASS[Math.round(s.windDir / 22.5) % 16]}`}>
                <Slider label="Wind direction" value={s.windDir} min={0} max={345} step={15} onChange={x => set({ windDir: x })} />
              </Row>
              <Row label="Junction congestion" value={`×${s.congestion.toFixed(1)}`} note="Scales the stop-go term at every junction.">
                <Slider label="Junction congestion" value={s.congestion} min={0.5} max={3} step={0.1} onChange={x => set({ congestion: x })} />
              </Row>
              <p className="small pretty" style={{ margin: 0 }}>Hour {hourLabel}, diurnal index {diurnal[v.hr]}. Change the hour in the header.</p>
              <button type="button" className="tab tab-xs" style={{ alignSelf: 'flex-start' }} onClick={() => setS(saveSettings(DEFAULTS))}>Reset map settings</button>
            </section>
          )}
        </div>
      </div>

      {area && (
        <AreaPanel stats={areaStats} missed={!!geom && !areaBox} perKm2={s.perKm2} cellM={geom?.cell || s.cellM} scenarioOn={scenarioOn}
          label={`${spec.label} · ${vehicleName} · ${layerName}`} nameById={nameById}
          onInspect={inspectCell} onPickJunction={id => pickJunction.current(id)} onRedraw={startDraw} onClear={clearArea} />
      )}

      <div className="gis-pair">
        <div className="gis-col">
        <section className="blueprint panel">
          <div className="panel-head">
            <h4>Grid statistics</h4>
            <span className="meta">{spec.label} · {vehicleName} · {geom ? `${geom.cell} m cells` : ''}{scenarioOn ? ' · with levers' : ''}</span>
          </div>
          {stats && geom ? (
            <div className="gis-tiles">
              <Tile k="Emitted in the grid" v={fmtG(stats.totalEmission)} u="/hr" sub={scenarioOn && totalChange != null ? `${fmtChange(totalChange)} vs no levers` : `${fmtG(stats.totalEmission * diurnal.reduce((a, b) => a + b, 0) / Math.max(1, diurnal[v.hr]))}/day across the diurnal profile`} />
              <Tile k="Busiest cell" v={fmtG(stats.peak)} u={unitSuffix} sub={peakJunction ? 'at ' + nameById(peakJunction.id) : `row ${stats.peakRow}, col ${stats.peakCol}`} />
              <Tile k="95th percentile cell" v={fmtG(stats.p95)} u={unitSuffix} sub={`peak is ${stats.p95 ? (stats.peak / stats.p95).toFixed(1) : '—'}× the 95th percentile`} />
              <Tile k="Top 5% of cells hold" v={fmtPct(stats.top5Share)} u="of load" sub={`${fmtInt(stats.activeCells * 0.05)} of ${fmtInt(stats.activeCells)} loaded cells`} />
              <Tile k="Hotspot area" v={stats.hotspotKm2 < 10 ? stats.hotspotKm2.toFixed(2) : stats.hotspotKm2.toFixed(1)} u="km²" sub={`${fmtInt(stats.hotspotCells)} cells at ≥ 25% of the peak`} />
              <Tile k="Mean loaded cell" v={fmtG(stats.mean)} u={unitSuffix} sub="cells above 0.1% of the peak" />
            </div>
          ) : <p className="meta">Waiting for the first run.</p>}
        </section>

        <section className="blueprint panel">
          <div className="panel-head">
            <h4>Does the cell size change the answer?</h4>
            <button type="button" className="tab tab-xs" onClick={runCompare} disabled={comparing}>{comparing ? 'Running…' : compare ? (compareStale ? 'Re-run with current settings' : 'Run again') : 'Compare cell sizes'}</button>
          </div>
          <p className="meta pretty" style={{ margin: 0 }}>The same {s.domainKm} km grid at six cell sizes: small cells keep a junction's peak, large ones average it out.</p>
          {compare
            ? <CompareTable rows={compare.rows} current={s.cellM} stale={compareStale} />
            : <CompareFrame sizes={COMPARE_SIZES.filter(sz => Math.round(s.domainKm * 1000 / sz) <= MAX_CELLS_PER_SIDE)} current={s.cellM} />}
        </section>
        </div>

        <section className="blueprint panel">
          <div className="panel-head">
            <h4>Cell inspector</h4>
            <span className="meta">{inspect ? (selCell.current || selJ.current ? `row ${inspect.row} · col ${inspect.col}` : 'Busiest cell · click any cell to inspect it') : 'click a cell or a junction'}</span>
          </div>
          {inspect ? <Inspector r={inspect} vehicle={s.vehicle} fv={fv} perKm2={s.perKm2} cellM={geom?.cell || s.cellM} layer={s.layer} /> : (
            <p className="meta pretty" style={{ margin: 0 }}>Click any cell on the map to see where its load comes from — which vehicle classes, which road classes, and how much drifts in from nearby junctions.</p>
          )}
        </section>
      </div>

      <section className="blueprint panel">
        <div className="panel-head">
          <h4>Junction ranking</h4>
          <span className="meta">{spec.label} · {vehicleName} · load in each junction's cell{changeView && result?.hasBase ? ' · sorted by change' : ''} · click to fly there</span>
        </div>
        <div className="gis-table-wrap">
          <table className="gis-table">
            <thead>
              <tr>
                <th /><th>Junction</th><th className="r">Veh/hr</th><th className="r">Heavy</th><th className="r">Cell</th>
                {result?.hasBase && <th className="r">No levers</th>}
                <th className="r">Cell load{s.perKm2 ? ', g/km²·hr' : ', g/hr'}</th>
                {result?.hasBase && <th className="r">Change</th>}
                <th className="r">Junction term, g/hr</th><th className="r">Share of grid</th><th>Snapped to</th>
              </tr>
            </thead>
            <tbody>
              {ranking.map(r => {
                const j = junctions.find(x => x.id === r.id);
                return (
                  <tr key={r.id} className={r.id === selectedJ ? 'on' : ''} onClick={() => pickJunction.current(r.id)}>
                    <td><span className="gis-sw" style={{ background: r.color }} /></td>
                    <td><span className="hd" style={{ fontSize: 12.5 }}>{j?.name}</span>{j?.corridor && <span className="gis-tag">{city.corridor.tag}</span>}</td>
                    <td className="r">{j ? fmtInt(j.veh) : ''}</td>
                    <td className="r">{j ? (j.heavy * 100).toFixed(1) + '%' : ''}</td>
                    <td className="r small">{r.row}, {r.col}</td>
                    {result?.hasBase && <td className="r">{r.base != null ? fmtG(r.base) : '—'}</td>}
                    <td className="r hd">{fmtG(r.value)}</td>
                    {result?.hasBase && <td className={'r ' + deltaClass(r.change)}>{fmtChange(r.change)}</td>}
                    <td className="r">{fmtG(r.term)}</td>
                    <td className="r">{fmtPct(r.share, 2)}</td>
                    <td className="small">{!j ? '' : j.snapM === 0 && !j.road ? 'kept as surveyed (no road within 400 m)' : `${j.road || 'unnamed road'}${j.snapM > 1 ? ` · ${Math.round(j.snapM)} m` : ''}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <Method sigmaEff={sigmaEff} speciesLabel={spec.label} species={state.species} onExportAsc={exportAsc} onExportJunctions={exportJunctions} ready={!!result} />
    </div>
  );
}

/* ── pieces ──────────────────────────────────────────────────────────── */

export function HoverBox({ register, fmt }: { register: (fn: (h: HoverInfo | null) => void) => void; fmt: (v: number) => string }) {
  const [h, setH] = useState<HoverInfo | null>(null);
  useEffect(() => { register(setH); }, [register]);
  if (!h) return null;
  const change = h.base != null && h.base > 0 ? h.value / h.base - 1 : null;
  return (
    <div className="gis-hover">
      <div className="eyebrow">{h.smooth ? 'At this point' : `Cell ${h.row} · ${h.col}`}</div>
      <div className="gis-hover-v">{h.smooth ? '≈ ' : ''}{fmt(h.value)}</div>
      {change != null && <div className={deltaClass(change)}>{fmtChange(change)} vs no levers</div>}
      <div className="small">{h.lat.toFixed(5)}° N, {h.lng.toFixed(5)}° E</div>
    </div>
  );
}

function AreaPanel({ stats, missed, perKm2, cellM, scenarioOn, label, nameById, onInspect, onPickJunction, onRedraw, onClear }: {
  stats: AreaStats | null; missed: boolean; perKm2: boolean; cellM: number; scenarioOn: boolean; label: string;
  nameById: (id: string) => string; onInspect: (row: number, col: number) => void; onPickJunction: (id: string) => void;
  onRedraw: () => void; onClear: () => void;
}) {
  const cellKm2 = (cellM / 1000) ** 2;
  const chg = (a: number, b: number | undefined) => b ? a / b - 1 : null;
  const b = stats?.base;
  const peakU = perKm2 ? '/km²·hr' : '/hr';
  const peakV = (x: number) => perKm2 ? x / cellKm2 : x;
  return (
    <section className="blueprint panel">
      <div className="panel-head">
        <h4>Drawn area</h4>
        <span className="meta">{label}{stats ? ` · ${stats.r1 - stats.r0 + 1} × ${stats.c1 - stats.c0 + 1} cells` : ''}{scenarioOn ? ' · with levers' : ''}</span>
        <div className="gis-area-actions">
          <button type="button" className="tab tab-xs" onClick={onRedraw}>Redraw</button>
          <button type="button" className="tab tab-xs" onClick={onClear}>Clear</button>
        </div>
      </div>
      {missed ? <p className="gis-warn">The drawn area is outside the grid. Redraw it over the coloured cells.</p>
        : !stats ? <p className="meta">Adding up the area…</p> : (
        <>
          <div className="gis-tiles gis-tiles-4">
            <Tile k="Area" v={stats.km2 < 10 ? stats.km2.toFixed(2) : stats.km2.toFixed(1)} u="km²" sub={`${fmtInt(stats.cells)} cells of ${cellM} m`} />
            <Tile k="Emitted in the area" v={fmtG(stats.emitted)} u="/hr"
              sub={b ? `${fmtChange(chg(stats.emitted, b.emitted))} vs no levers` : `${fmtPct(stats.gridEmitted ? stats.emitted / stats.gridEmitted : 0)} of the grid's emission`} />
            <Tile k="Load over the area" v={fmtG(stats.load)} u="/hr"
              sub={b ? `${fmtChange(chg(stats.load, b.load))} vs no levers` : `${fmtG(stats.km2 ? stats.load / stats.km2 : 0)}/km²·hr on average`} />
            <Tile k="Busiest cell in the area" v={fmtG(peakV(stats.peak))} u={peakU}
              sub={b ? `${fmtChange(chg(stats.peak, b.peak))} vs no levers` : `row ${stats.peakRow}, col ${stats.peakCol}`} />
          </div>
          <div className="gis-area-foot">
            <button type="button" className="tab tab-xs" onClick={() => onInspect(stats.peakRow, stats.peakCol)}>Inspect the busiest cell</button>
            <span className="small">{stats.junctions.length ? `${stats.junctions.length} tracked junction${stats.junctions.length === 1 ? '' : 's'} inside:` : 'No tracked junction inside the area.'}</span>
            {stats.junctions.map(id => <button key={id} type="button" className="gis-tag gis-tag-btn" onClick={() => onPickJunction(id)}>{nameById(id)}</button>)}
          </div>
        </>
      )}
    </section>
  );
}

function Inspector({ r, vehicle, fv, perKm2, cellM, layer }: { r: InspectResult; vehicle: Vehicle; fv: (v: number) => string; perKm2: boolean; cellM: number; layer: Layer }) {
  const area = (cellM / 1000) ** 2;
  const k = perKm2 ? 1 / area : 1;
  /* The breakdown is a kernel-weighted neighbourhood sum; scale it so the
     visible classes add up to the load the map actually shows. */
  const approx = classes.reduce((a, c) => a + (vehicle === 'all' || vehicle === c.key ? r.byClassRoad[c.key] + r.byClassJunction[c.key] : 0), 0);
  const fit = approx > 0 ? (r.raw * k) / approx : k;
  const rows = classes.map((c, i) => ({
    key: c.key, name: c.name, color: CATPALETTE[i],
    road: r.byClassRoad[c.key] * fit, junction: r.byClassJunction[c.key] * fit,
    active: vehicle === 'all' || vehicle === c.key
  }));
  const max = Math.max(1e-12, ...rows.map(x => x.road + x.junction));
  const shown = rows.filter(x => x.active).reduce((a, x) => a + x.road + x.junction, 0);
  const roadTotal = r.byRoadClass.reduce((a, b) => a + b, 0) || 1;
  const change = r.baseRaw != null && r.baseRaw > 0 ? r.raw / r.baseRaw - 1 : null;
  const unit = perKm2 ? '/km²·hr' : '/hr';
  return (
    <div className="gis-insp">
      <div className="gis-insp-head">
        <div>
          <div className="eyebrow">{layer === 'dispersed' ? 'Load in this cell' : 'Emitted in this cell'}</div>
          <div className="gis-tile-v"><span>{fmtG(r.raw * k)}</span><small>{unit}</small></div>
        </div>
        {r.baseRaw != null ? (
          <div>
            <div className="eyebrow">Without levers</div>
            <div className="gis-tile-v"><span>{fmtG(r.baseRaw * k)}</span><small>{unit}</small></div>
            <div className={deltaClass(change)}>{fmtChange(change)}</div>
          </div>
        ) : layer === 'dispersed' && (
          <div>
            <div className="eyebrow">Emitted here</div>
            <div className="gis-tile-v"><span>{fmtG(r.source * k)}</span><small>{unit}</small></div>
          </div>
        )}
        <div className="small">{r.lat.toFixed(5)}° N<br />{r.lng.toFixed(5)}° E</div>
      </div>

      <div className="gis-insp-sub">
        <span>By vehicle class</span>
        <span className="gis-insp-legend"><i style={{ background: '#5d5d60' }} /> road <i className="hatch" /> junction</span>
      </div>
      {rows.map(x => {
        const sum = x.road + x.junction;
        return (
          <div key={x.key} className={'gis-insp-row' + (x.active ? '' : ' dim')} tabIndex={0}
            aria-label={`${x.name}: road ${fmtG(x.road)}${unit}, junction ${fmtG(x.junction)}${unit}`}>
            <span className="swatch" style={{ background: x.color }} />
            <span className="gis-insp-name">{x.name}</span>
            <span className="gis-insp-bar">
              <i style={{ width: (x.road / max * 100) + '%', background: x.color }} />
              <i className="hatch" style={{ width: (x.junction / max * 100) + '%', color: x.color }} />
            </span>
            <span className="r gis-insp-val">{fmtG(sum)}</span>
            {/* On hover: the class total split into its road and junction parts. */}
            <span className="gis-insp-tip" aria-hidden="true">
              <span><i style={{ background: x.color }} />Road <b>{fmtG(x.road)}</b>{unit} · {fmtPct(sum ? x.road / sum : 0)}</span>
              <span><i className="hatch" style={{ color: x.color }} />Junction <b>{fmtG(x.junction)}</b>{unit} · {fmtPct(sum ? x.junction / sum : 0)}</span>
            </span>
          </div>
        );
      })}
      <div className="small pretty" style={{ marginTop: 6 }}>
        {vehicle === 'all' ? 'Shares from a kernel-weighted sum over the neighbourhood, scaled to this cell’s load. The wind tail is not split out.' : `Map shows ${classes.find(c => c.key === vehicle)?.name} only (${fv(shown)}); other classes are dimmed for comparison, on the same scale.`}
      </div>

      <div className="gis-insp-sub"><span>By road class</span></div>
      <div className="gis-insp-roads">
        {ROAD_CLASSES.map((rc, i) => r.byRoadClass[i] > 0 && (
          <span key={rc.key}><b>{fmtPct(r.byRoadClass[i] / roadTotal)}</b> {rc.label}</span>
        ))}
        {r.byRoadClass.every(x => x === 0) && <span className="small">No mapped road within the kernel.</span>}
      </div>

      {r.nearby.length > 0 && (
        <>
          <div className="gis-insp-sub"><span>Nearest junctions</span></div>
          {r.nearby.map(n => (
            <div key={n.id} className="gis-insp-near">
              <span>{n.name}</span>
              <span className="small">{n.distM < 1000 ? Math.round(n.distM) + ' m' : (n.distM / 1000).toFixed(1) + ' km'}</span>
              <span className="r">{n.contrib > 0 ? '+' + fmtG(n.contrib * fit) : '—'}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

/* The comparison's frame before it has run: the sizes it will try, a dash
   where each figure will land. */
function CompareFrame({ sizes, current }: { sizes: number[]; current: number }) {
  return (
    <div style={{ marginTop: 'var(--space-3)' }}>
      <table className="gis-table compact">
        <thead>
          <tr><th>Cell</th><th className="r">Cells</th><th>Busiest cell, g/km²·hr</th><th className="r">Top 5% hold</th><th className="r">Hotspot km²</th></tr>
        </thead>
        <tbody>
          {sizes.map(sz => (
            <tr key={sz} className={sz === current ? 'on' : ''}>
              <td className="hd">{sz >= 1000 ? '1 km' : sz + ' m'}</td>
              {[0, 1, 2, 3].map(i => <td key={i} className={i === 1 ? '' : 'r'} style={{ color: 'var(--color-neutral-400)' }}>—</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CompareTable({ rows, current, stale }: { rows: CompareRow[]; current: number; stale: boolean }) {
  const maxD = Math.max(...rows.map(r => r.peakDensity), 1e-12);
  const fine = rows[0], coarse = rows[rows.length - 1];
  return (
    <div style={{ marginTop: 'var(--space-3)', opacity: stale ? 0.55 : 1 }}>
      <table className="gis-table compact">
        <thead>
          <tr><th>Cell</th><th className="r">Cells</th><th>Busiest cell, g/km²·hr</th><th className="r">Top 5% hold</th><th className="r">Hotspot km²</th></tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.cellM} className={r.cellM === current ? 'on' : ''}>
              <td className="hd">{r.cellM >= 1000 ? '1 km' : r.cellM + ' m'}</td>
              <td className="r">{fmtInt(r.cells)}</td>
              <td>
                <span className="gis-cmp-bar"><i style={{ width: (r.peakDensity / maxD * 100) + '%' }} /></span>
                <span className="gis-cmp-val">{fmtG(r.peakDensity)}</span>
              </td>
              <td className="r">{fmtPct(r.top5Share)}</td>
              <td className="r">{r.hotspotKm2 < 10 ? r.hotspotKm2.toFixed(2) : r.hotspotKm2.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > 1 && (
        <p className="meta pretty" style={{ margin: 'var(--space-3) 0 0' }}>
          At {fine.cellM} m the busiest cell reads {fmtG(fine.peakDensity)}/km²·hr; at {coarse.cellM >= 1000 ? '1 km' : coarse.cellM + ' m'} the same load averages to {fmtG(coarse.peakDensity)} — {(fine.peakDensity / Math.max(coarse.peakDensity, 1e-12)).toFixed(1)}× lower, while the hotspot area goes from {fine.hotspotKm2.toFixed(1)} to {coarse.hotspotKm2.toFixed(1)} km². Pick the size that matches the question: 50–200 m to locate junction hotspots, 500 m–1 km for ward-level totals and model input.
          {stale && ' Settings have changed since this run.'}
        </p>
      )}
    </div>
  );
}

function Method({ sigmaEff, speciesLabel, species, onExportAsc, onExportJunctions, ready }: {
  sigmaEff: number; speciesLabel: string; species: keyof typeof STOP_GO;
  onExportAsc: () => void; onExportJunctions: () => void; ready: boolean;
}) {
  return (
    <section className="blueprint panel">
      <div className="panel-head">
        <h4>How the overlay is built</h4>
        <span className="meta">Bottom-up, uncalibrated · the corridor calibration factor is not applied to the city grid</span>
      </div>
      <div className="gis-method">
        <div>
          <div className="kicker">1 · Road line source</div>
          <pre className="gis-formula">E<sub>road</sub>(cell) = Σ<sub>roads</sub> Σ<sub>class</sub> ℓ · V · s<sub>c</sub> · EF<sub>c</sub> · J · h</pre>
          <p className="pretty">ℓ is the road length inside the cell (km), sampled every ≤ 30 m along the OpenStreetMap geometry. V is the peak-hour volume for the road class, halved on each carriageway of a divided road and ×{LINK_FACTOR} on slip roads. s<sub>c</sub> is the vehicle split, EF<sub>c</sub> the fleet-weighted factor from the Vahan mix (same factors as the dashboard), h the diurnal index for the hour.</p>
          <p className="pretty">J lifts the volume near busy junctions: J = 1 + {JUNCTION.influenceGain} · Σ (V<sub>j</sub> / {fmtInt(JUNCTION.refVeh)}) · exp(−d² / 2·{JUNCTION.influenceRadiusM}²).</p>
        </div>
        <div>
          <div className="kicker">2 · Junction point source</div>
          <pre className="gis-formula">E<sub>j</sub> = Σ<sub>class</sub> V<sub>j</sub> · s<sub>j,c</sub> · EF<sub>c</sub> · L<sub>q</sub> · CF<sub>p</sub> · k · h</pre>
          <p className="pretty">Each counted vehicle idles and re-accelerates through an equivalent stop-go length L<sub>q</sub> = {JUNCTION.queueKm} km, at CF<sub>p</sub> times its cruise factor — ×{STOP_GO[species]} for {speciesLabel}. The class split is tilted by the junction's heavy share, k is the congestion slider, and the mass is spread along the approaches with σ<sub>q</sub> = {JUNCTION.splatSigmaM} m. This is what keeps a junction cell darker than the road running through it.</p>
        </div>
        <div>
          <div className="kicker">3 · Spread to neighbouring cells</div>
          <pre className="gis-formula">C = λ·E + (1 − λ)·(E ⊛ G<sub>σ</sub>)</pre>
          <p className="pretty">G<sub>σ</sub> is a normalised Gaussian, so the spread moves mass without adding any: the source cell keeps a share λ, and the rest falls off as exp(−d² / 2σ²). σ is scaled per pollutant ({speciesLabel}: {Math.round(sigmaEff)} m). With wind, a downwind tail is added: P(x) = (1 − α)·G(x) + α·P(x − Δû), α = exp(−Δ / {WIND_TAIL_M_PER_MS}·u), blended in by u / (u + 3).</p>
        </div>
        <div>
          <div className="kicker">4 · Levers, colour and appearance</div>
          <p className="pretty">The levers change each class's count and engine mix, so V · s<sub>c</sub> · EF<sub>c</sub> changes for that class on every road and junction. The same map is also run with no levers, and colours are held to that run — cutting traffic lightens the map rather than re-stretching the scale. <b>Change vs no levers</b> shows C<sub>scenario</sub> / C<sub>baseline</sub> − 1 per cell.</p>
          <p className="pretty">Log scale over three decades, green → maroon. <b>Smooth</b> blurs the displayed field by up to 3 cells (the smoothness slider) and interpolates between cell centres; statistics and exports always use the unsmoothed cells. The load is an exposure index in g/hr, not a measured concentration.</p>
        </div>
      </div>

      <div className="gis-method-tables">
        <table className="gis-table compact">
          <thead>
            <tr><th>Road class</th><th className="r">Veh/hr</th>{classes.map(c => <th key={c.key} className="r">{c.short}</th>)}</tr>
          </thead>
          <tbody>
            {ROAD_CLASSES.map((rc, i) => (
              <tr key={rc.key}>
                <td>{rc.label}</td><td className="r">{fmtInt(rc.volume)}</td>
                {CLASS_KEYS.map(c => <td key={c} className="r">{(ROAD_SPLIT[i][c] * 100).toFixed(1)}%</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <table className="gis-table compact">
          <thead>
            <tr><th>Pollutant</th><th className="r">Stop-go CF</th><th className="r">Spread ×σ</th></tr>
          </thead>
          <tbody>
            {SPECIES.map(x => (
              <tr key={x.key} className={x.key === species ? 'on' : ''}>
                <td>{x.label}</td><td className="r">×{STOP_GO[x.key].toFixed(1)}</td><td className="r">×{DISPERSION_MULT[x.key].toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="gis-export">
        <div>
          <div className="kicker">Open this grid in QGIS</div>
          <p className="meta pretty" style={{ margin: '6px 0 0', maxWidth: 640 }}>
            Downloads the grid as drawn — with the levers if applied, and smoothed if Smooth is on — as an ESRI ASCII raster + projection, and the junctions with their cell values. Then run <code>qgis/load_emission_grid.py</code> from the QGIS Python console. CRS: <code>{proj4()}</code>
          </p>
        </div>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignSelf: 'center' }}>
          <button type="button" className="tab" disabled={!ready} onClick={onExportAsc}>Grid raster (.asc + .prj)</button>
          <button type="button" className="tab" disabled={!ready} onClick={onExportJunctions}>Junctions (.geojson)</button>
        </div>
      </div>
    </section>
  );
}
