# 04 · Emission factors, Bharat Stage multipliers and fleet mix

How grams of pollutant per vehicle-km are set, and the Indian sources that exist for them.

## 1. How the code builds an emission factor

**Code:** `src/data/inventoryData.ts`, `src/model/inventory.ts`.

```
EF[class][pollutant] = Σ over stages  mix[class][stage] × ef_BS-IV[class][pollutant] × stageMult[stage][pollutant]
```

Classes: 2W, car, 3W, LCV, bus, HCV. Stages: Pre-BS-IV, BS-IV, BS-VI, CNG, Electric. Pollutants: PM2.5, PM10, NOx, CO, VOC, BC, OC, SO2. The same factors are used by all three pages (TomTom traffic, QGIS map, Dashboard / Levers). They **do not vary with speed**.

The intended pipeline, per the code comments: *camera counts → Vahan lookup (age / fuel / BS stage) → emission factor → g per hour*. File header: *"All figures are placeholders in the shape of the real model — replace ef / mix / stageMult when the survey workbook and EF source land."*

## 2. Base emission factors at BS-IV — **Placeholder**

`ef`, `src/data/inventoryData.ts:30`, g/km:

| Class | PM2.5 | PM10 | NOx | CO | VOC | BC | OC | SO2 |
|---|---|---|---|---|---|---|---|---|
| 2W | 0.026 | 0.030 | 0.18 | 2.90 | 0.95 | 0.010 | 0.009 | 0.006 |
| Car | 0.024 | 0.032 | 0.42 | 1.60 | 0.22 | 0.012 | 0.007 | 0.008 |
| 3W | 0.048 | 0.056 | 0.36 | 1.90 | 0.62 | 0.018 | 0.014 | 0.007 |
| LCV | 0.190 | 0.230 | 1.35 | 1.10 | 0.28 | 0.105 | 0.038 | 0.021 |
| Bus | 0.340 | 0.400 | 5.20 | 1.40 | 0.35 | 0.180 | 0.062 | 0.048 |
| HCV | 0.420 | 0.500 | 6.10 | 1.60 | 0.42 | 0.225 | 0.075 | 0.055 |

No source is cited for any value.

## 3. Stage multipliers — **Placeholder**

`stageMult`, `src/data/inventoryData.ts:41` (× the BS-IV factor):

| Stage | PM2.5 | PM10 | NOx | CO | VOC | BC | OC | SO2 |
|---|---|---|---|---|---|---|---|---|
| Pre-BS-IV | 2.60 | 2.20 | 1.80 | 2.30 | 2.50 | 2.80 | 2.40 | 1.40 |
| BS-IV | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 |
| BS-VI | 0.16 | 0.30 | 0.26 | 0.45 | 0.38 | 0.14 | 0.20 | 0.85 |
| CNG | 0.10 | 0.22 | 0.70 | 0.85 | 0.55 | 0.05 | 0.12 | 0.04 |
| Electric | 0.20 | 0.34 | 0 | 0 | 0 | 0.03 | 0.06 | 0 |

The Electric row keeps a non-exhaust residual (tyre, brake, road wear) for particles and zero for exhaust gases — stated in the code comment, no source for the values.

## 4. Fleet mix by stage — **Placeholder**

`mix`, `src/data/inventoryData.ts:20` (share of counted vehicles in each stage):

| Class | Pre-BS-IV | BS-IV | BS-VI | CNG | EV |
|---|---|---|---|---|---|
| 2W | 0.21 | 0.44 | 0.34 | 0.00 | 0.01 |
| Car | 0.12 | 0.41 | 0.44 | 0.02 | 0.01 |
| 3W | 0.18 | 0.22 | 0.09 | 0.49 | 0.02 |
| LCV | 0.26 | 0.42 | 0.28 | 0.04 | 0.00 |
| Bus | 0.19 | 0.46 | 0.29 | 0.02 | 0.04 |
| HCV | 0.31 | 0.45 | 0.24 | 0.00 | 0.00 |

## 5. Resulting baseline factors (no levers) — **Derived**

From the three tables above (see `METHODOLOGY.md` §9.1), g/km:

| | 2W | Car | 3W | LCV | Bus | HCV |
|---|---|---|---|---|---|---|
| PM2.5 | 0.0271 | 0.0191 | 0.0363 | 0.2175 | 0.3435 | 0.5436 |
| NOx | 0.1632 | 0.3168 | 0.3277 | 1.3349 | 4.6353 | 6.5294 |

## 6. Bharat Stage labels — **Verified**

Labels in `stages` (`src/data/inventoryData.ts:11-17`): *Pre-BS-IV = BS-II / BS-III, 2005–2010 vintage*; *BS-VI = post-April 2020 registrations*.

Nationwide implementation dates from [DieselNet — India emission standards](https://dieselnet.com/standards/in/): BS-II April 2005, BS-III April 2010, BS-IV April 2017, **BS-VI April 2020** (BS-V skipped). **Bengaluru adopted earlier**, as one of the 11 cities (plus NCR) on the early schedule: BS-II April 2003, BS-III April 2005, BS-IV April 2010 (13 cities). So the code's "Pre-BS-IV = 2005–2010 vintage" matches Bengaluru registrations (BS-III from 2005, BS-IV from 2010), not the nationwide dates. Sub-pages: [cars and light trucks](https://dieselnet.com/standards/in/ld.php) · [2- and 3-wheelers](https://dieselnet.com/standards/in/2wheel.php) · [heavy-duty engines](https://dieselnet.com/standards/in/hd.php).

## 7. Indian sources that can replace the placeholders

### 7.1 ARAI (2007) — emission factors for Indian vehicles

| | |
|---|---|
| **Citation** | The Automotive Research Association of India (2007). *Emission Factor development for Indian Vehicles, as a part of Ambient Air Quality Monitoring and Emission Source Apportionment Studies.* Air Quality Monitoring Project – Indian Clean Air Programme (ICAP). Project Rep. No. AFL/2006-07/IOCL/Emission Factor Project/Final Rep, 17 Aug 2007; Revision 4, 10 Mar 2008. Sponsored by CPCB/MoEF, IOCL, HPCL, BPCL and Reliance Industries. 89 pp. |
| **Link** | [CPCB-hosted PDF](https://cpcb.gov.in/displaypdf.php?id=RW1pc3Npb25fRmFjdG9yc19WZWhpY2xlcy5wZGY=) — opened 12 Nov 2026. |
| **What it gives** | g/km factors from chassis-dynamometer tests of in-use vehicles by category (2W 2-/4-stroke, 3W petrol/diesel/CNG/LPG, cars, MUVs, LCVs, buses, trucks) and vintage (1991–96, 1996–2000, post-2000, post-2005), for CO, HC, NOx, CO2 and PM. |
| **Where the numbers are** | Annexure IV, p. 64: *Summary of Emission Factors for Indian Vehicles* (BS-II fuel; BS-II and BS-III fuels; BS-III fuel). These tables are **images** in the PDF and must be transcribed by hand. |
| **Limits** | Vintages stop at post-2005, so there are no BS-IV or BS-VI factors; PM2.5, BC, OC are not separated. 89 vehicles, about 450 tests; the report itself says the sample is small in most categories, *"even to the extent of only one vehicle for some categories"* (Executive Summary). |

This is the report `METHODOLOGY.md` §10.3 says "was not located" — it is now located at the link above.

### 7.2 CPCB / TERI (2010) — Bangalore inventory

| | |
|---|---|
| **Citation** | The Energy and Resources Institute (2010). *Air quality assessment, emission inventory and source apportionment study for Bangalore city. Final report.* TERI Report No. 2004EE28, February 2010. Supported by CPCB, IOCL, HPCL, BPCL, Reliance Industries. |
| **Link** | [CPCB-hosted PDF (8.6 MB)](https://cpcb.gov.in/displaypdf.php?id=QmFuZ2Fsb3JlLnBkZg==) |
| **Useful tables** | Table 3.17 registered vehicles 1980–2005; **Table 3.18 vintage distribution on road** (below); Tables 3.19–3.20 engine/fuel split of 2W and cars; Figures 3.18–3.19 fuel efficiency, km per day, occupancy and VKT shares; Table 3.22 transport emissions (PM 22.4, NOx 146.4, SO2 2.3 t/day); §3.3.4 emission factors (from ARAI 2007). |

Table 3.18 — vintage of vehicles on road in Bangalore (survey, c. 2007):

| Vintage | 2W | Car | 3W | Bus | Truck | LCV |
|---|---|---|---|---|---|---|
| < 1995 | 6 % | 4 % | 12 % | 5 % | 14 % | 13 % |
| 1995–2000 | 22 % | 20 % | 40 % | 41 % | 46 % | 27 % |
| 2000–2005 | 50 % | 53 % | 38 % | 47 % | 30 % | 38 % |
| > 2005 | 22 % | 23 % | 10 % | 7 % | 9 % | 22 % |

This dates the fleet to c. 2007 and cannot be used directly for a BS-IV / BS-VI mix today; it shows the format the Vahan lookup should produce.

### 7.3 Other sources

- **CPCB, *Source Profiling for Vehicular Sources*** (part of the same programme) — [PDF](https://cpcb.gov.in/displaypdf.php?id=U291cmNlX1Byb2ZpbGVfVmVoaWNsZXMucGRm) and [emission profiles workbook (xlsx)](https://cpcb.gov.in/source-apportioment-studies/Vehicular_Sources_Emission_Profiles.xlsx). Chemical composition of vehicle PM; useful for the BC / OC split. Not opened in detail.
- **CPCB (2011), *Air quality monitoring, emission inventory and source apportionment study for Indian cities — National Summary Report*** — [PDF](https://cpcb.gov.in/displaypdf.php?id=RmluYWxOYXRpb25hbFN1bW1hcnkucGRm).
- **UrbanEmissions (2018), APnA Bengaluru** — [PDF](https://urbanemissions.info/wp-content/uploads/docs/2018-12-UEinfo-APnA-Bengaluru-Web.pdf). States that its transport factors were collated from CPCB (2010), GAINS (2015), Goel & Guttikunda (2015) and Venkataraman et al. (2018). Programme page: [urbanemissions.info/india-apna](https://urbanemissions.info/india-apna/).
- **Vahan** (Ministry of Road Transport & Highways) — registered vehicles by fuel and emission norm: [Vahan dashboard](https://vahan.parivahan.gov.in/vahan4dashboard/). The site did not respond during this check; it is the source the code comments name for the stage mix.

## 8. What to do

1. Replace `ef` with ARAI (2007) Annexure IV values for the matching category and vintage; record which row each value came from.
2. For BS-IV / BS-VI, document the ratio used for `stageMult` (e.g. ratio of type-approval limits from DieselNet) — today the ratios have no stated basis.
3. Replace `mix` with a Vahan extract for Bengaluru RTOs (fuel × norm × class).
4. Keep this file's tables in step with the code when values change.
