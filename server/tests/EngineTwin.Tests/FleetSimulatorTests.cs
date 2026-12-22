using EngineTwin.Core.Fleet;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// The replay brain (ADR-0017): one cycle per tick, ONE batched prediction per tick, the Serviced pause and restart,
/// anomalies reported once, and a plan that leaves out serviced engines. A counting predictor replaces the ONNX model.
/// </summary>
public sealed class FleetSimulatorTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 22, 9, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Start_evaluates_every_engine_at_its_start_cycle_with_one_batch()
    {
        var predictor = new CountingPredictor();
        var sim = FleetFixtures.Simulator(
            [FleetFixtures.Slot(FleetFixtures.Trajectory(1, 100), 40), FleetFixtures.Slot(FleetFixtures.Trajectory(2, 100), 60)], predictor);

        var tick = sim.Start(Now);

        Assert.Equal(0, tick.Tick);
        Assert.Equal([40, 60], tick.Engines.Select(e => e.Cycle));
        Assert.All(tick.Engines, e => Assert.Equal(EnginePhase.Running, e.Phase));
        Assert.Equal([2], predictor.BatchSizes);
    }

    [Fact]
    public void Tick_advances_each_engine_one_cycle_and_predicts_the_whole_fleet_in_one_call()
    {
        var predictor = new CountingPredictor();
        var slots = Enumerable.Range(1, 5).Select(u => FleetFixtures.Slot(FleetFixtures.Trajectory(u, 100), 30 + u)).ToArray();
        var sim = FleetFixtures.Simulator(slots, predictor);
        sim.Start(Now);

        var tick = sim.Tick(Now.AddSeconds(1));

        Assert.Equal(1, tick.Tick);
        Assert.Equal([32, 33, 34, 35, 36], tick.Engines.Select(e => e.Cycle));
        Assert.Equal([5, 5], predictor.BatchSizes); // Start + Tick: exactly one call each, all 5 engines
    }

    [Fact]
    public void Engine_at_the_end_of_its_trajectory_is_serviced_then_restarts_from_early_cycles()
    {
        var predictor = new CountingPredictor();
        var options = new FleetOptions { ServicedPauseTicks = 2, RestartCycle = 25 };
        var sim = FleetFixtures.Simulator(
            [FleetFixtures.Slot(FleetFixtures.Trajectory(1, 40), 39), FleetFixtures.Slot(FleetFixtures.Trajectory(2, 300), 100)], predictor, options);
        sim.Start(Now);

        var t1 = sim.Tick(Now);   // engine 1 reaches its last cycle (40) and is still Running
        var t2 = sim.Tick(Now);   // past the end: Serviced
        var t3 = sim.Tick(Now);   // second Serviced tick (pause of 2)
        var t4 = sim.Tick(Now);   // pause over: restarts

        Assert.Equal((EnginePhase.Running, 40), (t1.Engines[0].Phase, t1.Engines[0].Cycle));
        Assert.Equal((EnginePhase.Serviced, 40), (t2.Engines[0].Phase, t2.Engines[0].Cycle));
        Assert.Equal(EnginePhase.Serviced, t3.Engines[0].Phase);
        Assert.Equal((EnginePhase.Running, 25), (t4.Engines[0].Phase, t4.Engines[0].Cycle));
        Assert.Equal(2, t4.Engines[0].Lifecycle);
        Assert.Equal(1, t4.Engines[1].Lifecycle); // the other engine never restarted
    }

    [Fact]
    public void A_serviced_engine_is_left_out_of_the_prediction_batch_and_the_maintenance_plan()
    {
        var predictor = new CountingPredictor();
        var sim = FleetFixtures.Simulator(
            [FleetFixtures.Slot(FleetFixtures.Trajectory(1, 40), 40), FleetFixtures.Slot(FleetFixtures.Trajectory(2, 300), 100)], predictor);
        sim.Start(Now);

        var tick = sim.Tick(Now); // engine 1 starts at its last cycle, so this tick services it

        Assert.Equal(EnginePhase.Serviced, tick.Engines[0].Phase);
        Assert.Equal([2, 1], predictor.BatchSizes); // only engine 2 was predicted on the tick
        Assert.Equal([2], tick.Plan.Select(r => r.Unit));
    }

    [Fact]
    public void A_new_anomaly_is_reported_on_the_tick_that_raises_it_and_stays_active_afterwards()
    {
        // s2 jumps by 1.0 (about 100 baseline stds) from cycle 31. The rule needs 3 consecutive cycles: raised at 33.
        var engine = FleetFixtures.Trajectory(1, 60, overrides: c => c >= 31 ? [(2, 101.0)] : []);
        var sim = FleetFixtures.Simulator([FleetFixtures.Slot(engine, 30)], new CountingPredictor());
        var start = sim.Start(Now);

        var t1 = sim.Tick(Now); // cycle 31
        var t2 = sim.Tick(Now); // cycle 32
        var t3 = sim.Tick(Now); // cycle 33: raised
        var t4 = sim.Tick(Now); // cycle 34: still active, not "new"

        Assert.Empty(start.Engines[0].Assessment.ActiveAnomalies);
        Assert.Empty(t1.Engines[0].NewAnomalies);
        Assert.Empty(t2.Engines[0].NewAnomalies);
        var raised = Assert.Single(t3.Engines[0].NewAnomalies);
        Assert.Equal("s2", raised.Sensor);
        Assert.Equal(33, raised.Cycle);
        Assert.Empty(t4.Engines[0].NewAnomalies);
        Assert.Contains(t4.Engines[0].Assessment.ActiveAnomalies, a => a.Sensor == "s2");
    }

    [Fact]
    public void Anomalies_already_active_at_the_start_are_known_but_not_announced_as_new()
    {
        var engine = FleetFixtures.Trajectory(1, 80, overrides: c => c >= 31 ? [(2, 101.0)] : []);
        var sim = FleetFixtures.Simulator([FleetFixtures.Slot(engine, 50)], new CountingPredictor());

        var start = sim.Start(Now);

        Assert.Empty(start.Engines[0].NewAnomalies);
        Assert.Contains(start.Engines[0].Assessment.ActiveAnomalies, a => a.Sensor == "s2");
    }

    [Fact]
    public void True_rul_counts_down_one_per_tick()
    {
        var engine = FleetFixtures.Trajectory(1, 100, trueRulAtEnd: 7);
        var sim = FleetFixtures.Simulator([FleetFixtures.Slot(engine, 90)], new CountingPredictor());

        var start = sim.Start(Now);
        var next = sim.Tick(Now);

        Assert.Equal(17.0, start.Engines[0].TrueRul); // 7 + (100 - 90)
        Assert.Equal(16.0, next.Engines[0].TrueRul);
    }

    [Fact]
    public void Tick_before_start_and_a_second_start_are_rejected()
    {
        var sim = FleetFixtures.Simulator([FleetFixtures.Slot(FleetFixtures.Trajectory(1, 100), 40)], new CountingPredictor());

        Assert.Throws<InvalidOperationException>(() => sim.Tick(Now));
        sim.Start(Now);
        Assert.Throws<InvalidOperationException>(() => sim.Start(Now));
    }
}
