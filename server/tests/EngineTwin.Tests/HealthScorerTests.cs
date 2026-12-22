using EngineTwin.Core.Health;
using EngineTwin.Core.Models;
using EngineTwin.Core.Prediction;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// HealthOptions bands and the HealthScorer formulas (ADR-0013). Synthetic data: z = sensor - 100 exactly.
/// Synthetic links: Fan s2; Lpc s2 (1), s3 (0.5); Hpc s3; Combustor s3 (0.5); Hpt s4; Lpt s4; Nozzle s2 (0.5), s4 (1).
/// </summary>
public sealed class HealthScorerTests
{
    private static readonly ComponentMap Map = HealthFixtures.Synthetic();
    private static readonly HealthScorer Scorer = new(Map, rulCap: 125);
    private static readonly HealthOptions Defaults = new();

    // ---------- Status bands ----------

    [Theory]
    [InlineData(0.0, HealthStatus.Critical)]
    [InlineData(39.99, HealthStatus.Critical)]
    [InlineData(40.0, HealthStatus.Watch)]
    [InlineData(69.99, HealthStatus.Watch)]
    [InlineData(70.0, HealthStatus.Healthy)]
    [InlineData(100.0, HealthStatus.Healthy)]
    public void Band_boundaries(double score, HealthStatus expected) =>
        Assert.Equal(expected, Defaults.StatusFor(score));

    [Fact]
    public void Bands_come_from_the_options()
    {
        var custom = new HealthOptions { HealthyMin = 80, WatchMin = 50 };

        Assert.Equal(HealthStatus.Watch, custom.StatusFor(79.99));
        Assert.Equal(HealthStatus.Healthy, custom.StatusFor(80));
        Assert.Equal(HealthStatus.Critical, custom.StatusFor(49.99));
        Assert.Equal(HealthStatus.Watch, custom.StatusFor(50));
    }

    [Fact]
    public void NaN_score_has_no_band() => Assert.Throws<ArgumentException>(() => Defaults.StatusFor(double.NaN));

    [Theory]
    [InlineData(70, 70)]    // overlapping bands
    [InlineData(80, 70)]    // inverted bands
    [InlineData(0, 70)]     // Watch from 0 would leave no Critical band
    [InlineData(40, 101)]   // Healthy unreachable
    public void Inconsistent_bands_are_rejected(double watchMin, double healthyMin) =>
        Assert.Throws<ArgumentException>(() => new HealthScorer(Map, 125, new HealthOptions { WatchMin = watchMin, HealthyMin = healthyMin }));

    [Fact]
    public void Other_invalid_options_are_rejected()
    {
        Assert.Throws<ArgumentException>(() => new HealthScorer(Map, 125, new HealthOptions { DriftWindow = 0 }));
        Assert.Throws<ArgumentException>(() => new HealthScorer(Map, 125, new HealthOptions { DriftFullHealth = 6, DriftZeroHealth = 6 }));
        Assert.Throws<ArgumentException>(() => new HealthScorer(Map, 125, new HealthOptions { AnomalyPenaltyPerSensor = -1 }));
        Assert.Throws<ArgumentOutOfRangeException>(() => new HealthScorer(Map, 0));
    }

    // ---------- Engine health ----------

    [Theory]
    [InlineData(125.0, 100.0)]
    [InlineData(62.5, 50.0)]
    [InlineData(50.0, 40.0)]     // RUL 50 is exactly the Watch/Critical boundary
    [InlineData(87.5, 70.0)]     // RUL 87.5 is exactly the Healthy/Watch boundary
    [InlineData(0.0, 0.0)]
    [InlineData(150.0, 100.0)]   // clamped to the cap
    [InlineData(-5.0, 0.0)]      // clamped to 0
    public void Rul_score_is_rul_over_cap(double rul, double expected) =>
        Assert.Equal(expected, Scorer.RulScore(rul), 1e-12);

    [Theory]
    [InlineData(125.0, 0, 100.0)]
    [InlineData(125.0, 1, 95.0)]
    [InlineData(125.0, 2, 90.0)]
    [InlineData(125.0, 4, 80.0)]
    [InlineData(125.0, 10, 80.0)]  // penalty capped at 20
    [InlineData(62.5, 3, 35.0)]    // 50 - 15
    [InlineData(10.0, 3, 0.0)]     // 8 - 15 clamps at 0
    public void Active_anomalies_reduce_engine_health_up_to_the_cap(double rul, int activeSensors, double expected) =>
        Assert.Equal(expected, Scorer.EngineScore(rul, activeSensors), 1e-12);

    // ---------- Component health ----------

    [Theory]
    [InlineData(0.0, 100.0)]
    [InlineData(1.0, 100.0)]  // normal scatter: no penalty
    [InlineData(2.5, 70.0)]   // Healthy/Watch boundary
    [InlineData(3.5, 50.0)]
    [InlineData(4.0, 40.0)]   // Watch/Critical boundary
    [InlineData(6.0, 0.0)]
    [InlineData(9.0, 0.0)]
    public void Component_score_is_linear_in_drift(double drift, double expected) =>
        Assert.Equal(expected, Scorer.ComponentScore(drift), 1e-12);

    [Fact]
    public void No_drift_scores_every_component_100()
    {
        var history = HealthFixtures.S2History(1, [100, 100, 100]);
        var components = Scorer.ScoreComponents(history, BaselineProfile.FromHistory(history, Map));

        Assert.Equal(Enum.GetValues<EngineComponent>(), components.Select(c => c.Component));
        Assert.All(components, c =>
        {
            Assert.Equal(100.0, c.Score);
            Assert.Equal(HealthStatus.Healthy, c.Status);
        });
    }

    [Fact]
    public void Drift_moves_the_components_that_link_the_sensor_by_their_weights()
    {
        // s3 at 103.5 for the last 5 cycles: smoothed z = 3.5.
        var history = HealthFixtures.HistoryWith(1, Enumerable.Repeat<Func<int, SensorReading>>(
            c => HealthFixtures.Reading(1, c, (3, 103.5)), 5));
        var byId = Scorer.ScoreComponents(history, BaselineProfile.FromHistory(history, Map)).ToDictionary(c => c.Component);

        Assert.Equal(3.5, byId[EngineComponent.Hpc].Drift, 1e-12);       // only s3
        Assert.Equal(50.0, byId[EngineComponent.Hpc].Score, 1e-9);
        Assert.Equal(HealthStatus.Watch, byId[EngineComponent.Hpc].Status);
        Assert.Equal(3.5, byId[EngineComponent.Combustor].Drift, 1e-12); // only s3, weight 0.5: still a weighted MEAN
        // Lpc: (1.0 * |z_s2| + 0.5 * |z_s3|) / 1.5 = 1.75 / 1.5.
        Assert.Equal(1.75 / 1.5, byId[EngineComponent.Lpc].Drift, 1e-12);
        Assert.Equal(100.0 * (1 - (1.75 / 1.5 - 1.0) / 5.0), byId[EngineComponent.Lpc].Score, 1e-9);
        Assert.Equal(100.0, byId[EngineComponent.Fan].Score);            // s2 untouched
        Assert.Equal([new SensorDrift("s3", "T30", 1.0, 3.5)], byId[EngineComponent.Hpc].Sensors);
    }

    [Fact]
    public void Drift_uses_the_mean_of_the_last_five_readings_only()
    {
        // s4: an old spike at cycle 21 (outside the window), then 100,100,100,100,115 -> mean 103 -> z 3.
        double[] s4 = [150, 100, 100, 100, 100, 115];
        var history = HealthFixtures.HistoryWith(1, s4.Select<double, Func<int, SensorReading>>(v => c => HealthFixtures.Reading(1, c, (4, v))));
        var hpt = Scorer.ScoreComponents(history, BaselineProfile.FromHistory(history, Map)).Single(c => c.Component == EngineComponent.Hpt);

        Assert.Equal(3.0, hpt.Drift, 1e-12);
        Assert.Equal(60.0, hpt.Score, 1e-9);
    }

    [Fact]
    public void Drift_below_baseline_counts_as_drift()
    {
        var history = HealthFixtures.HistoryWith(1, Enumerable.Repeat<Func<int, SensorReading>>(
            c => HealthFixtures.Reading(1, c, (4, 96)), 5));
        var hpt = Scorer.ScoreComponents(history, BaselineProfile.FromHistory(history, Map)).Single(c => c.Component == EngineComponent.Hpt);

        Assert.Equal(4.0, hpt.Drift, 1e-12);
        Assert.Equal(HealthStatus.Watch, hpt.Status);  // exactly 40
        Assert.Equal(-4.0, hpt.Sensors.Single().Z);      // the sign is kept for display
    }

    // ---------- Assess ----------

    [Fact]
    public void Assess_combines_rul_anomalies_and_components()
    {
        var history = HealthFixtures.S2History(7, [106, 106, 106, 106, 106]);
        var baseline = BaselineProfile.FromHistory(history, Map);
        var active = new AnomalyDetector(Map).Scan(history, baseline).Active;
        var prediction = new RulPrediction(7, 25, RawRul: 70.0, Rul: 70.0);

        var a = Scorer.Assess(history, baseline, prediction, active);

        Assert.Equal(7, a.Unit);
        Assert.Equal(25, a.Cycle);
        Assert.Equal(56.0, a.RulScore, 1e-12);       // 100 * 70 / 125
        Assert.Equal(5.0, a.AnomalyPenalty);         // one active sensor (s2)
        Assert.Equal(51.0, a.Score, 1e-12);
        Assert.Equal(HealthStatus.Watch, a.Status);
        Assert.False(a.RulAtCap);
        Assert.Equal(0.0, a.Components.Single(c => c.Component == EngineComponent.Fan).Score); // drift 6 -> 0
        Assert.Single(a.ActiveAnomalies);
    }

    [Fact]
    public void Assess_counts_each_sensor_once_and_flags_a_capped_rul()
    {
        var history = HealthFixtures.S2History(3, [100]);
        var baseline = BaselineProfile.FromHistory(history, Map);
        var e = new AnomalyEvent(3, "s2", "T24", EngineComponent.Fan, [EngineComponent.Fan], 21, 19, 4.0);

        var a = Scorer.Assess(history, baseline, new RulPrediction(3, 21, 131.2, 125.0), [e, e with { Cycle = 22 }]);

        Assert.Equal(5.0, a.AnomalyPenalty); // two events, one sensor
        Assert.Equal(95.0, a.Score, 1e-12);
        Assert.True(a.RulAtCap);
    }

    [Fact]
    public void Assess_rejects_mismatched_engines()
    {
        var history = HealthFixtures.S2History(3, [100]);
        var baseline = BaselineProfile.FromHistory(history, Map);
        var otherBaseline = BaselineProfile.FromHistory(HealthFixtures.S2History(4, [100]), Map);

        Assert.Throws<ArgumentException>(() => Scorer.Assess(history, baseline, new RulPrediction(4, 21, 50, 50), []));
        Assert.Throws<ArgumentException>(() => Scorer.Assess(history, otherBaseline, new RulPrediction(3, 21, 50, 50), []));
    }
}
