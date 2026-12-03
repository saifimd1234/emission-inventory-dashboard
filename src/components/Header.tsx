import type { SetState } from '../App';
import { diurnal, species } from '../data/emissionData';
import type { Unit } from '../model/inventory';
import { cityPatch, pad, pageInfo, type AppState, type View } from '../model/buildView';
import { CITIES, CITY_IDS, corridorTitle, isCityId, UPCOMING } from '../data/cities';

const UNITS: { k: Unit; label: string }[] = [
  { k: 'hr', label: 'g/hr' }, { k: 'day', label: 'kg/day' }, { k: 'vkt', label: 'g/veh-km' }, { k: 'pct', label: '% share' }
];

export default function Header({ state, setState, v }: { state: AppState; setState: SetState; v: View }) {
  const page = pageInfo(state.nav, state.city);
  const india = state.nav === 'india';
  const safar = state.nav === 'safar' || state.nav === 'safarlive';
  const dateValue = state.date || new Date(state.now).toISOString().slice(0, 10);
  const isGis = state.nav === 'gis' || state.nav === 'traffic' || state.nav === 'india';

  return (
    <header className="page-head">
      {/* Title row: the page's name and what it shows, with the scope on the right */}
      <div className="page-head-top">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-3)', minWidth: 0, flex: '1 1 420px' }}>
          <button
            type="button"
            className="mobile-nav-toggle"
            onClick={() => setState(s => ({ sidebarOpen: !s.sidebarOpen }))}
            aria-label="Open navigation"
            title="Menu"
          >
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="M3 5h12M3 9h12M3 13h12" />
            </svg>
          </button>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ margin: 0 }}>{page.title}</h1>
            <p className="page-head-sub pretty" style={{ marginBottom: 0 }}>{page.blurb}</p>
          </div>
        </div>

        {!safar && <div className="page-head-controls">
          <label className="head-field">
            <span>City</span>
            <select
              className="field-select"
              value={india && !state.focus ? '' : state.city}
              title={corridorTitle(CITIES[state.city])}
              onChange={e => {
                const id = e.target.value;
                if (isCityId(id)) setState({ ...cityPatch(id), ...(india ? { focus: true } : {}) });
                else if (india) setState({ focus: false });
              }}
            >
              {india && <option value="">All India</option>}
              {CITY_IDS.map(id => <option key={id} value={id}>{CITIES[id].name} · {CITIES[id].corridor.name}</option>)}
              {UPCOMING.map(c => <option key={c.name} value={'soon-' + c.name} disabled>{c.name} (coming soon)</option>)}
            </select>
          </label>
          {!india && <>
          <label className="head-field">
            <span>Date</span>
            <input type="date" className="field-select" value={dateValue} onChange={e => setState({ date: e.target.value })} />
          </label>
          <label className="head-field">
            <span>Activity window</span>
            <select className="field-select" value={v.hr} onChange={e => setState({ hourOverride: Number(e.target.value) })}>
              {diurnal.map((_, i) => <option key={i} value={i}>{pad(i) + ':00 – ' + pad((i + 1) % 24) + ':00'}</option>)}
            </select>
          </label>
          </>}
        </div>}
      </div>

      {/* Filter row: pollutant and unit, with what the pollutant is. The
          SAFAR page picks its own dataset (PM2.5 or PM10) in its panel. */}
      {!safar && <div className="page-head-filters">
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3) var(--space-6)', flexWrap: 'wrap', minWidth: 0 }}>
          <div className="filter-group" role="group" aria-label="Pollutant">
            <span>Pollutant</span>
            <div className="pills-scroll">
              {species.map(s => (
                <button
                  key={s.key}
                  type="button"
                  className={'tab' + (s.key === state.species ? ' on' : '')}
                  aria-pressed={s.key === state.species}
                  onClick={() => setState({ species: s.key })}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {!isGis && (
            <div className="filter-group" role="group" aria-label="Unit">
              <span>Unit</span>
              <div className="pills-scroll">
                {UNITS.map(u => (
                  <button
                    key={u.k}
                    type="button"
                    className={'tab' + (u.k === state.unit ? ' on' : '')}
                    aria-pressed={u.k === state.unit}
                    onClick={() => setState({ unit: u.k })}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="meta pretty" style={{ maxWidth: 440 }}>
          {v.speciesNote}
        </div>
      </div>}
    </header>
  );
}
