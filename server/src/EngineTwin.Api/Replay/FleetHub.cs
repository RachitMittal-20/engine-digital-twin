using Microsoft.AspNetCore.SignalR;

namespace EngineTwin.Api.Replay;

/// <summary>
/// Messages the server pushes to dashboards. The wire name is pinned with [HubMethodName] because the .NET client
/// matches event names case-sensitively (the JS client does not): the browser and the tests both listen with
/// `connection.on("snapshot", ...)`.
/// </summary>
public interface IFleetClient
{
    /// <summary>One compact fleet snapshot per tick (ADR-0018). Sent by FleetReplayService to all clients.</summary>
    [HubMethodName("snapshot")]
    Task Snapshot(FleetSnapshotDto snapshot);
}

/// <summary>
/// SignalR hub at /hubs/fleet (mapped in Program.cs). Pushing is done by FleetReplayService through
/// IHubContext; the hub itself only answers a new connection and the "on request" calls (ADR-0018):
/// full history is never pushed, a client asks for it.
/// </summary>
public sealed class FleetHub(FleetState state) : Hub<IFleetClient>
{
    /// <summary>
    /// A new client gets the latest snapshot at once, so a dashboard does not stay empty until the next tick
    /// (at 0.1x speed that would be 7.5 seconds).
    /// </summary>
    public override async Task OnConnectedAsync()
    {
        if (state.Snapshot is { } latest)
            await Clients.Caller.Snapshot(latest);
        await base.OnConnectedAsync();
    }

    /// <summary>
    /// Client call `invoke("GetHistory", engineId, ["s2","s3"], 100)`: the same data as GET /api/engines/{id}/history.
    /// <paramref name="sensors"/> defaults to none (RUL and health only); <paramref name="last"/> trims to the newest N cycles.
    /// </summary>
    /// <exception cref="HubException">Unknown engine id or sensor id (the client's invoke() rejects with the message).</exception>
    public EngineHistoryDto GetHistory(int engineId, string[]? sensors = null, int? last = null)
    {
        if (!FleetMapper.TryParseSensors(sensors is null ? null : string.Join(',', sensors), out var parsed, out var error))
            throw new HubException(error);
        if (!state.TryGetHistory(engineId, last, out var lifecycle, out var points))
            throw new HubException($"engine {engineId} not found");
        return FleetMapper.ToHistory(engineId, lifecycle, points, parsed);
    }
}
