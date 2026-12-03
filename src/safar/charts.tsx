/* Small SVG charts for the SAFAR inspector and panels, drawn to the dataviz
   rules: one hue per chart, thin marks with 4px rounded data ends, a 2px
   surface gap between touching segments, hairline recessive axes, labels in
   text ink (never the series colour), a hover tooltip on every mark, and a
   legend whenever two or more series share a chart. */
import { useRef, useState, type ReactNode } from 'react';

const INK2 = '#5f6368', RULE = '#e3e6ea';

/* A tooltip that follows the hovered mark inside a relatively positioned box. */
function Tip({ x, y, children, w }: { x: number; y: number; children: ReactNode; w: number }) {
  const left = Math.max(0, Math.min(w - 150, x - 75));
  return <div className="ch-tip" style={{ left, top: Math.max(0, y - 8) }}>{children}</div>;
}

/* ── 24 hourly columns ─────────────────────────────────────────────────── */
export interface HourDatum { h: number; v: number | null; k: 'live' | 'recorded' | 'modelled' | 'later' | 'typical' }
export function HourBars({ data, fmt, sel, height = 104, peakWord = 'Peak' }: {
  data: HourDatum[]; fmt: (v: number) => string; sel?: number; height?: number; peakWord?: string
}) {
  const box = useRef<HTMLDivElement>(null);
  const [hov, setHov] = useState<number | null>(null);
  const W = 360, H = height, top = 16, bottom = 16, plotH = H - top - bottom;
  const vals = data.map(d => (d.v ?? 0));
  const max = Math.max(...vals, 1e-12);
  const band = W / 24, bw = Math.min(24, band - 2);
  const peak = data.reduce((a, d) => ((d.v ?? -1) > (a.v ?? -1) ? d : a), data[0]);
  const kinds = new Set(data.filter(d => d.v != null && d.k !== 'later').map(d => d.k === 'live' ? 'recorded' : d.k));
  return (
    <div className="ch" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={`Hourly values, ${peakWord.toLowerCase()} at ${String(peak.h).padStart(2, '0')}:00, ${fmt(peak.v ?? 0)}`}>
        <line x1={0} x2={W} y1={top + plotH + 0.5} y2={top + plotH + 0.5} stroke={RULE} />
        {data.map((d, i) => {
          const v = d.v ?? 0, h = d.v == null ? 0 : Math.max(2, (v / max) * plotH);
          const x = i * band + (band - bw) / 2, y = top + plotH - h;
          const fill = d.k === 'modelled' ? '#b9c6c4' : d.k === 'later' ? '#eceef1' : '#0f9b8e';
          const r = Math.min(4, bw / 2, h);
          return (
            <g key={d.h} onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(null)}>
              <rect x={i * band} y={top} width={band} height={plotH} fill="transparent" />
              {h > 0 && <path d={`M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${y + h} Z`}
                fill={fill} opacity={hov === null || hov === i ? 1 : 0.55} />}
              {sel === d.h && <rect x={x - 1.5} y={top - 2} width={bw + 3} height={plotH + 3} fill="none" stroke="#141414" strokeWidth={1.25} rx={3} />}
            </g>
          );
        })}
        {peak.v != null && peak.v > 0 && (() => {
          const i = data.indexOf(peak), x = i * band + band / 2, y = top + plotH - (peak.v / max) * plotH - 4;
          return <text x={Math.max(26, Math.min(W - 26, x))} y={Math.max(10, y)} textAnchor="middle" fontSize={10.5} fill="#0a0a0a" fontWeight={600}>{peakWord} {String(peak.h).padStart(2, '0')}:00</text>;
        })()}
        {[0, 6, 12, 18, 23].map(h => (
          <text key={h} x={h * band + band / 2} y={H - 3} textAnchor="middle" fontSize={10} fill={INK2}>{String(h).padStart(2, '0')}</text>
        ))}
      </svg>
      {hov != null && data[hov].v != null && (
        <Tip x={(hov + 0.5) / 24 * (box.current?.clientWidth ?? W)} y={0} w={box.current?.clientWidth ?? W}>
          <b>{String(data[hov].h).padStart(2, '0')}:00</b> {fmt(data[hov].v!)}<br />
          <span>{data[hov].k === 'modelled' ? 'Estimated' : data[hov].k === 'typical' ? 'Mean of recorded hours' : data[hov].k === 'live' ? 'Live' : 'Recorded'}</span>
        </Tip>
      )}
      {kinds.size > 1 && (
        <div className="ch-legend"><span><i style={{ background: '#0f9b8e' }} />Recorded</span><span><i style={{ background: '#b9c6c4' }} />Estimated</span></div>
      )}
    </div>
  );
}

/* ── one stacked bar of parts, with its legend ─────────────────────────── */
export function StackBar({ parts, fmt, top = 4 }: { parts: { label: string; color: string; v: number }[]; fmt: (v: number) => string; top?: number }) {
  const [hov, setHov] = useState<number | null>(null);
  const shown = parts.filter(p => p.v > 0);
  const total = shown.reduce((a, p) => a + p.v, 0);
  if (!total) return <p className="meta" style={{ margin: 0 }}>No emission from the layers switched on.</p>;
  const ranked = [...shown].sort((a, b) => b.v - a.v);
  return (
    <div className="ch">
      <div className="ch-stack" role="img" aria-label={ranked.map(p => `${p.label} ${Math.round(p.v / total * 100)}%`).join(', ')}>
        {shown.map((p, i) => (
          <span key={p.label} style={{ flexGrow: p.v, background: p.color, opacity: hov === null || hov === i ? 1 : 0.5 }}
            onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(null)} title={`${p.label}: ${fmt(p.v)} (${Math.round(p.v / total * 100)}%)`} />
        ))}
      </div>
      <ul className="ch-parts">
        {ranked.slice(0, top).map(p => (
          <li key={p.label}><i style={{ background: p.color }} /><span>{p.label}</span><b>{Math.round(p.v / total * 100)}%</b><em>{fmt(p.v)}</em></li>
        ))}
      </ul>
    </div>
  );
}

/* ── a line through recorded days or months ────────────────────────────── */
export function TrendLine({ points, fmt, height = 96 }: { points: { label: string; v: number }[]; fmt: (v: number) => string; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [hov, setHov] = useState<number | null>(null);
  if (points.length < 2) return null;
  const W = 360, H = height, pad = { l: 4, r: 12, t: 12, b: 16 };
  const vs = points.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || hi || 1;
  const x = (i: number) => pad.l + (i / (points.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - (lo - span * 0.1)) / (span * 1.2)) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const hiI = vs.indexOf(hi), last = points.length - 1;
  return (
    <div className="ch" ref={box} onMouseLeave={() => setHov(null)}
      onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(); const f = (e.clientX - r.left) / r.width; setHov(Math.max(0, Math.min(last, Math.round(f * last)))); }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={`Trend over ${points.length} points, highest ${points[hiI].label}`}>
        {[0.25, 0.75].map(f => <line key={f} x1={0} x2={W} y1={pad.t + f * (H - pad.t - pad.b)} y2={pad.t + f * (H - pad.t - pad.b)} stroke="#eef0f3" />)}
        <path d={`${d} L${x(last)},${H - pad.b} L${x(0)},${H - pad.b} Z`} fill="#0f9b8e" opacity={0.1} />
        <path d={d} fill="none" stroke="#0f9b8e" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(hiI)} cy={y(hi)} r={4} fill="#0f9b8e" stroke="#fff" strokeWidth={2} />
        <circle cx={x(last)} cy={y(points[last].v)} r={4} fill="#0f9b8e" stroke="#fff" strokeWidth={2} />
        {hov != null && <line x1={x(hov)} x2={x(hov)} y1={pad.t} y2={H - pad.b} stroke="#a9aeb5" />}
        <text x={0} y={H - 3} fontSize={10} fill={INK2}>{points[0].label}</text>
        <text x={W} y={H - 3} fontSize={10} fill={INK2} textAnchor="end">{points[last].label}</text>
      </svg>
      {hov != null && (
        <Tip x={(x(hov) / W) * (box.current?.clientWidth ?? W)} y={0} w={box.current?.clientWidth ?? W}>
          <b>{points[hov].label}</b> {fmt(points[hov].v)}
        </Tip>
      )}
    </div>
  );
}

/* ── distance bands: closer is darker, the farthest band neutral ───────── */
export const BAND_COLORS = ['#7f1d1d', '#b91c1c', '#e05a47', '#f2a08f', '#f8d3c9', '#e3e6ea'];
export function BandRows({ rows, labels }: { rows: { key: string; label: ReactNode; counts: number[] }[]; labels: string[] }) {
  const [hov, setHov] = useState<string | null>(null);
  return (
    <div className="ch bands">
      {rows.map(r => {
        const total = r.counts.reduce((a, b) => a + b, 0);
        const near = r.counts.slice(0, 3).reduce((a, b) => a + b, 0);
        return (
          <div key={r.key} className="band-row">
            <div className="band-label">{r.label}</div>
            <div className="band-bar" role="img" aria-label={`${r.key}: ` + labels.map((l, i) => `${l} ${r.counts[i]}`).join(', ')}>
              {total ? r.counts.map((c, i) => c > 0 && (
                <span key={i} style={{ flexGrow: c, background: BAND_COLORS[i], opacity: hov === null || hov === r.key + i ? 1 : 0.45 }}
                  onMouseEnter={() => setHov(r.key + i)} onMouseLeave={() => setHov(null)} title={`${labels[i]}: ${c} (${Math.round(c / total * 100)}%)`} />
              )) : <span className="band-empty" />}
            </div>
            <div className="band-v"><b>{total ? Math.round(near / total * 100) : 0}%</b><small>{near} of {total}</small></div>
          </div>
        );
      })}
      <div className="ch-legend">
        {labels.map((l, i) => <span key={l}><i style={{ background: BAND_COLORS[i] }} />{l}</span>)}
      </div>
    </div>
  );
}
