# ADR-0053: One error screen inside the shell for pages that fail to load or throw

- **Date:** 2026-12-25
- **Status:** Accepted

## Context
Each page is a separate file, fetched when it is first opened (route `lazy`, ADR-0049). The audit stopped the server while the Overview was open and clicked Maintenance. The page's file could not be fetched, no route had an `errorElement`, and React Router replaced the whole app, sidebar included, with its developer screen: "Unexpected Application Error!" and a stack message. The same screen would have appeared for any error thrown while a page renders. The Overview itself coped: its data stays on screen while the connection retries.

## Options considered
| Option | For | Against |
|---|---|---|
| A. A pathless route below `AppShell` with one `errorElement` (`RouteErrorPage`), and a button that reloads the document | One place covers fetch failures and render errors on every page; the sidebar and live indicator stay, so the user sees when the server is back | Reloading while the server is still down gives the browser's own error page |
| B. `errorElement` on the root route | Smallest change | Replaces the shell too, so the live indicator and the way to other pages disappear |
| C. Preload every page after start, so nothing is left to fetch | Navigation keeps working with the server down | Downloads three.js and ECharts for people who never open those pages, which undoes ADR-0049; does nothing for errors thrown while rendering |
| D. Retry the failed `import()` in the page, without a reload | No reload | Some browsers remember a failed module and do not fetch it again, so the retry could never succeed; render errors need a second path |

## Decision
Option A. `RouteErrorPage` is imported statically by `router.tsx`, because it has to work when nothing more can be fetched. `lib/routeError.ts` chooses between two texts: the page's code did not load (check the server, then reload), or the page stopped with an error (reload; other pages still work). The original message is printed small below.

## Why this is the best choice here
- The demo runs from a local server that a presenter may close or restart, so this failure is likely in front of the panel.
- The instruction depends on the live indicator, which is in the TopBar that this option keeps.
- The text is a pure function with unit tests, and `routes.test.ts` fails if the error screen is removed from the router.

## Trade-offs we accept
- An error thrown by `AppShell` itself still reaches React Router's own screen.
- The two cases are told apart by the browsers' wording of a failed import. If a browser changes it, the user sees the more general text.
- A reload loses page state, such as an open troubleshooting walk.

## How we would revisit it
If the app is hosted on a server that is redeployed while people use it, old pages would ask for files that no longer exist. Then reload once automatically before showing this screen.
