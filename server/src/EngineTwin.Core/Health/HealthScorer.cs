using EngineTwin.Core.Models;
using EngineTwin.Core.Prediction;

namespace EngineTwin.Core.Health;

/// <summary>
/// Turns a RUL prediction, active anomalies and sensor drift into 0–100 health scores and status bands (ADR-0013).
/// Formulas are documented on <see cref="HealthOptions"/>.
///
/// Engine health is driven by predicted RUL; anomalies can take off at most MaxAnomalyPenalty points.
/// Component health comes only from the drift of that component's sensors against the engine's baseline, through
/// the indicative component map (ADR-0011). The two are separate on purpose: the model does not predict
/// per-component RUL, so a component score is a sensor-drift indicator, not a remaining life.
///
/// Called once per engine per tick by the replay service (step 4). Stateless after construction, so thread-safe.
/// </summary>
public sealed class HealthScorer
{
    private readonly ComponentMap _map;

    /// <summary>The thresholds in use.</summary>
    public HealthOptions Options { get; }

    /// <summary>RUL cap from feature_spec.json (125, ADR-0005): the RUL that scores 100.</summary>
    public double RulCap { get; }

    /// <summary>Validates the options and the cap once, so a bad configuration fails at startup.</summary>
    public HealthScorer(ComponentMap map, double rulCap, HealthOptions? options = null)
    {
        ArgumentNullException.ThrowIfNull(map);
        if (!(rulCap > 0) || double.IsInfinity(rulCap))
            throw new ArgumentOutOfRangeException(nameof(rulCap), rulCap, "rul_cap must be a positive number");
        _map = map;
        RulCap = rulCap;
        Options = options ?? new HealthOptions();
        Options.Validate();
    }

    /// <summary>The RUL part of engine health: 100 * clamp(RUL, 0, cap) / cap.</summary>
    public double RulScore(double rul)
    {
        if (double.IsNaN(rul)) throw new ArgumentException("RUL is NaN", nameof(rul));
        return 100.0 * Math.Clamp(rul, 0.0, RulCap) / RulCap;
    }

    /// <summary>Points taken off for <paramref name="activeSensors"/> sensors with an active anomaly.</summary>
    public double AnomalyPenalty(int activeSensors)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(activeSensors);
        return Math.Min(Options.AnomalyPenaltyPerSensor * activeSensors, Options.MaxAnomalyPenalty);
    }

    /// <summary>Engine health = clamp(RulScore - AnomalyPenalty, 0, 100).</summary>
    public double EngineScore(double rul, int activeSensors) =>
        Math.Clamp(RulScore(rul) - AnomalyPenalty(activeSensors), 0.0, 100.0);

    /// <summary>Component health from a drift in baseline standard deviations (linear between the two drift options).</summary>
    public double ComponentScore(double drift)
    {
        if (double.IsNaN(drift) || drift < 0) throw new ArgumentOutOfRangeException(nameof(drift), drift, "drift must be >= 0");
        var t = (drift - Options.DriftFullHealth) / (Options.DriftZeroHealth - Options.DriftFullHealth);
        return 100.0 * (1.0 - Math.Clamp(t, 0.0, 1.0));
    }

    /// <summary>
    /// Scores all seven components for the latest cycle of <paramref name="history"/>. Per sensor, the drift is the
    /// mean of its last DriftWindow readings (fewer if the history is shorter), in baseline std from the baseline mean.
    /// </summary>
    public IReadOnlyList<ComponentHealth> ScoreComponents(EngineHistory history, BaselineProfile baseline)
    {
        ArgumentNullException.ThrowIfNull(history);
        ArgumentNullException.ThrowIfNull(baseline);
        if (history.IsEmpty) throw new ArgumentException($"engine {history.Unit} has no readings to score", nameof(history));
        if (history.Unit != baseline.Unit)
            throw new ArgumentException($"history of unit {history.Unit} scored against the baseline of unit {baseline.Unit}");

        // Signed smoothed z per mapped sensor, computed once and shared by every component that links the sensor.
        var n = Math.Min(Options.DriftWindow, history.Count);
        var recent = history.Readings.Skip(history.Count - n).ToArray();
        var z = new Dictionary<string, double>(StringComparer.Ordinal);
        foreach (var sensor in _map.Sensors)
        {
            var mean = 0.0;
            foreach (var r in recent) mean += r.Sensor(sensor.Number);
            z[sensor.Id] = baseline.ZScore(sensor.Id, mean / n);
        }

        var result = new ComponentHealth[_map.Components.Count];
        for (var i = 0; i < result.Length; i++)
        {
            var component = _map.Components[i];
            var weighted = 0.0;
            var weights = 0.0;
            var drifts = new SensorDrift[component.Sensors.Count];
            for (var k = 0; k < drifts.Length; k++)
            {
                var link = component.Sensors[k];
                var zk = z[link.Sensor];
                weighted += link.Weight * Math.Abs(zk); // absolute: a fall below baseline is drift too
                weights += link.Weight;
                drifts[k] = new SensorDrift(link.Sensor, link.Symbol, link.Weight, zk);
            }

            var drift = weighted / weights;
            var score = ComponentScore(drift);
            result[i] = new ComponentHealth(component.Id, component.Name, component.Role, score, Options.StatusFor(score), drift, drifts);
        }
        return result;
    }

    /// <summary>
    /// Full assessment of one engine at its latest cycle: engine score and status from the prediction and the active
    /// anomalies (counted per distinct sensor), plus every component score. Consumed by MaintenancePlanner.
    /// </summary>
    public EngineAssessment Assess(
        EngineHistory history, BaselineProfile baseline, RulPrediction prediction, IReadOnlyList<AnomalyEvent> activeAnomalies)
    {
        ArgumentNullException.ThrowIfNull(prediction);
        ArgumentNullException.ThrowIfNull(activeAnomalies);
        if (prediction.Unit != history.Unit)
            throw new ArgumentException($"prediction for unit {prediction.Unit} does not belong to unit {history.Unit}", nameof(prediction));
        if (activeAnomalies.Any(a => a.Unit != history.Unit))
            throw new ArgumentException($"active anomalies include another unit than {history.Unit}", nameof(activeAnomalies));

        var components = ScoreComponents(history, baseline);
        var activeSensors = activeAnomalies.Select(a => a.Sensor).Distinct(StringComparer.Ordinal).Count();
        var rulScore = RulScore(prediction.Rul);
        var penalty = AnomalyPenalty(activeSensors);
        var score = Math.Clamp(rulScore - penalty, 0.0, 100.0);

        return new EngineAssessment(
            history.Unit,
            history.Readings[^1].Cycle,
            prediction.Rul,
            prediction.Rul >= RulCap,
            score,
            Options.StatusFor(score),
            rulScore,
            penalty,
            components,
            activeAnomalies);
    }
}

/// <summary>Health of one engine at one cycle. Produced by <see cref="HealthScorer.Assess"/>.</summary>
/// <param name="Unit">Engine id.</param>
/// <param name="Cycle">Latest cycle assessed.</param>
/// <param name="Rul">Predicted RUL, clamped to [0, rul_cap].</param>
/// <param name="RulAtCap">True when the prediction is at the cap: "no degradation visible yet", not a measured 125 (ADR-0005).</param>
/// <param name="Score">Engine health 0–100.</param>
/// <param name="Status">Band of <paramref name="Score"/>.</param>
/// <param name="RulScore">The RUL part of the score, before the anomaly penalty.</param>
/// <param name="AnomalyPenalty">Points the active anomalies took off.</param>
/// <param name="Components">All seven component scores, in gas-path order.</param>
/// <param name="ActiveAnomalies">Anomalies active at this cycle.</param>
public sealed record EngineAssessment(
    int Unit,
    int Cycle,
    double Rul,
    bool RulAtCap,
    double Score,
    HealthStatus Status,
    double RulScore,
    double AnomalyPenalty,
    IReadOnlyList<ComponentHealth> Components,
    IReadOnlyList<AnomalyEvent> ActiveAnomalies)
{
    /// <summary>
    /// The lowest-scoring component that can be a root cause (ADR-0015); ties go to the earlier component in gas-path
    /// order. Derived components are never returned, whatever their score. Null only if no component is a candidate.
    /// </summary>
    public ComponentHealth? WorstRootCause => Components
        .Where(c => c.Role == ComponentRole.RootCauseCandidate)
        .OrderBy(c => c.Score).ThenBy(c => c.Component)
        .FirstOrDefault();

    /// <summary>
    /// Derived components that are not Healthy, worst first: reported as "affected (derived)" next to the root cause.
    /// Their scores are unchanged; only their role differs.
    /// </summary>
    public IReadOnlyList<ComponentHealth> AffectedDerived => Components
        .Where(c => c.Role == ComponentRole.Derived && c.Status != HealthStatus.Healthy)
        .OrderBy(c => c.Score).ThenBy(c => c.Component)
        .ToArray();
}

/// <summary>Indicative health of one component (ADR-0011, ADR-0013).</summary>
/// <param name="Component">Which component.</param>
/// <param name="Name">Short display name, "HPC".</param>
/// <param name="Role">RootCauseCandidate (Fan, HPC) or Derived (the rest): lets the UI draw them differently (ADR-0015).</param>
/// <param name="Score">0–100.</param>
/// <param name="Status">Band of <paramref name="Score"/>.</param>
/// <param name="Drift">Weighted mean |z| of the component's sensors, in baseline standard deviations.</param>
/// <param name="Sensors">The per-sensor drift behind it (signed), for tooltips and troubleshooting (step 5).</param>
public sealed record ComponentHealth(
    EngineComponent Component,
    string Name,
    ComponentRole Role,
    double Score,
    HealthStatus Status,
    double Drift,
    IReadOnlyList<SensorDrift> Sensors);

/// <summary>Smoothed, signed z of one sensor as it counts towards one component.</summary>
public sealed record SensorDrift(string Sensor, string Symbol, double Weight, double Z);
