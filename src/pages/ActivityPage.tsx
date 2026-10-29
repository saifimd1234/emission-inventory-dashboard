import type { View } from '../model/buildView';

export default function ActivityPage({ v }: { v: View }) {
  const cols = 'minmax(108px, 1.1fr) 76px 84px minmax(96px, 1fr) minmax(160px, 1.6fr)';
  const methods = [
    { k: 'Method', t: 'Emissions for each class and stage are the counted vehicles × the ' + v.corridorKmLabel + ' under camera × the stage-adjusted emission factor, summed over the hour.' },
    { k: 'Fleet attribution', t: 'Number plates are matched to the public vehicle register for age, fuel and engine stage. Unmatched plates are assigned the class average.' },
    { k: 'Calibration', t: v.calNote },
    { k: 'Known gaps', t: 'Cold-start and evaporative emissions, road and brake dust resuspension beyond the electric residual, and gradient effects are not yet in the model.' }
  ];
  /* Share of vehicle-km as a thin grey bar under each figure, the largest in ink. */
  const shares = v.activityRows.map(a => parseFloat(a.shareLabel) || 0);
  const maxShare = Math.max(1e-9, ...shares);

  return (
    <div className="split-2">
      <div className="blueprint panel" style={{ display: 'flex', flexDirection: 'column' }}>
        <div className="panel-head">
          <h4>Activity data and assumptions</h4>
          <span className="meta">Counts are measured; distances are assumed</span>
        </div>
        <div className="table-scroll-wrap">
          <div style={{ minWidth: 600 }}>
            <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 'var(--space-4)', paddingBottom: 8, borderBottom: '1px solid var(--color-divider)' }}>
              <div className="th" style={{ paddingBottom: 0 }}>Class</div>
              <div className="th r" style={{ paddingBottom: 0 }}>Count/hr</div>
              <div className="th r" style={{ paddingBottom: 0 }}>Veh-km/hr</div>
              <div className="th" style={{ paddingBottom: 0 }}>Share of km</div>
              <div className="th" style={{ paddingBottom: 0 }}>Distance source</div>
            </div>
            {v.activityRows.map((a, i) => (
              <div key={a.key} className="rule-row" style={{ display: 'grid', gridTemplateColumns: cols, gap: 'var(--space-4)', alignItems: 'center', padding: '12px 0' }}>
                <div>
                  <div style={{ font: '500 14px/1.2 var(--font-body)' }}>{a.name}</div>
                  <div className="small" style={{ marginTop: 2 }}>{a.deltaLabel}</div>
                </div>
                <div className="r" style={{ fontSize: 14 }}>{a.countLabel}</div>
                <div className="r" style={{ fontSize: 14, fontWeight: 600 }}>{a.vehKmLabel}</div>
                <div>
                  <div style={{ fontSize: 13, color: 'var(--color-neutral-700)' }}>{a.shareLabel}</div>
                  <div style={{ height: 2, marginTop: 6, width: (shares[i] / maxShare * 100) + '%', background: shares[i] === maxShare ? 'var(--color-ink)' : 'var(--color-neutral-300)' }} />
                </div>
                <div className="pretty" style={{ fontSize: 13, color: 'var(--color-neutral-600)', lineHeight: 1.4 }}>{a.source}</div>
              </div>
            ))}
          </div>
        </div>
        <p className="foot-note" style={{ marginTop: 'auto' }}>
          Corridor activity uses the {v.corridorKmLabel} of road actually under camera. The km/day column is carried for the city-wide run and does not enter the corridor-hour figures.
        </p>
      </div>

      <div className="blueprint panel">
        <h4 className="h4" style={{ marginBottom: 'var(--space-2)' }}>Method and known gaps</h4>
        <dl style={{ margin: 0 }}>
          {methods.map(m => (
            <div key={m.k} className="rule-row" style={{ padding: 'var(--space-4) 0', borderTop: m.k === 'Method' ? 0 : undefined }}>
              <dt className="kicker" style={{ marginBottom: 'var(--space-1)' }}>{m.k}</dt>
              <dd className="pretty" style={{ margin: 0, fontSize: 13, color: 'var(--color-neutral-700)', lineHeight: 1.5 }}>{m.t}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
