# ADR-0047: Pull-back reveal: a hand-written 3.5 s timeline from the worst root-cause part, shown once per session

- **Date:** 2026-12-24
- **Status:** Accepted

## Context
ADR-0003 asks for an opening shot: the camera starts inside the engine, looks along the shaft at glowing blades and pulls back through the casing to the default view, then title and controls fade in. It must not get in the way of people who come to work, and it must not start on dark blades. It runs while shaders compile and the first data arrives.

## Options considered
| Question | Option | For | Against |
|---|---|---|---|
| Start | **The root-cause candidate with the lower health (Fan or HPC); the HPC if both are Healthy or tied** (owner's decision) | The first picture shows glowing blades whenever one of the two is unhealthy | Two start poses to tune |
| | Always the HPC (the plan) | One pose | Dark blades when the fault is in the fan |
| Motion | **Hand-written timeline: a pure function of time, played in `useFrame`** | Exact length; runs in step with the renderer; no dependency; testable in Node | We write the easing ourselves |
| | GSAP timeline | Good tools for long sequences | A new dependency for one move with one easing |
| | Spring | Natural feel | No fixed end, so "fade in as it settles" and "about 3.5 s" are hard to keep |
| | framer-motion `animate` | Already installed | Its own clock: it would run on through a compile stall that the timeline has to wait for |
| Distance | **Ease-out on the logarithm of the distance** | The picture shrinks evenly, so the close-up can be seen | Less obvious to read |
| | Ease-out on the distance | Simple | From 0.8 to about 8 units, the close-up is gone within a few frames |
| Passing the casing | **The X-ray lens held wide open, closing at the end** | The parts stay in view and the casing forms round them; introduces the lens | Couples the two effects |
| | Fly through the metal | Literal | A screen full of bare metal in the middle of the shot |
| When | **Once per browser session** (`sessionStorage`) | Not in the way on later visits | A new tab plays it again |
| | Once ever (`localStorage`) | Least intrusive | A demo could not show it again without clearing storage |

## Decision
The bold options. `intro.ts` holds the rule, the poses and the timing; `CameraRig.tsx` plays them; `useIntro.ts` decides.
- **Timing:** the first picture stands for 0.6 s while a cover fades, then 3.5 s of pull-back with a cubic ease-out. The page fades in over 0.7 s when 73% of the time has passed and 98% of the way is covered.
- **HPC start:** the view is exactly along the shaft and the camera's near plane lies on the front face of the HPC drum. It cuts away the LPC and the shaft in front, which would fill the picture. **Fan start:** in the intake, off-centre, at the blade roots.
- **Hidden meanwhile:** sidebar, top bar and all panels are invisible and `inert`. Only the Skip button remains and has the keyboard focus. Escape also skips.
- **Skipped by itself:** under `prefers-reduced-motion`, on later visits, without WebGL, with an empty fleet, and when no data or picture arrives within 5 s. That last case does not count as seen. An outdated engine link does not skip it: the shot plays for the engine shown instead (ADR-0045).
- One frame advances the shot by at most 50 ms, so a stall or a hidden tab does not swallow part of it.

## Why this is the best choice here
- The opening answers the question of the page: which part is the problem?
- The end pose is the one the framing code computes for the window, so the hand-over to the person shows no jump.
- Rule and path are plain functions with tests: start part, start inside the engine, distance only ever grows, exact end pose.

## Trade-offs we accept
- It breaks "nothing moves on its own" from the design system. It is allowed once per session and can be skipped at any time.
- In the first half second of the pull-back the near plane moves back through the LPC, and for a few frames cut blades and a cut shaft can be seen.
- The poses were tuned by eye on frame strips.
- When both parts are Healthy the shot opens on bare metal. That needs a link to such an engine; the default engine always has one that glows (ADR-0045).

## How we would revisit it
If people press Skip more often than they watch, shorten the pull-back to 2 s. If another dataset has other root-cause parts, they need a start pose in `START`.
