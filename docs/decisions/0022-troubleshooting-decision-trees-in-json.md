# ADR-0022: Troubleshooting trees as a JSON data file with a generic walker and a fixed rule vocabulary

- **Date:** 2026-12-22
- **Status:** Accepted

## Context
The JD asks for guided troubleshooting. The twin colours seven components by health (ADR-0011), so each component needs a short, ordered set of checks that ends in a recommended action. Two constraints shape it:
- Many checks can be answered from data the service already has ("is T30 above its baseline?"). The technician should only see what the data cannot answer (a borescope look).
- The content is generic and illustrative, not an OEM procedure (project rule: label heuristics). A reviewer, a domain expert or the owner should be able to read and change the steps without reading C#.

C-MAPSS FD003 does not label which fault mode (HPC or fan) each engine has (ADR-0011), and there are no repair records, so there is nothing to learn a diagnosis from.

## Options considered
| Option | For | Against |
|---|---|---|
| A. One JSON file of trees (`Data/troubleshooting.json`) read by a generic `TroubleshootingEngine` in Core, with a small fixed vocabulary of "auto" rules and a validator | The steps are data: readable, editable and diffable without a rebuild. The same pattern as `components.json` (ADR-0011). One walker is tested once and covers all seven trees. A validator catches a bad file at start-up. The file can state, at the top, that it is illustrative | A new kind of check needs a code change (the rule vocabulary is closed). The JSON has to be validated, which is code |
| B. Hard-coded C# `if` chains per component | Fast to write for one component. Compiler-checked | Seven hand-written walkers that drift apart. A wording change needs a rebuild. The domain content is buried in code, which hides that it is a judgement call. Harder to test as a whole |
| C. A rules-engine library or an expression language in the JSON (for example `"expr": "T30.z > 2 && P30.z < -2"`) | Very flexible | An expression parser or evaluator is a dependency or a security surface for six rule shapes. Errors show up at run time, not at load time. Overkill for a closed set of checks |
| D. A trained fault classifier | Looks "AI" | No labels: FD003 has no per-engine fault mode and no maintenance records. It would be a model nobody can validate, and a technician cannot ask it "why" |
| E. A static checklist (PDF or page) with no automation | Simplest | Every question is asked of the technician, even those the data already answers. That drops the main feature |

## Decision
Option A.
- **Format.** `troubleshooting.json` has a `disclaimer` (must say "illustrative", checked at load) and one tree per component. A **decision node** has `check`, `why`, `expected` (what is typically seen if this part is the problem), `yes` and `no`, and optionally `auto`. A **leaf** has `action` and `urgency` (`Monitor`, `Inspect`, `Service`). 59 nodes: 31 decision nodes (24 with an auto rule, 7 for the technician only, typically a look at hardware) and 28 leaves.
- **Auto rules.** Six kinds, written as data: `SensorAbove`, `SensorBelow`, `SensorShifted` (smoothed z-score against the engine's own baseline, ADR-0012, with a `threshold` in standard deviations), `AnomalyActive` (the anomaly detector), `ComponentNotHealthy` (the indicative component health, ADR-0013) and `RulBelow`. Every result carries a sentence of evidence ("T30 (s3) reads +2.3 std from its own baseline (yes needs at least +2.0)"), so a data answer can be checked by the technician.
- **Validation** (`TroubleshootingEngine.Create`, at start-up): the disclaimer says "illustrative"; exactly one tree per `EngineComponent`; unique ids; start exists; `yes` and `no` exist and never point at the node itself; no loop; every node reachable; a leaf has an action and an urgency and nothing else; a decision node has check, why, expected and both branches; auto rules name a sensor in the component map and have a threshold above 0. A broken file stops the app with a message naming the tree and node.
- **Sessions.** `GET /api/troubleshoot/{engineId}/{component}` freezes the engine's latest facts (z-scores, active anomalies, component statuses, RUL), auto-answers from the root, and stops at the first step that needs a person. `POST /api/troubleshoot/{sessionId}/answer` takes `"yes"` or `"no"` (and optionally the `nodeId` being answered, so a stale or double submit gets a 409), and the walk continues through any steps the frozen facts can answer, until a leaf. Sessions live in an in-memory store: 2-hour idle lifetime, at most 500, random GUID ids. Facts are frozen so the answers do not change while the technician works; the response says which cycle they describe (`asOfCycle`).
- **A GET that creates a session.** The brief specifies it, and the only state it changes is the session store. It is not cached by default; the endpoint is documented as starting a session.

## Why this is the best choice here
- It is the same pattern the repository already uses for the component map, so the owner can explain one idea twice. The JD lists "equipment health monitoring and guided troubleshooting"; trees that are data are the easiest way to show the second without pretending to have OEM knowledge.
- The "only ask what the data cannot answer" feature rests on a closed rule vocabulary that reuses what step 3 already computes (z-scores, anomalies, component status). No new signal processing was needed.
- In one live run on the real replay (the sample report's engine, cycle 165, Critical), the HPC session had 3 of its 4 steps answered from data (T30 +2.3 std, P30 -3.9, Ps30 +4.0) and stopped at "does a borescope inspection show blade tip erosion...?". Across the shipped trees, 24 of 31 decision nodes can be answered by data and 7 are for a person.

## Trade-offs we accept
- **Illustrative, not an OEM procedure.** The steps are written from general knowledge of how gas-turbine faults tend to show in temperatures, pressures and speeds, for a simulated turbofan. They have not been reviewed by a domain expert and must not be used on a real engine. Every session response carries the disclaimer, and the file says so at the top.
- **The thresholds are not tuned.** Every sensor rule uses 2.0 standard deviations of the engine's own baseline. That value is a round number chosen to be clearly outside noise, not a result of a calibration against fault labels (there are none). The direction of a drift ("above", "below") is the author's expectation, not something measured per fault.
- **Derived components stay "pointers".** The combustor, HPT, LPT and nozzle have no fault mode in FD003 (ADR-0015). Their trees start from "does the indicative health read Watch or Critical?" and say so in the `why`. A diagnosis there is a suggestion to look, not a finding.
- **Frozen facts can go stale.** A session that is open for an hour describes the engine as it was when the session started.
- **Sessions are lost on restart** and are not shared between servers. That is fine for a single-process demo.
- **No persistence of outcomes.** A completed session is not written anywhere; the report (ADR-0023) does not include it yet.
- **One tree can have two branches to the same node** (the fan tree's bypass-ratio step is supporting evidence, not a fork). The validator allows it on purpose.

## How we would revisit it
If a domain expert reviews the file, only the JSON changes. If the panel wants outcomes logged or shared between technicians, add a session table behind the same store interface. If a new kind of check is needed (a trend over time, say), add a rule kind to `AutoRuleKind` and `Evaluate`, and a validator case with it. If real fault labels become available, calibrate the thresholds against them and replace the 2.0 with measured values.
