using EngineTwin.Core.Features;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// The Python/C# feature parity test (ADR-0009): FeatureBuilder must reproduce ml/features.py::build_features
/// on all 50 samples of parity_samples.json within the agreed tolerance (1e-4, feature_spec.json "parity_tolerance").
/// </summary>
public sealed class FeatureParityTests(ITestOutputHelper output)
{
    private static readonly FeatureBuilder Builder = new(Artifacts.Spec);

    /// <summary>One theory case per parity sample, labelled by engine and cycle.</summary>
    public static TheoryData<int, int> Samples()
    {
        var data = new TheoryData<int, int>();
        foreach (var s in Artifacts.Parity.Samples)
            data.Add(s.Unit, s.Cycle);
        return data;
    }

    [Fact]
    public void Parity_file_matches_the_contract_training_promised()
    {
        var parity = Artifacts.Parity;
        Assert.Equal(50, parity.Samples.Count);
        Assert.Equal(12, parity.Samples.Count(s => s.HistoryLength < Artifacts.Spec.Window)); // short-history path
        Assert.Contains(parity.Samples, s => s.HistoryLength == 1);                          // single-row path
        Assert.Equal(Artifacts.Spec.FeatureNames, parity.FeatureNames);                     // same feature order
        Assert.Equal(Artifacts.Spec.ParityTolerance, parity.Tolerance);
    }

    [Theory]
    [MemberData(nameof(Samples))]
    public void Features_match_python_within_tolerance(int unit, int cycle)
    {
        var sample = Artifacts.Parity.ByUnit(unit);
        var history = sample.ToEngineHistory();
        Assert.Equal(sample.HistoryLength, history.Count);

        var vector = Builder.Build(history);

        Assert.Equal(cycle, vector.Cycle);
        Assert.Equal(sample.Features.Count, vector.Values.Count);
        for (var i = 0; i < vector.Values.Count; i++)
        {
            var diff = Math.Abs(vector.Values[i] - sample.Features[i]);
            Assert.True(diff <= Artifacts.Parity.Tolerance,
                $"unit {unit} cycle {cycle} feature {Artifacts.Spec.FeatureNames[i]}: C# {vector.Values[i]:R} vs Python {sample.Features[i]:R} (diff {diff:E3})");
        }
    }

    [Fact]
    public void Reports_max_feature_difference_across_all_samples()
    {
        // Measures the real gap (not just pass/fail) so docs quote a number that came from code that ran.
        var maxAbs = 0.0;
        var maxRel = 0.0;
        foreach (var sample in Artifacts.Parity.Samples)
        {
            var vector = Builder.Build(sample.ToEngineHistory());
            for (var i = 0; i < vector.Values.Count; i++)
            {
                var diff = Math.Abs(vector.Values[i] - sample.Features[i]);
                maxAbs = Math.Max(maxAbs, diff);
                maxRel = Math.Max(maxRel, diff / Math.Max(Math.Abs(sample.Features[i]), 1e-300));
            }
        }

        output.WriteLine($"PARITY features: max abs diff {maxAbs:E3}, max rel diff {maxRel:E3} over {Artifacts.Parity.Samples.Count} samples x 64 features");
        Assert.True(maxAbs <= Artifacts.Parity.Tolerance);
    }

    [Fact]
    public void Features_are_identical_after_the_float32_cast()
    {
        // The tree model only ever sees float32 values. Matching within 1e-4 in float64 is not enough if a value lands on
        // the other side of a float32 rounding step near a split; ADR-0010 is the story of exactly that. Every one of the
        // 50 x 64 inputs the model receives must be bit-identical between C# and Python.
        var mismatches = new List<string>();
        foreach (var sample in Artifacts.Parity.Samples)
        {
            var csharp = Builder.Build(sample.ToEngineHistory()).ToFloat32();
            for (var i = 0; i < csharp.Length; i++)
            {
                var python = (float)sample.Features[i];
                if (csharp[i] != python)
                    mismatches.Add($"unit {sample.Unit} cycle {sample.Cycle} {Artifacts.Spec.FeatureNames[i]}: C# {csharp[i]:R} vs Python {python:R}");
            }
        }

        output.WriteLine($"PARITY float32 inputs: {mismatches.Count} mismatches over {Artifacts.Parity.Samples.Count * 64} values");
        Assert.True(mismatches.Count == 0, string.Join(Environment.NewLine, mismatches.Take(10)));
    }

    [Fact]
    public void BuildAll_rows_equal_Build_on_truncated_history()
    {
        // No look-ahead: row k of BuildAll must equal Build on the first k+1 cycles (export_parity.py checks the same in Python).
        var history = Artifacts.Parity.Samples.OrderByDescending(s => s.HistoryLength).First().ToEngineHistory();
        var all = Builder.BuildAll(history);

        Assert.Equal(history.Count, all.Count);
        foreach (var k in new[] { 0, 1, 15, 29, 30, 31, history.Count - 1 })
            Assert.Equal(Builder.Build(history.Take(k + 1)).Values, all[k].Values);
    }
}
