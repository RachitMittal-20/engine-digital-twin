# ADR-0032: Motion on live pages: count-up numbers and a one-time fade-in, off under reduced motion, with no layout shift

- **Date:** 2026-12-23
- **Status:** Accepted

## Context
Step 7 asks for subtle animations (count-up and fade-in), disabled under reduced motion, and numbers that update live without layout shift. The pages change every tick: 750 ms at 1x speed, 37.5 ms at 20x. Engines also rotate in about every second tick (ADR-0021).

Constraints:
- The project rules require `prefers-reduced-motion` to be respected everywhere.
- Design-system principle 5 says motion answers the user and nothing animates on its own.
- framer-motion is already in the bundle (step 6).

## Options considered
| Option | For | Against |
|---|---|---|
| A. `AnimatedNumber` (framer-motion `animate`, 450 ms ease-out, from the current value to the new one) plus `FadeIn` (opacity and a 4px rise, staggered 40 ms by index, capped at 12) for first appearance only. Both render static under reduced motion | Small, uses an existing dependency; a new value retargets a running count instead of restarting from 0; the stagger happens once | A count that keeps retargeting at 20x never settles; needs care so newcomers are not delayed |
| B. CSS-only: `@property` counters and keyframe fades | No JS per frame | `@property` number interpolation cannot format thousands or decimals; hard to retarget mid-animation |
| C. No count-up; only fade-in | Least motion | The plan asks for count-up; the KPI change between ticks is easy to miss without it |
| D. Animate every update (flash or highlight on change) | Draws attention to change | At 20x everything flashes all the time; violates "nothing animates on its own" |

## Decision
Option A.
- `AnimatedNumber` counts from where it is to the new value in 450 ms with `--motion-ease`. On first appearance it counts from 0. It sits beside a screen-reader-only copy of the final value, so assistive tech hears one number, not frames. It uses the `num` class (tabular mono), so digits do not shift sideways. The in-between frames are written to the DOM node directly, not into React state (ADR-0033).
- `FadeIn` is used for cards on first render. On the Fleet page, only engines present on the first render get the stagger index. Engines that rotate in later fade in with no delay, because in testing a delayed newcomer sat half-transparent for up to 0.5 s.
- **Reduced motion:** both components check `useReducedMotion()` and render the final state. `MotionConfig reducedMotion="user"` and the CSS reset cover the rest (step 6).
- **Charts do not animate at all.** `EChart` redraws with `notMerge` on every tick, and ECharts replays its draw-in animation on each not-merged update: in review the lines and the dashed service line never finished drawing at 20x. ECharts `animation` is therefore `false` for everyone, not only under reduced motion.
- **No layout shift:**
  - Skeletons have the final shape: `KpiCardSkeleton`, `TableSkeleton`, `EngineCardSkeleton`, `GaugeCardSkeleton` and `ChartCardSkeleton`.
  - Charts have a fixed height.
  - `TickStrip` keeps empty stubs, so its width never changes.
  - `HeatGrid` shows hover detail in one fixed readout line, not a tooltip that pushes content.

## Why this is the best choice here
- Retargeting from the current value is what makes count-up workable on a live feed. Restarting from 0 every tick would be chaos.
- Limiting the stagger to the opening render keeps the entrance pleasant without penalising the rotation the demo is built on.
- Everything reuses framer-motion and the step 6 tokens, so there is one motion vocabulary.

## Trade-offs we accept
- At 20x speed a number may never finish its count before the next value arrives. It reads as a smooth slide, which is acceptable.
- Fade-in delays the first full view by at most about 0.5 s (12 × 40 ms plus the duration).

## How we would revisit it
If owners or panel members find count-up distracting at speed, skip the tween when values arrive faster than the duration. If profiling shows motion costs frames on a real GPU browser, see ADR-0033.
