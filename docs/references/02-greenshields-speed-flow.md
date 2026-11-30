# 02 · Greenshields speed–flow model

TomTom reports **speed**, not vehicle counts. The dashboard turns speed into a flow of vehicles with the Greenshields model. This page explains the model step by step, records the paper, and states exactly which parts of the code come from it and which do not.

**In one sentence.** Greenshields found that traffic speed falls along a straight line as a road fills up. Combine that with *flow = density × speed* and flow becomes a parabola of speed. The code uses that parabola to turn "TomTom says traffic moves at *r* × free-flow speed" into "the road carries φ(*r*) × its capacity".

## 1. Symbols

| Symbol | Meaning | Unit |
|---|---|---|
| *v* | speed of the traffic on a road segment | km/h |
| *v*<sub>f</sub> | free-flow speed: the speed when the road is empty | km/h |
| *k* | density: vehicles on each km of road | veh/km |
| *k*<sub>j</sub> | jam density: bumper to bumper, nothing moves | veh/km |
| *q* | flow: vehicles passing a point per hour | veh/h |
| *q*<sub>max</sub> | capacity: the largest flow the road can carry | veh/h |
| *r* | speed ratio, *v* / *v*<sub>f</sub> (TomTom's relative traffic level) | 0 to 1 |
| φ(*r*) | share of capacity in use, *q* / *q*<sub>max</sub> | 0 to 1 |

**Naming in the 1935 paper.** Greenshields calls vehicles per *hour* "density" *D*, which is what the table above calls flow *q*. He calls vehicles per *mile* *D*′, which is our *k*. The model is the same; only the names differ.

## 2. The paper

| | |
|---|---|
| **Citation** | Greenshields, B. D. (1935). *A study of traffic capacity.* Highway Research Board Proceedings, **Vol. 14, Part I**, pp. **448–477**. Proceedings of the Fourteenth Annual Meeting, Washington, D.C., 6–7 December 1934. The printed byline names Greenshields alone. The TRID catalogue record also lists Bibbins, Channing and Miller. |
| **Full text (opens)** | [Paper PDF, Wayback Machine copy of TRB's file](https://web.archive.org/web/2026/https://onlinepubs.trb.org/Onlinepubs/hrbproceedings/14/14P1-023.pdf) (about 2 MB). The derivation and equations (1)–(2) are on pp. 468–469. |
| **Original TRB address** | `https://onlinepubs.trb.org/Onlinepubs/hrbproceedings/14/14P1-023.pdf`. This is the file the archived copy above was taken from. TRB's servers were refusing connections when checked on 18 Nov 2026, so use the archived copy if it does not open. |
| **Catalogue record** | [TRID 120649, archived copy](https://web.archive.org/web/2026/https://trid.trb.org/view/120649). Live address: `https://trid.trb.org/view/120649` (also refused connections on 18 Nov 2026). |
| **Study** | Begun in June 1934 by the Traffic Bureau of the Ohio State Highway Department. Speeds were measured with the photographic method of HRB Proceedings Vol. 13. The road is a two-lane rural highway; the paper reports a free speed of about 43 mph (70 km/h). |
| **Explanation of the model** | Hall, F. L. *Traffic Stream Characteristics*, Chapter 2 of the FHWA monograph *Traffic Flow Theory*: [PDF on fhwa.dot.gov](https://www.fhwa.dot.gov/publications/research/operations/tft/chap2.pdf). It writes the model out, shows Greenshields' data, and lists its weaknesses. |
| **Historical context** | Transportation Research Board (2011). *75 Years of the Fundamental Diagram for Traffic Flow Theory: Greenshields Symposium.* Circular E-C149: [archived copy of the PDF](https://web.archive.org/web/2026/https://onlinepubs.trb.org/onlinepubs/circulars/ec149.pdf). Its preface calls the 1935 paper the first publication of speed–flow curves. |

All links in the "opens" rows were fetched successfully on 18 Nov 2026. The two TRB hosts (`trid.trb.org`, `onlinepubs.trb.org`) resolved but refused connections from the machine used for the check, which is why archived copies are given.

## 3. The model, step by step

**Step 1 · Speed falls in a straight line as density rises** (Greenshields' observation).

> *v* = *v*<sub>f</sub> · (1 − *k* / *k*<sub>j</sub>)

On an empty road (*k* = 0) traffic moves at *v*<sub>f</sub>. As vehicles pack in, speed drops steadily and reaches 0 at *k* = *k*<sub>j</sub>. In the paper this is equation (1), *S* = *F*′ − *mD*′, with *F*′ ≈ *v*<sub>f</sub> and slope *m* = *v*<sub>f</sub> / *k*<sub>j</sub>.

**Step 2 · Flow is density times speed.**

> *q* = *k* · *v*

This is not a Greenshields assumption; it is a counting identity. Take a road with *k* = 20 vehicles on every km, all moving at *v* = 50 km/h. In one hour each vehicle covers 50 km, so every vehicle on the 50 km stretch upstream of a point passes it: 50 km × 20 veh/km = **1,000 veh/h**. Units agree: veh/km × km/h = veh/h.

**Step 3 · Put Step 1 into Step 2.** Rearrange Step 1 for density: *k* = *k*<sub>j</sub> · (1 − *v* / *v*<sub>f</sub>) = *k*<sub>j</sub> · (1 − *r*). Multiply by speed *v* = *v*<sub>f</sub> · *r*:

> *q* = *k* · *v* = *k*<sub>j</sub> (1 − *r*) · *v*<sub>f</sub> *r* = *v*<sub>f</sub> · *k*<sub>j</sub> · *r* (1 − *r*)

Flow is now a function of the speed ratio alone, with two road constants, *v*<sub>f</sub> and *k*<sub>j</sub>.

**Step 4 · Find the capacity.** *r* (1 − *r*) is largest at *r* = 0.5, where it equals 0.25. So

> *q*<sub>max</sub> = *v*<sub>f</sub> · *k*<sub>j</sub> / 4  at  *r* = 0.5

Capacity is reached when traffic runs at half of free-flow speed.

**Step 5 · Divide by capacity.** The road constants cancel:

> φ(*r*) = *q* / *q*<sub>max</sub> = 4 *r* (1 − *r*)

This is the only formula the code needs from the paper. It does not depend on *v*<sub>f</sub> or *k*<sub>j</sub>, so TomTom's speed ratio is enough; the road's own capacity comes from lanes and lane capacity (§4).

**Check against the paper's own numbers.** Greenshields fits *F*′ = 43.8 mph and *m* = 0.221 for his road. Then *k*<sub>j</sub> = *F*′ / *m* ≈ 198 vehicles per mile, and *q*<sub>max</sub> = *F*′² / (4*m*) ≈ 2,170 veh/h. The paper itself states a maximum of "about 2,200 vehicles per hour" (p. 469). It also shows the line crossing zero speed at 197 vehicles per mile (p. 470). The derivation above reproduces both.

**Two speeds, one flow.** Because the curve is a parabola, every flow below capacity occurs at two speeds: a fast one (light traffic) and a slow one (jammed). Greenshields writes this as *S* = (*F*′ ± √(*F*′² − 4*mD*)) / 2, equation (2). He also warns (p. 469) that you must know whether the road is loaded beyond capacity to know which branch applies. A speed alone does not say.

| *r* | 0.05 | 0.2 | 0.3 | 0.5 | 0.6 | 0.8 | 0.9 | 1.0 |
|---|---|---|---|---|---|---|---|---|
| 4 *r* (1 − *r*), pure Greenshields | 0.19 | 0.64 | 0.84 | 1.00 | 0.96 | 0.64 | 0.36 | 0.00 |
| φ(*r*), as used in the code | 0.19 | 0.64 | 0.84 | 1.00 | 0.97 | 0.71 | 0.49 | 0.20 |

Read the first row: *r* = 0.2 (jammed) and *r* = 0.8 (light traffic) both give 0.64 of capacity. The second row differs only above *r* = 0.5, where the code adds a floor (§4).

## 4. How the code uses it

**Code:** [`src/traffic/engine.ts:431-432`](../../src/traffic/engine.ts), constants in [`src/traffic/params.ts:64-68`](../../src/traffic/params.ts).

```ts
const phi4 = 4 * r * (1 - r);
const phi  = r > CONGESTED_RATIO ? FLOW_FLOOR + (1 - FLOW_FLOOR) * phi4 : phi4;
const veh  = rt.lanes * rt.capLane * phi / PCU_BAR[rt.mix] * w;   // vehicle-km per hour
```

In the page's notation:

- *r* = TomTom's relative traffic level for the segment, clamped to [0.05, 1] (`RATIO_MIN`).
- φ(*r*) = 4 *r* (1 − *r*) when *r* ≤ 0.5 (the congested branch).
- φ(*r*) = 0.2 + 0.8 · 4 *r* (1 − *r*) when *r* > 0.5 (the uncongested branch, with a 20 % floor).
- PCU per hour, per direction = lanes × `capLane` × φ(*r*). Lanes × `capLane` plays the role of *q*<sub>max</sub>.
- Vehicles per hour = PCU per hour ÷ mean PCU of that road type's vehicle mix.
- Vehicle-km per hour = vehicles per hour × segment length × number of directions.

**Worked example: a Major road, 1 km long, both directions, TomTom says *r* = 0.8.**

| Step | Calculation | Result |
|---|---|---|
| Capacity per direction | 2 lanes × 1,800 PCU/lane/h | 3,600 PCU/h |
| Share of capacity | φ(0.8) = 0.2 + 0.8 × 4 × 0.8 × 0.2 | 0.712 |
| PCU per hour | 3,600 × 0.712 | 2,563 PCU/h |
| Mean PCU of the mix | 0.50 × 0.5 + 0.31 × 1.0 + 0.07 × 1.2 + 0.05 × 1.4 + 0.05 × 2.2 + 0.02 × 2.2 | 0.868 PCU/veh |
| Vehicles per hour | 2,563 ÷ 0.868 | 2,953 veh/h per direction |
| Vehicle-km per hour | 2,953 × 1 km × 2 directions | 5,906 veh-km/h |

That total is then split by vehicle type with the mix shares and multiplied by each type's emission factor. The same road at *r* = 0.3 gives φ = 0.84 and 6,968 veh-km/h, **more** than at *r* = 0.8. That is the congested-branch assumption at work (§5, third row).

### Which parts come from the paper

| Part | From Greenshields? | Value | Status |
|---|---|---|---|
| Linear speed–density line *v* = *v*<sub>f</sub>(1 − *k*/*k*<sub>j</sub>) | **Yes** (paper eq. 1) | — | **Verified** in the paper, pp. 468–469 |
| Shape φ = 4 *r* (1 − *r*) | **Follows from it.** The paper does not print this normalised form; it gives the quadratic of eq. 2. The normalised form is the algebra of §3, and it reproduces the paper's own numbers | — | **Verified** (derivation and numeric check above) |
| Capacity at *r* = 0.5 | **Yes** (maximum of the parabola) | `CONGESTED_RATIO = 0.5` | **Verified** |
| Congested branch below *r* = 0.5, free branch above | **No.** The paper gives both branches and says extra information is needed to choose between them. It does not say which one a measured speed belongs to | — | **Project assumption.** One speed ratio can mean light or heavy traffic; the code assumes heavy below 0.5 |
| 20 % floor on the free branch | **No.** Pure Greenshields gives zero flow at free-flow speed (*r* = 1) | `FLOW_FLOOR = 0.2` | **Placeholder.** A free-flowing road still carries traffic |
| Minimum speed ratio | **No** | `RATIO_MIN = 0.05` | **Placeholder.** A non-closed road at a standstill still crawls |
| Capacity per lane (`capLane`) and lanes | **No.** See [03](03-pcu-and-capacity-irc106.md) and [01](01-vehicle-distribution-by-road-type.md) | 300–2,000 PCU/lane/h; 1–3 lanes | **Placeholder** |

## 5. Known limits of the model

- **Old, small data.** The paper's data are from rural Ohio roads in 1934. Hall's review (FHWA monograph, Chapter 2) notes that the line rests on a cluster of points near free-flow speed plus a single congested observation, and that the parabola was still used for freeway design for decades. Treat the curve as a simple shape, not a calibrated law for Indian cities.
- **Mixed traffic.** Indian urban traffic is mixed and largely without lane discipline. The PCU conversion ([03](03-pcu-and-capacity-irc106.md)) is the only adjustment the code makes for that.
- **Simplest model.** Later models change the shape of the speed–density relation (reviewed in TRB Circular E-C149). Greenshields is used here because it needs only the speed ratio that TomTom supplies.
- **Branch choice.** This is the largest source of ambiguity. At *r* = 0.8 the model returns 71 % of capacity, but the same *r* on a road with little traffic could mean far fewer vehicles. A worse jam can therefore *raise* the estimate between *r* = 0.8 and *r* = 0.5, then lower it below *r* = 0.5.

## 6. Two-minute explanation for the professor

1. TomTom gives each road segment a speed ratio *r* = current speed ÷ free-flow speed. It gives no vehicle counts.
2. Greenshields (1935): speed drops linearly with density, *v* = *v*<sub>f</sub>(1 − *k*/*k*<sub>j</sub>).
3. Flow is density times speed, *q* = *k* · *v*. Substituting gives *q* = *v*<sub>f</sub> *k*<sub>j</sub> *r*(1 − *r*), a parabola with its peak (capacity) at *r* = 0.5.
4. Dividing by the peak removes the road constants: φ(*r*) = 4*r*(1 − *r*) is the share of capacity in use. We checked it against the paper's own numbers (about 2,200 veh/h).
5. The code multiplies φ by the road's capacity (lanes × PCU per lane), divides by the mean PCU of the vehicle mix to get vehicles, and multiplies by segment length to get vehicle-km.
6. Three things are **ours, not Greenshields'**: the choice of branch (congested below *r* = 0.5), the 20 % floor at free flow, and the capacities and lane counts. They are marked as placeholders.
