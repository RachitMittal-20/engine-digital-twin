using System.Net;
using System.Net.Http.Json;
using EngineTwin.Api.Replay;
using EngineTwin.Core.Maintenance;
using EngineTwin.Tests.Support;
using Microsoft.Extensions.Options;

namespace EngineTwin.Tests;

/// <summary>
/// ADR-0039: an engine that is serviced out of the fleet keeps its final state, plan line and history, so the Engine page
/// that was open on it and its PDF report still work. An id that was never in the fleet is still unknown.
/// </summary>
public sealed class DepartedEngineTests(FleetApiFactory factory) : IClassFixture<FleetApiFactory>
{
    private static readonly DateTimeOffset Now = new(2026, 12, 24, 9, 0, 0, TimeSpan.Zero);
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public void A_serviced_engine_keeps_its_final_state_plan_line_and_history()
    {
        // Engine 1 is one cycle from its end; engine 10 waits in reserve.
        var sim = FleetFixtures.Simulator(
            [FleetFixtures.Slot(FleetFixtures.Trajectory(1, 100), 99)], new CountingPredictor(), null, [FleetFixtures.Trajectory(10, 200, 5)]);
        var state = new FleetState(Options.Create(new ReplayOptions()));
        void Publish(EngineTwin.Core.Fleet.TickResult t) => state.Publish(t, FleetMapper.ToSnapshot(t, 1.0, 750, new PlannerOptions()));

        Publish(sim.Start(Now));
        Publish(sim.Tick(Now)); // cycle 100, the last one
        Assert.Null(state.Departed(1)); // still in the fleet
        var lastPlan = state.Recommendation(1);
        Publish(sim.Tick(Now)); // swapped for engine 10

        Assert.Null(state.Engine(1)); // not in the live fleet any more
        var departed = state.Departed(1);
        Assert.NotNull(departed);
        Assert.Equal(100, departed.Engine.Cycle);
        Assert.Same(lastPlan, departed.Recommendation);
        Assert.Equal((100, 10), (departed.Event!.ServicedCycle, departed.Event.ReplacementUnit));
        Assert.True(state.TryGetHistory(1, null, out _, out var points));
        Assert.Equal(Enumerable.Range(1, 100), points.Select(p => p.Cycle)); // up to and including the final cycle

        Publish(sim.Tick(Now)); // later ticks do not touch the record
        Assert.Same(departed, state.Departed(1));
        Assert.Null(state.Departed(10));
        Assert.False(state.TryGetHistory(2, null, out _, out _)); // never in the fleet
    }

    [Fact]
    public async Task Detail_history_baseline_and_report_still_answer_after_the_engine_left()
    {
        using var client = factory.CreateClient();
        var opening = (await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct))!;
        var first = opening.Engines.MinBy(e => e.TotalCycles - e.Cycle)!; // the next engine to finish

        // 40 ms a tick: it leaves within a few seconds. Bounded, so a broken rotation fails instead of hanging.
        for (var i = 0; i < 400; i++)
        {
            var now = (await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct))!;
            if (now.Engines.All(e => e.Id != first.Id))
                break;
            await Task.Delay(25, Ct);
        }

        var detail = (await client.GetFromJsonAsync<EngineDetailDto>($"/api/engines/{first.Id}", Ct))!;
        var history = (await client.GetFromJsonAsync<EngineHistoryDto>($"/api/engines/{first.Id}/history", Ct))!;
        var report = await client.GetAsync($"/api/engines/{first.Id}/report.pdf", Ct);

        Assert.False(detail.InFleet);
        Assert.Equal(first.TotalCycles, detail.Cycle);
        Assert.Equal(first.TotalCycles, history.Cycles[^1]);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"/api/engines/{first.Id}/baseline", Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, report.StatusCode);
        Assert.Equal("application/pdf", report.Content.Headers.ContentType!.MediaType);
        // A new walk needs a live engine; only walks already in progress go on (their facts are frozen, ADR-0022).
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/api/troubleshoot/{first.Id}/Hpc", Ct)).StatusCode);
    }
}
