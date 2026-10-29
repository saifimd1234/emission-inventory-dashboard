# Meeting agenda: Bengaluru Transport Emission Dashboard

**Purpose:** show progress, agree what is needed to make the numbers defensible, and decide the project's main contribution.

## 1. Where we are (5 min)
- Live TomTom page: congestion → vehicles → emission by vehicle type and road type, on the city grid.
- Congestion source dropdown: TomTom, HERE, Mapbox, Google, or aggregated.
- `METHODOLOGY.md` written; IRC:106 and Greenshields checked against the original documents.
- **Limit:** vehicle counts, fleet mix, emission factors and road capacities are still placeholders.

## 2. Three decisions needed today (15 min)

| # | Question | Why it matters |
|---|---|---|
| 1 | Which emission factor source and Bengaluru fleet mix should I use (ARAI / CPCB / IPCC / COPERT; Vahan registrations or surveys)? Do you have access to any of it? | Replaces the biggest placeholders |
| 2 | How do we validate vehicle estimates? Is there any ground truth (traffic police counts, ANPR, junction surveys, published studies)? | Without it the output cannot be defended |
| 3 | What is the contribution: the multi-source comparison, the live low-cost method, or the policy-scenario tool? | Decides what I build next |

## 3. Options to discuss (10 min)
**Method**
- Speed-dependent emission factors instead of flat g/km; idling in congestion.
- Pollutants beyond CO₂ (NOx, PM2.5, PM10, CO).
- Per-road capacity from OSM lanes/width; replace the fixed 60/20/20 road split.
- Hourly/daily profiles from stored snapshots; uncertainty ranges.

**Validation**
- Cross-source comparison: how much does the estimate vary by provider?
- Sensitivity analysis: which assumptions drive the result most?
- Compare against an existing inventory (e.g. SAFAR or published Bengaluru studies).

**Features**
- Tie the Levers page to live data (EV share, congestion pricing, bus lanes).
- Health/exposure overlay (population, schools, hospitals).
- Backend job to log snapshots; extend beyond the current area and to other cities.

## 4. Proposed next steps (5 min)
1. Replace placeholder constants with sourced values.
2. Validate against observed counts.
3. Run and write up the cross-source comparison and sensitivity analysis.
4. Agree on target output (thesis chapter, paper, or tool) and timeline.

## Notes / decisions
-
-
-
