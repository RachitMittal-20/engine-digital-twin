# ADR-0055: Deploy web on Vercel and API on Render

- **Date:** 2026-12-25
- **Status:** Accepted

## Context
The panel should be able to open the demo from a link. ADR-0051 gave them a Windows zip, which needs a download, a Windows PC and a click through SmartScreen. The app is a static web app plus one .NET process that keeps the fleet in memory and holds WebSocket connections open, so it needs a host that runs a process, not functions. There is no budget. The replay data is not in git, and NASA's portal lists its licence as not specified (ADR-0002, ADR-0051).

Limits of Render's free plan, from [its documentation](https://render.com/docs/free) on the date above: 0.1 CPU and 512 MB of memory, stopped after 15 minutes without inbound traffic, about one minute to start again.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Web on Vercel, API in a Docker container on Render, both free | The page appears at once from a CDN and can explain the wait while the API starts; both build from the repository | Two hosts, so the API address must be a setting and CORS is needed; two places to configure |
| B. Everything on Render (the image also serves the web app) | One host, one origin, no CORS | While the service sleeps, the visitor sees the host's loading page for up to a minute, not ours |
| C. Everything on Vercel | One host | Its functions do not keep a .NET process, its in-memory fleet and its SignalR connections running |
| D. A paid instance that never sleeps | No cold start | A monthly cost for a demo opened a few times |
| E. Keep a free instance awake with a scheduled ping | No cold start, no cost | Works around the free plan's purpose and uses up its monthly hours |

For the replay data:

| Option | For | Against |
|---|---|---|
| Download from NASA in the Docker build and check SHA-256 | Never committed; the same files as the model was made for, or no image | The build needs NASA's site to be up |
| Commit the two files | Build needs nothing else | Redistributes data without a stated licence in the repository |
| Download when the container starts | Image holds no data | Makes every cold start slower, and a NASA outage stops the demo |

## Decision
Option A, and the image also contains the web app, so the Render address alone is a complete fallback (option B at no extra cost).

- **Image:** `Dockerfile` at the repository root: Node builds the web app, the .NET SDK downloads and verifies the data and publishes for linux-x64 (framework-dependent), and the ASP.NET runtime image runs it as a non-root user on port 10000 with workstation GC.
- **API address:** `VITE_API_BASE`, read in `web/src/api/base.ts` only. Empty means the page's own origin, so development, the Windows package and the image need no setting.
- **CORS:** `Cors:AllowedOrigins` lists the origins that may call the API, with credentials, which SignalR needs. Not set: exactly as before (ADR-0020), which is no CORS outside Development.
- **Cold start:** on the first load the web app asks `/api/ping`, which answers `{"status":"ok"}`. If the first question fails or takes 3 s, a waking screen inside the normal layout says what is happening and counts the seconds, and the question is repeated every 3 s. After 120 s it falls back to the error screen of ADR-0053.

## Why this is the best choice here
- The wait cannot be removed for free, so it is better explained. Only a page served from somewhere that is awake can do that, which is the reason for two hosts.
- A server that is up costs nothing: the page is shown while the first question is open, and the waking screen never appears.
- An allow-list in configuration keeps the deployed address out of the code, and an unset list cannot open the API by accident.
- The answer is checked by its content, not its status: the SPA rewrite on Vercel answers unknown addresses with `index.html` and status 200, which would otherwise look like a healthy server when `VITE_API_BASE` is missing.
- The question is not `/health`, which Render's health check and the release smoke test keep using. It was at first, and on the deployed site the browser refused it (`net::ERR_BLOCKED_BY_CLIENT`) while `/api/fleet` and `/api/model` loaded: EasyPrivacy, a list that blockers use, has the rule `||onrender.com/health`. On 2026-12-25 neither it nor EasyList, uBlock Origin's filters, privacy and badware lists or Peter Lowe's list had a rule matching `onrender.com/api/ping`.
- When the server answers, the hub reconnects at once instead of waiting for its backoff, which has grown to 15 s by then.

## Trade-offs we accept
- The first visitor after a quiet spell waits. An open tab keeps the server awake, because its WebSocket messages count as traffic, and so uses up the free hours.
- `appsettings.Production.json` fixes the address to `localhost:5080` for the Windows package, and that wins over `ASPNETCORE_HTTP_PORTS`. The image empties `Urls` to undo it.
- **0.1 CPU is tight.** With that limit on a Mac, the first answer took 29 s without emulation and 284 s with it, and the replay ran at half speed or less ([measurements](../performance.md#docker-container-at-renders-free-size-adr-0055-2026-12-25)). ADR-0056 then roughly halved the start and brought the tick close to its target. Render's own figure is not known until it is deployed. If it is above 120 s, the first visitor gets the error screen instead of the page.
- Filter lists change, and there are more of them than were checked. If a blocker stops `/api/ping` too, the waking screen shows until the first live data arrives, and stays on to the error screen only if the hub is blocked as well.
- The waking text speaks of free hosting even when the API was simply not started on a developer's computer.
- The API is public and has no sign-in. Anyone who finds it can change the replay speed for every visitor. Nothing is stored and there is nothing private to read.
- Restarts lose all state: the replay starts again from its opening fleet.
- Browsers ignore `download` on links to another origin, so on Vercel the PDF report opens in a new tab.
- Preview deployments on Vercel have their own addresses. Each must be added to the list, or it shows the waking screen and then the error.
- After a new deployment, a tab that is still open may ask for a page file that no longer exists. It gets the ADR-0053 screen, whose button reloads the app.
- The image contains the two NASA files. It is built by Render for this service and is not published to a registry.

## How we would revisit it
Measure the first real cold start on Render. If it is near 120 s or the live feed lags, consider a paid instance; the cheap fix, one ONNX Runtime thread without spinning, is already in (ADR-0056). If people report giving up during the wait, pay for an instance that does not sleep; nothing in the code changes. If the API gets anything worth protecting, add sign-in first. If NASA moves the download, host the verified files privately and change the address in `Dockerfile` and `release.yml`.
