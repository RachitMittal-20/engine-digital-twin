# ADR-0046: X-ray lens as a discard in the casing's own shader, on the near side only

- **Date:** 2026-12-24
- **Status:** Accepted

## Context
ADR-0003 asks for a round window that follows the cursor and shows the stages behind the casing, with a soft edge and a thin glowing rim. The scene already runs through an effect composer with 4x MSAA, an outline and bloom. The budget is 60 fps, 150 draw calls and 150,000 triangles (ADR-0043). The casing is one shared material on two thick walls (nacelle and core casing) and the guide vanes between them.

## Options considered
| Option | For | Against |
|---|---|---|
| **A. Discard in the casing's shader**, added with `onBeforeCompile` | No extra pass, draw call or triangle; the stages are simply no longer hidden; standard lighting stays; works with outline and bloom as they are | `discard` can cost early depth rejection; depends on the names of three.js shader chunks |
| B. Stencil: draw a disc, then the casing only outside it | No shader change | The stencil is yes or no per sample, so no soft edge; needs a stencil buffer in the composer's targets; the rim is a separate mesh in screen space; cannot tell near from far wall |
| C. Render the scene twice (with and without casing) and blend the two pictures with a mask | A perfect soft edge | Draws the engine a second time in every frame into a second MSAA target of full size: about double the draw calls and triangles; outline and bloom would need to know about both pictures |

B and C were judged from how they work, not built and measured.

| Detail | Option | Reason |
|---|---|---|
| What opens | **Only the near side of the walls** | The far wall stays as a metal backdrop. With both sides gone the stages float in front of the page background |
| | Everything inside the circle | Simpler by one test, but see above |
| Soft edge | **Alpha-to-coverage plus a little noise** | Uses the MSAA samples we already pay for. The casing stays opaque, so nothing has to be sorted |
| | Alpha blending | Walls behind walls in one mesh would be blended in the wrong order |
| | Noise only | Visible grain |
| Outline of a part | **Only visible edges, and in X-ray only inside the lens** (owner's review) | A line on closed metal looks like a drawing on the casing |
| | Also through the casing (first version) | Shows where a hidden part is, but contradicts what the eye sees |

## Decision
Option A with the bold details (`web/src/twin/lensShader.ts`). A fragment is on the near side while the ray from the eye has not yet reached its closest point to the shaft, which is one dot product because the shaft is the world's X axis. Inside the lens it is dropped before any lighting. `LensControl.tsx` writes centre and radius every frame; the centre follows the pointer at once and only the radius eases. The rim is a pale violet, because status colours are kept for health (ADR-0042). The outline (`outlineEffect.ts`) reads the same lens: its shader fades to nothing at the soft edge, and the see-through casing is left out when the effect works out what hides a part. The canvas has no alpha channel, because the soft edge writes alpha below 1.

## Why this is the best choice here
- It adds nothing to the number of draw calls or triangles. In four interleaved rounds with the frame limit off, the open lens ran at 98.5 to 102.2 fps against 98.5 to 115.2 with the lens closed (`docs/performance.md`).
- The whole effect is about 20 lines of GLSL in one place, and both step 10 effects use it: the opening shot holds the same lens wide open (ADR-0047).
- A test injects the code into the installed three.js shader, so an upgrade that renames a chunk fails in the test run and not on stage.

## Trade-offs we accept
- The bypass ring and the core nozzle stay visible in the lens. They are parts with their own health, not casing.
- The rim is drawn on the casing, so it is missing where the lens hangs over the background.
- The outline patches one line of postprocessing's shader. If an upgrade changes that line, the 3D view fails to start with a clear message, and the page falls back to the list (no unit test covers it).
- Without MSAA the soft edge turns into a hard one.
- Looking straight into the intake, the lens opens nothing: there is no near wall between the eye and the fan.

## How we would revisit it
If a target laptop drops below 60 fps only while the lens is open, first remove the noise, then lower MSAA to 2. If three.js moves its materials to node shaders for WebGL as well, rewrite the injection as a node.
