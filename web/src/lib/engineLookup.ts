// What the Engine page shows for the id in its address (ADR-0050). The snapshot and this session's departures answer for
// most ids; for the rest only GET /api/engines/{id} knows whether the engine left before the page was loaded (it then
// has a final state, ADR-0039) or was never there. Until something has answered, the page is loading: it never says
// "not in the fleet" on a guess. Pure, so it is tested without a browser (engineLookup.test.ts). Used by EnginePage.
import type { EngineDetail, EngineSnapshot } from '../api/types'
import type { Departure } from '../state/departures'

/** The API's answer about one id: its detail, or that there is no such engine (404). */
export type EngineAnswer = { id: number; detail: EngineDetail } | { id: number; detail: null }

export type EngineLookup =
  | { kind: 'loading' }
  /** `departure` is set when the engine has left the fleet: the page shows its final state. */
  | { kind: 'found'; engine: EngineSnapshot; departure: Departure | undefined }
  | { kind: 'absent' }

export interface LookupInput {
  id: number
  /** The first snapshot has arrived. */
  ready: boolean
  /** The engine in the latest snapshot, if it is running. */
  live: EngineSnapshot | undefined
  /** Recorded when it left while this page was open (departures.ts). */
  departed: Departure | undefined
  /** Null until the API has answered. It may still hold the answer for the id shown before. */
  answer: EngineAnswer | null
}

export function lookUpEngine({ id, ready, live, departed, answer }: LookupInput): EngineLookup {
  if (!ready) return { kind: 'loading' }
  if (live) return { kind: 'found', engine: live, departure: undefined } // wins: an engine can rotate back in
  if (departed) return { kind: 'found', engine: departed.engine, departure: departed }
  if (answer === null || answer.id !== id) return { kind: 'loading' }
  if (answer.detail === null) return { kind: 'absent' }
  // In the fleet by the API's account but not yet in our snapshot: it has just joined, and the next tick brings it.
  if (answer.detail.inFleet) return { kind: 'loading' }
  const departure = departureFromDetail(answer.detail)
  return { kind: 'found', engine: departure.engine, departure }
}

/**
 * The departure record of an engine that left before this page was loaded, from the final state the API kept. The API's
 * detail does not say who replaced it, so there is no event.
 */
export function departureFromDetail(detail: EngineDetail): Departure {
  const { id, cycle, totalCycles, rul, rulAtCap, health, status } = detail
  const components = Object.fromEntries(detail.components.map((c) => [c.id, c.score])) as EngineSnapshot['components']
  return {
    engine: { id, cycle, totalCycles, rul, rulAtCap, health, status, components, newAnomalies: [] },
    plan: detail.recommendation,
    event: null,
  }
}
