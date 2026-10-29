import type { SetState } from '../App';
import { PAGES, type AppState, type NavKey, type View } from '../model/buildView';

const GROUPS: { label: string; items: NavKey[] }[] = [
  { label: 'Analysis', items: ['dashboard', 'levers'] },
  { label: 'Geospatial', items: ['gis', 'traffic'] },
  { label: 'Constants and assumptions', items: ['ef', 'activity'] }
];

/* 16px outline icons, 1.5px stroke, one per destination. */
const ICONS: Record<NavKey, string> = {
  dashboard: 'M2.5 2.5h4.5v6h-4.5zM9 2.5h4.5v3.5H9zM9 8h4.5v5.5H9zM2.5 10.5h4.5v3H2.5z',
  levers: 'M3 2v12M8 2v12M13 2v12M1.5 10h3M6.5 5h3M11.5 8.5h3',
  gis: 'M2 2.5h12v11H2zM2 6.2h12M2 9.8h12M6 2.5v11M10 2.5v11',
  traffic: 'M5 14 7 2M11 14 9 2M8 4v1.5M8 7.5v1.5M8 11v1.5',
  ef: 'M3 13.5V2.5M3 13.5h10.5M5.5 11l2.5-3 2 1.5L13 5',
  activity: 'M2.5 3.5h11M2.5 6.5h11M2.5 9.5h11M2.5 12.5h7'
};

function NavIcon({ k }: { k: NavKey }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[k]} />
    </svg>
  );
}

/* The product's mark: a 3 × 3 patch of the emission grid, the hottest cell
   in the data hue. */
function BrandMark() {
  const shade = ['#d0d4da', '#a9aeb5', '#d0d4da', '#858a91', 'var(--color-accent)', '#a9aeb5', '#d0d4da', '#5f6368', '#d0d4da'];
  return (
    <svg className="brand-mark" viewBox="0 0 28 28" aria-hidden="true">
      {shade.map((c, i) => <rect key={i} x={1 + (i % 3) * 9} y={1 + Math.floor(i / 3) * 9} width="8" height="8" rx="1.5" fill={c} />)}
    </svg>
  );
}

export default function Sidebar({ state, setState, v }: { state: AppState; setState: SetState; v: View }) {
  const open = state.sidebarOpen;
  const selectNav = (k: NavKey) => {
    setState({ nav: k, ...(typeof window !== 'undefined' && window.innerWidth <= 768 ? { sidebarOpen: false } : {}) });
  };

  return (
    <>
      <div
        className={'aside-backdrop' + (open ? ' active' : '')}
        onClick={() => setState({ sidebarOpen: false })}
        aria-hidden="true"
      />
      <aside className={'aside ' + (open ? 'open' : 'closed')} aria-label="Main navigation">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: open ? 'space-between' : 'center', gap: 8 }}>
          {open && (
            <div className="brand">
              <BrandMark />
              <div className="brand-name">Transport Emission Monitor</div>
            </div>
          )}
          <button
            type="button"
            className="aside-toggle"
            onClick={() => setState({ sidebarOpen: !open })}
            title={open ? 'Hide sidebar' : 'Show sidebar'}
            aria-label={open ? 'Close sidebar' : 'Open sidebar'}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
              <path d="M6 2.5v11" />
            </svg>
          </button>
        </div>
        {!open && (
          <nav className="nav-group" style={{ alignItems: 'center' }}>
            {GROUPS.flatMap(g => g.items).map(k => (
              <button
                key={k}
                type="button"
                className={'nav-btn' + (state.nav === k ? ' on' : '')}
                style={{ width: 32, justifyContent: 'center', padding: 0 }}
                title={PAGES[k].label}
                aria-label={PAGES[k].label}
                aria-current={state.nav === k ? 'page' : undefined}
                onClick={() => selectNav(k)}
              >
                <NavIcon k={k} />
              </button>
            ))}
          </nav>
        )}
        {open && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', flex: 1, minHeight: 0 }}>
            <div className="brand-scope pretty">Bengaluru · Outer Ring Road, Marathahalli to Central Silk Board</div>

            <nav style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
              {GROUPS.map(g => (
                <div key={g.label} className="nav-group">
                  <div className="nav-group-label">{g.label}</div>
                  {g.items.map(k => (
                    <button
                      key={k}
                      type="button"
                      className={'nav-btn' + (state.nav === k ? ' on' : '')}
                      aria-current={state.nav === k ? 'page' : undefined}
                      onClick={() => selectNav(k)}
                    >
                      <NavIcon k={k} />
                      <span style={{ flex: 1, textAlign: 'left' }}>{PAGES[k].label}</span>
                      {k === 'traffic' && <span className="nav-live">Live</span>}
                    </button>
                  ))}
                </div>
              ))}
            </nav>

            <div className="run-card">
              <div className="meta">Model run</div>
              <div className="run-id">{v.runId}</div>
              <div className="small pretty" style={{ marginTop: 4 }}>{v.leverStatus}</div>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
