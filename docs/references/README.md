# References and assumptions register

This folder records **every assumption and number** the dashboard uses to turn traffic into emission: where each value lives in the code, where it came from, and the document behind it (with a link). Where no document exists, it says so and names the published source that could replace it.

Last checked against the code and the links: **12 Nov 2026**.

## How to read the status labels

| Label | Meaning |
|---|---|
| **Verified** | A published document was opened and the value in the code matches it. |
| **Partly verified** | The method or formula comes from the cited document; some details in the code are project choices (stated in the file). |
| **Derived** | Computed from other values in this repository (the calculation is shown). |
| **Real data** | Taken directly from a data provider (OpenStreetMap, TomTom, HERE, Mapbox, Google). |
| **Placeholder** | Chosen by hand "in the shape of the real model". **No source exists** in the repository. A candidate source is named so it can be replaced. |

## Files

| File | Covers |
|---|---|
| [01-vehicle-distribution-by-road-type.md](01-vehicle-distribution-by-road-type.md) | Vehicle mix (2W / car / 3W / LCV / bus / HCV) on each road type, lanes, the road-type emission split, and how they compare with Bengaluru survey data |
| [02-greenshields-speed-flow.md](02-greenshields-speed-flow.md) | The Greenshields (1935) paper: citation, link, what it says, what the code takes from it and what it adds |
| [03-pcu-and-capacity-irc106.md](03-pcu-and-capacity-irc106.md) | Passenger car units and capacity per lane, checked against IRC:106-1990 |
| [04-emission-factors-and-fleet.md](04-emission-factors-and-fleet.md) | Emission factors (g/km), Bharat Stage multipliers, fleet vintage mix, and the Indian sources for them (ARAI 2007, CPCB/TERI 2010) |
| [05-traffic-volumes-and-activity.md](05-traffic-volumes-and-activity.md) | Corridor counts, road-class volumes, junction counts, time-of-day profile, km per day, the published corridor totals, and the lever constants |
| [06-congestion-data-sources.md](06-congestion-data-sources.md) | TomTom, HERE, Mapbox and Google: which fields are used and which mappings are assumptions |
| [07-road-network-and-spatial.md](07-road-network-and-spatial.md) | OpenStreetMap roads, NH/SH/other designation, segment matching, projection, junction and spreading constants |
| [bibliography.md](bibliography.md) | Every reference with its full citation, link, and what was checked in it |

## Summary: every input and its status

| Input | Value in code | Where | Status | Details |
|---|---|---|---|---|
| Vehicle mix by road type (`ROAD_SPLIT`) | 5 rows, e.g. motorway 2W 28 %, local 2W 62 % | `src/gis/params.ts:23` | **Placeholder** | [01](01-vehicle-distribution-by-road-type.md) |
| Junction vehicle mix (`JUNCTION_BASE_SPLIT`) | 2W 49.95 %, car 36.16 % … | `src/gis/params.ts:32` | **Derived** from the corridor counts | [01](01-vehicle-distribution-by-road-type.md) |
| Road-type split of emission (NH / SH / other) | Output, not an input (live run: 27 / 10 / 63 %) | `src/traffic/engine.ts` | **Derived** from matched roads | [01](01-vehicle-distribution-by-road-type.md) |
| Lanes per direction by TomTom road type | 1 – 3 | `src/traffic/params.ts:47` | **Placeholder** | [01](01-vehicle-distribution-by-road-type.md) |
| Speed–flow shape `4r(1−r)` | — | `src/traffic/engine.ts:431` | **Partly verified** (Greenshields 1935) | [02](02-greenshields-speed-flow.md) |
| Flow floor 0.2, congested below r = 0.5, r ≥ 0.05 | 0.2 / 0.5 / 0.05 | `src/traffic/params.ts:64-68` | **Placeholder** (project choice) | [02](02-greenshields-speed-flow.md) |
| PCU factors | 0.5 / 1.0 / 1.2 / 1.4 / 2.2 / 2.2 | `src/traffic/params.ts:60` | **Verified** (IRC:106-1990 Table 1, 5 % column) | [03](03-pcu-and-capacity-irc106.md) |
| Capacity per lane | 300 – 2,000 PCU/lane/hr | `src/traffic/params.ts:47` | **Placeholder**, above the IRC:106-derived range | [03](03-pcu-and-capacity-irc106.md) |
| Emission factors at BS-IV (g/km) | 6 classes × 8 pollutants | `src/data/inventoryData.ts:30` | **Placeholder** | [04](04-emission-factors-and-fleet.md) |
| Stage multipliers (Pre-BS-IV … EV) | e.g. BS-VI PM2.5 × 0.16 | `src/data/inventoryData.ts:41` | **Placeholder** | [04](04-emission-factors-and-fleet.md) |
| Fleet mix by stage | e.g. 2W: 21 % pre-BS-IV | `src/data/inventoryData.ts:20` | **Placeholder** | [04](04-emission-factors-and-fleet.md) |
| Bharat Stage dates in the labels | BS-VI from April 2020 | `src/data/inventoryData.ts:11-17` | **Verified** (DieselNet) | [04](04-emission-factors-and-fleet.md) |
| Corridor counts (veh/hr) | 53,650 total | `src/data/emissionData.ts:35` | **Placeholder** | [05](05-traffic-volumes-and-activity.md) |
| Corridor totals per pollutant (`cal`) | PM2.5 548 g/hr … | `src/data/emissionData.ts:23` | **Placeholder** (no publication behind it) | [05](05-traffic-volumes-and-activity.md) |
| Road-class peak volumes | 7,000 … 850 veh/hr | `src/gis/params.ts:10` | **Placeholder** | [05](05-traffic-volumes-and-activity.md) |
| Time-of-day profile | peak 18:00 = 100 | `src/data/emissionData.ts:48` | **Placeholder** | [05](05-traffic-volumes-and-activity.md) |
| km per vehicle per day | 2W 35 … bus 400 | `src/data/inventoryData.ts:63` | **Placeholder** (survey names in the labels, no citation) | [05](05-traffic-volumes-and-activity.md) |
| Car→bus shift: 1.3 per car, 45 per bus | 1.3 / 45 | `src/model/inventory.ts:43` | **Placeholder** | [05](05-traffic-volumes-and-activity.md) |
| Mapbox / Google category → speed ratio | 0.85 … 0.15 | `src/traffic/params.ts:92,105` | **Placeholder** (categories are documented, ratios are not) | [06](06-congestion-data-sources.md) |
| TomTom, HERE speeds and road types | live | `src/traffic/*` | **Real data** | [06](06-congestion-data-sources.md) |
| OSM road network | 19,229 ways, 7,323 km | `public/data/bengaluru-roads.json` | **Real data** (ODbL) | [07](07-road-network-and-spatial.md) |
| Segment-to-road match | 40 m, within ~45° | `src/traffic/params.ts:38-39` | **Placeholder** (project choice) | [07](07-road-network-and-spatial.md) |
| Junction, stop-go and spreading constants | various | `src/gis/params.ts:32-52` | **Placeholder** | [07](07-road-network-and-spatial.md) |

## Delhi

Delhi is set up exactly like Bengaluru, and every Delhi number is a **placeholder** of the same kind. They are all in `src/data/cities.ts` (corridor counts, corridor totals, time-of-day profile, fleet stage mix) and `public/data/delhi-junctions.json` (36 junctions, counts and heavy shares). Real data: the road network, `public/data/delhi-roads.json`, fetched from OpenStreetMap on 12 Nov 2026 (`npm run fetch-roads -- delhi`, 24,254 ways). The junction coordinates were checked against it; every junction is within the 250 m / 400 m snapping distance of a mapped road.

- **Corridor totals** are set so Delhi's calibration factor for each pollutant equals Bengaluru's: Delhi total = Delhi bottom-up × (Bengaluru total ÷ Bengaluru bottom-up). For PM2.5: 1,707 × 0.187 ≈ 320 g/hr.
- **Fleet mix** is shaped by Delhi's rules (CNG / electric buses and autos, age limits on diesel and petrol cars, daytime entry limits on heavy goods vehicles) but the shares themselves have no source. Candidate source: a Vahan extract for Delhi RTOs.
- **Emission factors, stage multipliers, PCU, capacity and road-type mix** are shared with Bengaluru (files 01–04).

**Bottom line.** Two inputs are backed by a published document (IRC:106 PCU factors and the Greenshields speed–flow shape). The vehicle mix by road type, the emission factors and all traffic volumes are placeholders. The files below name the Indian publications that can replace them, and show where the placeholders already differ from those publications.

See also the full method write-up in [`METHODOLOGY.md`](../../METHODOLOGY.md).
