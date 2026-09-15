import type { View } from '../model/buildView';

export default function ActivityPage({ v }: { v: View }) {
  const cols = '104px 78px 74px 84px 1fr';
  const methods = [
    { k: 'Method', t: 'Emissions for each class and stage are the counted vehicles × the ' + v.corridorKmLabel + ' under camera × the stage-adjusted emission factor, summed over the hour.' },
    { k: 'Fleet attribution', t: 'Number plates are matched to the public vehicle register for age, fuel and engine stage. Unmatched plates are assigned the class average.' },
    { k: 'Calibration', t: v.calNote },
    { k: 'Known gaps', t: 'Cold-start and evaporative emissions, road and brake dust resuspension beyond the electric residual, and gradient effects are not yet in the model.' }
  ];
  return (
    <div className="stack">
      <div className="blueprint panel">
        <div className="panel-head">
          <h4>Activity data and assumptions</h4>
          <span className="meta">Counts are measured; distances are assumed</span>
        </div>
        <div className="table-scroll-wrap">
          <div style={{ minWidth: 580 }}>
            <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 'var(--space-3)', paddingBottom: 6, borderBottom: '1px solid var(--color-divider)' }}>
              <div className="th">Class</div>
              <div className="th r">Count/hr</div>
              <div className="th r">Veh-km/hr</div>
              <div className="th r">Share of km</div>
              <div className="th">Distance source</div>
            </div>
            {v.activityRows.map(a => (
              <div key={a.key} className="rule-row" style={{ display: 'grid', gridTemplateColumns: cols, gap: 'var(--space-3)', alignItems: 'center', padding: '9px 0' }}>
                <div>
                  <div style={{ font: '600 13.5px/1.15 var(--font-heading)' }}>{a.name}</div>
                  <div className="small" style={{ marginTop: 2 }}>{a.deltaLabel}</div>
                </div>
                <div className="r hd" style={{ fontSize: 13 }}>{a.countLabel}</div>
                <div className="r hd" style={{ fontSize: 13 }}>{a.vehKmLabel}</div>
                <div className="r" style={{ fontSize: 12.5, color: 'var(--color-neutral-800)' }}>{a.shareLabel}</div>
                <div className="pretty" style={{ fontSize: 12, color: 'var(--color-neutral-700)', lineHeight: 1.35 }}>{a.source}</div>
              </div>
            ))}
          </div>
        </div>
        <p className="foot-note">
          Corridor activity uses the {v.corridorKmLabel} of road actually under camera. The km/day column is carried for the city-wide run and does not enter the corridor-hour figures.
        </p>
      </div>

      <div className="blueprint panel">
        <h4 className="h4" style={{ marginBottom: 'var(--space-4)' }}>Method and known gaps</h4>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'var(--space-5)' }}>
          {methods.map(m => (
            <div key={m.k}>
              <div className="kicker" style={{ fontSize: 11, marginBottom: 'var(--space-2)' }}>{m.k}</div>
              <p className="pretty" style={{ margin: 0, fontSize: 12, color: 'var(--color-neutral-700)', lineHeight: 1.4 }}>{m.t}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
