# ADR-0023: QuestPDF (Community licence) for the engine report, with charts drawn as SVG

- **Date:** 2026-12-22
- **Status:** Superseded by ADR-0024 (only the trade-off "History is only what the replay has recorded": history is now back-filled from cycle 1 and 500 cycles are kept)

## Context
`GET /api/engines/{id}/report.pdf` must return a one-engine report: header with engine id and generated time, health and RUL summary, status, component table, anomaly list, maintenance recommendation, two small charts, and a footer with model metrics and the dataset disclaimer. It runs inside the C# service (the JD asks for C# and deployed analytics), which ships as a self-contained Windows executable (ADR-0001) and is developed on a Mac. It has to work offline.

## Options considered
Only QuestPDF was built and run. The other options are compared from their documentation and licences; none was prototyped here.

| Option | For | Against |
|---|---|---|
| A. QuestPDF, Community licence | Code-first fluent C# layout (tables, page flow, headers and footers, page numbers, keep-together). Rendering is bundled (its own Skia build, with Lato embedded), so no browser, no system fonts and no extra native package to ship. Works the same on macOS and Windows | Not OSI open source: a licence has to be chosen in code, and the Community licence has eligibility rules (below). No raw canvas element in the version used, so charts are SVG |
| B. PDFsharp and MigraDoc | MIT licence, no eligibility question | Lower-level or older document model; charts must be drawn by hand; font handling outside Windows needs extra setup (not tried here) |
| C. iText | Very capable | AGPL (the source of the whole service would have to be offered to its users) or a paid licence; a bad fit for a demo that may be shown to an employer |
| D. HTML to PDF with a headless browser (Playwright or Puppeteer) | Reuses the web look and the React charts | A full browser engine must ship inside the single self-contained executable; start-up and memory cost per report; breaks the offline, one-file story |
| E. Generate the PDF in the browser (for example jsPDF) | No server work | The brief asks for a C# endpoint; the data (plan, anomalies, metrics) would have to be re-fetched and re-assembled in JavaScript; no PDF for a script or a link |

Charts:

| Option | For | Against |
|---|---|---|
| C1. A small pure C# function that writes an SVG string, drawn by QuestPDF's `Svg` element | Pure and unit-tested. No new dependency. No text in the SVG, so no font question for the SVG renderer; titles, ranges and legends are ordinary PDF text beside it | A hand-written chart: only lines, guides and a frame |
| C2. QuestPDF's canvas element with SkiaSharp | What the brief suggested | The QuestPDF version in use (2026.9.2) has no public canvas element: its API lists `Svg` and its own Skia types. Adding SkiaSharp would put two Skia builds in the process |
| C3. A chart library (ScottPlot, OxyPlot, ECharts server-side) | Richer charts | A dependency for two small line charts; a second rendering stack to ship |

## Decision
Option A with C1. `ReportLicense.EnsureCommunity()` sets `QuestPDF.Settings.License = LicenseType.Community` at start-up and in `EngineReportBuilder`'s static constructor, with a comment on the terms. `LineChartSvg.Render` draws the two charts (predicted vs true RUL; engine health with the 70 and 40 band lines) as SVG; `EngineReportBuilder.Build` lays out an A4 page. `ReportMetrics.From` reads the footer figures from `metrics.json` at run time (never retyped, the project rules). The page colour is set to white explicitly, because some viewers draw an unset page as transparent.

## Why this is the best choice here
- It is the only option that gives page flow, tables and footers in plain C#, with no browser and no licence copyleft. The report is built by pure inputs (state, plan, history, metrics) and a clock, so it is deterministic and tested without HTTP (`EngineReportBuilderTests`).
- Measured in one run on a Mac (Apple M1) against the real replay, `dotnet run -c Release`, five requests for the same engine with 90 history points: 13.4 ms for the first, 7.4 to 9.0 ms for the next four, 79,069 bytes each, one page (`curl -w %{time_total}`; localhost, so no network). The sample is `docs/img/sample-report.pdf`.
- The layout keeps the "Trends" heading and both charts together (`ShowEntire`), so an engine with many anomalies moves them to page 2 instead of splitting them. Before that fix, a live engine with 13 anomalies put the charts on page 2 under an orphaned heading; it was fixed afterwards and that engine was not rendered again. `EngineReportBuilderTests` builds a report with a plan and a history, with neither, with a one-point history and for a Serviced engine.

## Licence terms, as read from the package
QuestPDF's `LICENSE.md` (the package's own file, version 3.0, effective 6 July 2026) says the Community licence is free for, among others: individuals using it for personal projects (including commercial ones, under an annual gross-revenue ceiling) and for learning or evaluation; charities; publicly funded academic institutions; OSI-licensed open-source projects; and organisations with annual gross revenue under USD 1,000,000. It says **publicly traded companies and public-sector bodies (other than academic institutions) are not eligible, whatever their revenue**, and that "Code generated by an AI coding tool or agent on behalf of an organisation is treated as written by a Developer of that organisation". Use beyond that needs a paid Professional or Enterprise licence before production use.

This repository is a personal learning and portfolio demo, written by an individual, so the Community licence is the category that applies to it as it stands. The comment in `ReportLicense.cs` says the same. This is a reading of the file, not legal advice; the owner should read `LICENSE.md` once and decide.

## Trade-offs we accept
- **The licence follows the code.** If the demo were adopted by a publicly traded company, that company would need a paid licence or would have to replace `EngineReportBuilder` (the rest of the service does not depend on QuestPDF; only `Reports/` and one endpoint use it). The report builder is small enough to swap for option B in a day.
- **Charts are simple.** No axes labels inside the image, no tooltips (it is a PDF). Titles, range and legend are in the surrounding text. Values outside the vertical range are clamped to the edge, so a wild value cannot leave the box.
- **History is only what the replay has recorded.** `FleetState` keeps the last 200 cycles per engine, and only from the moment an engine joins the fleet. An engine that just rotated in (ADR-0021) has a short history, so its charts are short: one sample engine showed two points. The report says which cycles are drawn ("cycles 70 to 159"). Back-filling history on join would need one extra batched prediction per join; it is not done.
- **True RUL appears in the report.** It is labelled "dataset ground truth ... for comparison in this replay only". It is a replay artefact; a report for a real engine would not have it.
- **A live snapshot, not an archive.** Each request renders the engine as it is now (`Cache-Control: no-store`). Nothing is stored, so two reports of the same engine differ.
- **Fonts.** QuestPDF's embedded Lato is used. Greek letters and other non-Latin symbols are avoided on purpose ("std", not a sigma sign), because glyph coverage was not checked.
- **Layout was checked on one platform** (macOS, rendered with `sips`). It was not opened in a Windows PDF reader.

## How we would revisit it
If the licence stops fitting (a different owner or employer), switch to PDFsharp and MigraDoc and keep `ReportContext`, `ReportMetrics` and `LineChartSvg` (rasterise or redraw the charts). If the panel wants richer charts, move to option C3 for the charts only. If reports must be archived or compared, store the PDF with its generated time and the state it was built from.
