namespace EngineTwin.Core.Models;

/// <summary>
/// The feature contract written by ml/train.py to ml/artifacts/feature_spec.json.
/// Core receives it as a plain object; EngineTwin.Api.Config.FeatureSpecLoader reads the file
/// (property names map to the JSON's snake_case keys, e.g. KeptSensors = "kept_sensors").
/// Only the fields the C# side uses are modelled; the rest of the JSON is ignored.
/// </summary>
public sealed record FeatureSpec
{
    /// <summary>"kept_sensors": sensors used as model inputs, in s1..s21 order (e.g. "s2", "s3", ...).</summary>
    public required IReadOnlyList<string> KeptSensors { get; init; }

    /// <summary>"dropped_sensors": constant sensors removed from the inputs (informational on the C# side).</summary>
    public IReadOnlyList<string> DroppedSensors { get; init; } = [];

    /// <summary>"window": trailing window length in rows (30, ADR-0006).</summary>
    public required int Window { get; init; }

    /// <summary>"stats_per_sensor": the per-sensor statistics, in vector order. Must be last, mean, std, slope.</summary>
    public required IReadOnlyList<string> StatsPerSensor { get; init; }

    /// <summary>
    /// "noise_floor": std and slope with |value| below this are set to exactly 0 (1e-9, ADR-0010).
    /// Read from the spec, never hard-coded, so Python and C# cannot drift apart.
    /// </summary>
    public required double NoiseFloor { get; init; }

    /// <summary>"feature_names": the full model input order, e.g. "s2_last", "s2_mean", ...</summary>
    public required IReadOnlyList<string> FeatureNames { get; init; }

    /// <summary>"feature_count": number of model inputs (64).</summary>
    public required int FeatureCount { get; init; }

    /// <summary>"rul_cap": predictions are clamped to [0, RulCap] (ADR-0005).</summary>
    public required double RulCap { get; init; }

    /// <summary>"parity_tolerance": the agreed Python/C# tolerance (1e-4).</summary>
    public double ParityTolerance { get; init; } = 1e-4;

    /// <summary>"model": the ONNX file and its tensor names.</summary>
    public required ModelSpec Model { get; init; }
}

/// <summary>The "model" block of feature_spec.json. Checked against the loaded ONNX session by OnnxRulPredictor.</summary>
public sealed record ModelSpec
{
    /// <summary>"file": ONNX file name, resolved next to feature_spec.json.</summary>
    public required string File { get; init; }

    /// <summary>"type": model family, e.g. "hist_gradient_boosting". Shown by /health.</summary>
    public string Type { get; init; } = "";

    /// <summary>"input_name": name of the float32 [N, 64] input tensor.</summary>
    public required string InputName { get; init; }

    /// <summary>"output_name": name of the float32 [N, 1] output tensor.</summary>
    public required string OutputName { get; init; }
}
