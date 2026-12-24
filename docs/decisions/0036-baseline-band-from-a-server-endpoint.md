# ADR-0036: The healthy-baseline band and out-of-range marks come from a server endpoint

- **Date:** 2026-12-23
- **Status:** Accepted

## Context
Each sensor chart on the Engine page shades the engine's healthy range and marks cycles outside it. ADR-0012 defines that range: the baseline is the first 20 cycles of the engine, its mean and sample standard deviation, with the standard deviation floored at the sensor's resolution (C-MAPSS values are rounded, so a flat sensor would otherwise give a near-zero std and endless false alarms). A cycle is out of range when |z| is at least 3; three in a row raise an anomaly. The browser only holds the history window it asked for, and that window may start after cycle 20. The history endpoint returns sensor values, not the baseline.

## Options considered
| Option | For | Against |
|---|---|---|
| A. New `GET /api/engines/{id}/baseline`: mean and effective std per sensor, from the Core `BaselineProfile` | One implementation of ADR-0012, the one the detector already uses and tests cover. The band is exactly the range the anomaly detector uses. Sensor symbol, description and units arrive in the same body | A new endpoint and DTO; one more request per page (2,147 B for engine 39, one read) |
| B. Recompute the baseline in TypeScript from the first 20 history points | No server change | A second copy of the std floor and the sensor resolution table; any change to ADR-0012 needs two edits and a new parity test |
| C. Show only the anomalies the server already reports (`activeAnomalies` in `GET /api/engines/{id}`) | No new endpoint | Gives no band and no per-cycle marks, only the current state; the JD asks for an indicator a person can read |
| D. Add per-point z-scores to the history response | Browser does no maths | The body grows by one number per sensor per cycle, and the band still has to be drawn from somewhere |

## Decision
Option A. `FleetEndpoints.GetEngineBaseline` builds `BaselineProfile.FromHistory` from the engine's first 20 readings and returns `{ id, baselineCycles, zThreshold, sensors[ { sensor, symbol, description, units, mean, std } ] }`, where `std` is the effective (floored) std and `zThreshold` is the detector's setting. It answers 404 for an unknown engine and 409 when fewer than 20 cycles are held or the held history does not start at cycle 1 (for example after a restart that kept only a tail). `web/src/lib/sensorTrend.ts` then does only arithmetic on those numbers: z, the band (mean plus or minus threshold times std) and the marked points.

## Why this is the best choice here
- The project rules want one computation per idea. The detector, the band and the marks now share one baseline.
- The numbers in the band are the numbers that decided the anomaly, so a reviewer who sees three diamonds in a row and an "anomaly" badge is looking at consistent data. Tests (`BaselineEndpointTests`) compare the endpoint's mean with the mean of the first 20 history values and check the std is not below the sample std.

## Trade-offs we accept
- A 409 early in an engine's life: the page then draws sensor lines without a band and says so, and the baseline poll (30 s) heals it.
- The baseline is per engine, not the fleet's. That matches ADR-0012 and is why the band differs from chart to chart.
- Linking sensors to components stays an indicative heuristic; the chart caption says "Sensor-to-part links are indicative".

## How we would revisit it
If the detector's rule changes (ADR-0012 superseded), only the server changes; the endpoint's shape stays. If a second consumer needs per-point marks, add them to the history response (option D).
