# Engine Digital Twin

A turbofan health-monitoring demo: it replays NASA C-MAPSS sensor data as a live fleet feed, predicts remaining useful life with an ONNX model run by a C# service, and shows the result on a dashboard with an interactive 3D engine.

**Status: work in progress.**

Design and technology choices are recorded in [docs/decisions/](docs/decisions/).

How to run it, from source or as the Windows zip, and how to cut a release: [docs/RUNNING.md](docs/RUNNING.md).

## Build and test the server

Needs the .NET 10 SDK (`global.json` pins 10.0.x). From the repo root:

```bash
dotnet build server/EngineTwin.sln -c Release
dotnet test --solution server/EngineTwin.sln -c Release
dotnet run --project server/src/EngineTwin.Api      # listens on http://localhost:5080 (Properties/launchSettings.json)
```

- The model and feature spec are linked from `ml/artifacts/` into the build output at build time. Nothing is copied into git.
- The tests check that the C# features and predictions match the Python reference in `ml/artifacts/parity_samples.json` (ADR-0009, ADR-0010). Measured results are in [docs/performance.md](docs/performance.md).
- CI runs the same build and tests on Ubuntu and Windows: [.github/workflows/ci.yml](.github/workflows/ci.yml).

## Run the dashboard

Needs Node 24 and the API running (above, port 5080). In a second terminal:

```bash
cd web
npm install
npm run dev        # http://localhost:5173 ; /api and /hubs are proxied to the API
npm test           # unit tests (Vitest)
npx tsc -b         # strict typecheck
```

The design system is shown at http://localhost:5173/styleguide (development builds only) and documented in [docs/design-system.md](docs/design-system.md). Port 5080 is used instead of 5000 because macOS reserves 5000 for AirPlay; set `API_TARGET` to point the dev proxy elsewhere.

To retrain the model, see [ml/README.md](ml/README.md).
