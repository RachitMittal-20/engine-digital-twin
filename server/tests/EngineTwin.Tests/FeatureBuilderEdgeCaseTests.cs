using EngineTwin.Core.Features;
using EngineTwin.Core.Models;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// Hand-checkable edge cases for FeatureBuilder and EngineHistory: short histories, the window cap,
/// constant sensors, empty histories and bad specs. Values here are worked out by hand, not taken from Python.
/// </summary>
public sealed class FeatureBuilderEdgeCaseTests
{
    private static readonly FeatureSpec Spec = Artifacts.Spec;                 // the real spec: s2.., window 30
    private static readonly FeatureBuilder Builder = new(Spec);
    private const double Exact = 1e-12;                                       // for values with exact closed forms

    // Index of a feature by name in the real spec, e.g. Feature("s2_mean").
    private static int Feature(string name) => Spec.FeatureNames.ToList().IndexOf(name);

    // A reading whose sensors are all `baseline`, except s2 = s2Value and s3 = s3Value.
    private static SensorReading Reading(int unit, int cycle, double s2Value, double s3Value = 100.0, double baseline = 1.0)
    {
        var sensors = Enumerable.Repeat(baseline, SensorReading.SensorCount).ToArray();
        sensors[1] = s2Value; // s2
        sensors[2] = s3Value; // s3
        return new SensorReading(unit, cycle, [0.0, 0.0, 100.0], sensors);
    }

    private static EngineHistory History(int unit, IEnumerable<double> s2Values, double s3 = 100.0) =>
        EngineHistory.Create(unit, s2Values.Select((v, i) => Reading(unit, i + 1, v, s3)));

    [Fact]
    public void Fewer_cycles_than_window_uses_all_available_rows()
    {
        // 5 cycles, s2 = 1..5: last 5, mean 3, population std sqrt(2), slope exactly 1 per cycle.
        var v = Builder.Build(History(7, [1, 2, 3, 4, 5])).Values;

        Assert.Equal(5.0, v[Feature("s2_last")], Exact);
        Assert.Equal(3.0, v[Feature("s2_mean")], Exact);
        Assert.Equal(Math.Sqrt(2.0), v[Feature("s2_std")], Exact);
        Assert.Equal(1.0, v[Feature("s2_slope")], Exact);
    }

    [Fact]
    public void Single_cycle_has_zero_std_and_zero_slope()
    {
        var v = Builder.Build(History(3, [642.5])).Values;

        Assert.Equal(642.5, v[Feature("s2_last")]);
        Assert.Equal(642.5, v[Feature("s2_mean")]);
        Assert.Equal(0.0, v[Feature("s2_std")]);
        Assert.Equal(0.0, v[Feature("s2_slope")]);   // defined as 0 when n = 1 (denominator is 0)
    }

    [Fact]
    public void Longer_history_uses_only_the_last_window_rows()
    {
        // 45 cycles of a quadratic: features at cycle 45 must equal those of a history holding only cycles 16..45.
        var values = Enumerable.Range(1, 45).Select(i => 0.01 * i * i).ToArray();
        var full = Builder.Build(History(9, values));
        var lastWindowOnly = Builder.Build(History(9, values[^Spec.Window..]));

        Assert.Equal(45, full.Cycle);
        Assert.Equal(lastWindowOnly.Values, full.Values);
        // And the mean is the mean of cycles 16..45 only, not of all 45.
        Assert.Equal(values[15..].Average(), full.Values[Feature("s2_mean")], 1e-9);
    }

    [Fact]
    public void Constant_sensor_gives_exactly_zero_std_and_slope()
    {
        // s3 held at 1589.73 (not exactly representable in binary) for 40 cycles while s2 varies.
        // Without the noise floor the sums leave ~1e-13 of rounding noise; ADR-0010 makes it exactly 0.
        var history = History(4, Enumerable.Range(1, 40).Select(i => 640.0 + 0.1 * i), s3: 1589.73);
        var v = Builder.Build(history).Values;

        Assert.Equal(1589.73, v[Feature("s3_last")]);
        Assert.Equal(1589.73, v[Feature("s3_mean")], 1e-9);
        Assert.Equal(0.0, v[Feature("s3_std")]);
        Assert.Equal(0.0, v[Feature("s3_slope")]);
        Assert.All(v, x => Assert.True(double.IsFinite(x)));         // no NaN from 0/0 anywhere
    }

    [Fact]
    public void Noise_floor_keeps_real_small_values()
    {
        // A real drift of 1e-8 per cycle is above the 1e-9 floor and must survive (mirrors the Python test).
        var v = Builder.Build(History(6, Enumerable.Range(0, 30).Select(i => 5.0 + 1e-8 * i))).Values;

        Assert.Equal(1e-8, v[Feature("s2_slope")], 1e-12);
        Assert.True(v[Feature("s2_std")] > Spec.NoiseFloor);
    }

    [Fact]
    public void Noise_floor_comes_from_the_spec()
    {
        Assert.Equal(1e-9, Spec.NoiseFloor);
        // With the floor switched off, the same constant window shows the raw rounding noise (or 0): proof the spec drives it.
        var noFloor = new FeatureBuilder(Spec with { NoiseFloor = 0.0 });
        var history = History(4, Enumerable.Range(1, 40).Select(i => 640.0 + 0.1 * i), s3: 1589.73);
        Assert.InRange(noFloor.Build(history).Values[Feature("s3_std")], 0.0, 1e-9);
        Assert.Throws<ArgumentException>(() => new FeatureBuilder(Spec with { NoiseFloor = -1.0 }));
    }

    [Fact]
    public void Empty_history_throws_a_clear_exception()
    {
        var ex = Assert.Throws<ArgumentException>(() => Builder.Build(EngineHistory.Empty(12)));
        Assert.StartsWith("history is empty: at least one cycle is needed to build features", ex.Message);

        Assert.Throws<ArgumentException>(() => Builder.BuildAll(EngineHistory.Empty(12)));
    }

    [Fact]
    public void History_sorts_readings_by_cycle()
    {
        var history = EngineHistory.Create(2, [Reading(2, 3, 30), Reading(2, 1, 10), Reading(2, 2, 20)]);

        Assert.Equal([1, 2, 3], history.Readings.Select(r => r.Cycle));
        Assert.Equal(30.0, Builder.Build(history).Values[Feature("s2_last")]); // newest cycle, not the last one passed in
    }

    [Fact]
    public void History_rejects_duplicate_cycles()
    {
        var ex = Assert.Throws<ArgumentException>(() => EngineHistory.Create(2, [Reading(2, 1, 1), Reading(2, 1, 2)]));
        Assert.Contains("not strictly increasing", ex.Message);
    }

    [Fact]
    public void History_rejects_readings_from_another_unit()
    {
        var ex = Assert.Throws<ArgumentException>(() => EngineHistory.Create(2, [Reading(2, 1, 1), Reading(5, 2, 2)]));
        Assert.Contains("does not belong to unit 2", ex.Message);
    }

    [Fact]
    public void Reading_rejects_wrong_sensor_count()
    {
        Assert.Throws<ArgumentException>(() => new SensorReading(1, 1, [0, 0, 0], new double[20]));
        Assert.Throws<ArgumentException>(() => new SensorReading(1, 1, [0, 0], new double[21]));
    }

    [Fact]
    public void Spec_with_reordered_feature_names_is_rejected()
    {
        var names = Spec.FeatureNames.ToArray();
        (names[0], names[1]) = (names[1], names[0]); // swap s2_last and s2_mean
        var ex = Assert.Throws<ArgumentException>(() => new FeatureBuilder(Spec with { FeatureNames = names }));
        Assert.Contains("feature_names", ex.Message);
    }

    [Fact]
    public void Spec_with_unknown_stats_or_sensor_is_rejected()
    {
        Assert.Throws<ArgumentException>(() => new FeatureBuilder(Spec with { StatsPerSensor = ["last", "mean", "std", "max"] }));
        Assert.Throws<ArgumentException>(() => new FeatureBuilder(Spec with { KeptSensors = ["s22"], FeatureNames = ["s22_last", "s22_mean", "s22_std", "s22_slope"], FeatureCount = 4 }));
        Assert.Throws<ArgumentException>(() => new FeatureBuilder(Spec with { Window = 0 }));
    }

    [Fact]
    public void Feature_names_follow_python_order()
    {
        // Mirrors features.py::feature_names and the spec on disk.
        Assert.Equal(Spec.FeatureNames, FeatureBuilder.FeatureNames(Spec.KeptSensors));
        Assert.Equal(["s2_last", "s2_mean", "s2_std", "s2_slope"], Spec.FeatureNames.Take(4));
        Assert.Equal(64, Builder.FeatureCount);
    }
}
