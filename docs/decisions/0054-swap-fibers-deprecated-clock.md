# ADR-0054: Swap React Three Fiber's deprecated THREE.Clock for one built on THREE.Timer, at build time

- **Date:** 2026-12-25
- **Status:** Accepted

## Context
Opening `/twin` printed "Clock: This module has been deprecated. Please use THREE.Timer instead." in the browser console. Our code never creates a `Clock`. React Three Fiber does, once per canvas, to time each frame. ADR-0043 accepted the warning as something we could not fix from here. The owner asked for the deprecated class to be replaced before the audit was committed. Fiber 9.8.2 is the newest stable release (npm, 2026-12-25), and it still has the line.

## Options considered
| Option | For | Against |
|---|---|---|
| A. A small Vite plugin that replaces the one constructor in fiber with `FrameClock`, our class on `THREE.Timer` | The deprecated class is not used; no new dependency; the build stops if fiber changes the line | We alter a package's code at build time; needs a second hook for the dev server |
| B. `patch-package` with a patch file | A well-known tool; the change is visible as a diff | A new dependency and an install script; the patch is tied to one exact version and to generated file names |
| C. Fiber 10 beta | May make the swap unnecessary (not checked) | A pre-release major version under the page the demo depends on |
| D. Hide the message with three.js's console hook | One line | Hides the warning and still uses the deprecated class |
| E. Go back to a three.js release before r183 | No warning | Gives up the version chosen in ADR-0043 to silence one message |

## Decision
Option A. `fiberFrameClock()` in `web/vite.config.ts` rewrites `new THREE.Clock()` in `@react-three/fiber` to `new FrameClock()`, in the production build and in the packages the dev server prepares. `web/src/twin/frameClock.ts` holds the class.

## Why this is the best choice here
- Every `useFrame` on the twin takes its time step from this clock (rotors, camera, lens), so the replacement has to behave the same. `frameClock.test.ts` runs it and the original through start, frames, stop and restart and compares every reading.
- It touches one line of one package and adds nothing to install, in CI or on the owner's machine.

## Trade-offs we accept
- `three.js` still ships `Clock` inside our bundle, unused, because fiber registers the whole library (ADR-0043).
- A fiber update that rewrites the line stops the production build with a message naming this record. That is intended.
- Someone reading fiber's source will not see the swap. The comment in `vite.config.ts` and this record are where it is written down.

## How we would revisit it
When a stable fiber release stops using `THREE.Clock`, the build reports it. Delete the plugin, `frameClock.ts` and its test.
