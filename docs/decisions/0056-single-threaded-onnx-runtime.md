# ADR-0056: Run ONNX Runtime on one thread, without spinning

- **Date:** 2026-12-25
- **Status:** Accepted

## Context
The API will run on a plan with 0.1 CPU (ADR-0055). In a container limited to that, the replay ran at about half speed: 0.1 CPU allows 75 ms of processor time per 750 ms tick, and a tick used 107 to 172 ms. The model call itself takes about half a millisecond. By default ONNX Runtime starts one worker thread per core it can see, whatever the container's limit, and idle workers spin for a while in case more work arrives. The limit counts that spinning as use.

## Options considered
| Option | For | Against |
|---|---|---|
| A. One intra-op and one inter-op thread, spinning off, for every build | Nothing left that can spin; the same behaviour on every computer; no setting to forget | A much larger model or batch could not use more cores |
| B. Keep the worker threads, only turn spinning off | Large batches still run in parallel | Workers still have to be woken and scheduled inside a 0.1 CPU limit, for a call of half a millisecond |
| C. Make the thread count a setting, limited only on Render | The desktop build keeps the default | A second configuration to test, for a gain that was not there when measured |
| D. Slower ticks on Render | No code change | Hides the waste, and the hosted demo would run slower than the others |

## Decision
Option A, in `OnnxRulPredictor`: `IntraOpNumThreads = 1`, `InterOpNumThreads = 1`, and `session.intra_op.allow_spinning` and `session.inter_op.allow_spinning` set to `"0"`. With one thread there are no workers, so the two spinning entries change nothing today. They are there so that raising a thread count later does not bring the spinning back.

## Why this is the best choice here
Old and new builds at `--cpus=0.1 --memory=512m`, linux-arm64 without emulation, side by side on the M1 Mac ([all figures](../performance.md#onnx-runtime-on-one-thread-adr-0056-2026-12-25)):

| | Before | After |
|---|---|---|
| Container start to first 200 on `/health`, 3 runs | 22.9, 22.2, 23.0 s | 11.7, 12.5, 14.5 s |
| Replay tick, about 45 s after start (target 750 ms) | 1,327 ms | 800 ms |
| CPU per tick, same moment | 107 ms | 22 ms |

- **Predictions do not change.** Default and new options gave the same bits for 1, 20, 50 and 3,278 rows (Python, ONNX Runtime 1.32.0, the version the API uses), and the C# parity tests pass.
- **Nothing is lost without a limit.** Scoring the 3,278 opening rows took 36 to 44 ms against 38 to 57 ms before.

## Trade-offs we accept
- A model many times larger, or a fleet of thousands, would be scored on one core.
- The start is still limited by the 0.1 CPU. Render's processor is not the Mac's, so its real figures have to be measured there.

## How we would revisit it
If the model call takes more than a few milliseconds per tick (`GET /api/model` shows p50 and p95), measure more threads again, with spinning still off.
