using System.Globalization;
using EngineTwin.Core.Health;

namespace EngineTwin.Core.Maintenance;

/// <summary>How urgently an engine should be serviced. Ordered from most to least urgent.</summary>
public enum ServicePriority
{
    /// <summary>Predicted RUL is already within the safety margin: service now.</summary>
    Immediate,

    /// <summary>Due within HighWithinDays, or the engine is Critical.</summary>
    High,

    /// <summary>Due within MediumWithinDays.</summary>
    Medium,

    /// <summary>Due later.</summary>
    Low,
}

/// <summary>
/// Builds a ranked service schedule from the fleet's health assessments (ADR-0014, margin default 30 per ADR-0015).
///
/// Per engine:
///   cycles until service = floor(max(0, RUL - SafetyMarginCycles))
///   service cycle        = current cycle + cycles until service
///   service date         = now + (cycles until service / CyclesPerDay) days
///   priority             = Immediate if cycles until service is 0; else High / Medium / Low by days until service;
///                          a Critical engine is raised to at least High.
/// Ranking: priority, then cycles until service, then engine health (lower first), then engine id (so ties are stable).
///
/// 'now' is passed in (project rule: Core reads no clock). Called by the replay service each tick and by
/// GET /api/maintenance (step 4). Stateless after construction, so thread-safe.
/// </summary>
public sealed class MaintenancePlanner
{
    /// <summary>The settings in use.</summary>
    public PlannerOptions Options { get; }

    /// <summary>Validates <paramref name="options"/> once, so a bad configuration fails at startup.</summary>
    public MaintenancePlanner(PlannerOptions? options = null)
    {
        Options = options ?? new PlannerOptions();
        Options.Validate();
    }

    /// <summary>One recommendation per engine, ranked 1..n. Throws if an engine appears twice.</summary>
    public IReadOnlyList<ServiceRecommendation> Plan(IReadOnlyList<EngineAssessment> fleet, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(fleet);
        var duplicate = fleet.GroupBy(a => a.Unit).FirstOrDefault(g => g.Count() > 1);
        if (duplicate is not null)
            throw new ArgumentException($"engine {duplicate.Key} appears more than once in the fleet", nameof(fleet));

        return fleet
            .Select(a => Recommend(a, now))
            .OrderBy(r => r.Priority)
            .ThenBy(r => r.CyclesUntilService)
            .ThenBy(r => r.Health)
            .ThenBy(r => r.Unit)
            .Select((r, i) => r with { Rank = i + 1 })
            .ToArray();
    }

    // The unranked recommendation for one engine; Plan assigns the rank after sorting.
    private ServiceRecommendation Recommend(EngineAssessment a, DateTimeOffset now)
    {
        // Floor, not round: never schedule later than the margin allows.
        var cyclesUntil = (int)Math.Floor(Math.Max(0.0, a.Rul - Options.SafetyMarginCycles));
        var days = cyclesUntil / Options.CyclesPerDay;

        return new ServiceRecommendation(
            Rank: 0,
            a.Unit,
            a.Cycle,
            a.Rul,
            ServiceCycle: a.Cycle + cyclesUntil,
            CyclesUntilService: cyclesUntil,
            DaysUntilService: days,
            ServiceDate: now + TimeSpan.FromDays(days),
            PriorityFor(cyclesUntil, days, a.Status),
            a.Status,
            a.Score,
            Reason(a),
            a.AffectedDerived.Select(c => c.Name).ToArray());
    }

    /// <summary>Priority rule (see the class summary). Public so the tests can pin each boundary.</summary>
    public ServicePriority PriorityFor(int cyclesUntilService, double daysUntilService, HealthStatus status)
    {
        var byTime = cyclesUntilService == 0 ? ServicePriority.Immediate
            : daysUntilService <= Options.HighWithinDays ? ServicePriority.High
            : daysUntilService <= Options.MediumWithinDays ? ServicePriority.Medium
            : ServicePriority.Low;

        // A Critical engine is never left at Medium or Low, whatever its predicted RUL says.
        return status == HealthStatus.Critical && byTime > ServicePriority.High ? ServicePriority.High : byTime;
    }

    /// <summary>
    /// Short reason, e.g. "HPC drift + RUL 34" or "HPC drift + Fan drift + 2 sensor anomalies + RUL 12":
    /// the worst non-Healthy ROOT-CAUSE components (up to MaxReasonComponents), the active anomaly count if any, then
    /// the RUL. Derived components (ADR-0015) are never named here; they are listed in
    /// <see cref="ServiceRecommendation.AffectedDerived"/> instead.
    /// A RUL at the cap reads "RUL 125+" because the model cannot predict above the cap (ADR-0005).
    /// </summary>
    public string Reason(EngineAssessment a)
    {
        ArgumentNullException.ThrowIfNull(a);
        var parts = a.Components
            .Where(c => c.Role == ComponentRole.RootCauseCandidate && c.Status != HealthStatus.Healthy)
            .OrderBy(c => c.Score)
            .ThenBy(c => c.Component)
            .Take(Options.MaxReasonComponents)
            .Select(c => $"{c.Name} drift")
            .ToList();

        var anomalies = a.ActiveAnomalies.Select(x => x.Sensor).Distinct(StringComparer.Ordinal).Count();
        if (anomalies > 0)
            parts.Add(anomalies == 1 ? "1 sensor anomaly" : $"{anomalies.ToString(CultureInfo.InvariantCulture)} sensor anomalies");

        var rul = ((int)Math.Floor(a.Rul)).ToString(CultureInfo.InvariantCulture);
        parts.Add(a.RulAtCap ? $"RUL {rul}+" : $"RUL {rul}");
        return string.Join(" + ", parts);
    }
}

/// <summary>One line of the service schedule.</summary>
/// <param name="Rank">1 = service first.</param>
/// <param name="Unit">Engine id.</param>
/// <param name="CurrentCycle">The engine's latest cycle.</param>
/// <param name="PredictedRul">Predicted RUL (clamped to [0, rul_cap]).</param>
/// <param name="ServiceCycle">Recommended cycle for service: CurrentCycle + CyclesUntilService.</param>
/// <param name="CyclesUntilService">floor(max(0, RUL - safety margin)).</param>
/// <param name="DaysUntilService">CyclesUntilService / CyclesPerDay.</param>
/// <param name="ServiceDate">now + DaysUntilService.</param>
/// <param name="Priority">Urgency bucket.</param>
/// <param name="Status">Engine health band.</param>
/// <param name="Health">Engine health score 0–100.</param>
/// <param name="Reason">Short text for the schedule table, e.g. "HPC drift + RUL 34". Names root-cause candidates only.</param>
/// <param name="AffectedDerived">Names of non-Healthy derived components (e.g. "Combustor"), worst first: show as "affected (derived)".</param>
public sealed record ServiceRecommendation(
    int Rank,
    int Unit,
    int CurrentCycle,
    double PredictedRul,
    int ServiceCycle,
    int CyclesUntilService,
    double DaysUntilService,
    DateTimeOffset ServiceDate,
    ServicePriority Priority,
    HealthStatus Status,
    double Health,
    string Reason,
    IReadOnlyList<string> AffectedDerived);
