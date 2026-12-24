# ADR-0049: Two optimisations: ReadyToRun for publishes, and chart code loaded after the page

- **Date:** 2026-12-24
- **Status:** Accepted

## Context
The JD asks to optimise developed tools. the project rules allows no claimed gain without a measurement. The baseline (`docs/performance.md`, "Step 11 baseline") showed where time goes and where it does not: a tick's ONNX call is 0.4 ms of 750 ms, a tick's message is 11 kB on localhost, the twin and ECharts were already separate chunks. What a person waits for is the app starting and the first page filling in.

## Options considered
| Option | For | Against |
|---|---|---|
| **ReadyToRun on publishes with a RuntimeIdentifier** | Cold start 471 to 373 ms; one project setting; nothing changes for development | Zip 8.3 MB larger |
| **Load the chart code after the page** | Values painted 640 to 441 ms with the CPU slowed 4 times; one component to change | Charts appear 31 to 46 ms later |
| The same with `React.lazy` and `Suspense` | The idiomatic way, a few lines | Charts 280 ms later (measured) |
| Parse the dataset without a string per number | No new files or formats | 4 ms: noise |
| Binary cache of the parsed dataset | Could remove most of the 60 ms load | A second format to write, find, invalidate and ship, for at most 60 of 373 ms |
| Trim the snapshot, or MessagePack | Smaller messages | Nothing waits on 11 kB at 1.3 messages a second on the same machine; a new contract to keep in step |
| Pre-allocate ONNX tensors | Less garbage per tick | At most part of a 0.4 ms call |
| Workstation garbage collector | Usually less memory | No effect on cold start; memory was not the question |
| Trimming the self-contained publish | Much smaller file | The app reads JSON by reflection; a trimmed type fails at run time, not at build |

## Decision
Keep the first two. ReadyToRun is set in `EngineTwin.Api.csproj` whenever a RuntimeIdentifier is given. `charts/EChart.tsx` imports `charts/EChartCanvas.tsx` in an effect and keeps the component once loaded; a placeholder of the chart's size stands in.

## Why this is the best choice here
- Both act on what a person watching the demo waits for, and both were larger than the spread between runs.
- Neither changes a number the app shows, a contract or how it is developed.

## Trade-offs we accept
- The chart is later than before by a few hundredths of a second, to have everything else sooner.
- The download is larger in both senses: 8.3 MB in the zip, 1.2 kB of JavaScript.
- Both were measured on an Apple M1. ReadyToRun was not measured on Windows.

## How we would revisit it
If the fleet or dataset grows so that loading dominates start-up, build the binary cache. If the dashboard is served to another machine, measure the message size again over that network.
