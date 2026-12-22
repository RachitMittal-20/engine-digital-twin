using EngineTwin.Core.Models;

namespace EngineTwin.Core.Health;

/// <summary>
/// An engine's healthy baseline: the mean and standard deviation of each mapped sensor over its first
/// <see cref="DefaultCycles"/> cycles (ADR-0012). C-MAPSS states that every trajectory starts in normal operation
/// (data/raw/readme.txt), so the opening cycles describe that engine's own healthy state, including its unknown
/// initial wear and manufacturing variation. Comparing each engine with itself removes that variation.
///
/// Built once per engine as soon as it has enough cycles (by the replay service, step 4, and by the tests).
/// Used by AnomalyDetector (z-scores) and HealthScorer (component drift). Immutable.
/// </summary>
public sealed class BaselineProfile
{
    /// <summary>Cycles in the baseline window. Every FD003 test trajectory has at least 38 cycles, so all can build one.</summary>
    public const int DefaultCycles = 20;

    private readonly Dictionary<string, SensorBaseline> _sensors;

    /// <summary>Engine id.</summary>
    public int Unit { get; }

    /// <summary>Number of cycles averaged.</summary>
    public int Cycles { get; }

    /// <summary>Cycle number of the last baseline reading. Anomaly detection starts after it.</summary>
    public int LastCycle { get; }

    /// <summary>Per-sensor statistics, in the component map's sensor order.</summary>
    public IReadOnlyList<SensorBaseline> Sensors { get; }

    private BaselineProfile(int unit, int cycles, int lastCycle, IReadOnlyList<SensorBaseline> sensors)
    {
        Unit = unit;
        Cycles = cycles;
        LastCycle = lastCycle;
        Sensors = sensors;
        _sensors = sensors.ToDictionary(s => s.Sensor, StringComparer.Ordinal);
    }

    /// <summary>Baseline of one sensor. Throws if the sensor was not profiled.</summary>
    public SensorBaseline this[string sensor] =>
        _sensors.TryGetValue(sensor, out var b) ? b : throw new KeyNotFoundException($"sensor '{sensor}' has no baseline");

    /// <summary>
    /// Builds the profile from the first <paramref name="cycles"/> readings of <paramref name="history"/>, for every
    /// sensor in <paramref name="map"/>. Throws if the history is shorter: a baseline from fewer cycles would make
    /// every later z-score unreliable, so callers wait (see <see cref="CanBuild"/>).
    /// </summary>
    public static BaselineProfile FromHistory(EngineHistory history, ComponentMap map, int cycles = DefaultCycles)
    {
        ArgumentNullException.ThrowIfNull(history);
        ArgumentNullException.ThrowIfNull(map);
        ArgumentOutOfRangeException.ThrowIfLessThan(cycles, 2); // a sample std needs two values
        if (!CanBuild(history, cycles))
            throw new ArgumentException(
                $"engine {history.Unit} has {history.Count} cycles; the baseline needs the first {cycles}", nameof(history));

        var window = history.Readings.Take(cycles).ToArray();
        var sensors = map.Sensors.Select(s => Profile(s, window)).ToArray();
        return new BaselineProfile(history.Unit, cycles, window[^1].Cycle, sensors);
    }

    /// <summary>True when <paramref name="history"/> holds enough cycles for <see cref="FromHistory"/>.</summary>
    public static bool CanBuild(EngineHistory history, int cycles = DefaultCycles) => history.Count >= cycles;

    /// <summary>z = (value - mean) / effective std, for a reading of <paramref name="sensor"/>.</summary>
    public double ZScore(string sensor, double value) => this[sensor].ZScore(value);

    // Two-pass mean and SAMPLE std (n - 1): the baseline estimates the sensor's noise, so the unbiased
    // variance is the right estimator here (this is not a model feature, so it need not match features.py).
    private static SensorBaseline Profile(MappedSensor sensor, SensorReading[] window)
    {
        var n = window.Length;
        var mean = 0.0;
        foreach (var r in window) mean += r.Sensor(sensor.Number);
        mean /= n;

        var squares = 0.0;
        foreach (var r in window)
        {
            var d = r.Sensor(sensor.Number) - mean;
            squares += d * d;
        }
        var std = Math.Sqrt(squares / (n - 1));

        // The recording resolution floors the std. Without it, a sensor that never changed during the baseline
        // (s10 epr in 98 of 100 FD003 train engines) would give std 0 and an infinite z on its first 0.01 step.
        return new SensorBaseline(sensor.Id, mean, std, Math.Max(std, sensor.Resolution));
    }
}

/// <summary>One sensor's healthy statistics.</summary>
/// <param name="Sensor">Sensor id, "s3".</param>
/// <param name="Mean">Mean over the baseline cycles.</param>
/// <param name="Std">Sample standard deviation over the baseline cycles (may be 0).</param>
/// <param name="EffectiveStd">max(Std, sensor resolution): the divisor of every z-score. Always &gt; 0.</param>
public sealed record SensorBaseline(string Sensor, double Mean, double Std, double EffectiveStd)
{
    /// <summary>Distance from the healthy mean in effective standard deviations. Signed: negative means below baseline.</summary>
    public double ZScore(double value) => (value - Mean) / EffectiveStd;
}
