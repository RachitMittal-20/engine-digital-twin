# ADR-0003: Visual direction and 3D interactions

- **Date:** 2026-12-22
- **Status:** Accepted

## Context
The demo has to look like credible industrial software and still be memorable to a panel. We have reference screenshots in `docs/design-reference/` and notes on interaction effects in `docs/design-reference/interaction-notes.md`. We can build only a small number of effects well in four days. The references set the style only: we do not copy their brand, text, product names or exact layout.

## Options considered
**Dashboard style**

| Option | For | Against |
|---|---|---|
| Dark glass cards with violet/teal/magenta glow gradients, KPI cards with sparklines and delta pills, radial gauge, heat-map grid, status pills (adapted to engine health) | Matches the reference, suits a dark 3D scene, and maps directly onto health monitoring | Needs a small design system built early |
| Plain light enterprise UI | Fast to build | Flat, and does not show off the 3D twin |

**3D interactions**

| Option | Decision | Reason |
|---|---|---|
| X-ray cursor | Chosen | Casing turns see-through in a lens around the cursor, showing internal stages coloured by health |
| Pull-back reveal | Chosen | Camera starts inside the compressor, pulls back through the casing to the whole engine, then the UI fades in |
| Scroll-driven comic | Rejected | Storytelling, not a tool |
| Drivable world | Rejected | Reads as a game |
| Walk-in showroom | Rejected | Heavy, no data value |
| Isometric flyover | Rejected | No fit with a single engine |
| Paper cutout collage | Rejected | Tone wrong for industrial software |
| Draggable 3D gallery | Rejected | No data to show |
| Point-cloud portrait | Rejected | Kept only as an optional loading-state stretch |
| Liquid gradient | Rejected | Already covered by the dashboard's glow background |

## Decision
Style the dashboard after the reference screenshots, adapted to engine health. Build two 3D interactions: the X-ray cursor and the pull-back reveal, as described in `docs/design-reference/interaction-notes.md`. The pull-back has a skip button and is skipped on later visits. Both effects have a `prefers-reduced-motion` fallback: the X-ray lens becomes a static, toggled view with no easing, and the pull-back is skipped straight to the final view.

## Why this is the best choice here
Both effects sit on the one thing that carries data, the engine, and both serve the JD's health-monitoring ask: X-ray shows internal part health, and the pull-back introduces the engine. The rejected effects either carry no data, read as games, or are too heavy for four days.

## Trade-offs we accept
- The X-ray shader and camera timing are the riskiest code in the project.
- Colouring engine parts by sensor health is an approximation. The UI labels it "indicative".
- Dark glass and glow hurt contrast if overdone, so text contrast needs checking.

## How we would revisit it
If the X-ray shader is not stable on mid-range GPUs or runs below an acceptable frame rate (measured, not guessed), replace it with a simple section-cut toggle. If time remains, the point-cloud loading state may be added.
