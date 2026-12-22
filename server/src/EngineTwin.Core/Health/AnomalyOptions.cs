namespace EngineTwin.Core.Health;

/// <summary>
/// Settings of the anomaly rule (ADR-0012). Defaults: |z| &gt;= 3 for 3 consecutive cycles raises an anomaly,
/// 3 consecutive cycles below the threshold clear it. Plain init properties so EngineTwin.Api can bind them from
/// configuration later ("Anomaly" section, step 4). Read by AnomalyDetector and AnomalyTracker.
/// </summary>
public sealed record AnomalyOptions
{
    /// <summary>A cycle counts as out of range when |z| is at least this many baseline standard deviations.</summary>
    public double ZThreshold { get; init; } = 3.0;

    /// <summary>Consecutive out-of-range cycles needed to raise an anomaly. Filters single-point sensor noise.</summary>
    public int ConsecutiveCycles { get; init; } = 3;

    /// <summary>Consecutive in-range cycles needed to clear an active anomaly. Stops one anomaly flapping on and off.</summary>
    public int ClearCycles { get; init; } = 3;

    /// <summary>Throws <see cref="ArgumentException"/> for settings that would make the rule meaningless.</summary>
    public void Validate()
    {
        if (!(ZThreshold > 0) || double.IsInfinity(ZThreshold))
            throw new ArgumentException($"ZThreshold must be a positive number, got {ZThreshold}");
        if (ConsecutiveCycles < 1)
            throw new ArgumentException($"ConsecutiveCycles must be >= 1, got {ConsecutiveCycles}");
        if (ClearCycles < 1)
            throw new ArgumentException($"ClearCycles must be >= 1, got {ClearCycles}");
    }
}
