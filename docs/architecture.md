# Architecture

One ASP.NET Core process replays simulated turbofan data, scores it with a model trained offline in Python, and pushes the fleet's state to a React app. The reasons for this split are in [ADR-0001](decisions/0001-overall-architecture.md).

## Data flow

```mermaid
flowchart TD
    subgraph offline["Offline, Python: ml/"]
        trainfile[("train_FD003.txt")] --> train["train.py<br/>features, cross-validation, export"]
        train --> artifacts[("rul_model.onnx<br/>feature_spec.json<br/>metrics.json")]
    end

    files[("C-MAPSS FD003<br/>test_FD003.txt, RUL_FD003.txt")]

    subgraph server["ASP.NET Core service: server/"]
        loader["CmapssLoader"]
        sim["FleetSelector and FleetSimulator<br/>one cycle per engine per tick"]
        features["FeatureBuilder<br/>64 features"]
        onnx["OnnxRulPredictor<br/>one batched call per tick"]
        anomaly["AnomalyDetector"]
        health["HealthScorer"]
        planner["MaintenancePlanner"]
        state["FleetState"]
        hub["SignalR hub<br/>/hubs/fleet"]
        rest["REST /api<br/>and PDF report"]
        trouble["TroubleshootingEngine"]
    end

    subgraph browser["Browser: web/"]
        store["fleetStore"]
        dash["Dashboard pages"]
        twin["3D twin"]
    end

    files --> loader --> sim
    sim -->|sensor rows| features --> onnx
    sim -->|sensor rows| anomaly
    sim -->|sensor rows and baseline| health
    onnx -->|predicted RUL| health
    anomaly -->|active anomalies| health
    health --> planner
    health --> state
    planner --> state
    state --> hub
    state --> rest
    trouble <--> rest
    hub -->|snapshot each tick| store
    store --> dash
    store --> twin
    rest -->|history, detail, model card| dash
    rest -->|history, detail| twin

    artifacts -.-> features
    artifacts -.-> onnx
    artifacts -.-> rest
```

The pure logic (features, anomalies, health, planning, troubleshooting, fleet simulation) is in [EngineTwin.Core](../server/src/EngineTwin.Core/), which does no file, network or clock access. Files, ONNX Runtime, SignalR, HTTP and PDFs are in [EngineTwin.Api](../server/src/EngineTwin.Api/).

## Components

### Offline training

[ml/](../ml/README.md) builds features from the FD003 training engines, compares four models with 5-fold cross-validation grouped by engine ([ADR-0004](decisions/0004-validation-split-by-engine.md)), predicts remaining useful life (RUL) capped at 125 cycles ([ADR-0005](decisions/0005-rul-target-cap-125.md)) and exports the chosen model to ONNX. It writes the model, the feature contract (`feature_spec.json`), the metrics and 50 parity samples that the C# tests check against.

### Data files and `CmapssLoader`

The replay reads the FD003 **test** engines, which the model never trained on ([ADR-0016](decisions/0016-replay-the-test-set.md)). [CmapssLoader](../server/src/EngineTwin.Api/Data/CmapssLoader.cs) turns each line (engine, cycle, 3 settings, 21 sensors) into a record. The true RUL from `RUL_FD003.txt` is used to stage the fleet and to draw a "truth" line on charts. It is never a model input. The data is not in git.

### `FleetSelector` and `FleetSimulator`

[FleetSelector](../server/src/EngineTwin.Core/Fleet/FleetSelector.cs) picks 20 engines and their starting cycles so that the demo opens with Healthy, Watch and Critical engines ([ADR-0019](decisions/0019-staggered-fleet-staging.md)). [FleetSimulator](../server/src/EngineTwin.Core/Fleet/FleetSimulator.cs) advances every engine by one cycle per tick. When an engine's data ends, it is swapped for another test engine ([ADR-0021](decisions/0021-rotate-in-a-fresh-engine-when-one-finishes.md)), and the newcomer's earlier cycles are scored in one extra batch so that its charts are complete ([ADR-0024](decisions/0024-backfill-history-when-an-engine-joins.md)).

### `FeatureBuilder`

[FeatureBuilder](../server/src/EngineTwin.Core/Features/FeatureBuilder.cs) computes the last value, mean, standard deviation and slope of 16 sensors over the last 30 cycles: 64 numbers. It mirrors `ml/features.py`, and parity tests hold the two together ([ADR-0009](decisions/0009-features-in-csharp-with-parity-test.md), [ADR-0010](decisions/0010-noise-floor-and-retrain.md)).

### `OnnxRulPredictor`

[OnnxRulPredictor](../server/src/EngineTwin.Api/Inference/OnnxRulPredictor.cs) loads the model once with ONNX Runtime, scores all engines of a tick in one call and clamps the result to 0 to 125 ([ADR-0008](decisions/0008-onnx-runtime-for-inference.md), [ADR-0017](decisions/0017-tick-and-batch-prediction.md)). A wrapper times each tick's call for the dashboard's model card.

### `AnomalyDetector`

Each engine has a [baseline](../server/src/EngineTwin.Core/Health/BaselineProfile.cs): the mean and spread of every mapped sensor over its first 20 cycles. [AnomalyDetector](../server/src/EngineTwin.Core/Health/AnomalyDetector.cs) raises an event when a sensor stays 3 or more standard deviations from it for 3 cycles in a row ([ADR-0012](decisions/0012-anomaly-rule-baseline-zscore.md)). It reads sensor values, not the model's output.

### `HealthScorer`

[HealthScorer](../server/src/EngineTwin.Core/Health/HealthScorer.cs) gives each engine a score from 0 to 100, driven by predicted RUL and lowered by active anomalies. Each of seven parts gets a score from how far its sensors have drifted ([ADR-0013](decisions/0013-health-formula-and-bands.md)). The link between sensors and parts is an **indicative heuristic** kept in [components.json](../server/src/EngineTwin.Api/Data/components.json) ([ADR-0011](decisions/0011-component-sensor-map-heuristic.md)). Only the fan and the high-pressure compressor can be named as a root cause, because they are the two fault modes in FD003 ([ADR-0015](decisions/0015-root-cause-vs-derived-and-30-cycle-margin.md)).

### `MaintenancePlanner`

[MaintenancePlanner](../server/src/EngineTwin.Core/Maintenance/MaintenancePlanner.cs) plans each service 30 cycles before the predicted end of life, turns cycles into dates at an assumed 6 cycles a day, and ranks engines by priority ([ADR-0014](decisions/0014-planner-margin-rate-priority.md), [ADR-0015](decisions/0015-root-cause-vs-derived-and-30-cycle-margin.md)).

### `FleetReplayService` and `FleetState`

[FleetReplayService](../server/src/EngineTwin.Api/Replay/FleetReplayService.cs) is the timer: every 750 ms by default it ticks the simulator, stores the result and pushes it out. [FleetState](../server/src/EngineTwin.Api/Replay/FleetState.cs) holds the latest state of every engine and up to 500 cycles of history each, in memory. It also keeps the final state of engines that have left, so their pages and reports still open ([ADR-0039](decisions/0039-keep-a-departed-engines-page-open.md)). Nothing is stored on disk.

### SignalR hub

[FleetHub](../server/src/EngineTwin.Api/Replay/FleetHub.cs) sends one `snapshot` per tick: every engine's current state plus the maintenance plan of the same tick ([ADR-0034](decisions/0034-maintenance-plan-in-the-snapshot.md)). A new connection gets the latest one at once. History is sent only when asked for ([ADR-0018](decisions/0018-snapshot-vs-history-payload.md)).

### REST API

[FleetEndpoints](../server/src/EngineTwin.Api/Endpoints/FleetEndpoints.cs) serves engine detail, history, baselines, the maintenance plan, component names, the model card and the replay speed. In Development it is browsable at `/swagger` ([ADR-0020](decisions/0020-openapi-swagger-and-dev-cors.md)).

### `TroubleshootingEngine`

[TroubleshootingEngine](../server/src/EngineTwin.Core/Troubleshooting/TroubleshootingEngine.cs) walks one decision tree per part from [troubleshooting.json](../server/src/EngineTwin.Api/Data/troubleshooting.json). It answers the steps that sensor data can answer, with the evidence, and asks the technician the rest ([ADR-0022](decisions/0022-troubleshooting-decision-trees-in-json.md)). The content is **illustrative**, not a manufacturer's procedure.

### PDF report

[EngineReportBuilder](../server/src/EngineTwin.Api/Reports/EngineReportBuilder.cs) lays out a report for one engine, with its health, parts, anomalies, service recommendation and two charts ([ADR-0023](decisions/0023-questpdf-for-engine-reports.md)).

### `fleetStore`

[fleetStore](../web/src/state/fleetStore.ts) owns the single SignalR connection, reconnects by itself, and keeps the latest snapshot and a short history per engine ([ADR-0026](decisions/0026-zustand-store-shape.md), [ADR-0030](decisions/0030-per-engine-history-cache-and-honest-windows.md)).

### Dashboard

The React pages show the [fleet overview](../web/src/pages/OverviewPage.tsx), the [engine grid and heat map](../web/src/pages/FleetPage.tsx), one [engine](../web/src/pages/EnginePage.tsx) with sensor trends and troubleshooting, and the [maintenance schedule](../web/src/pages/MaintenancePage.tsx). Live values come from the snapshot; charts and details that need more are fetched over REST ([ADR-0035](decisions/0035-engine-page-data-flow.md)).

### 3D twin

[The twin](../web/src/pages/TwinPage.tsx) is a stylised turbofan built in code with React Three Fiber, not a model of a real engine ([ADR-0041](decisions/0041-procedural-turbofan-model.md)). Parts in Watch or Critical glow from inside ([ADR-0042](decisions/0042-emissive-health-encoding.md)). An X-ray lens opens the casing under the pointer ([ADR-0046](decisions/0046-xray-lens-discard-shader.md)).

### Packaging

In the Windows package the same process also serves the built web app, so there is one program and one address ([ADR-0051](decisions/0051-windows-package-and-release.md)).

### Hosting

The hosted copy is split: the web app on Vercel, the API in a Docker container on Render. `VITE_API_BASE` tells the web app where the API is ([base.ts](../web/src/api/base.ts)), and `Cors:AllowedOrigins` tells the API who may call it ([CrossOrigin.cs](../server/src/EngineTwin.Api/Hosting/CrossOrigin.cs)). [ServerGate](../web/src/pages/ServerGate.tsx) shows a waking screen while a sleeping API starts ([ADR-0055](decisions/0055-deploy-web-on-vercel-api-on-render.md)).
