import type { SetState } from '../App';
import { PAGES, type AppState, type NavKey, type View } from '../model/buildView';

const GROUPS: { label: string; items: NavKey[] }[] = [
  { label: 'Analysis', items: ['dashboard', 'levers'] },
  { label: 'Geospatial', items: ['gis', 'traffic'] },
  { label: 'Constants and assumptions', items: ['ef', 'activity'] }
];

export default function Sidebar({ state, setState, v }: { state: AppState; setState: SetState; v: View }) {
  const open = state.sidebarOpen;
  const selectNav = (k: NavKey) => {
    setState({ nav: k, ...(typeof window !== 'undefined' && window.innerWidth < 768 ? { sidebarOpen: false } : {}) });
  };

  return (
    <>
      <div
        className={'aside-backdrop' + (open ? ' active' : '')}
        onClick={() => setState({ sidebarOpen: false })}
        aria-hidden="true"
      />
      <aside className={'aside ' + (open ? 'open' : 'closed')} aria-label="Main Navigation">
        <button
          type="button"
          className="aside-toggle"
          style={{ alignSelf: open ? 'flex-end' : 'center' }}
          onClick={() => setState({ sidebarOpen: !open })}
          title={open ? 'Hide sidebar' : 'Show sidebar'}
          aria-label={open ? 'Close sidebar' : 'Open sidebar'}
        >
          {open ? '«' : '»'}
        </button>
        {open && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)', flex: 1, minHeight: 0 }}>
            <div>
              <div style={{ font: '600 11px/1 var(--font-heading)', letterSpacing: '.14em', textTransform: 'uppercase', color: 'var(--color-accent-700)' }}>
                Restricted access
              </div>
              <div style={{ font: '700 17px/1.2 var(--font-heading)', letterSpacing: '.01em', marginTop: 8 }}>
                INDIAN TRANSPORT<br />EMISSION MONITOR
              </div>
              <div className="pretty" style={{ fontSize: 11.5, color: 'var(--color-neutral-700)', marginTop: 6, lineHeight: 1.35 }}>
                Outer Ring Road · Marathahalli to Central Silk Board
              </div>
            </div>

            <nav style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              {GROUPS.map(g => (
                <div key={g.label} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--color-neutral-700)', padding: '0 0 4px 2px' }}>
                    {g.label}
                  </div>
                  {g.items.map(k => (
                    <button
                      key={k}
                      type="button"
                      className={'nav-btn' + (state.nav === k ? ' on' : '')}
                      onClick={() => selectNav(k)}
                    >
                      <span className="nav-dot" />
                      <span style={{ flex: 1, textAlign: 'left' }}>{PAGES[k].label}</span>
                      {k === 'gis' && <span className="nav-badge">Grid</span>}
                      {k === 'traffic' && <span className="nav-badge">Live</span>}
                    </button>
                  ))}
                </div>
              ))}
            </nav>

            <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', borderTop: '1px solid var(--color-divider)', paddingTop: 'var(--space-3)' }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '.09em', textTransform: 'uppercase', color: 'var(--color-neutral-700)' }}>
                  Model run
                </div>
                <div style={{ font: '600 14px/1 var(--font-heading)', marginTop: 4 }}>{v.runId}</div>
              </div>
              <div className="pretty" style={{ fontSize: 11.5, color: 'var(--color-neutral-700)', lineHeight: 1.35 }}>
                {v.leverStatus}
              </div>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
