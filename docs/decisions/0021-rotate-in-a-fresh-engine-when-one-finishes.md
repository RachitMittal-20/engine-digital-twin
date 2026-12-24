# ADR-0021: Rotate in a fresh test engine when one finishes; aim for the emptiest rung of the opening ladder

- **Date:** 2026-12-22
- **Status:** Superseded by ADR-0039 (only the 404 and the discarded history of an engine that left)

## Context
ADR-0017 said that an engine past the last cycle of its test trajectory becomes `Serviced` for 8 ticks and then restarts from cycle 25. ADR-0019 already named the cost: a restarted engine starts again in early life, which is Healthy, so a demo left running turns into a calm fleet (in one run at speed 20, tick 718 showed 13 Healthy / 2 Watch / 3 Critical / 2 Serviced). The brief now asks for the opposite: the Healthy/Watch/Critical mix should stay stable over a long demo, so the fleet is replaced by *different* FD003 test engines that are not in the fleet, staged by the same rules as the opening fleet (target true RUL 10 to 130, 15-cycle minimum runway), and a "Serviced" event stays visible in the snapshot. The data has 100 test engines and the fleet uses 20, so 80 are free (78 are long enough to stage).

## Options considered
| Option | For | Against |
|---|---|---|
| A. Keep restart-at-25 (ADR-0017) | Already built, no new state | The mix collapses to Healthy, which is the problem |
| B. Swap in a different engine; the new engine inherits the old slot's target RUL | The simplest reading of "same rules" | Measured: it drifts to Critical. Engines only move down in RUL, so a slot that re-enters at its old (often low) target never recovers. At tick 500 the fleet had 2 Healthy / 5 Watch / 13 Critical, at tick 1000 5 / 2 / 13 (opening: 9 / 5 / 6) |
| C. Swap in a different engine; stage it for the rung of the opening ladder (20 rungs, 10 to 130) that the *other* engines cover worst, and lift rungs that no reserve engine can reach up to the lowest start the reserve allows | Keeps the spread of true RULs, and so the mix, near the opening one. Deterministic, one sentence to explain, uses the same `FleetSelector.Stage` as the opening fleet | Uses ground-truth RUL to choose entries (as ADR-0019 already does). More moving parts than B |
| C0. As C, without lifting unreachable rungs | Smaller | Measured: the rungs below about 21 can never be filled (the 15-cycle runway puts a floor under every start), so they always look like the biggest gap, and almost every replacement is a near-failure engine: Critical averaged 9.89 and Watch 3.74 over 500 ticks |
| D. Random replacement engine and random start (seeded) | No ground truth | The mix would be luck, the argument ADR-0019 rejected for the opening fleet |
| E. Replay the same 20 engines again with the same staging (restart at the staged cycle) | No new data | The same engines in the same states every cycle, which looks scripted. Also needs a rewind of the engine's anomaly and baseline state |

## Decision
Option C. In `EngineTwin.Core`:
- `FleetSelector.Stage(pool, target, options)` is the one staging rule (closest achievable true RUL, ties to the lower id, same `MinStartCycle` and `MinRunwayCycles`). The opening fleet and every replacement use it.
- `FleetSelector.NextTarget(occupiedTrueRuls, pool, options)` picks the ladder rung with the largest distance to the other engines' true RULs, after lifting rungs below the pool's lowest reachable start (end-of-data RUL plus runway).
- `FleetSimulator` takes a `reserve` (every test engine that is not in the fleet and long enough to stage). When a running engine is past its last cycle, the replacement takes its slot **on that tick**, with its own baseline, fresh anomaly state and lifecycle 1. The engine that finished goes back into the reserve, but is not eligible again until `Fleet:ReplacementCooldown` (default 20) other swaps have happened, so two engines cannot swap places forever.
- The swap is reported as a `ServiceEvent`, carried in `TickResult.Events`, mapped to `events: [{type:"Serviced", engineId, cycle, replacedBy, replacementCycle}]` in the snapshot. It is in that tick's snapshot only (like `newAnomalies`), so a dashboard shows it as a toast or a log line.
- If there is no reserve, or the cooldown leaves nobody to pick, the step 4 behaviour remains as the fallback: `Serviced` for `ServicedPauseTicks`, then restart at `RestartCycle`.
- `FleetState` drops the history of an engine that left the fleet. `GET /api/engines/{id}` for an engine that has been swapped out answers 404, like any unknown id.

## Why this is the best choice here
Measured on the real FD003 test set and the shipped model by `RealFleetTests.After_500_ticks_the_status_mix_is_in_the_same_range_as_at_tick_0`, which prints these figures (recorded in `docs/performance.md`):

| Status | Tick 0 | Tick 500 | Min / max over ticks 0 to 500 | Mean |
|---|---|---|---|---|
| Healthy | 9 | 7 | 4 / 12 | 7.61 |
| Watch | 5 | 4 | 0 / 8 | 4.45 |
| Critical | 6 | 9 | 5 / 11 | 7.94 |

276 engines were swapped in 500 ticks, and 78 engines remained in the reserve. Compare C0, where Critical averaged 9.89 and Watch 3.74 (range 6 to 15 and 0 to 9). The lifting rule is what moved Critical back towards its opening count.

"Within the same range" is made concrete in the test: at tick 500 each count is within 4 of its tick-0 count, at every tick from 0 to 500 within 5, nobody is waiting in a Serviced pause, and the fleet keeps its 20 engines. Those bounds were set after looking at the measurement, so they describe what the design achieves; they are not a prediction for another dataset.

## Trade-offs we accept
- **The mix is steadier, not constant.** It wanders by a few engines. Watch is the narrowest band (predicted RUL 50 to 87.5): its count was below 3 on 43 of the 501 ticks and 0 on some. The opening screen still has at least 3 of each, but a long demo can show a tick with no amber engine.
- **Critical runs a little higher than at tick 0** (mean 7.94 against 6). Engines that finish tend to finish at low RUL, and no engine can be staged below true RUL 21.
- **Ground truth steers the scenario**, as in ADR-0019. The UI must keep calling it a staged scenario. The model never sees the true RUL.
- **Engine ids come and go.** A client that remembers an id will get a 404 once that engine is swapped out; a client should follow the `events` list or re-read `/api/fleet`. The history of a retired engine is discarded, and if the engine rotates back in later it starts a fresh one.
- **Events are not stored.** An event exists in the snapshot of its own tick. A client that was disconnected then misses it; it can still see the fleet change. A persistent event log would be a separate decision.
- **The 500-tick check runs only where `data/raw/` exists**, so it is skipped in CI. The synthetic tests (`FleetRotationTests`, the hub test) run everywhere and cover the mechanics, not the mix.
- **The reserve can run dry** if `ReplacementCooldown` is set higher than the reserve (the fallback then restarts engines). Not validated at start-up because the reserve size depends on the data.

## How we would revisit it
If the panel wants a fleet that visibly wears out and is serviced, with a service history per engine, replace the swap by "service resets the engine to a healthy state" and a persistent event log. If the health bands (ADR-0013) move, re-run the measurement: the ladder and the bounds were chosen against the 70 and 40 bands. If the Watch band keeps emptying, weight the gap by status band instead of by RUL distance.
