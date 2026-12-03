import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import DashboardPage from './pages/DashboardPage';
import LeversPage from './pages/LeversPage';
import EmissionFactorsPage from './pages/EmissionFactorsPage';
import ActivityPage from './pages/ActivityPage';
import GisMapPage from './pages/GisMapPage';
import TrafficPage from './pages/TrafficPage';
import IndiaPage from './pages/IndiaPage';
import SafarPage from './pages/SafarPage';
import SafarLivePage from './pages/SafarLivePage';
import { CITIES, DEFAULT_CITY, isCityId, type CityId } from './data/cities';
import { selectCity } from './data/selectCity';
import { buildView, initialState, PAGES, type AppState, type NavKey } from './model/buildView';

export type SetState = (patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void;

/* Each page has its own hash route, so a page can be linked and reloaded
   where it was: #/india (all cities), #/<city>/india (India map drilled into
   that city), #/<city>/<page> (e.g. #/del/traffic). #/<page> is Bengaluru. */
interface Route { nav: NavKey; city: CityId | null }
const routeFromHash = (): Route | null => {
  const parts = window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts.length === 1 && parts[0] in PAGES) return { nav: parts[0] as NavKey, city: null };
  if (parts.length === 2 && isCityId(parts[0]) && parts[1] in PAGES) return { nav: parts[1] as NavKey, city: parts[0] };
  return null;
};
const hashOf = (s: AppState) =>
  s.nav === 'india' ? (s.focus ? `#/${s.city}/india` : '#/india') : s.nav === 'safar' || s.nav === 'safarlive' ? `#/${s.nav}` : `#/${s.city}/${s.nav}`;
const fromRoute = (r: Route): Partial<AppState> => {
  const city = r.city ?? (r.nav === 'india' ? null : DEFAULT_CITY);
  return city
    ? { nav: r.nav, city, focus: r.nav === 'india', selected: CITIES[city].defaultJunction }
    : { nav: r.nav, focus: false };
};

export default function App() {
  /* On a phone the sidebar is a drawer, so it starts closed there. */
  const [state, setRaw] = useState<AppState>(() => {
    const r = routeFromHash();
    return { ...initialState, ...(r ? fromRoute(r) : {}), sidebarOpen: window.innerWidth > 768 };
  });
  const setState: SetState = useCallback(
    patch => setRaw(s => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) })),
    []
  );

  useEffect(() => {
    const clock = setInterval(() => setState({ now: Date.now() }), 60000);
    return () => clearInterval(clock);
  }, [setState]);

  useEffect(() => { window.scrollTo(0, 0); }, [state.nav]);
  useEffect(() => {
    const h = hashOf(state);
    if (window.location.hash !== h) window.history.replaceState(null, '', h);
    document.title = PAGES[state.nav].title + (state.nav === 'safar' ? ' · India, Delhi NCR and Mumbai' : state.nav === 'safarlive' ? ' · SAFAR + live TomTom' : state.nav === 'india' && !state.focus ? ' · Transport emissions' : ' · ' + CITIES[state.city].name + ' transport emissions');
  }, [state.nav, state.city, state.focus]);

  useEffect(() => {
    const onHash = () => {
      const r = routeFromHash();
      if (r) setState(s => (hashOf(s) === window.location.hash ? {} : fromRoute(r)));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [setState]);

  /* Every city-dependent module follows state.city; the pages below are keyed
     by city, so maps and workers restart on the new city's data. */
  selectCity(state.city);
  const v = useMemo(() => { selectCity(state.city); return buildView(state, setState); }, [state, setState]);

  return (
    <div className="app">
      <Sidebar state={state} setState={setState} v={v} />
      <div className="main-col">
        <Header state={state} setState={setState} v={v} />
        <main className="page">
          {/* Not keyed by city: the India map flies between cities. */}
          {state.nav === 'india' && <IndiaPage state={state} setState={setState} />}
          {state.nav === 'safar' && <SafarPage />}
          {state.nav === 'safarlive' && <SafarLivePage />}
          <Fragment key={state.city}>
          {state.nav === 'dashboard' && <DashboardPage state={state} setState={setState} v={v} />}
          {state.nav === 'levers' && <LeversPage v={v} />}
          {state.nav === 'gis' && <GisMapPage state={state} setState={setState} v={v} />}
          {state.nav === 'traffic' && <TrafficPage state={state} setState={setState} v={v} />}
          {state.nav === 'ef' && <EmissionFactorsPage v={v} />}
          {state.nav === 'activity' && <ActivityPage v={v} />}
          </Fragment>
          <p className="meta pretty" style={{ margin: 'var(--space-6) 0 0', paddingTop: 'var(--space-4)', borderTop: '1px solid var(--color-divider)', fontSize: 12, maxWidth: 1000, lineHeight: 1.4 }}>
            {state.nav === 'safarlive'
              ? 'Every sector but transport is the SAFAR (IITM Pune) inventory for base year 2018, as an average-hour rate. Transport in the live cells is modelled from live TomTom traffic with placeholder vehicle estimates and emission factors, not measured.'
              : state.nav === 'safar'
              ? 'Gridded emissions on this page are the SAFAR (IITM Pune) inventory for base year 2018, as supplied, in tonnes per grid cell per year. They are annual totals with no hour-by-hour variation, and they cover every sector, not transport alone.'
              : 'Every number on this page is a placeholder in the shape of the real model. Figures are modelled, not measured at the tailpipe, and cover transport only.'}
            {' '}<a href={`${import.meta.env.BASE_URL}project-explained.html`} target="_blank" rel="noreferrer">How this dashboard works: calculations, map layers and assumptions</a>.
          </p>
        </main>
      </div>
    </div>
  );
}
