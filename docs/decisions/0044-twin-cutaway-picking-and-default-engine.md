# ADR-0044: How the twin opens and is read: cutaway casing, hit volumes, slowed rotors, default engine

- **Date:** 2026-12-24
- **Status:** Superseded by ADR-0045 (in part: the default engine, and what happens when it leaves) and by ADR-0048 (in part: the casing views)

## Context
Several choices decide whether a person can read the engine without instructions. A closed nacelle hides five of the seven parts, and the X-ray lens only comes in step 10. Blades are thin and moving, so they are hard to point at. At real shaft speed they would strobe. Panels float over bright metal, and ADR-0033 rules out blur. Replay engines leave the fleet often: 276 swaps in 500 ticks (`docs/performance.md`).

## Options considered
| Question | Option | For | Against |
|---|---|---|---|
| Casing | **Cutaway by default, with a Closed option** | All parts visible at once; the closed casing is ready for the step 10 lens | The first view is not a complete engine |
| | Closed until step 10 | Realistic | The page would show almost no health |
| | Transparent casing | Nothing removed | Sorting errors between see-through layers, and it washes out the glow |
| Picking | **Invisible solids per part** | Easy to hit, steady while blades turn, no draw call | They only approximate the outline |
| | Raycast the blades | Exact | The pointer falls between blades and the tooltip flickers; costs a test per blade |
| Highlight | **Outline effect on the part's meshes** | Clear on any colour; also carries the role (white or violet) | An extra pass while active |
| | Brighten the part | Free | Brightness already means health (ADR-0042) |
| Rotor speed | **Simulated Nf and Nc, 400 times slower** | Tied to the data, no strobing, the two shafts keep their true ratio | The change over an engine's life is too small to see |
| | Exaggerate the change | A visible effect | It would show a difference that the data does not have |
| | A fixed speed | Simplest | Ignores the engine's state |
| Text on the stage | **A denser scrim (93%) inside `glass-stage`** | AA for every ink even over pure white, checked by a test | Panels look more solid than elsewhere |
| | Blur | Softer look | Rejected in ADR-0033: it cost most of the frame rate |
| No `?engine=` | **The most urgent engine of the current maintenance plan** (owner's decision) | Opens on the engine that needs attention first, the same one the Maintenance page puts on top | It is close to its end, so it often leaves soon, see below |
| | The least healthy engine with at least 40 cycles of replay left | Stays about 30 s at 1x or longer | Not the engine the plan puts first; opened on a Healthy one in 24% of 139 samples |

The plan ranks by urgency, not by health band, so a Healthy engine could be ranked first. The page therefore passes over Healthy engines while any other is planned. In 149 samples over 705 ticks of the live replay at 20x, the first engine was Critical every time. It had a median of 7 replay cycles left (about 5 s at 1x; 10th percentile 1, 90th percentile 16).

## Decision
The bold options. The URL is the only record of which engine is shown, so links and Back work. An engine that leaves stays on screen in its final state with its rotors stopped (ADR-0039).

## Why this is the best choice here
- The page answers "which part, and why?" within the first seconds, without a control being touched.
- The strip prints the simulated speeds and "drawn 400× slower", so nobody takes the animation for real speed.
- The twin, the Maintenance page and the Overview agree on which engine comes first.

## Trade-offs we accept
- **The default engine is often serviced within seconds of opening.** The page then keeps its final state, with a banner that links to the replacement (ADR-0039). For a demo, open a chosen engine with `?engine=` or slow the replay down.
- The hit volumes can answer for a gap between two blades.
- The choice of casing is not in the URL.

## How we would revisit it
When step 10's lens exists, compare Closed plus lens with Cutaway as the opening view. If the banner on a fresh visit bothers viewers, take the most urgent engine that still has some replay left.
