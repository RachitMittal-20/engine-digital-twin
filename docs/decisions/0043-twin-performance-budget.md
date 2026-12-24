# ADR-0043: Performance budget of the 3D twin and how it is kept

- **Date:** 2026-12-24
- **Status:** Superseded by ADR-0054 (only the trade-off that the `THREE.Clock` warning cannot be fixed from here)

## Context
The plan sets 60 fps on an integrated GPU and under 150 draw calls. The page also runs live charts and a SignalR feed, and the demo may run on a laptop on battery. The engine has hundreds of blades, plus bloom, an outline and antialiasing.

## Options considered
| Question | Option | For | Against |
|---|---|---|---|
| Blades | **One `InstancedMesh` per part** | One draw call for all rotor blades of a part | Matrices to compute once at start |
| | One mesh per blade | Simplest | Hundreds of draw calls, far over budget |
| | All blades merged into one mesh | Few draw calls | Repeats the blade in memory; the parts lose their own materials |
| Low frame rate | **Lower the pixel ratio in half steps, undo it if that did not help** | Sharp wherever sharpness is free | A little state (`resolution.ts`) |
| | Only ever lower it | One line | Browsers cap the rate themselves (30 fps here on a low battery). The first version took that for a slow GPU and stayed blurred for good |
| | Fixed pixel ratio 1 | Predictable | Soft on every high-density screen |
| Idle work | **Stop when the tab is hidden; draw on demand under reduced motion** | No GPU work nobody sees | Two frame modes to test |
| | Always draw on demand | Least energy | The rotors turn, so there is always a next frame |
| three.js version | **0.187** | In range for `postprocessing` 6.39.6 | One release behind |
| | 0.188 | Newest | `postprocessing` requires `<0.188` |

## Decision
Budget: under 150 draw calls and 150,000 triangles per frame **including all effect passes**, and a mean of at most 16.7 ms per frame at 1440 × 900 with pixel ratio 2. It is kept by the bold options above, shared geometry and materials, an environment map drawn once, 4x MSAA in the composer and an outline at half resolution. `r3f-perf` loads only in development.

Measured on an Apple M1 with the production build (method and limits in `docs/performance.md`, "3D twin"):

| | Budget | Idle | Part outlined | Drawer open |
|---|---|---|---|---|
| Draw calls per frame | 150 | 42 | 67 | 67 |
| Triangles per frame | 150,000 | 55,088 | 110,154 | 110,155 |
| Frames per second with the frame limit off (mean) | 60 | 101.7 | 100.2 | 76.6 |
| Slowest 5% of frames take at least | 16.7 ms | 10.9 ms | 17.7 ms | 20.1 ms |

**Measured again in step 11 (2026-12-25) on mains power**, on the finished twin with the X-ray lens, outline and idle sweep: 60.0 fps with no late frames in the intro, idle, lens-moving and part-outlined states, headless and in a real window, at most 67 draw calls and 96,126 triangles (`docs/performance.md`, "Twin frame rate on mains power"). With the frame limit off the means are 88 fps or more, and the slowest 5% of frames are still above 16.7 ms in some states.

three.js gets its own chunk (746 kB, 188 kB gzip). It loads only on `/twin`. The size warning in `vite.config.ts` moved from 700 to 800 kB, because React Three Fiber registers the whole library and it cannot be cut further.

## Why this is the best choice here
- Less than half of the draw-call budget is used, which leaves room for the X-ray lens of step 10.
- The numbers count every pass. `renderer.info` alone resets between passes and would look better than the truth.

## Trade-offs we accept
- **Only an M1 was measured.** It is an integrated GPU, but a strong one. We make no claim about Intel or AMD integrated graphics.
- The mean is inside the budget, but the slowest 5% of frames are not while a part is outlined.
- The outline draws the chosen part again, so it doubles the triangles while something is outlined.
- `r3f-perf` depends on an older drei, so `package.json` has an `overrides` entry that points it at ours.
- `react-three/fiber` logs one deprecation warning (`THREE.Clock`) that we cannot fix from here.

## How we would revisit it
If a target Windows laptop stays under 60 fps with the mains plugged in: first drop MSAA to 2, then the outline resolution, then bloom. Measure again after step 10.
