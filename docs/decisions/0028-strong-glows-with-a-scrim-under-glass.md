# ADR-0028: Strong page glows, with a dark scrim under glass to keep text AA

- **Date:** 2026-12-23
- **Status:** Accepted

## Context
The owner compared `/styleguide` with `docs/design-reference/01-overview.jpg` and `03-charts-and-donut.jpg` and asked for three changes:
- the violet, teal and magenta glows at about twice the intensity and a larger radius;
- a gradient area and a glowing line on charts;
- glass cards with a light top edge and a faint tint.

Text contrast had to stay AA, checked by `web/src/lib/tokens.test.ts`.

The old tokens had no room for a stronger glow. `--ink-3` was at 4.58:1 on glass over the violet glow at alpha 0.3. At alpha 0.6 the same text would be about 3:1, and the teal glow (the brightest of the three in luminance) is worse still. Some text also sits directly on the page with no card under it: the TopBar title and subtitle, and page-section headings.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Double the glows and add a dark scrim (`--bg-0` at 70%) as the bottom layer of glass. Lighten `--ink-2`/`--ink-3` slightly. Keep `--ink-3` off the bare page. | The page glows as strongly as asked. Cards read as dark panes over a lit room, as in the reference. The test still checks every glow at its peak, with no geometry assumptions. | Cards over a glow are darker than before. `--ink-3` is banned from the bare page, which is a rule people must follow. Less contrast between the ink steps. |
| B. Double the glows and lighten all inks until they pass on the bare glow peak | No new layer | `--ink-3` would need to be nearly as light as `--ink-2`, so the three-step text hierarchy collapses |
| C. Double the glows but centre them off-screen, so the brightest visible point stays near the old alpha | Inks unchanged | The visible result is close to what we had. It does not meet the request, and the test would need viewport geometry to be honest. |
| D. Keep the glows as they were | Nothing to change | Rejected by the owner: the glows did not read as clearly as in the reference |

## Decision
Option A. Glows: violet 0.6, teal 0.4, magenta 0.4, radii about 1.4× larger. Glass: a scrim at 70% under a violet/teal tint, the white fill, and a masked gradient border. `--ink-2` changes to `#c2bdd8` and `--ink-3` to `#aaa3c6`. Page-level `SectionHeader` descriptions use `--ink-2`.

## Why this is the best choice here
- It is the only option that gives the requested glow and keeps a real three-step text hierarchy.
- The test models the actual layers of the `glass` utility. It fails the build if anyone thins the scrim, brightens a glow or darkens an ink.
- The worst cases are 4.66:1 (`--ink-2` on the bare page under teal) and 4.69:1 (`--ink-3` on glass under teal).
- The scrim also gives the "dark pane over a glowing room" look of the reference screenshots.

## Trade-offs we accept
- Margins are thin: about 0.2 above 4.5:1 at the two worst points.
- The test checks each glow separately at its peak. Where two glows overlap, the sum could be a little brighter. The layout keeps text away from the corners where the glows peak: the sidebar covers the violet one, and glass controls sit on the teal one.
- A new rule: `--ink-3` only on glass or the sidebar rail.
- The hover state of glass buttons changed from a background colour to `glass-raised`, which swaps the fill variables. This keeps the scrim under hovered text.

## How we would revisit it
- If a page needs tertiary text on the bare page.
- If the owner wants a light theme.
- If a contrast audit with real screenshots, rather than the token model, finds a failing spot. In that case, thicken the scrim or pull the teal glow back first.
