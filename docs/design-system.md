# Design system

The dashboard's visual language. Every value here lives in one file, [`web/src/styles/tokens.css`](../web/src/styles/tokens.css). Change a value there and in this document together. To see every component with sample data, run the web app and open `/styleguide`.

The style follows reference screenshots of other dashboards (ADR-0003; they are not kept in this repository): dark glass cards lit by soft coloured glows. Only the feel is taken from them. Their brand, wording, product names and layout are not copied.

## Principles

1. **The data is the loudest thing on screen.** Surfaces are quiet glass. Colour is spent on status, chart marks and a few accents.
2. **Status is never colour alone.** Every status has an icon and a word as well as its colour (`StatusPill`, badges with an accessible label, `DeltaPill` with an arrow and a sign).
3. **Numbers are set in a monospace face with tabular figures.** Live values change every tick, and with fixed-width digits they do not shift sideways as they update. The mono face also makes figures read like instrument readouts, which suits a monitoring tool.
4. **One signature element.** The `RadialGauge` is drawn as a compressor stage seen end-on: swept blades light up to the value. Everything around it stays plain.
5. **Motion answers the user, or a change in the data.** The nav pill and segmented controls slide when you choose something. Live figures count to each new value (`AnimatedNumber`), and cards fade in once when a page first renders (`FadeIn`). Nothing loops on its own except the live dot and the rotors on the 3D twin, which turn at the engine's simulated shaft speeds, slowed 400 times. Two exceptions, both on the twin: its opening shot, once per browser session and with a Skip button (ADR-0047), and one sweep of the X-ray lens that ends at the first pointer movement (ADR-0048). Under `prefers-reduced-motion` everything is instant: a CSS reset, `MotionConfig reducedMotion="user"` and `useReducedMotion()` in the components (ADR-0032). ECharts animation is off for everyone: the charts redraw every tick, and its draw-in animation would replay on each one.
6. **Nothing shifts as data arrives.** Skeletons have the final shape, charts have a fixed height, strips keep empty slots, and hover detail goes into a fixed readout line, not a tooltip that pushes content.

## Tokens

### Surfaces

| Token | Value | Use |
|---|---|---|
| `--bg-0` | `#0c0916` | Page: near-black with a violet cast |
| `--bg-1` | `#120e20` | Sidebar rail |
| `--bg-2` | `#191723` | Chart surface as composited (used to validate the series palette and the heat ramp) |
| `--glow-violet` | `rgb(122 76 255 / 0.6)` | Glow at the top left of the page, 80 × 56 rem |
| `--glow-teal` | `rgb(46 196 214 / 0.4)` | Glow at the top right, 68 × 48 rem |
| `--glow-magenta` | `rgb(222 76 180 / 0.4)` | Glow at the bottom, 100 × 48 rem |
| `--glass-scrim` | `--bg-0` at 70% | Bottom layer of glass: dims the glow behind a card to 30%, so card text stays AA (ADR-0028) |
| `--glass-tint-violet` / `--glass-tint-teal` | violet at 6% / teal at 3% | Faint corner-to-corner tint that gives a card depth |
| `--glass-fill-top` / `--glass-fill-bottom` | white at 6% / 2.5% | Card fill, as a vertical gradient |
| `--glass-fill-raised` | white at 8.5% | Hover and selected glass (`glass-raised`); also the active nav pill |
| `--glass-border` / `--glass-border-strong` | white at 9% / 16% | 1px card edge; focused or active edge |
| `--glass-edge-top` / `--glass-edge-mid` | white at 24% / 6% | The light gradient border: brightest along the top edge, gone by 80% of the height |
| `--glass-highlight` | white at 8% | 1px inset light just inside the top edge |
| `--stage` | `#0c0a14` | Backdrop of the 3D stage on `/twin` |
| `--stage-scrim` | `rgb(12 9 22 / 0.93)` | Replaces `--glass-scrim` inside `glass-stage`: the panels there lie over bright moving metal, not over the page |

The glows are drawn by the `page-glow` utility. Each fades through a 40% stop at 35% of its radius, so it has a bright core and a long, soft tail. The `glass` utility paints, bottom to top: the scrim, the tint, the white fill, then the gradient border (a masked `::before`).

**Glass has no backdrop blur (ADR-0033).** Behind the cards there are only the smooth glows, which the scrim already dims. Measured, a 20px blur changed the picture by about 1.5 levels in 255, and it cut the live pages from 60 fps to 6 or 7 fps in software-composited Chromium. Only the sidebar (nothing repaints behind it) and the chart tooltip (shown only on hover) keep a blur. If a future element floats over moving content, give it its own frosted utility and measure it.

### Text

Contrast was computed by `web/src/lib/tokens.test.ts`, which reads `tokens.css` and fails the build if a text token drops below 4.5:1. It checks three backgrounds:
- **Page:** plain `--bg-0`.
- **Worst glass:** the glass layers (scrim, tints, and the brightest fill, white at 8.5%) over each glow at its peak. The teal glow is the worst one, because teal is the brightest of the three. With no blur, this composite is exactly what the browser draws.
- **Stage glass (`glass-stage`):** the denser scrim over pure white, the brightest thing the 3D engine can put behind a panel. All three inks must pass (ADR-0044).
- **Bare page under a glow:** each glow at its peak with no card in between. Only `--ink-1` and `--ink-2` are allowed there. That covers the TopBar title and subtitle, and page-section titles and descriptions (`SectionHeader` with `size="page"` uses `--ink-2` for its description for this reason).

| Token | Value | Use | On page | On worst glass | Bare, under a glow |
|---|---|---|---|---|---|
| `--ink-1` | `#f5f3fb` | Titles, figures | 17.9:1 | 10.2:1 | 7.7:1 |
| `--ink-2` | `#c2bdd8` | Labels, body, page-level descriptions | 10.9:1 | 6.2:1 | 4.7:1 |
| `--ink-3` | `#aaa3c6` | Captions and axis ticks, on glass or the sidebar only | 8.2:1 | 4.7:1 | not allowed |
| `--ink-on-accent` | `#0c0916` | Text on a solid violet or status fill | at least 4.5:1, checked by the test | | |

`--ink-2` and `--ink-3` were lightened when the glows were doubled (ADR-0028). The least room is `--ink-2` on the bare page under the teal glow (4.66:1) and `--ink-3` on glass under the teal glow (4.69:1). Do not darken either, thin the scrim or brighten a glow without re-running the test. The status and accent inks have 5.3:1 or more on the worst glass.

### Accents (UI)

`--accent-violet #9d7cff`, `--accent-teal #3cc8d8`, `--accent-magenta #de5bc4`, `--accent-amber #f2b54a`. They are used for glows, the active nav state, the logo and the focus ring. Two of them have an "ink" variant for text: `--accent-violet-ink #c4b1ff` and `--accent-teal-ink #86e3ee`.

### Chart series (marks only)

| Slot | Token | Value |
|---|---|---|
| 1 | `--series-1` | `#9d7cff` violet |
| 2 | `--series-2` | `#22a6b6` teal |
| 3 | `--series-3` | `#cf8f26` amber |
| 4 | `--series-4` | `#d957c0` magenta |

The order is fixed and is part of the colour-blind safety. It was checked with the dataviz palette validator in dark mode against `--bg-2`. All checks pass: lightness band, chroma floor, worst adjacent CVD ΔE 11.9 (deuteranopia), worst adjacent normal-vision ΔE 20.7, and 3:1 contrast. Rules that follow from it:
- **Never put teal and magenta next to each other.** Their CVD ΔE is about 1 under deuteranopia. For that reason, charts where every pair of series must be told apart (scatter, small multiples, the top-3 RUL chart) use **at most three series**.
- Series colours are for marks (lines, bars, dots). Text, values and legends use the ink tokens.
- No fifth colour is generated. Further series fold into "Other" or move to small multiples.
- **Colour follows the entity, not its rank.** When the set of series changes (the top 3 engines rotate), an engine keeps its slot and a newcomer takes a freed one (`assignSlots` in `fleetMetrics.ts`).

### Heat ramp (magnitude, one hue)

| Token | Value | Health | Cell text |
|---|---|---|---|
| `--heat-0` | `#221e32` | 90 and up | `--ink-2` |
| `--heat-1` | `#372f55` | 70 to 90 | `--ink-1` |
| `--heat-2` | `#514380` | 40 to 70 | `--ink-1` |
| `--heat-3` | `#725cb6` | 20 to 40 | `--ink-1` |
| `--heat-4` | `#9d7cff` | below 20 | `--ink-on-accent`, semibold |

`--series-1` mixed into `--bg-2` in OKLab at 8, 26, 46, 70 and 100%. Lightness rises at every step and brighter means more degraded. `tokens.test.ts` checks both the rise and every cell label at 4.5:1 or more. It is used only by `HeatGrid` (ADR-0031). It is not a status scale: the cells always print their value, and the legend names the cut-offs.

### Status (state only)

| Status | Colour | Ink (text) | Icon | Meaning (server bands, ADR-0013) |
|---|---|---|---|---|
| Healthy | `#3fd49a` | `#7fe6bd` | circle-check | Health 70 or more |
| Watch | `#f5b13d` | `#ffd383` | eye | Health 40 to 70 |
| Critical | `#f4527a` | `#ff92aa` | octagon-alert | Health below 40 |
| Serviced | `#8c87a3` | `#c9c5da` | wrench | Waiting to restart (ADR-0021) |

Series colours never stand for a status. Status colours are not used as chart series, **with two exceptions: a chart whose series are the statuses themselves, and one whose series are the service priorities (below).** The Overview's status-mix stacked area (ADR-0029) is coloured Critical, Watch, Healthy and Serviced in the status colours, and its legend and table carry the status words. Watch amber and series amber are close, so a status is always identified by its word as well. Deltas reuse the status inks: better is `--status-healthy-ink`, worse is `--status-critical-ink`, and no change is `--ink-2`.

### Service priority (urgency)

| Priority | Token | Colour | Pill text | Icon | Meaning (planner, ADR-0014) |
|---|---|---|---|---|---|
| Immediate | `--priority-immediate` | `--status-critical` `#f4527a` | `--status-critical-ink` | siren | At or inside the safety margin: service now |
| High | `--priority-high` | `--status-watch` `#f5b13d` | `--status-watch-ink` | double chevron up | Due within about 2 days |
| Medium | `--priority-medium` | `--series-1` `#9d7cff` | `--accent-violet-ink` | equals | Due within about a week |
| Low | `--priority-low` | `#a7a4ba` | `--ink-2` | chevron down | Due later than a week |

The colour encodes how urgent a service is (ADR-0040). Red and amber mean "act" for priority as they do for status, so a priority always carries its icon and word, and its icons are never the status icons. Used by `PriorityPill` and the "Services due per day" stacked bar, which stacks the most urgent at the bottom.

In the stack any two priorities can touch (a day may have no High or Medium service), so **every pair** is checked, not only neighbours. `tokens.test.ts` fails the build below these limits: colour-blind ΔE 8 (protanopia and deuteranopia), normal-vision ΔE 15, 3:1 on `--bg-2`, and 4.5:1 for the pill text. Worst pairs now: 9.0 (Immediate and Low, deuteranopia) and 16.4 (Medium and Low, normal vision). The grey of `--status-serviced` fails this check against the red, which is why Low has a grey of its own. Amber is lighter than the band used for the series palette, and the grey has too little chroma to count as a series hue; both are intended here.

### Type

- **Sans, for words:** IBM Plex Sans (variable, weights 100 to 700), self-hosted through `@fontsource-variable/ibm-plex-sans`.
- **Mono, for numbers:** IBM Plex Mono 400 and 500, through `@fontsource/ibm-plex-mono`. The `.num` utility adds `tabular-nums` and `slashed-zero` (the second applies only where the font supports it).
- Choice and alternatives: ADR-0027.

| Name (Tailwind class) | Size / line height | Use |
|---|---|---|
| `text-hero` | 44 / 48 | The single headline figure of a page |
| `text-figure` | 32 / 36 | KPI and gauge figures |
| `text-h1` | 24 / 32 | Page title (TopBar) |
| `text-h2` | 20 / 28 | Page sections; the RUL figure on engine cards |
| `text-h3` | 16 / 22 | Card titles |
| `text-body` | 14 / 22 | Body text |
| `text-label` | 13 / 18 | Labels, controls |
| `text-caption` | 12 / 16 | Captions, axis text, badges |

Text is set in sentence case. There are no all-caps labels; the sidebar group labels "Monitor" and "Act" are in sentence case too.

### Radii, focus, motion

| Token | Value | Use |
|---|---|---|
| `--round-card` | 20px | `GlassCard` |
| `--round-inner` | 12px | Tiles, rows and nav items inside a card |
| `--round-control` | 10px | Buttons, inputs, focus outline |
| `--round-pill` | 999px | Pills, badges, segmented controls |
| `--focus-ring` | `#c4b1ff`, 2px, 2px offset | `:focus-visible` on every interactive element |
| `--motion-ease` | `cubic-bezier(0.22, 1, 0.36, 1)` | Ease-out for UI transitions and the count-up |
| `--motion-fast` / `--motion-base` | 120 / 220 ms (0 under reduced motion) | Colour transitions, gauge blades, bar widths |

The radius steps down by level: card, then the things inside a card, then controls. Nesting stays legible this way, instead of every block sharing one radius.

## Components

Each component is in its own file in `web/src/components/`. A comment at the top of each file says what it is for and who uses it.

| Component | What it is |
|---|---|
| `AppShell` | Page backdrop with glows, the `Sidebar`, the `TopBar` and the routed page. Includes a skip link. |
| `Sidebar` | Our logo mark (`LogoMark`), the groups Monitor (Overview, Fleet, Digital twin) and Act (Maintenance), and in development builds a Design system link at the foot (ADR-0052). The active item has a sliding glass pill. Live badges: Critical engines on Fleet, Immediate and High services on Maintenance. Collapses to a 72px icon rail below 1024px. |
| `TopBar` | Page title and subtitle (set by each page through `usePageHeader`), the `TimeRangePill` on pages whose charts follow it (Overview, Engine, Digital twin), the `LiveIndicator` and the page's export button. |
| `SegmentedControl` | A row of options on native radio inputs, with a sliding pill on the chosen one. Optional icons, and a visible label (`showLegend`) next to an always-present legend for screen readers. On a narrow screen the options wrap inside the pill. Used for the chart toggle, the Fleet status filter and the sort. |
| `TimeRangePill` | 50 cycles / 200 cycles / All, built on `SegmentedControl`. Persisted in localStorage. |
| `Select` | A native `<select>` in glass, with a real `<label>` and a chevron. Used for the Fleet part filter. |
| `LiveIndicator` | Connection state: Live (with speed), Stale (no snapshot for 3 tick intervals), Connecting, Reconnecting, or Offline with a retry countdown. Changes are announced in a polite live region. |
| `GlassCard` | The glass surface: scrim, tint, fill and gradient top edge, no blur. On the twin's stage it picks up the denser scrim by itself. Padding sizes `sm` / `md` / `lg`; `raised` for selected items (`glass-raised`, which brightens the fill and keeps the scrim). |
| `KpiCard` | Icon tile, label, delta pill, figure (a string or an `AnimatedNumber`) and unit, sparkline, caption. |
| `StatTile` | A labelled figure (`dt` / `dd`) inside a card, with an optional unit and caption. Used by the model card. |
| `AnimatedNumber` | A live number that counts to each new value in 450 ms, from wherever it is. Frames are written to the DOM, not React state (ADR-0033). A screen-reader copy holds the final value. Instant under reduced motion. |
| `FadeIn` | A 4px rise and fade, staggered 40 ms by index (capped at 12). Used for cards on a page's first render only. Static under reduced motion. |
| `Sparkline` | 2px line, a soft wash and an end dot with a surface ring. Plain SVG, decorative, because the card states the value. Pass `domain` when sparklines sit side by side, so they share one scale (engine cards use 0 to 125). |
| `HealthRing` | A small ring in the status colour with the health number inside. `role="img"` with a label such as "Health 42, Watch". |
| `StatusPill` | Icon, word and an optional count on a tinted fill. |
| `PriorityPill` | Service priority: icon and word on a tinted fill, coloured by urgency (see Service priority). Sizes `sm` and `md`. The meaning is a native tooltip. Used on the Maintenance page and in the Engine header. |
| `DeltaPill` | Arrow and signed value. Its colour depends on whether up is good; the accessible label says "better" or "worse". |
| `RadialGauge` | The blade ring. `role="meter"` with a value text. Coloured by status or by a tone. |
| `TickStrip` | One small column per recent tick, oldest on the left, the newest at full strength. Empty slots stay as stubs, so the width never changes. Used under the availability gauge. |
| `BarList` | Horizontal bars in HTML, grouped under small headings, with the value as text at the end of each row. Used for "Degradation by component". |
| `DataTable` | A real `<table>` with typed columns and optional row clicks. Used for "Priority engines". |
| `HeatGrid` | A real `<table>` on the heat ramp, with the value in every cell, a fixed readout line for the hovered or focused cell, a legend, row tags ("derived") and a ringed highlighted row. |
| `SectionHeader` | Title, one-line description and actions on the right. `level` sets the heading level only (2 for a card directly under the page title, 3 below an h2), so no level is skipped; `size` sets the look. |
| `EmptyState` | Icon, a statement of why there is nothing to show, and the next step. The `error` tone uses `role="alert"`. |
| `Skeleton`, `SkeletonText`, `KpiCardSkeleton`, `ChartCardSkeleton`, `TableSkeleton`, `EngineCardSkeleton`, `GaugeCardSkeleton` | Placeholders shaped like what is loading. The pulse stops under reduced motion. |
| `Button` | Variants: primary (one per screen), glass, ghost. `href` renders a link, `to` renders a router link. |
| `EChart` (`web/src/charts/`) | The one ECharts wrapper (ADR-0025): token theme, modular imports (legend included), ECharts animation always off, an aria description, and a "Show data" table. |

## Pages

- **Overview (`/`):**
  - Greeting and "N engines need attention" in the TopBar.
  - 4 KPI cards (fleet health, engines at risk, mean RUL, anomalies in the last 50 cycles), 3 columns each at xl.
  - The hero chart (8 columns): top-3 RUL or status mix (ADR-0029). Fleet availability (4): gauge plus `TickStrip`.
  - Priority engines (8). Degradation by component (4).
  - The model card as a full-width row of 4 `StatTile`s: model type, test RMSE from `metrics.json`, live latency p50/p95, predictions served.
  - Captions name the real window while the browser-built trend fills (ADR-0030).
- **Fleet (`/fleet`):**
  - A filter bar: status, part below Healthy, sort, "Showing n of N".
  - 20 engine cards: 5 columns at xl, 4 at lg, 3 at md, 2 at sm.
  - The component health map below the cards, in the same filter and sort.
- **Engine (`/engines/:id`):**
  - Header card, RUL over cycles (8) beside the component bars (4), sensor small multiples, guided troubleshooting.
  - When the engine is serviced out while the page is open (ADR-0039), a banner sticks to the top with a link to the replacement, and the cards freeze with a "Final state" tag. Only an id never seen in the session gets the "not in the fleet" card.
- **Digital twin (`/twin?engine=id`):**
  - One dark stage (`glass-stage`) that fills the height, with the 3D engine on it. Floating panels: engine select and casing view top left, component list left, drawer right, status strip bottom. Below lg they stack under the engine.
  - Every part is bare brushed metal. Healthy parts add no light; Watch and Critical parts glow from inside in their status colour, brighter as health falls, and derived parts at half strength (ADR-0042). Never tint the metal itself, and keep the stage lights close to white. The list, tooltip and drawer always say the status in words, and the list tags each part "root cause" or "derived".
  - Outline: white for a root-cause candidate, violet for a derived part. Only where the part can be seen, and in X-ray only inside the lens; never over closed casing.
  - Casing views (ADR-0048): X-ray, a lens that follows the pointer (first choice) and until then sweeps the engine once and settles on the worse root-cause part; Faded, the whole casing at 15%; Cutaway. The rim of the lens is `--accent-violet-ink`, never a status colour. Nothing may cover the lens: the tooltip stands beside it, or above it on a narrow stage. On touch screens one finger moves the lens and two turn the engine.
  - Opening shot (ADR-0047): starts at the worse root-cause part. Sidebar, top bar and panels are hidden and `inert`, then fade in over 700 ms (`chromeFade`).
  - The drawer holds the same troubleshooting stepper as the Engine page (`TroubleshootPanel` with `embedded`). Focus moves into it, and Esc returns focus to the part's button in the list.
  - The canvas is hidden from screen readers: the component list is its keyboard and screen-reader equivalent.
  - Under reduced motion the rotors stand still, changes are instant, there is no opening shot, and the casing opens Faded.
  - Without `?engine=`, or with one that is not in the fleet, it opens on an engine with a glowing root-cause part that stays a while; an outdated link also gets a 4 s notice. 4 s after a service it moves on to the next one, with the Engine page's banner floating over the stage meanwhile (ADR-0045).
- **Maintenance (`/maintenance`):**
  - Upcoming services by day (5) beside services due per day, stacked by priority (7). The full plan table below, with CSV export in the TopBar.
- **A page that cannot load, or that throws:** `RouteErrorPage`, inside the shell, with a Reload button (ADR-0053).
- Every link opens its page at the top. Back returns to the previous scroll position.

## Charts

- Grid and axes are solid 1px hairlines (`--chart-grid`, `--chart-axis`), never dashed.
- **Lines:** 2px with a soft glow in their own colour (`shadowBlur` 12, `--chart-line-glow`).
- **Area fills:** a vertical gradient from the series colour at 35% (`--chart-area-top`) down to 0% at the baseline. Both come from `lineSeriesStyle(color)` in `echartsTheme.ts`. **Area fills are for a single line.** With several lines (the top-3 RUL chart) pass `area: false`: each gradient spans its own series, so lines that start at different cycles leave hard-edged bands that read as data.
- **Stacked areas:** `stackedAreaStyle(color)`, a flat fill at 55% with a 2px line in the surface colour between bands.
- **Bars:** at most 24px wide with 4px rounded ends.
- Reference lines (thresholds) are dashed at 1.5px in the secondary ink, with no glow, and end in a name and a number ("Healthy from 70", "Service due at 30").
- One series has no legend; the chart title says what it shows. Two or more series always have a legend.
- **Axis bounds are round.** A y-axis that follows the data takes its bounds and step from `niceAxis` (`lib/axis.ts`), and its labels from `formatTick`, so end labels are never crowded and never repeat. On a cycle axis the first and last labels are hidden, because the window starts and ends on odd cycles.
- A tooltip over cycles is headed "Cycle 45" (`cyclePointer` in `echartsTheme.ts`), with no decimals.
- Never two y-axes on one chart.
- When series sit at different points in their lives, align them on time before now ("cycles before now", 0 printed as "now"), not on absolute cycle.
- Every chart has a description for screen readers and a "Show data" table.

## Writing

- Use sentence case and plain verbs. Name things the way an engineer on the floor would, not the way the code does.
- A button says what happens: "Export report", "Try again", "Clear filters".
- Errors say what failed and how to fix it. They never apologise.
- Heuristic views say "indicative" (component health, the heat map, degradation by component).
- Values on `/styleguide` are samples and say so. Real numbers come only from the running API or from `docs/performance.md` (project honesty rules).
