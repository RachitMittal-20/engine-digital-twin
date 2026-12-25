# ADR-0057: Offer the engine report on the twin page, next to the engine selector

- **Date:** 2026-12-25
- **Status:** Accepted

## Context
The PDF report (ADR-0023) could only be downloaded from an engine's own page. Someone who explores the 3D twin does not learn that it exists. The twin's toolbar floats over the stage at 1024 px and wider, in one row: the parts list starts right below it and the part drawer covers the right side. With a labelled button the toolbar grows from 501 to 676 px, and at window widths of 1280 and 1366 px the open drawer would cover its end.

## Options considered
| Option | For | Against |
|---|---|---|
| A. In the toolbar after the engine selector; icon only while the drawer is open below 1440 px | Beside the control that decides whose report it is; always visible; the row stays one row | The button changes its look when the drawer opens |
| B. In the toolbar, always with its label | Never changes | At 1280 and 1366 px the open drawer covers part of the casing control, which is free today |
| C. Let the toolbar wrap onto a second row | Label always visible | Covers the top of the parts list, or the list has to jump |
| D. In the page's top bar, as its export action | An existing place for exports | Far from the engine selector, and invisible as part of the twin |
| E. Inside the part drawer | Plenty of room | The report is about the engine, not a part, and is hidden until a part is opened |

## Decision
Option A. The link is the Engine page's: `reportUrl`, `reportTarget`, `rel="noopener"`, `download`. It is for the engine on the stage, not the number in the address, which may name an engine that does not exist. Without an engine it is a disabled button. While it shows only its icon, the visible word "Casing" is left out too, which makes room for it; both names stay for screen readers, and the icon has a tooltip.

## Why this is the best choice here
- Measured at 11 window widths from 320 to 1920 px, drawer closed and open: no overflow, one row from 1024 px, and the button is never covered.
- A test compares the link with the Engine page's, on the same origin and with `VITE_API_BASE` set, so the two cannot drift apart.

## Trade-offs we accept
- An icon alone is less clear, but the label was there before the drawer was opened.
- At 1024 and 1152 px the open drawer still covers part of the casing control, as it did before.
- The touch hint about the lens moved down one row, because the longer toolbar would cover it on a tablet.

## How we would revisit it
If the toolbar gets another control, move the engine's actions into one menu.
