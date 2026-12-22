using EngineTwin.Api.Inference;
using EngineTwin.Api.Replay;
using EngineTwin.Core.Fleet;
using EngineTwin.Core.Maintenance;
using EngineTwin.Tests.Support;
using Microsoft.Extensions.Options;

namespace EngineTwin.Tests;

/// <summary>
/// ADR-0024: an engine that joins the fleet (opening, rotation, restart after service) arrives with cycles 1..start-1
/// back-filled in ONE batched call, and FleetState serves that as its history. The key test proves a back-filled cycle
/// equals what the live loop produces at the same cycle, using the real ONNX model.
/// </summary>
public sealed class FleetBackfillTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 22, 9, 0, 0, TimeSpan.Zero);

    // Drift on s4 and s11 from cycle 45, so anomalies fire and the anomaly penalty path is part of the comparison.
    private static EngineTrajectory Drifting(int unit) =>
        FleetFixtures.Trajectory(unit, 100, 5.0, c => c >= 45 ? [(4, 100.0 + (c - 44)), (11, 100.0 + 0.5 * (c - 44))] : []);

    [Fact]
    public void Backfilled_cycles_equal_what_the_live_loop_computes_at_the_same_cycles()
    {
        using var onnx = new OnnxRulPredictor(Artifacts.Spec, Artifacts.ModelPath);

        // A: joins at cycle 30, then lives cycles 31..60 tick by tick.
        var live = FleetFixtures.Simulator([FleetFixtures.Slot(Drifting(1), 30)], onnx, backfill: onnx);
        var opening = live.Start(Now);
        var expected = opening.Backfills.Single().Points.Select(p => (p.Cycle, p.Rul, p.TrueRul, p.Health)).ToList();
        var states = new List<EngineState> { opening.Engines.Single() };
        for (var i = 0; i < 30; i++)
            states.Add(live.Tick(Now).Engines.Single());
        expected.AddRange(states.Select(e => (e.Cycle, e.Assessment.Rul, e.TrueRul, e.Assessment.Score)));

        // B: the same engine joins at cycle 61, so cycles 1..60 are all back-filled.
        var late = FleetFixtures.Simulator([FleetFixtures.Slot(Drifting(1), 61)], onnx, backfill: onnx);
        var backfill = late.Start(Now).Backfills.Single();

        Assert.Equal(expected, backfill.Points.Select(p => (p.Cycle, p.Rul, p.TrueRul, p.Health)));
        Assert.Contains(states, e => e.Assessment.ActiveAnomalies.Count > 0); // the comparison covered the penalty path
    }

    [Fact]
    public void Start_backfills_every_engine_from_cycle_1_in_one_batched_call()
    {
        var tick = new CountingPredictor();
        var backfill = new CountingPredictor();
        var sim = FleetFixtures.Simulator(
            [FleetFixtures.Slot(FleetFixtures.Trajectory(1, 100), 40), FleetFixtures.Slot(FleetFixtures.Trajectory(2, 100), 55)],
            tick, backfill: backfill);

        var opening = sim.Start(Now);

        Assert.Equal([39 + 54], backfill.BatchSizes); // one call for both engines
        Assert.Equal([2], tick.BatchSizes);           // the tick call is unchanged
        Assert.Equal([1, 2], opening.Backfills.Select(b => b.Unit));
        Assert.Equal(Enumerable.Range(1, 39), opening.Backfills[0].Points.Select(p => p.Cycle));
        Assert.Equal(Enumerable.Range(1, 54), opening.Backfills[1].Points.Select(p => p.Cycle));
        Assert.All(opening.Backfills, b => Assert.Equal(1, b.Lifecycle));
    }

    [Fact]
    public void Ticks_where_nobody_joins_make_no_backfill_call()
    {
        var backfill = new CountingPredictor();
        var sim = FleetFixtures.Simulator([FleetFixtures.Slot(FleetFixtures.Trajectory(1, 100), 40)], new CountingPredictor(), backfill: backfill);
        sim.Start(Now);

        var tick = sim.Tick(Now);

        Assert.Empty(tick.Backfills);
        Assert.Single(backfill.BatchSizes); // only the opening one
    }

    [Fact]
    public void A_replacement_engine_is_backfilled_on_the_tick_it_joins()
    {
        var backfill = new CountingPredictor();
        var sim = FleetFixtures.Simulator(
            [FleetFixtures.Slot(FleetFixtures.Trajectory(1, 100), 100)], new CountingPredictor(),
            reserve: [FleetFixtures.Trajectory(10, 200, 5)], backfill: backfill);
        sim.Start(Now);

        var tick = sim.Tick(Now); // engine 1 is past its last cycle: engine 10 takes the slot

        var joined = Assert.Single(tick.Engines);
        var b = Assert.Single(tick.Backfills);
        Assert.Equal(10, b.Unit);
        Assert.Equal(1, b.Lifecycle);
        Assert.Equal(Enumerable.Range(1, joined.Cycle - 1), b.Points.Select(p => p.Cycle));
        Assert.Equal([99, joined.Cycle - 1], backfill.BatchSizes);
    }

    [Fact]
    public void A_restart_after_service_is_backfilled_for_its_new_lifecycle()
    {
        var options = new FleetOptions { ServicedPauseTicks = 1, RestartCycle = 25 };
        var sim = FleetFixtures.Simulator([FleetFixtures.Slot(FleetFixtures.Trajectory(1, 40), 39)], new CountingPredictor(), options);
        sim.Start(Now);
        sim.Tick(Now); // cycle 40
        sim.Tick(Now); // Serviced

        var restart = sim.Tick(Now);

        var b = Assert.Single(restart.Backfills);
        Assert.Equal(2, b.Lifecycle);
        Assert.Equal(Enumerable.Range(1, 24), b.Points.Select(p => p.Cycle));
    }

    [Fact]
    public void FleetState_serves_the_backfill_as_history_and_keeps_the_newest_when_it_is_longer_than_the_ring()
    {
        var full = new FleetState(Options.Create(new ReplayOptions()));            // default HistoryLength 500
        var small = new FleetState(Options.Create(new ReplayOptions { HistoryLength = 10 }));
        var sim = FleetFixtures.Simulator([FleetFixtures.Slot(FleetFixtures.Trajectory(1, 100), 40)], new CountingPredictor());
        var opening = sim.Start(Now);
        var snapshot = FleetMapper.ToSnapshot(opening, 1.0, 750, new PlannerOptions());

        full.Publish(opening, snapshot);
        small.Publish(opening, snapshot);

        Assert.True(full.TryGetHistory(1, null, out _, out var all));
        Assert.Equal(Enumerable.Range(1, 40), all.Select(p => p.Cycle));
        Assert.True(small.TryGetHistory(1, null, out _, out var tail));
        Assert.Equal(Enumerable.Range(31, 10), tail.Select(p => p.Cycle));
    }

    [Fact]
    public void The_default_history_holds_the_longest_FD003_test_trajectory()
    {
        // 475 cycles is the longest engine in test_FD003.txt (counted when ADR-0024 was written).
        Assert.True(new ReplayOptions().HistoryLength >= 475);
    }
}
