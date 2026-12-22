using EngineTwin.Core.Models;

namespace EngineTwin.Core.Fleet;

/// <summary>
/// One C-MAPSS TEST engine: its recorded trajectory plus the true remaining life after the last recorded cycle
/// (a line of RUL_FD003.txt). Built by EngineTwin.Api from CmapssLoader; consumed by <see cref="FleetSelector"/>
/// and <see cref="FleetSimulator"/>.
/// </summary>
/// <param name="Unit">Engine id in the test file.</param>
/// <param name="Full">Every recorded cycle, oldest first.</param>
/// <param name="TrueRulAtEnd">True RUL after the last recorded cycle. Used to stage the demo and to draw "truth" on charts, never as a model input.</param>
public sealed record EngineTrajectory(int Unit, EngineHistory Full, double TrueRulAtEnd)
{
    /// <summary>Number of recorded cycles.</summary>
    public int Length => Full.Count;

    /// <summary>True RUL once <paramref name="cyclesRecorded"/> cycles are known: the end value plus the cycles still to come.</summary>
    public double TrueRulAt(int cyclesRecorded) => TrueRulAtEnd + (Length - cyclesRecorded);
}

/// <summary>An engine chosen for the fleet and the number of cycles it has already run when it joins.</summary>
/// <param name="Trajectory">The engine's recorded data.</param>
/// <param name="StartCycle">Cycles recorded when the engine joins the fleet (1..Length).</param>
/// <param name="TargetRul">The true RUL this engine was staged for (a rung of the target ladder).</param>
public sealed record FleetSlot(EngineTrajectory Trajectory, int StartCycle, double TargetRul)
{
    /// <summary>True RUL at the starting cycle (what the staging actually achieved, which can differ from the target).</summary>
    public double StartTrueRul => Trajectory.TrueRulAt(StartCycle);
}

/// <summary>
/// Chooses which test engines form the fleet and where each one starts (ADR-0019). Pure and deterministic: the same
/// input always gives the same fleet, so tests and demos repeat.
///
/// Method: spread <see cref="FleetOptions.FleetSize"/> target RULs evenly from StartRulMin to StartRulMax. Going
/// from the lowest target up, give each target the unused engine that can start closest to it (start = Length -
/// (target - TrueRulAtEnd), clamped to MinStartCycle..Length-MinRunwayCycles; ties go to the lower unit id).
/// Called once at startup by FleetReplayService, and by <see cref="FleetSimulator"/> (through <see cref="Stage"/>)
/// every time an engine is replaced, with a target from <see cref="NextTarget"/> (ADR-0021).
/// </summary>
public static class FleetSelector
{
    /// <summary>
    /// True when the engine can be staged at all: it needs a baseline plus a feature window before its start, and some
    /// runway after it.
    /// </summary>
    public static bool IsEligible(EngineTrajectory engine, FleetOptions options)
    {
        ArgumentNullException.ThrowIfNull(engine);
        ArgumentNullException.ThrowIfNull(options);
        return engine.Length >= options.MinStartCycle + options.MinRunwayCycles;
    }

    /// <summary>
    /// The opening ladder: <see cref="FleetOptions.FleetSize"/> target true RULs spread evenly from StartRulMin to
    /// StartRulMax (a single-engine fleet takes the minimum). The fleet is staged against it at start (ADR-0019), and
    /// replacements pick their target from it (<see cref="NextTarget"/>, ADR-0021).
    /// </summary>
    public static IReadOnlyList<double> TargetLadder(FleetOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        return Enumerable.Range(0, options.FleetSize)
            .Select(i => options.FleetSize == 1
                ? options.StartRulMin
                : options.StartRulMin + (double)i / (options.FleetSize - 1) * (options.StartRulMax - options.StartRulMin))
            .ToArray();
    }

    /// <summary>
    /// The ladder rung a replacement should aim for: the one farthest from every engine that stays in the fleet
    /// (<paramref name="occupiedTrueRuls"/> = their true RULs right now). Engines only ever move DOWN in RUL, so a
    /// replacement that simply kept its predecessor's target would let the fleet drift towards Critical; filling the
    /// biggest gap keeps the spread of true RULs, and so the Healthy/Watch/Critical mix, close to the opening one.
    ///
    /// <paramref name="pool"/> is who can be picked. A rung below the lowest true RUL any of them can START at
    /// (their end-of-data RUL plus the runway, ADR-0019) can never be filled, so it is lifted to that floor. Without
    /// this the unfillable bottom rungs always look like the biggest gap and every replacement is a near-failure engine.
    /// Ties go to the lower rung, so the result is deterministic.
    /// </summary>
    public static double NextTarget(IReadOnlyCollection<double> occupiedTrueRuls, IEnumerable<EngineTrajectory> pool, FleetOptions options)
    {
        ArgumentNullException.ThrowIfNull(occupiedTrueRuls);
        ArgumentNullException.ThrowIfNull(pool);
        var eligible = pool.Where(c => IsEligible(c, options)).ToArray();
        var floor = eligible.Length == 0 ? options.StartRulMin : eligible.Min(c => c.TrueRulAtEnd + options.MinRunwayCycles);
        var ladder = TargetLadder(options).Select(t => Math.Min(Math.Max(t, floor), options.StartRulMax)).Distinct().ToArray();
        if (occupiedTrueRuls.Count == 0)
            return ladder[^1]; // an empty fleet starts at the top of the range

        return ladder
            .Select(t => (Target: t, Gap: occupiedTrueRuls.Min(o => Math.Abs(o - t))))
            .OrderByDescending(x => x.Gap)
            .ThenBy(x => x.Target)
            .First().Target;
    }

    /// <summary>Selects the fleet, returned in engine-id order. Throws if too few engines are long enough.</summary>
    public static IReadOnlyList<FleetSlot> Select(IReadOnlyList<EngineTrajectory> candidates, FleetOptions options)
    {
        ArgumentNullException.ThrowIfNull(candidates);
        ArgumentNullException.ThrowIfNull(options);
        options.Validate();

        var pool = candidates.Where(c => IsEligible(c, options)).OrderBy(c => c.Unit).ToList();
        if (pool.Count < options.FleetSize)
            throw new InvalidOperationException(
                $"need {options.FleetSize} engines with at least {options.MinStartCycle + options.MinRunwayCycles} cycles, found {pool.Count}");

        var slots = new List<FleetSlot>(options.FleetSize);
        foreach (var target in TargetLadder(options))
        {
            var slot = Stage(pool, target, options)!; // the pool is never empty here: it started with FleetSize engines
            pool.Remove(slot.Trajectory);
            slots.Add(slot);
        }

        return slots.OrderBy(s => s.Trajectory.Unit).ToArray();
    }

    /// <summary>
    /// Stages ONE engine: the engine of <paramref name="pool"/> that can start closest to <paramref name="target"/> true
    /// RUL, with its start cycle (ties go to the lower unit id). Engines that are not eligible are ignored. Returns null
    /// when no eligible engine is left. This is the rule behind both the opening fleet and every replacement.
    /// </summary>
    public static FleetSlot? Stage(IEnumerable<EngineTrajectory> pool, double target, FleetOptions options)
    {
        ArgumentNullException.ThrowIfNull(pool);
        ArgumentNullException.ThrowIfNull(options);

        var best = pool
            .Where(c => IsEligible(c, options))
            .Select(c => (Trajectory: c, Start: StartFor(c, target, options)))
            .OrderBy(x => Math.Abs(x.Trajectory.TrueRulAt(x.Start) - target)) // closest achievable true RUL first
            .ThenBy(x => x.Trajectory.Unit)                                  // stable tie-break
            .Cast<(EngineTrajectory Trajectory, int Start)?>()
            .FirstOrDefault();

        return best is { } b ? new FleetSlot(b.Trajectory, b.Start, target) : null;
    }

    // The cycle count at which the engine's true RUL equals the target, clamped to what the trajectory allows.
    private static int StartFor(EngineTrajectory engine, double target, FleetOptions options)
    {
        var wanted = engine.Length - (int)Math.Round(target - engine.TrueRulAtEnd);
        return Math.Clamp(wanted, options.MinStartCycle, engine.Length - options.MinRunwayCycles);
    }
}
