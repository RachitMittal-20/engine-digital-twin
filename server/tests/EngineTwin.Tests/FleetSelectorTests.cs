using EngineTwin.Core.Fleet;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// Staggered fleet selection (ADR-0019): even spread of true-RUL targets, a minimum runway before the end of each
/// trajectory, determinism and clear failures. Uses flat synthetic trajectories, so no raw data is needed.
/// </summary>
public sealed class FleetSelectorTests
{
    // 25 identical engines: 200 cycles, true RUL 10 after the last one.
    private static IReadOnlyList<EngineTrajectory> Uniform(int count = 25) =>
        Enumerable.Range(1, count).Select(u => FleetFixtures.Trajectory(u, 200, trueRulAtEnd: 10)).ToArray();

    [Fact]
    public void Select_returns_the_requested_number_of_distinct_engines_in_id_order()
    {
        var slots = FleetSelector.Select(Uniform(), new FleetOptions { FleetSize = 20 });

        Assert.Equal(20, slots.Count);
        var units = slots.Select(s => s.Trajectory.Unit).ToArray();
        Assert.Equal(units.Distinct().Count(), units.Length);
        Assert.Equal(units.OrderBy(u => u), units);
    }

    [Fact]
    public void Select_hits_each_target_when_the_trajectory_allows_it()
    {
        // Targets 30, 55, 80, 105, 130 with R_end 10 and 200 cycles are all reachable (start = 210 - target >= 30).
        var slots = FleetSelector.Select(Uniform(), new FleetOptions { FleetSize = 5, StartRulMin = 30, StartRulMax = 130 });

        Assert.Equal([30.0, 55.0, 80.0, 105.0, 130.0], slots.Select(s => s.StartTrueRul).Order());
    }

    [Fact]
    public void Select_keeps_the_minimum_runway_even_for_a_target_below_what_the_trajectory_allows()
    {
        // Target 10 would mean starting at the very last cycle; runway 15 forces start = 185, true RUL 25.
        var options = new FleetOptions { FleetSize = 3, StartRulMin = 10, StartRulMax = 50, MinRunwayCycles = 15 };

        var slots = FleetSelector.Select(Uniform(), options);

        Assert.All(slots, s => Assert.True(s.Trajectory.Length - s.StartCycle >= 15));
        Assert.Equal(25.0, slots.Min(s => s.StartTrueRul));
    }

    [Fact]
    public void Select_never_starts_before_the_minimum_start_cycle()
    {
        // A target of 150 on a 200-cycle, R_end 10 engine would start at cycle 60; with MinStartCycle 100 it stops there.
        var slots = FleetSelector.Select(Uniform(), new FleetOptions { FleetSize = 2, StartRulMin = 150, StartRulMax = 150, MinStartCycle = 100 });

        Assert.All(slots, s => Assert.Equal(100, s.StartCycle));
    }

    [Fact]
    public void Select_is_deterministic()
    {
        var options = new FleetOptions { FleetSize = 8 };
        var a = FleetSelector.Select(Uniform(), options).Select(s => (s.Trajectory.Unit, s.StartCycle));
        var b = FleetSelector.Select(Uniform(), options).Select(s => (s.Trajectory.Unit, s.StartCycle));

        Assert.Equal(a, b);
    }

    [Fact]
    public void Select_skips_engines_too_short_for_a_baseline_and_runway()
    {
        var engines = Uniform(4).Append(FleetFixtures.Trajectory(99, 40, trueRulAtEnd: 5)).ToArray(); // 40 < 30 + 15

        var slots = FleetSelector.Select(engines, new FleetOptions { FleetSize = 4 });

        Assert.DoesNotContain(slots, s => s.Trajectory.Unit == 99);
    }

    [Fact]
    public void Select_throws_when_too_few_engines_are_long_enough()
    {
        var ex = Assert.Throws<InvalidOperationException>(() => FleetSelector.Select(Uniform(3), new FleetOptions { FleetSize = 4 }));
        Assert.Contains("need 4 engines", ex.Message);
    }

    [Theory]
    [InlineData(0, 10, 130, 30, 15, 25, 8)]   // fleet size
    [InlineData(5, 50, 10, 30, 15, 25, 8)]    // range reversed
    [InlineData(5, 10, 130, 10, 15, 25, 8)]   // min start below the 20-cycle baseline
    [InlineData(5, 10, 130, 30, -1, 25, 8)]   // negative runway
    [InlineData(5, 10, 130, 30, 15, 10, 8)]   // restart below the baseline length
    [InlineData(5, 10, 130, 30, 15, 25, 0)]   // no pause
    public void Options_validate_rejects_inconsistent_values(int size, double min, double max, int minStart, int runway, int restart, int pause)
    {
        var options = new FleetOptions
        {
            FleetSize = size, StartRulMin = min, StartRulMax = max, MinStartCycle = minStart,
            MinRunwayCycles = runway, RestartCycle = restart, ServicedPauseTicks = pause,
        };

        Assert.Throws<ArgumentException>(options.Validate);
    }
}
