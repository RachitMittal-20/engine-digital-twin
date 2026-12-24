# ADR-0025: ECharts (modular import) for dashboard charts

- **Date:** 2026-12-23
- **Status:** Superseded by ADR-0032 (only the animation rule: ECharts animation is off for everyone, not only under reduced motion)

## Context
The dashboard (step 7 onwards) needs line and area charts that update live (a new point every 750 ms, or every 37.5 ms at 20x), a fleet trend with a reference line, horizontal bars, and crosshair tooltips styled to the dark glass look. The JD asks for dashboards, and the panel will judge both the look and whether the charts stay smooth. One person builds this in about two days, in React with TypeScript strict. A chart must also be accessible: a text description and a data table.

## Options considered
| Option | For | Against |
|---|---|---|
| A. ECharts via `echarts-for-react`, modular import (`echarts/core` plus only the charts and components used) | Canvas renderer copes with frequent updates without re-rendering a DOM tree per point; gradients, mark lines, axis pointers and themes are built in; a theme object maps cleanly onto our tokens; ships an aria module that writes a chart description | Large even when modular: the chunk with ECharts is 587 kB before gzip, 198 kB gzipped (measured, `docs/performance.md`); options are a big untyped-feeling object; canvas text cannot use CSS `font-variant-numeric` |
| B. Recharts | React components, small learning curve, SVG so CSS applies | Re-renders SVG through React on every data change, which gets heavy at 20x speed with several charts; glow gradients and custom tooltips need more hand work; fewer built-in interactions |
| C. visx (Airbnb) | Low-level D3 primitives, full control, tree-shakes well, SVG | We would build axes, tooltips, crosshairs and legends ourselves. Too much time for a two-day dashboard |
| D. Hand-written SVG for everything | No dependency | Same cost as C, and a worse result |

## Decision
Use ECharts for every chart with axes, through one wrapper, `web/src/charts/EChart.tsx`. It imports only `LineChart`, `BarChart`, `Grid`, `Tooltip`, `MarkLine`, `Aria` and the canvas renderer, applies a theme built from the CSS tokens at run time (`echartsTheme.ts`), switches animation off under `prefers-reduced-motion`, and can render a "Show data" table. Tiny decorative sparklines stay hand-written SVG (`Sparkline.tsx`): they have no axes or hover, and four of them redraw every tick.

## Why this is the best choice here
- Live updates at up to 26 ticks a second favour a canvas renderer over React-rendered SVG.
- The reference look (gradient washes, glowing lines, dark tooltips with blur) is configuration in ECharts, not custom drawing.
- The theme reads the same CSS variables as the HTML, so a token change reaches the charts too.
- The page that uses charts loads ECharts as a separate chunk (route `lazy`), so the first download of the shell does not include it.

## Trade-offs we accept
- Bundle weight: 198 kB gzipped for the chart chunk. Acceptable on a local demo machine; it would matter on a slow mobile link.
- Canvas text uses the mono face for numbers instead of CSS tabular figures; a monospace face is tabular anyway.
- ECharts options are less type-safe than JSX props. The wrapper keeps the shared parts in one place.

## How we would revisit it
If the measured frame rate of the Overview at 20x drops below 50 fps (to be measured in step 7), or the chart chunk grows past 300 kB gzipped, try uPlot for the time series (much smaller, canvas) and keep ECharts only where its extra chart types are needed.
