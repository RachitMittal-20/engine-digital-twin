using EngineTwin.Core.Health;
using EngineTwin.Core.Models;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>BaselineProfile: hand-computed mean and sample std, the 20-cycle window, the resolution floor (ADR-0012).</summary>
public sealed class BaselineProfileTests
{
    private static readonly ComponentMap Map = HealthFixtures.Synthetic();

    // s2 = 1, 2, ..., n on cycles 1..n; other sensors constant at 100.
    private static EngineHistory Ramp(int unit, int n) =>
        EngineHistory.Create(unit, Enumerable.Range(1, n).Select(c => HealthFixtures.Reading(unit, c, (2, c))));

    [Fact]
    public void Mean_and_sample_std_over_the_first_20_cycles()
    {
        // s2 = 1..20: mean 10.5; sum of squared deviations = n(n^2 - 1)/12 = 665; sample variance 665/19 = 35.
        var baseline = BaselineProfile.FromHistory(Ramp(1, 20), Map);

        Assert.Equal(10.5, baseline["s2"].Mean, 1e-12);
        Assert.Equal(Math.Sqrt(35.0), baseline["s2"].Std, 1e-12);
        Assert.Equal(Math.Sqrt(35.0), baseline["s2"].EffectiveStd, 1e-12); // above the 1.0 resolution, so unchanged
        Assert.Equal(20, baseline.Cycles);
        Assert.Equal(20, baseline.LastCycle);
    }

    [Fact]
    public void Only_the_first_20_cycles_count()
    {
        // Cycles 21..60 keep ramping to 60; the baseline must not see them.
        var baseline = BaselineProfile.FromHistory(Ramp(1, 60), Map);

        Assert.Equal(10.5, baseline["s2"].Mean, 1e-12);
        Assert.Equal(Math.Sqrt(35.0), baseline["s2"].Std, 1e-12);
        Assert.Equal(20, baseline.LastCycle);
    }

    [Fact]
    public void Constant_sensor_is_floored_at_its_resolution()
    {
        // s3 never changes: std is exactly 0, the effective std is the 1.0 resolution, so z stays finite.
        var baseline = BaselineProfile.FromHistory(Ramp(1, 20), Map);

        Assert.Equal(100.0, baseline["s3"].Mean);
        Assert.Equal(0.0, baseline["s3"].Std);
        Assert.Equal(1.0, baseline["s3"].EffectiveStd);
        Assert.Equal(3.0, baseline.ZScore("s3", 103.0));
    }

    [Fact]
    public void ZScore_is_signed()
    {
        var baseline = BaselineProfile.FromHistory(Ramp(1, 20), Map);

        Assert.Equal(-2.0, baseline.ZScore("s3", 98.0));
        Assert.Equal((20.0 - 10.5) / Math.Sqrt(35.0), baseline.ZScore("s2", 20.0), 1e-12);
    }

    [Fact]
    public void Too_short_history_is_rejected()
    {
        Assert.False(BaselineProfile.CanBuild(Ramp(1, 19)));
        Assert.True(BaselineProfile.CanBuild(Ramp(1, 20)));
        var ex = Assert.Throws<ArgumentException>(() => BaselineProfile.FromHistory(Ramp(1, 19), Map));
        Assert.Contains("first 20", ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Window_length_is_configurable()
    {
        // First 4 cycles of the ramp: 1..4, mean 2.5, sample variance 5/3.
        var baseline = BaselineProfile.FromHistory(Ramp(1, 30), Map, cycles: 4);

        Assert.Equal(2.5, baseline["s2"].Mean, 1e-12);
        Assert.Equal(Math.Sqrt(5.0 / 3.0), baseline["s2"].Std, 1e-12);
        Assert.Equal(4, baseline.LastCycle);
        Assert.Throws<ArgumentOutOfRangeException>(() => BaselineProfile.FromHistory(Ramp(1, 30), Map, cycles: 1));
    }

    [Fact]
    public void Unmapped_sensor_has_no_baseline()
    {
        var baseline = BaselineProfile.FromHistory(Ramp(1, 20), Map);
        Assert.Throws<KeyNotFoundException>(() => baseline["s7"]);
    }

    [Fact]
    public void Real_histories_give_a_positive_finite_effective_std_for_every_sensor()
    {
        // Real FD003 test rows from the parity contract (in git, so this runs in CI). s6 and s10 are often constant
        // over 20 cycles; the resolution floor must keep every divisor positive.
        var samples = Artifacts.Parity.Samples.Where(s => s.HistoryLength >= BaselineProfile.DefaultCycles).ToArray();
        Assert.NotEmpty(samples);

        foreach (var sample in samples)
        {
            var baseline = BaselineProfile.FromHistory(sample.ToEngineHistory(), HealthFixtures.RealMap);
            Assert.All(baseline.Sensors, b =>
            {
                Assert.True(double.IsFinite(b.Mean));
                Assert.True(b.EffectiveStd > 0 && double.IsFinite(b.EffectiveStd), $"unit {sample.Unit} {b.Sensor}");
            });
        }
    }
}
