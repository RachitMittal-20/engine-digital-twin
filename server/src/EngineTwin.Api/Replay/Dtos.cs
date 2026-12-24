using System.Text.Json;

namespace EngineTwin.Api.Replay;

// Wire shapes of the live API (ADR-0018, ADR-0034). Plain records with string statuses, so the JSON needs no enum converters
// and the TypeScript client (web/src/api/types.ts) can mirror them one to one. Built from Core types by FleetMapper.
// Property names go out in camelCase (the ASP.NET Core and SignalR default).

/// <summary>
/// The compact message pushed to every dashboard each tick (SignalR "snapshot") and returned by GET /api/fleet.
/// It holds the CURRENT state only, never history (ADR-0018), plus the maintenance plan of the same tick (ADR-0034).
/// </summary>
/// <param name="Tick">0 for the opening state, then 1, 2, ...</param>
/// <param name="Time">Server time of the tick (UTC).</param>
/// <param name="Speed">Replay speed multiplier in effect.</param>
/// <param name="TickIntervalMs">Milliseconds until the next tick at that speed.</param>
/// <param name="Counts">Engines per status, so the dashboard header needs no counting.</param>
/// <param name="Engines">One entry per engine, in engine-id order.</param>
/// <param name="Events">Service events of THIS tick only: an engine finished and another took its slot (ADR-0021). Empty on most ticks.</param>
/// <param name="Maintenance">The ranked service schedule of the engines running at this tick, the same object as GET /api/maintenance
/// (so its Tick and Time repeat the snapshot's). About 6 kB for 20 engines, which is why it travels with the snapshot: the
/// browser then needs no request per tick (ADR-0034).</param>
public sealed record FleetSnapshotDto(
    long Tick,
    DateTimeOffset Time,
    double Speed,
    double TickIntervalMs,
    StatusCountsDto Counts,
    IReadOnlyList<EngineSnapshotDto> Engines,
    IReadOnlyList<ServiceEventDto> Events,
    MaintenanceDto Maintenance);

/// <summary>
/// "Engine <see cref="EngineId"/> was serviced; engine <see cref="ReplacedBy"/> took its place" (ADR-0021). Pushed once, in
/// the snapshot of the tick when it happened, so a dashboard can show a toast or a log line.
/// </summary>
/// <param name="Type">Always "Serviced" today; a string so other event kinds can be added without a breaking change.</param>
/// <param name="EngineId">The engine that left the fleet.</param>
/// <param name="Cycle">The last cycle it ran.</param>
/// <param name="ReplacedBy">The engine that joined.</param>
/// <param name="ReplacementCycle">Cycles the replacement had already run when it joined (staged, ADR-0019).</param>
public sealed record ServiceEventDto(string Type, int EngineId, int Cycle, int ReplacedBy, int ReplacementCycle);

/// <summary>Number of engines in each status. "Serviced" is non-zero only while an engine waits to restart with no replacement (ADR-0021).</summary>
public sealed record StatusCountsDto(int Healthy, int Watch, int Critical, int Serviced);

/// <summary>One engine inside the snapshot: just enough for the fleet table and the twin's colours.</summary>
/// <param name="Id">Engine id.</param>
/// <param name="Cycle">Latest cycle.</param>
/// <param name="TotalCycles">Length of this engine's test trajectory (for a progress bar).</param>
/// <param name="Rul">Predicted remaining useful life in cycles, 1 decimal, within [0, rul_cap].</param>
/// <param name="RulAtCap">True when the model sits at its cap: "no degradation visible yet", not a measured value (ADR-0005).</param>
/// <param name="Health">Engine health 0 to 100, 1 decimal.</param>
/// <param name="Status">"Healthy", "Watch", "Critical" or "Serviced".</param>
/// <param name="Components">Component health 0 to 100 by id (Fan, Lpc, Hpc, Combustor, Hpt, Lpt, Nozzle). Indicative (ADR-0011).</param>
/// <param name="NewAnomalies">Anomalies raised at this tick; empty most of the time.</param>
public sealed record EngineSnapshotDto(
    int Id,
    int Cycle,
    int TotalCycles,
    double Rul,
    bool RulAtCap,
    double Health,
    string Status,
    IReadOnlyDictionary<string, double> Components,
    IReadOnlyList<NewAnomalyDto> NewAnomalies);

/// <summary>An anomaly raised at the current tick.</summary>
public sealed record NewAnomalyDto(string Sensor, string Symbol, string Component, int Cycle, double Z);

/// <summary>GET /api/engines/{id}: everything about one engine, including per-sensor drift. Sent on request only.</summary>
/// <param name="InFleet">False when the engine was serviced out and this is its final state (ADR-0039).</param>
public sealed record EngineDetailDto(
    int Id,
    bool InFleet,
    int Cycle,
    int TotalCycles,
    int Lifecycle,
    string Status,
    double Rul,
    bool RulAtCap,
    double TrueRul,
    double Health,
    double RulScore,
    double AnomalyPenalty,
    string ComponentDisclaimer,
    IReadOnlyList<ComponentDetailDto> Components,
    IReadOnlyList<ActiveAnomalyDto> ActiveAnomalies,
    ServiceRecommendationDto? Recommendation,
    IReadOnlyDictionary<string, double> Sensors);

/// <summary>One component with its role and the sensor drift behind its score.</summary>
public sealed record ComponentDetailDto(
    string Id, string Name, string Role, double Score, string Status, double Drift, IReadOnlyList<SensorDriftDto> Sensors);

/// <summary>Signed smoothed z-score of one sensor as it counts towards a component.</summary>
public sealed record SensorDriftDto(string Sensor, string Symbol, double Weight, double Z);

/// <summary>An anomaly that is still active.</summary>
public sealed record ActiveAnomalyDto(string Sensor, string Symbol, string Component, IReadOnlyList<string> Components, int FirstCycle, int Cycle, double Z);

/// <summary>One line of the maintenance schedule (inside the snapshot, GET /api/maintenance, and inside an engine detail).</summary>
public sealed record ServiceRecommendationDto(
    int Rank,
    int EngineId,
    int CurrentCycle,
    double PredictedRul,
    int ServiceCycle,
    int CyclesUntilService,
    double DaysUntilService,
    DateTimeOffset ServiceDate,
    string Priority,
    string Status,
    double Health,
    string Reason,
    IReadOnlyList<string> AffectedDerived);

/// <summary>
/// The ranked schedule of the engines currently running. Pushed inside every snapshot (<see cref="FleetSnapshotDto.Maintenance"/>,
/// ADR-0034) and served on its own by GET /api/maintenance, which the Maintenance page's CSV export and the tests use.
/// </summary>
public sealed record MaintenanceDto(long Tick, DateTimeOffset Time, int SafetyMarginCycles, double CyclesPerDay, IReadOnlyList<ServiceRecommendationDto> Items);

/// <summary>
/// GET /api/engines/{id}/history (and the hub's GetHistory): columnar, so a sensor costs one array, not one object per
/// cycle. Every array has the same length and index i is cycle Cycles[i].
/// </summary>
public sealed record EngineHistoryDto(
    int Id,
    int Lifecycle,
    IReadOnlyList<int> Cycles,
    IReadOnlyList<double> Rul,
    IReadOnlyList<double> TrueRul,
    IReadOnlyList<double> Health,
    IReadOnlyDictionary<string, IReadOnlyList<double>> Sensors);

/// <summary>
/// GET /api/engines/{id}/baseline: the engine's own healthy baseline, the one the anomaly rule measures against
/// (ADR-0012, ADR-0036). The Engine page shades mean +/- ZThreshold x Std and marks cycles outside it.
/// </summary>
/// <param name="Id">Engine id.</param>
/// <param name="BaselineCycles">Cycles averaged (the first 20 of this life).</param>
/// <param name="ZThreshold">A cycle is out of range when |z| is at least this (3 by default).</param>
/// <param name="Sensors">The sensors the component map uses, in map order.</param>
public sealed record BaselineDto(int Id, int BaselineCycles, double ZThreshold, IReadOnlyList<SensorBaselineDto> Sensors);

/// <summary>One sensor's baseline. <paramref name="Std"/> is the EFFECTIVE std (floored at the sensor's recording resolution), the divisor of every z-score.</summary>
public sealed record SensorBaselineDto(string Sensor, string Symbol, string Description, string Units, double Mean, double Std);

/// <summary>POST /api/replay/speed body.</summary>
public sealed record SpeedRequest(double Speed);

/// <summary>POST /api/replay/speed answer.</summary>
public sealed record SpeedDto(double Speed, double TickIntervalMs, double MinSpeed, double MaxSpeed);

/// <summary>GET /api/model: what the dashboard's model card shows.</summary>
/// <param name="Model">The loaded ONNX model.</param>
/// <param name="Metrics">The content of ml/artifacts/metrics.json, untouched; null if the file was not found.</param>
/// <param name="Inference">Live latency of the batched ONNX call, measured with a Stopwatch.</param>
/// <param name="Health">Health bands and planner margin in force.</param>
public sealed record ModelDto(ModelInfoDto Model, JsonElement? Metrics, InferenceDto Inference, HealthInfoDto Health);

/// <summary>The loaded model's contract (feature_spec.json).</summary>
public sealed record ModelInfoDto(string File, string Type, int FeatureCount, int Window, double RulCap, string InputName, string OutputName);

/// <summary>Rolling inference latency. Milliseconds. Null values mean "no tick measured yet".</summary>
/// <param name="TotalPredictions">Rows scored by the timed per-tick calls since start (one row = one engine at one
/// cycle): the dashboard's "predictions served". Back-fill calls are not included (ADR-0024).</param>
public sealed record InferenceDto(
    int WindowSize, int Samples, long TotalCalls, long TotalPredictions, double? P50Ms, double? P95Ms, double? LastMs, double? MaxMs,
    int FleetSize, string Measured);

/// <summary>
/// GET /api/components: display names and roles of the seven components, read from components.json (ADR-0015, ADR-0031).
/// The dashboard labels parts and tells root-cause candidates from derived parts with it, so the role lives in data only.
/// </summary>
/// <param name="Disclaimer">The "indicative" sentence to show next to component health (ADR-0011).</param>
/// <param name="Components">All seven, in gas-path order.</param>
public sealed record ComponentsDto(string Disclaimer, IReadOnlyList<ComponentInfoDto> Components);

/// <summary>One component: id ("Hpc"), short name ("HPC"), long label ("High-pressure compressor"), role ("RootCauseCandidate" or "Derived").</summary>
public sealed record ComponentInfoDto(string Id, string Name, string Label, string Role);

/// <summary>Health bands (ADR-0013) and the planner margin (ADR-0015).</summary>
public sealed record HealthInfoDto(double HealthyMin, double WatchMin, int SafetyMarginCycles, double CyclesPerDay);
