using System.Diagnostics;
using EngineTwin.Api.Data;
using EngineTwin.Api.Inference;
using EngineTwin.Core.Fleet;
using EngineTwin.Core.Health;
using EngineTwin.Core.Models;
using EngineTwin.Core.Prediction;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// Checks the demo claims on the REAL FD003 test set and the REAL model: "the fleet opens with a mix of Healthy, Watch
/// and Critical" (ADR-0019) and "it still looks like that after a long run" (ADR-0021). Skips itself when data/raw is
/// absent (git-ignored, so skipped in CI).
/// </summary>
public sealed class RealFleetTests
{
    // Builds the real fleet exactly as FleetReplayService does: staged slots, the other test engines as the reserve.
    // The back-fill (ADR-0024) goes through ONNX too, or through <backfill> when a test wants to time it.
    private static (FleetSimulator Simulator, IReadOnlyList<FleetSlot> Slots, OnnxRulPredictor Onnx, FleetOptions Options) RealFleet(
        Func<OnnxRulPredictor, IRulPredictor>? backfill = null)
    {
        var raw = Artifacts.RawDataDirectory();
        Assert.SkipWhen(raw is null || !File.Exists(Path.Combine(raw, "test_FD003.txt")),
            "data/raw/test_FD003.txt is not present (git-ignored; expected in CI)");

        var trueRul = CmapssLoader.LoadTrueRul(Path.Combine(raw!, "RUL_FD003.txt"));
        var candidates = CmapssLoader.LoadFleet(Path.Combine(raw!, "test_FD003.txt"))
            .Select(h => new EngineTrajectory(h.Unit, h, trueRul[h.Unit])).ToArray();
        var options = new FleetOptions();
        var slots = FleetSelector.Select(candidates, options);
        var inFleet = slots.Select(s => s.Trajectory.Unit).ToHashSet();
        var reserve = candidates.Where(c => !inFleet.Contains(c.Unit)).ToArray();

        var onnx = new OnnxRulPredictor(Artifacts.Spec, Artifacts.ModelPath);
        return (FleetFixtures.Simulator(slots, onnx, options, reserve, backfill?.Invoke(onnx) ?? onnx), slots, onnx, options);
    }

    private static Dictionary<HealthStatus, int> Mix(TickResult tick) =>
        tick.Engines.GroupBy(e => e.Assessment.Status).ToDictionary(g => g.Key, g => g.Count());

    [Fact]
    public void Real_test_set_opens_with_a_mix_of_all_three_statuses_and_every_engine_has_runway()
    {
        var (sim, slots, onnx, options) = RealFleet();
        using var _ = onnx;

        var opening = sim.Start(DateTimeOffset.UnixEpoch);

        Assert.Equal(20, slots.Count);
        Assert.All(slots, s => Assert.True(s.Trajectory.Length - s.StartCycle >= options.MinRunwayCycles));
        var byStatus = Mix(opening);
        // At least 3 of each of the three bands: the demo must show all three colours on the first screen.
        Assert.True(byStatus.GetValueOrDefault(HealthStatus.Healthy) >= 3, string.Join(", ", byStatus));
        Assert.True(byStatus.GetValueOrDefault(HealthStatus.Watch) >= 3, string.Join(", ", byStatus));
        Assert.True(byStatus.GetValueOrDefault(HealthStatus.Critical) >= 3, string.Join(", ", byStatus));
    }

    [Fact]
    public void After_500_ticks_the_status_mix_is_in_the_same_range_as_at_tick_0()
    {
        // "Same range" is made concrete here (ADR-0021): at tick 500 each status count is within 4 engines of its tick-0
        // count; at EVERY tick from 0 to 500 it is within 5; no engine is ever left in the Serviced pause; the fleet
        // keeps its size. Bounds were chosen after measuring the real run (docs/performance.md), not before.
        var (sim, _, onnx, _) = RealFleet();
        using var _ = onnx;

        var opening = sim.Start(DateTimeOffset.UnixEpoch);
        var start = Mix(opening);
        var swaps = 0;
        var seen = new List<Dictionary<HealthStatus, int>> { start }; // the mix at every tick, for the numbers in docs/performance.md
        TickResult tick = opening;
        for (var i = 1; i <= 500; i++)
        {
            tick = sim.Tick(DateTimeOffset.UnixEpoch);
            swaps += tick.Events.Count;

            Assert.Equal(20, tick.Engines.Count);
            Assert.All(tick.Engines, e => Assert.Equal(EnginePhase.Running, e.Phase)); // a swap is immediate; nobody waits as "Serviced"
            var mix = Mix(tick);
            seen.Add(mix);
            foreach (var status in new[] { HealthStatus.Healthy, HealthStatus.Watch, HealthStatus.Critical })
                Assert.True(Math.Abs(mix.GetValueOrDefault(status) - start.GetValueOrDefault(status)) <= 5,
                    $"tick {i}: {status} = {mix.GetValueOrDefault(status)}, tick 0 had {start.GetValueOrDefault(status)}");
        }

        var end = Mix(tick);
        foreach (var status in new[] { HealthStatus.Healthy, HealthStatus.Watch, HealthStatus.Critical })
            Assert.InRange(end.GetValueOrDefault(status), start.GetValueOrDefault(status) - 4, start.GetValueOrDefault(status) + 4);
        // Printed so the figures in docs/performance.md come from this run (project rule: never invent numbers).
        foreach (var status in new[] { HealthStatus.Healthy, HealthStatus.Watch, HealthStatus.Critical })
        {
            var counts = seen.Select(m => m.GetValueOrDefault(status)).ToArray();
            TestContext.Current.TestOutputHelper?.WriteLine(
                $"MIX {status}: tick0={start.GetValueOrDefault(status)} tick500={end.GetValueOrDefault(status)} min={counts.Min()} max={counts.Max()} mean={counts.Average():F2}");
        }
        TestContext.Current.TestOutputHelper?.WriteLine($"MIX swaps in 500 ticks={swaps}, reserve={sim.ReserveCount}");

        Assert.True(swaps > 50, $"only {swaps} engines were serviced in 500 ticks; the test would prove nothing");
    }

    [Fact]
    public void Join_cost_of_the_backfill_on_the_real_fleet()
    {
        // Measures what ADR-0024 adds: the opening back-fill of 20 engines, and the cost of a tick on which an engine
        // joins versus one on which nobody does. Printed for docs/performance.md; the only assertions are sanity checks.
        var timer = (StopwatchPredictor?)null;
        var (sim, _, onnx, _) = RealFleet(o => timer = new StopwatchPredictor(o));
        using var _ = onnx;

        // Warm the ONNX session first, so the opening figure is not the one-off session start-up.
        onnx.PredictBatch([new FeatureVector(1, 1, new double[Artifacts.Spec.FeatureCount])]);

        var started = Stopwatch.GetTimestamp();
        var opening = sim.Start(DateTimeOffset.UnixEpoch);
        var openingMs = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        var openingRows = opening.Backfills.Sum(b => b.Points.Count);
        var (rows0, onnx0) = timer!.Calls.Single();

        Assert.Equal(20, opening.Backfills.Count);
        Assert.Equal(openingRows, rows0);
        Assert.All(opening.Backfills, b => Assert.Equal(1, b.Points[0].Cycle)); // every chart starts at cycle 1

        var quiet = new List<double>();
        var joining = new List<double>();
        var joinRows = new List<int>();
        var joinOnnx = new List<double>();
        for (var i = 1; i <= 500; i++)
        {
            var calls = timer.Calls.Count;
            var t0 = Stopwatch.GetTimestamp();
            var tick = sim.Tick(DateTimeOffset.UnixEpoch);
            var ms = Stopwatch.GetElapsedTime(t0).TotalMilliseconds;
            if (tick.Backfills.Count == 0)
            {
                quiet.Add(ms);
                continue;
            }
            joining.Add(ms);
            joinRows.Add(tick.Backfills.Sum(b => b.Points.Count));
            joinOnnx.Add(timer.Calls[calls].Ms); // the one back-fill call of this tick
            Assert.Equal(calls + 1, timer.Calls.Count);
        }

        static string P(List<double> v) =>
            v.Count == 0 ? "n/a" : $"p50={Pct(v, 0.50):F2} p95={Pct(v, 0.95):F2} max={v.Max():F2}";
        static double Pct(List<double> v, double p) => LatencyTracker.Percentile(v.Order().ToArray(), p);

        var output = TestContext.Current.TestOutputHelper;
        output?.WriteLine($"JOIN opening: {openingRows} back-filled cycles for 20 engines; Start() total {openingMs:F2} ms, of which the back-fill ONNX call {onnx0:F2} ms");
        output?.WriteLine($"JOIN ticks without a join: n={quiet.Count} {P(quiet)} ms");
        output?.WriteLine($"JOIN ticks with a join: n={joining.Count} {P(joining)} ms; back-fill ONNX call {P(joinOnnx)} ms");
        output?.WriteLine($"JOIN rows per joining tick: min={joinRows.DefaultIfEmpty().Min()} median={(joinRows.Count > 0 ? joinRows.Order().ElementAt(joinRows.Count / 2) : 0)} max={joinRows.DefaultIfEmpty().Max()}");

        Assert.NotEmpty(joining);
    }

    // Wraps a predictor and records (rows, milliseconds) of every batched call. Used by the join-cost test only.
    private sealed class StopwatchPredictor(IRulPredictor inner) : IRulPredictor
    {
        public List<(int Rows, double Ms)> Calls { get; } = [];

        public RulPrediction Predict(FeatureVector features) => PredictBatch([features])[0];

        public IReadOnlyList<RulPrediction> PredictBatch(IReadOnlyList<FeatureVector> features)
        {
            var t0 = Stopwatch.GetTimestamp();
            var result = inner.PredictBatch(features);
            Calls.Add((features.Count, Stopwatch.GetElapsedTime(t0).TotalMilliseconds));
            return result;
        }
    }
}
