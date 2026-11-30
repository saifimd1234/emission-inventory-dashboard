# 01 · Distribution of vehicles across road types

How the dashboard decides **which vehicles are on which road**, and the source (or lack of one) for each number.

## 1. The vehicle mix by road type — `ROAD_SPLIT`

**Code:** `src/gis/params.ts:23`. Used by the QGIS map page (`src/gis/engine.ts:254, 474`) and the TomTom traffic page (via `ROAD_TYPES[].mix`, `src/traffic/params.ts:47`). Shown in the tables at `src/pages/GisMapPage.tsx:751` and `src/pages/TrafficPage.tsx:890`.

Share of each vehicle type in the traffic on that kind of road (each row adds to 1):

| Row | OSM class (QGIS page) | TomTom road type (TomTom page) | 2W | Car | 3W | LCV | Bus | HCV |
|---|---|---|---|---|---|---|---|---|
| 0 | motorway | Motorway | 0.28 | 0.38 | 0.02 | 0.12 | 0.06 | 0.14 |
| 1 | trunk | International road | 0.38 | 0.33 | 0.05 | 0.09 | 0.06 | 0.09 |
| 2 | primary | Major road | 0.50 | 0.31 | 0.07 | 0.05 | 0.05 | 0.02 |
| 3 | secondary | Secondary road, Connecting road | 0.56 | 0.28 | 0.09 | 0.04 | 0.025 | 0.005 |
| 4 | tertiary | Major local, Local, Minor local road | 0.62 | 0.24 | 0.10 | 0.03 | 0.01 | 0.00 |

**Status: Placeholder.** The file header says *"Placeholders in the shape of the real model — replace with the ATC counts, the classified volume survey and the agreed dispersion set."* The only reasoning given is the code comment: *"Freight and buses keep to the arterials; two-wheelers and autos fill the collectors."* No survey, report or paper is cited for any of the 30 numbers.

### What the published Bengaluru data say

| Source | What it reports | Value |
|---|---|---|
|[IARI] TERI for CPCB (2010), *Air quality assessment, emission inventory and source apportionment study for Bangalore city*, Table 3.17 (p. 78) | Registered vehicles in Bangalore, lakhs, 31 March 2005 | 2W 15.7, cars 3.18, 3W/cabs 0.75, others 1.67 (Source given in the report: Karnataka RTO statistics) |
| Same report, Figure 3.17 (p. 80) | Share of vehicles **counted on the road** in the survey vs share of **registrations** | 2W ≈ **50 %** of counted vehicles vs ≈ **75 %** of registrations. The other labels in the chart (27 %, 17 % counted; 17 %, 3 % registered) are cars/taxis and three-wheelers; read the printed chart on p. 80 for which is which (the PDF text layer does not keep the legend order) |
| Same report, Figure 3.16 (p. 79) | Average vehicles per day passing the surveyed points, by road category, lakhs | Arterial 1.1 (weekday) / 0.7 (weekend); sub-arterial 0.5 / 0.4; others 0.3 / 0.2; total 1.9 / 1.3 |
| UrbanEmissions (2018), *APnA: Air quality, emissions and source contributions analysis for the Greater Bengaluru region* (citing MoRTH 2017) | Registered fleet 2016, 6.7 million vehicles | 2W **73 %**, 4-wheelers **15 %**, 3W **4 %**, buses + LDV + HDV **8 %** |

Links: [TERI/CPCB Bangalore report (PDF, 8.6 MB)](https://cpcb.gov.in/displaypdf.php?id=QmFuZ2Fsb3JlLnBkZg==) · [APnA Bengaluru report (PDF)](https://urbanemissions.info/wp-content/uploads/docs/2018-12-UEinfo-APnA-Bengaluru-Web.pdf) · [CPCB source-apportionment page (all city reports)](https://cpcb.gov.in/source-apportionment-studies/)

### How the placeholders compare

- **Two-wheeler share.** The code puts 2W at 28–62 % depending on road type. The TERI on-road count is ≈ 50 % overall. The registered fleet (73–75 %) is not the right comparison: registrations over-count two-wheelers relative to what is on the road, as TERI's Figure 3.17 shows.
- **Variation by road type.** None of the sources above gives the mix **per road type**. TERI reports *how many* vehicles use arterial / sub-arterial / other roads (Figure 3.16) and the *overall* counted mix (Figure 3.17), not the mix on each category. The direction of the gradient in `ROAD_SPLIT` (more freight on arterials, more 2W/3W on local roads) is plausible but **unsourced**.
- **Heavy vehicles on motorways (HCV 14 %, bus 6 %)** have no source in the repository.

### What would replace it

1. **Classified volume counts** on a sample of roads of each type in the grid (the code comment names "ATC counts, the classified volume survey").
2. If counts are not available: the per-location classified counts in the TERI/CPCB Bangalore report (Chapter 3.3, *Vehicle counts & parking lot surveys*), grouped by the road category of each survey point.
3. The *Indian Highway Capacity Manual* (Indo-HCM, CSIR-CRRI, 2017), Chapter 5 *Urban Roads*, reports traffic composition on the urban road sections it surveyed. **Not opened for this review** — catalogue record: [TRID 1509422](https://trid.trb.org/View/1509422).

## 2. The junction vehicle mix — `JUNCTION_BASE_SPLIT`

**Code:** `src/gis/params.ts:32-33`, used at `src/gis/engine.ts:115-118`.

| | 2W | Car | 3W | LCV | Bus | HCV |
|---|---|---|---|---|---|---|
| `JUNCTION_BASE_SPLIT` | 0.4995 | 0.3616 | 0.0671 | 0.0382 | 0.0201 | 0.0134 |

**Status: Derived.** Each value is the corridor count of that class divided by the corridor total (`src/data/emissionData.ts:35`): 26,800 / 53,650 = 0.4995, 19,400 / 53,650 = 0.3616, and so on. `HEAVY_BASE = 0.0335` is bus + HCV = (1,080 + 720) / 53,650 = 0.03355. The counts themselves are placeholders (see [05](05-traffic-volumes-and-activity.md)). Each junction then tilts this mix by its own `heavy` share from `public/data/junctions.json` (also placeholder: *"Placeholder counts in the shape of the camera survey"*).

The 2W share of 49.95 % happens to match TERI's ≈ 50 % counted share; nothing in the repository says it was taken from TERI.

## 3. Lanes per direction — `ROAD_TYPES[].lanes`

**Code:** `src/traffic/params.ts:47-56`.

| TomTom road type | Lanes per direction | Mix row |
|---|---|---|
| Motorway | 3 | 0 |
| International road | 3 | 1 |
| Major road | 2 | 2 |
| Secondary road | 1.5 | 3 |
| Connecting road | 1 | 3 |
| Major local road | 1 | 4 |
| Local road | 1 | 4 |
| Minor local road | 1 | 4 |

**Status: Placeholder.** A network-wide average per TomTom class, not measured per road. TomTom's flow tiles do not carry a lane count ([TomTom vector flow tiles](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/vector-flow-tiles)). OpenStreetMap carries a `lanes` tag on some ways ([OSM wiki: Key:lanes](https://wiki.openstreetmap.org/wiki/Key:lanes)), which the road-fetch script does not download at present.

## 4. Mapping other providers' road classes onto these rows

The mix row a segment gets depends on its road type. For non-TomTom sources (`src/traffic/params.ts:92-102`):

| Provider value | → road type | Status |
|---|---|---|
| Mapbox `motorway`, `motorway_link` | Motorway | Placeholder mapping |
| Mapbox `trunk`, `trunk_link` | International road | Placeholder mapping |
| Mapbox `primary`, `primary_link` | Major road | Placeholder mapping |
| Mapbox `secondary` | Secondary road | Placeholder mapping |
| Mapbox `tertiary`, `link` | Connecting road | Placeholder mapping |
| Mapbox `street` / `service` | Local / Minor local road | Placeholder mapping |
| HERE functional class 1 / 2 / 3 / 4 / 5 | Motorway / Major / Secondary / Major local / Local | Placeholder mapping |
| HERE, no class: free-flow ≥ 70 / 50 / 40 / 30 km/h | Motorway / Major / Secondary / Connecting / else Local | Placeholder thresholds |

The class names come from the providers' documentation ([Mapbox Traffic v1](https://docs.mapbox.com/data/tilesets/reference/mapbox-traffic-v1/), [HERE Traffic API flow](https://docs.here.com/traffic-api/docs/flow)); the correspondence between them is an assumption of this project.

## 5. The split of emission by road designation (NH / SH / other)

**Code:** `designation()` in `src/traffic/params.ts:15`, matching in `src/traffic/engine.ts` (`matchWay`).

**Status: Derived — an output, not an assumption.** Since commit `faa48bb` each TomTom segment is matched to the nearest OpenStreetMap road and carries that road's designation:

- **National (Primary)** — OSM `ref` contains `NH` or `NE` + a digit.
- **State / district (Secondary)** — `SH` + a digit, or `MDR`, or `ODR`.
- **Other (Tertiary)** — everything else, including roads with no `ref`.

Live run, 19 Oct 2026, 40 km grid, PM2.5: national **27 %**, state/district **10 %**, other **63 %**, unmapped 0.3 % (from `METHODOLOGY.md` §8.3).

**Earlier assumption, now removed:** a fixed **60 / 20 / 20** split (national / state / other). No source was given for it, and the measured split puts about half that share on national highways.

The NH / SH / MDR / ODR tagging convention is from the [OSM India highway tagging page](https://wiki.openstreetmap.org/wiki/India/Tags/Highway), which is marked as a proposal and advises against using the NH `ref` inside cities. Details and the misclassification this causes are in [07](07-road-network-and-spatial.md).
