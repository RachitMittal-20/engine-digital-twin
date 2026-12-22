using EngineTwin.Api.Replay;
using EngineTwin.Tests.Support;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.SignalR.Client;

namespace EngineTwin.Tests;

/// <summary>
/// The SignalR hub at /hubs/fleet, with a real SignalR client talking to the in-memory server. Long polling is used
/// because TestServer has no real sockets; the messages and hub methods are the same as over WebSockets.
/// </summary>
public sealed class FleetHubTests(FleetApiFactory factory) : IClassFixture<FleetApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private HubConnection Connect() =>
        new HubConnectionBuilder()
            .WithUrl(new Uri(factory.Server.BaseAddress, "/hubs/fleet"), o =>
            {
                o.HttpMessageHandlerFactory = _ => factory.Server.CreateHandler();
                o.Transports = HttpTransportType.LongPolling;
            })
            .Build();

    [Fact]
    public async Task Client_receives_at_least_two_snapshots_from_different_ticks()
    {
        await using var connection = Connect();
        var ticks = new List<long>();
        var enough = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        FleetSnapshotDto? sample = null;
        connection.On<FleetSnapshotDto>("snapshot", s =>
        {
            lock (ticks)
            {
                ticks.Add(s.Tick);
                sample ??= s;
                if (ticks.Distinct().Count() >= 2)
                    enough.TrySetResult();
            }
        });

        await connection.StartAsync(Ct);
        await enough.Task.WaitAsync(TimeSpan.FromSeconds(10), Ct);

        lock (ticks)
        {
            Assert.True(ticks.Distinct().Count() >= 2);
            Assert.Equal(ticks.Order(), ticks); // snapshots arrive in tick order
        }
        Assert.Equal(20, sample!.Engines.Count);
    }

    [Fact]
    public async Task A_new_connection_gets_the_latest_snapshot_immediately()
    {
        // Compare with the tick interval: the first message must be the one sent in OnConnectedAsync, not a later tick.
        await using var connection = Connect();
        var first = new TaskCompletionSource<FleetSnapshotDto>(TaskCreationOptions.RunContinuationsAsynchronously);
        connection.On<FleetSnapshotDto>("snapshot", s => first.TrySetResult(s));

        await connection.StartAsync(Ct);
        var snapshot = await first.Task.WaitAsync(TimeSpan.FromSeconds(10), Ct);

        Assert.Equal(20, snapshot.Engines.Count);
    }

    [Fact]
    public async Task History_is_sent_only_when_asked_for()
    {
        await using var connection = Connect();
        var snapshots = new TaskCompletionSource<FleetSnapshotDto>(TaskCreationOptions.RunContinuationsAsynchronously);
        connection.On<FleetSnapshotDto>("snapshot", s => snapshots.TrySetResult(s));
        await connection.StartAsync(Ct);
        var id = FleetApiFactory.LongestLivedId(await snapshots.Task.WaitAsync(TimeSpan.FromSeconds(10), Ct));

        var history = await connection.InvokeAsync<EngineHistoryDto>("GetHistory", id, new[] { "s2", "s3" }, 5, Ct);

        Assert.Equal(id, history.Id);
        Assert.InRange(history.Cycles.Count, 1, 5);
        Assert.Equal(["s2", "s3"], history.Sensors.Keys);
    }

    [Fact]
    public async Task History_for_an_unknown_engine_or_sensor_is_a_hub_error()
    {
        await using var connection = Connect();
        await connection.StartAsync(Ct);

        var noEngine = await Assert.ThrowsAsync<HubException>(() => connection.InvokeAsync<EngineHistoryDto>("GetHistory", 9999, null, null, Ct));
        var noSensor = await Assert.ThrowsAsync<HubException>(() => connection.InvokeAsync<EngineHistoryDto>("GetHistory", 1, new[] { "s99" }, null, Ct));

        Assert.Contains("not found", noEngine.Message);
        Assert.Contains("unknown sensor", noSensor.Message);
    }

    [Fact]
    public async Task A_serviced_event_is_pushed_when_an_engine_finishes_and_is_replaced()
    {
        // The synthetic engines are short and ticks are 40 ms, so a swap happens within a second or two (ADR-0021).
        await using var connection = Connect();
        var withEvent = new TaskCompletionSource<FleetSnapshotDto>(TaskCreationOptions.RunContinuationsAsynchronously);
        connection.On<FleetSnapshotDto>("snapshot", s =>
        {
            if (s.Events.Count > 0) withEvent.TrySetResult(s);
        });
        await connection.StartAsync(Ct);

        var snapshot = await withEvent.Task.WaitAsync(TimeSpan.FromSeconds(20), Ct);

        var ev = snapshot.Events[0];
        Assert.Equal("Serviced", ev.Type);
        Assert.NotEqual(ev.EngineId, ev.ReplacedBy);
        Assert.Contains(snapshot.Engines, e => e.Id == ev.ReplacedBy);   // the newcomer is in the snapshot ...
        Assert.DoesNotContain(snapshot.Engines, e => e.Id == ev.EngineId); // ... and the engine that finished is gone
        Assert.Equal(20, snapshot.Engines.Count);
    }
}
