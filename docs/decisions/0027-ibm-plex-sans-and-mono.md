# ADR-0027: IBM Plex Sans for the UI and IBM Plex Mono for numbers, self-hosted

- **Date:** 2026-12-23
- **Status:** Accepted

## Context
The brief asks for a clean sans for the UI and a monospace for numbers, self-hosted. The dashboard shows values that change every tick (RUL, health, latency), so digits must keep a fixed width, or the numbers shift sideways as they update. The demo runs as a Windows executable (ADR-0001) but is developed on a Mac, so system fonts would differ between the two. The faces should suit an engineering tool and not be a brand's own typeface (project rules, "No real branding").

## Options considered
| Option | For | Against |
|---|---|---|
| A. IBM Plex Sans (variable) + IBM Plex Mono | One superfamily drawn to work together, so the mono numbers sit well next to sans words; an engineering, technical feel; SIL Open Font License; variable sans gives every weight in one file; tabular digits | Widely used in developer tools, so less distinctive than a niche face; Plex was designed for IBM, though it is published as an open typeface for anyone |
| B. Inter + JetBrains Mono | Very legible UI sans; a good code mono | The most common pairing in generated dashboards; two unrelated families, whose digits differ in width and height |
| C. Geist + Geist Mono | Matched pair, modern | Strongly associated with one company's product brand |
| D. System fonts (`system-ui`, `ui-monospace`) | Nothing to download | Segoe UI on the Windows demo machine and SF on the Mac look different, so screenshots and the live demo would not match; no control of tabular digits in Segoe's mono fallback |

## Decision
Option A. Self-hosted through `@fontsource-variable/ibm-plex-sans` (weights 100 to 700 in one variable file) and `@fontsource/ibm-plex-mono` (400 and 500), imported in `web/src/main.tsx` and bundled by Vite, so the fonts come from the app's own origin. Numbers use the `.num` utility: the mono face plus `tabular-nums` and `slashed-zero`.

## Why this is the best choice here
- A matched sans and mono pair answers the brief's two-face request without the two clashing.
- Self-hosting makes the Windows demo identical to development and works offline at the interview.
- Download size (measured from the production build, Latin subset only, which is what an English page loads through `unicode-range`): Plex Sans variable 45.7 kB, Plex Mono 400 14.6 kB, Plex Mono 500 14.9 kB, 75.2 kB in total.

## Trade-offs we accept
- About 75 kB of fonts on first load.
- The look is familiar from developer tools; the distinctive element of the design is the gauge, not the type.
- Other subsets (Cyrillic, Greek, Latin Extended) ship in the build as separate files. They are fetched only if a page uses those characters.

## How we would revisit it
If the panel or a usability check finds the mono figures hard to read at large sizes, keep Plex Sans and set large figures in it with `tabular-nums`, keeping the mono for table columns only.
