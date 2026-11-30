/* Traffic emission by road type — live TomTom traffic over the selected city, on the
   same grid as the QGIS map. Bottom-up: each cell's emission is the
   vehicle-km of each type on its own road segments × that type's emission
   factor; an area (the whole grid or a drawn box) adds its cells up, and the
   split across national highways, state and district highways and other
   roads is read off the same traffic. */
import { CITIES, type CityId } from '../data/cities';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { SetState } from '../App';
import Slider from '../components/Slider';
import { Check, Row } from '../components/PanelBits';
import { classes, species as SPECIES, type ClassKey, type SpeciesKey } from '../data/emissionData';
import { CATPALETTE, type AppState, type View } from '../model/buildView';
import { fleet, fleetEF, NO_LEVERS } from '../model/inventory';
import { CELL_SIZES, CLASS_KEYS, DOMAIN_MAX_KM, DOMAIN_MIN_KM, RAMP_STOPS, ROAD_SPLIT } from '../gis/params';
import { MapController, type HoverInfo, type OverlaySource } from '../gis/mapController';
import { MAPBOX_TRAFFIC_COLOR } from '../gis/mapboxTraffic';
import { gridBounds, gridGeom, prjWkt, proj4, toXY } from '../gis/projection';
import { download, fmtChange, fmtG, fmtInt, fmtPct, toAsc } from '../gis/format';
import type { Area, Metric, RoadInfo, SourceStat, TrafficInspect, TrafficParams, TrafficResult, Vehicle } from '../traffic/engine';
import { fetchFlowSegment, rasterFlowUrl, tilesFor, type FlowSegment } from '../traffic/tomtom';
import {
  BUILD_KEYS, SOURCE, SOURCES, SOURCE_IDS, choiceLabel, googleProbes, initialKeys, neededSources, networkFor, storeKey, type SourceChoice, type SourceId
} from '../traffic/sources';
import type { SourceLoad } from '../traffic/trafficWorker';
import {
  CONGESTED_RATIO, DETAIL, FLOW_FLOOR, MAX_CELLS_PER_SIDE, MAX_TILES, OSM_MATCH_M, PCU, ROAD_GROUPS, ROAD_TYPES, SPLIT_GROUPS
} from '../traffic/params';

type SideTab = 'emission' | 'grid';
type Bounds = [[number, number], [number, number]];

interface Settings {
  domainKm: number; cellM: number; z: number; metric: Metric; area: Bounds | null;
  vehicle: Vehicle; applyLevers: boolean; opacity: number; showFlow: boolean; flowOpacity: number; showGrid: boolean; tab: SideTab;
  source: SourceChoice; weights: Record<SourceId, number>;
}

const DEFAULTS: Settings = {
  domainKm: 40, cellM: 200, z: 12, metric: 'emission', area: null,
  vehicle: 'all', applyLevers: true, opacity: 0.85, showFlow: true, flowOpacity: 0.45, showGrid: true, tab: 'emission',
  source: 'tomtom', weights: { tomtom: 1, here: 1, mapbox: 1, google: 1 }
};

/* Survives leaving the page and coming back. A drawn area belongs to its
   city, so it is dropped when the city changes. */
let saved: Settings = DEFAULTS;
let savedCity: CityId | null = null;

interface LoadInfo { tiles: number; sources: SourceLoad[] }
interface SegState { loading: boolean; error: string; seg: FlowSegment | null }

const METRICS: { key: Metric; label: string }[] = [
  { key: 'emission', label: 'Emission' }, { key: 'roadtype', label: 'Road type' },
  { key: 'vehicles', label: 'Vehicles' }, { key: 'congestion', label: 'Congestion' }
];
const METRIC_TITLE: Record<Metric, string> = {
  emission: 'Emission', roadtype: 'Road type', vehicles: 'Vehicles on the road (traffic estimate)', congestion: 'Congestion'
};

/* The legend bar draws the map's colour scale, so it is a gradient by necessity. */
const gradient = (stops: [number, string][]) => 'linear-gradient(90deg,' + stops.map(([t, c]) => `${c} ${t * 100}%`).join(',') + ')'; // taste-skill-ignore
const fmtN = (x: number) => !isFinite(x) || x <= 0 ? '0' : x >= 1000 ? fmtInt(x) : x >= 10 ? x.toFixed(0) : x >= 1 ? x.toFixed(1) : x.toFixed(2);
const fmtKmh = (x: number | null | undefined) => x == null || !(x >= 0) ? '—' : Math.round(x) + ' km/h';
const fmtKm = (x: number) => x >= 100 ? fmtInt(x) : x >= 1 ? x.toFixed(1) : x.toFixed(2);
const fmtShare = (x: number) => Math.round(x * 100) + '%';
const clock = (t: number) => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

function fmtMetric(m: Metric, x: number) {
  if (!(x >= 0)) return '—';
  if (m === 'congestion') return fmtPct(x);
  if (m === 'emission') return fmtG(x);
  return fmtN(x);
}

/* Map a drawn box onto the grid's cell range; null if it misses the grid. */
function areaCells(b: Bounds | null, domainKm: number, cellM: number): Area | null {
  if (!b) return null;
  const g = gridGeom(domainKm, cellM, MAX_CELLS_PER_SIDE);
  const [x0, y1] = toXY(b[1][0], b[0][1]), [x1, y0] = toXY(b[0][0], b[1][1]);
  const c0 = Math.floor((x0 - g.xmin) / g.cell), c1 = Math.floor((x1 - g.xmin) / g.cell);
  const r0 = Math.floor((g.ymax - y1) / g.cell), r1 = Math.floor((g.ymax - y0) / g.cell);
  if (c1 < 0 || r1 < 0 || c0 >= g.n || r0 >= g.n) return null;
  return [r0, c0, r1, c1];
}

export default function TrafficPage({ state, setState, v }: { state: AppState; setState: SetState; v: View }) {
  const city = CITIES[state.city];
  const [s, setS] = useState<Settings>(() => savedCity === null || savedCity === state.city ? saved : { ...saved, area: null });
  const set = (patch: Partial<Settings>) => setS(prev => { savedCity = state.city; return (saved = { ...prev, ...patch }); });

  const [keys, setKeys] = useState(initialKeys);
  /* TomTom's own key: the traffic lines on the map and the clicked-point speed. */
  const key = keys.tomtom;
  const net = networkFor(keys);
  const need = neededSources(s.source, keys);
  const needKey = need.map(id => id + '=' + keys[id]).join('|');
  const chosenKeyMissing = s.source !== 'aggregated' && !keys[s.source];
  /* Traffic lines on the map: Mapbox's when it is the chosen source, else TomTom's, else Mapbox's. */
  const lineSource: 'tomtom' | 'mapbox' | null = s.source === 'mapbox' && keys.mapbox ? 'mapbox' : key ? 'tomtom' : keys.mapbox ? 'mapbox' : null;
  const mapEl = useRef<HTMLDivElement>(null);
  const ctrl = useRef<MapController | null>(null);
  const worker = useRef<Worker | null>(null);
  const reqId = useRef(0);
  const loadReq = useRef(0);
  const refreshNext = useRef(false);
  const resultRef = useRef<TrafficResult | null>(null);
  const selCell = useRef<[number, number] | null>(null);
  const lastClick = useRef<[number, number] | null>(null);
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
  const [road, setRoad] = useState<RoadInfo | null | undefined>(undefined);
  const [seg, setSeg] = useState<SegState | null>(null);
  const [drawing, setDrawing] = useState(false);

  const spec = SPECIES.find(x => x.key === state.species)!;
  const vehicleName = s.vehicle === 'all' ? 'All vehicles' : classes.find(c => c.key === s.vehicle)!.name;
  const on = (c: ClassKey) => s.vehicle === 'all' || s.vehicle === c;
  const leversOn = s.applyLevers && v.on;

  /* ── model inputs ─────────────────────────────────────────────────── */
  const baseFleet = useMemo(() => fleet(NO_LEVERS), []);
  const area = useMemo(() => areaCells(s.area, s.domainKm, s.cellM), [s.area, s.domainKm, s.cellM]);
  const params: TrafficParams = useMemo(() => {
    const fl = s.applyLevers ? v.scenFleet : baseFleet;
    const ef = {} as Record<ClassKey, number>, classScale = {} as Record<ClassKey, number>;
    CLASS_KEYS.forEach(c => {
      ef[c] = fleetEF(fl, c, state.species);
      classScale[c] = fl[c].count / classes.find(k => k.key === c)!.count;
    });
    return {
      domainKm: s.domainKm, cellM: s.cellM, species: state.species, vehicle: s.vehicle, ef, classScale, area, metric: s.metric,
      source: s.source, network: net, weights: s.weights
    };
  }, [s, area, state.species, v.scenFleet, baseFleet, net]);
  const runKey = JSON.stringify(params);

  const tileSet = useMemo(() => {
    const g = gridGeom(s.domainKm, s.cellM, MAX_CELLS_PER_SIDE);
    const bounds = gridBounds(g);
    const tiles = tilesFor(bounds, s.z);
    return { tiles, bounds, probes: googleProbes(bounds).length, n: g.n, id: s.z + ':' + tiles.map(t => t.join(',')).join(';') };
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
        if (lastClick.current) w.postMessage({ type: 'road', lat: lastClick.current[0], lng: lastClick.current[1] });
      } else if (m.type === 'inspect') {
        setInspect(m.result);
      } else if (m.type === 'road') {
        setRoad(m.result);
        c.setHighlight(m.result ? m.result.lines : null);
      } else if (m.type === 'error') {
        setError(m.message); setProgress(null); setBusy(false);
      }
    };
    return () => { c.cancelDraw?.(); w.terminate(); c.destroy(); ctrl.current = null; worker.current = null; };
  }, []);

  /* ── fetch each needed source's traffic for the grid footprint ────── */
  useEffect(() => {
    if (!need.length || tooMany || !worker.current) return;
    loadReq.current += 1;
    setError('');
    setProgress({ done: 0, total: 0 });
    const roadsUrl = new URL(city.roadsFile, new URL(import.meta.env.BASE_URL, window.location.href)).href;
    worker.current.postMessage({
      type: 'load', reqId: loadReq.current, need: need.map(id => ({ id, key: keys[id] })), z: s.z, tiles: tileSet.tiles, bounds: tileSet.bounds,
      refresh: refreshNext.current, roadsUrl, city: city.id
    });
    refreshNext.current = false;
  }, [needKey, tileSet.id, tooMany, refreshSeq]);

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
  useEffect(() => { ctrl.current?.setArea(s.area); }, [s.area]);
  useEffect(() => {
    const src: OverlaySource | null = !s.showFlow || !lineSource ? null
      : lineSource === 'mapbox' ? { kind: 'mapbox-traffic', token: keys.mapbox }
      : { kind: 'raster', url: rasterFlowUrl(key), attribution: 'Traffic flow © TomTom' };
    ctrl.current?.setOverlayTiles(src, s.flowOpacity);
  }, [lineSource, key, keys.mapbox, s.showFlow, s.flowOpacity]);

  clickRef.current = (row, col, lat, lng) => {
    selCell.current = [row, col];
    lastClick.current = [lat, lng];
    ctrl.current?.selectCell(row, col);
    worker.current?.postMessage({ type: 'inspect', row, col });
    worker.current?.postMessage({ type: 'road', lat, lng });
    if (!key) return;
    setSeg({ loading: true, error: '', seg: null });
    fetchFlowSegment(lat, lng, key)
      .then(sg => { if (lastClick.current?.[0] === lat && lastClick.current?.[1] === lng) setSeg({ loading: false, error: '', seg: sg }); })
      .catch(err => setSeg({ loading: false, error: err instanceof Error ? err.message : String(err), seg: null }));
  };

  const refresh = () => { refreshNext.current = true; setRefreshSeq(x => x + 1); };
  const saveKey = (id: SourceId, k: string) => { storeKey(id, k); setKeys(prev => ({ ...prev, [id]: k })); };
  const forgetKey = (id: SourceId) => {
    storeKey(id, '');
    setKeys(prev => ({ ...prev, [id]: BUILD_KEYS[id] }));
    if (id === net) { setLoadInfo(null); setResult(null); }
  };
  const startDraw = () => {
    setDrawing(true);
    ctrl.current?.drawBox(b => { setDrawing(false); if (b) set({ area: b }); });
  };

  /* ── derived display ──────────────────────────────────────────────── */
  const geom = result?.geom;
  const total = result?.total ?? 0;
  const classRows = useMemo(() => result ? classes.map((c, ci) => {
    const x = result.classes[ci];
    return { key: c.key, name: c.name, color: CATPALETTE[ci], active: on(c.key), n: x.n, vktPer: x.n ? x.vk / x.n : 0, vk: x.vk, ef: x.ef, e: x.emission };
  }) : [], [result, s.vehicle]);
  const selN = classRows.filter(r => r.active).reduce((a, r) => a + r.n, 0);
  const selVk = classRows.filter(r => r.active).reduce((a, r) => a + r.vk, 0);
  const maxClassE = Math.max(1e-12, ...classRows.filter(r => r.active).map(r => r.e));
  const peakE = useMemo(() => {
    if (!result) return null;
    const f = result.fields.emission, n = result.geom.n;
    let best = 0, arg = -1;
    for (let i = 0; i < f.length; i++) if (f[i] > best) { best = f[i]; arg = i; }
    return arg < 0 ? null : { value: best, row: Math.floor(arg / n), col: arg % n };
  }, [result]);
  const areaLabel = result
    ? (s.area && area ? `drawn area · ${result.areaKm2 < 10 ? result.areaKm2.toFixed(1) : fmtInt(result.areaKm2)} km²` : `whole grid · ${(result.geom.n * result.geom.cell / 1000).toFixed(0)} × ${(result.geom.n * result.geom.cell / 1000).toFixed(0)} km`)
    : '';

  /* All sources of the last load together: when, how many requests, how much. */
  const snap = useMemo(() => {
    const xs = loadInfo?.sources.filter(x => x.fetchedTo) || [];
    if (!xs.length) return null;
    return {
      from: Math.min(...xs.map(x => x.fetchedFrom)), to: Math.max(...xs.map(x => x.fetchedTo)),
      requests: xs.reduce((a, x) => a + x.requests, 0), bytes: xs.reduce((a, x) => a + x.bytes, 0), failed: xs.reduce((a, x) => a + x.failed, 0)
    };
  }, [loadInfo]);
  const sourceTag = s.source === 'tomtom' ? '' : '_' + s.source;

  const status = !net ? (keys.google ? 'Google gives traffic on probe routes only — add a TomTom, HERE or Mapbox key for the road network' : 'Add a TomTom API key to load live traffic')
    : tooMany ? `${tileSet.tiles.length} tiles a style is over the ${MAX_TILES} limit — shrink the grid or use Main roads`
    : error ? error
    : chosenKeyMissing ? `No ${SOURCE[s.source as SourceId].label} ${SOURCE[s.source as SourceId].keyName} — showing ${SOURCE[net].label} congestion`
    : progress ? `Loading traffic… ${progress.done} / ${progress.total || '…'}`
    : busy ? 'Computing…'
    : geom && snap ? `${fmtInt(geom.n)} × ${fmtInt(geom.n)} cells · ${result!.missing && result!.network ? SOURCE[result!.network].label : choiceLabel(s.source)} ${clock(snap.to)} · ${result!.ms} ms`
    : 'Waiting for traffic…';

  const legendFoot: Record<Metric, string> = {
    emission: 'g/hr per cell = vehicle-km of each type on the cell’s roads × its emission factor · log scale, 3 decades',
    roadtype: 'the road type with the most length in each cell, from OpenStreetMap route numbers',
    vehicles: `vehicles on the road in each cell now · ${vehicleName.toLowerCase()} · log scale, 3 decades`,
    congestion: `1 − current / free-flow speed · ${s.source === 'aggregated' ? 'aggregate of the sources' : choiceLabel(s.source)}`
  };

  const exportAsc = () => {
    const r = resultRef.current;
    if (!r) return;
    const [r0, c0, r1, c1] = r.area, n = r.geom.n;
    const vals = r.values.map((x, i) => {
      const row = Math.floor(i / n), col = i % n;
      return row >= r0 && row <= r1 && col >= c0 && col <= c1 && (r.fields.length[i] > 0 || r.fields.vehicles[i] > 0) && x >= 0 ? x : -9999;
    });
    const tag = `${city.slug}_${s.metric}${s.metric === 'emission' ? '_' + state.species + '_' + s.vehicle : ''}${sourceTag}_${r.geom.cell}m`;
    download(tag + '.asc', toAsc(vals, r.geom));
    download(tag + '.prj', prjWkt());
  };
  const exportCsv = () => {
    if (!result) return;
    const num = (x: number) => +x.toPrecision(6);
    const out = [
      `# ${spec.label} emission, ${areaLabel}, congestion ${choiceLabel(s.source)} on the ${result.network ? SOURCE[result.network].label : ''} road network, ${snap ? new Date(snap.to).toISOString() : ''}`,
      '# By vehicle type: emission = vehicles x VKT x emission factor',
      'vehicle_type,vehicles_on_road,vkt_per_vehicle_km_hr,vehicle_km_hr,ef_g_km,emission_g_hr',
      ...classRows.filter(r => r.active).map(r => [r.key, num(r.n), num(r.vktPer), num(r.vk), num(r.ef), num(r.e)].join(',')),
      ['total', num(selN), '', num(selVk), '', num(total)].join(','),
      '',
      '# By road type: vehicle-km matched to each type x emission factor (an output of the traffic, not a set share)',
      'road_type,vehicle_km_hr,emission_g_hr,share,road_km,emission_g_hr_per_km,longest_roads',
      ...result.groups.map((g, gi) => [SPLIT_GROUPS[gi].name, num(g.vk), num(g.emission), num(g.share), num(g.lenKm), g.lenKm ? num(g.perKm) : '', '"' + g.roads.map(x => x.name).join('; ') + '"'].join(','))
    ];
    download(`${city.slug}_emission_${state.species}_${s.vehicle}${sourceTag}.csv`, out.join('\n') + '\n', 'text/csv');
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
        <label className="gis-field">
          <span className="eyebrow">Congestion source</span>
          <select className="field-select" value={s.source} onChange={e => set({ source: e.target.value as SourceChoice })}>
            {SOURCES.map(x => <option key={x.id} value={x.id}>{x.label}{x.network ? '' : ' (probe routes)'}{keys[x.id] ? '' : ' — no key'}</option>)}
            <option value="aggregated">Aggregated (every source with a key)</option>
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
          <span className={'gis-dot' + (progress || busy ? ' busy' : error || tooMany || !net || chosenKeyMissing ? ' err' : '')} />
          <span>{status}</span>
          {net && !tooMany && <button type="button" className="tab tab-xs" onClick={refresh} disabled={!!progress}>Refresh</button>}
        </div>
      </div>

      <div className="gis-body">
        <div className="blueprint gis-map-card">
          <div ref={mapEl} className="gis-map" />
          {progress && <div className="tt-progress"><i style={{ width: (progress.total ? progress.done / progress.total * 100 : 0) + '%' }} /></div>}
          {drawing && <div className="tt-draw-hint">Drag on the map to draw the area <button type="button" className="tab tab-xs" onClick={() => ctrl.current?.cancelDraw?.()}>Cancel</button></div>}

          <div className="gis-legend">
            <div className="gis-legend-title">
              {METRIC_TITLE[s.metric]}{s.metric === 'emission' ? ` · ${spec.label} · ${vehicleName}` : s.metric === 'vehicles' ? ' · ' + vehicleName : ''}{leversOn && s.metric !== 'roadtype' && s.metric !== 'congestion' ? ' · with levers' : ''}
            </div>
            {s.metric === 'roadtype' ? (
              <div className="tt-legend-cats">
                {ROAD_GROUPS.map(g => <span key={g.key}><i style={{ background: g.color }} /> {g.label} · {g.name}</span>)}
              </div>
            ) : (
              <>
                <div className="gis-legend-bar" style={{ background: gradient(RAMP_STOPS) }} />
                <div className="gis-legend-ticks">
                  {(result?.legend || []).map(t => <span key={t.t} style={{ left: t.t * 100 + '%' }}>{fmtMetric(s.metric, t.v)}</span>)}
                </div>
              </>
            )}
            <div className="gis-legend-foot">{legendFoot[s.metric]}</div>
            <div className="gis-legend-keys">
              {s.showFlow && key && <span><i className="tt-key-flow" /> TomTom traffic, fast → stopped</span>}
              {s.area && <span><i className="tt-key-area" /> Chosen area</span>}
              <span><i className="gis-key-frame" /> Grid</span>
            </div>
          </div>

          <HoverBox register={fn => { hoverSink.current = fn; }} result={resultRef} metric={s.metric} speciesLabel={spec.label} />
          <button type="button" className="tab tab-xs gis-fit" onClick={() => ctrl.current?.fitGrid()}>Fit grid</button>
          {(!net || chosenKeyMissing) && (
            <KeyForm key={chosenKeyMissing ? s.source : 'tomtom'} source={chosenKeyMissing ? s.source as SourceId : 'tomtom'} onSave={saveKey}
              onClose={chosenKeyMissing && net ? () => set({ source: net }) : undefined} />
          )}
        </div>

        <div className="gis-side">
          <div className="gis-side-tabs" role="tablist">
            {([['emission', 'Emission'], ['grid', 'Map & grid']] as [SideTab, string][]).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={s.tab === k} className={'tab' + (s.tab === k ? ' on' : '')} onClick={() => set({ tab: k })}>{label}</button>
            ))}
          </div>

          {s.tab === 'emission' && (
            <section className="blueprint gis-panel">
              <div className="gis-field">
                <span className="eyebrow">Area</span>
                <div className="seg-row">
                  <button type="button" className={'tab' + (!s.area && !drawing ? ' on' : '')} onClick={() => { ctrl.current?.cancelDraw?.(); set({ area: null }); }}>Whole grid</button>
                  <button type="button" className={'tab' + (s.area || drawing ? ' on' : '')} onClick={startDraw} disabled={drawing}>{s.area ? 'Redraw area' : 'Draw an area'}</button>
                </div>
                <span className="small">{drawing ? 'Drag a box on the map.' : s.area && !area ? 'The drawn area is outside the grid — using the whole grid.' : areaLabel}</span>
              </div>

              <div className="kicker" style={{ marginTop: 4 }}>1 · Vehicles × VKT × emission factor</div>
              <div className="tt-total-box">
                <div className="eyebrow">Total emission</div>
                <div className="gis-impact-v"><b>{result ? fmtG(total) : '—'}</b><small>/hr</small></div>
                <div className="delta">{spec.label} · {vehicleName.toLowerCase()} · {result ? fmtN(selN) + ' vehicles on the road' : ''}</div>
              </div>
              {result && (
                <dl className="gis-dl">
                  <dt>Speed</dt><dd>{fmtKmh(result.traffic.meanSpeed)} (free flow {fmtKmh(result.traffic.freeFlow)})</dd>
                  <dt>Congestion</dt><dd>+{(result.traffic.congestionLevel * 100).toFixed(0)}% travel time</dd>
                  <dt>Congested roads</dt><dd>{fmtPct(result.traffic.congestedShare)} below half of free flow</dd>
                </dl>
              )}
              <p className="small pretty" style={{ margin: 0 }}>Traffic providers report speed and congestion, not vehicle counts or types. The number of vehicles of each type is estimated from that traffic — see How it is built.</p>

              <div className="gis-sub">Congestion source · {choiceLabel(s.source)}</div>
              <SourcePanel choice={s.source} result={result} loads={loadInfo?.sources || []} keys={keys} weights={s.weights}
                setWeight={(id, x) => set({ weights: { ...s.weights, [id]: x } })} />

              <p className="small pretty" style={{ margin: 0 }}><b>2 · Grid:</b> each cell's emission is the vehicle-km of each type on its own roads × that type's emission factor. The cells add up to the total.</p>

              <div className="kicker" style={{ marginTop: 4 }}>3 · Split by road type (result)</div>
              {SPLIT_GROUPS.map((g, gi) => {
                const gs = result?.groups[gi];
                if (gi === ROAD_GROUPS.length && !(gs && gs.vk > 0)) return null;
                const note = gs ? `${fmtG(gs.emission)}/hr from ${fmtInt(gs.vk)} vehicle-km` + (gs.lenKm ? ` · ${fmtKm(gs.lenKm)} km of road → ${fmtG(gs.perKm)}/hr per km` : '') : undefined;
                return (
                  <div key={g.key} className="gis-row">
                    <div className="gis-row-head"><span><i className="tt-swatch" style={{ background: g.color }} />{g.label} · {g.name}</span><b>{gs ? fmtShare(gs.share) : '—'}</b></div>
                    {gs && <span className="gis-cmp-bar" style={{ width: '100%', marginRight: 0 }}><i style={{ width: gs.share * 100 + '%', background: g.color }} /></span>}
                    {note && <div className="small pretty">{note}</div>}
                  </div>
                );
              })}
              <p className="small pretty" style={{ margin: 0 }}>Each traffic segment takes the type of the mapped road it runs along (within {OSM_MATCH_M} m, same direction). The shares come out of the traffic; they are not set.</p>

              <div className="gis-sub">Fleet</div>
              <Check on={s.applyLevers} set={x => set({ applyLevers: x })}>Apply the dashboard levers</Check>
              <p className="small pretty" style={{ margin: 0 }}>
                {v.on ? (s.applyLevers ? 'Levers are active: they change the number of vehicles of each type and each type\'s emission factor.' : 'Levers are set but not applied here.') : 'No lever set. One emission factor per vehicle type, from the dashboard.'}
              </p>

              <div className="gis-sub">Traffic layer{lineSource ? ' · ' + SOURCE[lineSource].label : ''}</div>
              <Check on={s.showFlow} set={x => set({ showFlow: x })} disabled={!lineSource}>Traffic lines on the map</Check>
              {s.showFlow && lineSource === 'mapbox' && (
                <div className="tt-mbx-key small">
                  {Object.entries(MAPBOX_TRAFFIC_COLOR).map(([k, col]) => <span key={k}><i style={{ background: col }} />{k}</span>)}
                </div>
              )}
              {s.showFlow && (
                <Row label="Line opacity" value={fmtPct(s.flowOpacity)}>
                  <Slider label="Traffic line opacity" value={s.flowOpacity} min={0.2} max={1} step={0.05} onChange={x => set({ flowOpacity: x })} />
                </Row>
              )}
              {snap && (
                <dl className="gis-dl">
                  <dt>Snapshot</dt><dd>{clock(snap.from) === clock(snap.to) ? clock(snap.to) : `${clock(snap.from)}–${clock(snap.to)}`}</dd>
                  {loadInfo!.sources.map(x => (
                    <Fragment key={x.id}><dt>{SOURCE[x.id].label}</dt><dd>{x.requests} requests · {(x.bytes / 1e6).toFixed(1)} MB{x.failed ? ` · ${x.failed} failed` : ''}</dd></Fragment>
                  ))}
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
                <span className="eyebrow">TomTom traffic detail</span>
                <div className="seg-row">
                  {DETAIL.map(d => <button key={d.z} type="button" className={'tab' + (s.z === d.z ? ' on' : '')} onClick={() => set({ z: d.z })} title={d.note}>{d.label}</button>)}
                </div>
              </div>
              <dl className="gis-dl">
                <dt>Cells</dt><dd>{fmtInt(tileSet.n)} × {fmtInt(tileSet.n)} = {fmtInt(tileSet.n * tileSet.n)}</dd>
                <dt>Cells with a road</dt><dd>{result ? `${fmtInt(result.roadCells)} (${fmtPct(result.roadCells / (result.geom.n * result.geom.n))})` : '—'}</dd>
                <dt>TomTom tiles</dt><dd>{tileSet.tiles.length} × 2 styles, zoom {s.z}</dd>
              </dl>
              <p className="small pretty" style={{ margin: 0 }}>{DETAIL.find(d => d.z === s.z)?.note}. Each load costs {tileSet.tiles.length * 2} of the TomTom tile allowance; clicking the map costs one more request. Other sources, when used: HERE {tileSet.tiles.length} flow requests, Mapbox {tileSet.tiles.length} tiles, Google {tileSet.probes} routes.</p>
              {Math.round(s.domainKm * 1000 / s.cellM) > MAX_CELLS_PER_SIDE && <p className="gis-warn">Capped at {MAX_CELLS_PER_SIDE} cells a side — the grid is trimmed to {(MAX_CELLS_PER_SIDE * s.cellM / 1000).toFixed(0)} km at this cell size.</p>}
              {tooMany && <p className="gis-warn">{tileSet.tiles.length} tiles per style is over the {MAX_TILES} limit. Shrink the grid or switch to Main roads.</p>}

              <div className="gis-sub">Layers</div>
              <Check on={s.showGrid} set={x => set({ showGrid: x })}>Cell outlines</Check>
              <Row label="Grid opacity" value={fmtPct(s.opacity)}>
                <Slider label="Grid opacity" value={s.opacity} min={0.2} max={1} step={0.02} onChange={x => set({ opacity: x })} />
              </Row>

              <div className="gis-sub">API keys</div>
              {SOURCE_IDS.map(id => <KeyRow key={id} id={id} value={keys[id]} onSave={k => saveKey(id, k)} onForget={() => forgetKey(id)} />)}
              <p className="small pretty" style={{ margin: 0 }}>Where to get each key and what its free tier allows: <code>docs/congestion-data-sources.md</code>.</p>
              <button type="button" className="tab tab-xs" style={{ alignSelf: 'flex-start' }} onClick={() => { ctrl.current?.cancelDraw?.(); saved = DEFAULTS; setS(DEFAULTS); }}>Reset map settings</button>
            </section>
          )}
        </div>
      </div>

      <section className="blueprint panel">
        <div className="panel-head">
          <h4>Emission by vehicle type</h4>
          <span className="meta">{spec.label} · {areaLabel}{snap ? ' · ' + choiceLabel(s.source) + ' ' + clock(snap.to) : ''}{leversOn ? ' · with levers' : ''}</span>
        </div>
        <div className="gis-table-wrap">
          <table className="gis-table compact">
            <thead>
              <tr>
                <th /><th>Vehicle type</th><th className="r">Vehicles on the road</th><th className="r">× VKT per vehicle, km/hr</th>
                <th className="r">× Emission factor, g/km</th><th className="r">= Emission</th><th>Share</th>
              </tr>
            </thead>
            <tbody>
              {classRows.map(r => (
                <tr key={r.key} className={r.active ? '' : 'tt-dim'}>
                  <td><span className="gis-sw" style={{ background: r.color }} /></td>
                  <td className="hd">{r.name}</td>
                  <td className="r">{fmtN(r.n)}</td>
                  <td className="r">{r.vktPer.toFixed(1)}</td>
                  <td className="r">{r.ef.toPrecision(3)}</td>
                  <td className="r hd">{fmtG(r.e)}/hr</td>
                  <td>{r.active && total ? <><span className="gis-cmp-bar"><i style={{ width: (r.e / maxClassE * 100) + '%', background: r.color }} /></span><span className="gis-cmp-val">{fmtPct(r.e / total, 1)}</span></> : '—'}</td>
                </tr>
              ))}
              {result && (
                <tr className="tt-total">
                  <td /><td className="hd">{vehicleName}</td>
                  <td className="r">{fmtN(selN)}</td>
                  <td className="r">{selN ? (selVk / selN).toFixed(1) : '—'}</td>
                  <td className="r">{selVk ? (total / selVk).toPrecision(3) : '—'}</td>
                  <td className="r hd">{fmtG(total)}/hr</td>
                  <td><span className="gis-cmp-val">100%</span></td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="meta pretty" style={{ margin: 'var(--space-3) 0 0' }}>
          Emission of each vehicle type = number of vehicles × km each travels in the hour (VKT) × its emission factor; the total adds the types up. The emission factor is constant for each type — the dashboard's {spec.label} factor for that type's fleet (Emission factors page). Vehicle numbers are estimated from TomTom's live traffic in the area.
        </p>
      </section>

      <section className="blueprint panel">
        <div className="panel-head">
          <h4>Emission by road type</h4>
          <span className="meta">{spec.label} · {vehicleName} · {areaLabel}</span>
        </div>
        <div className="gis-table-wrap">
          <table className="gis-table compact">
            <thead>
              <tr><th>Road type</th><th>Longest roads in the area</th><th className="r">Vehicle-km / hr</th><th className="r">Emission</th><th className="r">Share</th><th className="r">Road length</th><th className="r">Emission per km</th></tr>
            </thead>
            <tbody>
              {result?.groups.map((g, gi) => (
                <tr key={g.key} className={g.vk > 0 || g.lenKm > 0 ? '' : 'tt-dim'}>
                  <td><i className="tt-swatch" style={{ background: SPLIT_GROUPS[gi].color }} /><span className="hd">{SPLIT_GROUPS[gi].label}</span> <span className="small">{SPLIT_GROUPS[gi].name}</span></td>
                  <td className="tt-wrap small">{gi === ROAD_GROUPS.length ? SPLIT_GROUPS[gi].note : g.roads.length ? g.roads.map(x => `${x.name} ${fmtKm(x.lenKm)} km`).join(' · ') + (g.roadCount > g.roads.length ? ` · +${g.roadCount - g.roads.length} more` : '') : 'none in the area'}</td>
                  <td className="r">{fmtInt(g.vk)}</td>
                  <td className="r hd">{fmtG(g.emission)}/hr</td>
                  <td className="r">{fmtShare(g.share)}</td>
                  <td className="r">{g.lenKm ? fmtKm(g.lenKm) + ' km' : '—'}</td>
                  <td className="r">{g.lenKm ? fmtG(g.perKm) + '/hr' : '—'}</td>
                </tr>
              ))}
              {result && (
                <tr className="tt-total">
                  <td className="hd">All roads</td><td />
                  <td className="r">{fmtInt(result.groups.reduce((a, g) => a + g.vk, 0))}</td>
                  <td className="r hd">{fmtG(result.groups.reduce((a, g) => a + g.emission, 0))}/hr</td>
                  <td className="r">100%</td>
                  <td className="r">{fmtKm(result.groups.reduce((a, g) => a + g.lenKm, 0))} km</td><td />
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="meta pretty" style={{ margin: 'var(--space-3) 0 0' }}>
          Road type by designation: primary = national highways (NH, NE), secondary = state and district highways (SH, MDR, ODR), tertiary = every other mapped road, read from each road's route number in OpenStreetMap. Each traffic segment is matched to the mapped road it runs along (within {OSM_MATCH_M} m, same direction); segments with none are unmapped. Emission of a type = its vehicle-km × emission factors, so the shares are a result of the traffic. Emission per km = that emission ÷ the type's road length.
          {peakE ? ` The busiest cell (row ${peakE.row}, col ${peakE.col}) carries ${fmtG(peakE.value)}/hr.` : ''}
        </p>
      </section>

      <div className="gis-grid-3">
        <section className="blueprint panel">
          <div className="panel-head">
            <h4>Selected road</h4>
            <span className="meta">{road ? ROAD_GROUPS[road.group].label + ' · ' + ROAD_GROUPS[road.group].name : 'click a road on the map'}</span>
          </div>
          <RoadPanel road={road} seg={seg} total={total} speciesLabel={spec.label} on={on} />
        </section>
        <section className="blueprint panel">
          <div className="panel-head">
            <h4>Selected cell</h4>
            <span className="meta">{inspect ? `row ${inspect.row} · col ${inspect.col}` : 'click a cell on the map'}</span>
          </div>
          {inspect ? <Inspector r={inspect} speciesLabel={spec.label} on={on} /> : (
            <p className="meta pretty" style={{ margin: 0 }}>Click the map to see a cell's vehicle-km by road type × emission factor, and the vehicles in it.</p>
          )}
        </section>
      </div>

      <Method speciesLabel={spec.label} onExportAsc={exportAsc} onExportCsv={exportCsv} ready={!!result} />
    </div>
  );
}

/* ── pieces ──────────────────────────────────────────────────────────── */

function KeyForm({ source, onSave, onClose }: { source: SourceId; onSave: (id: SourceId, k: string) => void; onClose?: () => void }) {
  const [k, setK] = useState('');
  const d = SOURCE[source];
  return (
    <div className="tt-key">
      <form className="tt-key-card" onSubmit={e => { e.preventDefault(); if (k.trim()) onSave(source, k.trim()); }}>
        <div className="kicker">{d.label} {d.keyName} needed</div>
        <p className="small pretty" style={{ margin: 0 }}>
          Put <code>{d.env}=…</code> in <code>.env.local</code> and restart the dev server (or set the <code>{d.env.replace(/^VITE_/, '')}</code> secret for the deployed site), or paste a key here. A pasted key is kept in this browser only. Get one at <a href={d.signup} target="_blank" rel="noreferrer">{d.signup.replace(/^https:\/\//, '')}</a>.
        </p>
        <input className="tt-input" value={k} onChange={e => setK(e.target.value)} placeholder={`${d.label} ${d.keyName}`} autoComplete="off" spellCheck={false} />
        <div style={{ display: 'flex', gap: 4 }}>
          <button type="submit" className="tab on" disabled={!k.trim()}>Use this key</button>
          {onClose && <button type="button" className="tab" onClick={onClose}>Cancel</button>}
        </div>
      </form>
    </div>
  );
}

/* One source's key in the Map & grid tab: where it comes from, or a box to paste one. */
function KeyRow({ id, value, onSave, onForget }: { id: SourceId; value: string; onSave: (k: string) => void; onForget: () => void }) {
  const [k, setK] = useState('');
  const d = SOURCE[id];
  if (value) {
    return (
      <div className="gis-row-head">
        <span>{d.label} <span className="small">{BUILD_KEYS[id] ? `from the build (${d.env})` : 'pasted in this browser'}</span></span>
        {!BUILD_KEYS[id] && <button type="button" className="tab tab-xs" onClick={onForget}>Forget</button>}
      </div>
    );
  }
  return (
    <form className="tt-key-row" onSubmit={e => { e.preventDefault(); if (k.trim()) { onSave(k.trim()); setK(''); } }}>
      <span>{d.label}</span>
      <input className="tt-input" value={k} onChange={e => setK(e.target.value)} placeholder={d.keyName} autoComplete="off" spellCheck={false} aria-label={`${d.label} ${d.keyName}`} />
      <button type="submit" className="tab tab-xs" disabled={!k.trim()}>Add</button>
    </form>
  );
}

/* Every source next to each other: its reading of the network's roads, how
   much of them it covers, and its weight in the aggregate. */
function SourcePanel({ choice, result, loads, keys, weights, setWeight }: {
  choice: SourceChoice; result: TrafficResult | null; loads: SourceLoad[]; keys: Record<SourceId, string>;
  weights: Record<SourceId, number>; setWeight: (id: SourceId, x: number) => void;
}) {
  const stat = (id: SourceId): SourceStat | undefined => result?.sources.find(x => x.id === id);
  const net = result?.network;
  const agg = choice === 'aggregated';
  return (
    <>
      <table className="gis-table compact tt-src-table">
        <thead>
          <tr><th>Source</th><th className="r" title="Mean current / free-flow speed on the roads it reports">Speed ratio</th><th className="r" title="Share of the network's road with a reading from this source">Coverage</th><th>Status</th></tr>
        </thead>
        <tbody>
          {SOURCES.map(d => {
            const st = stat(d.id), ld = loads.find(x => x.id === d.id);
            const state = !keys[d.id] ? 'no key' : ld?.error ? ld.error : !st?.loaded ? 'not loaded' : d.id === net ? (st.used ? 'network · used' : 'network') : st.used ? 'used' : 'loaded';
            return (
              <tr key={d.id} className={st?.used ? '' : 'tt-dim'}>
                <td className="hd">{d.label}</td>
                <td className="r">{st?.loaded ? st.meanRatio.toFixed(2) : '—'}</td>
                <td className="r">{st?.loaded ? fmtShare(st.coverage) : '—'}</td>
                <td className="small tt-src-state">{state}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {agg && SOURCES.filter(d => stat(d.id)?.loaded).map(d => (
        <Row key={d.id} label={`${d.label} weight`} value={'× ' + (weights[d.id] ?? 1).toFixed(1)}>
          <Slider label={`${d.label} weight in the aggregate`} value={weights[d.id] ?? 1} min={0} max={3} step={0.1} onChange={x => setWeight(d.id, x)} />
        </Row>
      ))}
      {result?.missing && <p className="gis-warn">{choiceLabel(choice)} is not loaded — showing {net ? SOURCE[net].label : 'the network'} congestion.</p>}
      <p className="small pretty" style={{ margin: 0 }}>
        {net ? <>Vehicles are estimated on the {SOURCE[net].label} road network. </> : null}
        {agg
          ? 'Each 500 m block takes the weighted mean speed ratio of every source with a reading there, and the network\'s ratios are scaled to it.'
          : choice !== net && !result?.missing
            ? `On each 500 m block ${choiceLabel(choice)}'s mean speed ratio replaces the network's; blocks it has no reading for get its average difference from the network.`
            : 'Switch the source to see how a different provider\'s congestion changes the emission.'}
      </p>
    </>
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
  if (!(f.length[i] > 0) && !(f.vehicles[i] > 0)) return null;
  const g = f.roadtype[i];
  return (
    <div className="gis-hover">
      <div className="eyebrow">Cell {h.row} · {h.col}</div>
      <div className="gis-hover-v">{metric === 'roadtype' ? (g >= 0 ? ROAD_GROUPS[g].name : '—') : fmtMetric(metric, f[metric][i]) + (metric === 'emission' ? '/hr' : '')}</div>
      <dl className="gis-dl tt-hover-dl">
        <dt>{speciesLabel}</dt><dd>{fmtG(f.emission[i])}/hr</dd>
        <dt>Road</dt><dd>{f.length[i].toFixed(2)} km{g >= 0 ? ' · mostly ' + ROAD_GROUPS[g].label.toLowerCase() : ''}</dd>
        <dt>Vehicles</dt><dd>{fmtN(f.vehicles[i])}</dd>
        <dt>Congestion</dt><dd>{f.congestion[i] >= 0 ? fmtPct(f.congestion[i]) : '—'}</dd>
      </dl>
    </div>
  );
}

function RoadPanel({ road, seg, total, speciesLabel, on }: { road: RoadInfo | null | undefined; seg: SegState | null; total: number; speciesLabel: string; on: (c: ClassKey) => boolean }) {
  if (road === undefined) return <p className="meta pretty" style={{ margin: 0 }}>Click a road on the map to see the emission on that whole road inside the area — for example every km of NH 44 — and TomTom's live traffic on it.</p>;
  if (road === null) return <p className="meta" style={{ margin: 0 }}>No mapped road within 80 m of the click.</p>;
  const e = road.byClass.reduce((a, x, ci) => a + (on(CLASS_KEYS[ci]) ? x : 0), 0);
  const vk = road.vkByClass.reduce((a, x, ci) => a + (on(CLASS_KEYS[ci]) ? x : 0), 0);
  const rows = classes.map((c, ci) => ({ key: c.key, name: c.name, color: CATPALETTE[ci], active: on(c.key), e: road.byClass[ci] }));
  const maxE = Math.max(1e-12, ...rows.map(x => x.e));
  return (
    <div className="gis-insp">
      <div className="gis-insp-head">
        <div>
          <div className="eyebrow">{road.name || (road.ref && road.ref !== road.label ? road.ref : 'Road')}</div>
          <div className="gis-tile-v"><span>{road.label}</span></div>
        </div>
        <div>
          <div className="eyebrow">Emission on it</div>
          <div className="gis-tile-v"><span>{fmtG(e)}</span><small>/hr</small></div>
          <div className="delta">{total ? fmtPct(e / total, 1) + ' of the area total' : ''}</div>
        </div>
      </div>
      <dl className="gis-dl">
        <dt>Length in the area</dt><dd>{fmtKm(road.lenKm)} km{road.ways > 1 ? ` · ${road.ways} mapped sections` : ''}</dd>
        <dt>Traffic matched to it</dt><dd>{fmtInt(vk)} vehicle-km / hr</dd>
        <dt>Emission per km</dt><dd>{road.lenKm ? fmtG(e / road.lenKm) + '/hr' : '—'}</dd>
      </dl>
      {!road.lenKm && <p className="small" style={{ margin: 0 }}>This road lies outside the chosen area.</p>}
      {road.lenKm > 0 && !vk && <p className="small" style={{ margin: 0 }}>No traffic segment was matched to this road, so it carries no emission.</p>}
      <div className="gis-insp-sub"><span>{speciesLabel} by vehicle type</span></div>
      {rows.map(x => (
        <div key={x.key} className={'gis-insp-row' + (x.active ? '' : ' dim')}>
          <span className="swatch" style={{ background: x.color }} />
          <span className="gis-insp-name">{x.name}</span>
          <span className="gis-insp-bar"><i style={{ width: (x.e / maxE * 100) + '%', background: x.color }} /></span>
          <span className="r gis-insp-val">{fmtG(x.e)}</span>
        </div>
      ))}
      <div className="gis-insp-sub"><span>TomTom live traffic at the click</span></div>
      {!seg ? <p className="small" style={{ margin: 0 }}>—</p>
        : seg.loading ? <p className="small" style={{ margin: 0 }}>Asking TomTom…</p>
        : seg.error ? <p className="small" style={{ margin: 0 }}>{seg.error}</p>
        : seg.seg && (
          <dl className="gis-dl">
            <dt>Current speed</dt><dd>{seg.seg.roadClosure ? 'closed' : seg.seg.currentSpeed + ' km/h'} · free flow {seg.seg.freeFlowSpeed} km/h</dd>
            <dt>Travel time</dt><dd>{fmtChange(seg.seg.freeFlowTravelTime ? seg.seg.currentTravelTime / seg.seg.freeFlowTravelTime - 1 : null)} against free flow</dd>
            <dt>Confidence</dt><dd>{fmtPct(seg.seg.confidence)}</dd>
          </dl>
        )}
    </div>
  );
}

function Inspector({ r, speciesLabel, on }: { r: TrafficInspect; speciesLabel: string; on: (c: ClassKey) => boolean }) {
  const sel = (xs: number[]) => xs.reduce((a, x, ci) => a + (on(CLASS_KEYS[ci]) ? x : 0), 0);
  const rows = SPLIT_GROUPS.map((g, gi) => {
    const x = r.groups[gi];
    return { ...g, lenKm: x.lenKm, vk: sel(x.vk), e: sel(x.e) };
  }).filter(x => x.lenKm > 0 || x.vk > 0);
  const vkTot = rows.reduce((a, x) => a + x.vk, 0), eTot = rows.reduce((a, x) => a + x.e, 0);
  const nTot = sel(r.vehicles);
  return (
    <div className="gis-insp">
      {!r.inArea && <p className="gis-warn">This cell is outside the chosen area, so it is not in the totals.</p>}
      {rows.length ? (
        <table className="gis-table compact">
          <thead>
            <tr><th>Road type</th><th className="r">Road, km</th><th className="r">Vehicle-km / hr</th><th className="r">× EF = Emission</th></tr>
          </thead>
          <tbody>
            {rows.map(g => (
              <tr key={g.key}>
                <td><i className="tt-swatch" style={{ background: g.color }} /><span className="hd">{g.label}</span></td>
                <td className="r">{g.lenKm ? g.lenKm.toFixed(3) : '—'}</td>
                <td className="r">{fmtN(g.vk)}</td>
                <td className="r">{fmtG(g.e)}/hr</td>
              </tr>
            ))}
            <tr className="tt-total"><td className="hd">This cell</td><td className="r">{rows.reduce((a, g) => a + g.lenKm, 0).toFixed(3)}</td><td className="r">{fmtN(vkTot)}</td><td className="r hd">{fmtG(eTot)}/hr</td></tr>
          </tbody>
        </table>
      ) : <p className="meta" style={{ margin: 0 }}>No road and no traffic in this cell, so no emission.</p>}

      <div className="gis-insp-sub"><span>Vehicles in this cell now · traffic estimate</span></div>
      <div className="gis-insp-roads">
        {classes.map((c, ci) => on(c.key) && r.vehicles[ci] > 0 && <span key={c.key}><b>{fmtN(r.vehicles[ci])}</b> {c.short}</span>)}
        {nTot <= 0 && <span className="small">No traffic reported in this cell.</span>}
      </div>
      <dl className="gis-dl">
        <dt>Speed</dt><dd>{fmtKmh(r.speed)}{r.speed != null && !r.measured ? ' (from the ratio)' : ''}</dd>
        <dt>Congestion</dt><dd>{r.congestion != null ? fmtPct(r.congestion) + ' below free flow' : '—'}</dd>
      </dl>
      <div className="small">{r.lat.toFixed(5)}° N, {r.lng.toFixed(5)}° E · {speciesLabel}</div>
    </div>
  );
}

function Method({ speciesLabel, onExportAsc, onExportCsv, ready }: {
  speciesLabel: string; onExportAsc: () => void; onExportCsv: () => void; ready: boolean;
}) {
  return (
    <section className="blueprint panel">
      <div className="panel-head">
        <h4>How it is built</h4>
        <span className="meta">TomTom live traffic · bottom-up, cell by cell · placeholders in the shape of the real model</span>
      </div>
      <div className="gis-method">
        <div>
          <div className="kicker">1 · Vehicles from TomTom traffic</div>
          <pre className="gis-formula">q = C · φ(r)    r = current / free-flow speed</pre>
          <p className="pretty">TomTom's traffic tiles give the speed and congestion on every road segment in the area. TomTom does not publish vehicle counts or vehicle types, so the number of vehicles is estimated from that traffic: a Greenshields speed–flow curve, φ = 4r(1 − r), against the road's capacity C = lanes × PCU per lane (a road running at free flow carries {fmtPct(FLOW_FLOOR)} of capacity), split into the six vehicle types with the vehicle mix for that kind of road and IRC:106 PCU factors.</p>
        </div>
        <div>
          <div className="kicker">2 · Emission in each cell</div>
          <pre className="gis-formula">E<sub>cell</sub> = Σ<sub>type</sub> vehicle-km<sub>type, cell</sub> × EF<sub>type</sub></pre>
          <p className="pretty">The vehicle-km of each type — 2-wheeler, car, 3-wheeler, LCV, bus, HCV — on the road segments inside the cell × that type's emission factor. A cell carries only its own traffic. The factor is constant per type: the dashboard's {speciesLabel} factor for the type's fleet (Vahan mix).</p>
        </div>
        <div>
          <div className="kicker">3 · Total over the area</div>
          <pre className="gis-formula">E = Σ<sub>cells</sub> E<sub>cell</sub> = Σ<sub>type</sub> N × VKT × EF</pre>
          <p className="pretty">The cells of the area added up. Per vehicle type that is the number of vehicles on the road (vehicle-km ÷ speed) × the km each travels in the hour × the emission factor. A vehicle passing through many cells is counted once in total: each cell holds only the time it spends there.</p>
        </div>
        <div>
          <div className="kicker">4 · Split by road type (output)</div>
          <pre className="gis-formula">E<sub>road type</sub> = Σ<sub>its segments</sub> vehicle-km × EF</pre>
          <p className="pretty">Each traffic segment takes the type of the mapped road it runs along. Primary: national highways (NH, NE). Secondary: state and district highways (SH, MDR, ODR). Tertiary: every other mapped road. Unmapped: roads not in the OpenStreetMap file. A clicked road gets the emission of the traffic matched to it inside the area.</p>
        </div>
      </div>

      <div className="gis-method-tables">
        <table className="gis-table compact">
          <thead>
            <tr><th>TomTom road category</th><th className="r">Lanes / dir.</th><th className="r">PCU / lane·hr</th><th className="r">Assumed free flow</th><th>Vehicle mix</th></tr>
          </thead>
          <tbody>
            {ROAD_TYPES.map(t => (
              <tr key={t.name}>
                <td>{t.name}</td><td className="r">{t.lanes}</td><td className="r">{fmtInt(t.capLane)}</td><td className="r">{t.freeFlow} km/h</td>
                <td className="small">{CLASS_KEYS.map((c, ci) => `${classes[ci].short} ${Math.round(ROAD_SPLIT[t.mix][c] * 100)}%`).join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table className="gis-table compact">
          <thead>
            <tr><th>Vehicle type</th><th className="r">PCU</th></tr>
          </thead>
          <tbody>
            {classes.map(c => <tr key={c.key}><td>{c.name}</td><td className="r">{PCU[c.key]}</td></tr>)}
          </tbody>
        </table>
      </div>
      <p className="meta pretty" style={{ margin: 'var(--space-3) 0 0' }}>
        These are used only to estimate vehicles from TomTom's traffic; they do not decide the road type. Congested means below {fmtPct(CONGESTED_RATIO)} of free-flow speed. Constants live in <code>src/traffic/params.ts</code>; replace lanes, capacity and the vehicle mix with the road inventory and classified counts.
      </p>

      <div className="gis-export">
        <div>
          <div className="kicker">Take it further</div>
          <p className="meta pretty" style={{ margin: '6px 0 0', maxWidth: 640 }}>
            The map as drawn (inside the area) as an ESRI ASCII raster + projection for QGIS — cells with no road and no traffic are NODATA — and the two tables as CSV. CRS: <code>{proj4()}</code>
          </p>
        </div>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignSelf: 'center' }}>
          <button type="button" className="tab" disabled={!ready} onClick={onExportAsc}>Grid raster (.asc + .prj)</button>
          <button type="button" className="tab" disabled={!ready} onClick={onExportCsv}>Tables (.csv)</button>
        </div>
      </div>
    </section>
  );
}
