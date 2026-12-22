using EngineTwin.Api.Inference;
using EngineTwin.Core.Features;
using EngineTwin.Core.Models;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>Shares one OnnxRulPredictor across the tests in this class, as the app does (singleton).</summary>
public sealed class PredictorFixture : IDisposable
{
    /// <summary>The predictor under test, loaded from the copied artifacts/rul_model.onnx.</summary>
    public OnnxRulPredictor Predictor { get; } = new(Artifacts.Spec, Artifacts.ModelPath);

    /// <inheritdoc />
    public void Dispose() => Predictor.Dispose();
}

/// <summary>
/// ONNX prediction parity (ADR-0008): OnnxRulPredictor must reproduce the predictions ml/export_parity.py recorded
/// with Python onnxruntime, within 1e-4, both raw and clamped to [0, 125].
/// (a) Python features in: isolates the ONNX Runtime call. (b) C# features in: the full C# pipeline.
/// </summary>
public sealed class PredictorParityTests(PredictorFixture fixture, ITestOutputHelper output) : IClassFixture<PredictorFixture>
{
    private static readonly FeatureBuilder Builder = new(Artifacts.Spec);
    private readonly OnnxRulPredictor _predictor = fixture.Predictor;
    private static double Tolerance => Artifacts.Parity.Tolerance;

    [Fact]
    public void Single_calls_on_python_features_match_expected_predictions()
    {
        foreach (var sample in Artifacts.Parity.Samples)
        {
            var p = _predictor.Predict(sample.ToPythonFeatureVector());
            AssertMatches(sample, p.RawRul, p.Rul, "single, Python features");
        }
    }

    [Fact]
    public void Batch_call_on_python_features_matches_expected_predictions()
    {
        var samples = Artifacts.Parity.Samples;
        var predictions = _predictor.PredictBatch(samples.Select(s => s.ToPythonFeatureVector()).ToArray());

        Assert.Equal(samples.Count, predictions.Count);
        for (var i = 0; i < samples.Count; i++)
        {
            Assert.Equal(samples[i].Unit, predictions[i].Unit);   // order preserved
            Assert.Equal(samples[i].Cycle, predictions[i].Cycle);
            AssertMatches(samples[i], predictions[i].RawRul, predictions[i].Rul, "batch, Python features");
        }
    }

    [Fact]
    public void End_to_end_csharp_features_match_expected_predictions()
    {
        // The full C# path: raw history -> FeatureBuilder -> float32 -> ONNX -> clamp.
        var samples = Artifacts.Parity.Samples;
        var vectors = samples.Select(s => Builder.Build(s.ToEngineHistory())).ToArray();
        var batch = _predictor.PredictBatch(vectors);

        var maxRaw = 0.0;
        for (var i = 0; i < samples.Count; i++)
        {
            var single = _predictor.Predict(vectors[i]);
            AssertMatches(samples[i], single.RawRul, single.Rul, "single, C# features");
            AssertMatches(samples[i], batch[i].RawRul, batch[i].Rul, "batch, C# features");
            maxRaw = Math.Max(maxRaw, Math.Max(
                Math.Abs(single.RawRul - samples[i].ExpectedPrediction),
                Math.Abs(batch[i].RawRul - samples[i].ExpectedPrediction)));
        }

        output.WriteLine($"PARITY predictions (C# features, single and batch): max abs diff {maxRaw:E3} over {samples.Count} samples");
    }

    [Fact]
    public void Upper_clamp_is_exercised_by_real_samples()
    {
        // Guards the test data itself: some samples predict above the cap, so the clamp is really checked above.
        var above = Artifacts.Parity.Samples.Where(s => s.ExpectedPrediction > Artifacts.Spec.RulCap).ToArray();
        Assert.NotEmpty(above);
        foreach (var s in above)
            Assert.Equal(Artifacts.Spec.RulCap, _predictor.Predict(s.ToPythonFeatureVector()).Rul);
    }

    [Fact]
    public void Empty_batch_returns_empty_result()
    {
        Assert.Empty(_predictor.PredictBatch([]));
    }

    [Fact]
    public void Wrong_feature_count_is_rejected()
    {
        var tooShort = new FeatureVector(1, 1, new double[Artifacts.Spec.FeatureCount - 1]);
        var ex = Assert.Throws<ArgumentException>(() => _predictor.Predict(tooShort));
        Assert.Contains("expected 64", ex.Message);
    }

    [Fact]
    public void Missing_model_file_fails_with_a_clear_message()
    {
        var ex = Assert.Throws<FileNotFoundException>(() => new OnnxRulPredictor(Artifacts.Spec, "does-not-exist.onnx"));
        Assert.Contains("ONNX model not found", ex.Message);
    }

    [Fact]
    public void Spec_with_wrong_input_name_is_rejected_at_load()
    {
        var spec = Artifacts.Spec with { Model = Artifacts.Spec.Model with { InputName = "wrong" } };
        var ex = Assert.Throws<InvalidOperationException>(() => new OnnxRulPredictor(spec, Artifacts.ModelPath));
        Assert.Contains("no input 'wrong'", ex.Message);
    }

    private static void AssertMatches(ParitySample sample, double raw, double clamped, string path)
    {
        var rawDiff = Math.Abs(raw - sample.ExpectedPrediction);
        var clampedDiff = Math.Abs(clamped - sample.ExpectedPredictionClamped);
        Assert.True(rawDiff <= Tolerance,
            $"[{path}] unit {sample.Unit} cycle {sample.Cycle}: raw {raw:R} vs expected {sample.ExpectedPrediction:R} (diff {rawDiff:E3})");
        Assert.True(clampedDiff <= Tolerance,
            $"[{path}] unit {sample.Unit} cycle {sample.Cycle}: clamped {clamped:R} vs expected {sample.ExpectedPredictionClamped:R} (diff {clampedDiff:E3})");
        Assert.InRange(clamped, 0.0, Artifacts.Spec.RulCap);
    }
}
