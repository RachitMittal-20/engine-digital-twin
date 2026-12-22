using EngineTwin.Core.Models;

namespace EngineTwin.Core.Features;

/// <summary>
/// Turns an engine's sensor history into model inputs. This is the C# twin of ml/features.py::build_features
/// (ADR-0006, ADR-0009); the parity tests in EngineTwin.Tests hold both sides to 1e-4 on 50 real samples.
///
/// For the row at position t (0-based) the window is rows max(0, t - window + 1) .. t, so it holds
/// n = min(window, t + 1) rows, oldest to newest. The window counts ROWS, not cycle numbers, as in Python.
/// Per kept sensor, in this order: last, mean, std (population, two-pass), slope (least squares on 0..n-1).
/// std and slope below the spec's noise_floor (1e-9) are set to exactly 0 (ADR-0010), so constant windows give 0
/// regardless of summation order (numpy sums pairwise, this class sums sequentially).
/// All maths in double (Python: float64); the float32 cast happens later at the ONNX boundary (FeatureVector.ToFloat32).
///
/// Registered as a singleton in EngineTwin.Api Program.cs; stateless after construction, so thread-safe.
/// </summary>
public sealed class FeatureBuilder
{
    /// <summary>The statistic order the maths below writes. Mirrors features.py STATS = ("last", "mean", "std", "slope").</summary>
    public static readonly IReadOnlyList<string> Stats = ["last", "mean", "std", "slope"];

    private const int StatCount = 4;

    private readonly int[] _sensorIndices; // 0-based index into SensorReading.Sensors for each kept sensor ("s2" -> 1)
    private readonly int _window;
    private readonly double _noiseFloor;

    /// <summary>The spec this builder was created from (feature order, window, cap).</summary>
    public FeatureSpec Spec { get; }

    /// <summary>Number of features per vector: kept sensors x 4 (64 for FD003).</summary>
    public int FeatureCount => _sensorIndices.Length * StatCount;

    /// <summary>
    /// Validates <paramref name="spec"/> against the maths in this class and fails fast on any mismatch,
    /// so a retrained model with a changed feature set cannot silently get the wrong inputs.
    /// </summary>
    public FeatureBuilder(FeatureSpec spec)
    {
        ArgumentNullException.ThrowIfNull(spec);
        if (spec.Window < 1)
            throw new ArgumentException("window must be >= 1", nameof(spec)); // same rule as features.py
        if (spec.NoiseFloor < 0 || double.IsNaN(spec.NoiseFloor))
            throw new ArgumentException("noise_floor must be >= 0", nameof(spec));
        if (!spec.StatsPerSensor.SequenceEqual(Stats))
            throw new ArgumentException(
                $"stats_per_sensor must be [{string.Join(", ", Stats)}], got [{string.Join(", ", spec.StatsPerSensor)}]", nameof(spec));

        _sensorIndices = spec.KeptSensors.Select(ParseSensorIndex).ToArray();

        // Mirrors features.py::feature_names: for each kept sensor, f"{s}_{stat}" for stat in STATS.
        var expectedNames = FeatureNames(spec.KeptSensors);
        if (!spec.FeatureNames.SequenceEqual(expectedNames, StringComparer.Ordinal))
            throw new ArgumentException(
                "feature_names in the spec do not match kept_sensors x stats_per_sensor; the C# feature order would be wrong", nameof(spec));
        if (spec.FeatureCount != expectedNames.Count)
            throw new ArgumentException($"feature_count is {spec.FeatureCount} but the spec lists {expectedNames.Count} features", nameof(spec));

        _window = spec.Window;
        _noiseFloor = spec.NoiseFloor;
        Spec = spec;
    }

    /// <summary>Feature names in model input order. Mirrors features.py::feature_names.</summary>
    public static IReadOnlyList<string> FeatureNames(IEnumerable<string> keptSensors) =>
        keptSensors.SelectMany(s => Stats.Select(stat => $"{s}_{stat}")).ToArray();

    /// <summary>
    /// Features for the newest row of <paramref name="history"/>: what a live system knows at its last cycle.
    /// Equals the last row of features.py::build_features(history). Used by the replay (step 4) and the parity tests.
    /// </summary>
    /// <exception cref="ArgumentException">The history is empty (same message as the Python ValueError).</exception>
    public FeatureVector Build(EngineHistory history)
    {
        EnsureNotEmpty(history);
        var values = ExtractKeptSensors(history);
        var last = history.Count - 1;
        return new FeatureVector(history.Unit, history.Readings[last].Cycle, ComputeRow(values, last));
    }

    /// <summary>
    /// Features for EVERY row of <paramref name="history"/>, oldest first. Each row sees only itself and earlier rows
    /// (no look-ahead). Mirrors features.py::build_features over one engine; used for batch scoring of a whole history.
    /// </summary>
    /// <exception cref="ArgumentException">The history is empty.</exception>
    public IReadOnlyList<FeatureVector> BuildAll(EngineHistory history)
    {
        EnsureNotEmpty(history);
        var values = ExtractKeptSensors(history);
        var result = new FeatureVector[history.Count];
        for (var t = 0; t < history.Count; t++) // Python: `for t in range(len(engine))`
            result[t] = new FeatureVector(history.Unit, history.Readings[t].Cycle, ComputeRow(values, t));
        return result;
    }

    private static void EnsureNotEmpty(EngineHistory history)
    {
        ArgumentNullException.ThrowIfNull(history);
        if (history.IsEmpty) // Python: `if history.empty: raise ValueError(...)`
            throw new ArgumentException("history is empty: at least one cycle is needed to build features", nameof(history));
    }

    /// <summary>
    /// Kept sensor values as a [T, S] matrix (row = cycle, column = kept sensor).
    /// Mirrors `values = engine[list(kept_sensors)].to_numpy(dtype=np.float64)`.
    /// </summary>
    private double[,] ExtractKeptSensors(EngineHistory history)
    {
        var values = new double[history.Count, _sensorIndices.Length];
        for (var t = 0; t < history.Count; t++)
        {
            var sensors = history.Readings[t].Sensors;
            for (var s = 0; s < _sensorIndices.Length; s++)
                values[t, s] = sensors[_sensorIndices[s]];
        }
        return values;
    }

    /// <summary>
    /// One feature row for position <paramref name="t"/>. Each block mirrors one numpy line of build_features,
    /// written in the same arithmetic order (sequential sums oldest -> newest) to keep rounding differences negligible.
    /// </summary>
    private double[] ComputeRow(double[,] values, int t)
    {
        var start = Math.Max(0, t - _window + 1); // Python: win = values[max(0, t - window + 1) : t + 1]
        var n = t - start + 1;                    // Python: n = win.shape[0]
        var sensorCount = _sensorIndices.Length;
        var row = new double[sensorCount * StatCount];

        // Centred positions x_i - x_bar for the slope. Python: x = np.arange(n) - (n - 1) / 2.0
        var xBar = (n - 1) / 2.0;
        var sxx = 0.0; // Python: (x @ x), the slope denominator
        for (var i = 0; i < n; i++)
        {
            var x = i - xBar;
            sxx += x * x;
        }

        for (var s = 0; s < sensorCount; s++)
        {
            // s_last. Python: last = win[-1]
            var last = values[t, s];

            // s_mean. Python: mean = win.sum(axis=0) / n
            var sum = 0.0;
            for (var i = start; i <= t; i++)
                sum += values[i, s];
            var mean = sum / n;

            // s_std, population (ddof = 0), two-pass. Python: dev = win - mean; std = np.sqrt((dev * dev).sum(axis=0) / n)
            // s_slope numerator in the same pass. Python: (x @ dev)
            var sumSq = 0.0;
            var sxy = 0.0;
            for (var i = start; i <= t; i++)
            {
                var dev = values[i, s] - mean;
                sumSq += dev * dev;
                sxy += (i - start - xBar) * dev;
            }
            var std = Math.Sqrt(sumSq / n);

            // s_slope, least squares against position. Python: slope = (x @ dev) / (x @ x) if n > 1 else 0
            var slope = n > 1 ? sxy / sxx : 0.0;

            // Noise floor (ADR-0010). Python: std = np.where(np.abs(std) < NOISE_FLOOR, 0.0, std), same for slope
            if (Math.Abs(std) < _noiseFloor) std = 0.0;
            if (Math.Abs(slope) < _noiseFloor) slope = 0.0;

            // Interleave per sensor: [last, mean, std, slope]. Python: np.stack([last, mean, std, slope], axis=1).reshape(-1)
            var o = s * StatCount;
            row[o] = last;
            row[o + 1] = mean;
            row[o + 2] = std;
            row[o + 3] = slope;
        }

        return row;
    }

    /// <summary>"s2" -> 1 (0-based index into SensorReading.Sensors). Rejects anything outside s1..s21.</summary>
    private static int ParseSensorIndex(string name)
    {
        if (name.Length > 1 && name[0] == 's' && int.TryParse(name.AsSpan(1), out var number)
            && number is >= 1 and <= SensorReading.SensorCount)
            return number - 1;
        throw new ArgumentException($"unknown sensor name '{name}' in kept_sensors (expected s1..s21)");
    }
}
