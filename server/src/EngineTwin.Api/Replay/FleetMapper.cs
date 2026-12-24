using EngineTwin.Core.Fleet;
using EngineTwin.Core.Health;
using EngineTwin.Core.Maintenance;
using EngineTwin.Core.Models;

namespace EngineTwin.Api.Replay;

/// <summary>
/// Converts Core records into the wire DTOs of Dtos.cs. The one place where rounding and status naming are decided:
/// numbers go out with 1 decimal (health, RUL, component scores) or 2 (z-scores), which keeps the per-tick payload small.
/// Called by FleetReplayService (snapshot, once per tick) and the REST endpoints (detail, history, maintenance).
/// </summary>
public static class FleetMapper
{
    /// <summary>The sensor ids the history endpoint accepts: every C-MAPSS column, s1..s21 (the raw data keeps the 5 the model drops).</summary>
    public static readonly IReadOnlyList<string> AllSensorIds =
        Enumerable.Range(1, SensorReading.SensorCount).Select(n => $"s{n}").ToArray();

    /// <summary>"Healthy", "Watch", "Critical", or "Serviced" for an engine waiting to restart.</summary>
    public static string StatusOf(EngineState e) => e.Phase == EnginePhase.Serviced ? "Serviced" : e.Assessment.Status.ToString();

    /// <summary>
    /// The per-tick message: current state plus the maintenance plan of the same tick (ADR-0034).
    /// <paramref name="speed"/> and <paramref name="tickIntervalMs"/> describe the clock at publish time;
    /// <paramref name="planner"/> supplies the margin and cycles-per-day that go with the plan.
    /// </summary>
    public static FleetSnapshotDto ToSnapshot(TickResult tick, double speed, double tickIntervalMs, PlannerOptions planner)
    {
        var engines = tick.Engines.Select(ToSnapshot).ToArray();
        var counts = new StatusCountsDto(
            engines.Count(e => e.Status == "Healthy"),
            engines.Count(e => e.Status == "Watch"),
            engines.Count(e => e.Status == "Critical"),
            engines.Count(e => e.Status == "Serviced"));
        var events = tick.Events
            .Select(x => new ServiceEventDto("Serviced", x.ServicedUnit, x.ServicedCycle, x.ReplacementUnit, x.ReplacementStartCycle))
            .ToArray();
        return new FleetSnapshotDto(tick.Tick, tick.Time, speed, Round(tickIntervalMs, 1), counts, engines, events, ToMaintenance(tick, planner));
    }

    /// <summary>
    /// The ranked schedule of one tick. The snapshot embeds it (ADR-0034) and GET /api/maintenance returns it, so
    /// both always agree on the shape and the rounding.
    /// </summary>
    public static MaintenanceDto ToMaintenance(TickResult tick, PlannerOptions planner) =>
        new(tick.Tick, tick.Time, planner.SafetyMarginCycles, planner.CyclesPerDay, tick.Plan.Select(ToDto).ToArray());

    private static EngineSnapshotDto ToSnapshot(EngineState e)
    {
        var a = e.Assessment;
        // Insertion order = gas-path order, as ComponentMap lists them.
        var components = new Dictionary<string, double>(a.Components.Count);
        foreach (var c in a.Components)
            components[c.Component.ToString()] = Round(c.Score, 1);

        return new EngineSnapshotDto(
            e.Unit, e.Cycle, e.TotalCycles, Round(a.Rul, 1), a.RulAtCap, Round(a.Score, 1), StatusOf(e), components,
            e.NewAnomalies.Select(x => new NewAnomalyDto(x.Sensor, x.Symbol, x.Component.ToString(), x.Cycle, Round(x.Z, 2))).ToArray());
    }

    /// <summary>The full single-engine view, including the engine's row in the maintenance plan if it has one.</summary>
    /// <remarks><paramref name="inFleet"/> is false for the final state of an engine that left (ADR-0039).</remarks>
    public static EngineDetailDto ToDetail(EngineState e, ServiceRecommendation? recommendation, string disclaimer, bool inFleet = true)
    {
        var a = e.Assessment;
        return new EngineDetailDto(
            e.Unit, inFleet, e.Cycle, e.TotalCycles, e.Lifecycle, StatusOf(e),
            Round(a.Rul, 1), a.RulAtCap, Round(e.TrueRul, 1), Round(a.Score, 1), Round(a.RulScore, 1), Round(a.AnomalyPenalty, 1),
            disclaimer,
            a.Components.Select(c => new ComponentDetailDto(
                c.Component.ToString(), c.Name, c.Role.ToString(), Round(c.Score, 1), c.Status.ToString(), Round(c.Drift, 2),
                c.Sensors.Select(s => new SensorDriftDto(s.Sensor, s.Symbol, s.Weight, Round(s.Z, 2))).ToArray())).ToArray(),
            a.ActiveAnomalies.Select(x => new ActiveAnomalyDto(
                x.Sensor, x.Symbol, x.Component.ToString(), x.Components.Select(c => c.ToString()).ToArray(), x.FirstCycle, x.Cycle, Round(x.Z, 2))).ToArray(),
            recommendation is null ? null : ToDto(recommendation),
            AllSensorIds.Select((id, i) => (id, value: e.Reading.Sensors[i])).ToDictionary(x => x.id, x => x.value));
    }

    /// <summary>One schedule line.</summary>
    public static ServiceRecommendationDto ToDto(ServiceRecommendation r) => new(
        r.Rank, r.Unit, r.CurrentCycle, Round(r.PredictedRul, 1), r.ServiceCycle, r.CyclesUntilService,
        Round(r.DaysUntilService, 1), r.ServiceDate, r.Priority.ToString(), r.Status.ToString(), Round(r.Health, 1),
        r.Reason, r.AffectedDerived);

    /// <summary>The columnar history. <paramref name="sensors"/> must already be validated (see <see cref="TryParseSensors"/>).</summary>
    public static EngineHistoryDto ToHistory(int id, int lifecycle, IReadOnlyList<HistoryPoint> points, IReadOnlyList<string> sensors)
    {
        var series = new Dictionary<string, IReadOnlyList<double>>(sensors.Count, StringComparer.Ordinal);
        foreach (var sensor in sensors)
        {
            var index = int.Parse(sensor.AsSpan(1), System.Globalization.CultureInfo.InvariantCulture) - 1; // "s7" -> column 6
            series[sensor] = points.Select(p => p.Reading.Sensors[index]).ToArray();
        }

        return new EngineHistoryDto(
            id, lifecycle,
            points.Select(p => p.Cycle).ToArray(),
            points.Select(p => Round(p.Rul, 1)).ToArray(),
            points.Select(p => Round(p.TrueRul, 1)).ToArray(),
            points.Select(p => Round(p.Health, 1)).ToArray(),
            series);
    }

    /// <summary>
    /// Parses "s2,s3,s7" (as in ?sensors=). Null or blank means none. Returns an error text for an unknown id, so
    /// the endpoint can answer 400 with something useful. Duplicates are dropped, order is kept.
    /// </summary>
    public static bool TryParseSensors(string? csv, out IReadOnlyList<string> sensors, out string? error)
    {
        error = null;
        sensors = [];
        if (string.IsNullOrWhiteSpace(csv))
            return true;

        var parsed = new List<string>();
        foreach (var raw in csv.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var id = raw.ToLowerInvariant();
            if (!AllSensorIds.Contains(id, StringComparer.Ordinal))
            {
                error = $"unknown sensor '{raw}'; use s1..s{SensorReading.SensorCount}, comma-separated";
                return false;
            }
            if (!parsed.Contains(id, StringComparer.Ordinal))
                parsed.Add(id);
        }

        sensors = parsed;
        return true;
    }

    /// <summary>The baseline answer. Values are not rounded: the browser's z-scores should equal the detector's.</summary>
    public static BaselineDto ToBaseline(int id, BaselineProfile baseline, ComponentMap map, double zThreshold) =>
        new(id, baseline.Cycles, zThreshold,
            baseline.Sensors.Select(b =>
            {
                var s = map.Sensor(b.Sensor);
                return new SensorBaselineDto(s.Id, s.Symbol, s.Description, s.Units, b.Mean, b.EffectiveStd);
            }).ToArray());

    private static double Round(double value, int digits) => Math.Round(value, digits, MidpointRounding.AwayFromZero);
}
