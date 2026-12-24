# ADR-0002: Use NASA C-MAPSS FD003 as the primary dataset

- **Date:** 2026-12-22
- **Status:** Accepted

## Context
The model needs run-to-failure sensor data for a fleet of engines, with known RUL for the test set. The 3D twin should show different parts degrading, and feature engineering must fit a four-day build. The data has to be public and citable.

C-MAPSS is a **simulated turbofan** (aircraft gas-turbine) dataset. It is not diesel, marine or real fleet data. The project must describe it that way everywhere.

## Options considered
| Option | For | Against |
|---|---|---|
| FD003 (100 train / 100 test engines, one operating condition, two fault modes: HPC degradation and fan degradation) | Two fault modes let two different engine parts visibly degrade on the twin; one operating condition keeps features simple | Smaller fleet than FD002/FD004 |
| FD001 (one condition, one fault mode: HPC degradation) | Simplest | Only one fault mode, so the twin is less interesting |
| FD002 / FD004 (six operating conditions) | Larger fleets, harder benchmark | Need per-condition normalisation; too much for the time box |
| Microsoft Azure predictive-maintenance dataset | Realistic tabular machine data | No clear engine anatomy to drive a 3D twin |

## Decision
Use FD003 as the primary dataset. Keep FD001 for an optional benchmark comparison.

## Why this is the best choice here
Two fault modes give the twin a reason to colour at least two parts differently, which a single-fault set cannot. One operating condition avoids the condition-normalisation work that FD002/FD004 need, which we cannot afford in four days. The Azure dataset has no engine structure to map onto 3D parts.

## Trade-offs we accept
- Only 100 training engines, so the model may overfit and error estimates are noisy.
- Mapping sensors to engine parts is a heuristic, so the UI marks it as "indicative".
- A single operating condition means results do not carry over to the harder subsets.
- The data is simulated, so we make no claims about real-world accuracy.

## How we would revisit it
If FD003 finishes early, add FD001 as a benchmark. If time remains after the core is done, FD004 could test condition normalisation, but it is out of scope now.

## Licence note (added 2026-12-25, step 11)
NASA's data portal lists this data set as **"License not specified"** (https://data.nasa.gov/dataset/cmapss-jet-engine-simulated-data). That does not state that it may be redistributed. The repository still does not contain the data. The Windows release zip does contain `test_FD003.txt` and `RUL_FD003.txt`, unchanged, with the citation and this status in `ATTRIBUTION.txt`; that is a risk accepted in ADR-0051, which also says how to undo it.

## Source and citation
- Data: https://data.nasa.gov/docs/legacy/CMAPSSData.zip (raw files are git-ignored, see `data/raw/`).
- Citation, as given in `data/raw/readme.txt`: A. Saxena, K. Goebel, D. Simon, and N. Eklund, "Damage Propagation Modeling for Aircraft Engine Run-to-Failure Simulation", Proceedings of the 1st International Conference on Prognostics and Health Management (PHM08), Denver CO, Oct 2008. A copy of the paper is in `data/raw/`.
- Verified links (checked 2026-12-22): IEEE Xplore https://ieeexplore.ieee.org/abstract/document/4711414 · NASA Technical Reports Server https://ntrs.nasa.gov/citations/20090029214
