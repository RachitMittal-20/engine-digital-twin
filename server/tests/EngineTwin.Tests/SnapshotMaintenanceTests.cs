using EngineTwin.Api.Replay;
using EngineTwin.Core.Fleet;
using EngineTwin.Core.Maintenance;
using EngineTwin.Tests.Support;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR.Client;

namespace EngineTwin.Tests;

/// <summary>
/// ADR-0034: the maintenance plan travels inside every snapshot, so the browser does not poll GET /api/maintenance.
/// The first test checks the mapper (no server); the second checks what a real SignalR client receives.
/// </summary>
public sealed class SnapshotMaintenanceTests(FleetApiFactory factory) : IClassFixture<FleetApiFactory>
{
    private static readonly DateTimeOffset Now = new(2026, 12, 23, 9, 0, 0, TimeSpan.Zero);
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public void The_snapshots_plan_is_the_same_object_the_maintenance_endpoint_builds()
    {
        var options = new PlannerOptions { SafetyMarginCycles = 25, CyclesPerDay = 4 };
        var sim = FleetFixtures.Simulator(
            [FleetFixtures.Slot(FleetFixtures.Trajectory(1, 100), 40), FleetFixtures.Slot(FleetFixtures.Trajectory(2, 100), 70)],
            new CountingPredictor());
        var tick = sim.Start(Now);

        var snapshot = FleetMapper.ToSnapshot(tick, 1.0, 750, options);
        var standalone = FleetMapper.ToMaintenance(tick, options);

        Assert.Equal(standalone.Tick, snapshot.Maintenance.Tick);
        Assert.Equal(standalone.Time, snapshot.Maintenance.Time);
        Assert.Equal(25, snapshot.Maintenance.SafetyMarginCycles); // the options in force, not a constant
        Assert.Equal(4, snapshot.Maintenance.CyclesPerDay);
        Assert.Equal(standalone.Items, snapshot.Maintenance.Items); // records compare by value
        Assert.Equal(tick.Plan.Count, snapshot.Maintenance.Items.Count);
    }

    [Fact]
    public async Task A_hub_client_gets_the_plan_in_each_snapshot_for_the_same_tick()
    {
        await using var connection = new HubConnectionBuilder()
            .WithUrl(new Uri(factory.Server.BaseAddress, "/hubs/fleet"), o =>
            {
                o.HttpMessageHandlerFactory = _ => factory.Server.CreateHandler();
                o.Transports = HttpTransportType.LongPolling; // TestServer has no real sockets; the messages are the same
            })
            .Build();
        var received = new List<FleetSnapshotDto>();
        var enough = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        connection.On<FleetSnapshotDto>("snapshot", s =>
        {
            lock (received)
            {
                received.Add(s);
                if (received.Count >= 3)
                    enough.TrySetResult();
            }
        });

        await connection.StartAsync(Ct);
        await enough.Task.WaitAsync(TimeSpan.FromSeconds(10), Ct);

        lock (received)
        {
            Assert.All(received, s =>
            {
                Assert.Equal(s.Tick, s.Maintenance.Tick);
                Assert.NotEmpty(s.Maintenance.Items);
                var running = s.Engines.Where(e => e.Status != "Serviced").Select(e => e.Id).ToHashSet();
                Assert.All(s.Maintenance.Items, i => Assert.Contains(i.EngineId, running));
            });
        }
    }
}
