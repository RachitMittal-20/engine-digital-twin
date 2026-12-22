# ADR-0001: Python trains, ONNX carries, ASP.NET Core serves, React renders

- **Date:** 2026-12-22
- **Status:** Accepted

## Context
We need a demo that predicts engine remaining useful life (RUL), streams fleet state live and shows it on a dashboard with a 3D engine. The audience is an internship panel whose job description asks for C# and JavaScript, deployed analytics solutions, equipment health monitoring and dashboards. We have four days, one developer, and a Mac as the development machine. The end product must run on a Windows laptop without installing anything.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Python trains the model, exports ONNX; ASP.NET Core (.NET 10 LTS) runs it and streams over SignalR; React + React Three Fiber renders; packaged as a self-contained Windows x64 exe serving the web UI | Shows C# and JavaScript, each doing what it is best at; ML stays in Python's ecosystem; ONNX Runtime gives real deployed inference in C#; web 3D is mature; one exe is easy to demo | Two toolchains plus a build/packaging step; features must match in Python and C# |
| B. Avalonia desktop app in C# only | Single language, native desktop feel | No JavaScript on show; weak 3D story; no good path to training the model in C# |
| C. Python FastAPI backend with a web front end | Fastest for ML; one backend language | No C# at all, which the JD asks for; packaging Python into a clean exe is clumsy |
| D. Unity | C# and strong 3D | Reads as a game, heavy runtime, poor fit for dashboards and tables; not a business tool |
| E. WPF | Mature C# desktop UI | Windows-only, so it cannot be developed or run on the owner's Mac; 3D and dashboards are laborious |

## Decision
Option A: Python trains the model and exports ONNX; ASP.NET Core on .NET 10 LTS runs it with ONNX Runtime and pushes engine state over SignalR; a React + React Three Fiber front end renders the dashboard and 3D twin; the result is published as a self-contained Windows x64 executable that serves the web UI locally.

## Why this is the best choice here
The JD asks for C# and JavaScript and for deployed analytics. A splits the work so both languages carry real weight and the model is actually deployed, not just notebooked. It keeps ML in Python, where training tools are strongest, and uses ONNX as a neutral hand-off. It is the only option that works end to end on a Mac for development while still producing a Windows executable. B and E fail on JavaScript or on the Mac. C fails on C#. D fails on tone and weight.

## Trade-offs we accept
- Two toolchains (Python, .NET) and Node for the web build, so more setup.
- Feature engineering exists twice. The risk of drift is controlled by a parity test: features and predictions must match within 1e-4.
- We can cross-publish the Windows exe from the Mac but cannot fully run-test it there; a Windows check is needed before the demo.

## How we would revisit it
If the parity test becomes a recurring time sink, move feature computation into the ONNX graph. If the Windows exe cannot be verified before submission, fall back to running the server with `dotnet run` and documenting that.
