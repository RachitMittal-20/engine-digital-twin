using EngineTwin.Api.Replay;
using EngineTwin.Core.Fleet;
using EngineTwin.Core.Maintenance;
using EngineTwin.Tests.Support;
using Microsoft.Extensions.Options;

namespace EngineTwin.Tests;

/// <summary>FleetState (ADR-0018): latest state per engine plus a bounded history that starts over after a restart.</summary>
public sealed class FleetStateTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 22, 9, 0, 0, TimeSpan.Zero);

    private static FleetState State(int historyLength) =>
        new(Options.Create(new ReplayOptions { HistoryLength = historyLength }));

    private static void PublishTick(FleetState state, TickResult tick) =>
        state.Publish(tick, FleetMapper.ToSnapshot(tick, 1.0, 750, new PlannerOptions()));

    [Fact]
    public void Before_the_first_publish_nothing_is_ready()
    {
        var state = State(10);

        Assert.False(state.IsReady);
        Assert.Null(state.Snapshot);
        Assert.Null(state.Engine(1));
        Assert.False(state.TryGetHistory(1, null, out _, out _));
    }

    [Fact]
    public void Publish_makes_the_latest_state_and_recommendation_readable()
    {
        var sim = FleetFixtures.Simulator([FleetFixtures.Slot(FleetFixtures.Trajectory(1, 100), 40)], new CountingPredictor());
        var state = State(10);

        PublishTick(state, sim.Start(Now));

        Assert.True(state.IsReady);
        Assert.Equal(40, state.Engine(1)!.Cycle);
        Assert.NotNull(state.Recommendation(1));
        Assert.Single(state.Snapshot!.Engines);
        Assert.Null(state.Engine(2));
    }

    [Fact]
    public void History_keeps_only_the_newest_cycles_oldest_first()
    {
        var sim = FleetFixtures.Simulator([FleetFixtures.Slot(FleetFixtures.Trajectory(1, 100), 40)], new CountingPredictor());
        var state = State(5);
        PublishTick(state, sim.Start(Now));
        for (var i = 0; i < 9; i++)
            PublishTick(state, sim.Tick(Now)); // cycles 41..49

        Assert.True(state.TryGetHistory(1, null, out var lifecycle, out var points));

        Assert.Equal(1, lifecycle);
        Assert.Equal([45, 46, 47, 48, 49], points.Select(p => p.Cycle));

        Assert.True(state.TryGetHistory(1, 2, out _, out var newest));
        Assert.Equal([48, 49], newest.Select(p => p.Cycle));
    }

    [Fact]
    public void A_restart_starts_a_fresh_history_and_serviced_ticks_add_nothing()
    {
        var options = new FleetOptions { ServicedPauseTicks = 1, RestartCycle = 25 };
        var sim = FleetFixtures.Simulator([FleetFixtures.Slot(FleetFixtures.Trajectory(1, 40), 39)], new CountingPredictor(), options);
        var state = State(50);
        PublishTick(state, sim.Start(Now));      // cycle 39
        PublishTick(state, sim.Tick(Now));       // cycle 40
        PublishTick(state, sim.Tick(Now));       // Serviced: nothing appended
        state.TryGetHistory(1, null, out _, out var before);

        PublishTick(state, sim.Tick(Now));       // restart at cycle 25, lifecycle 2
        state.TryGetHistory(1, null, out var lifecycle, out var after);

        // Both lives start at cycle 1: the opening and the restart are back-filled (ADR-0024).
        Assert.Equal(Enumerable.Range(1, 40), before.Select(p => p.Cycle));
        Assert.Equal(2, lifecycle);
        Assert.Equal(Enumerable.Range(1, 25), after.Select(p => p.Cycle));
    }

    [Fact]
    public void Mapper_builds_columnar_history_for_the_requested_sensors()
    {
        var engine = FleetFixtures.Trajectory(1, 100, overrides: c => [(2, 100.0 + c)]);
        var sim = FleetFixtures.Simulator([FleetFixtures.Slot(engine, 40)], new CountingPredictor());
        var state = State(10);
        PublishTick(state, sim.Start(Now));
        PublishTick(state, sim.Tick(Now));
        state.TryGetHistory(1, 2, out var lifecycle, out var points); // the newest two: the opening cycle and one tick

        var dto = FleetMapper.ToHistory(1, lifecycle, points, ["s2"]);

        Assert.Equal([40, 41], dto.Cycles);
        Assert.Equal([140.0, 141.0], dto.Sensors["s2"]);
        Assert.Equal(2, dto.Rul.Count);
        Assert.Equal(2, dto.TrueRul.Count);
        Assert.Equal(2, dto.Health.Count);
    }

    [Theory]
    [InlineData(null, 0)]
    [InlineData("", 0)]
    [InlineData("s2", 1)]
    [InlineData("S2, s11 ,s2", 2)] // case-insensitive, trimmed, duplicates dropped
    public void Sensor_lists_parse(string? csv, int expectedCount)
    {
        Assert.True(FleetMapper.TryParseSensors(csv, out var sensors, out var error));
        Assert.Null(error);
        Assert.Equal(expectedCount, sensors.Count);
    }

    [Theory]
    [InlineData("s0")]
    [InlineData("s22")]
    [InlineData("s2,temperature")]
    public void Unknown_sensors_are_rejected_with_a_message(string csv)
    {
        Assert.False(FleetMapper.TryParseSensors(csv, out _, out var error));
        Assert.Contains("unknown sensor", error);
    }
}
