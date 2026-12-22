using System.Globalization;
using System.Text.Json;

namespace EngineTwin.Api.Reports;

/// <summary>
/// The model figures quoted in the report footer, read from ml/artifacts/metrics.json (project honesty rule: every
/// metric comes from code that ran, never retyped). Any field the file lacks stays null and is left out of the footer.
/// </summary>
/// <param name="Model">Name of the selected model, as recorded by training (for example "hist_gradient_boosting").</param>
/// <param name="TestRmse">RMSE on the last recorded cycle of each test engine, scored against the true RUL.</param>
/// <param name="CvRmse">Mean cross-validation RMSE on the training engines (grouped by engine).</param>
/// <param name="TestEngines">Number of test engines behind <paramref name="TestRmse"/>.</param>
public sealed record ReportMetrics(string? Model, double? TestRmse, double? CvRmse, int? TestEngines)
{
    /// <summary>No metrics: the footer then says so.</summary>
    public static readonly ReportMetrics None = new(null, null, null, null);

    /// <summary>Reads the selected model's figures from the parsed metrics.json (null when the file was missing).</summary>
    public static ReportMetrics From(JsonElement? metrics)
    {
        if (metrics is not { ValueKind: JsonValueKind.Object } root)
            return None;

        var model = root.TryGetProperty("selected_model", out var m) && m.ValueKind == JsonValueKind.String ? m.GetString() : null;
        double? test = null, cv = null;
        if (model is not null && root.TryGetProperty("models", out var models) && models.ValueKind == JsonValueKind.Object
            && models.TryGetProperty(model, out var entry) && entry.ValueKind == JsonValueKind.Object)
        {
            test = Number(entry, "test", "rmse");
            cv = Number(entry, "cv", "rmse_mean");
        }

        int? engines = root.TryGetProperty("dataset", out var ds) && ds.ValueKind == JsonValueKind.Object
                       && ds.TryGetProperty("test_engines", out var te) && te.TryGetInt32(out var n) ? n : null;
        return new ReportMetrics(model, test, cv, engines);
    }

    private static double? Number(JsonElement parent, string group, string name) =>
        parent.TryGetProperty(group, out var g) && g.ValueKind == JsonValueKind.Object
        && g.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : null;

    /// <summary>The footer sentence, with two decimals. Says so when there are no metrics.</summary>
    public string Describe()
    {
        if (Model is null || TestRmse is null)
            return "Model metrics: ml/artifacts/metrics.json was not found, so no accuracy figures are quoted.";

        var inv = CultureInfo.InvariantCulture;
        var sb = new System.Text.StringBuilder();
        sb.Append(inv, $"Model: {Model}, exported to ONNX. Held-out test RMSE {TestRmse.Value.ToString("0.00", inv)} cycles");
        if (TestEngines is { } n)
            sb.Append(inv, $" (last cycle of each of the {n} test engines, scored against the true RUL)");
        if (CvRmse is { } cv)
            sb.Append(inv, $"; cross-validation RMSE {cv.ToString("0.00", inv)} cycles on the training engines");
        sb.Append(". The prediction is a point estimate with no confidence interval. Source: ml/artifacts/metrics.json.");
        return sb.ToString();
    }
}
