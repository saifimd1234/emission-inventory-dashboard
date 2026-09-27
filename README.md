# Indian Transport Emission Monitor

**Live site → https://saifimd1234.github.io/emission-inventory-dashboard/**

A working build of the Claude Design mock-ups in `Map planning with city junctions/` (admin v2), plus a new **QGIS map** page that grids road-network and junction emissions over Bengaluru.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production bundle in dist/
npm run fetch-roads   # re-download the OSM road network (optional)
```

The **TomTom traffic** page needs a TomTom Traffic API key. Copy `.env.example` to
`.env.local` (git-ignored) and set `VITE_TOMTOM_API_KEY`, then restart `npm run dev`.
Without a key the page asks for one and keeps it in that browser only.

## Deploying

Deployment is automatic: every push to `main` triggers
`.github/workflows/deploy.yml`, which typechecks, builds, and publishes `dist/`
to GitHub Pages. The live URL updates a minute or so after the run goes green.

For the TomTom page on the live site, add the key as a repository secret named
`TOMTOM_API_KEY` (Settings → Secrets and variables → Actions); the workflow passes it
to the build. A static site ships its key to the browser, so anyone can read it from
the bundle — keep it on a plan with a daily cap, and restrict it to the site's domain
if your TomTom account allows it.

Builds set Vite's `base` to `/emission-inventory-dashboard/` so assets resolve
under the project subpath. Data files are fetched through `import.meta.env.BASE_URL`,
so nothing needs to change when running locally at the root.

## Pages

| Sidebar | What it does |
|---|---|
| Dashboard | KPIs, source apportionment, corridor cell map, hotspot ranking, cell × hour inventory |
| Control levers | Fleet levers and engine conversions; re-runs the model |
| **QGIS map** | City emission grid — see below |
| **TomTom traffic** | Live congestion, vehicles and emission on the same grid — see below |
| Emission factors / Activity data | Constants and assumptions |

## QGIS map — how the overlay is built

The grid is a square in a local metric CRS (`+proj=eqc +lat_ts=12.9716 +lon_0=77.5946`), so every cell is an exact square in metres. Defaults: 40 × 40 km, 200 m cells (200 × 200 = 40,000 cells). Both are sliders (10–60 km, 50 m–1 km).

1. **Road line source** — each OSM road (motorway → tertiary) is sampled every ≤ 30 m and its length is added to the cell it crosses:
   `E_road(cell) = Σ ℓ · V_roadclass · s_class · EF_class · J · h`
   `V` is the peak-hour volume for the road class (halved per carriageway on divided roads), `s` the vehicle split for that road class, `EF` the fleet-weighted factor from the dashboard's Vahan mix (and levers, if applied), `h` the diurnal index. `J = 1 + 0.6 · Σ (V_j / 8000) · exp(−d² / 2·1000²)` lifts volume near busy junctions.
2. **Junction point source** — idling and re-acceleration at each tracked junction:
   `E_j = Σ V_j · s_j,class · EF_class · 0.35 km · CF_pollutant · congestion · h`, spread over the approaches with σ = 120 m.
3. **Spread to neighbours** — `C = λ·E + (1 − λ)·(E ⊛ Gaussian_σ)`, with σ scaled per pollutant and an optional downwind tail for wind. The kernel is normalised, so load is moved, never created: **junction cell > road cell > nearby blocks**, fading with distance.
4. **Colour** — log scale over three decades below the busiest cell, green → yellow → orange → red → maroon.

**Control levers on the map.** The Scenario tab beside the map carries the same levers as the Control levers page (they share state), plus a traffic % slider per vehicle class. Moving one re-runs the grid with the new fleet and counts; the no-lever map is run alongside and colours are held to it, so a cut in traffic visibly lightens the map. **Show → Change vs no levers** switches to a diverging map (green lower, grey unchanged, red higher).

**Grid or Smooth.** Grid draws hard cells with outlines; Smooth drops the cell outlines and frame, blurs the displayed field by up to 3 cells (the smoothness slider) and interpolates between cell centres. Statistics always use the unsmoothed cells.

The toolbar picks the **pollutant** (PM2.5 default) and **vehicle type**. Each class has its own road-class split, so 2-wheelers light up the collectors while HCVs follow the NH and ORR. **Compare cell sizes** re-runs the model at 50 m–1 km and shows how the peak and hotspot area move with resolution.

All model constants are in `src/gis/params.ts` and `public/data/junctions.json` — placeholders in the shape of the real survey; replace them when the counts land. The engine runs in a Web Worker (`src/gis/engine.ts`).

## TomTom traffic — congestion, vehicles and emission

Same grid as the QGIS map (40 × 40 km, 200 m cells by default), filled from live TomTom
traffic instead of assumed volumes. The engine runs in `src/traffic/` (a Web Worker).

1. **Speed and congestion.** TomTom vector flow tiles give every road segment its current
   speed (absolute style, km/h) and its speed against free flow `r` (relative style). Each
   segment is clipped to its tile and sampled into the cells it crosses, by road class:
   **primary** (TomTom FRC 0–2: NH, ORR, arterials), **secondary** (FRC 3–4) and
   **tertiary** (FRC 5–7). *Main roads* fetches zoom-12 tiles (~50 requests for the
   default grid); *All roads* fetches zoom 13 (~160) and adds local streets.
2. **Number of vehicles.** TomTom reports speed, not counts. Flow per direction comes off
   a Greenshields speed–flow curve, `q = C · 4r(1 − r)`, with `C` = lanes × PCU per lane
   and a floor on the free branch (slider). PCU → vehicles with the road class's vehicle
   split and IRC:106 PCU factors. *Road-class counts* uses the QGIS map's volumes instead.
3. **Emission = vehicles × vehicle-km × emission factor**, for the dashboard's six vehicle
   classes and their fleet-weighted factors (levers apply):
   - **Fixed factor — the total:** `E = Σ_c VKT_c · EF_c`
   - **Speed-based:** `E = Σ_c VKT_c · EF_c · SCF(v)`, with `SCF(v) = f(v)/f(25)`,
     `f(v) = a/v + 1 + b·v²` per pollutant — stop-go traffic below 25 km/h raises the
     factor, free-running traffic lowers it.

The map shows congestion, speed, vehicle-km, vehicles on the road, emission, or the
speed effect (speed-based ÷ fixed − 1). Tables break it down by primary / secondary /
tertiary road and by vehicle class; clicking a cell also asks TomTom's flow-segment
service for the road under the click. The metric exports as `.asc` for QGIS and the
road-class table as CSV. Constants (lanes, capacities, PCU, SCF curves) are
placeholders in `src/traffic/params.ts`.

## Opening the grid in QGIS

1. On the QGIS map page, click **Grid raster (.asc + .prj)** and **Junctions (.geojson)**.
2. In QGIS: *Plugins → Python Console → Show Editor*, open `qgis/load_emission_grid.py`, click Run.

The script sets the CRS, applies the same log colour ramp, builds cell outlines with the value attached (zonal statistics), and loads the OSM roads and junctions.

## Data

- Road network © OpenStreetMap contributors, ODbL — `public/data/bengaluru-roads.json`, 60 × 60 km around the city centre.
- Junction positions are snapped to the nearest arterial (≤ 250 m) at load time.
- Traffic flow © TomTom, fetched live in the browser with your key.
- Every number is a placeholder in the shape of the real model — modelled, not measured, transport only.
