/* The inspector: what the map selection means, opened beside the map.

   A hotspot: its emission and share, the ground it covers and the ground
   within the chosen distance of it, its sources, its day hour by hour, the
   places in and around it, and its recorded history.
   A place: its cell's emission level against the whole grid, the worst hour
   of the day, the hotspots near it, its cell's sources, the recorded history
   of its cell (typical day, day by day, weekday, month) and what can be done.
   A cell: its sources and its day.

   Only transport changes from hour to hour in this inventory (TomTom); the
   other sectors are SAFAR 2018 annual averages, so the patterns are
   transport's patterns, and say so. */
import { useEffect, useMemo, useState } from 'react';
import { cellArea, cellIndex, fmtPct, type Dataset } from './safar';
import { SEVERITY, distToZone, ranker, type Hotspots, type Zone } from './hotspots';
import { KIND_BY, PLACE_KINDS, type Place } from './places';
import { cellHistory, patterns, type Patterns } from './history';
import { HourBars, StackBar, TrendLine, type HourDatum } from './charts';
import { Icon } from './icons';

export type Selection = { type: 'zone'; id: number } | { type: 'place'; p: Place } | { type: 'cell'; i: number };

export interface InspectorProps {
  ds: Dataset;
  sel: Selection;
  onClose: () => void;
  onZone: (id: number) => void;
  onPlace: (p: Place) => void;
  pollutant: string;
  field: Float32Array;                       /* the mapped value per cell */
  fmtField: (v: number) => string;
  fieldTotal: number;
  parts: (i: number) => { label: string; color: string; v: number }[];  /* per cell, per source */
  fmtPart: (v: number) => string;
  hot: Hotspots | null;
  rk: ReturnType<typeof ranker> | null;
  places: Place[] | null;
  kinds: Record<string, boolean>;
  bufferM: number;
  /* the shown day, hour by hour, summed over cells (live page only) */
  profile?: ((cells: number[]) => HourDatum[]) | null;
  fmtProfile?: (v: number) => string;
  hour?: number;
  dayLabel?: string;
  /* recorded history in this browser (live page only) */
  historyFor?: string | null;
  fmtTransport?: (gPerHr: number) => string;
}

const fmtDist = (m: number) => m <= 0 ? 'inside' : m < 1000 ? `${Math.round(m / 50) * 50} m` : `${(m / 1000).toFixed(1)} km`;
const fmtArea = (km2: number) => km2 < 1 ? `${Math.round(km2 * 100)} ha` : `${km2.toFixed(km2 < 10 ? 1 : 0)} km²`;
const hh = (h: number) => String(h).padStart(2, '0') + ':00';
const MONTH = (m: string) => new Date(m + '-01T00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
const DAY = (d: string) => new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
/* where a value sits among the grid's emitting cells, in words */
const rankWords = (q: number) => q >= 0.999 ? 'the highest on the grid' : `higher than ${Math.floor(q * 100)}% of cells`;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function SeverityPill({ k }: { k: (typeof SEVERITY)[number] }) {
  return (
    <span className="sev" style={{ background: k.color + '26', color: k.ink }}>
      <Icon name={k.k === 'moderate' ? 'info' : 'alert'} size={12} />{k.label}
    </span>
  );
}

export default function Inspector(props: InspectorProps) {
  const { ds, sel, hot, rk, places, field, kinds, bufferM } = props;
  const n = ds.cols * ds.rows;
  const zone: Zone | null = sel.type === 'zone' ? hot?.zones.find(z => z.id === sel.id) ?? null : null;
  const cells = useMemo(() => {
    if (sel.type === 'zone') return zone ? zone.cells : [];
    if (sel.type === 'place') { const i = cellIndex(ds, sel.p.lat, sel.p.lng); return i == null ? [] : [i]; }
    return [sel.i];
  }, [sel, zone, ds]);
  const cellsKey = cells.join(',');

  /* recorded history for these cells */
  const [hist, setHist] = useState<{ key: string; p: Patterns } | null>(null);
  const [histBusy, setHistBusy] = useState(false);
  useEffect(() => {
    if (!props.historyFor || !cells.length) return;
    let alive = true;
    setHistBusy(true);
    cellHistory(props.historyFor, cells).then(r => { if (alive) { setHist({ key: cellsKey, p: patterns(r) }); setHistBusy(false); } })
      .catch(() => alive && setHistBusy(false));
    return () => { alive = false; };
  }, [props.historyFor, cellsKey]);
  const pat = hist && hist.key === cellsKey ? hist.p : null;

  if (!cells.length) return null;
  const sumOf = (arr: number[]) => arr.reduce((a, b) => a + b, 0);
  const value = sumOf(cells.map(i => field[i]));
  const partsSum = (() => {
    const acc = new Map<string, { label: string; color: string; v: number }>();
    for (const i of cells) for (const p of props.parts(i)) { const a = acc.get(p.label); if (a) a.v += p.v; else acc.set(p.label, { ...p }); }
    return [...acc.values()];
  })();
  const area = sumOf(cells.map(i => cellArea(ds, Math.floor(i / ds.cols))));
  const profile = props.profile ? props.profile(cells) : null;
  const worst = profile ? profile.filter(d => d.v != null && d.k !== 'later').reduce((a, d) => ((d.v ?? -1) > (a.v ?? -1) ? d : a), profile[0]) : null;
  const best = profile ? profile.filter(d => d.v != null && d.k !== 'later').reduce((a, d) => ((d.v ?? Infinity) < (a.v ?? Infinity) ? d : a), profile[0]) : null;

  /* places in and around a zone */
  const near = (z: Zone) => {
    if (!places || !hot) return [];
    return places.filter(p => kinds[p.kind]).map(p => {
      const i = cellIndex(ds, p.lat, p.lng);
      if (i == null || hot.near[i] !== z.id || hot.dist[i] > bufferM) return null;
      return { p, d: distToZone(ds, z, p.lat, p.lng), inside: hot.zoneOf[i] === z.id };
    }).filter((x): x is { p: Place; d: number; inside: boolean } => !!x).sort((a, b) => a.d - b.d);
  };

  /* ── head ─────────────────────────────────────────────────────────── */
  let head: React.ReactNode, warn: React.ReactNode = null, body: React.ReactNode;
  const sevOne = rk ? rk.severity(sel.type === 'zone' && zone ? zone.peak : field[cells[0]]) : null;

  if (sel.type === 'zone' && zone) {
    const np = near(zone);
    const inside = np.filter(x => x.inside), sens = np.filter(x => KIND_BY[x.p.kind].sensitive);
    const bufArea = hot ? sumOf(Array.from({ length: n }, (_, i) => i).filter(i => hot.near[i] === zone.id && hot.dist[i] <= bufferM).map(i => cellArea(ds, Math.floor(i / ds.cols)))) : area;
    head = (
      <div className="insp-head">
        <span className="hot-n lg">{zone.id}</span>
        <div><h3>Hotspot {zone.id}</h3><p className="meta">{zone.lat.toFixed(3)}° N, {zone.lng.toFixed(3)}° E · {zone.cells.length} cells</p></div>
      </div>
    );
    const sensInside = inside.filter(x => KIND_BY[x.p.kind].sensitive);
    if (sensInside.length) warn = (
      <div className="insp-warn"><Icon name="alert" size={16} /><span><b>{sensInside.length} sensitive place{sensInside.length === 1 ? '' : 's'} inside this hotspot</b>: {sensInside.slice(0, 3).map(x => x.p.name || KIND_BY[x.p.kind].one).join(', ')}{sensInside.length > 3 ? '…' : ''}.</span></div>
    );
    const kindsHere = PLACE_KINDS.filter(k => kinds[k.k]).map(k => ({ k, inside: inside.filter(x => x.p.kind === k.k).length, all: np.filter(x => x.p.kind === k.k).length }));
    body = (
      <>
        <dl className="insp-kpis">
          <div><dt>Emission</dt><dd>{props.fmtField(zone.total)}</dd><small>{fmtPct(zone.total / (props.fieldTotal || 1))} of the map</small></div>
          <div><dt>Hotspot area</dt><dd>{fmtArea(area)}</dd><small>{zone.cells.length} cells</small></div>
          <div><dt>Within {fmtDist(bufferM) === 'inside' ? 'the zone' : fmtDist(bufferM)}</dt><dd>{fmtArea(bufArea)}</dd><small>ground near enough to feel it</small></div>
          <div><dt>Places near</dt><dd>{places ? np.length : '–'}</dd><small>{sens.length} sensitive</small></div>
        </dl>
        {sevOne && <p className="insp-line"><SeverityPill k={sevOne} /> Peak cell {props.fmtField(zone.peak)}, {rk && rankWords(rk.rank(zone.peak))}.</p>}
        <section><h4>Sources</h4><StackBar parts={partsSum} fmt={props.fmtPart} /></section>
        {profile && <section><h4>{props.dayLabel ?? 'The day'}, hour by hour</h4>
          <HourBars data={profile} fmt={props.fmtProfile ?? props.fmtPart} sel={props.hour} />
          {worst && best && <p className="meta">Highest at <b>{hh(worst.h)}</b>, lowest at <b>{hh(best.h)}</b>. Transport moves; the other sectors are 2018 averages.</p>}
        </section>}
        <section>
          <h4>Places within {fmtDist(bufferM) === 'inside' ? 'the zone' : fmtDist(bufferM)}</h4>
          {!places ? <p className="meta">No places file for this region.</p> : np.length === 0 ? <p className="meta">None of the kinds switched on.</p> : (
            <>
              <div className="insp-kinds">
                {kindsHere.filter(x => x.all).map(x => (
                  <span key={x.k.k} title={`${x.k.label}: ${x.inside} inside, ${x.all} within ${fmtDist(bufferM)}`}>
                    <Icon name={x.k.icon} size={14} style={{ color: x.k.color }} /><b>{x.all}</b>{x.k.label.split(' ')[0].toLowerCase()}
                  </span>
                ))}
              </div>
              <ul className="insp-list">
                {np.slice(0, 6).map(x => (
                  <li key={x.p.i}><button type="button" onClick={() => props.onPlace(x.p)}>
                    <Icon name={KIND_BY[x.p.kind].icon} size={14} style={{ color: KIND_BY[x.p.kind].color }} />
                    <span>{x.p.name || KIND_BY[x.p.kind].one}</span><em>{fmtDist(x.d)}</em>
                  </button></li>
                ))}
              </ul>
            </>
          )}
        </section>
      </>
    );
  } else if (sel.type === 'place') {
    const p = sel.p, k = KIND_BY[p.kind], i = cells[0];
    const v = field[i], q = rk ? rk.rank(v) : 0;
    const zones = hot ? hot.zones.map(z => ({ z, d: distToZone(ds, z, p.lat, p.lng) })).filter(x => x.d <= 3000).sort((a, b) => a.d - b.d) : [];
    head = (
      <div className="insp-head">
        <span className="place-disc" style={{ color: k.color }}><Icon name={k.icon} size={18} /></span>
        <div><h3>{p.name || k.one}</h3><p className="meta">{k.one} · {p.lat.toFixed(4)}° N, {p.lng.toFixed(4)}° E</p></div>
      </div>
    );
    if (sevOne && (sevOne.k === 'severe' || sevOne.k === 'high' || (hot && hot.zoneOf[i]))) warn = (
      <div className="insp-warn" style={{ background: sevOne.color + '1f', color: sevOne.ink }}>
        <Icon name="alert" size={16} />
        <span><b>{sevOne.label} {props.pollutant} emission around this {k.one.split(' / ')[0].toLowerCase()}</b>{hot && hot.zoneOf[i] ? `, inside hotspot ${hot.zoneOf[i]}` : ''}. {k.action}</span>
      </div>
    );
    body = (
      <>
        <dl className="insp-kpis">
          <div><dt>Its cell now</dt><dd>{props.fmtField(v)}</dd><small>{sevOne && <SeverityPill k={sevOne} />}</small></div>
          <div><dt>Rank</dt><dd>{Math.floor(q * 100)}%</dd><small>of cells emit less</small></div>
          <div><dt>Nearest hotspot</dt><dd>{zones[0] ? fmtDist(zones[0].d) : '> 3 km'}</dd><small>{zones[0] ? `hotspot ${zones[0].z.id}` : 'none close'}</small></div>
          <div><dt>Hotspots within 3 km</dt><dd>{zones.length}</dd><small>{zones.filter(x => x.d <= 1000).length} within 1 km</small></div>
        </dl>
        {profile && <section><h4>{props.dayLabel ?? 'The day'} at this place</h4>
          <HourBars data={profile} fmt={props.fmtProfile ?? props.fmtPart} sel={props.hour} peakWord="Worst" />
          {worst && best && <p className="meta">Most affected at <b>{hh(worst.h)}</b> ({(props.fmtProfile ?? props.fmtPart)(worst.v ?? 0)}), least at <b>{hh(best.h)}</b>.</p>}
        </section>}
        <section><h4>What its cell emits</h4><StackBar parts={partsSum} fmt={props.fmtPart} /></section>
        {zones.length > 0 && <section><h4>Hotspots nearby</h4>
          <ul className="insp-list">
            {zones.slice(0, 5).map(x => (
              <li key={x.z.id}><button type="button" onClick={() => props.onZone(x.z.id)}>
                <span className="hot-n">{x.z.id}</span><span>{props.fmtField(x.z.total)}</span><em>{fmtDist(x.d)}</em>
              </button></li>
            ))}
          </ul>
        </section>}
      </>
    );
  } else {
    const i = cells[0];
    head = (
      <div className="insp-head">
        <span className="place-disc"><Icon name="pin" size={18} /></span>
        <div><h3>Cell {Math.floor(i / ds.cols) + 1}, {(i % ds.cols) + 1}</h3><p className="meta">{(ds.lat0 + Math.floor(i / ds.cols) * ds.dlat).toFixed(4)}° N, {(ds.lon0 + (i % ds.cols) * ds.dlon).toFixed(4)}° E · {fmtArea(area)}</p></div>
      </div>
    );
    body = (
      <>
        <dl className="insp-kpis">
          <div><dt>Emission</dt><dd>{props.fmtField(field[i])}</dd><small>{sevOne && <SeverityPill k={sevOne} />}</small></div>
          <div><dt>Rank</dt><dd>{rk ? Math.floor(rk.rank(field[i]) * 100) : 0}%</dd><small>of cells emit less</small></div>
          <div><dt>Hotspot</dt><dd>{hot && hot.zoneOf[i] ? hot.zoneOf[i] : '–'}</dd><small>{hot && !hot.zoneOf[i] && isFinite(hot.dist[i]) ? `${fmtDist(hot.dist[i])} from ${hot.near[i]}` : ''}</small></div>
        </dl>
        <section><h4>Sources</h4><StackBar parts={partsSum} fmt={props.fmtPart} top={6} /></section>
        {profile && <section><h4>{props.dayLabel ?? 'The day'}, hour by hour</h4><HourBars data={profile} fmt={props.fmtProfile ?? props.fmtPart} sel={props.hour} /></section>}
      </>
    );
  }

  /* ── recorded history: patterns and trend ─────────────────────────── */
  const fmtT = props.fmtTransport ?? ((g: number) => (g / 1000).toFixed(2) + ' kg/hr');
  const history = props.historyFor ? (
    <section>
      <h4>Recorded pattern</h4>
      {histBusy && !pat ? <p className="meta">Reading the recorded hours…</p>
        : !pat || pat.hours === 0 ? <p className="meta">Nothing recorded here yet. Each live TomTom refresh is kept by date and hour; patterns appear as the record grows.</p>
        : (() => {
          const typ: HourDatum[] = pat.hourMean.map((v, h) => ({ h, v, k: 'typical' }));
          const worstH = typ.reduce((a, d) => ((d.v ?? -1) > (a.v ?? -1) ? d : a), typ[0]);
          const months = pat.monthMean, worstM = months.reduce((a, m) => (m.v > a.v ? m : a), months[0]);
          const wd = pat.weekdayMean.map((v, i) => ({ i, v })).filter(x => x.v != null) as { i: number; v: number }[];
          const worstWd = wd.reduce((a, x) => (x.v > a.v ? x : a), wd[0]);
          return (
            <>
              <p className="meta">{pat.hours} recorded hour{pat.hours === 1 ? '' : 's'} over {pat.days} day{pat.days === 1 ? '' : 's'}; TomTom transport at {sel.type === 'zone' ? 'the hotspot' : 'this cell'}.</p>
              {pat.hours >= 3 && <>
                <h5>Typical day</h5>
                <HourBars data={typ} fmt={fmtT} peakWord="Worst" />
                <p className="meta">Worst hour on record: <b>{hh(worstH.h)}</b> (mean of {pat.hourCount[worstH.h]} reading{pat.hourCount[worstH.h] === 1 ? '' : 's'}).</p>
              </>}
              {pat.dayMean.length >= 2 && <>
                <h5>Day by day</h5>
                <TrendLine points={pat.dayMean.map(d => ({ label: DAY(d.date), v: d.v }))} fmt={fmtT} />
              </>}
              {wd.length >= 3 && <p className="meta">Worst weekday so far: <b>{WEEKDAYS[worstWd.i]}</b> ({fmtT(worstWd.v)}).</p>}
              {months.length >= 1 && (
                <table className="insp-months">
                  <thead><tr><th>Month</th><th className="r">Mean</th><th className="r">Days</th></tr></thead>
                  <tbody>{months.map(m => (
                    <tr key={m.month} className={months.length > 1 && m === worstM ? 'worst' : ''}><td>{MONTH(m.month)}{months.length > 1 && m === worstM && <span className="sev" style={{ background: '#d03b3b26', color: '#7f1d1d', marginLeft: 6 }}><Icon name="alert" size={11} />Worst</span>}</td><td className="r">{fmtT(m.v)}</td><td className="r">{m.days}</td></tr>
                  ))}</tbody>
                </table>
              )}
              {months.length < 2 && <p className="meta">The worst month shows once two months are on record.</p>}
            </>
          );
        })()}
    </section>
  ) : sel.type !== 'cell' ? (
    <section><h4>Hour-by-hour patterns</h4><p className="meta">Hourly, weekday and monthly patterns come from live TomTom recordings: open SAFAR + TomTom.</p></section>
  ) : null;

  return (
    <aside className="insp" aria-label="Selection details">
      <button type="button" className="insp-close" onClick={props.onClose} aria-label="Close details"><Icon name="close" size={16} /></button>
      {head}
      {warn}
      {body}
      {history}
      {sel.type === 'place' && <section><h4>What can be done here</h4><p className="insp-action">{KIND_BY[sel.p.kind].action}</p></section>}
      <p className="meta insp-foot">Emission levels rank this cell against the grid now. They are emissions, not measured air quality.</p>
    </aside>
  );
}
