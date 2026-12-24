# ADR-0052: Take the unbuilt Reports and Settings sections out of the app

- **Date:** 2026-12-25
- **Status:** Accepted

## Context
The sidebar offered Reports and Settings, and both opened a page saying it was not built. The code is otherwise finished, so no later step was going to fill them. A reader who clicks every item would meet two dead ends. What Reports was for already exists: each engine page downloads that engine's PDF report (ADR-0023). Replay speed, the one setting of substance, is available through the API.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Remove the links and routes, leave the placeholder component unimported | Every item in the app works; nothing unfinished is downloaded | No place in the web app lists reports; no speed control |
| B. Keep the placeholder pages | Shows what could come next | Looks unfinished; two of the sidebar's items do nothing |
| C. Build both pages | Complete navigation, a speed control in the browser | New features after the build plan ended, each needing design and testing, for little the engine page and API do not already give |
| D. Hide them in production builds only | Keeps them visible during development | Nobody is developing them, and the two builds would differ for no gain |

## Decision
Option A. `/reports` and `/settings` now show the not-found page. `PlaceholderPage.tsx` stays in the source, imported by nothing, so it is not bundled. `routes.test.ts` checks that every sidebar link has a route and that neither section is offered.

## Why this is the best choice here
- The panel sees only things that work.
- The per-engine report stays where it is used: beside the engine it describes.
- It is a small change that is easy to reverse.

## Trade-offs we accept
- There is no one-click way to get reports for the whole fleet.
- Replay speed still has no control in the browser.
- `PlaceholderPage.tsx` is unused code for now. (Deleted on 2026-12-25 in step 13, with its check in `routes.test.ts`: no further section is planned, so nothing was going to use it.)
- An old bookmark to either address shows "not found". The idle `/settings` page used as a baseline in ADR-0033 and `docs/performance.md` no longer exists, so that column cannot be measured again as it was.

## How we would revisit it
If someone needs reports for several engines at once, or wants to change replay speed during a demo without calling the API, build that page and add its route and link again.
