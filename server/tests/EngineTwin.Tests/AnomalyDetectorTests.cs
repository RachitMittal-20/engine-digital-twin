using EngineTwin.Core.Health;
using EngineTwin.Core.Models;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// The anomaly rule (ADR-0012) on synthetic data where z = s2 - 100 exactly (see HealthFixtures):
/// the 3-consecutive-cycle rule, the threshold boundary, one event per run, clearing, and streaming = batch.
/// </summary>
public sealed class AnomalyDetectorTests
{
    private static readonly ComponentMap Map = HealthFixtures.Synthetic();
    private static readonly AnomalyDetector Detector = new(Map);

    // Scans a history whose post-baseline s2 values are `after` (cycles 21, 22, ...).
    private static AnomalyScan ScanS2(params double[] after)
    {
        var history = HealthFixtures.S2History(1, after);
        var baseline = BaselineProfile.FromHistory(history, Map);
        return Detector.Scan(history, baseline);
    }

    [Fact]
    public void Two_consecutive_out_of_range_cycles_raise_nothing()
    {
        var scan = ScanS2(105, 105, 100, 100);

        Assert.Empty(scan.Events);
        Assert.Empty(scan.Active);
    }

    [Fact]
    public void Three_consecutive_out_of_range_cycles_raise_one_event_on_the_third()
    {
        var scan = ScanS2(103, 104, 105);

        var e = Assert.Single(scan.Events);
        Assert.Equal(1, e.Unit);
        Assert.Equal("s2", e.Sensor);
        Assert.Equal("T24", e.Symbol);
        Assert.Equal(EngineComponent.Fan, e.Component);                                         // s2's primary in the synthetic map
        Assert.Equal([EngineComponent.Fan, EngineComponent.Lpc, EngineComponent.Nozzle], e.Components);
        Assert.Equal(23, e.Cycle);      // the third out-of-range cycle
        Assert.Equal(21, e.FirstCycle); // the start of the streak
        Assert.Equal(5.0, e.Z);         // z at the confirming cycle
        Assert.Equal([e], scan.Active);
    }

    [Fact]
    public void Exactly_the_threshold_counts_and_just_below_does_not()
    {
        Assert.Single(ScanS2(103, 103, 103).Events);      // |z| = 3.0 exactly: ">=" counts it
        Assert.Empty(ScanS2(103, 102.99, 103).Events);    // 2.99 breaks the streak
    }

    [Fact]
    public void An_in_range_cycle_resets_the_streak()
    {
        // 2 out, 1 in, 2 out: never 3 in a row.
        Assert.Empty(ScanS2(104, 104, 100, 104, 104).Events);

        // A third out-of-range cycle after the reset completes the NEW streak.
        var e = Assert.Single(ScanS2(104, 104, 100, 104, 104, 104).Events);
        Assert.Equal(24, e.FirstCycle);
        Assert.Equal(26, e.Cycle);
    }

    [Fact]
    public void Readings_below_baseline_count_and_keep_their_sign()
    {
        var e = Assert.Single(ScanS2(97, 96, 95).Events);
        Assert.Equal(-5.0, e.Z);
    }

    [Fact]
    public void The_rule_uses_absolute_z_so_alternating_signs_still_count()
    {
        // An erratic sensor (+4, -4, +4) is out of range three times in a row.
        var e = Assert.Single(ScanS2(104, 96, 104).Events);
        Assert.Equal(4.0, e.Z);
    }

    [Fact]
    public void An_anomaly_stays_active_without_repeating_its_event()
    {
        var scan = ScanS2(Enumerable.Repeat(106.0, 10).ToArray());

        var e = Assert.Single(scan.Events);
        Assert.Equal(23, e.Cycle);
        Assert.Equal([e], scan.Active); // still active at cycle 30
    }

    [Fact]
    public void Three_in_range_cycles_clear_an_anomaly_and_a_new_streak_raises_a_new_event()
    {
        // Raise (21-23), 3 in range (24-26) clear it, a new streak (27-29) raises again.
        var scan = ScanS2(105, 105, 105, 100, 100, 100, 105, 105, 105);

        Assert.Equal([23, 29], scan.Events.Select(e => e.Cycle));
        Assert.Equal(29, Assert.Single(scan.Active).Cycle);
    }

    [Fact]
    public void Fewer_than_three_in_range_cycles_do_not_clear()
    {
        // Raise, 2 in range, back out of range: still the SAME anomaly, no second event.
        var scan = ScanS2(105, 105, 105, 100, 100, 105, 105, 105);

        Assert.Equal(23, Assert.Single(scan.Events).Cycle);
        Assert.Equal(23, Assert.Single(scan.Active).Cycle);

        // And 2 in-range cycles at the end leave it active.
        Assert.Single(ScanS2(105, 105, 105, 100, 100).Active);
        // While 3 clear it.
        Assert.Empty(ScanS2(105, 105, 105, 100, 100, 100).Active);
    }

    [Fact]
    public void Baseline_cycles_are_not_evaluated()
    {
        var history = HealthFixtures.S2History(1, [105, 105, 105]);
        var tracker = Detector.CreateTracker(BaselineProfile.FromHistory(history, Map));

        foreach (var reading in history.Readings.Take(20))
            Assert.Empty(tracker.Observe(reading));
        Assert.Empty(tracker.LatestZ);          // nothing evaluated yet
        Assert.Equal(20, tracker.LastCycle);

        Assert.Empty(tracker.Observe(history.Readings[20]));
        Assert.Equal(5.0, tracker.LatestZ["s2"]);
        Assert.Equal(0.0, tracker.LatestZ["s3"]);
    }

    [Fact]
    public void Threshold_and_streak_length_are_configurable()
    {
        var strict = new AnomalyDetector(Map, new AnomalyOptions { ZThreshold = 2.0, ConsecutiveCycles = 1, ClearCycles = 1 });
        var history = HealthFixtures.S2History(1, [102, 100, 102]);
        var scan = strict.Scan(history, BaselineProfile.FromHistory(history, Map));

        Assert.Equal([21, 23], scan.Events.Select(e => e.Cycle)); // one cycle raises, one cycle clears
    }

    [Fact]
    public void Several_sensors_raise_separate_events_in_sensor_order()
    {
        var history = HealthFixtures.HistoryWith(1, Enumerable.Repeat<Func<int, SensorReading>>(
            c => HealthFixtures.Reading(1, c, (2, 110), (4, 90)), 3));
        var scan = Detector.Scan(history, BaselineProfile.FromHistory(history, Map));

        Assert.Equal(["s2", "s4"], scan.Events.Select(e => e.Sensor));
        Assert.Equal([EngineComponent.Fan, EngineComponent.Hpt], scan.Events.Select(e => e.Component));
        Assert.All(scan.Events, e => Assert.Equal(23, e.Cycle));
    }

    [Fact]
    public void Streaming_one_cycle_at_a_time_matches_the_batch_scan()
    {
        double[] values = [101, 104, 105, 106, 100, 99, 100, 100, 96, 95, 94, 93, 100];
        var history = HealthFixtures.S2History(1, values);
        var baseline = BaselineProfile.FromHistory(history, Map);

        var tracker = Detector.CreateTracker(baseline);
        var streamed = history.Readings.SelectMany(tracker.Observe).ToArray();
        var batch = Detector.Scan(history, baseline);

        Assert.Equal(batch.Events, streamed);
        Assert.Equal(batch.Active, tracker.Active);
        Assert.Equal(2, batch.Events.Count); // 104-106 and 96-94
    }

    [Fact]
    public void Tracker_rejects_out_of_order_cycles_and_other_units()
    {
        var history = HealthFixtures.S2History(1, [100]);
        var tracker = Detector.CreateTracker(BaselineProfile.FromHistory(history, Map));
        tracker.Observe(history.Readings[20]);

        Assert.Throws<ArgumentException>(() => tracker.Observe(history.Readings[20]));          // same cycle again
        Assert.Throws<ArgumentException>(() => tracker.Observe(HealthFixtures.Reading(2, 22))); // another engine
    }

    [Theory]
    [InlineData(0.0, 3, 3)]
    [InlineData(double.NaN, 3, 3)]
    [InlineData(3.0, 0, 3)]
    [InlineData(3.0, 3, 0)]
    public void Invalid_options_are_rejected(double threshold, int consecutive, int clear) =>
        Assert.Throws<ArgumentException>(() => new AnomalyDetector(Map,
            new AnomalyOptions { ZThreshold = threshold, ConsecutiveCycles = consecutive, ClearCycles = clear }));

    [Fact]
    public void Defaults_are_three_sigma_three_cycles()
    {
        var o = new AnomalyOptions();
        Assert.Equal(3.0, o.ZThreshold);
        Assert.Equal(3, o.ConsecutiveCycles);
        Assert.Equal(3, o.ClearCycles);
    }
}
