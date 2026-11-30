# Bibliography

Every reference used in this folder. **Checked** = what was opened on 12 Nov 2026 and what was confirmed in it.

## Traffic flow and capacity

| # | Reference | Link | Checked | Used for |
|---|---|---|---|---|
| 1 | Greenshields, B. D. (1935). *A study of traffic capacity.* Highway Research Board Proceedings 14(1): 448–477. (TRID also lists Bibbins, Channing, Miller; the printed byline is Greenshields alone.) | [Paper PDF (archived copy of TRB's file)](https://web.archive.org/web/2026/https://onlinepubs.trb.org/Onlinepubs/hrbproceedings/14/14P1-023.pdf) · [TRID 120649, archived](https://web.archive.org/web/2026/https://trid.trb.org/view/120649) | Full text opened and read on 18 Nov 2026: linear speed–density line (eq. 1), quadratic (eq. 2), capacity about 2,200 veh/h (p. 469). The live TRB hosts refused connections that day | Speed–flow shape `4r(1−r)` — [02](02-greenshields-speed-flow.md) |
| 2 | Transportation Research Board (2011). *75 Years of the Fundamental Diagram for Traffic Flow Theory: Greenshields Symposium.* Transportation Research Circular E-C149. | [PDF, archived copy](https://web.archive.org/web/2026/https://onlinepubs.trb.org/onlinepubs/circulars/ec149.pdf) | Opened 18 Nov 2026; preface confirms the 1935 paper as the first speed–flow publication. The live TRB address refused connections | Background on [1] |
| 3 | Indian Roads Congress (1990). *IRC:106-1990 Guidelines for Capacity of Urban Roads in Plain Areas.* | [PDF (scan)](https://law.resource.org/pub/in/bis/irc/irc.gov.in.106.1990.pdf) | Link returns the PDF; Table 1, Table 2, §8.1 read for `METHODOLOGY.md` | PCU factors, capacity — [03](03-pcu-and-capacity-irc106.md) |
| 4 | CSIR–Central Road Research Institute (2017). *Indian Highway Capacity Manual (Indo-HCM).* | [TRID 1509422](https://trid.trb.org/View/1509422) | Not opened (record timed out; no official PDF found) | Candidate replacement for PCU, capacity, composition |

## Emission factors, fleet and inventories (India / Bengaluru)

| # | Reference | Link | Checked | Used for |
|---|---|---|---|---|
| 5 | ARAI (2007, rev. 2008). *Emission Factor development for Indian Vehicles.* Project Rep. AFL/2006-07/IOCL/Emission Factor Project/Final Rep. | [CPCB PDF](https://cpcb.gov.in/displaypdf.php?id=RW1pc3Npb25fRmFjdG9yc19WZWhpY2xlcy5wZGY=) | Text read: title, report no., sponsors, vintages, 89 vehicles / ~450 tests, sample-size caveat; summary EF tables (Annex IV, p. 64) are images | Candidate source for `ef` — [04](04-emission-factors-and-fleet.md) |
| 6 | TERI (2010). *Air quality assessment, emission inventory and source apportionment study for Bangalore city.* Final report, TERI Report No. 2004EE28, for CPCB. | [CPCB PDF](https://cpcb.gov.in/displaypdf.php?id=QmFuZ2Fsb3JlLnBkZg==) | Text read: Tables 3.17, 3.18, 3.19, 3.20, 3.22; Figures 3.16, 3.17 labels | Vehicle mix, vintage, road-category counts — [01](01-vehicle-distribution-by-road-type.md), [04](04-emission-factors-and-fleet.md), [05](05-traffic-volumes-and-activity.md) |
| 7 | CPCB (2011). *Air quality monitoring, emission inventory and source apportionment study for Indian cities — National Summary Report.* | [CPCB PDF](https://cpcb.gov.in/displaypdf.php?id=RmluYWxOYXRpb25hbFN1bW1hcnkucGRm) | Link returns the PDF; not read in detail | Context |
| 8 | CPCB. *Report on Source Profiling for Vehicular Sources*, and emission-profile workbook. | [PDF](https://cpcb.gov.in/displaypdf.php?id=U291cmNlX1Byb2ZpbGVfVmVoaWNsZXMucGRm) · [xlsx](https://cpcb.gov.in/source-apportioment-studies/Vehicular_Sources_Emission_Profiles.xlsx) | Listed on the CPCB page; not opened | Candidate for BC/OC split |
| 9 | CPCB. *Source apportionment studies* (index of all the above). | [cpcb.gov.in/source-apportionment-studies](https://cpcb.gov.in/source-apportionment-studies/) | Page opened, links listed | Index |
| 10 | UrbanEmissions.info (2018). *Air Quality, Emissions, and Source Contributions Analysis for the Greater Bengaluru Region of India* (APnA city program). | [PDF](https://urbanemissions.info/wp-content/uploads/docs/2018-12-UEinfo-APnA-Bengaluru-Web.pdf) · [programme](https://urbanemissions.info/india-apna/) | Text read: 2016 fleet shares (citing MoRTH 2017), EF sources named | Registered fleet mix — [01](01-vehicle-distribution-by-road-type.md) |
| 11 | DieselNet. *Emission Standards: India.* | [Overview](https://dieselnet.com/standards/in/) · [LD](https://dieselnet.com/standards/in/ld.php) · [2/3W](https://dieselnet.com/standards/in/2wheel.php) · [HD](https://dieselnet.com/standards/in/hd.php) | Nationwide and 11/13-city BS dates confirmed | BS stage labels — [04](04-emission-factors-and-fleet.md) |
| 12 | Ministry of Road Transport & Highways. *Vahan dashboard.* | [vahan.parivahan.gov.in/vahan4dashboard](https://vahan.parivahan.gov.in/vahan4dashboard/) | Did not respond during the check | Intended source of the stage mix |
| 13 | Ministry of Road Transport & Highways. *Road Transport Year Books.* | [morth.nic.in/road-transport-year-books](https://morth.nic.in/road-transport-year-books) | Page responds; not read | Registered fleet by state |

## Traffic data providers

| # | Reference | Link | Used for |
|---|---|---|---|
| 14 | TomTom Traffic API — Vector Flow Tiles | [docs](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/vector-flow-tiles) | Tags, extent 4096, URL pattern |
| 15 | TomTom — Flow Segment Data | [docs](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/flow-segment-data) | Click-point speed |
| 16 | TomTom — Raster Flow Tiles | [docs](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/raster-flow-tiles) | Map display only |
| 17 | TomTom pricing | [docs](https://docs.tomtom.com/pricing) | Free allowances |
| 18 | HERE Traffic API v7 — Flow | [docs](https://docs.here.com/traffic-api/docs/flow) | Speed, free-flow speed |
| 19 | Mapbox Traffic v1 tileset | [docs](https://docs.mapbox.com/data/tilesets/reference/mapbox-traffic-v1/) | Congestion categories, road classes |
| 20 | Google Routes API — traffic on polylines | [docs](https://developers.google.com/maps/documentation/routes/traffic_on_polylines) | Speed classes |

## Road network and geometry

| # | Reference | Link | Used for |
|---|---|---|---|
| 21 | OpenStreetMap copyright and licence (ODbL) | [openstreetmap.org/copyright](https://www.openstreetmap.org/copyright) | Road data licence |
| 22 | OSM wiki — Overpass API | [wiki](https://wiki.openstreetmap.org/wiki/Overpass_API) | Road query |
| 23 | OSM wiki — India/Tags/Highway (proposal) | [wiki](https://wiki.openstreetmap.org/wiki/India/Tags/Highway) | NH / SH / MDR / ODR tagging |
| 24 | OSM wiki — Key:lanes | [wiki](https://wiki.openstreetmap.org/wiki/Key:lanes) | Possible lane source |
| 25 | OSM wiki — Slippy map tilenames | [wiki](https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames) | Tile maths |
| 26 | Mapbox Vector Tile specification | [GitHub](https://github.com/mapbox/vector-tile-spec) | `.pbf` decoding |
| 27 | PROJ — Equidistant Cylindrical | [proj.org](https://proj.org/en/stable/operations/projections/eqc.html) | Grid projection |
| 28 | Douglas & Peucker (1973), Cartographica 10(2): 112–122 | [doi:10.3138/FM57-6770-U75U-7727](https://doi.org/10.3138/FM57-6770-U75U-7727) | Road simplification |
| 29 | Line clipping (Liang–Barsky), overview | [Wikipedia](https://en.wikipedia.org/wiki/Line_clipping) | Tile clipping; primary paper not located |

## Not found

No source exists in the repository, and none was found, for: the vehicle mix by road type (`ROAD_SPLIT`), lanes and capacity per TomTom road type, base emission factors, stage multipliers, fleet stage mix, corridor counts and "published" totals, road-class volumes, junction counts, time-of-day profile, km per day, the 1.3 / 45 occupancy pair, Mapbox / Google ratios, matching thresholds, junction and spreading constants, and the Kovesi box-blur reference.
