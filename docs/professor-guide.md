# How the emission inventory dashboard works

**A presentation guide grounded in the current working-tree code · 3 November 2026**

Start with this sentence: **“The project combines road geometry, traffic activity and fleet emission factors to estimate transport emissions, locates those estimates in a grid, and compares policy scenarios.”** The map is the display; the inventory is the calculation underneath it.

The project currently demonstrates a method. Counts, fleet composition, capacities and emission factors are marked as placeholders in the source. Provider traffic readings and OSM geometry are real inputs, but that does not make the resulting vehicle counts or emissions measured observations. There is no live camera or Vahan connection implemented.

## 1. The whole project: three calculation paths

```mermaid
flowchart TB
  F[Shared fleet counts, stage mix, emission factors and scenario levers]
  F --> D[Dashboard: corridor count x 1.2 km x fleet EF]
  F --> G[City grid: assumed road volumes plus junction activity]
  F --> T[Traffic grid: provider speed ratio converted to estimated flow]
  D --> DC[Calibrate to stored species total; corridor KPIs and six hotspots]
  G --> GC[Source cells; optional spatial spread; city grid statistics]
  T --> TC[Vehicle-km per cell x EF; area and road-type totals]
```

| View | What it answers | Activity source | Important distinction |
|---|---|---|---|
| Dashboard / Control levers | Which vehicles and engine stages dominate the example corridor? | Hard-coded six-class counts | 1.2 km assumed exposure length; species-specific calibration |
| QGIS map / City emission grid | Where would assumed road and junction activity place emission load? | Static OSM network, road-class volumes, 45 junctions | Independent of live traffic APIs; optional spread retains emission units |
| TomTom traffic | How do provider traffic conditions translate into estimated emissions over an area? | Chosen traffic snapshot, with a network provider | Counts inferred from speeds; road-type shares calculated from matching |
| Emission factors / Activity data | What numbers underpin the scenarios? | Shared code tables | Displayed daily distance assumptions are not used as the live traffic grid's VKT |

Do not compare these totals as if they covered the same geography, time treatment and calibration. The dashboard's six 200 m example cells are geographically separated junction boxes; the assumed 1.2 km is six cell lengths, not a measured Marathahalli–Silk Board route distance.

**Files:** `src/App.tsx`, `src/model/buildView.ts`, `src/model/inventory.ts`, `src/gis/engine.ts`, `src/traffic/engine.ts`.

## 2. Where the map comes from, and what is above what

```mermaid
flowchart TB
  B[Bottom: OpenStreetMap PNG basemap; Leaflet tile pane]
  B --> E[410: calculated emission / chosen metric canvas]
  E --> R[420: optional OSM road polylines]
  R --> V[425: optional provider traffic lines]
  V --> C[430: cell outlines]
  C --> A[440: domain boundary, selected cell, area box, highlighted road]
  A --> M[Top: junction markers and tooltips]
```

Arrows here mean **draw the next layer above the previous one**, not a mathematical dependency. Transparency blends their colours.

| Layer | Actual implementation | Does it calculate emission? |
|---|---|---|
| Basemap | `https://tile.openstreetmap.org/{z}/{x}/{y}.png`; greyscale CSS filter | No. Geographic context only |
| Model grid | Worker numeric arrays become RGBA colours in a canvas positioned by geographic bounds | Yes, the numbers underneath are model results; colouring itself adds no emission |
| Road lines | OSM file drawn as canvas polylines | Drawing is visual. The same file separately contributes geometry to the engines |
| Traffic lines | TomTom PNG raster overlay or Mapbox PBF decoded into canvas lines | Visual layer is independent of the computation snapshot |
| Outlines / frame / selection | Canvas lines and Leaflet rectangles / polylines | No |
| Junction markers | Leaflet markers on the city grid | Icons are visual; the separate junction-source switch controls their model term |

On the **city page**, road lines, junction icons and cell outlines are visible by default. Its model switches “Road sources” / “Junction sources” affect calculations; “Road lines” / “Junction icons” affect visibility only. On the **traffic page**, road and junction drawings are disabled; grid, optional traffic lines and selection remain.

The **dashboard inset** has a different stack: OSM tiles → dashed line connecting six junction locations → approximate 200 m rectangles → labels. It always shades the baseline species total. Scenario changes update dashboard totals and hotspot tables, but do not pass into this inset component.

**Alignment:** Leaflet displays a Web Mercator map (EPSG:3857). Computation uses a local Equidistant Cylindrical grid centred at 12.9716° N, 77.5946° E. Roads are projected into metres, model cells are calculated there, and corners are converted back to latitude/longitude for the overlay. Square metres belong to the projected coordinate system; this spherical local approximation is not a survey-grade ground-distance calculation. The canvas is stretched across its bounds, so this is not a general raster-reprojection engine.

**Files:** `src/gis/mapController.ts` (pane order, basemap, canvas), `src/gis/mapboxTraffic.ts` (vector overlay painting), `src/components/JunctionMap.tsx` (dashboard inset), `src/gis/projection.ts`.

## 3. The shared fleet model and every dashboard KPI

```mermaid
flowchart TB
  N[Six class counts and five-stage fleet fractions]
  N --> L[Apply volume changes, fleet levers and engine conversions]
  L --> EF[Fleet EF = sum of stage fraction x BS-IV EF x stage multiplier]
  EF --> E[Raw corridor emission = sum of class count x 1.2 km x fleet EF]
  E --> K[Multiply by fixed baseline calibration for selected pollutant]
  K --> O[KPIs, source shares, stage burdens, hotspot allocation and scenarios]
```

**Class order:** two-wheeler (2W), car, three-wheeler (3W), light commercial vehicle (LCV), bus, heavy commercial vehicle (HCV). **Stages:** Pre-BS-IV, BS-IV, BS-VI, CNG, electric. These are model buckets combining emission standard and fuel; they are not an exhaustive vehicle technology taxonomy. Pollutants: PM2.5, PM10, NOx, CO, VOC, BC, OC, SO2. CO₂ is not implemented.

For class `c`, stage `s`, pollutant `p`:

```text
EF[c,p] = Σs mix[c,s] × referenceEF[c,p] × stageMultiplier[s,p]       g/veh-km
rawEmission[c,s,p] = count[c] × mix[c,s] × 1.2 × referenceEF × multiplier
cal[p] = storedBaselineTotal[p] / rawBaselineEmission[p]
displayedEmission[p] = scenarioRawEmission[p] × cal[p]               g/hr
```

`cal` is derived from the no-lever baseline and remains the same for the scenario. This preserves relative scenario changes. The stored baseline totals are illustrative targets, not a measured or published inventory established by this repository. The city's two grid engines use fleet EF without this corridor calibration.

| Dashboard KPI / output | Exact meaning and calculation |
|---|---|
| Corridor total | Sum of class × stage emission, multiplied by `cal` |
| Total number of vehicles | Sum of scenario class counts, in veh/hr; baseline **53,650** |
| Largest contributor | Class with maximum emission; shows its emission share and vehicle-count share |
| Selected stage burden | `100 × stage emission / total emission`; subtitle compares `100 × stage vehicles / all vehicles` |
| Number share | Class count divided by all class counts |
| Emission share | Class or stage mass divided by the selected pollutant total |
| Scenario change | `100 × (scenario − baseline) / baseline` |
| Lever saving “alone” | Baseline minus a run with only that one global lever; combined saving is a separate full run |
| Hotspot allocation | Normalised fixed PM2.5 junction weight, tilted by heavy-vehicle share for other pollutants, multiplied by current corridor total |
| Hotspot intensity | Allocated junction emission divided by `junction baseline veh/hr × 0.2 km`; its denominator does not change with scenario counts |

Hotspot weighting is `a[j,p] = (storedPM25[j]/sumStoredPM25) × max(.25, 1 + tilt[p]×(heavy[j]−meanHeavy))`, then normalised across six junctions. `tilt` is NOx 3.2, BC 3, PM10 1.4, SO2 1.1, CO −2.4, VOC −2.6, PM2.5/OC 0. It is a heuristic spatial allocation, not a per-junction API emission estimate. A uniform scenario scales these existing weights rather than modelling junction-specific behavior.

**Worked PM2.5 baseline.** The six counts are 26,800 / 19,400 / 3,600 / 2,050 / 1,080 / 720 veh/hr. Computed fleet EFs are 0.0271024 / 0.0191136 / 0.0362592 / 0.217512 / 0.343536 / 0.543648 g/veh-km. The raw corridor sum is **2,923.231584 g/hr**; `cal = 548 / 2923.231584 = 0.1874637654`, so the displayed total is **548 g/hr**.

Example for 2W: `0.026 × (0.21×2.6 + 0.44×1 + 0.34×0.16 + 0.01×0.20) = 0.0271024 g/veh-km`. Its raw contribution is `26,800 × 1.2 × 0.0271024 = 871.613184 g/hr` before corridor calibration.

### Time, units and the six-cell heatmap

The dashboard hourly total does **not** multiply its count model by the selected hour's diurnal index. Changing the hour changes the relative daily extrapolation and heatmap, not the baseline 548 g/hr target. With diurnal index `d[h]`:

```text
daily mass = hourly mass × Σ24h d[h] / d[selectedHour]
g/veh-km = calibrated hourly mass / Σ(count × 1.2 km)
share = 100 × part mass / total mass
heatmap[j,h] = allocated junction mass[j] × d[h] / d[selectedHour]
```

Daily totals are assumed profiles, not sums of 24 observed API snapshots. The date picker stores a date but does not retrieve historical traffic or a different inventory. Hour comes from a browser-local clock unless overridden. The city model uses `d[h]/100`; the traffic model instead uses its fetched snapshot and ignores the header hour/date for computation.

**Current display issue:** the dashboard formatter can turn grams into kilograms/tonnes while the KPI card still prints a generic `g/hr` or `kg/day` unit. For example baseline NOx is internally 24,600 g/hr, but the headline formatting can produce `25 g/hr` instead of a correctly paired 25 kg/hr label. Use formulas, table units and exports when presenting; this guide documents rather than changes that UI behavior.

**Files:** `src/data/emissionData.ts`, `src/data/inventoryData.ts`, `src/model/inventory.ts` (`fleet`, `emit`, `fleetEF`, `conv`), `src/model/buildView.ts` (`buildView`, `kpis`, hotspots, heatmap).

## 4. Live traffic: exactly what goes in and what is inferred

```mermaid
flowchart TB
  A[Grid footprint and API detail zoom]
  A --> B[Fetch provider snapshot; decode vector geometry / response shapes]
  B --> C[Clip tile buffers; project segments into local metres]
  C --> D[Normalise congestion to speed ratio; optional multi-source adjustment]
  D --> E[Assumed lanes, capacity, PCU and class mix produce estimated flow]
  E --> F[Sample segment length into cells; flow x length gives vehicle-km/hr]
  F --> G[Cell emission = sum of class vehicle-km/hr x fleet EF]
  G --> H[Sum selected cells into class, road-type and area totals]
```

| Provider / request | Response consumed by this code | What is assumed or left unused |
|---|---|---|
| TomTom relative PBF flow | Line geometry, `road_type`, relative `traffic_level`, `traffic_road_coverage`, `road_closure` | No count, class mix, lanes or EF supplied by this endpoint |
| TomTom absolute PBF flow | Geometry and `traffic_level` in km/h; requested with 1 km/h step | Aggregated into cell mean speed; not exactly joined segment-by-segment to relative features |
| HERE v7 `/flow` | `location.shape.links.points`, link `functionalClass` if present; `currentFlow.speedUncapped` else `speed`, `freeFlow`, `traversability` | Speeds converted m/s → km/h; uses capped ratio. `jamFactor`, `confidence`, advanced lane data are not used |
| Mapbox Traffic v1 PBF | `traffic` layer geometry, `congestion`, `class`, `closed` | Category → ratio is a project assumption: low .85 / moderate .60 / heavy .35 / severe .15 |
| Google Routes `computeRoutes` | Encoded route polyline plus `travelAdvisory.speedReadingIntervals` | NORMAL .85 / SLOW .50 / TRAFFIC_JAM .20 are project assumptions; all probe segments assigned “Major road” |
| TomTom clicked-point JSON | Current/free-flow speeds and times, FRC, confidence, closure, coordinates | Diagnostic panel only; this response does not overwrite the gridded calculation |

TomTom documents the tile tags and speed semantics; HERE documents its speed units and confidence; Mapbox and Google document congestion categories rather than these numerical ratio mappings. See [TomTom vector flow](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/vector-flow-tiles), [HERE flow](https://docs.here.com/traffic-api/docs/flow), [Mapbox Traffic v1](https://docs.mapbox.com/data/tilesets/reference/mapbox-traffic-v1/), and [Google traffic-aware polylines](https://developers.google.com/maps/documentation/routes/traffic_on_polylines).

### Speed → flow → vehicle-km → emission

For each open network segment, let `r` be its speed ratio, clamped to **0.05–1**. Let capacity per direction be `C = assumed lanes × assumed PCU/lane/hr`. For the mix row, `meanPCU = Σc share[c] × PCU[c]`.

```text
φ(r) = 4r(1−r)                    when r ≤ 0.5
φ(r) = 0.2 + 0.8×4r(1−r)          when r > 0.5
q = C × φ(r) / meanPCU            estimated vehicles/hr per direction
VK[c,cell] += q × share[c] × lengthInsideCell[km] × dirs × classScale[c]
E[cell] = Σc VK[c,cell] × EF[c]    g/hr
```

This is a Greenshields-shaped speed–flow approximation plus the project's 20% free-flow floor. The code's PCU values are **0.5 / 1 / 1.2 / 1.4 / 2.2 / 2.2**. Their code comment cites IRC:106-1990; do not describe that fixed set or the capacities below as validated for this traffic mix. The existing `METHODOLOGY.md` contains an earlier PCU-column audit; it is a research lead, not validation performed by this guide.

| Network road type | Lanes / direction | PCU / lane / hr | Fallback free-flow km/h | Vehicle-mix row |
|---|---:|---:|---:|---:|
| Motorway | 3 | 2,000 | 70 | 0 |
| International | 3 | 1,800 | 60 | 1 |
| Major | 2 | 1,800 | 50 | 2 |
| Secondary | 1.5 | 1,500 | 42 | 3 |
| Connecting | 1 | 1,400 | 36 | 3 |
| Major local | 1 | 800 | 30 | 4 |
| Local | 1 | 500 | 25 | 4 |
| Minor local | 1 | 300 | 20 | 4 |

Unknown road types fall back to Local. No per-road lane inventory is fetched. Mix rows are shared with the city model:

| Row | 2W | Car | 3W | LCV | Bus | HCV |
|---|---:|---:|---:|---:|---:|---:|
| 0 | .28 | .38 | .02 | .12 | .06 | .14 |
| 1 | .38 | .33 | .05 | .09 | .06 | .09 |
| 2 | .50 | .31 | .07 | .05 | .05 | .02 |
| 3 | .56 | .28 | .09 | .04 | .025 | .005 |
| 4 | .62 | .24 | .10 | .03 | .01 | 0 |

**Illustrative major-road calculation:** at `r=.6`, `φ=.968`, `C=3600`, row-2 `meanPCU=.868`; `q≈4014.75 veh/hr/direction`. A 0.2 km, one-direction stretch receives about 802.95 veh-km/hr. Car share .31 yields 248.91 car-km/hr; multiply by car EF .0191136 for **4.76 g/hr of car PM2.5**. Sum all six classes for the segment's total. These are assumed inputs for teaching, not observed counts.

**Why slower traffic need not raise this model's emission:** flow peaks at `r=.5`. Below .5, a lower ratio reduces estimated throughput; EF remains constant. At `r=.6`, `φ=.968`; at `r=.7`, `.872`; at `.2`, `.64`. The traffic grid has no explicit idling term or speed-dependent EF. It therefore cannot substantiate a general claim that a standstill emits less pollution.

**Direction issue to disclose:** `tileSegments` currently sets `dirs=1` for `one_side` and `2` otherwise. TomTom documents `full` as covering a one-way road, so multiplying a full one-way feature by two alongside per-direction lanes may overestimate it. This is an unresolved interpretation requiring a live-feature audit, not an established correction. HERE and Mapbox adapters explicitly use `one_side`.

**Files:** `src/traffic/providers.ts`, `tomtom.ts`, `mvt.ts`, `params.ts`, `engine.ts` (`tileSegments`, `rasteriseTraffic`, `compute`).

## 5. What “aggregation” means, and whether providers are equivalent

There are three different operations: **providers aggregate their underlying observations**, this app **blends provider congestion**, and the grid **sums emission spatially**. None means that an endpoint supplies this app's six-class emission inventory.

```mermaid
flowchart TB
  S[Loaded TomTom / HERE / Mapbox / Google observations]
  S --> B[Each provider: length-weighted speed ratio on 500 m blocks]
  B --> W[Blend available block ratios with user weights]
  W --> R[Scale existing network segment ratios by blend / network block ratio]
  R --> F[Re-estimate flow and vehicle-km on that one network]
  F --> E[Recalculate cell emissions and sum selected area]
```

**Network selection:** first available key in TomTom → HERE → Mapbox order is requested as the network; the engine can fall back to a loaded network with usable segments. Selecting HERE with a TomTom key still usually calculates on TomTom geometry with HERE congestion adjustments. Google alone is insufficient: its routes are samples, not a complete network in this implementation.

For provider `s` on block `b`, segment weight is `w=length × dirs`. Closed segments are excluded. A source counts as present only with **at least .05 direction-km** in that block.

```text
R[s,b] = Σsegments(w × clampedRatio) / Σsegments(w)
Rblend[b] = ΣavailableSources(weight[s] × R[s,b]) / ΣavailableSources(weight[s])
adjust[b] = Rblend[b] / R[network,b]
adjustedRatio[segment] = clamp(originalRatio × adjust[b], .05, 1)
```

Within each source, road lengths weight the block ratio. Across sources, configured source weights weight their block ratios; a provider's greater road length does not itself give it greater cross-provider weight. Defaults are one for each source. This is not confidence weighting, deduplication of independent observations, or statistically optimal fusion.

| Situation | Current behavior |
|---|---|
| Aggregate mode, provider missing on a block | Omit it and renormalise the remaining positive weights |
| Aggregate mode, no positively weighted observation | Keep network ratio (adjustment 1) |
| Single alternative source missing on a network block | Apply an area-wide relative factor derived from overlapping network/source blocks; this is imputation |
| Selected source not loaded | Fall back to the network and flag missing |
| API key/rate-limit error | Stop that source's jobs for the load; report errors; usable network fallback may remain |
| Google sampling | Routes between neighbours on an approximately 8 km lattice, eastward and northward; incomplete direction and network coverage |

The engine also scales network absolute speeds by the adjustment factor when available; it does not replace them with exact alternative-source speeds at every segment. Relative ratios are clamped after adjustment, whereas adjusted absolute speeds are not similarly capped. Consequently, the two can become inconsistent.

**Coverage shown in the source panel** is the fraction of network direction-km lying in blocks where a provider has enough road data. It is not the percentage of exactly matched road segments or the percentage of vehicles observed. Source statistics describe the full loaded grid, even when emission totals use a smaller drawn area. Previously loaded sources stay in the worker; aggregate computations may include those retained sources, and failures should be checked in the panel.

Providers are not interchangeable: geometry, network coverage, road classification, update time and category granularity differ. TomTom/HERE offer numerical speed information in these integrations; Mapbox/Google categories require assumed ratios. Probe routes can repeat roads; no dedicated Google overlap-deduplication exists. A 500 m block can contain several roads or a bridge and its street below. Blending does not guarantee a better estimate.

**When can results match?** Selecting the network itself leaves it unchanged. Aggregate with only that source and positive weight gives the same result. Identical overlapping block ratios also give adjustment 1. Different ratios generally change results, but the speed–flow function is nonlinear: emission from a blended ratio is not the mean of independently calculated emissions. If the network provider changes, geometry, capacity mapping and road mix may change too; that is more than a congestion comparison.

**Helpful use:** compare agreement on the same network/footprint and snapshot window; identify missing coverage and disagreement; investigate sensitivity. To claim improved accuracy, first compare with classified traffic counts and calibrate mappings and weights. This run checks algorithm behavior offline; it does not establish which provider is more accurate in Bengaluru or whether all credentials return usable data.

**Displayed traffic lines can differ from calculation source.** The current UI chooses Mapbox lines when Mapbox is selected and keyed; otherwise TomTom when keyed, otherwise Mapbox. HERE/Google/aggregate calculations can therefore have TomTom lines above them. Display tiles also reload with map navigation and can be newer than the cached computation snapshot.

**Files:** `src/traffic/sources.ts` (`networkFor`, `neededSources`), `engine.ts` (`rasteriseBlocks`, `adjust`), `trafficWorker.ts`, `src/pages/TrafficPage.tsx` (`lineSource`, source panel).

## 6. Road classification, gridding and traffic KPIs

The computation does not distribute the total with fixed **60/20/20** road shares. That is an older method still described in the README. Current road shares are outputs of the traffic activity matched to OSM.

**OSM acquisition:** `scripts/fetch-roads.mjs` queries Overpass once and saves `public/data/bengaluru-roads.json`. It requests motorway, trunk, primary, secondary, tertiary and their links over a nominal 60 km square. Residential/service roads are not requested. Geometry is simplified at 6 m tolerance; coordinates are stored as integers in 10⁻⁵ degrees. The present file reports **19,229 ways**, fetched **27 September 2026**. A “way” is a mapped piece, not necessarily an entire named road.

**Two distinct road classifications:** OSM highway class and provider road type select activity assumptions; route **designation** groups reports. This app calls NH/NE refs “Primary”, SH/MDR/ODR refs “Secondary”, and all other mapped refs/names “Tertiary”. Those names do not equal OSM's `primary/secondary/tertiary` highway tags. A motorway with no NH ref is reported as Other.

For reporting, each traffic segment matches the closest approximately parallel OSM way within **40 m**. It tries the segment midpoint, then quarter points; `|cos(angle)|≥.7` rejects near-perpendicular cross streets. No match → **Unmapped**, kept as a separate emission group. Matching is heuristic and does not resolve every overpass or parallel carriageway.

Segments are sampled at steps no longer than `min(cellSize/3, 30 m)`. Each step's length belongs to its midpoint cell. Tile buffers are clipped to prevent cross-tile buffer duplication; this is not universal duplicate-road removal. Grid-edge and cell assignments remain approximate.

| Traffic output | Formula / interpretation |
|---|---|
| Total emission | `Σselected cells Σselected classes VK[c,cell] × EF[c]`, g/hr |
| Class emission | `Σselected cells VK[c,cell] × EF[c]` |
| Vehicles on road | `Σcells VK[c,cell] / max(cellSpeed,3 km/h)`; inferred instantaneous stock, not unique travellers or veh/hr flow |
| VKT per vehicle | `class total VK / inferred class N`; effective distance travelled in a one-hour interval |
| Cell speed | Absolute-speed direction-length mean if available; otherwise assumed free-flow × ratio mean |
| Area speed KPI | Absolute-speed weighted mean only; currently returns zero when no absolute speeds exist, even if cells use fallback speeds |
| Area inferred free flow | Area mean speed divided by length-weighted mean speed ratio; an aggregate approximation |
| Congestion map | `1 − Σ(r×w)/Σw` for each cell |
| Extra travel-time KPI | `Σ(w/r)/Σw − 1`, shown as a percentage; different from the map's speed-loss percentage |
| Congested-road share | Open direction-km at `r≤.5` divided by all open direction-km |
| Closed distance | Closed segment direction-km; these segments produce zero activity in this model |
| Road-group emission/share | Sum matched segment activity × EF in each of NH / SH-district / Other / Unmapped; share = group / total |
| Emission per road km | Group emission divided by mapped OSM way length; both carriageways may count; Unmapped has no denominator |
| Road-type map | Group with largest mapped OSM length in each cell; may differ from the group contributing most emission |
| Drawn-area total | Entire cells intersected by box indices, clipped to grid; no fractional-cell polygon clipping |

Within floating-point precision, **cell emission sum = selected-class emission sum = all road-group emission sum = total**. Class/road **masses** and vehicle-km can be summed; speeds, ratios, shares, intensity and percentile values need appropriate weights or recomputation. Never sum consecutive segments' veh/hr flows to count unique vehicles. Clicked-road emission includes matched ways sharing the selected route ref, or name for Other roads, within the area; it is not just the clicked pixel.

**Files:** `src/traffic/engine.ts` (`matchWay`, `sampleSeg`, `compute`, `road`), `src/traffic/params.ts` (`designation`), `src/pages/TrafficPage.tsx` (`areaCells`, tables, exports).

## 7. City grid: road sources, junctions and spatial spread

```mermaid
flowchart TB
  R[OSM class length x assumed volume x vehicle split x EF x hour factor]
  J[Junction count x local split x EF x queue distance x stop-go x hour]
  R --> S[Add road and junction source emission to metric cells]
  J --> S
  S --> G[Optional Gaussian spread and manual wind tail]
  G --> L[Blend 35 percent local source with 65 percent spread by default]
  L --> K[Calculate raw-grid KPIs]
  K --> D[Optional display smoothing, colour ramp and Leaflet canvas]
```

```text
road(cell) = Σroad,class effectiveLength × peakVolume × classShare × EF × classScale × h
effectiveLength = sampled km × linkFactor × oneWayFactor × junctionInfluence
junctionInfluence = 1 + .6 × Σj (junctionVehicles/8000) × exp(−distance²/(2×1000²))
junction(j) = Vj × .35 km × stopGo[p] × congestion × h × Σclass(splitj × EF × classScale)
source = road cells + junction emission spread near the junction
h = diurnal[selectedHour] / 100
```

Peak road-class volumes: **7,000 / 5,200 / 3,400 / 1,900 / 850 veh/hr** for motorway → tertiary. One-way ways receive factor .5; links receive .35. These are assumptions on activity, not measured lengths. The city engine's reported inspector “road km” is based on these weighted lengths and junction influence, so it is not a pure physical network length.

The 45 junctions come from `public/data/junctions.json`. Each snaps to an arterial within 250 m, otherwise any mapped road within 400 m, otherwise stays at its original coordinates. Bus/HCV shares are tilted by the junction's heavy fraction relative to .0335; LCV tilts by its square root, light categories are rescaled to fill the remaining share. Queue emission is splatted with a Gaussian **σ=120 m**, truncated at about three σ; at sufficiently coarse resolution (`120/cellSize < .35`) it goes directly into one cell. Junction gain and the additional stop-go source are two different heuristics and require calibration to avoid overstating junction activity.

Stop-go multipliers, in pollutant order PM2.5 / PM10 / NOx / CO / VOC / BC / OC / SO2: **2.4 / 2.8 / 2 / 3.2 / 3.5 / 2.6 / 2.4 / 1.7**. Congestion slider affects the junction term, not every road's EF or volume.

For the “Dispersed” layer:

```text
sigmaCells = sigmaMetres × speciesSpreadMultiplier / cellSizeMetres
G = normalised Gaussian(source, sigmaCells)
beta = windSpeed / (windSpeed + 3)
spread = (1−beta)×G + beta×downwindFilter(G)
load = localShare×source + (1−localShare)×spread
```

Default σ is **400 m**, local share **.35**, wind **0 m/s**; direction **240° from** when wind is enabled. Species spread multipliers are **1 / .75 / 1.1 / 1.3 / 1.2 / .9 / 1 / 1.2**. Wind tail e-folding distance is **150 m per m/s × wind speed**. Wind is manual; no weather API, mixing height, atmospheric chemistry or deposition calculation is implemented. The result is emission load in g/hr/cell, optionally divided by cell area for g/hr/km². It is not ambient µg/m³, AQI or a validated exposure estimate.

**Mass at boundaries:** Gaussian weights sum to one, but zero padding lets mass leave the finite grid. Junction splatting near an edge also discards out-of-grid weights without renormalising inside. Thus the displayed spread sum need not equal the source sum. “Emitted in grid” always sums the source cells; it does not sum the dispersed picture. The source comments and older methodology's blanket conservation statement need this qualification.

### City-grid KPIs and appearance

| Output | Implemented rule |
|---|---|
| Emitted in grid | Sum of source cells before the later dispersion step; remains g/hr even in density display |
| Busiest cell | Maximum unsmoothed model load (or density if selected) |
| Active / loaded cells | Values strictly above .001 × peak |
| Mean loaded cell | Mean over active cells, not all cells in the domain |
| 95th percentile | Approximate histogram threshold, using 2,048 log bins over active values |
| Top 5% hold | Approximate mass share of the highest 5% of active cells; includes fractional histogram bin |
| Hotspot area | Count of cells with load ≥ .25 × peak, multiplied by cell km²; a relative threshold, not a health standard |
| Road cells | Cells with any weighted road geometry; includes cells that may have no displayed emission under a filter |

With levers, baseline and scenario share geometry and non-fleet assumptions. City map colour is referenced to baseline; “lock scale” also removes the current diurnal multiplier from the reference peak. Default logarithmic colour covers three orders of magnitude; very small values become transparent. Linear / quantile scales change colour, not mass. Change view uses relative change and masks near-zero baseline cells; the diverging legend uses a rounded domain informed by the 98th percentile of absolute changes.

“Smooth” is an additional visual blur of up to three **cells**, followed by interpolating values between cell centres. At 200 m, default smoothness .4 gives visual σ=1.2 cells = 240 m on top of physical-model spread. KPIs are calculated before this visual blur. **Current export detail:** city `.asc` exports `MapController.values`, which receives the visually smoothed values in Smooth mode. Despite UI text saying exports are unsmoothed, the code exports the display field. Switch to **Grid** before exporting a grid you want to match the KPI cell values. Cell inspector attribution is approximate: it omits wind and simplifies the junction splat, so its component totals may not reconcile exactly with the displayed cell.

**Files:** `src/gis/params.ts`, `engine.ts` (`buildGeometry`, `run`, `blur`, `advect`, `gridStats`, `inspect`), `src/pages/GisMapPage.tsx`, `src/gis/colorScale.ts`.

## 8. “256 px raster, 512 px vector”: the correct explanation

**That is a common rendering convention, not a universal raster-versus-vector rule.** A raster tile is an image; a vector tile contains coordinates and attributes that the client draws. TomTom raster flow accepts **256×256 or 512×512** pixels. Its vector traffic coordinates use an extent of **4096 units**; those units are not image pixels. Mapbox GL commonly uses a 512-pixel tile display convention, while this project uses Leaflet's default 256-pixel convention. Sources: [TomTom raster sizes](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/raster-flow-tiles), [TomTom vector extent](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/vector-flow-tiles), [Mapbox tile/zoom conventions](https://docs.mapbox.com/help/glossary/zoom-level/), [Leaflet options](https://leafletjs.com/reference).

```mermaid
flowchart TB
  Z[Geographic tile address: z / x / y]
  Z --> R[Raster: PNG image pixels; this project requests 256 x 256]
  Z --> V[Vector: road geometry plus attributes in a declared coordinate extent]
  R --> D[Leaflet draws context and traffic lines]
  V --> C[Project converts coordinates to metres, then assigns segment activity to cells]
  C --> E[Model cell size: 200 m by default; independent of tile pixels]
```

Keep these **five sizes** separate:

| Quantity | Meaning | In this project |
|---|---|---|
| PNG dimensions | Number of image samples, not ground metres | OSM conventional 256 px; TomTom explicitly `tileSize=256` |
| Tile address zoom `z` | Geographic subdivision into `2^z × 2^z` tiles | Calculation detail z12 or z13; independent of interactive map zoom |
| Vector extent | Coordinate quantisation within a tile | Read per-layer `extent`; default 4096. Geometry projects using `tileIndex + coordinate/extent` |
| Leaflet display tile size | CSS-pixel footprint used by its tile grid | 256 by default for both PNG and custom Mapbox vector canvas |
| Emission cell size | Metric square storing model results | 50–1,000 m, default 200 m |

At the same slippy-map `z/x/y`, a 512-pixel raster generally covers the **same geographic footprint** as a 256-pixel version, with twice as many image samples per side and four times as many pixels. It does not double the road length or emission. Decoded RGBA memory rises from about .25 MiB to 1 MiB per image before overhead; compressed download size varies.

At latitude φ, approximate tile width is `2π×6378137×cos(φ)/2^z` metres; image ground sampling is that width divided by PNG pixels per side. Near Bengaluru:

| API zoom | Approximate tile width | 256 px sampling | 512 px sampling |
|---|---:|---:|---:|
| 12 | 9.53 km | 37.2 m/px | 18.6 m/px |
| 13 | 4.77 km | 18.6 m/px | 9.3 m/px |

These describe visual sampling, not accuracy of traffic observations. A 4096-unit vector grid has finer coordinate increments, but does not imply metre-accurate roads or speed measurements.

**Project-specific effects:** changing only traffic PNG resolution improves display sampling and changes bandwidth/memory; computed KPIs do not read these pixels. Merely changing Leaflet `tileSize` changes its tile placement convention and can cause mismatched footprints unless address zoom and provider settings are coordinated. A higher-density PNG can still be displayed in the same 256 CSS-pixel footprint. Mapbox GL's 512 convention introduces a one-level camera-zoom comparison with 256-based maps; do not apply a blanket `zoomOffset=-1` to this custom Leaflet vector decoder. It already projects its geometry directly from `z/x/y` and `extent`.

Changing the **API detail zoom**, by contrast, changes which traffic features arrive and how many tiles are needed, so totals can change. Changing interactive **map zoom** just changes display/context traffic requests; it does not alter the worker's z12/z13 calculation setting. Increasing CSS/device-pixel ratio only makes canvas drawing sharper.

## 9. Changing the emission cell size: what actually changes

```text
n = max(4, min(pageLimit, round(requestedDomainKm × 1000 / cellMetres)))
actualDomainKm = n × cellMetres / 1000
cellAreaKm2 = (cellMetres / 1000)²
```

City limit is **1,200 cells per side**; traffic limit **600**. The cap trims domain size; it does not increase cell size to preserve the requested domain.

| Cell size | City grid at requested 40 km | Traffic grid at requested 40 km | One cell area |
|---|---|---|---:|
| 50 m | 800² = 640,000; 40 km side | 600² = 360,000; **30 km side** | .0025 km² |
| 75 m | 533² = 284,089; 39.975 km | Same | .005625 km² |
| 100 m | 400² = 160,000; 40 km | Same | .01 km² |
| 200 m | 200² = 40,000; 40 km | Same | .04 km² |
| 500 m | 80² = 6,400; 40 km | Same | .25 km² |
| 1,000 m | 40² = 1,600; 40 km | Same | 1 km² |

**For a fixed footprint and traffic snapshot:** mass and vehicle-km approximately preserve their area totals when regridded. Smaller cells separate roads and junctions; larger cells combine them. A single 1 km square covers the area of 25 cells of 200 m, but only sums them exactly when the grids nest and boundary sampling agrees. This engine rasterises segments anew; it does not resize the previous colour image.

Per-cell mass often falls as cells get smaller, while **density** or the peak can rise as sources concentrate into less area. Neither trend is guaranteed for every alignment. Hotspot area changes because it is defined relative to that resolution's peak. Averaging cell speeds before `N=VK/v` means estimated vehicles can change even when emission sums match. City Gaussian σ in cells changes to keep a specified physical σ in metres; the extra Smooth appearance blur is measured in cells and therefore changes physical width when resolution changes.

**For this implementation's caps and rounding:** 40 km/50 m on the traffic page becomes 30×30 km, so totals and API request counts can fall because the area changed. At 75 m, rounding slightly changes the boundary. Drawn boxes also select different whole cells. A statement that “cell size never affects total or API requests” needs these exceptions.

**Workload:** halving cell width at constant domain gives roughly four times the grid elements and array memory; more work may also be needed to sample segments. Full worker memory includes many fields, class × group arrays, geometry and rendered colours. A smaller cell does not supply a more accurate fleet mix, EF or traffic observation.

The default 40 km/200 m footprint needs **25 tiles at z12 → 50 TomTom calls** for relative+absolute, or **81 tiles at z13 → 162 calls**. The limit is **150 geographic tiles per style**, so 81 tiles is allowed despite 162 total TomTom calls. HERE and Mapbox use one job per geographic tile; Google requests one job per probe route. These counts exclude basemap, visual traffic tiles, click requests and separate road-file loads. Detail labels “Main roads” and “All roads” do not guarantee every physical road has a reading.

**Files:** `src/gis/projection.ts` (`gridGeom`), both `params.ts`, both grid engines, `src/pages/TrafficPage.tsx` (`tileSet`). Use the calculator in the HTML guide to inspect requested versus actual footprints.

## 10. What is constant, variable, fetched or assumed

| Input / setting | Origin and storage | Behavior and status |
|---|---|---|
| Road geometry / OSM class / name / ref | Static `public/data/bengaluru-roads.json` | Changes only when file is replaced/refetched; real mapped geometry with incomplete coverage |
| City junction count, location, heavy share | `public/data/junctions.json` | 45 illustrative survey-shaped entries; file input, not a camera API |
| Corridor counts, species baseline totals, PM weights, diurnal curve | `src/data/emissionData.ts` | Hard-coded placeholders |
| Fleet mix, reference EF, stage multipliers | `src/data/inventoryData.ts` | Hard-coded placeholders; EF varies by class, pollutant and scenario, not traffic speed |
| Daily VKT assumptions | `inventoryData.ts`, displayed EF/activity tables | 35 / 47 / 175 / 200 / 400 / 200 km/day; not multiplied into either grid's live activity |
| Stage EV residual | `inventoryData.ts` | PM2.5 .20, PM10 .34, BC .03, OC .06 times reference; gases zero; illustrative non-exhaust proxy without lifecycle accounting |
| Road-class volume / mix, queue, stop-go, influence | `src/gis/params.ts` | Constants until code edited; city model only except shared mix |
| Lanes, PCU, capacities, fallback speeds, ratio floors | `src/traffic/params.ts` | Traffic-model assumptions; not fetched per road |
| Provider traffic | Worker session cache of API jobs | Variable across refreshes, coverage and fetch times |
| Category-to-ratio values | `src/traffic/params.ts` | Fixed assumptions for Mapbox/Google |
| Aggregate weights / source choice | Traffic page settings | User-controlled; defaults 1; no learned uncertainty weighting |
| Grid size / metric / area / vehicle filter | Per-page settings | Recomputes geometry, totals or rendering as needed |
| Pollutant / levers / engine transfers | Shared React `AppState` | Shared across pages; grid “apply levers” can choose baseline instead |
| Wind / sigma / local share / junction congestion | City page settings | Manual model controls, not weather or provider-derived inputs |
| Opacity / grid lines / displayed roads / traffic lines | Map settings | Appearance only; do not change numeric source activity |
| Date / city picker | Shared header state | No historical loader; only Bengaluru option is implemented |
| API keys | `VITE_*` build inputs or browser localStorage | Per-provider setup; static browser app, not a backend credential service |

### How the levers are handled

```mermaid
flowchart TB
  U[User changes a fleet lever, class percent or conversion]
  U --> F[fleet recomputes class counts and stage fractions]
  F --> E[fleetEF recomputes g/veh-km; classScale = scenario count / base count]
  E --> D[Dashboard recalculates calibrated corridor mass]
  E --> G[City worker reruns source and spread]
  E --> T[Traffic worker rescales snapshot activity and applies new EF]
```

Order in `fleet`: global traffic → 2W electrification → scrapping → car/modal or HCV adjustment → bus addition → per-class traffic → absolute engine conversions. Electrification removes Pre stock then BS-IV stock, capped by availability; scrapping moves a share of Pre to BS-VI. Conversions preserve class counts and move at most the available source-stage share; multiple transfers run in order. Positive modal shift adds buses at **1.3 car occupants / 45 bus occupants**; a separate metro fleet is not modelled. Freight-window removal reduces this hour's HCVs but does not add them to a stored night-hour inventory.

**Implementation interaction:** if modal or HCV lever is nonzero, its count is assigned from the original class count, overwriting the earlier global traffic scaling for that class; the bus addition still uses globally scaled car demand. Thus global and modal/HCV changes do not fully compound as labels might imply. Per-class percentages then multiply the resulting counts. Policy scenarios do not solve a transport network equilibrium: they do not reroute vehicles or feed reduced traffic back into provider congestion or capacity.

## 11. Files, workers, refreshes and exports

```mermaid
flowchart TB
  UI[React page state and controls]
  UI --> W[Web Worker: load files / API snapshot; cache geometry and numeric inputs]
  W --> C[Compute: source activity, cells, sums, statistics and colours]
  C --> R[Result arrays and metadata; discard stale request IDs]
  R --> M[Main thread: Leaflet canvas, legends, tables and inspectors]
  M --> X[Downloads: ASC + PRJ, CSV, junction GeoJSON]
```

The main thread handles React and map interactions. The two workers do expensive array computation. Model changes are debounced about **60 ms**. The city worker caches geometry and scenario/baseline runs. The traffic worker caches provider jobs for its lifetime, with six fetches in parallel. Its cache has **no time-to-live**; Refresh clears it. React's minute clock does not periodically refetch traffic. Fetch timestamps are browser retrieval times, not guaranteed provider observation times. Adjacent tiles and different providers need not describe the exact same instant.

Page setting objects persist while navigating away and back within the loaded app. Shared React scenario state is not permanently saved; reloading resets it. API keys entered in the page persist in localStorage. The app is a browser frontend; there is no implemented traffic archive, database or scheduled backend.

| Files | Responsibility |
|---|---|
| `src/App.tsx`, `src/model/buildView.ts` | Shared state, navigation, dashboard view calculations |
| `src/data/emissionData.ts`, `inventoryData.ts`, `src/model/inventory.ts` | Input tables, scenario fleet, EF and mass math |
| `scripts/fetch-roads.mjs`, `public/data/*` | OSM download/preparation and saved road/junction inputs |
| `src/gis/projection.ts`, `params.ts`, `engine.ts`, `gridWorker.ts` | Metric grid, city assumptions, sources/spread, worker messaging |
| `src/traffic/sources.ts`, `providers.ts`, `tomtom.ts`, `mvt.ts` | Provider selection, HTTP adapters, tile math and PBF decoding |
| `src/traffic/params.ts`, `engine.ts`, `trafficWorker.ts` | Inferred flow, matching, aggregation, summaries and caching |
| `src/gis/mapController.ts`, `mapboxTraffic.ts`, `colorScale.ts` | Draw order, traffic-line painting and model colour mapping |
| `src/pages/GisMapPage.tsx`, `TrafficPage.tsx`, `src/gis/format.ts` | Controls, inspectors and downloads |
| `qgis/load_emission_grid.py` | Opens exported grid and supporting data in desktop QGIS |

**Export semantics:** `.asc` is an ESRI ASCII numeric grid, `.prj` defines the local projection. City export uses the selected absolute display field (including Smooth blur if active), even in change-map mode; it does not export the diverging percentage image. Traffic `.asc` uses the selected metric; cells outside the chosen area or without usable road/activity become -9999 NoData. CSV includes chosen class and road-group summaries, not an archive of raw provider observations. Junction GeoJSON stores positions and calculated properties. Grid exports carry emission/load units; loading them in QGIS does not convert them to concentration.

## 12. A professor-ready explanation and likely questions

### A five-minute speaking sequence

1. **Purpose:** estimate transport emission as activity × emission factor, then locate it spatially and explore scenarios. State that the current constants are illustrative.
2. **Architecture:** explain the three paths in Figure 1. Name their different scales and calibration; do not show their totals as interchangeable.
3. **Map:** use the layer stack to identify context, computed grid, traffic lines and markers. Explain that colours in traffic PNGs are not counted to calculate emission.
4. **Calculation:** walk one road segment through speed ratio → assumed flow → class vehicle-km → fleet EF → g/hr. Sum cells to get totals.
5. **Aggregation:** identify the network provider, explain 500 m ratio blending and missing-data fallback, and say that providers have different coverage.
6. **Resolution:** distinguish 256 image pixels, vector coordinate extent, API zoom and 200 m model cells. Demonstrate the actual-domain cap at 50 m.
7. **Interpretation:** finish by separating a working computation pipeline from validated estimates; present the evidence needed for research-grade results.

| Likely question | Answer you can give |
|---|---|
| Is this measured pollution? | No. It estimates emitted mass from traffic activity and assumed fleet EFs. There is no ambient-concentration validation. |
| Does TomTom give six vehicle counts? | These endpoints give traffic information; this app estimates counts with capacity, speed–flow, mix and PCU assumptions. |
| Are the total vehicles unique people or vehicles observed in an hour? | Dashboard counts are assumed veh/hr; the traffic grid's vehicle number is inferred on-road stock. They are different quantities. |
| Why are dashboard and map totals different? | They use different areas/activity models, and the dashboard alone calibrates to stored species targets. |
| Is a 512-pixel vector tile twice the real-world area of a 256-pixel raster? | No. Pixels, coordinate extent and geographic tile addressing are different. Format alone does not determine footprint. |
| Does a 50 m grid make data accurate to 50 m? | No. It refines spatial accounting; input accuracy and modelling assumptions remain limiting. The traffic cap can also shrink the area. |
| Do all APIs return identical aggregation? | No. Their coverage, geometry and speed/category outputs differ; our application performs its own block blending and spatial sums. |
| Does aggregate mean more accurate? | It can reveal agreement and coverage gaps, but accuracy needs ground truth and calibrated weights. |
| Why can a worse jam reduce calculated emission? | The speed–flow curve reduces throughput below half free-flow; the traffic EF is constant and there is no separate idling term. |
| Is the red patch unsafe air? | It means relatively high modelled mass/load for that map and scale, not a regulatory exceedance. |
| Are the 60/20/20 road shares assumptions? | They belong to an older description. Current traffic shares come from segment-to-OSM matching, including Unmapped. |
| Can I select yesterday? | The picker does not load history. A live traffic snapshot must not be presented as yesterday's observed inventory. |

### What needs evidence before making quantitative research claims

Replace placeholder fleet EFs and stage/fuel composition with cited, applicable sources; collect classified counts and lane/capacity data; audit the direction multiplier and road matching; validate inferred flow against held-out counts; test category mappings and synchronized source coverage; report uncertainty and sensitivity. For concentration or health claims, add and validate a suitable atmospheric/exposure model. These are future validation needs, not capabilities already implemented.

**Observed implementation discrepancies to keep separate from scientific assumptions:** old README road shares; dashboard inset showing baseline under scenarios; dashboard headline unit mismatch; global-traffic/modal/HCV interaction; 50 m traffic-domain trimming; Smooth city export versus its UI wording; absolute-speed summary missing fallback; block-level coverage versus exact segment agreement; finite-domain mass loss. None has been silently fixed by this documentation task.

## 13. What was checked for this guide

The guide was traced against the current working tree, including existing local edits. Existing `METHODOLOGY.md` and walkthroughs were background context; code was used to resolve conflicting descriptions. External documentation was checked for provider field meanings and tile conventions on **3 November 2026**. No credentialed provider requests, cross-provider live measurements or real-world accuracy validation were performed.

Run **`node scripts/check-explanation.mjs`** with Node 24+ to reproduce the offline calculation checks. It imports the actual engines with a local TypeScript transformation hook and replaces build-environment lookups with empty objects; it does not read keys or call APIs. Results are stored in `docs/explanation-evidence.json`.

Checks cover the raw/calibrated PM2.5 example, count/EF values, default tile request counts, actual domains at different cell sizes, synthetic cell/class/road-total reconciliation, fixed-footprint regridding, aggregate response and missing-source fallback, visual smoothing leaving KPIs unchanged, and finite-grid edge loss. Synthetic traffic is used only to verify implementation behavior, not provider accuracy.

For presentation, open **`public/project-explained.html`**. It contains the same guide with rendered flowcharts and a resolution calculator, works offline, and can be printed or saved as PDF from the browser. Regenerate it with **`python scripts/build-professor-guide.py`** after editing this Markdown.

## 14. Exact shared input tables for reference

These reproduce the current constants in `src/data/inventoryData.ts` and `src/data/emissionData.ts`. They are **placeholder inputs**, not independently established emission-factor measurements. Fleet factors are calculated from these reference factors and multipliers; the grid models do not apply the dashboard's calibration.

### BS-IV reference emission factors, g/veh-km

| Class | PM2.5 | PM10 | NOx | CO | VOC | BC | OC | SO2 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 2W | .026 | .030 | .18 | 2.90 | .95 | .010 | .009 | .006 |
| Car | .024 | .032 | .42 | 1.60 | .22 | .012 | .007 | .008 |
| 3W | .048 | .056 | .36 | 1.90 | .62 | .018 | .014 | .007 |
| LCV | .190 | .230 | 1.35 | 1.10 | .28 | .105 | .038 | .021 |
| Bus | .340 | .400 | 5.20 | 1.40 | .35 | .180 | .062 | .048 |
| HCV | .420 | .500 | 6.10 | 1.60 | .42 | .225 | .075 | .055 |

### Stage multipliers, dimensionless

| Stage | PM2.5 | PM10 | NOx | CO | VOC | BC | OC | SO2 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Pre-BS-IV | 2.60 | 2.20 | 1.80 | 2.30 | 2.50 | 2.80 | 2.40 | 1.40 |
| BS-IV | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 |
| BS-VI | .16 | .30 | .26 | .45 | .38 | .14 | .20 | .85 |
| CNG | .10 | .22 | .70 | .85 | .55 | .05 | .12 | .04 |
| Electric | .20 | .34 | 0 | 0 | 0 | .03 | .06 | 0 |

### Baseline class-stage fractions

| Class | Pre-BS-IV | BS-IV | BS-VI | CNG | Electric |
|---|---:|---:|---:|---:|---:|
| 2W | .21 | .44 | .34 | 0 | .01 |
| Car | .12 | .41 | .44 | .02 | .01 |
| 3W | .18 | .22 | .09 | .49 | .02 |
| LCV | .26 | .42 | .28 | .04 | 0 |
| Bus | .19 | .46 | .29 | .02 | .04 |
| HCV | .31 | .45 | .24 | 0 | 0 |

### Stored corridor baseline targets, g/hr

| PM2.5 | PM10 | NOx | CO | VOC | BC | OC | SO2 |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 548 | 731 | 24,600 | 41,300 | 9,800 | 263 | 148 | 412 |

### Diurnal index, not an observed hourly API archive

| Hour | 00 | 01 | 02 | 03 | 04 | 05 | 06 | 07 | 08 | 09 | 10 | 11 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Index | 12 | 8 | 7 | 8 | 14 | 26 | 44 | 68 | 88 | 96 | 78 | 66 |

| Hour | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Index | 62 | 60 | 58 | 64 | 72 | 86 | 100 | 94 | 74 | 52 | 34 | 20 |

The index sum is **1,291**. At 18:00, the dashboard's daily factor is **12.91**, whereas the city model's hourly factor is **1**. At 02:00, the dashboard divides by 7 for daily extrapolation, while the city scales peak activity by .07. The different time treatments are descriptions of the existing code, not observed daily validation.
