# ADR-0058: PDF creation and modification dates come from the injected clock

- **Date:** 2026-12-25
- **Status:** Accepted

## Context
The test that builds the same report twice and compares the bytes failed whenever the second changed between the builds. The builder's clock was already injected, but QuestPDF filled the PDF's `CreationDate` and `ModifiedDate` from the system clock. The comparison had to become deterministic without becoming weaker, and real reports had to keep their real time.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Set both dates from the builder's `TimeProvider` | One clock for the header and the metadata. The existing fixed test clock is enough, with no test-only switch. Every byte is still compared | Production code changes, though only where the time is read from |
| B. A test-only option for fixed metadata | Production path untouched | A switch that exists only for tests, and the tested path differs from the shipped one |
| C. Strip the date fields before comparing | No production change | The test has to parse PDF internals and would ignore any other difference inside what it strips |

## Decision
Option A: `EngineReportBuilder.Build` passes `DocumentMetadata { CreationDate, ModifiedDate }` with the time it already reads for the header.

## Why this is the best choice here
The builder's stated rule is that the clock is the only thing it reads itself. This makes that true. Production injects `TimeProvider.System`, so its dates stay real. The test now waits 1.1 s between the two builds, so a new read of the system clock would fail every run instead of now and then.

## Trade-offs we accept
The suite is about a second slower. The dates are written from the UTC time the builder reads, not from the machine's local time.

## How we would revisit it
If QuestPDF adds another run-dependent field (the delayed comparison would fail), set that field too.
