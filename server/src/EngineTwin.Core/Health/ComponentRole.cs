namespace EngineTwin.Core.Health;

/// <summary>
/// Whether a component can be the ROOT CAUSE of a fault in the source data, or only shows knock-on drift (ADR-0015).
/// Set per component by "degradableInSimulation" in components.json; FD003 has two fault modes, HPC and fan
/// degradation (data/raw/readme.txt), so only those two are <see cref="RootCauseCandidate"/>.
/// Read by <see cref="HealthScorer"/> (copied onto each ComponentHealth), by EngineAssessment.WorstRootCause and by
/// MaintenancePlanner.Reason. The web UI (step 7) draws the two roles differently.
/// </summary>
public enum ComponentRole
{
    /// <summary>The simulation can degrade this part directly in FD003: it may be named as the cause in "worst component" and reasons.</summary>
    RootCauseCandidate,

    /// <summary>No fault mode in FD003 touches this part: its score is sensor drift caused by other parts. Shown as "affected (derived)", never as the cause.</summary>
    Derived,
}
