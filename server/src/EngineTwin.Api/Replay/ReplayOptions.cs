namespace EngineTwin.Api.Replay;

/// <summary>
/// Timing and data settings of the live replay, bound from the "Replay" configuration section (ADR-0017).
/// Fleet content settings (size, start spread, restart) live in Core's FleetOptions ("Fleet" section).
/// Read by <see cref="FleetReplayService"/>, <see cref="ReplayClock"/> and <see cref="FleetState"/>.
/// </summary>
public sealed record ReplayOptions
{
    /// <summary>Slowest accepted speed multiplier.</summary>
    public const double MinSpeed = 0.1;

    /// <summary>Fastest accepted speed multiplier (20x on the default 750 ms tick is a 37.5 ms tick).</summary>
    public const double MaxSpeed = 20.0;

    /// <summary>
    /// Folder holding test_FD003.txt and RUL_FD003.txt. Null means "find data/raw by walking up from the executable"
    /// (the files are git-ignored, ADR-0002). Relative paths are taken from the executable's folder.
    /// </summary>
    public string? DataDirectory { get; init; }

    /// <summary>Which C-MAPSS subset to replay. Only FD003 has a trained model (ADR-0002).</summary>
    public string Dataset { get; init; } = "FD003";

    /// <summary>Milliseconds between ticks at speed 1.0. The real interval is this divided by the speed.</summary>
    public int TickIntervalMs { get; init; } = 750;

    /// <summary>Speed multiplier at startup. Change it at run time with POST /api/replay/speed.</summary>
    public double Speed { get; init; } = 1.0;

    /// <summary>
    /// Cycles of history kept per engine for charts (ADR-0018). 500 since ADR-0024: the longest FD003 test trajectory is
    /// 475 cycles, so a back-filled engine keeps its whole life from cycle 1.
    /// </summary>
    public int HistoryLength { get; init; } = 500;

    /// <summary>Throws <see cref="ArgumentException"/> for settings that cannot work.</summary>
    public void Validate()
    {
        if (TickIntervalMs < 1)
            throw new ArgumentException($"TickIntervalMs must be >= 1, got {TickIntervalMs}");
        if (!IsValidSpeed(Speed))
            throw new ArgumentException($"Speed must be between {MinSpeed} and {MaxSpeed}, got {Speed}");
        if (HistoryLength < 1)
            throw new ArgumentException($"HistoryLength must be >= 1, got {HistoryLength}");
        if (string.IsNullOrWhiteSpace(Dataset))
            throw new ArgumentException("Dataset must not be empty");
    }

    /// <summary>True for a finite speed inside [MinSpeed, MaxSpeed].</summary>
    public static bool IsValidSpeed(double speed) => double.IsFinite(speed) && speed >= MinSpeed && speed <= MaxSpeed;
}
