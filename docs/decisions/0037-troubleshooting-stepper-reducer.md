# ADR-0037: Troubleshooting stepper: server owns the walk, a reducer owns what the panel shows

- **Date:** 2026-12-23
- **Status:** Accepted

## Context
The server already runs guided troubleshooting (step 6): `GET /api/troubleshoot/{engineId}/{component}` starts a session, answers the steps the sensor data can answer, and stops at the first step a person must answer; `POST /api/troubleshoot/{sessionId}/answer {answer, nodeId}` answers it. The session is a snapshot frozen at the cycle where it started. The panel must show the steps with their evidence, ask Yes or No, and end on a recommended action. Awkward cases: the user changes component while a request is in flight; a double click; a session that has expired (404) or a stale `nodeId` (409).

## Options considered
| Option | For | Against |
|---|---|---|
| A. A pure reducer (`lib/troubleshoot.ts`) with a key per walk; the component dispatches and calls the API | The awkward cases are plain functions with unit tests. A late answer for an old walk is dropped by key | A little more code than `useState` |
| B. `useState` flags in the component | Short | Races (a slow answer from the previous component overwrites the new one) are handled with refs and are hard to test |
| C. Run the decision tree in the browser | No sessions | A second copy of the tree and of the evidence rules; the server version is the tested one |
| D. Add the walk to the global store | Survives navigation | State that nobody else reads; a stale session after the engine changes |

## Decision
Option A. The key is `<engine>:<component>:<n>`. `start` begins a walk, `started` and `answered` are applied only if their key is current, `answer` is accepted only in the `ready` phase (a second click while `answering` does nothing, and the buttons are disabled), and `failed` keeps the steps on screen next to the error. Changing engine or component resets the walk. If a request fails while a walk is in progress (an expired session is a 404, a stale step a 409), the steps stay on screen with the error and a "Start again" button (`mustRestart`). Each answer sends the pending `nodeId` so the server can reject a stale click.

The panel shows, per step: the question, a badge "Answered from sensor data" with the evidence sentence the server wrote, or "Answered by the technician", and a "Why this step" disclosure. The outcome card shows the urgency and the action. A caption says "frozen as of cycle N" because the data has moved on while the person was answering. The disclaimer from the server is printed under the panel.

## Why this is the best choice here
- The JD asks for guided troubleshooting; a panel that explains why a step was answered by data is the part a reviewer can verify.
- Races are real here: the page re-renders every tick, and the component selector shares state with the health bars.

## Trade-offs we accept
- The walk is not kept when the user leaves the page.
- Evidence is as of the session's cycle, not live. This is deliberate: a decision path that changes under the person is worse than a stale one, and the caption says so.
- The tree content is generic guidance for a simulated turbofan, not an OEM procedure; the disclaimer says it.

## How we would revisit it
If sessions should survive a reload, persist the session id in the URL and re-read the session from the server.
