/* SAFAR gridded emission inventory, base year 2018: India on a 0.1° (~10 km)
   grid and Delhi NCR on a 0.004° (~400 m) grid, PM2.5 and PM10, six source
   sectors each. The grids are built from the workbooks in data/ by
   scripts/build-safar.py and drawn here as one image overlay, one pixel per
   cell, resampled to Web Mercator rows so cells sit where they belong at any
   latitude.

   Sectors can be switched off, and transport can be scaled. The scaling is the
   hook for the planned live coupling: every other sector stays at its SAFAR
   value while the transport layer comes from the live traffic model. */
import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { BASEMAPS, type BasemapId } from '../gis/basemaps';
import { makeScale, rampHex, type ScaleMode } from '../gis/colorScale';
import { Check } from '../components/PanelBits';
import Slider from '../components/Slider';
import {
  ALL_ON, LUT, SECTORS, cellArea, cellBounds, cellColors, cellIndex, dsLabel, fmtMass, fmtPct, footprint, gridBounds, hexRgb, loadGrid, loadIndex,
  outlineLayer, percentile, shareGradient, type ColorBy, type SafarIndex, type SectorKey
} from '../safar/safar';
import { BANDS, MAX_ZONES, distanceFrom, TOP_DEFAULT, TOP_MAX, TOP_MIN, TOP_STEP, bandOf, findHotspots, ranker } from '../safar/hotspots';
import Inspector, { type Selection } from '../safar/Inspector';
import ControlSidebar from '../safar/ControlSidebar';
import { BandRows } from '../safar/charts';
import { Icon } from '../safar/icons';
import { KIND_BY, PLACE_KINDS, loadPlaces, placesRegion, type Place, type PlaceKind } from '../safar/places';
import { ALL_PLACES_ZOOM, LayerRow, Range, useMapTools, Opacity, Seg, useBaseLayers, useGrid, useHotspotLayer, usePin, usePlacesLayer, useSafarMap } from '../safar/mapKit';
import type { GridPaint } from '../safar/gridLayer';

type Unit = 'cell' | 'km2';
type Area = 'view' | 'all';

const SECTOR_RGB = SECTORS.map(s => hexRgb(s.color));
const fmtVal = (v: number, unit: Unit) => fmtMass(v) + (unit === 'km2' ? '/km²' : '');

/* ── saved view settings (per browser, optional) ─────────────────────── */
const SAVE_KEY = 'safar-view-2';
interface Saved {
  ds?: string; basemap?: BasemapId; borders?: boolean; outline?: boolean; smooth?: boolean; lines?: boolean; roads?: boolean; names?: boolean;
  hotOn?: boolean; placesOn?: boolean; kinds?: Record<string, boolean>; opacity?: number
}
const DEFAULT_KINDS: Record<PlaceKind, boolean> = { school: true, hospital: true, elderly: true, park: false, market: true, transit: true, stadium: false };
function readSaved(): Saved {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') as Saved; } catch { return {}; }
}

export default function SafarPage() {
  const saved = useRef(readSaved()).current;
  const el = useRef<HTMLDivElement>(null);
  const mapPanel = useRef<HTMLElement>(null);

  const [index, setIndex] = useState<SafarIndex | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [dsId, setDsId] = useState(saved.ds ?? 'delhi-pm25');
  const [grid, setGrid] = useState<{ id: string; data: Float32Array } | null>(null);
  const [on, setOn] = useState<Record<SectorKey, boolean>>(ALL_ON);
  const [trnPct, setTrnPct] = useState(100);
  const [dustFollows, setDustFollows] = useState(false);
  const [colorBy, setColorBy] = useState<ColorBy>('load');
  const [unit, setUnit] = useState<Unit>('cell');
  const [mode, setMode] = useState<ScaleMode>('log');
  const [opacity, setOpacity] = useState(saved.opacity ?? 0.7);
  const [basemap, setBasemap] = useState<BasemapId>(saved.basemap && saved.basemap in BASEMAPS ? saved.basemap : 'esri');
  const [borders, setBorders] = useState(saved.borders ?? true);
  const [outline, setOutline] = useState(saved.outline ?? true);
  const [gridOn, setGridOn] = useState(true);
  const [smooth, setSmooth] = useState(saved.smooth ?? false);
  const [lines, setLines] = useState(saved.lines ?? true);
  const [roads, setRoads] = useState(saved.roads ?? true);
  const [names, setNames] = useState(saved.names ?? true);
  const [hotOn, setHotOn] = useState(saved.hotOn ?? true);
  const [topPct, setTopPct] = useState(TOP_DEFAULT);
  const [placesOn, setPlacesOn] = useState(saved.placesOn ?? true);
  const [kinds, setKinds] = useState<Record<string, boolean>>({ ...DEFAULT_KINDS, ...saved.kinds });
  const [sel, setSel] = useState<Selection | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [area, setArea] = useState<Area>('view');
  const [viewBox, setViewBox] = useState<L.LatLngBounds | null>(null);
  const [zoom, setZoom] = useState(10);

  const ds = index?.datasets.find(d => d.id === dsId) ?? null;
  const data = grid && grid.id === dsId ? grid.data : null;
  const dsRef = useRef(ds);
  dsRef.current = ds;
  const st = BASEMAPS[basemap], dark = st.dark;

  /* Factor applied to each sector: 0 when off, the transport scaling on
     transport (and on road dust when it is set to follow transport). */
  const fac = useMemo(() => SECTORS.map(s =>
    !on[s.k] ? 0 : s.k === 'TRN' || (s.k === 'WB' && dustFollows) ? trnPct / 100 : 1
  ), [on, trnPct, dustFollows]);

  useEffect(() => { loadIndex().then(setIndex).catch(e => setErr(String(e.message || e))); }, []);
  useEffect(() => {
    if (!ds) return;
    let alive = true;
    setErr(null);
    loadGrid(ds).then(g => alive && setGrid({ id: ds.id, data: g })).catch(e => alive && setErr(String(e.message || e)));
    return () => { alive = false; };
  }, [ds]);
  useEffect(() => {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ ds: dsId, basemap, borders, outline, smooth, lines, roads, names, hotOn, placesOn, kinds, opacity })); } catch { /* storage blocked */ }
  }, [dsId, basemap, borders, outline, smooth, lines, roads, names, hotOn, placesOn, kinds, opacity]);

  /* ── map ───────────────────────────────────────────────────────────── */
  const r = useSafarMap(el, [[6.5, 68.0], [37.2, 97.5]], ll => { const d = dsRef.current; return d ? cellIndex(d, ll.lat, ll.lng) : null; }, {
    hover: setHover,
    click: i => setSel(i == null ? null : { type: 'cell', i }),
    view: (b, z) => { setViewBox(b); setZoom(z); }
  });
  useBaseLayers(r, { basemap, borders: borders && !st.official, roads, names });

  /* ── a new dataset: frame it, drop the old selection. Between India and
     Delhi the jump is instant: a long fly leaves tiles of the old zoom
     showing as a seam in the basemap. ──────────────────────────────── */
  const lastRegion = useRef<string | null>(null);
  useEffect(() => {
    if (!r || !ds) return;
    setSel(null);
    setHover(null);
    if (lastRegion.current === ds.region) r.map.flyToBounds(gridBounds(ds), { padding: [12, 12], duration: 0.6 });
    else r.map.fitBounds(gridBounds(ds), { padding: [12, 12], animate: false });
    lastRegion.current = ds.region;
  }, [r, ds]);

  /* ── the field on the map: enabled sectors × factor, per cell or km² ─ */
  const field = useMemo(() => {
    if (!ds || !data) return null;
    const n = ds.cols * ds.rows, f = new Float32Array(n);
    for (let s = 0; s < 6; s++) {
      const k = fac[s];
      if (!k) continue;
      for (let i = 0, o = s * n; i < n; i++) f[i] += k * data[o + i];
    }
    if (unit === 'km2') {
      for (let r = 0; r < ds.rows; r++) {
        const a = cellArea(ds, r);
        for (let i = r * ds.cols, e = i + ds.cols; i < e; i++) f[i] /= a;
      }
    }
    return f;
  }, [ds, data, fac, unit]);

  const scale = useMemo(() => {
    if (!field) return null;
    return makeScale(colorBy === 'load' ? mode : 'log', percentile(field, 0.998), mode === 'quantile' && colorBy === 'load' ? field : undefined);
  }, [field, mode, colorBy]);

  const paint: GridPaint | null = useMemo(() => {
    if (!ds || !data || !field || !scale) return null;
    const { rgba, t } = cellColors(ds, field, scale, colorBy, data, fac, SECTOR_RGB, [0]);
    return { ds, rgba, t: colorBy === 'load' ? t : null, lut: LUT, smooth, lines, dark };
  }, [ds, data, field, scale, colorBy, fac, smooth, lines, dark]);
  useGrid(r, paint, gridOn, opacity);

  /* ── the dataset's outline: the shape of its footprint, from its cells ─ */
  const mask = useMemo(() => (ds && data ? footprint(ds, data) : null), [ds, data]);
  useEffect(() => {
    if (!r || !ds || !mask || !outline) return;
    const layer = outlineLayer(ds, mask, 'safarOutline', dark).addTo(r.map);
    return () => { layer.remove(); };
  }, [r, ds, mask, outline, dark]);
  const pinned = sel?.type === 'cell' ? sel.i : sel?.type === 'place' && ds ? cellIndex(ds, sel.p.lat, sel.p.lng) : null;
  const zoneSel = sel?.type === 'zone' ? sel.id : null;
  usePin(r, ds, pinned, dark);

  /* ── hotspots and places ───────────────────────────────────────────── */
  const hot = useMemo(() => (ds && field && mask ? findHotspots(ds, field, mask, 1 - topPct / 100, data, 6) : null), [ds, field, mask, topPct, data]);
  const rk = useMemo(() => (field && mask ? ranker(field, mask) : null), [field, mask]);
  const region = ds ? placesRegion(ds.region) : null;
  const [places, setPlaces] = useState<Place[] | null>(null);
  useEffect(() => {
    setPlaces(null);
    if (!region) return;
    let alive = true;
    loadPlaces(region).then(p => alive && setPlaces(p)).catch(() => {});
    return () => { alive = false; };
  }, [region]);
  const fieldRef = useRef(field);
  fieldRef.current = field;
  const hotRef = useRef(hot);
  hotRef.current = hot;
  const placeTip = (p: Place) => {
    const d = dsRef.current, f = fieldRef.current, h = hotRef.current;
    const i = d ? cellIndex(d, p.lat, p.lng) : null;
    const z = i != null && h ? h.zoneOf[i] : 0;
    const esc = (x: string) => x.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    return `<b>${esc(p.name || KIND_BY[p.kind].one)}</b><br>${KIND_BY[p.kind].one}<br>Cell: ${fmtVal(i != null && f ? f[i] : 0, unit)} per year${z ? `<br><span class="gis-tip-alert">Inside hotspot ${z}</span>` : ''}`;
  };
  useHotspotLayer(r, ds, hot, hotOn, zoneSel, id => flyToZone(id));
  /* a selected hotspot: only the places inside it */
  const placeOnly = useMemo(() => (ds && hot && zoneSel != null ? (p: Place) => { const i = cellIndex(ds, p.lat, p.lng); return i != null && hot.zoneOf[i] === zoneSel; } : null), [ds, hot, zoneSel]);
  const insideCount = useMemo(() => (placeOnly && places ? places.filter(p => kinds[p.kind] && placeOnly(p)).length : 0), [placeOnly, places, kinds]);
  const placeFocus = useMemo(() => (ds && hot ? (p: Place) => { const i = cellIndex(ds, p.lat, p.lng); return i != null && hot.dist[i] <= 500; } : null), [ds, hot]);
  const placeAlert = useMemo(() => (ds && field && rk ? (p: Place) => { const i = cellIndex(ds, p.lat, p.lng); if (i == null) return false; return rk.severity(field[i]).k === 'severe'; } : null), [ds, field, rk]);
  usePlacesLayer(r, places, kinds, placesOn, placeTip, p => setSel({ type: 'place', p }), placeFocus, placeAlert, sel?.type === 'place' ? sel.p.i : null, placeOnly);
  /* distances from the selected hotspot alone, or from the nearest of all */
  const zoneDist = useMemo(() => (ds && hot && zoneSel != null ? distanceFrom(ds, i => hot.zoneOf[i] === zoneSel) : null), [ds, hot, zoneSel]);
  const distNow = zoneDist ?? hot?.dist ?? null;
  const proximity = useMemo(() => {
    if (!ds || !distNow || !places) return null;
    const rows = PLACE_KINDS.filter(k => kinds[k.k]).map(k => ({ k, counts: BANDS.map(() => 0) }));
    const by = new Map(rows.map(x => [x.k.k as string, x]));
    for (const p of places) { const row = by.get(p.kind); const i = row ? cellIndex(ds, p.lat, p.lng) : null; if (row && i != null) row.counts[bandOf(distNow[i])]++; }
    return rows;
  }, [ds, distNow, places, kinds]);
  const atRisk = useMemo(() => (places && placeAlert ? places.filter(p => kinds[p.kind] && KIND_BY[p.kind].sensitive && placeAlert(p)) : []), [places, placeAlert, kinds]);

  /* ── totals over the area (map view or whole grid) ─────────────────── */
  const stats = useMemo(() => {
    if (!ds || !data || !field) return null;
    let c0 = 0, c1 = ds.cols - 1, r0 = 0, r1 = ds.rows - 1;
    if (area === 'view' && viewBox) {
      c0 = Math.max(c0, Math.ceil((viewBox.getWest() - ds.lon0) / ds.dlon));
      c1 = Math.min(c1, Math.floor((viewBox.getEast() - ds.lon0) / ds.dlon));
      r0 = Math.max(r0, Math.ceil((viewBox.getSouth() - ds.lat0) / ds.dlat));
      r1 = Math.min(r1, Math.floor((viewBox.getNorth() - ds.lat0) / ds.dlat));
    }
    const n = ds.cols * ds.rows;
    const raw = [0, 0, 0, 0, 0, 0];
    const top: { i: number; v: number }[] = [];
    let cells = 0;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * ds.cols + c;
        cells++;
        for (let s = 0; s < 6; s++) raw[s] += data[s * n + i];
        const v = field[i];
        if (v > 0 && (top.length < 8 || v > top[top.length - 1].v)) {
          top.push({ i, v });
          top.sort((a, b) => b.v - a.v);
          if (top.length > 8) top.pop();
        }
      }
    }
    const scaled = raw.map((v, s) => v * fac[s]);
    const total = scaled.reduce((a, b) => a + b, 0);
    return { cells, raw, scaled, total, top };
  }, [ds, data, field, fac, area, viewBox]);

  /* ── a single cell: hovered or pinned ──────────────────────────────── */
  const cellInfo = (i: number | null) => {
    if (!ds || !data || i == null) return null;
    const n = ds.cols * ds.rows, r = Math.floor(i / ds.cols), c = i % ds.cols;
    const vals = SECTORS.map((_, s) => data[s * n + i] * fac[s]);
    const total = vals.reduce((a, b) => a + b, 0);
    const best = vals.indexOf(Math.max(...vals));
    return { r, c, lat: ds.lat0 + r * ds.dlat, lng: ds.lon0 + c * ds.dlon, area: cellArea(ds, r), vals, total, best };
  };
  const hov = cellInfo(hover);


  const setAll = (keys: SectorKey[]) => setOn({ TRN: false, WB: false, IND: false, TPP: false, RES: false, OTH: false, ...Object.fromEntries(keys.map(k => [k, true])) });
  const resetScenario = () => { setTrnPct(100); setDustFollows(false); setOn(ALL_ON); };
  const enabled = SECTORS.filter(s => on[s.k]).length;
  const unitLabel = unit === 'km2' ? 't/km² per year' : 't per cell per year';
  const loading = !err && (!ds || !data);

  const flyToZone = (id: number) => {
    const z = hot?.zones.find(x => x.id === id);
    if (!r || !z || !ds) return;
    setSel({ type: 'zone', id });
    let b = cellBounds(ds, z.cells[0]);
    for (const i of z.cells) b = b.extend(cellBounds(ds, i));
    /* keep the zone clear of the Inspector panel, which overlays the map's right side */
    const side = r.map.getSize().x > 760 ? 400 : 24;
    r.map.flyToBounds(b.pad(0.15), { duration: 0.7, maxZoom: 15, paddingTopLeft: [24, 24], paddingBottomRight: [side, 24] });
  };
  const fieldSum = field ? field.reduce((a, b) => a + b, 0) : 0;
  useMapTools(r, () => (ds ? gridBounds(ds) : null), mapPanel);
  const finding = !hot || !hot.zones.length || !ds ? ''
    : `The ${hot.zones.length} hotspot zone${hot.zones.length === 1 ? '' : 's'} (the top ${topPct}% of cells) hold ${fmtPct(hot.zones.reduce((a, z) => a + z.total, 0) / (fieldSum || 1))} of the ${ds.pollutant} shown; zone 1 is mostly ${SECTORS[hot.zones[0].best].label.toLowerCase()}.`;

  const flyToPlace = (p: Place) => { setSel({ type: 'place', p }); r?.map.flyTo([p.lat, p.lng], Math.max(r.map.getZoom(), 15), { duration: 0.7 }); };
  const threshold = hot && (
    <div className="thr">
      <label className="thr-head" htmlFor="thr-range-18"><span>Hotspot: cells in the top</span><b>{topPct}%</b></label>
      <Range id="thr-range-18" min={TOP_MIN} max={TOP_MAX} step={TOP_STEP} value={topPct} set={setTopPct} color="#c8231b" />
      <div className="thr-scale meta"><span>{TOP_MIN}%, fewer</span><span>{TOP_MAX}%, more</span></div>
      <div className="meta">At or above {fmtVal(hot.threshold, unit)} a year · {hot.zones.length} zone{hot.zones.length === 1 ? '' : 's'}{hot.zones.length >= MAX_ZONES ? ` (the ${MAX_ZONES} largest)` : ''}</div>
    </div>
  );

  return (
    <div className="sl-page">
    <div className="sl">
      <div className="sl-main">
        <section ref={mapPanel} className="blueprint panel sl-map-panel" aria-label="Emission map">
          <header className="sl-head">
            <div className="sl-title">
              <h2>{ds ? `${dsLabel(ds)} emission, ${index?.year}` : 'SAFAR inventory'}</h2>
              <p className="sl-finding pretty">
                {err ? 'Could not load the SAFAR grids: ' + err
                  : loading ? 'Loading the grid…'
                  : finding || `${unitLabel} · ${enabled} of 6 sectors`}
              </p>
              {atRisk.length > 0 && (
                <button type="button" className="sl-alert" onClick={() => document.getElementById('proximity18')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                  <Icon name="alert" size={16} />
                  <span><b>{atRisk.length} sensitive place{atRisk.length === 1 ? '' : 's'}</b> stand in severe {ds?.pollutant} emission cells (top 1%): {PLACE_KINDS.filter(k => k.sensitive).map(k => { const c = atRisk.filter(p => p.kind === k.k).length; return c ? `${c} ${k.label.toLowerCase().split(' ')[0]}` : ''; }).filter(Boolean).join(', ')}.</span>
                </button>
              )}
            </div>
            <div className="sl-status">
              <span>{unitLabel} · {enabled} of 6 sectors{trnPct !== 100 && on.TRN ? ` · transport ×${(trnPct / 100).toFixed(2)}` : ''}</span>
            </div>
          </header>
          <div className={'sl-map-wrap' + (sel ? ' has-insp' : '')}>
            <div ref={el} className="sl-map safar-map" role="region" aria-label="SAFAR emission grid map" />
            <div className="sl-legend">
              {colorBy === 'load' && scale && (
                <div className="safar-ramp">
                  <div className="sl-legend-t">{ds?.pollutant}, {unitLabel}{mode === 'quantile' ? ', quantiles' : mode === 'log' ? ', log scale' : ''}</div>
                  <i className="safar-ramp-bar" style={{ background: `linear-gradient(90deg, ${[0, 0.2, 0.4, 0.6, 0.8, 1].map(t => rampHex(t)).join(',')})` }} />
                  <div className="safar-ramp-ticks">
                    {[0, 1 / 3, 2 / 3, 1].map(t => <div key={t}>{(t === 1 ? '≥ ' : '') + fmtVal(scale.valueAt(t), unit)}</div>)}
                  </div>
                </div>
              )}
              {colorBy === 'dominant' && (
                <div className="sl-legend-keys">
                  {SECTORS.filter(s => on[s.k]).map(s => <span key={s.k}><i className="lg-dot" style={{ background: s.color }} />{s.label}</span>)}
                </div>
              )}
              {colorBy === 'share' && (
                <div className="safar-ramp">
                  <div className="sl-legend-t">Transport share of each cell</div>
                  <i className="safar-ramp-bar" style={{ background: shareGradient }} />
                  <div className="safar-ramp-ticks"><div>0%</div><div>50%</div><div>100%</div></div>
                </div>
              )}
              <div className="sl-legend-keys">
                {hotOn && hot && hot.zones.length > 0 && <span><i className="sl-key-hot" />Hotspot</span>}
                {placesOn && places && PLACE_KINDS.filter(k => kinds[k.k]).map(k => <span key={k.k}><span className="pl-key" style={{ color: k.color }}><Icon name={k.icon} size={11} stroke={2.25} /></span>{k.one}</span>)}
                {placesOn && places && <span><span className="pl-key alert" />Severe emission at the place</span>}
                {placesOn && places && <span><span className="pl-key clu" />Count of places close together, click to zoom</span>}
                {placesOn && places && (placeOnly
                  ? <span className="meta">{insideCount ? `Only the ${insideCount} place${insideCount === 1 ? '' : 's'} inside hotspot ${zoneSel}` : `No places inside hotspot ${zoneSel}`}</span>
                  : zoom < ALL_PLACES_ZOOM && <span className="meta">Zoomed out: places near hotspots only</span>)}
              </div>
            </div>
            {sel && ds && field && data && (
              <Inspector
                key={sel.type + (sel.type === 'zone' ? sel.id : sel.type === 'place' ? sel.p.i : sel.i)}
                ds={ds} sel={sel} onClose={() => setSel(null)} onZone={flyToZone} onPlace={flyToPlace}
                pollutant={ds.pollutant} field={field} fmtField={v => fmtVal(v, unit) + ' a year'} fieldTotal={fieldSum}
                parts={i => SECTORS.map((sc, k) => ({ label: sc.label, color: sc.color, v: data[k * ds.cols * ds.rows + i] * fac[k] }))}
                fmtPart={v => fmtMass(v) + '/yr'} hot={hot} rk={rk} places={places} kinds={kinds} bufferM={500}
              />
            )}
            {hov && ds && (
              <div className="safar-hover" aria-live="polite">
                <div className="meta">{hov.lat.toFixed(3)}° N, {hov.lng.toFixed(3)}° E{hot?.zoneOf[hover!] ? ` · hotspot ${hot.zoneOf[hover!]}` : ''}</div>
                <div className="gis-hover-v">{fmtVal(unit === 'km2' ? hov.total / hov.area : hov.total, unit)}</div>
                <div className="meta" style={{ marginBottom: 4 }}>{ds.pollutant} per year, {enabled === 6 ? 'all sectors' : `${enabled} sectors`}</div>
                {hov.total > 0 && SECTORS.map((s, k) => ({ s, v: hov.vals[k] })).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 3).map(x => (
                  <div key={x.s.k} className="safar-hover-row"><i style={{ background: x.s.color }} />{x.s.label}<b>{fmtPct(x.v / hov.total)}</b></div>
                ))}
              </div>
            )}
          </div>
        </section>

      </div>

      <ControlSidebar
        storeKey="safar-controls"
        title="Controls"
        subtitle="Dataset, map layers and sectors"
        sections={[
          { id: 'data', icon: 'data', title: 'Dataset', open: true, summary: ds ? dsLabel(ds) : 'Loading…', body: <>
          <label className="gis-field">
            <span className="eyebrow">SAFAR dataset</span>
            <select className="field-select" value={dsId} onChange={e => setDsId(e.target.value)} disabled={!index}>
              {(index?.datasets ?? []).map(d => <option key={d.id} value={d.id}>{dsLabel(d)}</option>)}
              {!index && <option value={dsId}>Loading…</option>}
            </select>
          </label>
          {ds && (
            <div className="meta pretty">
              {ds.cols} × {ds.rows} cells of {ds.dlon}° (about {ds.res}), {ds.domain ?? (ds.region === 'India' ? 'national domain' : '70 × 65 km around Delhi')}.
              Base year {index?.year}, tonnes per cell per year. Source: <code className="safar-code">{ds.source.split('/').pop()}</code>
            </div>
          )}

          </> },
          { id: 'layers', icon: 'layers', title: 'Map layers', open: true,
            summary: `${[gridOn, hotOn, placesOn, outline, roads, names].filter(Boolean).length} on · ${BASEMAPS[basemap].label}`, body: <>
          <div className="lyr-list">
            <LayerRow on={gridOn} set={setGridOn} name={`Emission grid, ${ds?.res ?? ''}`}>
              <Opacity value={opacity} set={setOpacity} label="Opacity" />
              <div className="lyr-line"><span>Cells</span><Seg value={smooth ? 'smooth' : 'sharp'} set={v => setSmooth(v === 'smooth')} label="Cell drawing" items={[['sharp', 'Sharp'], ['smooth', 'Smooth']]} /></div>
              <label className="lyr-check"><input type="checkbox" checked={lines} onChange={e => setLines(e.target.checked)} />Cell edges when zoomed in</label>
            </LayerRow>
            <LayerRow on={hotOn} set={setHotOn} name="Hotspots" swatch={<i className="sl-key-hot" />}>{threshold}</LayerRow>
            <LayerRow on={placesOn} set={setPlacesOn} name="Gathering and sensitive places" note={places ? places.length.toLocaleString('en-IN') : region ? '' : 'Delhi, Mumbai'} disabled={!region}>
              <div className="lyr-kinds">
                {PLACE_KINDS.map(k => (
                  <label key={k.k} className="lyr-check">
                    <input type="checkbox" checked={!!kinds[k.k]} onChange={e => setKinds(x => ({ ...x, [k.k]: e.target.checked }))} />
                    <Icon name={k.icon} size={14} style={{ color: k.color }} />{k.label}
                  </label>
                ))}
              </div>
            </LayerRow>
            <LayerRow on={outline} set={setOutline} name="Dataset outline" swatch={<i className="live-key-outline" />} />
            <LayerRow on={roads} set={setRoads} name="Roads above the grid" />
            <LayerRow on={names} set={setNames} name="Place names above the grid" />
            {!st.official && <LayerRow on={borders} set={setBorders} name="Official boundaries (Bhuvan)" note="national zoom" />}
          </div>
          <label className="gis-field">
            <span className="eyebrow">Base map</span>
            <select className="field-select" value={basemap} onChange={e => setBasemap(e.target.value as BasemapId)}>
              {(Object.keys(BASEMAPS) as BasemapId[]).map(k => <option key={k} value={k}>{BASEMAPS[k].label}</option>)}
            </select>
          </label>

          </> },
          { id: 'sectors', icon: 'sum', title: 'Sectors in the sum', open: true,
            summary: stats ? `${fmtMass(stats.total)} ${ds?.pollutant ?? ''} a year, ${enabled} of 6 sectors` : '–', body: <>
          <Seg value={area} set={setArea} label="Area the totals cover" items={[['view', 'In view'], ['all', 'Whole grid']]} />
          {stats && stats.total > 0 && (
            <div className="safar-stack" role="img" aria-label={'Sector split: ' + SECTORS.map((s, k) => `${s.label} ${fmtPct(stats.scaled[k] / stats.total)}`).join(', ')}>
              {SECTORS.map((s, k) => stats.scaled[k] > 0 && <span key={s.k} style={{ flexGrow: stats.scaled[k], background: s.color }} title={`${s.label} ${fmtPct(stats.scaled[k] / stats.total)}`} />)}
            </div>
          )}
          <div className="safar-sectors">
            {SECTORS.map((s, k) => (
              <div key={s.k} className={'safar-sector' + (on[s.k] ? '' : ' off')} title={s.note}>
                <Check on={on[s.k]} set={v => setOn(o => ({ ...o, [s.k]: v }))}>
                  <i className="safar-swatch" style={{ background: s.color }} />{s.label}
                  {fac[k] !== 1 && fac[k] !== 0 && <span className="gis-tag">×{fac[k].toFixed(2)}</span>}
                </Check>
                <span className="safar-sector-v">
                  {stats ? fmtMass(on[s.k] ? stats.scaled[k] : stats.raw[k]) : '–'}
                  <small>{stats && on[s.k] && stats.total > 0 ? fmtPct(stats.scaled[k] / stats.total) : on[s.k] ? '' : 'off'}</small>
                </span>
              </div>
            ))}
          </div>
          <div className="safar-total">
            <span>Total, {enabled === 6 ? 'all sectors' : `${enabled} sectors`}</span>
            <b>{stats ? fmtMass(stats.total) : '–'}<small> {ds?.pollutant}/yr</small></b>
          </div>
          <div className="seg-row">
            <button type="button" className="tab tab-xs" onClick={() => setOn(ALL_ON)}>All on</button>
            <button type="button" className="tab tab-xs" onClick={() => setAll(['TRN'])}>Transport only</button>
            <button type="button" className="tab tab-xs" onClick={() => setAll(['TRN', 'WB'])}>Traffic-linked</button>
            <button type="button" className="tab tab-xs" onClick={() => setAll(['WB', 'IND', 'TPP', 'RES', 'OTH'])}>All but transport</button>
          </div>

          </> },
          { id: 'scenario', icon: 'sliders', title: 'Transport scenario',
            summary: `${trnPct}% of 2018${dustFollows ? ', road dust follows' : ''}`, body: <>
          <div className="gis-row">
            <div className="gis-row-head"><span>Transport emission</span><b>{trnPct}% of 2018</b></div>
            <Slider value={trnPct} min={0} max={300} step={5} onChange={setTrnPct} label="Transport emission, percent of 2018" />
          </div>
          <Check on={dustFollows} set={setDustFollows}>Road dust follows transport</Check>
          {(trnPct !== 100 || dustFollows) && <button type="button" className="crumb-link" style={{ alignSelf: 'flex-start' }} onClick={resetScenario}>Reset</button>}
          <p className="meta pretty" style={{ margin: 0 }}>Road dust is raised by moving vehicles, so it can be scaled with vehicle-km. Every other sector stays at its SAFAR 2018 value.</p>

          </> },
          { id: 'colour', icon: 'palette', title: 'Colour and units',
            summary: `${colorBy === 'load' ? 'Emission' : colorBy === 'dominant' ? 'Main source' : 'Transport share'} · ${unit === 'km2' ? 'per km²' : 'per cell'}`, body: <>
          <div className="gis-field"><span className="eyebrow">Colour cells by</span>
            <Seg value={colorBy} set={setColorBy} label="Colour cells by" items={[['load', 'Emission'], ['dominant', 'Main source'], ['share', 'Transport share']]} disabled={k => k === 'share' && !on.TRN} /></div>
          {colorBy === 'load' && <div className="gis-field"><span className="eyebrow">Colour scale</span>
            <Seg value={mode} set={setMode} label="Colour scale" items={[['log', 'Log'], ['quantile', 'Quantile'], ['linear', 'Linear']]} /></div>}
          <div className="gis-field"><span className="eyebrow">Unit</span>
            <Seg value={unit} set={setUnit} label="Unit" items={[['cell', 'Per cell'], ['km2', 'Per km²']]} /></div>
          <p className="meta pretty" style={{ margin: 0 }}>Per km² puts the 10 km and 400 m grids on one footing; per cell is the inventory as supplied.</p>

          </> }
        ]}
      />
    </div>

      <div className="sl-lower">
        <section className="blueprint panel sl-wide">
          <div className="panel-head">
            <h4>Hotspots</h4>
            <span className="meta">{hot ? `${hot.zones.length} zone${hot.zones.length === 1 ? '' : 's'}, cells ≥ ${fmtVal(hot.threshold, unit)} a year, largest first` : ''}</span>
          </div>
          <div className="hot-scroll">
              {hot && hot.zones.length ? (
                <table className="hot-table">
                  <thead><tr><th>Zone</th><th>Main source</th><th className="r">Cells</th><th className="r">Area</th><th className="r">{ds?.pollutant} per year</th><th className="r">Share</th></tr></thead>
                  <tbody>
                    {hot.zones.map(z => {
                      const km2 = z.cells.reduce((acc, i) => acc + cellArea(ds!, Math.floor(i / ds!.cols)), 0);
                      return (
                        <tr key={z.id} className={zoneSel === z.id ? 'on' : ''} onClick={() => flyToZone(z.id)}>
                          <td><button type="button" className="hot-name" onClick={e => { e.stopPropagation(); flyToZone(z.id); }}>
                            <span className="hot-n">{z.id}</span><span className="hot-txt">{z.lat.toFixed(3)}° N, {z.lng.toFixed(3)}° E</span>
                          </button></td>
                          <td><i className="safar-swatch" style={{ background: SECTORS[z.best].color }} />{SECTORS[z.best].label}</td>
                          <td className="r">{z.cells.length}</td>
                          <td className="r">{km2 < 1 ? Math.round(km2 * 100) + ' ha' : km2.toFixed(km2 < 100 ? 1 : 0) + ' km²'}</td>
                          <td className="r">{fmtVal(z.total, unit)}</td>
                          <td className="r">{fmtPct(z.total / (fieldSum || 1))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : <p className="meta" style={{ margin: 0 }}>{loading ? 'Loading…' : 'No hotspot zones at this threshold.'}</p>}
          </div>
          <div className="hot-foot">
            {threshold}
            <p className="meta pretty">A hotspot is a group of touching cells in the top share of the emission shown, ranked by what it holds. Large single-cell zones are usually power plants or industrial stacks. Click a row or a number on the map for its details.</p>
          </div>
        </section>

        <section className="blueprint panel sl-wide" id="proximity18">
          <div className="panel-head"><h4>{zoneSel != null ? `How close places are to hotspot ${zoneSel}` : 'How close places are to hotspots'}</h4><span className="meta">share within 500 m</span></div>
          {places && (
            <div className="prox-scope">
              {zoneSel != null
                ? <><span className="hot-n">{zoneSel}</span><span>Distances to hotspot {zoneSel} only.</span><button type="button" className="crumb-link" onClick={() => setSel(null)}>All hotspots</button></>
                : <span>Distances to the nearest of all {hot?.zones.length ?? 0} hotspots. Select a hotspot to see its own.</span>}
            </div>
          )}
          {!places ? <p className="meta pretty" style={{ margin: 0 }}>Places are mapped for Delhi NCR and Mumbai.</p>
            : proximity && proximity.length ? (
              <div className="prox-grid">
                <div className="prox-col">
                  <p className="meta" style={{ margin: 0 }}>Every mapped place of each kind, split by distance; the figure is the share within 500 m.</p>
                  <BandRows labels={BANDS.map(b => b.label)} rows={proximity.map(x => ({
                    key: x.k.k, counts: x.counts, label: <><Icon name={x.k.icon} size={14} style={{ color: x.k.color }} />{x.k.label}</>
                  }))} />
                </div>
                <div className="prox-col">
                  <table className="expo-kinds">
                    <thead><tr><th>Kind</th><th className="r">Inside</th><th className="r">Within 500 m</th><th className="r">Within 1 km</th><th className="r">Mapped</th></tr></thead>
                    <tbody>
                      {proximity.map(x => {
                        const all = x.counts.reduce((a, b) => a + b, 0), sum = (n: number) => x.counts.slice(0, n).reduce((a, b) => a + b, 0);
                        return <tr key={x.k.k}><td><Icon name={x.k.icon} size={14} style={{ color: x.k.color, marginRight: 6 }} />{x.k.label}</td><td className="r">{sum(1)}</td><td className="r">{sum(3)}</td><td className="r">{sum(4)}</td><td className="r meta">{all.toLocaleString('en-IN')}</td></tr>;
                      })}
                    </tbody>
                  </table>
                  <p className="meta pretty" style={{ margin: 0 }}>Click a hotspot, a place or a cell on the map for its details: emission, area, sources and the places around it. Measures for each kind of place are in the place&apos;s details.</p>
                </div>
              </div>
            ) : <p className="meta" style={{ margin: 0 }}>Switch on a kind of place in Map layers.</p>}
        </section>

        {ds?.compare ? (
          <section className="blueprint panel">
            <div className="panel-head"><h4>Same area, two inventories</h4><span className="meta">{ds.pollutant}, t/yr</span></div>
            <table className="safar-table">
              <thead><tr><th>Sector</th><th className="r">400 m grid</th><th className="r">10 km grid</th></tr></thead>
              <tbody>
                {SECTORS.map(s => (
                  <tr key={s.k}><td><i className="safar-swatch" style={{ background: s.color }} />{s.label}</td><td className="r">{fmtMass(ds.totals[s.k])}</td><td className="r">{fmtMass(ds.compare!.totals[s.k])}</td></tr>
                ))}
                <tr className="safar-table-total"><td>Total</td>
                  <td className="r">{fmtMass(Object.values(ds.totals).reduce((a, b) => a + b, 0))}</td>
                  <td className="r">{fmtMass(Object.values(ds.compare.totals).reduce((a, b) => a + b, 0))}</td></tr>
              </tbody>
            </table>
            <p className="meta pretty" style={{ margin: 0 }}>
              The 10 km column adds up the {ds.compare.cells} national cells whose centres fall inside the 400 m domain. The two were built separately,
              so the sector split differs, most of all for industry. Use the 400 m grid inside Delhi NCR and the 10 km grid elsewhere.
            </p>
          </section>
        ) : (
          <section className="blueprint panel">
            <div className="panel-head"><h4>Sector totals, {ds && ds.region !== 'India' ? ds.region : 'all India'}</h4><span className="meta">{ds?.pollutant}, t/yr</span></div>
            {ds && (
              <table className="safar-table">
                <tbody>
                  {SECTORS.map(s => {
                    const t = Object.values(ds.totals).reduce((a, b) => a + b, 0);
                    return <tr key={s.k}><td><i className="safar-swatch" style={{ background: s.color }} />{s.label}</td><td className="r">{fmtMass(ds.totals[s.k])}</td><td className="r meta">{fmtPct(ds.totals[s.k] / t)}</td></tr>;
                  })}
                </tbody>
              </table>
            )}
            <p className="meta pretty" style={{ margin: 0 }}>As supplied, before any sector is switched off or scaled.</p>
          </section>
        )}

        <section className="blueprint panel">
          <div className="panel-head"><h4>Toward a near-live estimate</h4><a className="gis-tag" style={{ marginLeft: 0 }} href="#/safarlive">Open SAFAR + TomTom</a></div>
          <ol className="safar-steps pretty">
            <li><b>Hold the rest constant.</b> Industry, power plants, residential and other sectors stay at their SAFAR {index?.year ?? 2018} values, as on this map.</li>
            <li><b>Feed transport live.</b> TomTom traffic is turned into transport emission and filed on these same cells, replacing the {index?.year ?? 2018} transport layer.</li>
            <li><b>Near-live total.</b> The sum gives a current PM2.5 and PM10 emission map, with each cell&apos;s main source and its hotspots.</li>
            <li><b>Hour by hour.</b> Recorded hours build a time series per cell: the busiest and quietest hours, and later a short-range outlook.</li>
          </ol>
          <p className="meta pretty" style={{ margin: 0 }}>These are emissions, not concentrations. Getting to air quality also needs a dispersion and chemistry step driven by weather.</p>
        </section>
      </div>
    </div>
  );
}
