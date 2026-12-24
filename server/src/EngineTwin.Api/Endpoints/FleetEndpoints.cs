using EngineTwin.Api.Config;
using EngineTwin.Api.Inference;
using EngineTwin.Api.Replay;
using EngineTwin.Core.Fleet;
using EngineTwin.Core.Health;
using EngineTwin.Core.Maintenance;
using EngineTwin.Core.Models;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.Extensions.Options;

namespace EngineTwin.Api.Endpoints;

/// <summary>
/// The REST surface under /api (minimal API, one group). It only reads <see cref="FleetState"/> and the latency
/// tracker, apart from POST /api/replay/speed, which changes the <see cref="ReplayClock"/>. Mapped in Program.cs.
/// Payload shapes are in Replay/Dtos.cs; why the snapshot is small and history is separate: ADR-0018; why the
/// maintenance plan rides in the snapshot: ADR-0034.
/// </summary>
public static class FleetEndpoints
{
    /// <summary>Registers the endpoints. The route group carries the "Fleet" tag shown in Swagger UI.</summary>
    public static IEndpointRouteBuilder MapFleetApi(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api").WithTags("Fleet");

        // GET /api/fleet: the same message the hub pushes each tick (maintenance plan included, ADR-0034), with the live clock values.
        api.MapGet("/fleet", Results<Ok<FleetSnapshotDto>, ProblemHttpResult> (FleetState state, ReplayClock clock) =>
                state.Snapshot is { } s
                    ? TypedResults.Ok(s with { Speed = clock.Speed, TickIntervalMs = Math.Round(clock.Interval.TotalMilliseconds, 1) })
                    : NotReady())
            .WithName("GetFleet")
            .WithSummary("Latest fleet snapshot: one entry per engine plus the maintenance plan of the same tick.");

        // GET /api/engines/{id}: the full detail of one engine (component sensors, active anomalies, its schedule line).
        // An engine that was serviced out answers with its final state and inFleet = false (ADR-0039).
        api.MapGet("/engines/{id:int}", Results<Ok<EngineDetailDto>, NotFound<string>> (int id, FleetState state, ComponentMap map) =>
                state.Engine(id) is { } e
                    ? TypedResults.Ok(FleetMapper.ToDetail(e, state.Recommendation(id), map.Disclaimer))
                    : state.Departed(id) is { } d
                        ? TypedResults.Ok(FleetMapper.ToDetail(d.Engine, d.Recommendation, map.Disclaimer, inFleet: false))
                        : TypedResults.NotFound($"engine {id} not found"))
            .WithName("GetEngine")
            .WithSummary("One engine in full, including per-sensor drift. Component health is indicative (ADR-0011).");

        // GET /api/engines/{id}/history?sensors=s2,s3&last=100: columnar history for charts (from cycle 1, up to the last 500 cycles; ADR-0024).
        api.MapGet("/engines/{id:int}/history", Results<Ok<EngineHistoryDto>, NotFound<string>, BadRequest<string>> (
                int id, string? sensors, int? last, FleetState state) =>
            {
                if (!FleetMapper.TryParseSensors(sensors, out var parsed, out var error))
                    return TypedResults.BadRequest(error!);
                if (last is < 0)
                    return TypedResults.BadRequest("last must be >= 0");
                if (!state.TryGetHistory(id, last, out var lifecycle, out var points))
                    return TypedResults.NotFound($"engine {id} not found");
                return TypedResults.Ok(FleetMapper.ToHistory(id, lifecycle, points, parsed));
            })
            .WithName("GetEngineHistory")
            .WithSummary("Recent cycles of one engine: RUL, true RUL, health and the requested sensors (s1..s21).");

        // GET /api/engines/{id}/baseline: the healthy baseline the anomaly rule uses, for the Engine page's band (ADR-0036).
        // Built from the first 20 cycles of the engine's current life, which FleetState keeps from cycle 1 (ADR-0024).
        api.MapGet("/engines/{id:int}/baseline", Results<Ok<BaselineDto>, NotFound<string>, Conflict<string>> (
                int id, FleetState state, ComponentMap map, AnomalyDetector detector) =>
            {
                if (!state.TryGetHistory(id, null, out _, out var points))
                    return TypedResults.NotFound($"engine {id} not found");
                if (points.Count < BaselineProfile.DefaultCycles || points[0].Cycle != 1)
                    return TypedResults.Conflict($"engine {id}: the first {BaselineProfile.DefaultCycles} cycles of this life are not held (history starts at cycle {(points.Count > 0 ? points[0].Cycle : 0)}, {points.Count} cycles)");
                var history = EngineHistory.Create(id, points.Take(BaselineProfile.DefaultCycles).Select(p => p.Reading));
                return TypedResults.Ok(FleetMapper.ToBaseline(id, BaselineProfile.FromHistory(history, map), map, detector.Options.ZThreshold));
            })
            .WithName("GetEngineBaseline")
            .WithSummary("The engine's own healthy baseline (mean and effective std per sensor) that anomalies are measured against.");

        // GET /api/maintenance: the ranked service schedule of the engines that are running. The browser no longer polls it
        // (the plan is in every snapshot, ADR-0034); it stays for the Maintenance page's CSV export and for the tests.
        api.MapGet("/maintenance", Results<Ok<MaintenanceDto>, ProblemHttpResult> (FleetState state, MaintenancePlanner planner) =>
                state.Latest is { } t
                    ? TypedResults.Ok(FleetMapper.ToMaintenance(t, planner.Options))
                    : NotReady())
            .WithName("GetMaintenance")
            .WithSummary("Ranked maintenance schedule (priority first); the same object as the snapshot's maintenance field. Serviced engines are not listed.");

        // GET /api/model: the model card: file contract, metrics.json as written by training, live inference latency.
        api.MapGet("/model", (FeatureSpec spec, MetricsDocument metrics, LatencyTracker latency, HealthScorer scorer,
                MaintenancePlanner planner, IOptions<FleetOptions> fleet) =>
            {
                var l = latency.Snapshot();
                return TypedResults.Ok(new ModelDto(
                    new ModelInfoDto(spec.Model.File, spec.Model.Type, spec.FeatureCount, spec.Window, spec.RulCap, spec.Model.InputName, spec.Model.OutputName),
                    metrics.Content,
                    new InferenceDto(
                        l.WindowSize, l.Samples, l.TotalCalls, l.TotalPredictions, Round(l.P50Ms), Round(l.P95Ms), Round(l.LastMs), Round(l.MaxMs),
                        fleet.Value.FleetSize,
                        "Stopwatch around one batched PredictBatch call per tick: tensor packing plus InferenceSession.Run, features excluded"),
                    new HealthInfoDto(scorer.Options.HealthyMin, scorer.Options.WatchMin, planner.Options.SafetyMarginCycles, planner.Options.CyclesPerDay)));
            })
            .WithName("GetModel")
            .WithSummary("Model contract, training metrics (metrics.json) and live inference latency p50/p95.");

        // GET /api/components: names, labels and roles of the seven parts, straight from components.json (ADR-0015).
        // Read once by the dashboard (step 7) to label parts and to tell root-cause candidates from derived parts.
        api.MapGet("/components", (ComponentMap map) => TypedResults.Ok(new ComponentsDto(
                map.Disclaimer,
                map.Components.Select(c => new ComponentInfoDto(c.Id.ToString(), c.Name, c.Label, c.Role.ToString())).ToArray())))
            .WithName("GetComponents")
            .WithSummary("The seven components with display names and roles (RootCauseCandidate or Derived). Indicative (ADR-0011).");

        // POST /api/replay/speed {"speed": 2}: changes how fast ticks fire; takes effect from the next tick.
        api.MapPost("/replay/speed", Results<Ok<SpeedDto>, BadRequest<string>> (SpeedRequest body, ReplayClock clock) =>
            {
                if (!clock.TrySetSpeed(body.Speed))
                    return TypedResults.BadRequest($"speed must be between {ReplayOptions.MinSpeed} and {ReplayOptions.MaxSpeed}");
                return TypedResults.Ok(new SpeedDto(clock.Speed, Math.Round(clock.Interval.TotalMilliseconds, 1), ReplayOptions.MinSpeed, ReplayOptions.MaxSpeed));
            })
            .WithName("SetReplaySpeed")
            .WithSummary("Set the replay speed multiplier (each tick still advances one cycle).");

        return app;
    }

    // 503: only possible if the endpoint is hit before FleetReplayService.StartAsync finished.
    private static ProblemHttpResult NotReady() =>
        TypedResults.Problem("The replay has not published its first state yet.", statusCode: StatusCodes.Status503ServiceUnavailable);

    private static double? Round(double? ms) => ms is { } v ? Math.Round(v, 3) : null;
}
