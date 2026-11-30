# 07 · Road network, designation, matching and spatial constants

## 1. OpenStreetMap road network — **Real data**

- **Source:** [OpenStreetMap](https://www.openstreetmap.org/copyright), licence ODbL, queried through the [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) by `scripts/fetch-roads.mjs`; saved as `public/data/bengaluru-roads.json` (fetched 27 Sep 2026).
- **Query:** `highway` = motorway, trunk, primary, secondary, tertiary and their `_link` variants, in a 60 × 60 km box centred on 12.9716° N, 77.5946° E. Residential, service and unclassified roads are **not** included.
- **Contents:** 19,229 ways, 7,323 km; 2,414 ways carry a `ref`.
- **Tags kept:** class, link flag, one-way flag, name, `ref`. The `lanes` tag ([OSM Key:lanes](https://wiki.openstreetmap.org/wiki/Key:lanes)) is **not** downloaded.

## 2. NH / SH / other designation — **Placeholder rule on real tags**

`designation()`, `src/traffic/params.ts:15`, reads only the `ref` string:

| Label in app | Rule on OSM `ref` |
|---|---|
| Primary — National highways | `NH` or `NE` followed by a digit |
| Secondary — State and district highways | `SH` + digit, or `MDR`, or `ODR` |
| Tertiary — Other roads | everything else, including no `ref` |

Tagging convention: [OSM wiki — India/Tags/Highway](https://wiki.openstreetmap.org/wiki/India/Tags/Highway) (marked as a **proposal**; it advises against using the NH `ref` inside cities). Consequence in the default 40 km grid: 114 km of `trunk` and 134 km of `motorway` have no NH/NE `ref` and fall under "other"; 201 km of `primary` carry SH refs (`METHODOLOGY.md` §3, §10.2).

| OSM class (40 km grid) | km | National | State/district | Other |
|---|---|---|---|---|
| motorway | 178 | 44 | 0 | 134 |
| trunk | 334 | 220 | 0 | 114 |
| primary | 655 | 24 | 201 | 430 |
| secondary | 900 | 0 | 9 | 891 |
| tertiary | 2,286 | 9 | 1 | 2,276 |
| links | 90 | 2 | 0 | 88 |
| **Total** | **4,442** | **299** | **211** | **3,932** |

## 3. Matching TomTom segments to OSM roads — **Placeholder** (project choices)

`OSM_MATCH_M = 40` m and `OSM_MATCH_COS = 0.7` (direction within about 45°), `src/traffic/params.ts:38-39`. Chosen so a cross street at a junction is not picked. Not validated against a hand-checked sample.

## 4. Geometry and projection — **Verified methods**

| Step | Method | Reference |
|---|---|---|
| Road simplification, 6 m tolerance | Douglas–Peucker | Douglas, D. H. & Peucker, T. K. (1973). *Algorithms for the reduction of the number of points required to represent a digitized line or its caricature.* Cartographica 10(2): 112–122. [doi:10.3138/FM57-6770-U75U-7727](https://doi.org/10.3138/FM57-6770-U75U-7727) |
| Grid projection | Equidistant Cylindrical, `+proj=eqc +lat_ts=12.9716 +lon_0=77.5946` | [PROJ — eqc](https://proj.org/en/stable/operations/projections/eqc.html) |
| Tile maths | Web Mercator slippy-map tiles | [OSM wiki — Slippy map tilenames](https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames) |
| Tile decoding | Mapbox Vector Tile format | [Mapbox vector-tile-spec](https://github.com/mapbox/vector-tile-spec) |
| Clipping segments to tiles | Liang–Barsky | [Line clipping (overview)](https://en.wikipedia.org/wiki/Line_clipping); primary paper not located |

## 5. QGIS-page junction and spreading constants — **Placeholder / heuristic**

`src/gis/params.ts:32-52`. None has a source.

| Constant | Value | Meaning |
|---|---|---|
| `JUNCTION.queueKm` | 0.35 km | Stop-go length per vehicle, both approaches |
| `JUNCTION.splatSigmaM` | 120 m | Spread of the queue along the approaches |
| `JUNCTION.influenceRadiusM`, `influenceGain`, `refVeh` | 1,000 m, 0.6, 8,000 veh | Busy junctions raise volume on nearby road |
| `STOP_GO` (× cruise factor) | PM2.5 2.4, PM10 2.8, NOx 2.0, CO 3.2, VOC 3.5, BC 2.6, OC 2.4, SO2 1.7 | Extra emission at a signal. Candidate source: ARAI (2007) also measured idle emissions in g/min ([04](04-emission-factors-and-fleet.md)) |
| `DISPERSION_MULT` | 0.75–1.3 by pollutant | Spread length multiplier |
| Spread σ, λ | 400 m, 0.35 kept in source cell | Gaussian smoothing (not a dispersion model) |
| `WIND_TAIL_M_PER_MS` | 150 m per m/s | Downwind tail |
| Junction snapping | ≤ 250 m to an arterial, else ≤ 400 m to any road | Placement |

The Gaussian step is mass-conserving smoothing; the result is still g/hr per cell, not a concentration. The box-blur shortcut for large σ is noted in `src/gis/engine.ts` as after Kovesi; no reference for it was located.
