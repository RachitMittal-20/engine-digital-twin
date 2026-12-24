# ADR-0041: Build the turbofan procedurally instead of using a downloaded model

- **Date:** 2026-12-24
- **Status:** Accepted

## Context
The twin page needs a 3D turbofan whose seven parts (the `ComponentId`s of ADR-0011) can each glow, turn and be picked on its own. The project is shown to an outside panel and the demo runs offline from one executable (ADR-0001), so every asset needs a clear licence and has to ship with the app. the project rules forbids real engine makers' names and logos, and forbids calling the model a real engine.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Procedural: our dimensions in `engineLayout.ts`, turned into three.js geometry by code | No licence or attribution; parts match our ids by construction; blade counts are data, so instancing is free; the casing can be cut open by a number | We have to design the shape ourselves; it is stylised, not detailed |
| B. A downloaded Creative Commons model | More surface detail on day one | Attribution or share-alike terms to track; meshes are split the way the author chose, not into our seven parts; it may copy a real engine's look; blades are usually baked meshes, so many triangles; adds a file to download. No specific model was evaluated: these problems hold for the kind |
| C. A commissioned model or one from a CAD package | Exactly what we ask for | Cost and time that this project does not have, and every change goes back to the author |
| D. A 2D cross-section in SVG | Cheap, sharp, accessible | Not the interactive 3D engine the project promises (ADR-0003) |

## Decision
Option A. `engineLayout.ts` holds every dimension as plain data: a 22-blade fan, 3 LPC, 8 HPC, 2 HPT and 4 LPT rotor stages, a combustor ring with 18 fuel nozzles, nacelle, core casing, nozzle and plug. `geometry.ts` turns it into `LatheGeometry` solids and one instanced blade per kind. `EngineModel.tsx` puts each part in a group named after its `ComponentId`.

## Why this is the best choice here
- The link from data to picture is exact: a test checks that there is one entry per `ComponentId`, so a part cannot be missing or misnamed.
- The layout is testable without a browser: blades clear the casing, parts sit in gas-path order, the engine stays inside its triangle budget.
- Nothing is downloaded, licensed or attributed, which suits an offline demo.

## Trade-offs we accept
- It is a stylised picture. Stage counts and proportions were chosen to read clearly as a jet engine, not to match any engine or the C-MAPSS simulation. The page subtitle says so.
- No pipes, accessories or fasteners.

## How we would revisit it
If a viewer needs to recognise real hardware, for example to train technicians on one engine type, we would use a licensed CAD export and map its parts to the same ids.
