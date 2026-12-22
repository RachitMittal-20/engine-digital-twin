using EngineTwin.Core.Health;

namespace EngineTwin.Core.Fleet;

/// <summary>
/// Settings of the simulated fleet (ADR-0016, ADR-0017, ADR-0019, ADR-0021). EngineTwin.Api binds them from the "Fleet"
/// configuration section. Read by <see cref="FleetSelector"/> (who and where to start) and <see cref="FleetSimulator"/>
/// (what happens at the end of a trajectory).
/// </summary>
public sealed record FleetOptions
{
    /// <summary>Number of engines in the fleet. 20 keeps the dashboard readable and one ONNX batch tiny.</summary>
    public int FleetSize { get; init; } = 20;

    /// <summary>
    /// Lowest and highest TRUE remaining life, in cycles, that the staggered starts aim for (ADR-0019). Starts are
    /// spread evenly between them, so the fleet opens with a mix of Healthy, Watch and Critical engines. A replacement
    /// engine (ADR-0021) is staged against the same range, aiming for the rung with the biggest gap in the fleet.
    /// With the shipped health formula, Critical is predicted RUL below 50 and Healthy is 87.5 or more (ADR-0013).
    /// The default top, 130, sits just above the model's cap of 125, where "Healthy" engines are indistinguishable anyway.
    /// </summary>
    public double StartRulMin { get; init; } = 10.0;

    /// <summary>See <see cref="StartRulMin"/>.</summary>
    public double StartRulMax { get; init; } = 130.0;

    /// <summary>
    /// No engine starts before this many recorded cycles: the baseline needs the first
    /// <see cref="BaselineProfile.DefaultCycles"/> and the 30-cycle feature window should be nearly full.
    /// </summary>
    public int MinStartCycle { get; init; } = 30;

    /// <summary>
    /// Every engine starts at least this many cycles before the end of its test trajectory, so a Critical engine is
    /// not "Serviced" a few seconds after it joins (test trajectories stop before failure, ADR-0002). A low
    /// target RUL is therefore reached only as closely as the trajectory allows. Applies to replacements too.
    /// </summary>
    public int MinRunwayCycles { get; init; } = 15;

    /// <summary>
    /// A test engine that was serviced out of the fleet is not picked as a replacement again until this many OTHER
    /// engines have been serviced after it (ADR-0021). Stops two engines swapping places forever, and makes the
    /// demo walk through the test set. 0 allows an immediate return. If the cooldown leaves no eligible engine, the
    /// engine that finished restarts from <see cref="RestartCycle"/> instead (the step 4 behaviour).
    /// </summary>
    public int ReplacementCooldown { get; init; } = 20;

    /// <summary>
    /// The cycle an engine restarts from after service when there is no replacement to swap in (a fleet built without a
    /// reserve, or an exhausted one). At least the baseline length.
    /// </summary>
    public int RestartCycle { get; init; } = 25;

    /// <summary>Ticks an engine stays "Serviced" before it restarts, in that no-replacement case. Counted in ticks, so it scales with replay speed.</summary>
    public int ServicedPauseTicks { get; init; } = 8;

    /// <summary>Throws <see cref="ArgumentException"/> for inconsistent settings, at startup.</summary>
    public void Validate()
    {
        if (FleetSize < 1)
            throw new ArgumentException($"FleetSize must be >= 1, got {FleetSize}");
        if (!(StartRulMin >= 0) || !(StartRulMax >= StartRulMin) || double.IsInfinity(StartRulMax))
            throw new ArgumentException($"start RUL range must satisfy 0 <= StartRulMin <= StartRulMax, got {StartRulMin}, {StartRulMax}");
        if (MinStartCycle < BaselineProfile.DefaultCycles)
            throw new ArgumentException($"MinStartCycle must be >= {BaselineProfile.DefaultCycles} (the baseline length), got {MinStartCycle}");
        if (MinRunwayCycles < 0)
            throw new ArgumentException($"MinRunwayCycles must be >= 0, got {MinRunwayCycles}");
        if (ReplacementCooldown < 0)
            throw new ArgumentException($"ReplacementCooldown must be >= 0, got {ReplacementCooldown}");
        if (RestartCycle < BaselineProfile.DefaultCycles)
            throw new ArgumentException($"RestartCycle must be >= {BaselineProfile.DefaultCycles} (the baseline length), got {RestartCycle}");
        if (ServicedPauseTicks < 1)
            throw new ArgumentException($"ServicedPauseTicks must be >= 1, got {ServicedPauseTicks}");
    }
}
