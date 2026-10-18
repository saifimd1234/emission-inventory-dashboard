# TomTom Traffic Page — Walkthrough

Live TomTom traffic over Bengaluru, turned into an emission map on a 40 × 40 km grid (200 m cells by default). Pick a pollutant and vehicle type, use the whole grid or draw an area, and see the emission **by vehicle type**, **by road type** and **by cell**. All figures are **g/hr**: one hour at the moment TomTom was fetched.

TomTom is the default congestion source. HERE, Mapbox, Google or an aggregate of them can be chosen instead: see [congestion-data-sources.md](congestion-data-sources.md).

```
TomTom flow tiles ─► speed ratio r on every road segment ─► vehicles by type (vehicle-km)
                                                                    │  × emission factor (dashboard)
OpenStreetMap roads ─► road type (NH / SH / other) + length         ▼
                                       Total E ─► split by road type ─► emission per km ─► each cell
```

## 1. Data used

| Source | Used for |
|---|---|
| TomTom vector flow tiles, *relative* | Speed ratio `r` = current ÷ free-flow speed, per road segment |
| TomTom vector flow tiles, *absolute* | Actual speed (km/h), used to turn vehicle-km into vehicles |
| TomTom raster tiles | The coloured traffic lines drawn on the map (display only) |
| TomTom flow-segment API | Live speed at a clicked point (1 request per click) |
| OpenStreetMap (`bengaluru-roads.json`) | Road geometry, length, and road type from each road's route number |
| Dashboard | Emission factors (fleet mix by engine stage) and the levers |

**Raster vs vector.** The coloured lines on the map are raster tiles (256 px pictures), drawn for display only; the calculation never reads their pixels. It uses the vector tiles (`.pbf`), where each road segment arrives as a line with its numbers: speed ratio, or speed in km/h. So pixel size plays no part, and cell size does not change what is downloaded.

**From tile to cell.** (1) Fetch the tiles covering the grid, for two styles (relative and absolute speed). The count depends only on grid extent and detail level: 25 tiles × 2 styles = 50 requests, about 0.6 MB, for the 40 km grid at zoom 12. (2) Decode each segment, clip it to its tile and convert it to metres on the grid's own projection. (3) Cut each segment into steps of min(cell ÷ 3, 30 m). Each step's length and vehicle-km are added to the cell the step lands in. (4) Each cell's sums give its values. Cells are only buckets: the same road length and vehicle-km are shared out differently.

## 2. How the emission is calculated

**Step 1 — Vehicles from traffic.** TomTom gives speed and congestion, not vehicle counts or types, so vehicles are *estimated* for each road segment:

```
φ = 4r(1 − r)                      if r ≤ 0.5   (congested: flow falls as speed falls)
φ = 0.2 + 0.8 · 4r(1 − r)          if r > 0.5   (a free-flowing road carries 20% of capacity)
vehicles/hr = lanes × PCU-per-lane × φ ÷ average PCU of the road's vehicle mix
vehicle-km/hr = vehicles/hr × segment length × directions
```

The vehicle-km are split into 2W, car, 3W, LCV, bus and HCV using the vehicle mix for that kind of road (motorway → local road) and IRC:106 PCU factors. Closed roads are excluded.

**Step 2 — Total emission**, for each vehicle type over the chosen area:

```
E_type = N × VKT × EF          E = Σ E_type
```

`N` = vehicles on the road (vehicle-km ÷ local TomTom speed), `VKT` = km each travels in the hour (so `N × VKT` = vehicle-km), `EF` = g/km for that type, the dashboard's fleet-weighted factor for the chosen pollutant. EF is constant per type; it does not vary with speed.

**Step 3 — Split by road type.** Each OSM road is Primary (national highways NH/NE), Secondary (SH/MDR/ODR) or Tertiary (every other mapped road). Default shares are 60 / 20 / 20 and can be changed with the sliders.

```
E_road type = share × E          emission per km = E_road type ÷ road length of that type in the area
```

**Step 4 — Grid.**

```
E_cell = Σ over road types ( length of that type in the cell × emission per km of that type )
```

The cells add back to the total. Example: total 1,000 g/hr over 100 km NH, 400 km SH and 3,000 km other gives 6, 0.5 and 0.067 g/hr per km. A cell with 0.3 km NH and 0.5 km other gets 0.3 × 6 + 0.5 × 0.067 = 1.83 g/hr.

**Worked example (Step 1 → 2).** 1 km of *Major road* (2 lanes per direction, both directions), traffic at 60% of free-flow speed, PM2.5, no levers:
φ = 0.2 + 0.8 × 4(0.6)(0.4) = 0.968 → 2 × 1,800 × 0.968 = 3,485 PCU/hr → ÷ 0.868 average PCU = 4,015 vehicles/hr per direction → × 2 directions = **8,029 vehicle-km/hr** (2W 4,015 · car 2,489 · 3W 562 · LCV 401 · bus 401 · HCV 161) → × EF → **489 g/hr** added to the area total.

## 3. What happens on a click

| Click | What the page does |
|---|---|
| **A road** | Finds the nearest mapped road within 80 m, then gathers every section with the same route number (e.g. all of NH 44), or the same name for other roads. Emission on it = its length in the area × the emission per km of its road type, shown by vehicle type and as a share of the area total. It also asks TomTom for the live speed, free-flow speed, delay and confidence at that point. |
| **A cell** | Shows the table behind the map colour: road length of each type × emission per km = cell emission. Also the vehicles in the cell per type (vehicle-km ÷ speed), TomTom speed (from the absolute tile, or ratio × assumed free flow where none) and congestion. |
| **Hover** | Cell value, road length, vehicles and congestion. |

## 4. What changes when you change a control

Everything recomputes instantly from the stored TomTom snapshot, with no new TomTom requests, except where noted.

| Control | Effect |
|---|---|
| **Cell size** (50 m – 1 km) | **Total emission, emission per km and TomTom downloads do not change**; only how the total is cut up. Smaller cells: more cells, each holding less road, so lower g/hr per cell, sharper detail, more empty cells. Larger cells: fewer, coarser cells with higher values each. The vehicle count moves slightly (see table below) because vehicles = vehicle-km ÷ the average speed in each cell. A drawn area snaps to whole cells. Capped at 600 cells a side, so at 50 m the grid is trimmed from 40 km to 30 km. |
| **Grid extent** (10 – 60 km) | More or less road and traffic inside, so the total and the road lengths change (and with them emission per km). A different footprint may fetch extra TomTom tiles. |
| **Traffic detail** — Main roads (zoom 12) / All roads (zoom 13) | Zoom does not change how precisely roads are placed: a tile covers about 9.5 km, but its geometry is stored on a 4,096-unit grid, about 2 m per unit at zoom 12. Zoom changes **which roads are included**. *All roads* adds local and minor local streets: 162 requests instead of 50, and on the live run PM2.5 rose from 371 to 406 kg/hr (+9%) and vehicles from 254,726 to 320,124 (+26%). The roads both zooms carry have the same length. Local streets rest on placeholder capacities, so this adds coverage, not yet accuracy. |
| **Area** — whole grid / drawn box | Total, road lengths and emission per km are all recomputed for the box only; cells outside get nothing. If a road type is absent from the box, its share passes to the others in proportion (a note appears). |
| **Pollutant** | Swaps the emission factors only. Traffic and road lengths are the same, so the numbers scale, and the mix by vehicle type shifts (NOx weighs buses and HCV more). The map pattern does not change. |
| **Vehicle type** | Total, per-km rates, cell values and the Vehicles layer use only the selected type. The traffic estimate is unchanged. |
| **Dashboard levers** (toggle) | Traffic %, car-to-bus shift and freight window scale the vehicle-km of the types they touch. EV and scrap change the emission factors. |
| **Road-type shares** (60 / 20 / 20) | Total unchanged; only moves emission between road types. More on NH means hotter NH cells and cooler local roads. |
| **Refresh** | Fetches a new live TomTom snapshot; vehicles, total and map all update. |

Measured on the live page (whole 40 × 40 km grid, PM2.5, all vehicles):

| Cell size | Cells | Cells with a road | TomTom requests | Total emission | Vehicles on the road |
|---|---|---|---|---|---|
| 100 m | 160,000 | 33,784 (21%) | 50 | 352 kg/hr | 247,133 |
| 200 m | 40,000 | 15,327 (38%) | 50 | 352 kg/hr | 242,038 |
| 500 m | 6,400 | 4,501 (70%) | 50 | 352 kg/hr | 233,182 |
| 1 km | 1,600 | 1,458 (91%) | 50 | 352 kg/hr | 225,859 |

TomTom requests and cost are covered in section 5.

## 5. TomTom requests and cost

**What one request is.** One call to TomTom's servers. For tiles, one tile (one square of map, at one zoom level, in one style) is one tile request. TomTom counts and prices each API separately: vector flow tiles (the calculation), raster flow tiles (the coloured lines on the map) and flow-segment data (a map click).

**Why 50.** At zoom 12 a tile is about 9.5 km wide at Bengaluru's latitude, so the 40 km grid straddles 5 × 5 = 25 tiles. Each tile is needed in two styles (relative and absolute speed): 25 × 2 = **50 requests** per load.

**What it depends on:** grid extent and traffic detail, never cell size.

| Grid extent | Main roads (zoom 12) | All roads (zoom 13) |
|---|---|---|
| 10 km | 4 tiles → 8 requests | 9 → 18 |
| 20 km | 9 → 18 | 25 → 50 |
| 30 km | 16 → 32 | 49 → 98 |
| **40 km (default)** | **25 → 50** | 81 → 162 |
| 50 km | 36 → 72 | 121 → 242 |
| 60 km | 64 → 128 | 196 → 392 |

Requests grow with the grid's area (a 50 km grid is 1.56× the area of 40 km, and costs 72 instead of 50). From 30 km up, zoom 13 costs about 3× zoom 12. The page refuses a load above 150 tiles per style, which only happens from 56 km up at zoom 13.

| Action | Requests |
|---|---|
| Open the page, or press Refresh | All tiles × 2 styles (Refresh discards the stored tiles) |
| Grow the grid or change detail | Only tiles not already held: 40 → 50 km at zoom 12 adds 22; zoom 12 → 13 fetches all again |
| Change cell size, pollutant, vehicle type, levers, shares or drawn area | None |
| Pan or zoom the map (traffic lines) | One raster tile per 256 px square in view (9 at the opening view), billed under raster tiles |
| Click the map | 1 flow-segment request |

Tiles are held only for the visit: leave the page and come back, and they are fetched again.

**Allowance and price.** TomTom's [pricing page](https://docs.tomtom.com/pricing) lists a free monthly allowance of 200,000 requests each for vector flow tiles and raster flow tiles, and 20,000 for flow-segment data, then pay-as-you-grow. Cost = (requests − free allowance) ÷ 1,000 × the price per 1,000. The unit price is not on that page: take it from TomTom's pricing calculator, and check your own account's plan and allowance before quoting a figure.

**With more users (as built today).** Every browser fetches its own tiles, so requests grow with users. Monthly vector-tile requests = users × loads per user × 50. Example at 20 loads per user a month:

| Users | Loads | Vector-tile requests | Above the 200,000 free |
|---|---|---|---|
| 10 | 200 | 10,000 | none |
| 100 | 2,000 | 100,000 | none |
| 500 | 10,000 | 500,000 | 300,000 |
| 5,000 | 100,000 | 5,000,000 | 4,800,000 |

Map lines and clicks add to this. A bigger grid or *All roads* multiplies the per-load figure.

**Options for production.**
- **Keep as is** for a small group of users: it stays inside the free allowance.
- **Fetch on a server, once per snapshot,** and serve the finished grid to everyone. Requests then depend on how often you refresh, not on users: every 15 minutes is 96 × 50 = 4,800 a day, about 144,000 a month (hourly: about 36,000). Check TomTom's terms first, because sharing fetched TomTom data across many users may need a licence.
- **Protect the key.** It is built into the site's JavaScript, so anyone can copy it and use up the allowance. Restrict it to the site's domain if TomTom allows, use a capped plan, or make the calls from a server.

## 6. Worth stating up front

- **Vehicle counts are modelled, not measured.** Lanes, capacities, vehicle mix, PCU and the 60/20/20 split are placeholders in `src/traffic/params.ts`, to be replaced with the road inventory, classified counts and the agreed split. Dashboard emission factors and fleet mix are also placeholders.
- **Live traffic drives the total; road type and length place it.** A cell's emission follows its road length by type, not its own congestion, so it does not move with local traffic. The Vehicles and Congestion layers show local traffic.
- **Emission is drawn on the mapped road network** (OSM motorway to tertiary). In *All roads* mode the total includes traffic on minor streets, but it is placed on that network. A divided highway counts both carriageways.
- **It is a one-hour snapshot** at the TomTom fetch time, not a daily average.

*Code: `src/traffic/engine.ts` (calculation), `params.ts` (constants), `tomtom.ts` (API), `src/pages/TrafficPage.tsx` (page).*
