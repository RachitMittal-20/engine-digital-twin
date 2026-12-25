# Engine Digital Twin

![The 3D twin page for a Critical engine: an X-ray lens over the high-pressure compressor (HPC), which glows red inside the casing](docs/img/hero.png)

A health-monitoring demo for a fleet of turbofan engines. It replays NASA's **simulated** C-MAPSS sensor data as a live feed, predicts each engine's remaining useful life with a model trained in Python and run by a C# service, ranks the engines for maintenance, guides a technician through troubleshooting, and shows it all on a live dashboard with an interactive 3D engine whose parts glow by their health.

| | |
|---|---|
| ![The 3D twin: an X-ray lens sweeps along the closed casing, from the fan past the HPC to the turbines](docs/img/twin.gif) | ![The fleet overview dashboard](docs/img/dashboard.png) |

## Live demo

**<https://engine-digital-twin.vercel.app>** (web on Vercel; API on Render at <https://engine-digital-twin.onrender.com>, which also serves the whole app on its own)

The simulation server is on a free plan that sleeps after 15 minutes without visitors. The first page load then shows a "Starting the simulation server…" screen for up to a minute. How it is deployed: [docs/RUNNING.md](docs/RUNNING.md#deploy).

## What it does

| What the role asks for | What shows it here |
|---|---|
| **C#** | ASP.NET Core service and a pure C# [core library](server/src/EngineTwin.Core/) for features, health, anomalies, planning and troubleshooting, with unit and integration [tests](server/tests/EngineTwin.Tests/) |
| **JavaScript** | React and TypeScript [web app](web/): dashboard and 3D twin |
| **Deployed analytics solutions** | The model runs inside the C# service through ONNX Runtime, one batched call per tick, with its live latency on the dashboard; a self-contained Windows package built by a [release workflow](.github/workflows/release.yml); a [Docker image](Dockerfile) for hosting it |
| **Equipment health monitoring** | Live health and remaining-life figures for 20 engines, sensor anomaly detection against each engine's own baseline, a heat map by engine part, the 3D twin and a one-page PDF report to download from an engine's page or the twin |
| **Maintenance scheduling** | A ranked service plan with dates and reasons, a 14-day timeline and CSV export |
| **Guided troubleshooting** | A decision tree for each of seven parts; steps the sensor data can answer are answered, with the evidence |
| **Dashboards** | Overview, Fleet, Engine and Maintenance pages that update live |
| **Documentation** | [Architecture](docs/architecture.md), [decision records](docs/decisions/), [running guide](docs/RUNNING.md), [measurements](docs/performance.md) and a [sample engine report](docs/img/sample-report.pdf) |
| **Literature survey** | [Remaining-useful-life prediction for turbofan engines](docs/literature.md) |
| **Optimising developed tools** | Two optimisations measured before and after ([below](#performance)) |

## Tech stack

| Layer | Used |
|---|---|
| Model training | Python 3.11, scikit-learn 1.9.1, skl2onnx 1.21.0 |
| Service | .NET 10, ASP.NET Core minimal API, SignalR, ONNX Runtime 1.32.0, QuestPDF |
| Web | React 19, TypeScript (strict), Vite 8, Tailwind CSS 4, Zustand, ECharts 6 |
| 3D | three.js 0.187 with React Three Fiber, custom X-ray lens shader |
| Tests and CI | xUnit v3, Vitest, pytest, GitHub Actions on Ubuntu and Windows |

How the pieces connect: [docs/architecture.md](docs/architecture.md).

## Model results

_Generated from `ml/artifacts/metrics.json` (2026-12-22T09:37:57+00:00); scikit-learn 1.9.1, skl2onnx 1.21.0, onnxruntime 1.32.0._

| Model | CV RMSE (5-fold by engine, capped target) | Test RMSE (vs true RUL, uncapped) | Test PHM08 score (uncapped) | Test mean error (uncapped) | Test RMSE vs truth capped at 125 | ONNX max abs diff |
|---|---|---|---|---|---|---|
| Baseline (mean training RUL) | 40.63 ± 0.00 | 45.07 | 57949.6 | +17.82 | 43.70 | n/a (not exported) |
| Linear (StandardScaler + Ridge) | 17.44 ± 0.77 | 19.61 | 811.2 | +4.47 | 18.14 | 7.6e-06 |
| **HistGradientBoostingRegressor (selected)** | 11.51 ± 0.75 | 15.63 | 673.6 | +2.07 | 14.26 | 7.9e-06 |
| RandomForestRegressor | 12.09 ± 0.69 | 15.59 | 629.2 | +2.73 | 14.08 | 6.2e-06 |

Test set: last cycle of each of the 100 test engines. **Test RMSE, PHM08 and mean error are scored against the true RUL in `RUL_FD003.txt`, not capped**; only the last column caps the truth at 125. 15 engines have a true RUL above the 125-cycle cap, which a capped model cannot reach. Predictions clamped to [0, 125]. Mean error > 0 means late (over-estimates RUL). Lower is better for every column.

**Verdict:** Selected 'hist_gradient_boosting' by lowest mean CV RMSE among models that convert to ONNX within 0.0001. On the 100 test engines its RMSE is 15.63 cycles vs 45.07 for the mean baseline (65.3% lower) and 19.61 for the linear model (20.3% lower). The CV gap to the runner-up ('random_forest') is smaller than the fold-to-fold spread, so the ranking between the top two is not statistically firm. 'random_forest' has a lower test RMSE (15.59) than the selected model; the choice still follows CV RMSE only, because picking by test score would leak the test set into model selection. Data is simulated (C-MAPSS turbofan); these numbers say nothing about real engines.

The feature code exists twice, in Python and in C#. Tests check that the two agree within 1e-4 on 50 samples ([measured results](docs/performance.md)).

## Performance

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

The costs are real: charts now appear 31 to 46 ms later, and the download is 8.3 MB larger. The start times are from a self-contained macOS build standing in for the Windows exe; page times are from a local preview server.

Other measurements, on the same laptop: one batched model call for 20 engines takes 0.43 ms (p50) of a 750 ms tick, and the finished 3D twin held 60 frames per second with no late frames on mains power. Full method and limits: [docs/performance.md](docs/performance.md).

## How to run

You need the .NET 10 SDK, Node 24 and the C-MAPSS data, which is not in the repository. Download <https://data.nasa.gov/docs/legacy/CMAPSSData.zip> and copy `test_FD003.txt` and `RUL_FD003.txt` into `data/raw/`. Then, from the repository root:

```bash
dotnet run --project server/src/EngineTwin.Api      # API on http://localhost:5080, Swagger at /swagger
```

In a second terminal:

```bash
cd web
npm install
npm run dev                                         # open http://localhost:5173
```

Tests:

```bash
dotnet test --solution server/EngineTwin.sln -c Release
cd web && npm test && npx tsc -b
```

The Windows package, cutting a release, the SmartScreen warning and deploying to Vercel and Render are covered in [docs/RUNNING.md](docs/RUNNING.md). To retrain the model, see [ml/README.md](ml/README.md).

## Decision records

Every non-trivial choice, from the dataset to the lens shader, has a short record in [docs/decisions/](docs/decisions/): the problem, the alternatives compared, why the chosen one won, what it costs and what would make us change it. Records are never deleted; a later one marks the earlier one superseded. Start with the [index](docs/decisions/README.md).

## Limitations

- **The data is simulated.** C-MAPSS FD003 is a simulated turbofan with one operating condition and two fault modes. It is not diesel, marine or real fleet data, and nothing here says how the model would do on a real engine.
- **The link between sensors and engine parts is a heuristic.** Part health and the 3D glow are indicative, not a physical model ([ADR-0011](docs/decisions/0011-component-sensor-map-heuristic.md)).
- **The troubleshooting steps are illustrative.** They are not an engine maker's procedure and no domain expert has reviewed them.
- **The prediction is a single number with no interval.** With the 30-cycle safety margin, 6 of the 100 test engines would still be serviced after they fail if the plan were followed exactly.
- **The demo is staged.** True remaining life from the dataset is used to choose where engines start, so that all three health states are visible. The model never sees it.
- **The calendar is assumed.** C-MAPSS counts cycles only; dates assume 6 cycles a day.
- **It is a single-user demo.** State is held in memory, there is no sign-in, and the packaged app listens on this computer only. Replay speed can only be set through the API, and on a hosted copy anyone can set it, for every visitor at once.
- **Windows is only smoke-tested.** The Windows exe has run on Windows: release workflow run #1 (a manual `workflow_dispatch` run of commit `c8a8764`) passed on `windows-latest` in 6m56s, including the smoke test (the exe starts, `/health` is ok, `/api/fleet` returns 20 engines, `/` and `/twin` serve the app and its JavaScript bundle, `report.pdf` is a valid PDF) and the real-data tests. The smoke test draws no page. The 3D page has not been tested on Windows graphics hardware. All timings and frame rates come from one Apple M1.
- **The 3D model is not a real engine.** It is a stylised turbofan built in code.

## Data and attribution

The data is NASA's C-MAPSS turbofan engine degradation simulation data set:

> A. Saxena, K. Goebel, D. Simon, and N. Eklund, "Damage Propagation Modeling for Aircraft Engine Run-to-Failure Simulation", Proceedings of the 1st International Conference on Prognostics and Health Management (PHM08), Denver CO, Oct 2008. <https://doi.org/10.1109/PHM.2008.4711414>

Source: <https://data.nasa.gov/docs/legacy/CMAPSSData.zip>. NASA's data portal lists it as ["License not specified"](https://data.nasa.gov/dataset/cmapss-jet-engine-simulated-data). The repository does not contain the data; the Windows zip carries two of its files unchanged, with this citation ([ADR-0051](docs/decisions/0051-windows-package-and-release.md)), and the Docker build downloads the same two from NASA ([ADR-0055](docs/decisions/0055-deploy-web-on-vercel-api-on-render.md)). NASA does not endorse this project.

This project is not a product of, or connected with, any engine maker.
