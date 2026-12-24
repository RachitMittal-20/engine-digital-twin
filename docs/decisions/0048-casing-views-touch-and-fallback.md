# ADR-0048: Three casing views (X-ray, Faded, Cutaway), X-ray first with a lens that moves by itself until used, Faded as the fallback

- **Date:** 2026-12-24
- **Status:** Accepted

## Context
Step 9 had a Cutaway / Closed switch and opened on Cutaway (ADR-0044), to be compared again once the lens existed. Step 10 adds the lens, a way to switch it off that fades the casing to 15% opacity, and asks for the same faded view under reduced motion and on slow machines. On a touch screen one finger already turned the engine.

## Options considered
| Question | Option | For | Against |
|---|---|---|---|
| Control | **One choice of three: X-ray, Faded, Cutaway** | Every state is different and has a name | "Closed" goes; X-ray without a pointer looks the same |
| | Cutaway / Closed plus a lens switch | Matches the plan word for word | Four combinations, and with a faded casing Cutaway and Closed are nearly the same |
| Opening view | **X-ray** | Whole engine first, health on pointing; the opening shot ends in it | Inner parts are hidden until the pointer moves |
| | Cutaway (ADR-0044) | All parts at once | Hides the feature this page is built around |
| Touch in X-ray | **One finger moves the lens, two turn and zoom** | Both work; a hint on the stage says so | Differs from the other two views |
| | One finger does both | No rule to learn | The engine turns away under the lens |
| Before the first pointer move | **The lens sweeps once along the engine and settles on the worse root-cause part; a caption says "Move over the engine to look inside"** (owner's review) | Shows what the lens is for, and leaves the failing part in view | Movement nobody asked for |
| | A closed casing (first version) | Still | Nothing says that the engine can be looked into |
| Pointing at a part in the list | **The lens goes to that part**, also for the part open in the drawer | The list and the keyboard open the casing too | The lens moves without the pointer being on it |
| | Outline only | Nothing to build | With the outline clipped to the lens (ADR-0046) the list would show nothing in X-ray |
| Slow machine | **Lowest pixel ratio reached and either lowering it had helped or the rate is below 25 fps** | A 30 fps cap from a low battery does not count | Needs some seconds to notice |
| | Guess from the GPU's name | Known at once | Lists go stale, and browsers hide the name |

## Decision
The bold options. The page picks X-ray, or Faded under reduced motion or on a slow machine. A choice made by the person always wins, also under reduced motion; the lens then opens without easing. In X-ray and Faded the casing lets the pointer through, so parts behind it can be hovered and clicked. The sweep takes 4.5 s along the engine and 1.8 s back (`lensRest.ts`). It starts when the opening shot is over or was skipped, and stops at the first pointer movement or touch anywhere on the page. Under reduced motion there is no sweep, only the caption. The tooltip stands beside the lens, or above it on a narrow stage, and never on what the lens shows.

## Why this is the best choice here
- One control answers one question: how do I want to see the casing?
- The list shows a part in all views, so nobody needs a pointer to find a failing one.
- Faded shows every part at once without any motion, which is what the fallback is for.

## Trade-offs we accept
- **Faded is a calmer view, not a cheaper one.** On the M1 it was slightly slower than X-ray (`docs/performance.md`), because the walls are blended. As a fallback it removes motion; it does not raise the frame rate. Cutaway was the faster of the two.
- The faded casing hides nothing but washes out the glow a little, as ADR-0044 expected.
- On a touch screen the lens and the parts inside it need a finger on the glass.

## How we would revisit it
If a slow target machine shows up, measure Faded against Cutaway there, and make Cutaway the slow-machine fallback if it is clearly faster.
