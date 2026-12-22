using EngineTwin.Api.Inference;

namespace EngineTwin.Tests;

/// <summary>The rolling p50/p95 of the ONNX call (step 4): nearest-rank percentiles over a fixed window.</summary>
public sealed class LatencyTrackerTests
{
    [Fact]
    public void Empty_tracker_reports_no_values()
    {
        var s = new LatencyTracker(10).Snapshot();

        Assert.Equal(0, s.Samples);
        Assert.Null(s.P50Ms);
        Assert.Null(s.P95Ms);
        Assert.Null(s.LastMs);
    }

    [Fact]
    public void Percentiles_use_the_nearest_rank_method()
    {
        var tracker = new LatencyTracker(200);
        foreach (var ms in Enumerable.Range(1, 100).Reverse()) // order must not matter
            tracker.Record(ms);

        var s = tracker.Snapshot();

        Assert.Equal(50.0, s.P50Ms); // rank ceil(0.50 * 100) = 50
        Assert.Equal(95.0, s.P95Ms); // rank ceil(0.95 * 100) = 95
        Assert.Equal(100.0, s.MaxMs);
        Assert.Equal(1.0, s.LastMs);  // the last value recorded
    }

    [Fact]
    public void Window_drops_the_oldest_samples()
    {
        var tracker = new LatencyTracker(3);
        foreach (var ms in new[] { 1.0, 2.0, 3.0, 4.0, 5.0 })
            tracker.Record(ms);

        var s = tracker.Snapshot();

        Assert.Equal(3, s.Samples);
        Assert.Equal(5, s.TotalCalls);
        Assert.Equal(4.0, s.P50Ms); // window is 3, 4, 5
        Assert.Equal(5.0, s.MaxMs);
        Assert.Equal(5.0, s.LastMs);
    }

    [Fact]
    public void Reset_forgets_everything()
    {
        var tracker = new LatencyTracker(5);
        tracker.Record(9.0);

        tracker.Reset();

        Assert.Equal(0, tracker.Snapshot().Samples);
        Assert.Equal(0, tracker.Snapshot().TotalCalls);
        Assert.Equal(0, tracker.Snapshot().TotalPredictions);
    }

    [Fact]
    public void Rows_are_summed_across_calls_and_outlive_the_window()
    {
        // "Predictions served" on the model card (step 7) is rows scored, not calls made, and counts past the window.
        var tracker = new LatencyTracker(2);
        tracker.Record(1.0, rows: 20);
        tracker.Record(1.0, rows: 19);
        tracker.Record(1.0, rows: 20);

        var s = tracker.Snapshot();

        Assert.Equal(3, s.TotalCalls);
        Assert.Equal(59, s.TotalPredictions);
        Assert.Equal(2, s.Samples);
    }

    [Fact]
    public void Record_rejects_a_negative_row_count()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => new LatencyTracker().Record(1.0, rows: -1));
    }

    [Theory]
    [InlineData(-1.0)]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    public void Record_rejects_values_that_cannot_be_a_duration(double ms)
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => new LatencyTracker().Record(ms));
    }

    [Fact]
    public void Timed_predictor_records_one_sample_per_batch()
    {
        var tracker = new LatencyTracker();
        var timed = new TimedRulPredictor(new Support.CountingPredictor(), tracker);

        timed.PredictBatch([]);
        timed.PredictBatch([]);

        Assert.Equal(2, tracker.Snapshot().TotalCalls);
        Assert.Equal(0, tracker.Snapshot().TotalPredictions); // empty batches score no rows
    }
}
