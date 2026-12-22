namespace EngineTwin.Core.Health;

/// <summary>Health band of an engine or component. Order is from best to worst.</summary>
public enum HealthStatus
{
    /// <summary>Score &gt;= <see cref="HealthOptions.HealthyMin"/> (70).</summary>
    Healthy,

    /// <summary><see cref="HealthOptions.WatchMin"/> (40) &lt;= score &lt; <see cref="HealthOptions.HealthyMin"/> (70).</summary>
    Watch,

    /// <summary>Score &lt; <see cref="HealthOptions.WatchMin"/> (40).</summary>
    Critical,
}

/// <summary>
/// Every threshold and constant of the health formulas, in one place (ADR-0013). Read by HealthScorer and
/// MaintenancePlanner; EngineTwin.Api can bind it from the "Health" configuration section (step 4).
///
/// Engine health  = clamp(100 * RUL / rul_cap - min(AnomalyPenaltyPerSensor * activeSensors, MaxAnomalyPenalty), 0, 100)
/// Component drift = weighted mean over the component's sensors of |mean(last DriftWindow readings) - baseline mean| / baseline effective std
/// Component health = 100 * clamp(1 - (drift - DriftFullHealth) / (DriftZeroHealth - DriftFullHealth), 0, 1)
/// </summary>
public sealed record HealthOptions
{
    /// <summary>Lowest score that is Healthy. 70 is Healthy, 69.99 is Watch.</summary>
    public double HealthyMin { get; init; } = 70.0;

    /// <summary>Lowest score that is Watch. 40 is Watch, 39.99 is Critical.</summary>
    public double WatchMin { get; init; } = 40.0;

    /// <summary>Points taken off engine health per sensor with an active anomaly.</summary>
    public double AnomalyPenaltyPerSensor { get; init; } = 5.0;

    /// <summary>Most points anomalies can take off, so predicted RUL stays the main driver of engine health.</summary>
    public double MaxAnomalyPenalty { get; init; } = 20.0;

    /// <summary>Readings averaged per sensor for component drift: smooths single-cycle noise out of the 3D colours.</summary>
    public int DriftWindow { get; init; } = 5;

    /// <summary>Drift (in baseline std) at or below which a component scores 100: normal sensor scatter.</summary>
    public double DriftFullHealth { get; init; } = 1.0;

    /// <summary>Drift (in baseline std) at or above which a component scores 0.</summary>
    public double DriftZeroHealth { get; init; } = 6.0;

    /// <summary>
    /// Band for a 0–100 score: Healthy if score &gt;= HealthyMin, Watch if score &gt;= WatchMin, otherwise Critical.
    /// Uses the unrounded score, so 69.99 is Watch even though a UI may display it as "70".
    /// </summary>
    public HealthStatus StatusFor(double score)
    {
        if (double.IsNaN(score))
            throw new ArgumentException("health score is NaN", nameof(score));
        if (score >= HealthyMin) return HealthStatus.Healthy;
        if (score >= WatchMin) return HealthStatus.Watch;
        return HealthStatus.Critical;
    }

    /// <summary>Throws <see cref="ArgumentException"/> when the settings are inconsistent (e.g. bands overlap).</summary>
    public void Validate()
    {
        if (!(WatchMin > 0 && WatchMin < HealthyMin && HealthyMin <= 100))
            throw new ArgumentException($"bands must satisfy 0 < WatchMin < HealthyMin <= 100, got WatchMin {WatchMin}, HealthyMin {HealthyMin}");
        if (!(AnomalyPenaltyPerSensor >= 0) || !(MaxAnomalyPenalty >= 0) || MaxAnomalyPenalty > 100)
            throw new ArgumentException("anomaly penalties must be >= 0 and MaxAnomalyPenalty <= 100");
        if (DriftWindow < 1)
            throw new ArgumentException($"DriftWindow must be >= 1, got {DriftWindow}");
        if (!(DriftFullHealth >= 0 && DriftZeroHealth > DriftFullHealth) || double.IsInfinity(DriftZeroHealth))
            throw new ArgumentException($"drift scale must satisfy 0 <= DriftFullHealth < DriftZeroHealth, got {DriftFullHealth}, {DriftZeroHealth}");
    }
}
