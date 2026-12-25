# Decision records

This folder holds the architecture decision records (ADRs) for Engine Digital Twin. Each file records one non-trivial decision: what forced the choice, the real alternatives compared, what was chosen and why, and what we give up. Files are numbered in order (`NNNN-short-kebab-title.md`) and written in the same step as the decision, before the commit. Records are never deleted: if a later decision replaces an earlier one, the old record's status becomes `Superseded by ADR-NNNN`. Every record is listed in the index below.

| ADR | Title | Step | Status |
|---|---|---|---|
| [0001](0001-overall-architecture.md) | Overall architecture | Step 0 | Accepted |
| [0002](0002-dataset-cmapss-fd003.md) | Dataset: C-MAPSS FD003 | Step 0 | Accepted |
| [0003](0003-visual-direction.md) | Visual direction and 3D interactions | Step 0 | Accepted |
| [0004](0004-validation-split-by-engine.md) | Validation split by engine (GroupKFold) | Step 1 | Accepted |
| [0005](0005-rul-target-cap-125.md) | RUL target: piecewise linear, cap 125 | Step 1 | Accepted |
| [0006](0006-feature-window-and-set.md) | Feature window 30 and feature set | Step 1 | Superseded by ADR-0010 |
| [0007](0007-rul-model-choice.md) | RUL model: HistGradientBoosting, double-core ONNX | Step 1 | Superseded by ADR-0010 |
| [0008](0008-onnx-runtime-for-inference.md) | Run the model in C# with ONNX Runtime | Step 2 | Accepted |
| [0009](0009-features-in-csharp-with-parity-test.md) | Features in C#, guarded by a parity test | Step 2 | Accepted |
| [0010](0010-noise-floor-and-retrain.md) | Std/slope noise floor 1e-9; model retrained | Step 2 | Accepted |
| [0011](0011-component-sensor-map-heuristic.md) | Component-to-sensor map: indicative heuristic in components.json | Step 3 | Superseded by ADR-0015 (in part) |
| [0012](0012-anomaly-rule-baseline-zscore.md) | Anomalies: per-engine baseline z-score, 3 to raise, 3 to clear | Step 3 | Accepted |
| [0013](0013-health-formula-and-bands.md) | Health scores: RUL-driven engine, drift-driven components, bands 70/40 | Step 3 | Accepted |
| [0014](0014-planner-margin-rate-priority.md) | Planner: 20-cycle margin, 6 cycles/day, priority-first ranking | Step 3 | Superseded by ADR-0015 (in part) |
| [0015](0015-root-cause-vs-derived-and-30-cycle-margin.md) | Root-cause vs derived components; 30-cycle safety margin | Step 3 follow-up | Accepted |
| [0016](0016-replay-the-test-set.md) | Replay the FD003 test set, not the training set | Step 4 | Accepted |
| [0017](0017-tick-and-batch-prediction.md) | One tick loop, one batched ONNX call per tick, speed changes the interval | Step 4 | Superseded by ADR-0021 (in part) |
| [0018](0018-snapshot-vs-history-payload.md) | Compact snapshot pushed every tick; history only on request | Step 4 | Superseded by ADR-0024 (in part) and ADR-0034 (in part) |
| [0019](0019-staggered-fleet-staging.md) | Stage the opening fleet from true-RUL targets, with a minimum runway | Step 4 | Superseded by ADR-0021 (in part) |
| [0020](0020-openapi-swagger-and-dev-cors.md) | OpenAPI and Swagger UI, and CORS, in Development only | Step 4 | Accepted |
| [0021](0021-rotate-in-a-fresh-engine-when-one-finishes.md) | Rotate in a fresh test engine when one finishes; aim for the emptiest ladder rung | Step 4 follow-up | Superseded by ADR-0039 (in part) |
| [0022](0022-troubleshooting-decision-trees-in-json.md) | Troubleshooting trees as a JSON data file with a generic walker and a fixed rule vocabulary | Step 5 | Accepted |
| [0023](0023-questpdf-for-engine-reports.md) | QuestPDF (Community licence) for the engine report, with charts drawn as SVG | Step 5 | Superseded by ADR-0024 (in part) |
| [0024](0024-backfill-history-when-an-engine-joins.md) | Back-fill an engine's history from cycle 1 when it joins, in one batched call; keep 500 cycles | Step 5 follow-up | Accepted |
| [0025](0025-echarts-for-dashboard-charts.md) | ECharts (modular import) for dashboard charts | Step 6 | Superseded by ADR-0032 (in part) |
| [0026](0026-zustand-store-shape.md) | Two Zustand stores: live fleet (owns the SignalR connection) and UI | Step 6 | Superseded by ADR-0030 (in part) and ADR-0034 (in part) |
| [0027](0027-ibm-plex-sans-and-mono.md) | IBM Plex Sans for the UI and IBM Plex Mono for numbers, self-hosted | Step 6 | Accepted |
| [0028](0028-strong-glows-with-a-scrim-under-glass.md) | Doubled page glows, with a dark scrim under glass and lighter inks so text stays AA | Step 6 | Accepted |
| [0029](0029-overview-hero-chart-top3-rul-and-status-mix.md) | Overview hero chart: predicted RUL of the top 3 priority engines on "cycles before now", with a status-mix toggle | Step 7 | Accepted |
| [0030](0030-per-engine-history-cache-and-honest-windows.md) | Per-engine history cache in the fleet store; plan fetched once per tick; fleet trend stays client-built with honest window captions | Step 7 | Superseded by ADR-0034 (in part) |
| [0031](0031-root-cause-worst-heat-ramp-and-components-endpoint.md) | "Worst component" means worst root cause; degradation in two groups; one-hue heat ramp; GET /api/components | Step 7 | Accepted |
| [0032](0032-motion-count-up-and-fade-in.md) | Motion on live pages: count-up and a one-time fade-in, off under reduced motion, no layout shift | Step 7 | Accepted |
| [0033](0033-drop-backdrop-blur-from-glass.md) | Drop the backdrop blur from glass cards; count-up frames written to the DOM, not React state | Step 7 | Accepted |
| [0034](0034-maintenance-plan-in-the-snapshot.md) | The maintenance plan travels inside every SignalR snapshot; the browser stops polling /api/maintenance | Step 8 (pre-work) | Accepted |
| [0035](0035-engine-page-data-flow.md) | Engine page: live header from the snapshot, charts from one polled history request, ground-truth RUL line labelled | Step 8 | Superseded by ADR-0039 (in part) |
| [0036](0036-baseline-band-from-a-server-endpoint.md) | The healthy-baseline band and out-of-range marks come from GET /api/engines/{id}/baseline | Step 8 | Accepted |
| [0037](0037-troubleshooting-stepper-reducer.md) | Troubleshooting stepper: server owns the walk, a reducer owns what the panel shows | Step 8 | Accepted |
| [0038](0038-maintenance-page-timeline-and-csv.md) | Maintenance page: 14-day local-day timeline, priority outside the status colours, CSV built in the browser | Step 8 | Superseded by ADR-0040 (in part) |
| [0039](0039-keep-a-departed-engines-page-open.md) | A serviced engine's page stays open on its final state; the server keeps the state, history and report of engines that left | Step 8 follow-up | Superseded by ADR-0045 (in part) and ADR-0050 (in part) |
| [0040](0040-priority-colours-encode-urgency.md) | Priority colours encode urgency: red, amber, violet, grey, with every pair checked for colour blindness | Step 8 follow-up | Accepted |
| [0041](0041-procedural-turbofan-model.md) | Build the turbofan procedurally instead of using a downloaded model | Step 9 | Accepted |
| [0042](0042-emissive-health-encoding.md) | Part health only as light from inside bare metal: none when Healthy, half as strong for derived parts | Step 9 | Accepted |
| [0043](0043-twin-performance-budget.md) | Performance budget of the 3D twin: instancing, a pixel ratio that only drops when it helps, measured results | Step 9 | Superseded by ADR-0054 (in part) |
| [0044](0044-twin-cutaway-picking-and-default-engine.md) | Twin page: cutaway casing, hit volumes, rotors slowed 400 times, denser scrim, default engine | Step 9 | Superseded by ADR-0045 and ADR-0048 (in part) |
| [0045](0045-twin-default-engine-and-follow-on.md) | The twin opens on an engine with a glowing root-cause part that stays a while, also for an outdated link, and moves on by itself 4 s after a service | Step 10 | Accepted |
| [0046](0046-xray-lens-discard-shader.md) | X-ray lens as a discard in the casing's own shader, near side only | Step 10 | Accepted |
| [0047](0047-pull-back-intro-timing-and-skip.md) | Pull-back reveal: a hand-written 3.5 s timeline from the worst root-cause part, once per session | Step 10 | Accepted |
| [0048](0048-casing-views-touch-and-fallback.md) | Three casing views (X-ray, Faded, Cutaway), X-ray first with a lens that moves by itself until used, Faded as the fallback | Step 10 | Accepted |
| [0049](0049-measured-optimisations.md) | Two optimisations: ReadyToRun for publishes, and chart code loaded after the page | Step 11 | Accepted |
| [0050](0050-engine-page-asks-the-api.md) | The Engine page asks the API before it says an engine is not in the fleet | Step 11 | Accepted |
| [0051](0051-windows-package-and-release.md) | Windows package: self-contained zip with the web app and data, built, smoke-tested and released from a tag | Step 11 | Accepted |
| [0052](0052-hide-unbuilt-sections.md) | Take the unbuilt Reports and Settings sections out of the sidebar and router | Step 12 | Accepted |
| [0053](0053-error-screen-inside-the-shell.md) | One error screen inside the shell for pages that fail to load or throw | Step 13 | Accepted |
| [0054](0054-swap-fibers-deprecated-clock.md) | Swap React Three Fiber's deprecated `THREE.Clock` for one built on `THREE.Timer`, at build time | Step 13 | Accepted |
| [0055](0055-deploy-web-on-vercel-api-on-render.md) | Deploy web on Vercel and API on Render: Docker image, API origin and CORS by configuration, a waking screen for cold starts | Step 14 | Accepted |
| [0056](0056-single-threaded-onnx-runtime.md) | ONNX Runtime on one thread without spinning, so the replay keeps up on a small CPU quota | Step 14 | Accepted |
| [0057](0057-report-download-on-the-twin-page.md) | The engine report on the twin page, next to the engine selector; icon only while the drawer leaves little room | Step 15 | Accepted |
| [0058](0058-pdf-dates-from-the-injected-clock.md) | PDF creation and modification dates come from the injected clock, so report bytes are repeatable under a fixed clock | Step 16 | Accepted |
