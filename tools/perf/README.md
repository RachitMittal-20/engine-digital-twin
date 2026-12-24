# Measuring scripts

The numbers in `docs/performance.md` from step 11 on come from these. They are not part of the app. Run them on mains power with other apps closed; every result records the power source and load average.

```bash
cd tools/perf && npm install                      # playwright-core; uses the installed Google Chrome
dotnet publish ../../server/src/EngineTwin.Api -c Release -o /tmp/twin-api
(cd ../../web && npx vite build)

node api.mjs coldstart --runs 10 now=/tmp/twin-api/EngineDigitalTwin.dll   # spawn to first 200 on /health
node api.mjs live /tmp/twin-api/EngineDigitalTwin.dll                      # SignalR bytes per tick, inference p50/p95 (6 min)
node web.mjs --api /tmp/twin-api/EngineDigitalTwin.dll now=../../web/dist  # page load and download sizes
node twin.mjs --api /tmp/twin-api/EngineDigitalTwin.dll ../../web/dist     # twin frame rate; add --on-screen, --no-limit
dotnet run -c Release load-dataset.cs -- ../../data/raw                    # dataset load time
```

To compare two builds, keep both on disk and name both in one `coldstart` or `web.mjs` call: they take turns.
