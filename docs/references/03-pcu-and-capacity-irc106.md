# 03 · Passenger car units and road capacity (IRC:106-1990)

Capacity is stated in **passenger car units (PCU)**: one car = 1 PCU, a two-wheeler less, a bus more. The code converts PCU to vehicles with the PCU factors below.

## 1. The document

| | |
|---|---|
| **Citation** | Indian Roads Congress (1990). *IRC:106-1990 — Guidelines for Capacity of Urban Roads in Plain Areas.* New Delhi: Indian Roads Congress. |
| **Link** | [Scanned PDF, Public.Resource.Org (2.2 MB)](https://law.resource.org/pub/in/bis/irc/irc.gov.in.106.1990.pdf) — opened 12 Nov 2026, returns the PDF. |
| **Pages used** | Table 1 (p. 10): PCU factors. Table 2 (p. 11): design service volumes. §8.1 (p. 11): design volumes ≈ 0.70 × capacity. §8.2: roadside conditions assumed. |
| **Note** | The PDF is a scan (no text layer); the values below were read from the page images for `METHODOLOGY.md` §6.3–6.4. |

## 2. PCU factors — **Verified**

**Code:** `src/traffic/params.ts:60` → `PCU = { 2w: 0.5, car: 1.0, 3w: 1.2, lcv: 1.4, bus: 2.2, hcv: 2.2 }`.

IRC:106 Table 1 gives two columns, depending on how large a share of the stream that vehicle type is:

| Vehicle type (IRC) | PCU when the type is 5 % of traffic | PCU when 10 % and above | Code uses |
|---|---|---|---|
| Two-wheeler (motorcycle, scooter) | 0.5 | 0.75 | 0.5 |
| Passenger car, pick-up van | 1.0 | 1.0 | 1.0 |
| Auto-rickshaw | 1.2 | 2.0 | 1.2 |
| Light commercial vehicle | 1.4 | 2.0 | 1.4 |
| Truck or bus | 2.2 | 3.7 | 2.2 (bus and HCV) |

**Finding.** The code uses the **5 % column on every road**, yet its own vehicle mix ([01](01-vehicle-distribution-by-road-type.md)) puts two-wheelers at 28–62 % and cars at 24–38 %, which is the "10 % and above" regime. Average PCU per vehicle for each mix row:

| Mix row | PCU̅ with 5 % column (code) | PCU̅ with 10 % column | Effect of switching |
|---|---|---|---|
| 0 Motorway | 1.152 | 1.610 | −28 % vehicles |
| 1 International | 1.036 | 1.450 | −29 % |
| 2 Major | 0.868 | 1.184 | −27 % |
| 3 Secondary / Connecting | 0.790 | 1.071 | −26 % |
| 4 Local | 0.734 | 1.002 | −27 % |

IRC:106 does not give a rule for values between the two columns.

## 3. Capacity per lane — **Placeholder** (compared with IRC:106)

**Code:** `ROAD_TYPES[].capLane`, `src/traffic/params.ts:47-56`.

IRC:106 does not publish "capacity per lane". Table 2 gives **design service volumes at Level of Service C** (total PCU/hr), which §8.1 says are about **0.70 × capacity**:

| Carriageway | Arterial | Sub-arterial | Collector |
|---|---|---|---|
| 2-lane one-way | 2,400 | 1,900 | 1,400 |
| 3-lane one-way | 3,600 | 2,900 | 2,200 |
| 2-lane two-way | 1,500 | 1,200 | 900 |
| 4-lane undivided two-way | 3,000 | 2,400 | 1,800 |
| 4-lane divided two-way | 3,600 | 2,900 | — |
| 6-lane divided two-way | 5,400 | 4,300 | — |
| 8-lane divided two-way | 7,200 | — | — |

Implied capacity per lane = design volume ÷ 0.70 ÷ number of lanes:

| Class | One-way (2–3 lanes) | Divided two-way | Undivided two-way |
|---|---|---|---|
| Arterial | 1,714 | 1,286 | 1,071 |
| Sub-arterial | 1,357–1,381 | 1,024–1,036 | 857 |
| Collector | 1,000–1,048 | — | 643 |

| Road type in code | `capLane` | Nearest IRC class, implied range | Code is |
|---|---|---|---|
| Major road | 1,800 | Arterial 1,071–1,714 | 5–68 % higher |
| Secondary road | 1,500 | Sub-arterial 857–1,381 | 9–75 % higher |
| Connecting road | 1,400 | Collector 643–1,048 | 34–118 % higher |
| Motorway 2,000; International road 1,800 | — | Not covered: IRC:106 is for urban roads, not expressways | No source |
| Major local 800; Local 500; Minor local 300 | — | No IRC row for local streets | No source |

Emission is proportional to `capLane`, so a capacity above the IRC-derived range raises the total by the same ratio.

## 4. Newer Indian source to replace these

**Indian Highway Capacity Manual (Indo-HCM)**, CSIR–Central Road Research Institute, 2017 (released February 2018). It replaces fixed PCU values with PCUs that vary with traffic composition and gives capacities for urban road sections (Chapter 5). Catalogue record: [TRID 1509422](https://trid.trb.org/View/1509422). **Not opened for this review**; an official PDF link was not found. Values must be taken from the manual itself, not from secondary slides.
