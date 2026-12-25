<div align="center">

<img src="docs/img/hero.png" alt="The 3D twin page for a Critical engine: an X-ray lens over the high-pressure compressor (HPC), which glows red inside the casing" width="100%">

<br>
<br>

# Engine Digital Twin

**Live health monitoring, remaining-life prediction and maintenance planning for a fleet of turbofan engines,<br>with a 3D twin you can look inside.**

<br>

[![Live demo](https://img.shields.io/badge/Live_demo-engine--digital--twin.vercel.app-0EA5E9?style=for-the-badge&logo=vercel&logoColor=white)](https://engine-digital-twin.vercel.app)
&nbsp;
[![CI](https://img.shields.io/github/actions/workflow/status/RachitMittal-20/engine-digital-twin/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI)](https://github.com/RachitMittal-20/engine-digital-twin/actions/workflows/ci.yml)

![C#](https://img.shields.io/badge/C%23-239120?style=flat-square&logo=csharp&logoColor=white)
![.NET 10](https://img.shields.io/badge/.NET_10-512BD4?style=flat-square&logo=dotnet&logoColor=white)
![ASP.NET Core](https://img.shields.io/badge/ASP.NET_Core-512BD4?style=flat-square&logo=dotnet&logoColor=white)
![SignalR](https://img.shields.io/badge/SignalR-512BD4?style=flat-square&logo=dotnet&logoColor=white)
![ONNX Runtime](https://img.shields.io/badge/ONNX_Runtime-005CED?style=flat-square&logo=onnx&logoColor=white)
![Python](https://img.shields.io/badge/Python_3.11-3776AB?style=flat-square&logo=python&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-F7931E?style=flat-square&logo=scikitlearn&logoColor=white)
<br>
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React 19](https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![three.js](https://img.shields.io/badge/three.js-000000?style=flat-square&logo=threedotjs&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white)
![Render](https://img.shields.io/badge/Render-46E3B7?style=flat-square&logo=render&logoColor=black)

<br>

Built by **[Rachit Mittal](https://github.com/RachitMittal-20)** &nbsp;·&nbsp; [LinkedIn](https://www.linkedin.com/in/rachit-mittal-354767298/)

<br>

[What makes it different](#what-makes-it-different) &nbsp;·&nbsp;
[Features](#features) &nbsp;·&nbsp;
[How it works](#how-it-works) &nbsp;·&nbsp;
[Results](#model-results) &nbsp;·&nbsp;
[Run it](#run-it-locally) &nbsp;·&nbsp;
[Roadmap](#roadmap)

</div>

<br>

---

<br>

## Overview

Engine Digital Twin replays NASA's **simulated** C-MAPSS sensor data as a live feed for a fleet of 20 turbofan engines.

A model trained in Python and run inside a C# service predicts each engine's remaining useful life. The service ranks the engines for maintenance, guides a technician through troubleshooting, and pushes everything to a live dashboard and an interactive 3D engine whose parts glow by their health.

<br>

<table>
  <tr>
    <td width="50%"><img src="docs/img/twin.gif" alt="The 3D twin: an X-ray lens sweeps along the closed casing, from the fan past the HPC to the turbines"></td>
    <td width="50%"><img src="docs/img/dashboard.png" alt="The fleet overview dashboard"></td>
  </tr>
  <tr>
    <td align="center"><sub>The X-ray lens reveals the failing stage inside the casing</sub></td>
    <td align="center"><sub>The fleet overview, updating live</sub></td>
  </tr>
</table>

<br>

> **Try it:** <https://engine-digital-twin.vercel.app>
>
> The simulation server is on a free plan that sleeps after 15 minutes without visitors. The first visit then shows a short "Starting the simulation server…" screen while it wakes up (about 15 seconds when measured).

<br>

---

<br>

## What makes it different

Many dashboard demos draw their charts from static or random data. This one runs a real model on a live feed, connects every warning to an action, and documents why each number can be trusted.

<br>

**A real model, not mock data.**
A gradient-boosting model trained on C-MAPSS is exported to ONNX and runs inside the C# service: one batched call for all 20 engines every 750 ms, taking 0.43 ms at the median. The feature code exists in both Python and C#, and tests prove the two agree within 1e-4.

**Live, not refreshed.**
The server pushes a fresh fleet snapshot over SignalR on every tick. Charts, rankings and the 3D glow update in place, with no polling and no reloads.

**A 3D twin you can look inside.**
A turbofan built in code, with each part lit by its own health. An X-ray lens, written as a custom shader, shows the stages through the closed casing. It held 60 frames per second on a laptop.

**From warning to action.**
A sensor anomaly feeds a ranked service plan with dates and reasons. A guided troubleshooting tree answers the steps the sensor data can answer, with the evidence, and every engine has a one-page PDF report.

**Honest by design.**
Every figure in this README comes from code that ran. Heuristics are labelled as heuristics in the interface, and the model was chosen by cross-validation, not by its test score. The limitations are listed openly [below](#limitations).

**Every decision written down.**
58 short [decision records](docs/decisions/) cover each non-trivial choice, from the dataset to the lens shader: the alternatives, why one won and what it costs.

**Built to ship.**
685 automated tests (437 C#, 236 web, 12 Python) run in CI on Ubuntu and Windows. The app is deployed from a Docker image and also ships as a self-contained Windows executable.

**Accessible.**
Full keyboard use, screen-reader labels on the interactive engine parts, and every animation respects the reduced-motion setting.

<br>

---

<br>

## Features

<br>

| Area | What you get |
|---|---|
| **Health monitoring** | Live health and remaining-life figures for 20 engines, anomaly detection against each engine's own healthy baseline, and a heat map by engine part |
| **3D digital twin** | Parts glow by health; switch between X-ray, faded and cutaway casings; click a part for its sensors and their trends |
| **Maintenance planning** | A ranked service plan with dates, priorities and reasons, a 14-day timeline and CSV export |
| **Guided troubleshooting** | A decision tree for each of seven parts; steps the data can answer are answered automatically, with the evidence |
| **Reports** | A one-page PDF per engine, downloadable from the engine page or the twin ([sample](docs/img/sample-report.pdf)) |
| **Dashboards** | Overview, Fleet, Engine and Maintenance pages, all updating live |

<br>

---

<br>

## How it works

<br>

```mermaid
flowchart LR
    A["NASA C-MAPSS FD003<br/>simulated sensor data"] --> B["Python training<br/>scikit-learn → ONNX"]
    B -- "rul_model.onnx" --> C
    A -- "replayed as a live feed" --> C["C# service · ASP.NET Core<br/>features · ONNX Runtime<br/>health · anomalies · planner"]
    C -- "SignalR, every 750 ms" --> D["React dashboard"]
    C -- "SignalR" --> E["3D twin · three.js"]
    C -- "REST" --> F["PDF reports<br/>troubleshooting"]
```

<br>

1. **Train.** Python builds rolling-window features, compares four models with 5-fold cross-validation grouped by engine, and exports the winner to ONNX.
2. **Replay.** The C# service replays the test engines cycle by cycle, as if their sensors were reporting live.
3. **Predict and plan.** Each tick, it builds the same features in C#, runs the model once for the whole fleet, scores part health, flags anomalies and updates the service plan.
4. **Show.** SignalR pushes the snapshot to the browser, where the dashboard and the 3D twin update in place.

More detail: [docs/architecture.md](docs/architecture.md).

<br>

---

<br>

## Model results

The selected model predicts remaining life with an **RMSE of 15.63 cycles** on the 100 test engines, **65% lower** than a mean-value baseline and **20% lower** than a linear model.

<br>

| Model | CV RMSE | Test RMSE |
|---|---|---|
| Baseline (mean training RUL) | 40.63 | 45.07 |
| Linear (StandardScaler + Ridge) | 17.44 | 19.61 |
| **HistGradientBoosting (selected)** | **11.51** | **15.63** |
| Random forest | 12.09 | 15.59 |

<br>

<details>
<summary><b>Full results and how the model was chosen</b></summary>

<br>

_Generated from `ml/artifacts/metrics.json` (2026-12-22T09:37:57+00:00); scikit-learn 1.9.1, skl2onnx 1.21.0, onnxruntime 1.32.0._

| Model | CV RMSE (5-fold by engine, capped target) | Test RMSE (vs true RUL, uncapped) | Test PHM08 score (uncapped) | Test mean error (uncapped) | Test RMSE vs truth capped at 125 | ONNX max abs diff |
|---|---|---|---|---|---|---|
| Baseline (mean training RUL) | 40.63 ± 0.00 | 45.07 | 57949.6 | +17.82 | 43.70 | n/a (not exported) |
| Linear (StandardScaler + Ridge) | 17.44 ± 0.77 | 19.61 | 811.2 | +4.47 | 18.14 | 7.6e-06 |
| **HistGradientBoostingRegressor (selected)** | 11.51 ± 0.75 | 15.63 | 673.6 | +2.07 | 14.26 | 7.9e-06 |
| RandomForestRegressor | 12.09 ± 0.69 | 15.59 | 629.2 | +2.73 | 14.08 | 6.2e-06 |

Test set: the last cycle of each of the 100 test engines. **Test RMSE, PHM08 and mean error are scored against the true RUL in `RUL_FD003.txt`, not capped**; only the last column caps the truth at 125. 15 engines have a true RUL above the 125-cycle cap, which a capped model cannot reach. Predictions are clamped to [0, 125]. A mean error above 0 means late (the model over-estimates RUL). Lower is better in every column.

**Why this model.** It has the lowest mean CV RMSE among the models that convert to ONNX within 0.0001. The random forest has a slightly lower test RMSE (15.59), but choosing by test score would leak the test set into model selection, so the choice follows CV only. The CV gap between the top two is smaller than the fold-to-fold spread, so their ranking is not statistically firm.

<p align="center">
  <img src="docs/img/rul_pred_vs_true.png" alt="Predicted against true remaining useful life on the test engines" width="48%">
  &nbsp;
  <img src="docs/img/rul_over_cycles.png" alt="Predicted remaining useful life over the cycles of sample engines" width="48%">
</p>

The data is simulated (C-MAPSS turbofan); these numbers say nothing about real engines.

</details>

<br>

---

<br>

## Performance

<br>

| Measurement | Result |
|---|---|
| One batched model call, 20 engines (p50) | 0.43 ms of a 750 ms tick |
| 3D twin frame rate | 60 fps, no late frames (laptop on mains power) |
| Cold start on the free hosting plan | about 15 s until the API answered (one measured wake-up) |

<br>

<details>
<summary><b>Two optimisations, measured before and after</b></summary>

<br>

Two changes were kept after measuring ([ADR-0049](docs/decisions/0049-measured-optimisations.md)). Apple M1 MacBook Air, on battery; both builds measured in the same session, taking turns, 20 runs each.

| What (median) | Before | After |
|---|---|---|
| Service start to first answer on `/health` | 471 ms | 373 ms |
| Scoring the opening fleet's history at start | 90 ms | 30 ms |
| Overview: live values painted | 192 ms | 139 ms |
| Overview: live values painted, CPU slowed 4 times | 640 ms | 441 ms |
| Overview: chart painted | 207 ms | 253 ms |
| Overview: chart painted, CPU slowed 4 times | 718 ms | 749 ms |
| Publish folder, zipped | 72.1 MB | 80.4 MB |

The costs are real: charts now appear 31 to 46 ms later, and the download is 8.3 MB larger. The start times come from a self-contained macOS build standing in for the Windows executable; page times come from a local preview server.

A third change, running ONNX Runtime on a single thread, halved the container's cold start on a small CPU quota without changing any prediction ([ADR-0056](docs/decisions/0056-single-threaded-onnx-runtime.md)).

Full method and limits: [docs/performance.md](docs/performance.md).

</details>

<br>

---

<br>

## Tech stack

<br>

| Layer | Used |
|---|---|
| **Model training** | Python 3.11, scikit-learn 1.9.1, skl2onnx 1.21.0 |
| **Service** | .NET 10, ASP.NET Core minimal API, SignalR, ONNX Runtime 1.32.0, QuestPDF |
| **Web** | React 19, TypeScript (strict), Vite 8, Tailwind CSS 4, Zustand, ECharts 6 |
| **3D** | three.js 0.187 with React Three Fiber and a custom X-ray lens shader |
| **Tests and CI** | xUnit v3, Vitest, pytest, GitHub Actions on Ubuntu and Windows |
| **Hosting** | Vercel (web), Render (API, Docker), a self-contained Windows package |

<br>

---

<br>

## Run it locally

You need the **.NET 10 SDK**, **Node 24** and the C-MAPSS data, which is not in the repository. Download <https://data.nasa.gov/docs/legacy/CMAPSSData.zip> and copy `test_FD003.txt` and `RUL_FD003.txt` into `data/raw/`.

<br>

**1. Start the API** from the repository root:

```bash
dotnet run --project server/src/EngineTwin.Api      # http://localhost:5080, Swagger at /swagger
```

**2. Start the web app** in a second terminal:

```bash
cd web
npm install
npm run dev                                         # open http://localhost:5173
```

**3. Run the tests:**

```bash
dotnet test --solution server/EngineTwin.sln -c Release
cd web && npm test && npx tsc -b
```

<br>

The Windows package, cutting a release and deploying to Vercel and Render are covered in [docs/RUNNING.md](docs/RUNNING.md). To retrain the model, see [ml/README.md](ml/README.md).

<br>

---

<br>

## Project structure

```text
ml/        Python: features, training, evaluation, ONNX export
server/    C#: EngineTwin.Core (pure logic), EngineTwin.Api (service), tests
web/       React + TypeScript: dashboard and 3D twin
docs/      architecture, decision records, running guide, measurements, literature survey
```

<br>

---

<br>

## Roadmap

Ideas for where this could go next, roughly in order of value.

<br>

**Better predictions**
- Prediction intervals (quantile regression or conformal prediction), so the plan can say "between 40 and 60 cycles" instead of one number
- Sequence models (LSTM or temporal convolution) compared under the same grouped cross-validation
- All four C-MAPSS subsets, with normalisation for the six operating conditions in FD002 and FD004

**Closer to a real deployment**
- Ingest live telemetry over MQTT or OPC UA instead of replaying a file
- Store history in a time-series database, so state survives restarts
- Sign-in with roles, and replay controls limited to an operator
- Alerts to email or chat when an engine turns Critical

**Operations and trust**
- Model monitoring: drift in the input sensors and in prediction error over time
- A sensor-to-part mapping reviewed by a domain expert, replacing today's labelled heuristic
- Troubleshooting trees written with maintenance engineers

**Platform**
- Test the 3D twin on Windows graphics hardware and tune it for lower-end GPUs
- A touch-first layout of the twin for tablets on the shop floor

<br>

---

<br>

## Limitations

- **The data is simulated.** C-MAPSS FD003 is a simulated turbofan with one operating condition and two fault modes. It is not diesel, marine or real fleet data, and nothing here says how the model would do on a real engine.
- **The link between sensors and engine parts is a heuristic.** Part health and the 3D glow are indicative, not a physical model ([ADR-0011](docs/decisions/0011-component-sensor-map-heuristic.md)).
- **The troubleshooting steps are illustrative.** They are not an engine maker's procedure, and no domain expert has reviewed them.
- **The prediction is a single number with no interval.** With the 30-cycle safety margin, 6 of the 100 test engines would still be serviced after they fail if the plan were followed exactly.
- **The demo is staged.** True remaining life from the dataset is used to choose where engines start, so that all three health states are visible. The model never sees it.
- **The calendar is assumed.** C-MAPSS counts cycles only; dates assume 6 cycles a day.
- **It is a single-user demo.** State is held in memory and there is no sign-in. Replay speed can be set through the API, and on a hosted copy anyone can set it, for every visitor at once.
- **Windows is only smoke-tested.** A release workflow run on `windows-latest` started the executable and checked `/health`, the fleet API, the web pages and a PDF report, and ran the real-data tests. It draws no page, so the 3D twin has not been tested on Windows graphics hardware. All timings and frame rates come from one Apple M1.
- **The 3D model is not a real engine.** It is a stylised turbofan built in code.

<br>

---

<br>

## Documentation

| Document | What it covers |
|---|---|
| [Architecture](docs/architecture.md) | How the pieces connect |
| [Decision records](docs/decisions/README.md) | 58 records, one per non-trivial choice |
| [Running guide](docs/RUNNING.md) | Windows package, releases, deployment |
| [Measurements](docs/performance.md) | Every number in this README, with its method |
| [Literature survey](docs/literature.md) | Remaining-useful-life prediction for turbofan engines |
| [Design system](docs/design-system.md) | Colours, type, glass surfaces and motion |

<br>

---

<br>

## Data and attribution

The data is NASA's C-MAPSS turbofan engine degradation simulation data set:

> A. Saxena, K. Goebel, D. Simon, and N. Eklund, "Damage Propagation Modeling for Aircraft Engine Run-to-Failure Simulation", Proceedings of the 1st International Conference on Prognostics and Health Management (PHM08), Denver CO, Oct 2008. <https://doi.org/10.1109/PHM.2008.4711414>

Source: <https://data.nasa.gov/docs/legacy/CMAPSSData.zip>. NASA's data portal lists it as ["License not specified"](https://data.nasa.gov/dataset/cmapss-jet-engine-simulated-data). The repository does not contain the data. The Windows zip carries two of its files unchanged, with this citation ([ADR-0051](docs/decisions/0051-windows-package-and-release.md)), and the Docker build downloads the same two from NASA ([ADR-0055](docs/decisions/0055-deploy-web-on-vercel-api-on-render.md)). NASA does not endorse this project.

This project is not a product of, or connected with, any engine maker.

<br>

---

<br>

<div align="center">

**Engine Digital Twin** &nbsp;·&nbsp; built by [Rachit Mittal](https://github.com/RachitMittal-20)

</div>
