// The REST data of one open engine (ADR-0035), used by the Engine page and the 3D twin (step 9); each piece on its own polling rhythm through usePolled:
//   detail   : GET /api/engines/{id}        every 2 s  (which sensors belong to which component, active anomalies)
//   history  : GET /api/engines/{id}/history every 2 s  (the cycles in the TopBar range: RUL, true RUL and the sensors
//              of the selected component, so the RUL chart and the sensor charts share one request)
//   baseline : GET /api/engines/{id}/baseline every 30 s (constant for a life; polled only so a 409 "not enough cycles
//              yet" or a restart heals itself)
// `final` = the engine has left the fleet (ADR-0039): the server keeps answering with its final state, which cannot
// change, so each piece is fetched once more (up to the last cycle) and polling stops.
// `id` null = no engine to ask about (the twin page before the first snapshot, or an unknown id): nothing is requested.
// The Engine page remounts per engine. The twin page does not (its WebGL canvas must survive), so after a switch the last
// answer may still be for the previous engine: it checks `data.id`.
// The live header and component bars do not use this: they read the SignalR snapshot (fleetStore), tick by tick.
import { useMemo } from 'react'
import { getBaseline, getEngine, getHistory } from '../../api/client'
import type { EngineBaseline, EngineDetail, EngineHistory, SensorId } from '../../api/types'
import { usePolled, type Polled } from '../../lib/usePolled'

/** Polling interval of detail and history. At 20x a cycle lasts 37 ms, so charts trail by up to this much (ADR-0035). */
export const DATA_REFRESH_MS = 2_000
const BASELINE_REFRESH_MS = 30_000

export interface EngineData {
  detail: Polled<EngineDetail>
  history: Polled<EngineHistory>
  baseline: Polled<EngineBaseline>
}

export function useEngineData(id: number | null, sensors: readonly SensorId[], last: number, final: boolean): EngineData {
  const sensorKey = sensors.join(',') // a stable dependency: the array itself is new on every render
  const sensorList = useMemo(() => (sensorKey ? (sensorKey.split(',') as SensorId[]) : []), [sensorKey])

  const detail = usePolled(useMemo(() => (id === null ? null : (signal: AbortSignal) => getEngine(id, signal)), [id]), DATA_REFRESH_MS, final)
  const history = usePolled(
    useMemo(() => (id === null ? null : (signal: AbortSignal) => getHistory(id, { sensors: sensorList, last }, signal)), [id, sensorList, last]),
    DATA_REFRESH_MS,
    final,
  )
  const baseline = usePolled(useMemo(() => (id === null ? null : (signal: AbortSignal) => getBaseline(id, signal)), [id]), BASELINE_REFRESH_MS, final)
  return { detail, history, baseline }
}
