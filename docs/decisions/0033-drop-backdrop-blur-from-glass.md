# ADR-0033: Drop the backdrop blur from glass cards, and write count-up frames to the DOM instead of React state

- **Date:** 2026-12-23
- **Status:** Accepted

## Context
ADR-0025 asked step 7 to measure the Overview's frame rate at 20x speed. It set a revisit trigger: below 50 fps, reconsider ECharts. The measurement found something else. The live pages were slow because of the glass cards' `backdrop-filter: blur(20px) saturate(140%)`, not because of ECharts.

The blur is cheap on a static page: the idle /settings page held 58 fps. But each tick repaints content inside the cards: numbers, rings, sparklines, the chart canvas. Each repaint makes the browser re-blur the backdrop of every card.

Numbers from `docs/performance.md` (step 7 frame-rate section). Production build, headless Chromium, Apple M1, 10 s of `requestAnimationFrame` sampling, all in the same session:

| | Overview | Fleet | Idle /settings |
|---|---|---|---|
| Blur on, 1x | 7.3 fps | 5.8 fps | 58.3 fps |
| Blur off (style injected), 1x | 60.0 fps | 60.1 fps | 60.1 fps |

What sits behind the glass is only the three smooth page glows (ADR-0028). The 70% scrim already dims them to 30%. Screenshots of the same frozen page with and without the blur differ by:
- a mean of 1.4 (Overview) and 1.6 (Fleet) levels out of 255 per channel;
- more than 4 levels on 1.9% and 2.0% of pixels.

A second, smaller cost: `AnimatedNumber` (ADR-0032) set React state on every animation frame. At 20x speed about 25 numbers re-render 60 times a second each, and the count restarts every 37.5 ms.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Remove `backdrop-filter` from the `glass` utility and keep every other layer: scrim, tints, fill, edge light | 60 fps at 1x in the same run; visually almost identical (above); the contrast test already composites the scrim without blur, so the measured ratios now match exactly what is drawn | Glass no longer frosts content that might scroll under it; no glass element does today (the sidebar sits beside the content, not over it) |
| B. Keep the blur and accept the cost | No design change | 6 to 7 fps on live pages in this run is a broken demo; the panel will see it on any machine where the browser falls back to software compositing |
| C. Reduce the radius (e.g. 8px) | Keeps a frosted look | Cost falls with the radius but does not go away; the visual gain over the glows is still about nothing |
| D. Blur only static cards and turn it off on cards with live content | Keeps frosting where it is cheap | Two kinds of glass that look the same but behave differently; every new card needs a decision |
| E. Switch charts to uPlot (ADR-0025's revisit) | Smaller chart chunk | Would not help: with the blur off, ECharts pages reach 60 fps |

For the count-up:

| Option | For | Against |
|---|---|---|
| F. Write the in-between text to the DOM node in framer-motion's `onUpdate`; React renders once per new value | The standard framer-motion pattern; same look; no per-frame React work | The span's text is set outside React, so React must never render children into it (it does not) |
| G. Skip the tween when values arrive faster than its duration | Removes all animation work at 20x | Loses the smooth slide at speed; still renders through React at 1x |

## Decision
Options A and F.
- `glass` paints `--glass-scrim` unconditionally, with no `backdrop-filter` and no `@supports` fallback (an rgba background works everywhere). `--glass-blur` is removed from `tokens.css`.
- The sidebar keeps its blur: nothing scrolls under it, and its backdrop never repaints. Idle pages held 58 fps with it on.
- The chart tooltip keeps a small blur: it shows only while hovering, over a tooltip-sized area.
- `AnimatedNumber` writes frames to its node through a ref, in a layout effect. A screen-reader-only copy still carries the final value.

## Why this is the best choice here
- The look is carried by the glows, the scrim, the tints and the light edge. Measured, the blur adds about 1 level in 255. It is not worth 50 fps.
- Software compositing is not an exotic case for a demo: remote desktops, screen sharing in a video call, and older laptops can all hit it. A smooth dashboard there matters more than a frost nobody can see.
- The build meets ADR-0025's bar in the same harness: Overview 59.5 fps at 20x and Fleet 47.1 fps, with no long tasks. After the step 7 review fixes (ECharts animation off, ADR-0032) both reach 60 fps at 20x (59.8 on Fleet). ECharts stays. The chart chunk is 198.36 kB gzipped, under the 300 kB trigger.

## Trade-offs we accept
- The effect of the count-up change was not isolated. The runs before and after it were taken under very different machine loads (load averages 10 to 28) and are not comparable. It is kept because it removes work by construction, not because a number proved it.
- A real GPU-composited browser was not measured. An attempt with GPU flags capped every page at about 30 fps, including the idle one, so it was discarded as inconclusive.

## How we would revisit it
If a design needs glass over moving content (a sticky header over a scrolling table, a modal over a chart), add a separate `glass-frosted` utility for that one element and measure it with the same harness. If Fleet at 20x matters, memoise the cards so only engines whose values changed re-render.
