using Microsoft.Extensions.Options;

namespace EngineTwin.Api.Replay;

/// <summary>
/// The replay speed, shared between POST /api/replay/speed (writer) and FleetReplayService (reader). Speed only
/// changes how often a tick fires: every tick still advances each engine by exactly one cycle (ADR-0017).
/// Thread-safe: the speed is read and written with Volatile.
/// </summary>
public sealed class ReplayClock
{
    private double _speed;

    /// <summary>Starts at the configured speed. Registered as a singleton by Program.cs.</summary>
    public ReplayClock(IOptions<ReplayOptions> options)
    {
        var o = options.Value;
        o.Validate();
        BaseIntervalMs = o.TickIntervalMs;
        _speed = o.Speed;
    }

    /// <summary>Current speed multiplier.</summary>
    public double Speed => Volatile.Read(ref _speed);

    /// <summary>Milliseconds between ticks at speed 1.0.</summary>
    public int BaseIntervalMs { get; }

    /// <summary>Time between ticks at the current speed. Read by FleetReplayService after every tick.</summary>
    public TimeSpan Interval => TimeSpan.FromMilliseconds(BaseIntervalMs / Speed);

    /// <summary>Sets the speed. Returns false (and changes nothing) when it is outside the accepted range.</summary>
    public bool TrySetSpeed(double speed)
    {
        if (!ReplayOptions.IsValidSpeed(speed))
            return false;
        Volatile.Write(ref _speed, speed);
        return true;
    }
}
