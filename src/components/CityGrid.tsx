/* The QGIS map's city grid, as a dashboard panel: the same road network,
   junctions and settings as the QGIS map page, run in its own worker, with the
   junction ranking that comes out of the same run. */
import { currentCity } from '../data/selectCity';
import { useEffect, useMemo, useRef, useState } from 'react';
import { classes, species as SPECIES } from '../data/emissionData';
import type { AppState, View } from '../model/buildView';
import { fleet, NO_LEVERS } from '../model/inventory';
import { RAMP_STOPS } from '../gis/params';
import { DIVERGING_STOPS } from '../gis/colorScale';
import { MapController, type HoverInfo, type JunctionView } from '../gis/mapController';
import type { ComputeResult, JunctionPaint } from '../gis/engine';
import { fmtChange, fmtG, fmtInt, fmtPct } from '../gis/format';
import { gridBaseline, gridModel, gridView, savedSettings } from '../gis/settings';
import { deltaClass, HoverBox } from '../pages/GisMapPage';
import AlertNote from './AlertNote';

type ResultMeta = Omit<ComputeResult, 'values' | 'rgba' | 'baseValues'>;
const gradient = (stops: [number, string][]) => 'linear-gradient(90deg,' + stops.map(([t, c]) => `${c} ${t * 100}%`).join(',') + ')'; // taste-skill-ignore

export function useCityGrid(state: AppState, v: View) {
  /* Settings are read from the QGIS map page when the dashboard opens. */
  const [s] = useState(savedSettings);
  const mapEl = useRef<HTMLDivElement>(null);
  const ctrl = useRef<MapController | null>(null);
  const worker = useRef<Worker | null>(null);
  const reqId = useRef(0);
  const lastRes = useRef<JunctionPaint[] | null>(null);
  const selJ = useRef<string | null>(null);
  const hoverSink = useRef<(h: HoverInfo | null) => void>(() => {});
  const labelRef = useRef<(p: JunctionPaint) => string>(() => '');
  const pickRef = useRef<(id: string) => void>(() => {});

  const [junctions, setJunctions] = useState<JunctionView[]>([]);
  const [result, setResult] = useState<ResultMeta | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [selectedJ, setSelectedJ] = useState<string | null>(null);

  const unitSuffix = s.perKm2 ? '/km²·hr' : '/hr';
  const scenarioOn = s.applyLevers && v.on;
  const baseFleet = useMemo(() => fleet(NO_LEVERS), []);
  const model = useMemo(() => gridModel(s, state.species, v.hr, v.scenFleet, baseFleet), [s, state.species, v.hr, v.scenFleet, baseFleet]);
  const baseline = useMemo(() => gridBaseline(scenarioOn, state.species, baseFleet), [scenarioOn, state.species, baseFleet]);
  const viewP = useMemo(() => gridView(s), [s]);
  const runKey = JSON.stringify([model, baseline, viewP]);

  labelRef.current = p => `${fmtG(p.value)}${unitSuffix} in its cell` + (p.change != null ? ` · ${fmtChange(p.change)} vs no levers` : '');

  useEffect(() => {
    const c = new MapController(mapEl.current!, {
      onHover: h => hoverSink.current(h),
      onCellClick: () => {},
      onJunctionClick: id => pickRef.current(id)
    });
    ctrl.current = c;
    c.setOpacity(s.opacity);
    c.setVisibility({ roads: s.showRoads, grid: s.showGrid, junctions: s.showJunctions });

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
        setResult(meta);
        setBusy(false); setError('');
      } else if (m.type === 'error') {
        setError(m.message); setBusy(false);
      }
    };
    const base = new URL(import.meta.env.BASE_URL, window.location.href);
    const city = currentCity();
    w.postMessage({ type: 'init', city: city.id, roadsUrl: new URL(city.roadsFile, base).href, junctionsUrl: new URL(city.junctionsFile, base).href });
    fetch(new URL(city.roadsFile, base).href).then(r => r.json()).then(d => ctrl.current === c && c.setRoads(d.ways)).catch(() => {});

    return () => { w.terminate(); c.destroy(); ctrl.current = null; worker.current = null; };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      reqId.current += 1;
      setBusy(true);
      worker.current?.postMessage({ type: 'compute', reqId: reqId.current, model, baseline, view: viewP });
    }, 70);
    return () => clearTimeout(t);
  }, [runKey]);

  /* Clicking the selected junction again lets it go. */
  pickRef.current = (id: string) => {
    const next = selJ.current === id ? null : id;
    selJ.current = next; setSelectedJ(next);
    const j = junctions.find(x => x.id === id);
    if (next && j) ctrl.current?.flyTo(j.lat, j.lng);
    if (lastRes.current) ctrl.current?.paintJunctions(lastRes.current, next, labelRef.current);
  };

  const changeView = s.display === 'change';
  const ranking = useMemo(() => {
    if (!result) return [];
    return result.junctions.filter(j => j.row >= 0).slice().sort((a, b) =>
      changeView && result.hasBase ? (a.change ?? 0) - (b.change ?? 0) : b.value - a.value);
  }, [result, changeView]);

  return {
    s, mapEl, ctrl, hoverSink, result, junctions, ranking, selectedJ, busy, error, scenarioOn, unitSuffix,
    pick: (id: string) => pickRef.current(id)
  };
}

export type CityGrid = ReturnType<typeof useCityGrid>;

export function CityGridMap({ g, species }: { g: CityGrid; species: AppState['species'] }) {
  const { s, result } = g;
  const spec = SPECIES.find(x => x.key === species)!;
  const vehicleName = s.vehicle === 'all' ? 'All vehicles' : classes.find(c => c.key === s.vehicle)!.name;
  const changeView = s.display === 'change';
  return (
    <div className="dash-grid-map">
      <div ref={g.mapEl} className="gis-map" />
      <div className="gis-legend dash-grid-legend">
        <div className="gis-legend-title">
          {spec.label} · {vehicleName} · {changeView ? 'change vs no levers' : s.layer === 'dispersed' ? 'dispersed load' : 'emission source'}{!changeView && g.scenarioOn ? ' · with levers' : ''}
        </div>
        <div className="gis-legend-bar" style={{ background: gradient(changeView ? DIVERGING_STOPS : RAMP_STOPS) }} />
        <div className="gis-legend-ticks">
          {(result?.legend || []).map(t => (
            <span key={t.t} style={{ left: t.t * 100 + '%' }}>{changeView ? fmtChange(t.v) : fmtG(t.v)}</span>
          ))}
        </div>
        <div className="gis-legend-foot">
          {s.perKm2 ? 'g per km² per hour' : 'g per cell per hour'} · {result ? `${result.geom.cell} m cells` : ''}
          {g.busy ? ' · computing…' : g.error ? ' · ' + g.error : ''}
        </div>
        <AlertNote junctions={result?.junctions} names={g.junctions} />
      </div>
      <HoverBox register={fn => { g.hoverSink.current = fn; }} fmt={x => fmtG(x) + g.unitSuffix} />
      <button type="button" className="tab tab-xs gis-fit" onClick={() => g.ctrl.current?.fitGrid()}>Fit grid</button>
    </div>
  );
}

export function JunctionRanking({ g }: { g: CityGrid }) {
  const { result, ranking, junctions } = g;
  const hasBase = !!result?.hasBase;
  const cols = hasBase ? '16px minmax(0,1fr) 64px 76px 64px 56px' : '16px minmax(0,1fr) 64px 84px 60px';
  const listRef = useRef<HTMLDivElement>(null);

  /* A junction picked on the map scrolls its row into view. */
  useEffect(() => {
    if (!g.selectedJ) return;
    listRef.current?.querySelector<HTMLElement>(`[data-jn="${g.selectedJ}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [g.selectedJ]);

  return (
    <div className="table-scroll-wrap" style={{ flex: 1 }}>
      <div className="table-scroll-inner-hotspot">
        <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 'var(--space-3)', paddingBottom: 6, borderBottom: '1px solid var(--color-divider)' }}>
          <div />
          <div className="th">Junction</div>
          <div className="th r">Veh/hr</div>
          <div className="th r">Cell, g{g.unitSuffix}</div>
          {hasBase && <div className="th r">Change</div>}
          <div className="th r">Share</div>
        </div>
        <div ref={listRef} className="dash-jn-list">
          {!result && <p className="meta" style={{ margin: 'var(--space-3) 0' }}>{g.error || 'Computing the city grid…'}</p>}
          {ranking.map(r => {
            const j = junctions.find(x => x.id === r.id);
            const on = r.id === g.selectedJ;
            return (
              <div
                key={r.id}
                data-jn={r.id}
                role="button"
                tabIndex={0}
                aria-pressed={on}
                onClick={() => g.pick(r.id)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); g.pick(r.id); } }}
                className="rule-row"
                style={{
                  display: 'grid', gridTemplateColumns: cols, gap: 'var(--space-3)', alignItems: 'center',
                  padding: '8px 4px', cursor: 'pointer', borderRadius: 4, transition: 'background .12s ease',
                  background: on ? 'var(--color-active)' : 'transparent'
                }}
              >
                <span style={{ width: 12, height: 12, borderRadius: 2, background: r.color }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ font: '500 14px/1.2 var(--font-body)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {j?.name}{j?.corridor && <span className="gis-tag">{currentCity().corridor.tag}</span>}
                  </div>
                  <div className="small" style={{ marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {j ? `${(j.heavy * 100).toFixed(1)}% heavy · ${j.road || 'unnamed road'}` : ''}
                  </div>
                </div>
                <div className="r" style={{ fontSize: 13, color: 'var(--color-neutral-700)' }}>{j ? fmtInt(j.veh) : ''}</div>
                <div className="r hd" style={{ fontSize: 14 }}>{fmtG(r.value)}</div>
                {hasBase && <div className={'r ' + deltaClass(r.change)} style={{ fontSize: 13 }}>{fmtChange(r.change)}</div>}
                <div className="r" style={{ fontSize: 13, color: 'var(--color-neutral-700)' }}>{fmtPct(r.share, 2)}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
