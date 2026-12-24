// Engines that left the fleet while this browser session was watching (ADR-0039). The snapshot carries a Serviced event
// for one tick only and drops the engine at once (ADR-0021), so the last-known engine and its plan line have to be taken
// from the snapshot BEFORE. Applied by fleetStore.applySnapshot, read by EnginePage to keep a serviced engine's page open.
// An id that is in neither the snapshot nor here was never seen in this session. Tested in departures.test.ts.
import type { EngineSnapshot, FleetSnapshot, ServiceEvent, ServiceRecommendation } from '../api/types'

export interface Departure {
  /** The engine as last seen in the fleet. */
  engine: EngineSnapshot
  /** Its line in the maintenance plan of that same tick; null if it had none. */
  plan: ServiceRecommendation | null
  /** Who replaced it and when. Null when the event was not seen: the connection was down, or the page was loaded later
   *  and the record was built from the API's answer (lib/engineLookup.ts). */
  event: ServiceEvent | null
}

/** Last departure per engine id. Bounded by the number of engine ids in the dataset (100). */
export type Departures = Record<number, Departure>

/**
 * Adds every engine that is in `previous` but not in `next`, and forgets one that has rotated back in (it is live again).
 * Returns the same object when nothing changed, so selectors stay stable on the many ticks without a swap.
 */
export function recordDepartures(departures: Departures, previous: FleetSnapshot | null, next: FleetSnapshot): Departures {
  const live = new Set(next.engines.map((e) => e.id))
  const gone = previous?.engines.filter((e) => !live.has(e.id)) ?? []
  const back = Object.keys(departures).map(Number).filter((id) => live.has(id))
  if (gone.length === 0 && back.length === 0) return departures

  const result = { ...departures }
  for (const id of back) delete result[id]
  for (const engine of gone) {
    result[engine.id] = {
      engine,
      plan: previous?.maintenance.items.find((i) => i.engineId === engine.id) ?? null,
      event: next.events.find((e) => e.engineId === engine.id) ?? null,
    }
  }
  return result
}
