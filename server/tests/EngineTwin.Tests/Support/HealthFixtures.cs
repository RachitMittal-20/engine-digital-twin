using EngineTwin.Api.Config;
using EngineTwin.Core.Health;
using EngineTwin.Core.Models;

namespace EngineTwin.Tests.Support;

/// <summary>
/// Shared inputs for the step 3 health tests.
///
/// <see cref="Synthetic"/> is a 3-sensor map (s2, s3, s4) with resolution 1.0 for every sensor. With a constant
/// baseline of <see cref="BaselineValue"/>, the baseline std is 0, the effective std is exactly 1.0, and so
/// z = value - 100 with no rounding: a reading of 103 is z = 3.0 exactly. That makes threshold tests exact.
///
/// <see cref="RealMap"/> is the shipped Data/components.json, validated against the real feature spec.
/// </summary>
public static class HealthFixtures
{
    /// <summary>Every synthetic sensor reads this during the baseline window.</summary>
    public const double BaselineValue = 100.0;

    /// <summary>The sensors the synthetic spec keeps.</summary>
    public static readonly IReadOnlyList<string> SyntheticKept = ["s2", "s3", "s4"];

    private static readonly Lazy<ComponentMap> LazyReal = new(() =>
        ComponentMapLoader.Load(ComponentMapLoader.ResolvePath(null), Artifacts.Spec));

    /// <summary>The real component map from the test output's Data/components.json.</summary>
    public static ComponentMap RealMap => LazyReal.Value;

    /// <summary>
    /// A valid definition for <see cref="SyntheticKept"/>. Links (weight):
    /// Fan s2 (1); Lpc s2 (1), s3 (0.5); Hpc s3 (1); Combustor s3 (0.5); Hpt s4 (1); Lpt s4 (1); Nozzle s2 (0.5), s4 (1).
    /// Primary components: s2 -> Fan (ties with Lpc, Fan is earlier), s3 -> Hpc, s4 -> Hpt (ties, Hpt earliest).
    /// Tests mutate it with `with` to break one rule at a time.
    /// </summary>
    public static ComponentMapDefinition SyntheticDefinition() => new()
    {
        Disclaimer = "Indicative only (test map).",
        Sensors =
        [
            Sensor("s1", "T2", null),          // dropped by the synthetic spec, like the real s1
            Sensor("s2", "T24", 1.0),
            Sensor("s3", "T30", 1.0),
            Sensor("s4", "T50", 1.0),
        ],
        Components =
        [
            Component(EngineComponent.Fan, "Fan", ("s2", 1.0)),
            Component(EngineComponent.Lpc, "LPC", ("s2", 1.0), ("s3", 0.5)),
            Component(EngineComponent.Hpc, "HPC", ("s3", 1.0)),
            Component(EngineComponent.Combustor, "Combustor", ("s3", 0.5)),
            Component(EngineComponent.Hpt, "HPT", ("s4", 1.0)),
            Component(EngineComponent.Lpt, "LPT", ("s4", 1.0)),
            Component(EngineComponent.Nozzle, "Nozzle/Bypass", ("s2", 0.5), ("s4", 1.0)),
        ],
    };

    /// <summary>The validated synthetic map.</summary>
    public static ComponentMap Synthetic() => ComponentMap.Create(SyntheticDefinition(), SyntheticKept);

    /// <summary>A catalogue entry.</summary>
    public static SensorDefinition Sensor(string id, string symbol, double? resolution) =>
        new() { Id = id, Symbol = symbol, Description = $"{symbol} (test)", Units = "-", Resolution = resolution };

    /// <summary>
    /// A component with weighted links and a non-empty rationale on each. Like the shipped map (ADR-0015), only Fan
    /// and Hpc are degradable in the simulation.
    /// </summary>
    public static ComponentDefinition Component(EngineComponent id, string name, params (string Sensor, double Weight)[] links) => new()
    {
        Id = id,
        Name = name,
        Label = $"{name} (test)",
        DegradableInSimulation = id is EngineComponent.Fan or EngineComponent.Hpc,
        Sensors = links.Select(l => new SensorLinkDefinition { Sensor = l.Sensor, Weight = l.Weight, Rationale = "test link" }).ToArray(),
    };

    /// <summary>A reading with every sensor at <see cref="BaselineValue"/>, except the overrides (sensor number, value).</summary>
    public static SensorReading Reading(int unit, int cycle, params (int Sensor, double Value)[] overrides)
    {
        var sensors = Enumerable.Repeat(BaselineValue, SensorReading.SensorCount).ToArray();
        foreach (var (sensor, value) in overrides)
            sensors[sensor - 1] = value;
        return new SensorReading(unit, cycle, [0.0, 0.0, 100.0], sensors);
    }

    /// <summary>
    /// A history of <paramref name="baselineCycles"/> constant cycles, then one cycle per entry of
    /// <paramref name="after"/>, each with s2 set to that value (the other sensors stay at baseline).
    /// </summary>
    public static EngineHistory S2History(int unit, IEnumerable<double> after, int baselineCycles = BaselineProfile.DefaultCycles)
    {
        var readings = Enumerable.Range(1, baselineCycles).Select(c => Reading(unit, c)).ToList();
        foreach (var value in after)
            readings.Add(Reading(unit, readings.Count + 1, (2, value)));
        return EngineHistory.Create(unit, readings);
    }

    /// <summary>A history with the given (cycle-ordered) readings after a constant baseline window.</summary>
    public static EngineHistory HistoryWith(int unit, IEnumerable<Func<int, SensorReading>> after, int baselineCycles = BaselineProfile.DefaultCycles)
    {
        var readings = Enumerable.Range(1, baselineCycles).Select(c => Reading(unit, c)).ToList();
        foreach (var make in after)
            readings.Add(make(readings.Count + 1));
        return EngineHistory.Create(unit, readings);
    }
}
