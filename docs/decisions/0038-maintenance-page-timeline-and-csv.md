# ADR-0038: Maintenance page: 14-day timeline by local day, priority outside the status colours, CSV built in the browser

- **Date:** 2026-12-23
- **Status:** Superseded by ADR-0040 (the priority colours only)

## Context
The Maintenance page shows when each engine needs service. The plan (ADR-0034) arrives in every snapshot. Three choices needed settling: how to group by day, how to colour priority, and how to export CSV.
The planner turns a replay clock into dates: a cycle is a fixed number of hours (`CyclesPerDay` in the plan), and `serviceDate` is a calendar date-time. Priority (Immediate, High, Medium, Low) is related to, but not the same as, health status (Healthy, Watch, Critical).

## Options considered
| Option | For | Against |
|---|---|---|
| Grouping: local calendar day of `serviceDate`, counted from the day of the snapshot time | Reads as "Today, Tomorrow, Thu 24 Dec" | Depends on the browser time zone for items near midnight |
| Grouping: UTC day | Same answer everywhere | A late-evening local service lands on the wrong label for most viewers |
| Grouping: 24-hour buckets from now | No time zone | Not calendar days; "Tomorrow" would not mean tomorrow |
| Priority colour: status colours (red, amber, green) | Familiar | Status already uses them; two meanings for one colour, and the project rules says status is never carried by colour alone |
| Priority colour: the four chart series slots (violet, teal, amber, magenta) plus an icon and a word | Distinct from status; slot order is the validated adjacency order in `docs/design-system.md` | Less instantly "urgent" than red; mitigated by the word and icon |
| CSV: build in the browser from the plan on screen | No server work; the file matches the table | The file is the plan of the click, not of the server's last tick |
| CSV: `GET /api/maintenance` on click, then build | The endpoint that was kept in ADR-0034 gets a real user; the file is a clean server copy | One request per click |
| CSV: a server CSV endpoint | Single source | A new endpoint and format for a file nobody else reads |

## Decision
- Days are local calendar days of `serviceDate`, counted from the day of the snapshot's `time`, so the replay clock and the dates agree. Items due within 14 days (today plus 13) are drawn; the rest are counted in a footer ("N more later than 14 days"). Days with no service are skipped in the list and kept as empty columns in the bar chart so spacing stays true. Already-due items fall on "Today".
- Priority is shown by `PriorityPill` (icon and word) and the chart slots 1 to 4 in the order Immediate, High, Medium, Low. The same order is the stack order. The "Show data" table carries the words.
- CSV: on click, one `GET /api/maintenance`, then `lib/csv.ts` builds RFC 4180 text (quotes doubled, CRLF, a header row, a UTF-8 BOM so Excel reads it correctly) and downloads `maintenance-plan-tick-<tick>.csv`. A failed request shows an inline error and no file.

## Why this is the best choice here
- Panel viewers will read "Today" and "Thu 24" literally; local days answer that. The boundary case is tested (`maintenanceTimeline.test.ts`).
- Keeping priority out of the status palette stops a "Low priority, Critical status" engine from showing red twice with two meanings.
- The click-time fetch gives the export a defined source, and ADR-0034 kept that endpoint for this purpose.

## Trade-offs we accept
- The grouping depends on the browser's time zone. Near midnight, two viewers in different zones can see an engine on different days.
- The exported plan can differ by a tick or two from the table the user last looked at.
- The plan is an estimate from a point prediction with no interval; the card caption says so.

## How we would revisit it
If panel members compare screens across time zones, switch to a fixed zone shown in the caption. If priority has to read as urgency at a glance, revisit the colour decision with a contrast and colour-blindness check.
