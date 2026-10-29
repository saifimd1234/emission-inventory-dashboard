import type { View } from '../model/buildView';

export default function EmissionFactorsPage({ v }: { v: View }) {
  const cols = '132px repeat(8,1fr) 96px';
  return (
    <div className="blueprint panel">
      <div className="panel-head">
        <h4>Emission factors in force</h4>
        <span className="meta">Fleet-weighted, g/km, under the current lever settings · selected species column highlighted</span>
      </div>
      <div className="table-scroll-wrap">
        <div style={{ minWidth: 820 }}>
          <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 1, paddingBottom: 8, borderBottom: '1px solid var(--color-divider)' }}>
            <div className="th" style={{ paddingBottom: 0 }}>Class</div>
            {v.efHead.map(h => (
              <div key={h.key} className="th r" style={{ paddingBottom: 0, paddingRight: 12, color: h.active ? 'var(--color-text)' : undefined, fontWeight: h.active ? 600 : 500 }}>{h.label}</div>
            ))}
            <div className="th r" style={{ paddingBottom: 0 }}>VKT km/day</div>
          </div>
          {v.efRows.map(r => (
            <div key={r.key} className="rule-row" style={{ display: 'grid', gridTemplateColumns: cols, gap: 1 }}>
              <div style={{ padding: '12px 0', font: '500 14px/1.2 var(--font-body)' }}>{r.name}</div>
              {r.cells.map(c => (
                <div key={c.key} className="r" style={{ padding: '12px 12px 12px 0', fontSize: 14, fontWeight: c.active ? 600 : 400, background: c.active ? 'var(--color-accent-100)' : 'transparent', color: c.active ? 'var(--color-accent-800)' : 'var(--color-neutral-700)' }}>{c.label}</div>
              ))}
              <div className="r" style={{ padding: '12px 0 12px 4px', fontSize: 14, color: 'var(--color-neutral-700)' }}>{r.vktLabel}</div>
            </div>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 'var(--space-5)', flexWrap: 'wrap', marginTop: 'var(--space-5)', paddingTop: 'var(--space-5)', borderTop: '1px solid var(--color-divider)' }}>
        <div style={{ width: 132, fontSize: 13, fontWeight: 600 }}>Stage multiplier on {v.speciesLabel}</div>
        {v.stageHead.map(s => (
          <div key={s.key} style={{ flex: 1, minWidth: 120 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
              <span className="swatch-stage" style={{ background: s.color }} />
              <span style={{ font: '500 13px/1 var(--font-body)' }}>{s.label}</span>
              <span style={{ font: '600 13px/1 var(--font-body)', marginLeft: 'auto' }}>{s.multLabel}</span>
            </div>
            <div className="small pretty" style={{ marginTop: 6 }}>{s.note}</div>
          </div>
        ))}
      </div>
      <p className="foot-note">
        Factors are unsourced placeholders pending an agreed factor set. Number plates are matched to the public vehicle register for age, fuel and engine stage; unmatched plates take the class average. {v.calNote}
      </p>
    </div>
  );
}
