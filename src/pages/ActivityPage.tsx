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
        <div style={{ overflowX: 'auto' }}>
          <div style={{ minWidth: 560 }}>
            <div style={{ display: 'grid', gridTemplateColumns: cols, gap: 'var(--space-3)' }}>
              <div className="th">Class</div><div className="th r">Count/hr</div><div className="th r">Veh-km/hr</div><div className="th r">Share of km</div><div className="th">Distance source</div>
            </div>
            {v.activityRows.map(a => (
              <div key={a.key} className="rule-row" style={{ display: 'grid', gridTemplateColumns: cols, gap: 'var(--space-3)', alignItems: 'center', padding: '7px 0' }}>
                <div>
                  <div style={{ font: '600 12.5px/1.1 var(--font-heading)' }}>{a.name}</div>
                  <div className="small" style={{ marginTop: 2 }}>{a.deltaLabel}</div>
                </div>
                <div className="r" style={{ fontSize: 12 }}>{a.countLabel}</div>
                <div className="r" style={{ fontSize: 12 }}>{a.vehKmLabel}</div>
                <div className="r" style={{ fontSize: 12, color: 'var(--color-neutral-800)' }}>{a.shareLabel}</div>
                <div className="pretty" style={{ fontSize: 10.5, color: 'var(--color-neutral-700)' }}>{a.source}</div>
              </div>
            ))}
          </div>
        </div>
        <p className="meta pretty" style={{ margin: 'var(--space-4) 0 0', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--color-divider)' }}>
          Corridor activity uses the {v.corridorKmLabel} of road actually under camera. The km/day column is carried for the city-wide run and does not enter the corridor-hour figures.
        </p>
      </div>

      <div className="blueprint panel">
        <h4 className="h4" style={{ marginBottom: 'var(--space-4)' }}>Method and known gaps</h4>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))', gap: 'var(--space-6)' }}>
          {methods.map(m => (
            <div key={m.k}>
              <div className="kicker" style={{ fontSize: 9.5, marginBottom: 'var(--space-3)' }}>{m.k}</div>
              <p className="pretty" style={{ margin: 0, fontSize: 11, color: 'var(--color-neutral-700)' }}>{m.t}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
