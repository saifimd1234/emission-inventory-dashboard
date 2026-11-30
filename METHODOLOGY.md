# Methodology — Bengaluru Transport Emission Dashboard

Data ingestion → vehicle estimation → emission → grid → KPI cards, as implemented in this repository.

**Scope of this document.** It describes the code as it is in the working tree (`src/traffic/*`, `src/gis/*`, `src/model/*`, `src/data/*`, `scripts/fetch-roads.mjs`). The multi-source congestion code (`src/traffic/providers.ts`, `sources.ts`) is uncommitted at the time of writing.

**Status of the numbers.** Every vehicle count, fleet mix, emission factor, road capacity, road-class volume and split in the code is marked in the source as a *placeholder in the shape of the real model*. Only two items carry a citation in the code (IRC:106 PCU factors, Greenshields speed–flow curve). Both were checked against the original documents for this report; the findings are in §6.3 and §6.4. §10 lists the status of every constant.

Notation: `r` = speed ratio (current ÷ free-flow speed), `ℓ` = road length (km), `N` = vehicles on the road, `VKT` = km each vehicle travels in the hour, `EF` = emission factor (g/km), `E` = emission (g/hr).

---

## 1. Pipeline

```
Overpass API ──► OSM road network (public/data/bengaluru-roads.json, static file)
                      │  length ℓ, designation (NH / SH-MDR-ODR / other) per way
TomTom vector flow ──►│  speed ratio r, speed v, TomTom road type, closure, per segment (live, per load)
tiles (z12 or z13)    │
                      ▼
        §6 vehicles per segment: Greenshields flow × IRC:106 PCU × vehicle mix → vehicle-km by type
                      ▼
        §8.1 E_cell = Σ_type vehicle-km_type,cell × EF_type   (each cell from its own segments)
                      ▼
        §8.2 E = Σ cells over the chosen area = Σ_type N × VKT × EF  (g/hr)
                      ▼
        §8.3 road-type split: each segment matched to its OSM way → E by NH / SH / other (output)
                      ▼
        §9 map, KPI cards, tables, CSV / .asc export
```

Two pages compute emission differently:

| Page | Activity source | Method |
|---|---|---|
| **TomTom traffic** (`src/traffic/engine.ts`) | Live TomTom speeds → estimated vehicles | Vehicle-km × EF in each cell, added up; road-type split read off the matched segments (§6–§8) |
| **QGIS map** (`src/gis/engine.ts`) | Assumed peak-hour volume per OSM road class, assumed junction counts | Road line source + junction point source + Gaussian spread (§7) |
| **Dashboard / Levers** (`src/model/*`) | Assumed corridor counts (ORR, 1.2 km) | Count × fleet mix × EF × km, scaled to a stated total (§9.1) |

All three share the same emission factors (§5).

---

## 2. Data sources

| Data | Provider | How it is fetched | What is used |
|---|---|---|---|
| Road geometry, class, name, route number | [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL) via the [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) | One-off script `npm run fetch-roads` → static file `public/data/bengaluru-roads.json` (fetched 2026-09-27) | `ℓ` and designation. Not live |
| Speed ratio `r`, speed `v`, road type, closure, one/two-sided flag | [TomTom Traffic API — vector flow tiles](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/vector-flow-tiles) | Browser Web Worker, `GET /traffic/map/4/tile/flow/{relative\|absolute}/{z}/{x}/{y}.pbf` | Everything that drives vehicle estimation |
| Coloured traffic lines on the map | TomTom raster flow tiles (`…/flow/relative/{z}/{x}/{y}.png`) | Leaflet tile layer | **Display only**, never used in the calculation |
| Live speed at a clicked point | TomTom [Flow Segment Data](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/flow-segment-data) | 1 request per map click | Shown in the *Selected road* panel only |
| Other congestion sources (optional) | HERE [Traffic API v7 flow](https://docs.here.com/traffic-api/docs/flow), Mapbox [Traffic v1](https://docs.mapbox.com/data/tilesets/reference/mapbox-traffic-v1/), Google [Routes API traffic on polylines](https://developers.google.com/maps/documentation/routes/traffic_on_polylines) | Same worker, per-source jobs | Rescale `r` per 500 m block (§4.4). Off unless the user picks them |
| Emission factors, fleet mix, class counts, volumes, junction counts | Hard-coded in `src/data/*`, `src/gis/params.ts`, `public/data/junctions.json` | — | Placeholders, no source (§5, §10) |

**Raster vs vector.** The calculation never reads map pixels. It decodes the vector tiles (`.pbf`, [Mapbox Vector Tile](https://github.com/mapbox/vector-tile-spec) format, implemented in `src/traffic/mvt.ts`), where each road segment is a line carrying numeric properties.

**TomTom tile properties used** (per the [TomTom tag reference](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/vector-flow-tiles)):

| Tag | Meaning (TomTom) | Use in code |
|---|---|---|
| `traffic_level`, style `relative` | Fraction 0–1 of free-flow speed | `r` (clamped to ≥ 0.05, ≤ 1) |
| `traffic_level`, style `absolute` | Speed in km/h (requested with `trafficLevelStep=1`) | Cell mean speed `v`, used for `N = vehicle-km ÷ v` |
| `road_type` | Motorway, International road, Major road, Secondary road, Connecting road, Major local road, Local road, Minor local road (+ Non public / Parking road) | Lanes, capacity, vehicle mix (§6). Unlisted values are treated as *Local road* |
| `traffic_road_coverage` | `full` = whole road (one-way road); `one_side` = one side only (two-way road) | Direction multiplier (see §6.5 — verify) |
| `road_closure` | `true` if closed | Segment excluded from vehicles; counted as closed km |

---

## 3. Road network (OpenStreetMap)

**Query** (`scripts/fetch-roads.mjs`): all ways with `highway` ∈ {motorway, trunk, primary, secondary, tertiary} and their `_link` variants, inside a 60 × 60 km box centred on 12.9716° N, 77.5946° E (bbox 12.702–13.241° N, 77.318–77.871° E). Residential, service and unclassified roads are **not** in the file.

**Processing:**
- Geometry simplified with [Douglas–Peucker](https://doi.org/10.3138/FM57-6770-U75U-7727) at 6 m tolerance; coordinates stored as integers × 10⁻⁵° (≈ 1.1 m).
- Each way stores: class (0–4), link flag, one-way flag (`oneway=yes/1/true/-1`, all motorways, roundabouts), name (or `ref`), and the OSM `ref` (route number) when present.
- Dual carriageways are mapped in OSM as two one-way ways; **both are counted** (a divided highway contributes twice its centreline length).

**Contents of the file:** 19,229 ways, 7,323 km (whole 60 × 60 km box). Of these 2,414 ways carry a `ref`.

**In the default 40 × 40 km grid** (computed from the file, 10 m sampling): 4,442 km of road, of which 2,232 km is on one-way ways.

| OSM class | km | National (NH/NE ref) | State/district (SH/MDR/ODR ref) | Other |
|---|---|---|---|---|
| motorway | 178 | 44 | 0 | 134 |
| trunk | 334 | 220 | 0 | 114 |
| primary | 655 | 24 | 201 | 430 |
| secondary | 900 | 0 | 9 | 891 |
| tertiary | 2,286 | 9 | 1 | 2,276 |
| links (all) | 90 | 2 | 0 | 88 |
| **Total** | **4,442** | **299 (6.7 %)** | **211 (4.8 %)** | **3,932 (88.5 %)** |

**Designation rule** (`designation()` in `src/traffic/params.ts`), applied to the OSM `ref` string only:
- *Primary* = `NH`/`NE` followed by a digit (e.g. `NH44;NH48`).
- *Secondary* = `SH` + digit, or `MDR`, or `ODR`.
- *Tertiary* = everything else, including every way with no `ref`.

The tier names are labels used in this app; the OSM highway class is not used for the designation. See §10 for the consequences (the [OSM India tagging page](https://wiki.openstreetmap.org/wiki/India/Tags/Highway) states the NH `ref` should not be used within cities, and the scheme is marked as a proposal).

---

## 4. Traffic ingestion (TomTom)

### 4.1 Tiles
Web-Mercator tile maths ([Slippy map tilenames](https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames)) in `src/traffic/tomtom.ts`. The tiles covering the grid are requested in two styles (relative, absolute).

| Detail | Zoom | Tile width at 13° N | Roads included | Requests for 40 km grid |
|---|---|---|---|---|
| Main roads (default) | 12 | 9.53 km | Arterials down to major local roads | 25 tiles × 2 = 50 |
| All roads | 13 | 4.77 km | Adds local and minor local streets | 81 tiles × 2 = 162 |

Requests depend on grid extent and detail only, never on cell size. Limit: 150 tiles per style. Six requests run in parallel; responses are cached for the session; **Refresh** discards them. Free allowance: 200,000 vector-tile and 200,000 raster-tile requests, 20,000 flow-segment requests per month ([TomTom pricing](https://docs.tomtom.com/pricing)).

### 4.2 Decoding and clipping
Each tile has extent 4096 units (≈ 2.3 m/unit at zoom 12, ≈ 1.2 m at zoom 13). Segments are:
1. clipped to the tile square with [Liang–Barsky](https://en.wikipedia.org/wiki/Line_clipping) so the buffer beyond a tile edge is not counted twice;
2. converted to metres in the grid CRS (§5);
3. stored per segment: endpoints, `road_type` index, `traffic_level`, direction flag, closure flag.

### 4.3 Snapshot
All figures are **one hour at the moment of the fetch** (g/hr), not a daily average. The fetch time range is shown in the status bar and written to the CSV header.

### 4.4 Other congestion sources (optional)
Each source is reduced to the TomTom vocabulary (`r`, road type). TomTom stays the **network** source (it supplies the segments vehicles are estimated on) when it has a key; HERE then Mapbox take over if it has none. Another source — or the weighted aggregate of all — only **rescales `r`**:

```
r' = r × R_source / R_network     on each 500 m block   (R = length-weighted mean r of that source on the block)
```

A source needs ≥ 0.05 direction-km on a block to count there (`MATCH_MIN_KM`). Mappings used:

| Source | Speed ratio | Source of the mapping |
|---|---|---|
| HERE | `min(1, speed ÷ freeFlow)` from the response (both m/s) | Provider fields, [documented](https://docs.here.com/traffic-api/docs/flow) |
| Mapbox | `low 0.85, moderate 0.6, heavy 0.35, severe 0.15` | Category names are [documented](https://docs.mapbox.com/data/tilesets/reference/mapbox-traffic-v1/); the ratios are **placeholders** |
| Google | `NORMAL 0.85, SLOW 0.5, TRAFFIC_JAM 0.2` on probe routes 8 km apart | Category names are [documented](https://developers.google.com/maps/documentation/routes/traffic_on_polylines) without thresholds; the ratios are **placeholders**. Google reports only the routes asked for, so it cannot carry the network |

---

## 5. Grid, projection and length accuracy

**CRS** (`src/gis/projection.ts`): Equidistant Cylindrical, `+proj=eqc +lat_ts=12.9716 +lon_0=77.5946 +datum=WGS84 +units=m`. Forward formulas (spherical, [PROJ eqc](https://proj.org/en/stable/operations/projections/eqc.html)): `x = R·cos(φ_ts)·(λ−λ₀)`, `y = R·(φ−φ₀)`, with `R = 6,378,137 m`.

**Grid:** a square of `n × n` cells, `n = round(extent ÷ cell)`, centred on the city. Defaults 40 km, 200 m → 200 × 200 = 40,000 cells. Extent 10–60 km, cell 50 m–1 km, at most 600 cells per side on the TomTom page (so 50 m cells trim the grid to 30 km).

**Rasterisation:** each segment is walked in steps of `min(cell ÷ 3, 30 m)`; the length of each step goes to the cell containing the step midpoint. Totals are preserved exactly; only the split between neighbouring cells is approximate (≤ half a step at a cell boundary).

**Length accuracy:**

| Error source | Size |
|---|---|
| OSM mapping completeness | Not assessed. Only motorway–tertiary; no residential/service roads |
| Douglas–Peucker simplification | ≤ 6 m off the original line; shortens curves slightly |
| Coordinate rounding | ≈ 1.1 m |
| Projection (spherical `R = a`) | N–S distances ≈ **+0.62 %** long at 13° N (meridional radius there is 6,338.6 km); E–W ≈ −0.02 % |
| TomTom geometry | 4096-unit grid: 2.3 m (z12) / 1.2 m (z13) |
| Cell assignment | ≤ ½ step (≤ 15 m at 200 m cells) at boundaries; none in the totals |

---

## 6. Vehicles per segment (TomTom page)

TomTom publishes speed and congestion, **not vehicle counts or vehicle types**. Vehicles are therefore modelled for each TomTom segment.

### 6.1 Flow from speed (Greenshields)
`src/traffic/engine.ts`, `src/traffic/params.ts`.

```
φ(r) = 4 r (1 − r)                        r ≤ 0.5     (congested branch)
φ(r) = 0.2 + 0.8 · 4 r (1 − r)            r > 0.5     (uncongested branch, with a 20 % floor)

PCU/hr per direction  = lanes × capLane × φ
vehicles/hr           = PCU/hr ÷ PCU̅(mix)            PCU̅ = Σ_class share × PCU_class
vehicle-km/hr         = vehicles/hr × ℓ_segment × directions
vehicle-km by type    = vehicle-km/hr × share_type     (mix of that TomTom road type)
```

Origin: the linear speed–density model of [Greenshields (1935)](https://web.archive.org/web/2026/https://onlinepubs.trb.org/Onlinepubs/hrbproceedings/14/14P1-023.pdf), *A study of traffic capacity*, Proc. Highway Research Board 14(1): 448–477 (paper eq. 1, p. 469). With *v* = *v*<sub>f</sub>(1 − *k*/*k*<sub>j</sub>) and *r* = *v*/*v*<sub>f</sub>, flow *q* = *k*·*v* becomes *q* = *v*<sub>f</sub> *k*<sub>j</sub> *r*(1−*r*), whose maximum is *v*<sub>f</sub>*k*<sub>j</sub>/4; hence *q*/*q*<sub>max</sub> = 4*r*(1−*r*). That identity is the whole of what the paper contributes here. Step-by-step explanation and the check against the paper's own numbers: [`docs/references/02-greenshields-speed-flow.md`](docs/references/02-greenshields-speed-flow.md).

**Not from Greenshields:** the 20 % floor above `r = 0.5` (pure Greenshields gives 0 at free flow) and the choice of the congested branch for `r ≤ 0.5`. `φ` values: r = 0.05 → 0.19; 0.2 → 0.64; 0.5 → 1.00; 0.6 → 0.97; 0.8 → 0.71; 1.0 → 0.20. Speed ratio floor `RATIO_MIN = 0.05`.

### 6.2 Lanes, capacity, free-flow, mix by TomTom road type

| TomTom `road_type` | Lanes / direction | `capLane` PCU/lane/hr | Assumed free-flow km/h (fallback only) | Vehicle-mix row |
|---|---|---|---|---|
| Motorway | 3 | 2000 | 70 | 0 |
| International road | 3 | 1800 | 60 | 1 |
| Major road | 2 | 1800 | 50 | 2 |
| Secondary road | 1.5 | 1500 | 42 | 3 |
| Connecting road | 1 | 1400 | 36 | 3 |
| Major local road | 1 | 800 | 30 | 4 |
| Local road | 1 | 500 | 25 | 4 |
| Minor local road | 1 | 300 | 20 | 4 |

All are **placeholders** (stated in `params.ts`). Lanes are a network-wide average per TomTom class, not measured per road.

Vehicle mix (`ROAD_SPLIT`, `src/gis/params.ts`; placeholder; rows sum to 1):

| Row | Applies to | 2W | Car | 3W | LCV | Bus | HCV | PCU̅ (5 % column) |
|---|---|---|---|---|---|---|---|---|
| 0 | Motorway | 0.28 | 0.38 | 0.02 | 0.12 | 0.06 | 0.14 | 1.152 |
| 1 | International | 0.38 | 0.33 | 0.05 | 0.09 | 0.06 | 0.09 | 1.036 |
| 2 | Major | 0.50 | 0.31 | 0.07 | 0.05 | 0.05 | 0.02 | 0.868 |
| 3 | Secondary, Connecting | 0.56 | 0.28 | 0.09 | 0.04 | 0.025 | 0.005 | 0.790 |
| 4 | Major local, Local, Minor local | 0.62 | 0.24 | 0.10 | 0.03 | 0.01 | 0.00 | 0.734 |

### 6.3 PCU factors — IRC:106-1990 (checked against the document)
Source: [IRC:106-1990, *Guidelines for Capacity of Urban Roads in Plain Areas*](https://law.resource.org/pub/in/bis/irc/irc.gov.in.106.1990.pdf), Table 1 (p. 10). The table gives two columns, by the share of that vehicle type in the traffic stream:

| Vehicle type (IRC) | PCU, type is 5 % of stream | PCU, type is 10 % and above | Code uses |
|---|---|---|---|
| Two-wheeler | 0.5 | 0.75 | 0.5 |
| Passenger car, pick-up van | 1.0 | 1.0 | 1.0 |
| Auto-rickshaw | 1.2 | 2.0 | 1.2 |
| Light commercial vehicle | 1.4 | 2.0 | 1.4 |
| Truck or bus | 2.2 | 3.7 | 2.2 (both bus and HCV) |

**Finding.** The code uses the **5 % column for every road**, but its own vehicle mixes put 2W at 28–62 %, cars at 24–38 % and (on motorways) HCV + bus at 20 %, which is the "10 % and above" regime. Using the 10 % column throughout gives `PCU̅` of 1.610 / 1.450 / 1.184 / 1.071 / 1.002 for rows 0–4, i.e. **27–29 % fewer vehicles and vehicle-km** for the same capacity, and a proportionally lower total emission. The IRC table does not state a method for interpolating between the columns.

### 6.4 Capacity per lane — IRC:106-1990 Table 2 (checked against the document)
IRC:106 does not publish "capacity per lane". Table 2 (p. 11) gives **design service volumes at LOS C**, which §8.1 (p. 11) says are about **0.70 × maximum capacity**. Total PCU/hr by carriageway type (arterial / sub-arterial / collector):

| Carriageway | Arterial | Sub-arterial | Collector |
|---|---|---|---|
| 2-lane one-way | 2,400 | 1,900 | 1,400 |
| 3-lane one-way | 3,600 | 2,900 | 2,200 |
| 4-lane divided two-way | 3,600 | 2,900 | — |
| 6-lane divided two-way | 5,400 | 4,300 | — |
| 8-lane divided two-way | 7,200 | — | — |

Implied maximum capacity per lane = `design volume ÷ 0.70 ÷ total lanes`, over every carriageway row of the table (Table 2 also has 2-lane two-way and 4-lane undivided two-way rows, omitted above: arterial 1,500 and 3,000, sub-arterial 1,200 and 2,400, collector 900 and 1,800):

| Class | One-way (2–3 lanes) | Divided two-way | Undivided two-way |
|---|---|---|---|
| Arterial | 1,714 | 1,286 | 1,071 |
| Sub-arterial | 1,357–1,381 | 1,024–1,036 | 857 |
| Collector | 1,000–1,048 | — | 643 |

| Code value | Comparable IRC-derived range | Code is |
|---|---|---|
| Major road 1,800 | Arterial 1,071–1,714 | 5–68 % above |
| Secondary road 1,500 | Sub-arterial 857–1,381 | 9–75 % above |
| Connecting road 1,400 | Collector 643–1,048 | 34–118 % above |
| Motorway 2,000; International 1,800 | — | IRC:106 covers urban roads, not expressways. No source in the repo |
| Major local 800; Local 500; Minor local 300 | — | No IRC row for local streets. No source in the repo |

IRC:106's service volumes also assume stated roadside conditions (§8.2): arterials with no frontage access, sub-arterials with frontage and side roads, collectors with parked vehicles.

### 6.5 Direction multiplier
`dirs = 1` when TomTom's `traffic_road_coverage = one_side`, otherwise `2` (`tileSegments`). `lanes` is per direction, so this multiplies vehicle-km by `dirs`. **To verify:** the TomTom tag reference states `full` means a one-way road and `one_side` a two-way road with one side per feature. If features with `full` are single-direction carriageways, `dirs = 2` double-counts vehicle-km on one-way features (including each carriageway of divided highways). Check one live tile response before relying on the absolute totals.

### 6.6 Number of vehicles `N`
Per cell: `N_type = Σ vehicle-km_type ÷ v`, where `v` is the length-weighted mean speed from the absolute-speed tile (fallback: Σ assumed free-flow × r × w ÷ Σ w), floored at 3 km/h. `N` is a *stock on the road at the snapshot* derived from vehicle-km, not an independent count. The "VKT per vehicle" column of the vehicle-type table is therefore the mean speed, and `N × VKT ≡ vehicle-km`.

---

## 7. QGIS map page — road-volume model

`src/gis/engine.ts`. Independent of TomTom. All constants are placeholders (`src/gis/params.ts`).

```
Road source  E_road(cell) = Σ_roads Σ_class  ℓ(road ∩ cell) · V_roadclass · s_class · EF_class · J · h
Junction     E_j          = Σ_class V_j · s_j,class · EF_class · 0.35 km · CF_pollutant · congestion · h
Spread       C            = λ·E + (1 − λ)·[(1 − β)·(E ⊛ G_σ) + β·P_wind(E ⊛ G_σ)]
```

| Term | Value | Basis |
|---|---|---|
| `V` two-way peak-hour volume | motorway 7,000; trunk 5,200; primary 3,400; secondary 1,900; tertiary 850 veh/hr | Placeholder. Halved per one-way way; × 0.35 on links |
| `s` vehicle split by road class | `ROAD_SPLIT` rows (§6.2) | Placeholder |
| `h` diurnal index | `diurnal[hour] ÷ 100` (peak 18:00 = 1.0) | Placeholder |
| `J` junction influence | `1 + 0.6 · Σ_j (V_j ÷ 8000) · exp(−d² ÷ 2·1000²)` | Heuristic |
| `L_q` queue length | 0.35 km, spread σ = 120 m | Heuristic |
| `CF` stop-go multiplier | PM2.5 2.4, PM10 2.8, NOx 2.0, CO 3.2, VOC 3.5, BC 2.6, OC 2.4, SO2 1.7 | Placeholder |
| `σ` spread | 400 m default × species multiplier (0.75–1.3); `λ` = 0.35 kept in the source cell; optional wind tail 150 m per m/s | Heuristic |
| Junctions | 45 tracked (`public/data/junctions.json`), counts "in the shape of the camera survey" | Placeholder; snapped to nearest arterial ≤ 250 m, else any road ≤ 400 m |

The Gaussian step conserves mass (normalised kernel; the box-blur approximation for σ > 12 cells is noted in the code as after Kovesi). It is a **smoothing of emission**, not an atmospheric dispersion model: the result is g/hr per cell, not a concentration.

---

## 8. Emission, grid and road-type split (TomTom page)

The emission is built **bottom-up**: each cell from the traffic on its own road segments, then added up. Nothing is assumed about how the total divides between road types.

### 8.1 Each cell
For each of six vehicle types (2W, car, 3W, LCV, bus, HCV):

```
E_cell = Σ_type VK_type,cell × EF_type          [g/hr]
```

`VK_type,cell` is the vehicle-km per hour of that type on the TomTom segment steps that fall in the cell (§5 rasterisation, §6.1). `EF` is one constant per type for the chosen pollutant (§9.1): it does **not** vary with speed, road type or cell. If the dashboard levers are applied, `VK` is multiplied by the class scale (count ratio) and `EF` is recomputed from the scenario fleet.

### 8.2 Area total
Over the chosen area (whole grid or a drawn box snapped to whole cells):

```
E = Σ_cells in area E_cell = Σ_type N_type × VKT_type × EF_type
N_type = Σ_cells VK_type,cell ÷ v_cell        VKT_type = VK_type ÷ N_type
```

The vehicle-type table and the map are the same numbers: the cells add up to `E` exactly.

### 8.3 Road-type split (output)
Each TomTom segment is matched once to an OpenStreetMap way: the nearest way within **40 m** of its midpoint (else of its quarter points) whose direction is within about 45° of the segment's (`|cos| ≥ 0.7`), so a cross street at a junction is not picked (`matchWay`, `src/traffic/engine.ts`; `OSM_MATCH_M`, `OSM_MATCH_COS` in `params.ts`). The segment's vehicle-km then carries that way's designation (§3); a segment with no match is **Unmapped**.

```
E_g = Σ_segments of type g VK × EF          share_g = E_g ÷ E          e_g = E_g ÷ L_g   (reported average per km)
```

Live run, 19 Oct 2026 13:32, default 40 km grid, zoom 12, PM2.5, all vehicles: national **27 %** (78 kg/hr on 299 km), state/district **10 %** (29 kg/hr on 211 km), other **63 %** (184 kg/hr on 3,932 km), unmapped **0.3 %** of emission (0.5 % of vehicle-km); total 292 kg/hr. The 60 / 20 / 20 split used before this change put about twice the measured share on national highways.

### 8.4 Clicks
- **Cell:** road length, vehicle-km and emission per road type in the cell; vehicles, speed and congestion.
- **Road:** nearest OSM way within 80 m; all ways with the same route number (or same name for "other" roads); emission = vehicle-km of the TomTom segments matched to those ways inside the area × EF.

### 8.5 Counting vehicles, cells and areas
- **No multiple counting across cells.** A cell receives the vehicle-km driven inside it, not the vehicles that pass through it. A vehicle crossing ten cells in the hour leaves a tenth of its km in each; summed, it is counted once. `N = VK ÷ v` is the number on the road at one instant (`k = q ÷ v`), which also adds across cells. Flows in veh/hr are never summed across segments.
- **Cells are built directly at the chosen size.** Each segment is walked in steps of `min(cell ÷ 3, 30 m)` and each step's vehicle-km goes to the cell holding its midpoint. A 1 km grid is not a 200 m grid subdivided or aggregated; but because vehicle-km and emission are additive, a 1 km cell equals the sum of the 25 nested 200 m cells up to step rounding at the edges. Speed and congestion are length-weighted means, so they are averaged, not summed. `N` changes slightly with cell size because it uses the cell-mean speed.
- **Area totals** are sums over whole cells inside the box. A cell's value does not depend on the box.
- **Remaining double-count risks:** the direction multiplier (§6.5) and, on the OSM side, both carriageways of a divided highway in `L_g` (affects `e_g` only, not `E`).

## 9. Emission factors and the KPI cards

### 9.1 Emission factors (`src/data/inventoryData.ts`, `src/model/inventory.ts`)
```
EF_class,species = Σ_stage  mix[class][stage] · ef_BS-IV[class][species] · stageMult[stage][species]
```
Stages: Pre-BS-IV, BS-IV (reference), BS-VI, CNG, Electric. Species: PM2.5, PM10, NOx, CO, VOC, BC, OC, SO2. The base factors (g/km at BS-IV), fleet mix and stage multipliers are **placeholders with no source in the repository** (the file header says "replace ef / mix / stageMult when the survey workbook and EF source land"). The intended pipeline per the code comments is: camera counts → Vahan lookup (age / fuel / BS stage) → emission factor → g per hour.

Resulting baseline factors (g/km, no levers; computed from the tables):

| | 2W | Car | 3W | LCV | Bus | HCV |
|---|---|---|---|---|---|---|
| PM2.5 | 0.0271 | 0.0191 | 0.0363 | 0.2175 | 0.3435 | 0.5436 |
| NOx | 0.1632 | 0.3168 | 0.3277 | 1.3349 | 4.6353 | 6.5294 |

Levers change `count` and `mix` (EV share, scrapping, car→bus shift of 1.3 passengers per car ÷ 45 per bus, HCV window, overall traffic %, per-class traffic %, engine conversions), which flow into `EF` and the class scale.

### 9.2 Dashboard KPI cards (`buildView.ts`, `kpis`)
Corridor = ORR, Marathahalli → Central Silk Board, `corridorKm = 1.2`; six classes counted in veh/hr.

| Card | Formula |
|---|---|
| **Corridor total** | `Σ_class Σ_stage count · mix · 1.2 km · ef · stageMult × cal` |
| **Total number of vehicles** | `Σ_class count` (baseline 53,650 veh/hr) |
| **Largest contributor** | Class with the highest emission, with its share of total emission and of vehicles |
| **Stage burden** | Selected stage's share of emission vs its share of vehicles |

`cal = published_total ÷ bottom-up_total` is applied so the corridor reconciles to a stated figure per species (PM2.5 548 g/hr, a placeholder). For PM2.5 the bottom-up sum is 2,923 g/hr, so `cal = 0.187`. **The TomTom and QGIS pages use the uncalibrated factors**; their totals are not on the same scale as the dashboard's corridor total.

### 9.3 TomTom-page outputs
| Output | Definition |
|---|---|
| Total emission | `E` of §8.2 for the selected pollutant, vehicle type, area |
| Vehicles on the road | `Σ vehicle-km ÷ v` of the selected types (§6.6) |
| Speed / free flow | Direction-km-weighted mean of the absolute-tile speed; free flow = mean speed ÷ mean `r` |
| Congestion | `Σ(w/r) ÷ Σw − 1` = mean extra travel time |
| Congested roads | Open direction-km with `r ≤ 0.5` ÷ open direction-km |
| Vehicle-type table | `N`, `VKT`, `EF`, `E`, share, per type |
| Road-type table | vehicle-km, `E_g`, share, `L_g`, `e_g`, longest roads; plus an *Unmapped* row |
| Source panel | Per source: direction-km, mean `r`, coverage of the network, weight |

Exports: CSV of both tables; `.asc` + `.prj` raster of the selected map layer (cells outside the area or without road = −9999) for QGIS.

### 9.4 QGIS-page grid statistics
`Emitted in the grid` = Σ source cells (before spreading); `Busiest cell` = peak; `95th percentile cell` and `Top 5 % of cells hold` over cells above 0.1 % of the peak; `Hotspot area` = cells at ≥ 25 % of the peak × cell area; `Mean loaded cell` = mean over cells above 0.1 % of the peak. Statistics use unsmoothed cells.

---

## 10. Accuracy: what can and cannot be claimed

### 10.1 Parameter register

| Parameter | Value | Status |
|---|---|---|
| PCU factors | 0.5 / 1.0 / 1.2 / 1.4 / 2.2 / 2.2 | **Cited and verified** against IRC:106-1990 Table 1; the **5 % column** is used for all roads (§6.3) |
| Speed–flow shape `4r(1−r)` | — | **Cited and verified** (Greenshields 1935); floor 0.2 and branch choice are project assumptions |
| Capacity per lane | 300–2,000 | Placeholder; compared with IRC:106 Table 2 in §6.4 |
| Lanes per direction | 1–3 | Placeholder |
| Vehicle mix by road type | `ROAD_SPLIT` | Placeholder |
| Road-type split | output of §8.3 | Not an input since the bottom-up change; depends on the 40 m / 45° matching |
| Emission factors, stage multipliers, fleet mix | `inventoryData.ts` | Placeholder, no source |
| Class counts, corridor total (`cal`), diurnal profile, junction counts, road-class volumes, `CF`, `σ`, `λ` | various | Placeholder, no source |
| Mapbox / Google category → `r` | 0.85–0.15 / 0.85–0.2 | Placeholder; the provider documentation names the categories and gives no thresholds |
| OSM road network | 7,323 km file | Real data (ODbL); completeness not assessed |
| TomTom `r`, `v`, road type, closure | live | Real provider data; accuracy is the provider's. Not validated here |

### 10.2 Known limitations, in order of effect on the totals

1. **No validation.** Nothing in the repository compares modelled vehicles or emissions with counts, monitor data, or another inventory.
2. **Absolute level rests on placeholders.** `E ∝ lanes × capLane × φ ÷ PCU̅ × EF`; every factor on the right except `φ`'s shape and PCU is a placeholder. A 27–29 % reduction follows from using the 10 % PCU column alone (§6.3); a capacity above the IRC-derived range raises the total in proportion (ratios in §6.4).
3. **Possible double counting of one-way features** (§6.5). Unverified; potentially a factor of 2 on those segments.
4. **Road-type matching.** The split by designation depends on matching TomTom segments to OSM ways (§8.3). Short segments at junctions can match the crossing road; roads drawn more than 40 m apart by the two providers fall to *Unmapped*. Not validated against a hand-checked sample.
5. **Designation by `ref` misclassifies.** In the default grid 114 km of `trunk` and 134 km of `motorway` have no NH/NE `ref`, so their traffic is reported under "other" in the road-type split (the cell values are unaffected), while 201 km of `primary` carry SH refs. OSM guidance says the NH `ref` should not be used within cities, and SH/MDR/ODR tagging varies by state.
6. **Emission factors do not depend on speed.** Congestion changes emission only through the estimated vehicle-km. Stop-go behaviour is represented only at junctions on the QGIS page.
7. **Flow from speed is ambiguous.** One `r` can occur on either side of capacity. The code assumes the congested branch below 0.5 and the free branch above.
8. **Quantisation.** The absolute layer is requested at 1 km/h steps. The relative layer is requested without `trafficLevelStep`; its default step is not stated in the TomTom reference page checked, and was not tested.
9. **One-hour snapshot.** No diurnal or annual scaling on the TomTom page.
10. **Road lengths.** Divided highways count both carriageways; no residential or service roads; N–S lengths ≈ 0.6 % long.
11. **Cell-size effects.** Total emission and TomTom requests do not change with cell size; peaks and cell counts do. The vehicle total moves slightly because `N` uses cell-mean speeds. The cell value is the vehicle-km inside it × EF, so smaller cells show lower per-cell values.

### 10.3 To make the totals defensible
Replace, in order: (1) emission factors and fleet mix with a cited Indian source (e.g. ARAI and CPCB factors used by Indian inventories; the 2007 ARAI report was not located during this review); (2) capacity, lanes and the PCU column with survey data for the roads in the grid; (3) vehicle mix with classified counts; (4) check the segment-to-road matching on a sample of junctions; (5) validate vehicles against at least one set of classified counts.

---

## 11. References (all opened or searched for this review)

A per-assumption register with sources, links and candidate replacements (including the ARAI 2007 emission-factor report and the CPCB/TERI 2010 Bangalore inventory, located after this review) is in [`docs/references/`](docs/references/README.md).

| # | Reference | Used for |
|---|---|---|
| 1 | [IRC:106-1990, *Guidelines for Capacity of Urban Roads in Plain Areas* (PDF)](https://law.resource.org/pub/in/bis/irc/irc.gov.in.106.1990.pdf). Table 1 p. 10, Table 2 and §8.1 p. 11 read from the scanned copy | PCU factors, capacity comparison |
| 2 | [Greenshields (1935), *A study of traffic capacity*, Proc. HRB 14(1):448–477 (PDF, archived copy of TRB's file)](https://web.archive.org/web/2026/https://onlinepubs.trb.org/Onlinepubs/hrbproceedings/14/14P1-023.pdf) | Speed–flow curve |
| 3 | [TomTom — Vector Flow Tiles](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/vector-flow-tiles) | Tile format, tags, extent 4096, URL pattern |
| 4 | [TomTom — Flow Segment Data](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/flow-segment-data) | Click-point speed, free-flow speed, confidence |
| 5 | [TomTom pricing](https://docs.tomtom.com/pricing) | Free monthly allowances |
| 6 | [OpenStreetMap copyright (ODbL)](https://www.openstreetmap.org/copyright) | Road data licence |
| 7 | [OSM wiki — India highway tagging (proposal)](https://wiki.openstreetmap.org/wiki/India/Tags/Highway) | NH/SH/MDR/ODR tagging |
| 8 | [OSM wiki — Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) | Road query endpoint and usage policy |
| 9 | [OSM wiki — Slippy map tilenames](https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames) | Lon/lat → tile maths |
| 10 | [Mapbox Vector Tile specification](https://github.com/mapbox/vector-tile-spec) | `.pbf` decoding |
| 11 | [PROJ — Equidistant Cylindrical](https://proj.org/en/stable/operations/projections/eqc.html) | Grid projection |
| 12 | [Douglas & Peucker (1973), Cartographica 10(2):112–122](https://doi.org/10.3138/FM57-6770-U75U-7727) | Road simplification |
| 13 | [Line clipping (Liang–Barsky)](https://en.wikipedia.org/wiki/Line_clipping) | Tile clipping. The primary paper was not located during this review |
| 14 | [HERE Traffic API — Flow](https://docs.here.com/traffic-api/docs/flow) | `speed`, `speedUncapped`, `freeFlow`, `jamFactor` |
| 15 | [Mapbox Traffic v1](https://docs.mapbox.com/data/tilesets/reference/mapbox-traffic-v1/) | `congestion` and `class` values; speeds updated about every 8 minutes |
| 16 | [Google Routes API — traffic on polylines](https://developers.google.com/maps/documentation/routes/traffic_on_polylines) | `NORMAL` / `SLOW` / `TRAFFIC_JAM` |

Not found or not verified: a source for the emission factors, fleet mix, road-class volumes or the Kovesi box-blur reference named in `src/gis/engine.ts`. The code states none, and none is asserted here.

*Code map: `src/traffic/engine.ts` (vehicles, emission, split, grid) · `params.ts` (constants) · `tomtom.ts`, `providers.ts`, `sources.ts` (ingestion) · `mvt.ts` (tile decoding) · `trafficWorker.ts` (worker) · `src/gis/engine.ts` (QGIS model) · `src/gis/projection.ts` (grid) · `src/model/*` and `src/data/*` (fleet and factors) · `scripts/fetch-roads.mjs` (OSM) · `src/pages/*` (KPI cards).*


The live split came out 27% NH / 10% SH / 63% other