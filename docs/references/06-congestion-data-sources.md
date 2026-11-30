# 06 · Congestion data sources

Which provider fields feed the calculation, and which conversions are assumptions. Setup steps for the keys are in [`docs/congestion-data-sources.md`](../congestion-data-sources.md).

## 1. TomTom — **Real data** (the network source)

Documentation: [TomTom Traffic API — Vector Flow Tiles](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/vector-flow-tiles) · [Flow Segment Data](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/flow-segment-data) · [Raster Flow Tiles](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/raster-flow-tiles) · [Pricing](https://docs.tomtom.com/pricing).

| Tile tag | Meaning (TomTom) | Use in code | Assumption added |
|---|---|---|---|
| `traffic_level` (relative style) | Current speed ÷ free-flow speed, 0–1 | Speed ratio `r` | Clamped to ≥ 0.05 (`RATIO_MIN`) |
| `traffic_level` (absolute style, `trafficLevelStep=1`) | Speed, km/h | Cell mean speed `v` | Floored at 3 km/h |
| `road_type` | Motorway … Minor local road | Selects lanes, capacity, vehicle mix ([01](01-vehicle-distribution-by-road-type.md)) | Unlisted values treated as *Local road* |
| `traffic_road_coverage` | `full` = whole road; `one_side` = one side of a two-way road | Direction multiplier: `one_side` → 1, else 2 | **Unverified**: if `full` features are one-way carriageways, ×2 double-counts them (`METHODOLOGY.md` §6.5) |
| `road_closure` | Road closed | Segment excluded | — |

Free monthly allowance (pricing page): 200,000 vector-tile and 200,000 raster-tile requests, 20,000 flow-segment requests.

## 2. HERE — **Real data**, mapping assumed

Documentation: [HERE Traffic API v7 — Flow](https://docs.here.com/traffic-api/docs/flow).

- Speed ratio `r = min(1, speed ÷ freeFlow)` — both fields documented by HERE (m/s). **Real data.**
- Functional class 1–5 → TomTom road type, or by free-flow speed when absent — **Placeholder mapping** (`src/traffic/params.ts:100-102`, table in [01](01-vehicle-distribution-by-road-type.md) §4).

## 3. Mapbox — categories documented, ratios **Placeholder**

Documentation: [Mapbox Traffic v1 tileset](https://docs.mapbox.com/data/tilesets/reference/mapbox-traffic-v1/).

| `congestion` | low | moderate | heavy | severe |
|---|---|---|---|---|
| Speed ratio in code (`MAPBOX_RATIO`) | 0.85 | 0.60 | 0.35 | 0.15 |

Mapbox names the four categories and gives **no speed thresholds**; the ratios are assumptions (`src/traffic/params.ts:92`). Code comment: *"calibrate them against TomTom or HERE speeds on the same roads."*

## 4. Google — categories documented, ratios **Placeholder**

Documentation: [Google Routes API — traffic on polylines](https://developers.google.com/maps/documentation/routes/traffic_on_polylines).

| Speed class | NORMAL | SLOW | TRAFFIC_JAM |
|---|---|---|---|
| Speed ratio in code (`GOOGLE_RATIO`) | 0.85 | 0.50 | 0.20 |

No thresholds are published by Google. Probe routes are laid on an **8 km** lattice (`GOOGLE_PROBE_KM`) — a project choice.

## 5. Combining sources — **Placeholder** (project choices)

`r' = r × R_source ÷ R_network` on **500 m** blocks (`MATCH_M`), counting a source on a block only if it has ≥ **0.05 direction-km** there (`MATCH_MIN_KM`). Both values are chosen, not sourced (`src/traffic/params.ts`).
