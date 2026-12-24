# ADR-0020: OpenAPI from the built-in generator, Swagger UI for browsing, both and CORS in Development only

- **Date:** 2026-12-22
- **Status:** Accepted

## Context
The API now has six REST endpoints that the web app (step 6 and later), and an interviewer with a browser, will call. The brief asks for OpenAPI and a Swagger UI "in Development", and for CORS for the Vite dev server only in Development. The target framework is net10.0.

## Options considered
| Option | For | Against |
|---|---|---|
| A. `Microsoft.AspNetCore.OpenApi` (built in to ASP.NET Core) generates the document; `Swashbuckle.AspNetCore.SwaggerUI` only serves the page | The generator is part of the framework, so it follows the framework's versions. One small extra package for the UI. `WithName`, `WithSummary` and `TypedResults` on the minimal API endpoints feed the document directly | Two packages from two sources; the UI package has to be pointed at `/openapi/v1.json` |
| B. Full Swashbuckle (generator and UI) | One package, long-standing | A second generator beside the framework's own; the .NET 9 and later templates no longer include it |
| C. NSwag | Also generates typed clients | Heavier, and the TypeScript types for the web app will be written by hand or generated later from the same document if needed |
| D. JSON document only, no UI | Fewest dependencies | The panel cannot click "Try it out" on the live API |

For CORS: a named policy allowing only `http://localhost:5173` and `http://127.0.0.1:5173` (overridable with `Cors:DevOrigins`), registered and used only when the environment is Development. Credentials are allowed because SignalR's negotiate call sends them, and that is only legal with explicit origins.

## Decision
Option A. In Development: `GET /openapi/v1.json`, Swagger UI at `/swagger`, `/` redirects there, and the Vite origins are allowed. In every other environment none of these exist and no CORS policy is registered, so browsers block cross-origin calls; the built web app is meant to be served from the same origin as the API (ADR-0001).

## Why this is the best choice here
- Smallest dependency footprint that still gives a clickable UI, and the document comes from the same typed results the endpoints return, so it cannot drift from them (the integration test checks that every endpoint path appears in `/openapi/v1.json`).
- Keeping all three in Development removes any chance of the demo's public build exposing a permissive CORS policy or an API explorer by accident. `Cors_allows_the_vite_dev_server_only` checks that the Vite origin gets the header and a foreign origin does not.

## Trade-offs we accept
- OpenAPI does not describe SignalR. The hub contract (`snapshot` event, `GetHistory` method) is documented in `FleetHub.cs` and ADR-0018 only.
- A production deployment that serves the web app from a different origin will need its own CORS policy; this record does not provide one. (ADR-0055 adds it: `Cors:AllowedOrigins`.)
- `Swashbuckle.AspNetCore.SwaggerUI` is a third-party package for a dev-only page; it is not shipped in behaviour outside Development, but it is still in the published folder.

## How we would revisit it
If the web app needs generated TypeScript clients, add `openapi-typescript` against `/openapi/v1.json` rather than changing the generator. If the UI package falls behind the framework's OpenAPI version, drop it and link to the JSON instead.
