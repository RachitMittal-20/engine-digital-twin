namespace EngineTwin.Core.Fleet;

/// <summary>
/// "Engine X was serviced and engine Y took its place" (ADR-0021). Raised by <see cref="FleetSimulator.Tick"/> on the
/// tick when an engine runs past its last recorded cycle and a reserve test engine is swapped in. It is carried in
/// <see cref="TickResult.Events"/>, mapped to the snapshot's "events" list by FleetMapper, and pushed to the dashboard
/// with that one tick's snapshot only (like NewAnomalies), so a client that needs it must read it from the stream.
/// </summary>
/// <param name="ServicedUnit">Engine that left the fleet.</param>
/// <param name="ServicedCycle">The last cycle it ran (its trajectory length).</param>
/// <param name="ReplacementUnit">Engine that took its slot.</param>
/// <param name="ReplacementStartCycle">Cycles the replacement had already run when it joined (staged, ADR-0019).</param>
/// <param name="ReplacementTrueRul">True RUL of the replacement at that cycle. Ground truth used for staging only, never a model input.</param>
public sealed record ServiceEvent(
    int ServicedUnit,
    int ServicedCycle,
    int ReplacementUnit,
    int ReplacementStartCycle,
    double ReplacementTrueRul);
