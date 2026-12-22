# Engine Digital Twin

A turbofan health-monitoring demo: it replays NASA C-MAPSS sensor data as a live fleet feed, predicts remaining useful life with an ONNX model run by a C# service, and shows the result on a dashboard with an interactive 3D engine.

**Status: work in progress.**

Design and technology choices are recorded in [docs/decisions/](docs/decisions/).

## Build and test the server

Needs the .NET 10 SDK (`global.json` pins 10.0.x). From the repo root:

```bash
dotnet build server/EngineTwin.sln -c Release
dotnet test --solution server/EngineTwin.sln -c Release
dotnet run --project server/src/EngineTwin.Api      # then open http://localhost:5000/health (port shown in the log)
```

- The model and feature spec are linked from `ml/artifacts/` into the build output at build time. Nothing is copied into git.
- The tests check that the C# features and predictions match the Python reference in `ml/artifacts/parity_samples.json` (ADR-0009, ADR-0010). Measured results are in [docs/performance.md](docs/performance.md).
- CI runs the same build and tests on Ubuntu and Windows: [.github/workflows/ci.yml](.github/workflows/ci.yml).

To retrain the model, see [ml/README.md](ml/README.md).
