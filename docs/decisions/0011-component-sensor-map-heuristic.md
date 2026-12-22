# ADR-0011: Component-to-sensor map: an indicative heuristic in components.json

- **Date:** 2026-12-22
- **Status:** Superseded by ADR-0015 (in part: the "mark Combustor and Nozzle as derived" revisit is done, for all five non-degradable parts. The map and the weights stand)

## Context
The 3D twin colours seven engine parts by health: Fan, LPC, HPC, Combustor, HPT, LPT and Nozzle/Bypass. The troubleshooting trees (step 5) start from a component too. C-MAPSS gives 21 sensor channels per cycle. Table 2 of Saxena et al. (PHM08, cited in ADR-0002) gives each one's symbol and description, e.g. "T30, total temperature at HPC outlet". It says **where in the gas path** each sensor sits. It does **not** say which part's wear moves which sensor, and FD003 does not label which of its two fault modes (HPC or fan) each engine has.

Two more facts from the same paper:
- **Only five modules can be degraded.** Table 1 lists flow and efficiency modifiers for Fan, LPC, HPC, HPT and LPT only. The Combustor and the Nozzle/Bypass have no degradation input in the simulation.
- **Five sensors are constant** in FD003 (s1, s5, s16, s18, s19), so the feature spec drops them (`feature_spec.json`).

The question is therefore not "what is the true mapping". There isn't one in the data. It is "what approximation can we defend and label honestly".

## Options considered
| Option | For | Against |
|---|---|---|
| A. Gas-path location heuristic: weighted links (1.0 primary, 0.5 secondary), each with a one-line rationale, in `server/src/EngineTwin.Api/Data/components.json`; validated by `ComponentMap.Create` | Every link can be explained from Table 2. Editable without a recompile. The panel can read the file. Validation stops it drifting from the model's sensor set | It is a heuristic. Combustor and Nozzle can only reflect knock-on drift from neighbouring sensors (measured below) |
| B. The same mapping hard-coded in C# | No loader, no JSON | A change needs a rebuild. The mapping is hidden in code, and that hides that it is a judgement call |
| C. Learn the mapping from data: correlate sensor drift with fault mode | Data-driven | FD003 does not label fault modes per engine, so there is nothing to learn against. Combustor and Nozzle have no fault mode at all |
| D. Physics-based gas-path analysis: influence coefficients from a thermodynamic engine model | The principled method for real engines | Needs a performance model of the engine. C-MAPSS ships data, not its model. Weeks of work, not part of a day |
| E. Engine-level health only: colour the whole engine | Fully honest | Loses the twin's main interaction, and gives guided troubleshooting (a JD ask) no starting component |
| F. One component per sensor, no weights | Simplest | Some sensors genuinely sit between parts: Nf is the fan's speed but the LPT drives that shaft. A forced single choice is less defensible than a weighted secondary link |

## Decision
**Option A.** `components.json` holds two things:
- the full 21-sensor catalogue from Table 2, plus a `resolution` for each mapped sensor (used by ADR-0012);
- the 7 components, each with weighted links and a rationale per link.

The links:

| Component | Primary (1.0) | Secondary (0.5) |
|---|---|---|
| Fan | s8 Nf, s13 NRf | s15 BPR, s6 P15 |
| LPC | s2 T24 | s8 Nf |
| HPC | s3 T30, s7 P30, s11 Ps30, s14 NRc | s9 Nc, s17 htBleed |
| Combustor | s12 phi | s7 P30, s11 Ps30 |
| HPT | s9 Nc, s20 W31 | s14 NRc |
| LPT | s4 T50, s21 W32 | s8 Nf |
| Nozzle/Bypass | s10 epr, s15 BPR, s6 P15 | s4 T50 |

**Primary component of a sensor.** This is the component an anomaly on that sensor is reported against. It is the link with the highest weight; ties go to the earlier component in gas-path order.

**Validation.** `ComponentMap.Create` checks each rule below and names the broken one:
- The disclaimer must contain "indicative".
- Every kept sensor is linked at least once and has a resolution > 0.
- No dropped or unknown sensor is linked.
- All seven components appear exactly once.
- Weights are in (0, 1], and every link has a rationale.

The API loads the file at startup, so a bad file stops the app.

**Labelling.** The UI must show `disclaimer` wherever component health appears: "Indicative only: component health is inferred from where each sensor sits in the gas path. It is a heuristic, not a physical model of the engine."

## Why this is the best choice here
- **Explainable and defensible.** Every link traces to one row of Table 2 and one sentence of rationale. A panel member can disagree with a link, and the disagreement is visible in a data file rather than hidden in code.
- **The only option that works with this data.** C and D need labels or a physical model that the dataset does not provide.
- **Matches what was measured.** With this map, the worst component at each **train** engine's last cycle is Fan for 53 engines and HPC for 24 (`docs/performance.md`). FD003's two fault modes are fan and HPC, so the map largely points at the right parts for run-to-failure engines.
- **Validated against the spec.** If a retrain changes the kept sensors, startup fails instead of silently mis-colouring the twin.

## Trade-offs we accept
- **Combustor drift is a knock-on effect, and it often scores worst.** On the **test** set the Combustor is the worst component at the last cycle for **47 of 100 engines**, and for 18 of 100 on train (`docs/performance.md`), though C-MAPSS cannot degrade it. Its sensors are phi (fuel flow over Ps30) and the HPC-exit pressures, and they move strongly when the HPC degrades. On the twin, a red combustor therefore usually means "the HPC-exit and fuel-flow sensors have drifted", not "the combustor is worn". The same holds more mildly for Nozzle/Bypass. Its median score stays at 57.6–65.8 even in the last 10 cycles.
- Weights of 1.0 and 0.5 are a two-level judgement. They were not fitted.
- s6, s10 and s17 are coarsely quantised (ADR-0012), so the components that lean on them (Nozzle/Bypass especially) are less sensitive.

## How we would revisit it
- **If the owner or the panel find a red combustor misleading,** do one of two things. Mark Combustor and Nozzle as "derived: not a degradable module in the source data", or leave them out of the worst-component ranking. That is a UI/ranking change; the map itself would not change.
- If a dataset with per-module degradation labels is used, learn or check the weights against those labels (option C).
- If a thermodynamic engine model becomes available, replace the heuristic with gas-path analysis (option D).
