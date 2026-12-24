// Wire types of the Engine Twin API, written by hand from the C# records (one source file per group, named below).
// Property names are camelCase (the ASP.NET Core and SignalR default). Statuses are strings on the wire, typed here as
// unions so a typo fails the build. Keep this file in step with the C# DTOs: it is the only place they are mirrored.

// ---- Shared enums (strings on the wire) ------------------------------------------------------------------------

/** Engine health band (ADR-0013). "Serviced" only while an engine waits to restart with no replacement (ADR-0021). */
export type EngineStatus = 'Healthy' | 'Watch' | 'Critical' | 'Serviced'

/** Component ids of components.json (ADR-0011). Component health is indicative. */
export type ComponentId = 'Fan' | 'Lpc' | 'Hpc' | 'Combustor' | 'Hpt' | 'Lpt' | 'Nozzle'

/** Maintenance priority (Core MaintenancePlanner.ServicePriority). */
export type ServicePriority = 'Immediate' | 'High' | 'Medium' | 'Low'

/** Sensor ids s1..s21 of C-MAPSS. */
export type SensorId = `s${number}`

// ---- Live fleet (server/src/EngineTwin.Api/Replay/Dtos.cs) ---------------------------------------------------------

/**
 * SignalR "snapshot" message and GET /api/fleet: the current state only, never history (ADR-0018), plus the maintenance
 * plan of the same tick (ADR-0034), so the browser needs no request per tick.
 */
export interface FleetSnapshot {
  tick: number
  /** ISO 8601, UTC. */
  time: string
  speed: number
  tickIntervalMs: number
  counts: StatusCounts
  /** One entry per engine, in engine-id order. */
  engines: EngineSnapshot[]
  /** Service events of THIS tick only (ADR-0021). Usually empty. */
  events: ServiceEvent[]
  /** The ranked service schedule of the engines running at this tick; maintenance.tick equals tick (ADR-0034). */
  maintenance: MaintenancePlan
}

export interface StatusCounts {
  healthy: number
  watch: number
  critical: number
  serviced: number
}

/** "Engine engineId was serviced; engine replacedBy took its place." */
export interface ServiceEvent {
  type: 'Serviced'
  engineId: number
  cycle: number
  replacedBy: number
  replacementCycle: number
}

/** One engine inside the snapshot. */
export interface EngineSnapshot {
  id: number
  cycle: number
  totalCycles: number
  /** Predicted RUL in cycles, 1 decimal, within [0, rulCap]. */
  rul: number
  /** At the model's cap: "no degradation visible yet", not a measured value (ADR-0005). */
  rulAtCap: boolean
  /** 0 to 100, 1 decimal. */
  health: number
  status: EngineStatus
  /** Component health 0 to 100 by id. Indicative (ADR-0011). */
  components: Record<ComponentId, number>
  newAnomalies: NewAnomaly[]
}

export interface NewAnomaly {
  sensor: SensorId
  symbol: string
  component: ComponentId
  cycle: number
  z: number
}

/** GET /api/engines/{id}. */
export interface EngineDetail {
  id: number
  /** False: the engine was serviced out of the fleet and this is its final state (ADR-0039). */
  inFleet: boolean
  cycle: number
  totalCycles: number
  lifecycle: number
  status: EngineStatus
  rul: number
  rulAtCap: boolean
  /** Ground truth from RUL_FD003.txt; for charts only. */
  trueRul: number
  health: number
  rulScore: number
  anomalyPenalty: number
  componentDisclaimer: string
  components: ComponentDetail[]
  activeAnomalies: ActiveAnomaly[]
  recommendation: ServiceRecommendation | null
  sensors: Record<SensorId, number>
}

export interface ComponentDetail {
  id: ComponentId
  name: string
  /** "RootCause" or "Derived" (ADR-0015). */
  role: string
  score: number
  status: EngineStatus
  drift: number
  sensors: SensorDrift[]
}

export interface SensorDrift {
  sensor: SensorId
  symbol: string
  weight: number
  z: number
}

export interface ActiveAnomaly {
  sensor: SensorId
  symbol: string
  component: ComponentId
  components: ComponentId[]
  firstCycle: number
  cycle: number
  z: number
}

/** One line of the maintenance schedule. */
export interface ServiceRecommendation {
  rank: number
  engineId: number
  currentCycle: number
  predictedRul: number
  serviceCycle: number
  cyclesUntilService: number
  daysUntilService: number
  /** ISO 8601. */
  serviceDate: string
  priority: ServicePriority
  status: EngineStatus
  health: number
  reason: string
  affectedDerived: ComponentId[]
}

/** The snapshot's `maintenance` field, and the answer of GET /api/maintenance (used for the CSV export, ADR-0034). */
export interface MaintenancePlan {
  tick: number
  time: string
  safetyMarginCycles: number
  cyclesPerDay: number
  items: ServiceRecommendation[]
}

/** GET /api/engines/{id}/history and hub GetHistory: columnar, index i is cycle cycles[i]. Starts at cycle 1 (ADR-0024). */
export interface EngineHistory {
  id: number
  lifecycle: number
  cycles: number[]
  rul: number[]
  trueRul: number[]
  health: number[]
  sensors: Partial<Record<SensorId, number[]>>
}

/**
 * GET /api/engines/{id}/baseline (ADR-0036): the engine's own healthy statistics, the ones the anomaly rule measures
 * against (ADR-0012). The Engine page shades mean +/- zThreshold x std and marks cycles outside it.
 */
export interface EngineBaseline {
  id: number
  /** Cycles averaged: the first 20 of this life. */
  baselineCycles: number
  /** A cycle is out of range when |z| is at least this (3). */
  zThreshold: number
  sensors: SensorBaseline[]
}

/** `std` is the EFFECTIVE std (floored at the sensor's recording resolution): the divisor of every z-score. */
export interface SensorBaseline {
  sensor: SensorId
  symbol: string
  description: string
  units: string
  mean: number
  std: number
}

/** POST /api/replay/speed answer. */
export interface SpeedResult {
  speed: number
  tickIntervalMs: number
  minSpeed: number
  maxSpeed: number
}

/** GET /api/model. */
export interface ModelCard {
  model: ModelInfo
  /** ml/artifacts/metrics.json as written by training; null if the server did not find it. Shape owned by ml/. */
  metrics: ModelMetrics | null
  inference: InferenceStats
  health: HealthInfo
}

export interface ModelInfo {
  file: string
  type: string
  featureCount: number
  window: number
  rulCap: number
  inputName: string
  outputName: string
}

/** The keys of metrics.json the dashboard reads; everything else stays untyped on purpose (ml/ owns the file). */
export interface ModelMetrics {
  selected_model?: string
  summary?: string
  [key: string]: unknown
}

/** Rolling latency of the per-tick ONNX call, in milliseconds; null before the first tick. */
export interface InferenceStats {
  windowSize: number
  samples: number
  totalCalls: number
  /** Rows scored by the timed per-tick calls since start (one row = one engine at one cycle): "predictions served". */
  totalPredictions: number
  p50Ms: number | null
  p95Ms: number | null
  lastMs: number | null
  maxMs: number | null
  fleetSize: number
  measured: string
}

export interface HealthInfo {
  healthyMin: number
  watchMin: number
  safetyMarginCycles: number
  cyclesPerDay: number
}

/** "RootCauseCandidate" (Fan, HPC in FD003) or "Derived" (moves when a root cause degrades). ADR-0015. */
export type ComponentRole = 'RootCauseCandidate' | 'Derived'

/** GET /api/components: names and roles from components.json (Replay/Dtos.cs ComponentsDto). Read once. */
export interface ComponentsInfo {
  /** The "indicative" sentence to show beside component health (ADR-0011). */
  disclaimer: string
  /** All seven, in gas-path order. */
  components: ComponentInfo[]
}

export interface ComponentInfo {
  id: ComponentId
  /** Short name: "HPC", "Nozzle/Bypass". */
  name: string
  /** Long name: "High-pressure compressor". */
  label: string
  role: ComponentRole
}

// ---- Troubleshooting (server/src/EngineTwin.Api/Troubleshooting/TroubleshootDtos.cs) -----------------------------

export interface TroubleshootSession {
  sessionId: string
  engineId: number
  component: ComponentId
  title: string
  status: 'InProgress' | 'Complete'
  asOfCycle: number
  autoAnswered: number
  /** Illustrative content, not an OEM procedure. Show it with the session. */
  disclaimer: string
  steps: TroubleshootStep[]
  pending: TroubleshootPendingStep | null
  outcome: TroubleshootOutcome | null
}

export interface TroubleshootStep {
  nodeId: string
  check: string
  why: string
  expected: string
  answer: 'yes' | 'no'
  source: 'Data' | 'Technician'
  evidence: string | null
}

export interface TroubleshootPendingStep {
  nodeId: string
  check: string
  why: string
  expected: string
}

export interface TroubleshootOutcome {
  nodeId: string
  action: string
  urgency: 'Monitor' | 'Inspect' | 'Service'
}

// ---- Hub contract (server/src/EngineTwin.Api/Replay/FleetHub.cs) ---------------------------------------------------

/** Server-to-client event names. Pinned with [HubMethodName] on the server. */
export const HubEvents = { snapshot: 'snapshot' } as const

/** Client-to-server method names. */
export const HubMethods = { getHistory: 'GetHistory' } as const
