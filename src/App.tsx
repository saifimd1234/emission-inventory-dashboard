import { useCallback, useEffect, useMemo, useState } from 'react';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import DashboardPage from './pages/DashboardPage';
import LeversPage from './pages/LeversPage';
import EmissionFactorsPage from './pages/EmissionFactorsPage';
import ActivityPage from './pages/ActivityPage';
import GisMapPage from './pages/GisMapPage';
import TrafficPage from './pages/TrafficPage';
import { buildView, initialState, PAGES, type AppState, type NavKey } from './model/buildView';

export type SetState = (patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void;

/* Each page has its own hash route (#/traffic), so a page can be linked and
   reloaded where it was. */
const navFromHash = (): NavKey | null => {
  const k = window.location.hash.replace(/^#\/?/, '');
  return k in PAGES ? (k as NavKey) : null;
};

export default function App() {
  /* On a phone the sidebar is a drawer, so it starts closed there. */
  const [state, setRaw] = useState<AppState>(() => ({
    ...initialState, nav: navFromHash() ?? initialState.nav, sidebarOpen: window.innerWidth > 768
  }));
  const setState: SetState = useCallback(
    patch => setRaw(s => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) })),
    []
  );

  useEffect(() => {
    const clock = setInterval(() => setState({ now: Date.now() }), 60000);
    return () => clearInterval(clock);
  }, [setState]);

  useEffect(() => {
    window.scrollTo(0, 0);
    if (navFromHash() !== state.nav) window.history.replaceState(null, '', '#/' + state.nav);
    document.title = PAGES[state.nav].title + ' · Bengaluru transport emissions';
  }, [state.nav]);

  useEffect(() => {
    const onHash = () => { const k = navFromHash(); if (k) setState({ nav: k }); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [setState]);

  const v = useMemo(() => buildView(state, setState), [state, setState]);

  return (
    <div className="app">
      <Sidebar state={state} setState={setState} v={v} />
      <div className="main-col">
        <Header state={state} setState={setState} v={v} />
        <main className="page">
          {state.nav === 'dashboard' && <DashboardPage state={state} setState={setState} v={v} />}
          {state.nav === 'levers' && <LeversPage v={v} />}
          {state.nav === 'gis' && <GisMapPage state={state} setState={setState} v={v} />}
          {state.nav === 'traffic' && <TrafficPage state={state} setState={setState} v={v} />}
          {state.nav === 'ef' && <EmissionFactorsPage v={v} />}
          {state.nav === 'activity' && <ActivityPage v={v} />}
          <p className="meta pretty" style={{ margin: 'var(--space-6) 0 0', paddingTop: 'var(--space-4)', borderTop: '1px solid var(--color-divider)', fontSize: 12, maxWidth: 1000, lineHeight: 1.4 }}>
            Every number on this page is a placeholder in the shape of the real model. Figures are modelled, not measured at the tailpipe, and cover transport only.
          </p>
        </main>
      </div>
    </div>
  );
}
