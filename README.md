# Indian Transport Emission Monitor

**Live site → https://saifimd1234.github.io/emission-inventory-dashboard/**

A working build of the Claude Design mock-ups in `Map planning with city junctions/` (admin v2), plus a new **QGIS map** page that grids road-network and junction emissions over Bengaluru.

For a complete explanation with flowcharts, worked KPI examples, map-layer order,
API aggregation, assumptions and tile-size effects, read the
[professor guide](docs/professor-guide.md) or open
[the printable HTML guide](public/project-explained.html) in a browser.
The guide follows the current code and identifies older descriptions below that
no longer match it (including the former 60/20/20 road allocation).

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production bundle in dist/
npm run fetch-roads   # re-download the OSM road network (optional)
python scripts/build-safar.py   # rebuild the SAFAR grids from data/ (needs pandas, openpyxl)
```

The **TomTom traffic** page needs a TomTom Traffic API key. Copy `.env.example` to
`.env.local` (git-ignored) and set `VITE_TOMTOM_API_KEY`, then restart `npm run dev`.
Without a key the page asks for one and keeps it in that browser only.

Congestion can also come from HERE, Mapbox or Google, or an aggregate of all of them —
pick it under **Congestion source** on the page. Each needs its own key
(`VITE_HERE_API_KEY`, `VITE_MAPBOX_TOKEN`, `VITE_GOOGLE_MAPS_API_KEY`); see
[docs/congestion-data-sources.md](docs/congestion-data-sources.md) for where to get them,
their free tiers, and how the choice changes the emission.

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
| **SAFAR inventory** | SAFAR 2018 all-sector PM2.5 / PM10 grids (India 10 km, Delhi NCR 400 m) — see below |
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

## TomTom traffic — emission by vehicle type and road type

Same grid as the QGIS map (40 × 40 km, 200 m cells by default). The area is the whole
grid or a box drawn on the map. The engine runs in `src/traffic/` (a Web Worker).

1. **Vehicles from TomTom traffic.** TomTom's vector flow tiles give the speed and
   congestion on every road segment. TomTom does not publish vehicle counts or vehicle
   types, so vehicles are estimated from that traffic: a Greenshields speed–flow curve,
   `q = C · 4r(1 − r)` (`r` = current / free-flow speed, `C` = lanes × PCU per lane), split
   into the dashboard's six vehicle types with the vehicle mix for that kind of road and
   IRC:106 PCU factors. *Main roads* fetches zoom-12 tiles (~50 requests for the default
   grid); *All roads* fetches zoom 13 (~160).
2. **Total emission:** `E = Σ N × VKT × EF` over the vehicle types (2W, car, 3W, LCV, bus,
   HCV) — vehicles on the road × km each travels in the hour × the type's emission factor,
   which is constant per type (the dashboard's).
3. **Split by road type**, by designation from each road's OpenStreetMap route number:
   **primary** = national highways (NH, NE), **secondary** = state and district highways
   (SH, MDR, ODR), **tertiary** = every other road. Default shares 60 / 20 / 20; each
   type's part ÷ its road length = emission per km. A type with no road in the area passes
   its share to the others in proportion.
4. **Grid:** each cell gets its length of each road type × that type's emission per km.
   Clicking a road gives the emission on that whole road in the area (e.g. all of NH 44)
   and TomTom's live traffic on it.

Tables give emission by vehicle type and by road type; the map shows emission, road type,
vehicles or congestion. The map exports as `.asc` for QGIS and the tables as CSV. Constants
(lanes, capacities, vehicle mix, PCU, shares) are placeholders in `src/traffic/params.ts`.

## SAFAR inventory — the all-sector baseline

The four SAFAR workbooks in `data/` (India 10 km and Delhi NCR 400 m, PM2.5 and PM10, base year 2018,
tonnes per cell per year) are converted by `scripts/build-safar.py` into `public/data/safar/`:
one little-endian Float32 file per dataset, laid out `[sector][row][col]`, row 0 the southern
cell centre, plus `index.json` with each grid's origin, step and sector totals. The workbooks'
TOTAL column is dropped (it equals the sector sum to within rounding). Sectors: transport,
road dust, industry, thermal power plants, residential, other.

The page draws the grid one pixel per cell, resampled to Mercator rows so cells stay on their
latitude, and lets you switch sectors off, scale transport (optionally with road dust following
it), colour by emission, main source or transport share, and show per cell or per km². Totals and
hotspots follow the map view. For Delhi NCR it compares the 400 m totals with the 10 km cells
over the same box, which disagree a lot by sector (industry most of all).

The transport slider is the coupling point for the live model: hold the other sectors at their
2018 values and replace the transport layer with the TomTom page's per-cell emission, regridded.

## Opening the grid in QGIS

1. On the QGIS map page, click **Grid raster (.asc + .prj)** and **Junctions (.geojson)**.
2. In QGIS: *Plugins → Python Console → Show Editor*, open `qgis/load_emission_grid.py`, click Run.

The script sets the CRS, applies the same log colour ramp, builds cell outlines with the value attached (zonal statistics), and loads the OSM roads and junctions.

## Data

- Road network © OpenStreetMap contributors, ODbL — `public/data/bengaluru-roads.json`, 60 × 60 km around the city centre, with each road's route number (`ref`) for the TomTom page's road types.
- Junction positions are snapped to the nearest arterial (≤ 250 m) at load time.
- Traffic flow © TomTom, fetched live in the browser with your key.
- Every number is a placeholder in the shape of the real model — modelled, not measured, transport only — except on the SAFAR inventory page, which shows the SAFAR (IITM Pune) 2018 gridded inventory as supplied in `data/`.
