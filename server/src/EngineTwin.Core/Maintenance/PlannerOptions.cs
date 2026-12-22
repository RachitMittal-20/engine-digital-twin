namespace EngineTwin.Core.Maintenance;

/// <summary>
/// Settings of the maintenance planner (ADR-0014, ADR-0015). EngineTwin.Api can bind them from the "Planner" configuration
/// section (step 4). Read by <see cref="MaintenancePlanner"/>.
/// </summary>
public sealed record PlannerOptions
{
    /// <summary>
    /// Cycles of predicted life to leave unused: service is planned at RUL - margin. Covers model error.
    /// 30 (about 2 x test RMSE) since ADR-0015; it was 20 in ADR-0014. Late-service rates are in docs/performance.md.
    /// </summary>
    public int SafetyMarginCycles { get; init; } = 30;

    /// <summary>Operating cycles per calendar day, to turn "cycles from now" into a date.</summary>
    public double CyclesPerDay { get; init; } = 6.0;

    /// <summary>Service due within this many days (but not now) is High priority.</summary>
    public double HighWithinDays { get; init; } = 2.0;

    /// <summary>Service due within this many days (but later than HighWithinDays) is Medium; later is Low.</summary>
    public double MediumWithinDays { get; init; } = 7.0;

    /// <summary>At most this many drifting components are named in a reason ("HPC drift + Fan drift + RUL 34").</summary>
    public int MaxReasonComponents { get; init; } = 2;

    /// <summary>Throws <see cref="ArgumentException"/> for inconsistent settings.</summary>
    public void Validate()
    {
        if (SafetyMarginCycles < 0)
            throw new ArgumentException($"SafetyMarginCycles must be >= 0, got {SafetyMarginCycles}");
        if (!(CyclesPerDay > 0) || double.IsInfinity(CyclesPerDay))
            throw new ArgumentException($"CyclesPerDay must be a positive number, got {CyclesPerDay}");
        if (!(HighWithinDays >= 0 && MediumWithinDays >= HighWithinDays) || double.IsInfinity(MediumWithinDays))
            throw new ArgumentException($"priority windows must satisfy 0 <= HighWithinDays <= MediumWithinDays, got {HighWithinDays}, {MediumWithinDays}");
        if (MaxReasonComponents < 0)
            throw new ArgumentException($"MaxReasonComponents must be >= 0, got {MaxReasonComponents}");
    }
}
