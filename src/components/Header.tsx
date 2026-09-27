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
  const isGis = state.nav === 'gis' || state.nav === 'traffic';

  return (
    <header style={{ borderBottom: '1px solid var(--color-divider)', background: 'var(--color-bg)' }}>
      {/* Top row: Title, mobile hamburger & primary selectors */}
      <div style={{ padding: 'var(--space-4) var(--space-6)', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-3)', minWidth: 0 }}>
          <button
            type="button"
            className="mobile-nav-toggle"
            onClick={() => setState(s => ({ sidebarOpen: !s.sidebarOpen }))}
            aria-label="Toggle navigation menu"
            title="Toggle Menu"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
              <rect x="2" y="4" width="16" height="2.2" rx="1" />
              <rect x="2" y="8.9" width="16" height="2.2" rx="1" />
              <rect x="2" y="13.8" width="16" height="2.2" rx="1" />
            </svg>
          </button>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ font: '600 24px/1.15 var(--font-heading)', letterSpacing: '-.01em', margin: 0 }}>
              {page.title}
            </h1>
            <div className="pretty" style={{ fontSize: 12.5, color: 'var(--color-neutral-700)', marginTop: 5, maxWidth: 620, lineHeight: 1.4 }}>
              {page.blurb}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-3)', flexWrap: 'wrap', marginLeft: 'auto' }}>
          <label className="r" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <select className="field-select" value={state.city} onChange={e => setState({ city: e.target.value })}>
              <option value="orr">Bengaluru · Outer Ring Road</option>
              <option value="chn" disabled>Chennai (coming soon)</option>
              <option value="del" disabled>Delhi (coming soon)</option>
            </select>
            <span className="eyebrow" style={{ marginTop: 4 }}>City</span>
          </label>
          <label className="r" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <input type="date" className="field-select" value={dateValue} onChange={e => setState({ date: e.target.value })} />
            <span className="eyebrow" style={{ marginTop: 4 }}>Date</span>
          </label>
          <label className="r" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <select className="field-select" value={v.hr} onChange={e => setState({ hourOverride: Number(e.target.value) })}>
              {diurnal.map((_, i) => <option key={i} value={i}>{pad(i) + ':00 – ' + pad((i + 1) % 24) + ':00'}</option>)}
            </select>
            <span className="eyebrow" style={{ marginTop: 4 }}>Activity window</span>
          </label>
        </div>
      </div>

      {/* Second row: Pollutant selectors, Unit selectors & metadata */}
      <div style={{ padding: 'var(--space-3) var(--space-6)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-4)', flexWrap: 'wrap', borderTop: '1px solid var(--color-divider)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', flexWrap: 'wrap', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <span className="eyebrow" style={{ whiteSpace: 'nowrap' }}>Pollutant</span>
            <div className="pills-scroll">
              {species.map(s => (
                <button
                  key={s.key}
                  type="button"
                  className={'tab' + (s.key === state.species ? ' on' : '')}
                  style={{ padding: '6px 11px', fontSize: 12 }}
                  onClick={() => setState({ species: s.key })}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {!isGis && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <span className="eyebrow" style={{ whiteSpace: 'nowrap' }}>Unit</span>
              <div className="pills-scroll">
                {UNITS.map(u => (
                  <button
                    key={u.k}
                    type="button"
                    className={'tab' + (u.k === state.unit ? ' on' : '')}
                    style={{ padding: '6px 10px', fontSize: 12 }}
                    onClick={() => setState({ unit: u.k })}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="pretty meta" style={{ fontSize: 12, color: 'var(--color-neutral-700)', maxWidth: 440 }}>
          {v.speciesNote}
        </div>
      </div>
    </header>
  );
}
