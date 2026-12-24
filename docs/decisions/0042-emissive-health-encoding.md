# ADR-0042: Show part health only as light from inside bare metal, half as strong for derived parts

- **Date:** 2026-12-24
- **Status:** Accepted

## Context
Each part of the 3D engine has to show its live, indicative health (ADR-0011, ADR-0013). The rest of the app already uses status colours with limits at 70 and 40, and the glow must not contradict the pill beside it. ADR-0015 adds a trap: derived parts, above all the Combustor, often score worst although FD003 only degrades the Fan and the HPC. Colour alone is not enough for colour-blind viewers.

The first version gave every part an emissive colour, green for Healthy. In the review the engine read as painted plastic: a healthy engine was as colourful as a failing one, and the metal was lost.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Bare brushed metal everywhere; only Watch and Critical add emissive light, placed where light from inside would show | A healthy engine looks like an engine; any colour means "look here"; the metal always shows | Healthy has no signal of its own in 3D, so the list has to say it |
| B. All three bands emissive, with 4-point blends at the limits (first version) | Every part states its band | Looks like paint; green competes with the parts that matter; the blended hues match no pill |
| C. A smooth gradient from 100 to 0 | No steps | Shows in-between hues that no pill uses, so the model and the list disagree |
| D. Tint the base colour of the metal | Cheapest | Depends on the light: a shadowed Critical part looks like a dark Healthy one, and the metal look is gone |
| E. Metal only, with labels floating at each part | Clear in words | Seven labels cover the model and hide each other as it turns |

For derived parts:
| Share of the light | For | Against |
|---|---|---|
| **0.5** | A failing Combustor or turbine is clearly visible, and still dimmer than a root cause of the same health | A derived part in Critical is brighter than a root cause in Watch |
| 0.28 (first version) | Derived parts can never compete | Too easy to miss |
| 1 | Simplest | The Combustor outshines the Fan and HPC, the mistake ADR-0015 fixed |

## Decision
Option A with a derived share of 0.5 (`healthGlow.ts`, `materials.ts`):
- **Base:** every part uses the same kind of brushed-metal PBR material. Health never changes the base colour.
- **Healthy (70 and up):** no emissive light at all.
- **Watch (40 to 70):** `--status-watch`, strength 0.7 to 1.1. **Critical (below 40):** `--status-critical`, strength 1.6 to 2.6. Both rise as health falls, and nothing blends across a limit.
- **Derived parts** (`degradableInSimulation: false` in `components.json`): exactly half of that.
- **Placement:** blades glow at the root and fade towards a bare tip; hubs, liners and nozzles glow on the faces that look at the shaft, and along thin edges. There is no constant term, because on dark metal even 3% everywhere read as a red tint.
- **Lighting:** the studio lights are close to white, with a trace of teal behind. Bare metal shows the colour of its surroundings, and the earlier violet and magenta lights coloured healthy parts.
- **In words:** the component list gives status, number and a "root cause" or "derived" tag in the style of the Fleet page's heat map. The outline is white for a root-cause candidate and violet for a derived part.

![Healthy engine: bare metal](../img/twin-healthy.png)
![Critical engine: light from inside the failing parts](../img/twin-critical.png)

## Why this is the best choice here
- Colour appears only where something needs attention, so the eye goes there first.
- A part glows exactly when its pill is not Healthy, in the colour of that pill.
- Tests fix the rules: zero light for Healthy, every Critical brighter than any Watch of the same role, derived exactly half.

## Trade-offs we accept
- The strengths, the falloff along the blades and the bloom settings were tuned by eye on screenshots. They are not derived from data.
- With no blend, a score resting on a limit can switch its glow from tick to tick, as its pill does. The change eases over a fraction of a second.
- "Root cause" in the list is short for root-cause **candidate**: the drawer, the tooltip and the screen-reader label use the full term. The Fleet page itself tags only "derived".
- The scores behind the glow stay an indicative heuristic. The list and the drawer say so.

## How we would revisit it
If viewers ask whether a dark part is healthy or has no data, add a faint teal edge to Healthy parts. On a dataset where other parts really degrade, their role changes in `components.json` and the glow follows.
