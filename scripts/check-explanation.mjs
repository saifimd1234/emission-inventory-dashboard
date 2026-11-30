/* Reproducible, offline evidence for the professor guide. No API keys or calls. */
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL) {
      const url = new URL(specifier, context.parentURL);
      if (!/\.[a-z]+$/i.test(url.pathname) && existsSync(fileURLToPath(url) + '.ts')) return { url: url.href + '.ts', shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('.ts')) return {
      format: 'module', shortCircuit: true,
      source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8').replaceAll('import.meta.env.', '({}).'), { mode: 'transform' })
    };
    return next(url, context);
  }
});

const { fleet, emit, fleetEF, NO_LEVERS } = await import('../src/model/inventory.ts');
const { initialState, buildView } = await import('../src/model/buildView.ts');
const { gridGeom, gridBounds, toLatLng } = await import('../src/gis/projection.ts');
const { tilesFor } = await import('../src/traffic/tomtom.ts');
const { TrafficEngine } = await import('../src/traffic/engine.ts');
const { GridEngine, blur } = await import('../src/gis/engine.ts');
const { CLASS_KEYS } = await import('../src/gis/params.ts');
const baseline = fleet(NO_LEVERS);
const ef = Object.fromEntries(CLASS_KEYS.map(c => [c, fleetEF(baseline, c, 'pm25')]));
const view = buildView({ ...initialState, hourOverride: 18 }, () => {});
const near = (a, b, label) => assert.ok(Math.abs(a - b) <= Math.max(1e-4, Math.abs(b) * 1e-5), `${label}: ${a} vs ${b}`);
const sum = xs => xs.reduce((a, b) => a + b, 0);
const defaultGrid = gridGeom(40, 200, 600);
assert.equal(defaultGrid.n, 200);
assert.equal(gridGeom(40, 50, 600).n * 50, 30000);
near(emit(baseline, 'pm25').allCount, 53650, 'baseline corridor vehicles');
near(view.cal * emit(baseline, 'pm25').total, 548, 'dashboard calibration');

// Two synthetic roads, each 800 m, carrying identical traffic. No claim of live measurement.
const flat = (x0, x1, y) => [x0, x1].flatMap(x => toLatLng(x, y).map(v => Math.round(v * 1e5)));
const roads = { ways: [[2, flat(-900, -100, 100), 'Example NH', 'NH44'], [2, flat(100, 900, -100), 'Example local']] };
const segs = r => {
  const s = { xy: [], type: [], level: [], dirs: [], closed: [] };
  for (const [x0, x1, y] of [[-900, -100, 100], [100, 900, -100]]) {
    for (let x = x0; x < x1; x += 100) {
      s.xy.push(x, y, x + 100, y); s.type.push(2); s.level.push(r); s.dirs.push(1); s.closed.push(0);
    }
  }
  return s;
};
const abs = segs(30);
const traffic = new TrafficEngine();
traffic.setRoads(roads);
traffic.setSource('tomtom', [segs(0.6)], [abs]);
const params = {
  domainKm: 10, cellM: 200, species: 'pm25', vehicle: 'all', ef,
  classScale: Object.fromEntries(CLASS_KEYS.map(c => [c, 1])), area: null,
  metric: 'emission', source: 'tomtom', network: 'tomtom',
  weights: { tomtom: 1, here: 1, mapbox: 1, google: 1 }
};
const result = traffic.compute(1, params);
near(sum(result.fields.emission), result.total, 'cell sum = total');
near(sum(result.groups.map(g => g.emission)), result.total, 'road groups = total');
near(sum(result.classes.map(c => c.emission)), result.total, 'vehicle groups = total');
near(sum(result.groups.map(g => g.share)), 1, 'road shares sum to 1');
near(traffic.compute(2, { ...params, cellM: 1000 }).total, result.total, 'same footprint, different cells');
traffic.setSource('here', [segs(0.8)], []);
const aggregate = traffic.compute(3, { ...params, source: 'aggregated' });
near(aggregate.sources.find(s => s.id === 'here').coverage, 1, 'synthetic overlapping coverage');
assert.ok(aggregate.total < result.total, 'r=.7 blended traffic has lower flow than r=.6');
const fallback = traffic.compute(4, { ...params, source: 'google' });
assert.equal(fallback.missing, true);
near(fallback.total, result.total, 'missing chosen source falls back to network');
const grid = new GridEngine(roads, []);
const model = {
  domainKm: 10, cellM: 200, species: 'pm25', vehicle: 'all', ef, classScale: params.classScale,
  hourFactor: 1, congestion: 1, sigmaM: 400, windSpeed: 0, windDir: 240,
  localShare: .35, layer: 'dispersed', roads: true, junctions: false
};
const display = { scale: 'log', perKm2: false, lockScale: true, display: 'load', appearance: 'grid', smoothness: .4 };
const g1 = grid.compute(1, model, null, display);
const g2 = grid.compute(2, model, null, { ...display, appearance: 'smooth' });
near(g1.stats.peak, g2.stats.peak, 'smoothing leaves KPI peak unchanged');
assert.ok(g1.values.some((v, i) => Math.abs(v - g2.values[i]) > 1e-4), 'smooth display values do change');
const edge = new Float32Array(25); edge[0] = 1;
assert.ok(sum(blur(edge, 5, 1)) < 1, 'zero padding loses in-domain mass at edges');

const roadFile = JSON.parse(readFileSync(new URL('../public/data/bengaluru-roads.json', import.meta.url), 'utf8'));
const junctionFile = JSON.parse(readFileSync(new URL('../public/data/junctions.json', import.meta.url), 'utf8'));
const evidence = {
  basis: 'Offline checks against working-tree code; synthetic traffic, no provider requests.',
  corridor: { vehiclesPerHour: emit(baseline, 'pm25').allCount, rawPm25GPerHour: emit(baseline, 'pm25').total, calibration: view.cal, displayedPm25GPerHour: 548, baselineEF: ef },
  roadData: { fetched: roadFile.fetched, ways: roadFile.ways.length, junctions: junctionFile.junctions.length },
  defaultTiles: [12, 13].map(z => ({ z, tiles: tilesFor(gridBounds(defaultGrid), z).length, tomtomRequests: tilesFor(gridBounds(defaultGrid), z).length * 2 })),
  cellSizes: [50, 75, 100, 200, 500, 1000].map(cellM => {
    const t = gridGeom(40, cellM, 600), g = gridGeom(40, cellM, 1200);
    return { cellM, trafficN: t.n, trafficActualKm: t.n * cellM / 1000, cityN: g.n, cityActualKm: g.n * cellM / 1000 };
  }),
  synthetic: { total: result.total, aggregatedTotal: aggregate.total, checksPassed: ['cell/class/road totals reconcile', 'fixed-footprint resolution preserves emission', 'congestion aggregation changes flow', 'missing-source fallback', 'smooth appearance changes values but not KPIs', 'edge blur loses in-domain mass'] }
};
writeFileSync(new URL('../docs/explanation-evidence.json', import.meta.url), JSON.stringify(evidence, null, 2) + '\n');
console.log(JSON.stringify(evidence, null, 2));
