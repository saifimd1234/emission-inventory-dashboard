import type { SetState } from '../App';
import { diurnal, species } from '../data/emissionData';
import type { Unit } from '../model/inventory';
import { pad, PAGES, type AppState, type View } from '../model/buildView';

const UNITS: { k: Unit; label: string }[] = [
  { k: 'hr', label: 'g/hr' }, { k: 'day', label: 'kg/day' }, { k: 'vkt', label: 'g/veh-km' }, { k: 'pct', label: '% share' }
];

export default function Header({ state, setState, v }: { state: AppState; setState: SetState; v: View }) {
  const page = PAGES[state.nav];
  const dateValue = state.date || new Date(state.now).toISOString().slice(0, 10);
  const isGis = state.nav === 'gis';
  return (
    <header style={{ borderBottom: '1px solid var(--color-divider)' }}>
      <div style={{ padding: 'var(--space-4) var(--space-6)', display: 'flex', alignItems: 'flex-end', gap: 'var(--space-6)', flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ font: '600 22px/1.1 var(--font-heading)', letterSpacing: '-.01em' }}>{page.title}</div>
          <div className="pretty" style={{ fontSize: 11.5, color: 'var(--color-neutral-700)', marginTop: 5, maxWidth: 560 }}>{page.blurb}</div>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'flex-start', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
          <label className="r">
            <select className="field-select" value={state.city} onChange={e => setState({ city: e.target.value })} style={{ textAlign: 'right' }}>
              <option value="orr">Bengaluru · Outer Ring Road</option>
              <option value="chn" disabled>Chennai (coming soon)</option>
              <option value="del" disabled>Delhi (coming soon)</option>
            </select>
            <div className="eyebrow" style={{ marginTop: 4 }}>City</div>
          </label>
          <label className="r">
            <input type="date" className="field-select" value={dateValue} onChange={e => setState({ date: e.target.value })} />
            <div className="eyebrow" style={{ marginTop: 4 }}>Date</div>
          </label>
          <label className="r">
            <select className="field-select" value={v.hr} onChange={e => setState({ hourOverride: Number(e.target.value) })}>
              {diurnal.map((_, i) => <option key={i} value={i}>{pad(i) + ':00 – ' + pad((i + 1) % 24) + ':00'}</option>)}
            </select>
            <div className="eyebrow" style={{ marginTop: 4 }}>Activity window</div>
          </label>
        </div>
      </div>

      <div style={{ padding: 'var(--space-3) var(--space-6) var(--space-4)', display: 'flex', alignItems: 'center', gap: 'var(--space-6)', flexWrap: 'wrap', borderTop: '1px solid var(--color-divider)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
          <span className="eyebrow">Pollutant</span>
          <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
            {species.map(s => (
              <button key={s.key} type="button" className={'tab' + (s.key === state.species ? ' on' : '')} style={{ padding: '7px 10px' }}
                onClick={() => setState({ species: s.key })}>{s.label}</button>
            ))}
          </div>
        </div>
        {!isGis && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <span className="eyebrow">Unit</span>
            <div style={{ display: 'flex', gap: 2 }}>
              {UNITS.map(u => (
                <button key={u.k} type="button" className={'tab' + (u.k === state.unit ? ' on' : '')} onClick={() => setState({ unit: u.k })}>{u.label}</button>
              ))}
            </div>
          </div>
        )}
        <div className="pretty" style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--color-neutral-700)', maxWidth: 400 }}>{v.speciesNote}</div>
      </div>
    </header>
  );
}
