# Congestion Data Sources

The TomTom traffic page can now take its congestion from **TomTom, HERE, Mapbox or Google**, or from an **aggregate** of every source you have a key for. Pick one under **Congestion source** in the toolbar. This page covers where the data comes from, which keys to get, what the free tiers allow, and how each choice changes the emission inventory.

## 1. Where the data comes from today

Until now the page used **TomTom only**:

| Request | Endpoint | Used for |
|---|---|---|
| Vector flow tiles, relative | `api.tomtom.com/traffic/map/4/tile/flow/relative/{z}/{x}/{y}.pbf` | Speed ratio `r` = current ÷ free-flow speed on every road segment |
| Vector flow tiles, absolute | `…/flow/absolute/{z}/{x}/{y}.pbf` | Speed in km/h |
| Raster flow tiles | `…/flow/relative/{z}/{x}/{y}.png` | Coloured lines on the map (display only) |
| Flow segment data | `api.tomtom.com/traffic/services/4/flowSegmentData/…` | Live speed at a clicked point |

TomTom stays the default, and with *TomTom* selected the numbers are **exactly** what they were before. A side-by-side run of the old and new engine on the same traffic matched in every grid cell.

**A note on "satellite" data.** None of these providers measure traffic from satellites. Satellite images are too infrequent and too coarse to show live congestion. All four sources come from **GPS probes**: phones running their apps, connected cars and fleet trackers, blended with road sensors in some cities. The sources differ because each sees a **different sample of vehicles**, not a different sensor. That is the reason their congestion values, and so the emission, disagree.

## 2. The sources

| | TomTom | HERE | Mapbox | Google |
|---|---|---|---|---|
| **What you get** | Speed ratio + speed (km/h) per road segment | Speed, free-flow speed, jam factor, confidence per road | Congestion class: low / moderate / heavy / severe | Speed class (normal / slow / jam) along a route you ask for |
| **API** | Traffic API: vector flow tiles | Traffic API v7 `flow` | Vector Tiles API, tileset `mapbox.mapbox-traffic-v1` | Routes API `computeRoutes` with `TRAFFIC_ON_POLYLINE` |
| **Covers** | Every road it has traffic on | Every road it has traffic on | Every road it has traffic on | **Only the routes requested** |
| **Can carry the road network** | Yes (1st choice) | Yes (2nd) | Yes (3rd) | No — congestion sample only |
| **Numeric speed** | Yes | Yes | No (class only) | No (class only) |
| **Free tier (check before relying on it)** | 200,000 vector + 200,000 raster tile requests, 20,000 flow-segment requests a month | ~5,000 Traffic transactions a month, then paid per 1,000 | Vector Tiles API ~200,000 requests a month | Routes "Pro" SKU 5,000 free events a month (traffic-aware polylines bill at Pro or higher) |
| **Requests per load (40 km grid, main roads)** | 50 (25 tiles × 2 styles) | 25 (one per tile box) | 25 | 40 probe routes |
| **Loads a month inside the free tier** | ~4,000 | ~200 | ~8,000 | ~125 |
| **Key variable** | `VITE_TOMTOM_API_KEY` | `VITE_HERE_API_KEY` | `VITE_MAPBOX_TOKEN` | `VITE_GOOGLE_MAPS_API_KEY` |
| **Deploy secret** | `TOMTOM_API_KEY` | `HERE_API_KEY` | `MAPBOX_TOKEN` | `GOOGLE_MAPS_API_KEY` |

Free tiers change and differ by account. The figures above come from each provider's pricing page or, where that page was unclear, from secondary sources. HERE's 5,000 and Mapbox's 200,000 could not be confirmed on the official pages. Check your own account's plan before quoting a number.

**Which source carries the network.** You need at least one of TomTom, HERE or Mapbox. Google alone cannot run the page, because it only reports traffic on the routes it is asked about.

### Sources looked at and left out

| Source | Why not |
|---|---|
| **Azure Maps Traffic** | Historically built on TomTom data, so it would not be an independent reading. |
| **Bing Maps** | Being retired by Microsoft; new free keys are no longer issued. |
| **Waze for Cities** | Free, but only to government and agency partners under a data-sharing agreement (jam and alert feeds). Worth pursuing through BBMP or Bengaluru Traffic Police: it would be the strongest Indian probe source. |
| **Uber Movement** | Shut down in 2023. |
| **OpenStreetMap** | Road geometry only (already used for road type); no live traffic. |
| **INRIX, Iteris and other commercial feeds** | Paid only, no usable free tier. |

## 3. Getting the keys

Put each key in `.env.local` (git-ignored, see `.env.example`) and restart `npm run dev`. Alternatively, paste it on the page under **Map & grid → API keys**, where it is kept in that browser only. For the deployed site, add the deploy secret named in the table under GitHub → Settings → Secrets → Actions.

**TomTom.** Sign up at [developer.tomtom.com](https://developer.tomtom.com). Your dashboard has a default key with the Traffic API enabled.

**HERE.** Sign up at [platform.here.com](https://platform.here.com) on the free **Base plan**, which asks for a card but bills only above the allowance. Create an *Access Manager → App*, then *Credentials → API Keys → Create API key*. The Traffic API v7 must be in the plan's services.

**Mapbox.** Sign up at [account.mapbox.com](https://account.mapbox.com). The **default public token** (`pk.…`) works. For a deployed site, create a token restricted to your site's URL. With *Mapbox* chosen as the congestion source, the traffic lines on the map come from Mapbox too: its Traffic v1 vector tiles, drawn in the browser in TomTom's flow colours (low green, moderate amber, heavy red, severe dark red). Those display tiles count against the same Mapbox tile allowance as the calculation's. At city zooms Mapbox covers motorways down to secondary roads; smaller streets appear only when you zoom in.

**Google.** In [Google Cloud Console](https://console.cloud.google.com/google/maps-apis), create a project, attach a billing account (needed even for free usage), enable **Routes API**, and create an **API key**. Restrict it to the Routes API and to your site's HTTP referrers. Set a daily quota cap so a bug cannot run up a bill.

**Every key is visible in the browser.** These keys are built into the site's JavaScript, so anyone can copy them. Restrict each key to your domain where the provider allows it, cap quotas, and move the calls to a small server if the site becomes public (see the TomTom walkthrough, section 5).

## 4. How the dropdown changes the calculation

The emission method itself (vehicles from speed ratio → vehicle-km × emission factor → split by road type → grid) is unchanged; see `tomtom-traffic-walkthrough.md`. What changes is **where the speed ratio `r` comes from**.

**One road network, swapped congestion.** Providers differ in two ways: *which roads* they cover and *how congested* they say those roads are. If each source estimated vehicles on its own roads, the emission would change mainly because one provider maps more side streets than another, which is not the question being asked. So the page keeps **one road network** (geometry, road class, lanes and capacity). It comes from TomTom when you have a TomTom key, else HERE, else Mapbox. Only the congestion on it is swapped:

```
on each 500 m block b:
  R_s,b  = length-weighted mean speed ratio of source s on block b
  r'     = r × R_chosen,b ÷ R_network,b          (clamped to 0.05 – 1)
```

- **A single source.** On each 500 m block where it has a reading, its mean ratio replaces the network's. Within the block the network's road-by-road variation is kept. On blocks it has no reading for, the network's ratio is scaled by the source's **average difference** from the network over the blocks both cover.
- **Aggregated.** On each block, the weighted mean of the ratios of every source with a reading there: `R_agg,b = Σ wₛ·Rₛ,b ÷ Σ wₛ` over the sources present. Weights default to 1 and can be changed with the sliders that appear in *Aggregated* mode (0 drops a source).
- **Speeds** (vehicles = vehicle-km ÷ speed) are scaled by the same factor.
- **500 m blocks** are coarse enough that two providers' drawings of the same road land together, and fine enough to keep local congestion. The value is `MATCH_M` in `src/traffic/params.ts`. A block needs 50 m of a source's road (`MATCH_MIN_KM`) to count as a reading.

The **Congestion source** table in the Emission tab shows, for each source, its mean speed ratio and its **coverage**: the share of the network's road that has a reading from it. Low coverage, as with Google, means most of the network is on the fallback factor.

### Turning each source into a speed ratio

| Source | Ratio `r` | Road class |
|---|---|---|
| TomTom | `traffic_level` from the relative tiles | TomTom `road_type` (FRC) |
| HERE | `speedUncapped ÷ freeFlow` (both m/s) | Functional class 1–5 where returned, else from free-flow speed |
| Mapbox | low 0.85 · moderate 0.60 · heavy 0.35 · severe 0.15 | `class` (motorway → service) |
| Google | normal 0.85 · slow 0.50 · traffic jam 0.20 | Not given; treated as a major road |

The Mapbox and Google ratios are **placeholders**: those sources give only a class, not a speed. Calibrate them by loading TomTom or HERE at the same time and comparing the ratios on blocks both cover; the values live in `params.ts` (`MAPBOX_RATIO`, `GOOGLE_RATIO`). Google probe routes run between neighbouring points of an 8 km lattice over the grid, along its rows and columns (`GOOGLE_PROBE_KM`).

### Why the emission moves, and not always in the expected direction

With the emission factor constant per vehicle type, emission follows **vehicle-km**, which comes from the speed–flow curve `φ = 4r(1 − r)`. Flow is highest at `r = 0.5` and falls off on both sides. So:

- On a road running near free flow (`r` > 0.5), a source that reports **more** congestion gives **more** vehicles and **more** emission.
- On a road already below half its free-flow speed, a source that reports **more** congestion gives **fewer** vehicles moving, and **less** emission, because the queue is not getting through.

Speed-dependent emission factors (more g/km in stop-and-go) are not modelled yet. Adding them would make congestion raise emission more consistently.

## 5. Using it

1. Add one or more keys (section 3).
2. Choose a source in the toolbar. The status line and the Emission tab say what loaded. A source without a key falls back to the network's congestion, with a warning.
3. Compare the totals, then export the tables and grid. File names carry the source (`…_here.csv`, `…_aggregated_200m.asc`), so runs stay apart.
4. **Refresh** fetches every source in use again. Switching between sources that are already loaded fetches nothing.

## 6. Known limits

- **CORS and browser calls.** TomTom, HERE and Mapbox answer requests from a browser. Google's Routes API is meant for server use; if your browser blocks the call, the status says the request was blocked, and the fix is a small proxy. A rejected key can also look like a blocked request; check the key first.
- **HERE sub-segments** (finer speed steps along a road) are not used yet; each road takes its overall speed.
- **Terms of use.** Most providers limit storing their traffic data or combining it with other providers' data. Read each provider's terms before publishing aggregated results or caching them on a server.
- **One snapshot.** As before, each load is one moment in time. Sources fetched a few minutes apart are not perfectly simultaneous; the Emission tab lists each source's request count and the snapshot time.

*Code: `src/traffic/sources.ts` (catalogue, keys), `providers.ts` (fetchers), `engine.ts` (blocks and adjustment), `params.ts` (ratios and constants), `src/pages/TrafficPage.tsx` (dropdown and panels).*
