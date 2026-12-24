# ADR-0051: Ship a self-contained Windows zip, built and released by GitHub Actions from a tag

- **Date:** 2026-12-25
- **Status:** Accepted

## Context
The JD asks for deployed analytics, and ADR-0001 already chose Windows x64 as the target. Someone on the panel should be able to download the demo and run it without installing anything or knowing the stack. Development happens on a Mac, so the Windows build cannot be run where it is written. The replay needs two C-MAPSS files that are not in git (ADR-0002).

## Options considered
| Option | For | Against |
|---|---|---|
| Self-contained single-file exe, with `wwwroot/`, model, JSON and data beside it, in a zip | Unzip and run; no runtime, installer or admin rights; contents can be inspected | Large download; unsigned, so SmartScreen warns |
| Framework-dependent publish | Much smaller | The user must first install the ASP.NET Core 10 runtime |
| Installer (MSI, MSIX or Inno Setup) | Start-menu entry, uninstall | Another tool to learn and maintain; an unsigned installer warns too; nothing here needs installing |
| Docker image | Same build everywhere | Needs Docker on the reader's computer, and does not give the Windows program that was asked for |
| Hosted web deployment | Nothing to download | Not what was asked; adds hosting, a public endpoint and running cost |
| Everything embedded in one file (web app and data as resources) | A single file to copy | Custom resource loading in code, and the data and attribution become invisible to the reader |
| Trimming the exe | Smaller download | SignalR, JSON and minimal APIs use reflection; a trimming mistake would appear only at run time on Windows |

## Decision
- `dotnet publish` for `win-x64`, self-contained and single-file, with the native libraries inside the exe, ReadyToRun (ADR-0049) and no trimming. The exe is `EngineDigitalTwin.exe` (the assembly name changed; namespaces did not).
- `server/packaging/Package.targets` copies `web/dist` to `wwwroot/` and, with `-p:PackageZip=true`, adds the FD003 test files in `cmapss/`, writes `ATTRIBUTION.txt` from the licences of the installed packages, and zips.
- The API serves the web app from the same origin, and in Production listens on `http://localhost:5080`, logs that address and, on Windows, opens it in the default browser.
- A tag `v*` runs `.github/workflows/release.yml`: fetch the data from NASA and check its hashes, run all tests, publish, **start the exe and check it**, then create the release in a separate job that alone may write to the repository.

## Why this is the best choice here
- "Unzip, double-click" is the shortest path from the release page to the dashboard.
- One origin means no CORS and one port, as ADR-0001 planned.
- MSBuild and Node are already required to build the project, so packaging adds no tool.
- The smoke test on a Windows runner is the only way this project can run its Windows build before a reader does.
- Listening on localhost only keeps the demo, which has no sign-in, off the network.

## Trade-offs we accept
- The zip measured 75.3 MB and the exe inside it 167.1 MB (`docs/performance.md`).
- The native libraries are unpacked to a cache folder on first start, which is slower once and which some antivirus software dislikes.
- The exe is not signed; SmartScreen warns. Signing needs a paid certificate.
- **Data licence:** NASA's portal lists C-MAPSS as "License not specified". The zip redistributes two of its files with a citation and that statement, but no permission is on record. If NASA or the owner objects, delete the release and ship without `cmapss/`, telling users to download the data (the app already says where to put it).
- The release depends on NASA's download address. A move or a changed file fails the workflow; it does not ship different data.
- The workflow pins actions to major versions, not commits. npm is locked by its lock file; NuGet pins the direct packages only.

## How we would revisit it
Sign the exe if it is ever handed to people who cannot accept the warning. Add an installer if it needs to run as a service. Drop the bundled data if its redistribution is questioned.

## Windows run (added 2026-12-25)
The Windows build has now run on Windows: release workflow run #1 (a manual `workflow_dispatch` run of commit `c8a8764`) passed on `windows-latest` in 6m56s, including the smoke test (the exe starts, `/health` is ok, `/api/fleet` returns 20 engines, `/` and `/twin` serve the app and its JavaScript bundle, `report.pdf` is a valid PDF) and the real-data tests. The PDF check reads the file's `%PDF-` header. The smoke test sends HTTP requests only, so no page was drawn and SmartScreen did not come into it. The 3D page has not been tested on Windows graphics hardware. The run was a manual one, so it created no release.
