import type { SetState } from '../App';
import { PAGES, type AppState, type NavKey, type View } from '../model/buildView';

const GROUPS: { label: string; items: NavKey[] }[] = [
  { label: 'Analysis', items: ['dashboard', 'levers'] },
  { label: 'Geospatial', items: ['gis'] },
  { label: 'Constants and assumptions', items: ['ef', 'activity'] }
];

export default function Sidebar({ state, setState, v }: { state: AppState; setState: SetState; v: View }) {
  const open = state.sidebarOpen;
  return (
    <aside className={'aside ' + (open ? 'open' : 'closed')}>
      <button type="button" className="aside-toggle" style={{ alignSelf: open ? 'flex-end' : 'center' }}
        onClick={() => setState({ sidebarOpen: !open })} title={open ? 'Hide sidebar' : 'Show sidebar'}>
        {open ? '«' : '»'}
      </button>
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', flex: 1, minHeight: 0 }}>
          <div>
            <div style={{ font: '600 9.5px/1 var(--font-heading)', letterSpacing: '.16em', textTransform: 'uppercase', color: 'var(--color-accent-700)' }}>Restricted access</div>
            <div style={{ font: '600 15px/1.2 var(--font-heading)', letterSpacing: '.01em', marginTop: 8 }}>INDIAN TRANSPORT<br />EMISSION MONITOR</div>
            <div className="pretty" style={{ fontSize: 10.5, color: 'var(--color-neutral-600)', marginTop: 6 }}>Outer Ring Road · Marathahalli to Central Silk Board</div>
          </div>

          <nav style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            {GROUPS.map(g => (
              <div key={g.label} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <div style={{ fontSize: 9, letterSpacing: '.13em', textTransform: 'uppercase', color: 'var(--color-neutral-600)', padding: '0 0 5px 2px' }}>{g.label}</div>
                {g.items.map(k => (
                  <button key={k} type="button" className={'nav-btn' + (state.nav === k ? ' on' : '')} onClick={() => setState({ nav: k })}>
                    <span className="nav-dot" />
                    <span style={{ flex: 1, textAlign: 'left' }}>{PAGES[k].label}</span>
                    {k === 'gis' && <span className="nav-badge">Grid</span>}
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', borderTop: '1px solid var(--color-divider)', paddingTop: 'var(--space-4)' }}>
            <div>
              <div style={{ fontSize: 9, letterSpacing: '.11em', textTransform: 'uppercase', color: 'var(--color-neutral-600)' }}>Model run</div>
              <div style={{ font: '600 13px/1 var(--font-heading)', marginTop: 4 }}>{v.runId}</div>
            </div>
            <div className="pretty" style={{ fontSize: 10, color: 'var(--color-neutral-600)' }}>{v.leverStatus}</div>
          </div>
        </div>
      )}
    </aside>
  );
}
