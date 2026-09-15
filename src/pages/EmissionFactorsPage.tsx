import type { View } from '../model/buildView';

export default function EmissionFactorsPage({ v }: { v: View }) {
  const cols = '126px repeat(8,1fr) 84px';
  return (
    <div className="blueprint panel">
      <div className="panel-head">
        <h4>Emission factors in force</h4>
        <span className="meta">Fleet-weighted, g/km, under the current lever settings · selected species column highlighted</span>
      </div>
      <div className="table-scroll-wrap">
        <div style={{ minWidth: 780 }}>
          <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 1, paddingBottom: 6, borderBottom: '1px solid var(--color-divider)' }}>
            <div className="th">Class</div>
            {v.efHead.map(h => (
              <div key={h.key} className="th r" style={{ paddingRight: 10, color: h.active ? 'var(--color-accent-700)' : undefined, fontWeight: h.active ? 700 : 600 }}>{h.label}</div>
            ))}
            <div className="th r" style={{ paddingRight: 2 }}>VKT km/day</div>
          </div>
          {v.efRows.map(r => (
            <div key={r.key} className="rule-row" style={{ display: 'grid', gridTemplateColumns: cols, gap: 1 }}>
              <div style={{ padding: '8px 0', font: '600 13.5px/1.15 var(--font-heading)' }}>{r.name}</div>
              {r.cells.map(c => (
                <div key={c.key} className="r" style={{ padding: '8px 10px 8px 0', fontSize: 12.5, fontWeight: c.active ? 600 : 400, background: c.active ? 'rgba(156,42,31,.09)' : 'transparent', color: c.active ? 'var(--color-accent-800)' : 'var(--color-neutral-800)' }}>{c.label}</div>
              ))}
              <div className="r" style={{ padding: '8px 0 8px 4px', fontSize: 12.5, color: 'var(--color-neutral-800)' }}>{r.vktLabel}</div>
            </div>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 'var(--space-5)', flexWrap: 'wrap', marginTop: 'var(--space-4)', paddingTop: 'var(--space-4)', borderTop: '1px solid var(--color-divider)' }}>
        <div className="eyebrow" style={{ width: 130, letterSpacing: '.09em' }}>Stage multiplier<br />on {v.speciesLabel}</div>
        {v.stageHead.map(s => (
          <div key={s.key} style={{ flex: 1, minWidth: 120 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
              <span className="swatch-stage" style={{ background: s.color }} />
              <span style={{ font: '600 13px/1 var(--font-heading)' }}>{s.label}</span>
              <span style={{ font: '600 13px/1 var(--font-heading)', color: 'var(--color-accent-700)', marginLeft: 'auto' }}>{s.multLabel}</span>
            </div>
            <div className="small pretty" style={{ marginTop: 4 }}>{s.note}</div>
          </div>
        ))}
      </div>
      <p className="foot-note">
        Factors are unsourced placeholders pending an agreed factor set. Number plates are matched to the public vehicle register for age, fuel and engine stage; unmatched plates take the class average. {v.calNote}
      </p>
    </div>
  );
}
