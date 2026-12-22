using EngineTwin.Api.Data;
using EngineTwin.Api.Inference;
using EngineTwin.Core.Fleet;
using EngineTwin.Core.Health;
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
    private static (FleetSimulator Simulator, IReadOnlyList<FleetSlot> Slots, OnnxRulPredictor Onnx, FleetOptions Options) RealFleet()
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
        return (FleetFixtures.Simulator(slots, onnx, options, reserve), slots, onnx, options);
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
}
