# ADR-0040: Priority colours encode urgency

- **Date:** 2026-12-24
- **Status:** Accepted

## Context
ADR-0038 coloured priority with the chart series slots in order: Immediate violet, High teal, Medium amber, Low magenta. The review found that this misleads. Amber, which means "watch" everywhere else, marked Medium, and the loud magenta marked the least urgent level. A maintenance planner should see the urgent work first without reading the legend. The colours must still work for colour-blind readers.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Red, amber, violet, grey: Immediate = status critical, High = status watch, Medium = series violet, Low = a muted grey | Reads as urgency at a glance. Red and amber already mean "act" in this app | Red and amber now appear for both status and priority |
| B. Keep the series slots (ADR-0038) | Never confused with status | The order carries no urgency, and amber on Medium contradicts the status amber |
| C. One hue from dark to light | The textbook choice for ordered data, safest for colour-blind readers | It reads as "how much", and the violet ramp is already the heat map's "more degraded" |
| D. Red, amber, green, grey | The most familiar | Green says "healthy". A Medium service is not good news |

For the grey of Low, checked against the other three colours (every pair, `--bg-2` surface):
| Grey | Worst colour-blind ΔE (limit 8) | Contrast (limit 3:1) | Result |
|---|---|---|---|
| `#656278` | 7.4 | 3.01 | Fails: red and grey look alike to a red-blind reader |
| `#89869c` (close to `--status-serviced`) | 6.3 | 5.01 | Fails for the same reason |
| `#a7a4ba` | 9.0 | 7.29 | Passes; normal-vision ΔE 16.4 (limit 15) |

## Decision
Option A, as `--priority-*` tokens, with `#a7a4ba` for Low. `PriorityPill` uses the tinted-fill recipe of `StatusPill`; the stacked bar uses the solid colours, most urgent at the bottom. This replaces only the priority colours of ADR-0038.

## Why this is the best choice here
- The Maintenance page exists to answer "what first?", and now the colour answers it.
- The check covers all six pairs, not only the four in legend order. In a stacked bar, a day with no High or Medium service puts Immediate directly against Low. `web/src/lib/tokens.test.ts` runs it in the normal test run, so a later colour change cannot break it unnoticed.

## Trade-offs we accept
- A critical engine with an Immediate service shows two red pills side by side. The icons (octagon and siren) and the words differ, and the two usually agree.
- Status amber is lighter than the band the series palette keeps to, and the grey has too little chroma to be a series hue. Those two rules of the palette validator do not pass and are not meant to: the amber is the app's status colour and the grey is meant to recede.
- No darker grey reaches both limits, so Low is a light grey and recedes through its lack of colour, not by being dark.

## How we would revisit it
If reviewers mix up status and priority, give the priority pill a different shape before changing the colours again.
