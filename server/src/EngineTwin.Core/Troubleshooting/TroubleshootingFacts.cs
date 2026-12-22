using EngineTwin.Core.Health;

namespace EngineTwin.Core.Troubleshooting;

/// <summary>
/// What the live data says about ONE engine at ONE moment, in the shape the auto-answer rules need. Built from an
/// <see cref="EngineAssessment"/> by <see cref="From"/> and frozen into a session at its start, so every auto-answer of
/// a session refers to the same cycle (the answers do not flip while the technician is working through the steps).
/// </summary>
public sealed record TroubleshootingFacts
{
    /// <summary>Cycle the facts describe.</summary>
    public required int Cycle { get; init; }

    /// <summary>Predicted RUL in cycles.</summary>
    public required double Rul { get; init; }

    /// <summary>Signed smoothed z-score of each mapped sensor against the engine's own baseline, by sensor id.</summary>
    public required IReadOnlyDictionary<string, double> SensorZ { get; init; }

    /// <summary>Sensor symbols by id ("s3" to "T30"), for readable evidence text.</summary>
    public required IReadOnlyDictionary<string, string> Symbols { get; init; }

    /// <summary>Sensors with an active anomaly.</summary>
    public required IReadOnlySet<string> AnomalySensors { get; init; }

    /// <summary>Indicative status of each component.</summary>
    public required IReadOnlyDictionary<EngineComponent, HealthStatus> ComponentStatus { get; init; }

    /// <summary>
    /// Extracts the facts. Every mapped sensor is linked to at least one component (ComponentMap validation), so its
    /// drift appears in the assessment; the z-score is the same wherever it appears.
    /// </summary>
    public static TroubleshootingFacts From(EngineAssessment assessment)
    {
        ArgumentNullException.ThrowIfNull(assessment);

        var z = new Dictionary<string, double>(StringComparer.Ordinal);
        var symbols = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var drift in assessment.Components.SelectMany(c => c.Sensors))
        {
            z.TryAdd(drift.Sensor, drift.Z);
            symbols.TryAdd(drift.Sensor, drift.Symbol);
        }

        return new TroubleshootingFacts
        {
            Cycle = assessment.Cycle,
            Rul = assessment.Rul,
            SensorZ = z,
            Symbols = symbols,
            AnomalySensors = assessment.ActiveAnomalies.Select(a => a.Sensor).ToHashSet(StringComparer.Ordinal),
            ComponentStatus = assessment.Components.ToDictionary(c => c.Component, c => c.Status),
        };
    }
}
