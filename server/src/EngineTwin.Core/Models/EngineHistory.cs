namespace EngineTwin.Core.Models;

/// <summary>
/// All readings of one engine, ordered by cycle (oldest first). This is the input of FeatureBuilder.
/// Mirrors one group of ml/features.py::build_features: `ordered.groupby("unit")` after sorting by (unit, cycle).
/// Built by EngineTwin.Api.Data.CmapssLoader.LoadFleet, and later by the replay service (step 4) as cycles arrive.
/// </summary>
public sealed class EngineHistory
{
    /// <summary>Engine id shared by every reading.</summary>
    public int Unit { get; }

    /// <summary>Readings sorted by cycle, strictly increasing. May be empty (an engine with no data yet).</summary>
    public IReadOnlyList<SensorReading> Readings { get; }

    /// <summary>Number of cycles recorded so far.</summary>
    public int Count => Readings.Count;

    /// <summary>True when no cycle has been recorded. FeatureBuilder rejects empty histories.</summary>
    public bool IsEmpty => Readings.Count == 0;

    private EngineHistory(int unit, SensorReading[] readings)
    {
        Unit = unit;
        Readings = readings;
    }

    /// <summary>
    /// Builds a history for <paramref name="unit"/>. Readings are sorted by cycle (stable sort, like the Python
    /// `sort_values(kind="stable")`), then checked:
    /// every reading must belong to <paramref name="unit"/>, and cycles must be strictly increasing
    /// (the same rule as the Python ValueError "cycles of unit … are not strictly increasing").
    /// </summary>
    public static EngineHistory Create(int unit, IEnumerable<SensorReading> readings)
    {
        ArgumentNullException.ThrowIfNull(readings);
        var sorted = readings.OrderBy(r => r.Cycle).ToArray(); // LINQ OrderBy is stable

        for (var i = 0; i < sorted.Length; i++)
        {
            if (sorted[i].Unit != unit)
                throw new ArgumentException(
                    $"reading for unit {sorted[i].Unit} cycle {sorted[i].Cycle} does not belong to unit {unit}", nameof(readings));
            if (i > 0 && sorted[i].Cycle <= sorted[i - 1].Cycle)
                throw new ArgumentException(
                    $"cycles of unit {unit} are not strictly increasing (cycle {sorted[i].Cycle} appears more than once)", nameof(readings));
        }

        return new EngineHistory(unit, sorted);
    }

    /// <summary>An engine with no readings yet. FeatureBuilder.Build throws a clear error for it.</summary>
    public static EngineHistory Empty(int unit) => new(unit, []);

    /// <summary>
    /// The first <paramref name="count"/> cycles: what a live system knew at that point.
    /// Mirrors export_parity.py's truncation to rows with cycle &lt;= c; used by the replay (step 4) and tests.
    /// </summary>
    public EngineHistory Take(int count)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(count);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(count, Readings.Count);
        return new EngineHistory(Unit, Readings.Take(count).ToArray());
    }
}
