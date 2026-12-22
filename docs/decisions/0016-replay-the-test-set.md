# ADR-0016: Replay the FD003 test set, not the training set

- **Date:** 2026-12-22
- **Status:** Accepted

## Context
The live demo shows RUL predictions for a fleet of 20 engines, and a panel will judge them. The model was trained on the 100 FD003 training engines (ADR-0002, ADR-0004). C-MAPSS gives two possible sources of engines: `train_FD003.txt` (100 engines run to failure) and `test_FD003.txt` (100 other engines whose recording stops before failure, with the true remaining life after the last cycle in `RUL_FD003.txt`). Whichever we replay, every prediction on screen is implicitly a claim about how well the model works.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Replay `test_FD003.txt` | The model has never seen these engines, so the predictions on screen are out-of-sample, the same kind of data `metrics.json` reports (test RMSE 15.63). The true RUL at any cycle is known: `RUL_FD003.txt` value + cycles still to come. Nothing on screen overstates accuracy | Trajectories stop before failure (38 to 475 cycles, true RUL after the last cycle 6 to 145), so "end of data" is not "failure". Short engines (the shortest has 38 cycles) leave less room for a staggered start |
| B. Replay `train_FD003.txt` | Full run-to-failure curves, every engine ends at RUL 0, a clean story arc | The model trained on exactly these rows. Predictions would be in-sample and look better than the model really is. A panel member who asks "did you train on this?" gets the wrong answer |
| C. Mix of both | More variety of lifetimes | Same problem as B for half the fleet, and the audience cannot tell which engine is which |
| D. Another subset (FD001, FD002, FD004) | Different fault modes and operating conditions | No model was trained for them (ADR-0002), so predictions would be meaningless |
| E. Generate synthetic engines | Complete control over the mix and the story | Not NASA data, so every claim in the dashboard would be about our own generator. Drops the "real dataset" point of ADR-0002 |

## Decision
Replay the FD003 **test** set. The fleet is 20 of its 100 engines (chosen as in ADR-0019). The service reads `test_FD003.txt` and `RUL_FD003.txt` from `data/raw/` (or `Replay:DataDirectory`). The true RUL is used for staging the fleet and for the "truth" line on charts, never as a model input.

## Why this is the best choice here
- The deliverable is a demo for a technical panel. The one question it must survive is "is this prediction honest?". Only A makes the answer a plain yes.
- The numbers a viewer sees (predicted RUL against true RUL on the charts) are produced by the same kind of evaluation as `metrics.json`, so the dashboard and the report cannot disagree.
- It costs nothing extra: the loader and `RUL_FD003.txt` support (`CmapssLoader.LoadTrueRul`) already existed from step 2.

## Trade-offs we accept
- Engines are "Serviced" when their recorded data ends, not when they fail. For an engine that stops at true RUL 100 this is a long way before failure. The UI should say "end of recorded data" (or similar), not imply a failure happened.
- The test set is shorter than the training set (16,596 rows against 24,720: `metrics.json`), so a full pass through one engine takes fewer ticks and the demo loops sooner.
- The replay needs the git-ignored `data/raw/` folder (ADR-0002). The app refuses to start without it and says where to put the files. CI runs the integration tests on a synthetic C-MAPSS-format fleet instead.

## How we would revisit it
If the panel wants to see an engine run all the way to failure, add a "show a full life" mode that replays one training engine, labelled "in-sample, the model trained on this". Do not change the default.
