# ADR-0031: "Worst component" means worst root cause; degradation in two groups; a one-hue heat ramp; GET /api/components

- **Date:** 2026-12-23
- **Status:** Accepted

## Context
Step 7 asks for three views:
- "Degradation by component": a count of engines where each component is the worst
- a "worst component" on each fleet card
- an engines × components heat map

ADR-0015 established that only Fan and HPC are root-cause candidates in FD003. The other five parts (LPC, Combustor, HPT, LPT, Nozzle/Bypass) are derived: their scores drop because the gas path upstream degrades. Naming the lowest-scoring part, derived parts included, would mostly name the Combustor (47 of 100 test engines at their last cycle, `docs/performance.md`). That would send a technician to the wrong part. ADR-0015 left the UI half of this to step 7.

Three smaller choices came with it:
- **Display names and roles.** These live in `components.json` on the server, so the browser needs to get them from there.
- **Heat map colour.** Status colours, a ramp, or something else.
- **Predictions served.** The model card needs this figure, but `TotalCalls` counts batched calls (one per tick, 20 engines each), not engines scored.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Worst = lowest root-cause candidate (Fan or HPC). Degradation as two groups: "Worst root cause" (engines below Healthy, by their worst root cause) and "Affected, derived" (engines where each derived part is below Healthy) | Consistent with ADR-0015 and the PDF report; points at the part to inspect; still shows where the damage spreads | Two groups need a short explanation (a disclaimer line under the card) |
| B. Worst = lowest score over all 7 parts | One list, literal reading of the plan | Names derived parts (mostly the Combustor) as the problem, which contradicts ADR-0015 and the troubleshooting trees |
| C. Only root-cause candidates, derived parts hidden | Simplest | Hides the spread of damage, which is what the 3D twin and the heat map are meant to show |

Heat map colour:

| Option | For | Against |
|---|---|---|
| H1. One-hue sequential ramp, `--series-1` violet mixed into `--bg-2` at 8 / 26 / 46 / 70 / 100% (`--heat-0..4`), value printed in each cell | Magnitude reads as lightness, which is safe under colour blindness; does not overload the status colours; text contrast is testable per step | Bands do not match the status words one to one |
| H2. Status colours (green / amber / red) by band | Immediately familiar | Status colours are reserved for state with icon and word (design-system.md); a grid of 140 red and green cells fails for red-green colour blindness |
| H3. Diverging ramp | Highlights a midpoint | Health has no meaningful midpoint; the dataviz rules reserve diverging ramps for polarity |

## Decision
- **Worst:** option A. `worstRootCause` uses only parts with role `RootCauseCandidate`. `degradation` returns the two groups. The Fleet card reads "Worst root cause". The Overview card shows both groups with the "indicative" disclaimer from `components.json`.
- **Heat map:** option H1. There are 5 steps with cut-offs at 90, 70, 40 and 20 (`heatStep`). Text is `--ink-2` on step 0, `--ink-1` on steps 1 to 3, and `--ink-on-accent` on step 4. `tokens.test.ts` checks every label colour at 4.5:1 or more, and checks that luminance rises at every step. Derived rows carry a "derived" tag. The row of the part the page is filtered by is ringed.
- **`GET /api/components`:** returns `{disclaimer, components: [{id, name, label, role}]}` straight from `ComponentMap`, so `components.json` stays the single source of names and roles (ADR-0015: "the flag lives in data").
- **Predictions served:** `LatencyTracker.Record(ms, rows)` also sums rows. It is exposed as `InferenceDto.TotalPredictions`, and `TimedRulPredictor` passes the batch size. Tests cover the sum, a rejected negative count, and reset.

## Why this is the best choice here
- A dashboard that names the Combustor while the PDF report and the troubleshooting tree point at HPC would contradict itself in front of the panel. One rule across the product is worth an extra heading.
- A one-hue ramp is the dataviz rule for magnitude. Printing each value keeps the map readable without relying on colour at all.
- Serving names and roles from the server avoids a second, drifting copy of `components.json` in TypeScript.
- "Predictions served" counting engines scored, not calls, is the honest figure: 1 call scores 20 engines.

## Trade-offs we accept
- The degradation card's two groups overlap: one engine can appear under HPC and under Combustor. The group notes ("Fan or HPC, reading below Healthy", "Moves when a root cause degrades upstream") hint at this but do not state it outright.
- The heat ramp's bands (90 / 70 / 40 / 20) add two extra cut-offs beyond the status bands (70 / 40). The legend shows them.
- An API built before step 7 has no `/api/components`. The degradation card then shows an error state, and cards show "–" for the worst part.

## How we would revisit it
If a dataset with more fault modes is used (FD004, or real data), the root-cause set comes from `components.json` and the UI follows without code changes. If users read the heat map as status, add the status bands as row markers instead of changing the ramp.
