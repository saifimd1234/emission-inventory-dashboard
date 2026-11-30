# 05 · Traffic volumes, counts and activity

Numbers that say **how much traffic** there is (as opposed to its mix or its emission rate).

## 1. Corridor counts — **Placeholder**

**Code:** `classes`, `src/data/emissionData.ts:35`. Used by the Dashboard and Levers pages. Corridor: Outer Ring Road, Marathahalli → Central Silk Board, `corridorKm = 1.2` (six 200 m cells, `src/data/inventoryData.ts:62`).

| Class | Vehicles per hour | Share |
|---|---|---|
| 2W | 26,800 | 49.95 % |
| Car | 19,400 | 36.16 % |
| 3W | 3,600 | 6.71 % |
| LCV | 2,050 | 3.82 % |
| Bus | 1,080 | 2.01 % |
| HCV | 720 | 1.34 % |
| **Total** | **53,650** | |

File header: *"Dummy values in the shape of the real model … Replace the numbers here when the survey workbook lands."* The intended source is the junction camera survey. The six corridor junctions (`junctions`, same file) carry placeholder PM2.5 shares and counts (7,100–10,400 veh/hr).

**For comparison:** TERI/CPCB (2010) Figure 3.16 reports about **1.1 lakh vehicles per weekday** past its surveyed arterial points — a daily figure, not an hourly one ([PDF](https://cpcb.gov.in/displaypdf.php?id=QmFuZ2Fsb3JlLnBkZg==), p. 79).

## 2. Published corridor totals used for calibration — **Placeholder**

**Code:** `species[].total`, `src/data/emissionData.ts:23`; applied in `src/model/buildView.ts:84`.

| Pollutant | PM2.5 | PM10 | NOx | CO | VOC | BC | OC | SO2 |
|---|---|---|---|---|---|---|---|---|
| "Published" total, g/hr | 548 | 731 | 24,600 | 41,300 | 9,800 | 263 | 148 | 412 |

The dashboard scales its bottom-up corridor total by `cal = total ÷ bottom-up` (PM2.5: 548 ÷ 2,923 = **0.187**) and the page text calls this "the published figure". **No publication is cited for these totals.** Until one is, the calibration scales the corridor result to an arbitrary number. The TomTom and QGIS pages do not use `cal`.

## 3. Peak-hour volume by OSM road class — **Placeholder**

**Code:** `ROAD_CLASSES`, `src/gis/params.ts:10`. QGIS map page only.

| OSM class | Two-way peak-hour volume (veh/hr) |
|---|---|
| motorway | 7,000 |
| trunk | 5,200 |
| primary | 3,400 |
| secondary | 1,900 |
| tertiary | 850 |

One-way ways carry half. Slip roads carry `LINK_FACTOR = 0.35` of their parent class (`src/gis/params.ts:19`). Header: *"replace with the ATC counts, the classified volume survey"*. No source. Candidate: classified counts by road category from the TERI/CPCB Bangalore report §3.3.2, or the city's own ATC (automatic traffic counter) data.

## 4. Junction counts — **Placeholder**

**Code:** `public/data/junctions.json` — 45 junctions, 4,900–12,600 vehicles in the peak hour (all approaches), each with a `heavy` (bus + HCV) share. File note: *"Placeholder counts in the shape of the camera survey."*

## 5. Time-of-day profile — **Placeholder**

**Code:** `diurnal`, `src/data/emissionData.ts:48`. Index 0–100, peak 18:00 = 100; used as `hourFactor = diurnal[hour] ÷ 100` on the QGIS page.

| Hour | 0 | 3 | 6 | 9 | 12 | 15 | 18 | 21 |
|---|---|---|---|---|---|---|---|---|
| Index | 12 | 8 | 44 | 96 | 62 | 64 | **100** | 52 |

No source. Candidate: hourly counts from the camera survey, or the hourly profile of TomTom speeds over a week.

## 6. Kilometres per vehicle per day — **Placeholder (labels without a citation)**

**Code:** `vktDay` and `vktSource`, `src/data/inventoryData.ts:63-71`; `vkt` ranges in `src/data/emissionData.ts:45`.

| Class | km/day in code | Range shown | Basis named in the code |
|---|---|---|---|
| 2W | 35 | 30–40 | "Household travel survey, 30–40 km band" |
| Car | 47 | 40–55 | "Household travel survey, 40–55 km band" |
| 3W | 175 | 150–200 | "Permit-holder survey, 150–200 km band" |
| LCV | 200 | ~200 | "Operator interviews, assumed 200 km" |
| Bus | 400 | ~400 | "BMTC schedule duty length" |
| HCV | 200 | ~200 | "Toll-plaza transit assumption" |

The labels name a *type* of survey but **no specific survey, year or report**. They should not be presented as sourced. Candidate: TERI/CPCB (2010) Figure 3.18b, km per day by vehicle type from parking-lot and fuel-pump surveys in Bangalore ([PDF](https://cpcb.gov.in/displaypdf.php?id=QmFuZ2Fsb3JlLnBkZg==), p. 82); read the values from the printed chart.

The TomTom page does not use these: its "VKT per vehicle" is derived from the snapshot speed (see `METHODOLOGY.md` §6.6).

## 7. Lever constants — **Placeholder**

**Code:** `src/model/inventory.ts:43`, `src/data/inventoryData.ts:51-60`.

| Lever | Constant | Status |
|---|---|---|
| Car trips shifted to bus | **1.3** passengers per car, **45** per bus → 1 bus added per 34.6 cars removed | Placeholder. Candidate: occupancy in TERI/CPCB (2010) Figure 3.18c; BMTC ridership statistics |
| Electrify 2W | drawn from pre-BS-IV first, then BS-IV | Modelling choice |
| Scrap pre-BS-IV | replaced by BS-VI | Modelling choice |
| Freight night window | removes HCV from the hour | Modelling choice |
| Overall traffic | scales all counts | Modelling choice |
