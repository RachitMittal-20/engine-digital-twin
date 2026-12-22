using EngineTwin.Core.Fleet;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// ADR-0021: when an engine finishes its trajectory a different reserve engine takes its slot, staged under the same
/// rules as the opening fleet, and a service event is raised. Synthetic trajectories and a counting predictor, so these
/// run everywhere (the real-data mix check is in <see cref="RealFleetTests"/>).
/// </summary>
public sealed class FleetRotationTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 22, 9, 0, 0, TimeSpan.Zero);

    // A fleet of the given engines, each started at its last cycle so the first Tick finishes them, plus a reserve.
    private static FleetSimulator Simulator(
        int[] fleetUnits, EngineTrajectory[] reserve, CountingPredictor predictor, FleetOptions? options = null) =>
        FleetFixtures.Simulator(
            fleetUnits.Select(u => FleetFixtures.Slot(FleetFixtures.Trajectory(u, 100), 100)).ToArray(), predictor, options, reserve);

    private static EngineTrajectory[] Reserve(params (int Unit, int Length, double EndRul)[] engines) =>
        engines.Select(e => FleetFixtures.Trajectory(e.Unit, e.Length, e.EndRul)).ToArray();

    [Fact]
    public void A_finished_engine_is_replaced_by_a_reserve_engine_and_a_service_event_is_raised()
    {
        var predictor = new CountingPredictor();
        var sim = Simulator([1, 2], Reserve((10, 200, 5), (11, 200, 60)), predictor);
        sim.Start(Now);

        var tick = sim.Tick(Now); // both engines are on their last cycle, so both are finished

        Assert.Equal(2, tick.Events.Count);
        Assert.Equal([1, 2], tick.Events.Select(e => e.ServicedUnit).Order());
        Assert.Equal([10, 11], tick.Events.Select(e => e.ReplacementUnit).Order()); // different engines, from the reserve
        Assert.All(tick.Events, e => Assert.Equal(100, e.ServicedCycle));
        Assert.Equal([10, 11], tick.Engines.Select(e => e.Unit)); // engine-id order, the old ids are gone
        Assert.All(tick.Engines, e =>
        {
            Assert.Equal(EngineTwin.Core.Fleet.EnginePhase.Running, e.Phase);
            Assert.Equal(1, e.Lifecycle); // a new engine, not a restart
            Assert.Equal(200, e.TotalCycles);
        });
        Assert.Equal([2, 2], predictor.BatchSizes); // still one batch per tick, now containing the two newcomers
        Assert.Equal(2, sim.ReserveCount);          // the two that left took their places in the reserve
    }

    [Fact]
    public void A_replacement_joins_at_its_staged_cycle_and_the_event_reports_it()
    {
        var sim = Simulator([1], Reserve((10, 200, 5)), new CountingPredictor());
        sim.Start(Now);

        var tick = sim.Tick(Now);

        var ev = Assert.Single(tick.Events);
        var joined = Assert.Single(tick.Engines);
        Assert.Equal(10, joined.Unit);
        Assert.Equal(ev.ReplacementStartCycle, joined.Cycle);
        Assert.Equal(ev.ReplacementTrueRul, joined.TrueRul);
        Assert.InRange(joined.TrueRul, 20, 130); // the 10..130 range, lifted to the 5 + 15 floor; an empty rest-of-fleet aims for the top
    }

    [Fact]
    public void Replacements_obey_the_opening_staging_rules()
    {
        // Same limits as ADR-0019: start at cycle 30 or later, with at least 15 cycles of runway.
        var options = new FleetOptions { ReplacementCooldown = 2 }; // a cooldown longer than this tiny reserve would end rotation
        var reserve = Enumerable.Range(10, 8).Select(u => FleetFixtures.Trajectory(u, 60 + 17 * (u - 10), 5 + 9 * (u - 10))).ToArray();
        var sim = Simulator([1, 2, 3], reserve, new CountingPredictor(), options);
        sim.Start(Now);

        var joins = new List<(int Unit, int Cycle, int Total)>();
        for (var i = 0; i < 300; i++)
        {
            var tick = sim.Tick(Now);
            foreach (var ev in tick.Events)
            {
                var e = tick.Engines.Single(x => x.Unit == ev.ReplacementUnit);
                joins.Add((e.Unit, e.Cycle, e.TotalCycles));
            }
        }

        Assert.True(joins.Count > 10, "the fleet should have rotated many times in 300 ticks");
        Assert.All(joins, j =>
        {
            Assert.True(j.Cycle >= options.MinStartCycle, $"engine {j.Unit} joined at cycle {j.Cycle}");
            Assert.True(j.Total - j.Cycle >= options.MinRunwayCycles, $"engine {j.Unit} joined with only {j.Total - j.Cycle} cycles of runway");
        });
    }

    [Fact]
    public void The_fleet_never_holds_the_same_engine_twice_and_a_serviced_engine_waits_out_the_cooldown()
    {
        var options = new FleetOptions { ReplacementCooldown = 4 };
        var reserve = Enumerable.Range(10, 9).Select(u => FleetFixtures.Trajectory(u, 140 + 5 * (u - 10), 8 + 6 * (u - 10))).ToArray();
        var sim = Simulator([1, 2, 3], reserve, new CountingPredictor(), options);
        sim.Start(Now);

        var swapNumberOfDeparture = new Dictionary<int, int>(); // engine -> index of the swap it left in
        var swaps = 0;
        for (var i = 0; i < 600; i++)
        {
            var tick = sim.Tick(Now);
            Assert.Equal(tick.Engines.Count, tick.Engines.Select(e => e.Unit).Distinct().Count());
            foreach (var ev in tick.Events)
            {
                Assert.NotEqual(ev.ServicedUnit, ev.ReplacementUnit);
                if (swapNumberOfDeparture.TryGetValue(ev.ReplacementUnit, out var left))
                    Assert.True(swaps - left >= options.ReplacementCooldown,
                        $"engine {ev.ReplacementUnit} came back after {swaps - left} swaps, cooldown is {options.ReplacementCooldown}");
                swapNumberOfDeparture[ev.ServicedUnit] = swaps;
                swaps++;
            }
        }

        Assert.True(swaps > 12);
    }

    [Fact]
    public void Without_an_eligible_reserve_a_finished_engine_is_serviced_and_restarts_as_before()
    {
        // Too short to stage (needs 30 + 15 cycles): ignored, so rotation is effectively off.
        var sim = Simulator([1], Reserve((10, 40, 5)), new CountingPredictor());

        sim.Start(Now);
        var tick = sim.Tick(Now);

        Assert.Equal(0, sim.ReserveCount);
        Assert.Empty(tick.Events);
        Assert.Equal(1, tick.Engines[0].Unit);
        Assert.Equal(EngineTwin.Core.Fleet.EnginePhase.Serviced, tick.Engines[0].Phase);
    }

    [Fact]
    public void An_engine_cannot_be_in_the_fleet_and_in_the_reserve()
    {
        Assert.Throws<ArgumentException>(() => Simulator([1, 2], Reserve((2, 200, 5)), new CountingPredictor()));
        Assert.Throws<ArgumentException>(() => Simulator([1], Reserve((10, 200, 5), (10, 200, 5)), new CountingPredictor()));
    }

    [Fact]
    public void Events_are_reported_on_their_own_tick_only()
    {
        var sim = Simulator([1], Reserve((10, 300, 5), (11, 300, 5)), new CountingPredictor());
        sim.Start(Now);

        var swapTick = sim.Tick(Now);
        var next = sim.Tick(Now);

        Assert.Single(swapTick.Events);
        Assert.Empty(next.Events);
    }
}

/// <summary>The target ladder and the gap-filling target used for replacements (ADR-0021).</summary>
public sealed class FleetTargetTests
{
    [Fact]
    public void The_ladder_is_the_opening_spread()
    {
        var ladder = FleetSelector.TargetLadder(new FleetOptions());

        Assert.Equal(20, ladder.Count);
        Assert.Equal(10.0, ladder[0]);
        Assert.Equal(130.0, ladder[^1]);
        Assert.Equal(ladder.Order(), ladder);
    }

    [Fact]
    public void Select_still_uses_the_same_ladder_for_the_opening_fleet()
    {
        var pool = Enumerable.Range(1, 30).Select(u => FleetFixtures.Trajectory(u, 120 + 3 * u, 5 + 4 * u)).ToArray();

        var slots = FleetSelector.Select(pool, new FleetOptions());

        Assert.Equal(FleetSelector.TargetLadder(new FleetOptions()).Order(), slots.Select(s => s.TargetRul).Order());
    }

    [Fact]
    public void The_next_target_is_the_rung_farthest_from_the_engines_that_stay()
    {
        var pool = new[] { FleetFixtures.Trajectory(1, 200, 5) }; // floor = 5 + 15 = 20
        var options = new FleetOptions();
        // Everything between 20 and 100 is covered; nothing above 100 is.
        var occupied = Enumerable.Range(20, 81).Select(x => (double)x).ToArray();

        var target = FleetSelector.NextTarget(occupied, pool, options);

        Assert.Equal(130.0, target);
    }

    [Fact]
    public void Rungs_below_what_any_reserve_engine_can_reach_are_lifted_to_the_floor()
    {
        // Lowest end-of-data RUL in the pool is 40, so nobody can start below 55: the 10..54 rungs are unfillable.
        var pool = new[] { FleetFixtures.Trajectory(1, 200, 40), FleetFixtures.Trajectory(2, 200, 80) };
        var options = new FleetOptions();

        var target = FleetSelector.NextTarget([100.0, 130.0], pool, options);

        Assert.Equal(55.0, target); // the emptiest reachable rung, not the unreachable 10
    }

    [Fact]
    public void An_empty_fleet_aims_for_the_top_of_the_range()
    {
        var target = FleetSelector.NextTarget([], [FleetFixtures.Trajectory(1, 200, 5)], new FleetOptions());

        Assert.Equal(130.0, target);
    }

    [Fact]
    public void Stage_returns_null_when_nobody_can_be_staged()
    {
        var options = new FleetOptions();

        Assert.Null(FleetSelector.Stage([], 50, options));
        Assert.Null(FleetSelector.Stage([FleetFixtures.Trajectory(1, 40, 5)], 50, options)); // shorter than 30 + 15
    }

    [Fact]
    public void Stage_picks_the_engine_that_can_start_closest_to_the_target_and_breaks_ties_by_id()
    {
        var options = new FleetOptions();
        var near = FleetFixtures.Trajectory(3, 200, 50);   // can start at true RUL 80 exactly
        var far = FleetFixtures.Trajectory(2, 200, 20);    // can also hit 80, ties: lower id wins
        var other = FleetFixtures.Trajectory(5, 200, 150); // cannot get below 165

        var slot = FleetSelector.Stage([other, near, far], 80, options);

        Assert.Equal(2, slot!.Trajectory.Unit);
        Assert.Equal(80.0, slot.StartTrueRul);
        Assert.Equal(80.0, slot.TargetRul);
    }
}
