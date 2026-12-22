using EngineTwin.Core.Health;
using EngineTwin.Core.Maintenance;

namespace EngineTwin.Tests;

/// <summary>
/// MaintenancePlanner (ADR-0014): service cycle and date arithmetic, priority boundaries, the reason text and the
/// ranking order. Assessments are built directly, so each test controls RUL, health and component status exactly.
/// </summary>
public sealed class MaintenancePlannerTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 22, 8, 0, 0, TimeSpan.Zero);
    private static readonly MaintenancePlanner Planner = new();
    private static readonly HealthOptions Bands = new();

    // An assessment with all seven components at 100 except the given (component, score) pairs.
    private static EngineAssessment Assessment(
        int unit, double rul, double? score = null, int cycle = 100, int anomalies = 0, params (EngineComponent C, double Score)[] components)
    {
        var overrides = components.ToDictionary(x => x.C, x => x.Score);
        var parts = Enum.GetValues<EngineComponent>().Select(c =>
        {
            var s = overrides.GetValueOrDefault(c, 100.0);
            return new ComponentHealth(c, Name(c), s, Bands.StatusFor(s), 0.0, []);
        }).ToArray();
        var active = Enumerable.Range(0, anomalies)
            .Select(i => new AnomalyEvent(unit, $"s{i + 2}", $"X{i}", EngineComponent.Hpc, [EngineComponent.Hpc], cycle, cycle - 2, 4.0))
            .ToArray();
        var health = score ?? 100.0 * Math.Clamp(rul, 0, 125) / 125;
        return new EngineAssessment(unit, cycle, rul, rul >= 125, health, Bands.StatusFor(health), health, 0, parts, active);
    }

    private static string Name(EngineComponent c) => c switch
    {
        EngineComponent.Lpc => "LPC",
        EngineComponent.Hpc => "HPC",
        EngineComponent.Hpt => "HPT",
        EngineComponent.Lpt => "LPT",
        EngineComponent.Nozzle => "Nozzle/Bypass",
        _ => c.ToString(),
    };

    // ---------- Arithmetic ----------

    [Fact]
    public void Service_is_planned_at_rul_minus_margin_and_converted_to_a_date()
    {
        // RUL 34.7, margin 20: floor(14.7) = 14 cycles; 14 / 6 per day = 2.333 days.
        var r = Assert.Single(Planner.Plan([Assessment(5, 34.7, cycle: 100, components: (EngineComponent.Hpc, 55))], Now));

        Assert.Equal(1, r.Rank);
        Assert.Equal(5, r.Unit);
        Assert.Equal(100, r.CurrentCycle);
        Assert.Equal(14, r.CyclesUntilService);
        Assert.Equal(114, r.ServiceCycle);
        Assert.Equal(14.0 / 6.0, r.DaysUntilService, 1e-12);
        Assert.Equal(Now + TimeSpan.FromDays(14.0 / 6.0), r.ServiceDate);
        // 2.33 days alone would be Medium, but health 100 * 34.7 / 125 = 27.8 is Critical, which raises it to High.
        Assert.Equal(HealthStatus.Critical, r.Status);
        Assert.Equal(ServicePriority.High, r.Priority);
        Assert.Equal("HPC drift + RUL 34", r.Reason);
    }

    [Theory]
    [InlineData(20.0)]   // exactly the margin
    [InlineData(7.5)]
    [InlineData(0.0)]
    public void Rul_within_the_margin_means_service_now(double rul)
    {
        var r = Assert.Single(Planner.Plan([Assessment(1, rul, cycle: 210)], Now));

        Assert.Equal(0, r.CyclesUntilService);
        Assert.Equal(210, r.ServiceCycle);
        Assert.Equal(Now, r.ServiceDate);
        Assert.Equal(ServicePriority.Immediate, r.Priority);
    }

    [Fact]
    public void Margin_and_rate_are_configurable()
    {
        var planner = new MaintenancePlanner(new PlannerOptions { SafetyMarginCycles = 10, CyclesPerDay = 4 });
        var r = Assert.Single(planner.Plan([Assessment(1, 50, cycle: 30)], Now));

        Assert.Equal(40, r.CyclesUntilService);
        Assert.Equal(70, r.ServiceCycle);
        Assert.Equal(10.0, r.DaysUntilService);
        Assert.Equal(Now.AddDays(10), r.ServiceDate);
    }

    // ---------- Priority ----------

    [Theory]
    [InlineData(1, HealthStatus.Healthy, ServicePriority.High)]       // 0.17 days
    [InlineData(12, HealthStatus.Healthy, ServicePriority.High)]      // exactly 2.0 days
    [InlineData(13, HealthStatus.Healthy, ServicePriority.Medium)]    // 2.17 days
    [InlineData(42, HealthStatus.Healthy, ServicePriority.Medium)]    // exactly 7.0 days
    [InlineData(43, HealthStatus.Healthy, ServicePriority.Low)]       // 7.17 days
    [InlineData(43, HealthStatus.Watch, ServicePriority.Low)]
    [InlineData(43, HealthStatus.Critical, ServicePriority.High)]     // Critical is raised to High
    [InlineData(13, HealthStatus.Critical, ServicePriority.High)]
    [InlineData(0, HealthStatus.Critical, ServicePriority.Immediate)] // never lowered
    public void Priority_boundaries(int cyclesUntil, HealthStatus status, ServicePriority expected) =>
        Assert.Equal(expected, Planner.PriorityFor(cyclesUntil, cyclesUntil / 6.0, status));

    // ---------- Reason ----------

    [Fact]
    public void Reason_names_the_worst_drifting_components_then_anomalies_then_rul()
    {
        var a = Assessment(1, 12.9, anomalies: 2,
            components: [(EngineComponent.Fan, 45), (EngineComponent.Hpc, 20), (EngineComponent.Lpt, 60), (EngineComponent.Lpc, 75)]);

        // Worst first (HPC 20, Fan 45), at most 2 named; LPC at 75 is Healthy and never named.
        Assert.Equal("HPC drift + Fan drift + 2 sensor anomalies + RUL 12", Planner.Reason(a));
    }

    [Fact]
    public void Reason_for_a_healthy_engine_at_the_cap()
    {
        Assert.Equal("RUL 125+", Planner.Reason(Assessment(1, 125)));
        Assert.Equal("1 sensor anomaly + RUL 125+", Planner.Reason(Assessment(1, 125, anomalies: 1)));
    }

    [Fact]
    public void Reason_length_is_configurable()
    {
        var planner = new MaintenancePlanner(new PlannerOptions { MaxReasonComponents = 1 });
        var a = Assessment(1, 30, components: [(EngineComponent.Fan, 45), (EngineComponent.Hpc, 20)]);

        Assert.Equal("HPC drift + RUL 30", planner.Reason(a));
    }

    // ---------- Ranking ----------

    [Fact]
    public void Schedule_is_ranked_by_priority_then_due_cycle_then_health_then_engine()
    {
        EngineAssessment[] fleet =
        [
            Assessment(10, 125),                       // Low: 105 cycles
            Assessment(11, 60, score: 30),             // Critical, 40 cycles: Medium by time, raised to High
            Assessment(12, 30),                        // High: 10 cycles = 1.7 days
            Assessment(13, 15, score: 12),             // Immediate, health 12
            Assessment(14, 18, score: 14.4),           // Immediate, health 14.4
            Assessment(15, 15, score: 12),             // Immediate, same health as 13: engine id breaks the tie
            Assessment(16, 75),                        // Low: 55 cycles = 9.2 days (health 60 = Watch, not raised)
            Assessment(17, 55),                        // 35 cycles = 5.8 days -> Medium (health 44 = Watch)
        ];

        var plan = Planner.Plan(fleet, Now);

        Assert.Equal([13, 15, 14, 12, 11, 17, 16, 10], plan.Select(r => r.Unit));
        Assert.Equal(Enumerable.Range(1, 8), plan.Select(r => r.Rank));
        Assert.Equal(
            [ServicePriority.Immediate, ServicePriority.Immediate, ServicePriority.Immediate, ServicePriority.High,
             ServicePriority.High, ServicePriority.Medium, ServicePriority.Low, ServicePriority.Low],
            plan.Select(r => r.Priority));
    }

    [Fact]
    public void Ranking_does_not_depend_on_input_order()
    {
        EngineAssessment[] fleet = [Assessment(1, 90), Assessment(2, 21), Assessment(3, 40), Assessment(4, 125), Assessment(5, 40)];

        var forward = Planner.Plan(fleet, Now).Select(r => r.Unit).ToArray();
        var reversed = Planner.Plan(fleet.Reverse().ToArray(), Now).Select(r => r.Unit).ToArray();

        Assert.Equal(forward, reversed);
        Assert.Equal([2, 3, 5, 1, 4], forward);
    }

    [Fact]
    public void Empty_fleet_gives_an_empty_schedule() => Assert.Empty(Planner.Plan([], Now));

    [Fact]
    public void Duplicate_engines_are_rejected() =>
        Assert.Throws<ArgumentException>(() => Planner.Plan([Assessment(1, 50), Assessment(1, 60)], Now));

    [Theory]
    [InlineData(-1, 6.0, 2.0, 7.0)]
    [InlineData(20, 0.0, 2.0, 7.0)]
    [InlineData(20, 6.0, 8.0, 7.0)]
    [InlineData(20, 6.0, -1.0, 7.0)]
    public void Invalid_options_are_rejected(int margin, double rate, double high, double medium) =>
        Assert.Throws<ArgumentException>(() => new MaintenancePlanner(new PlannerOptions
        {
            SafetyMarginCycles = margin, CyclesPerDay = rate, HighWithinDays = high, MediumWithinDays = medium,
        }));

    [Fact]
    public void Defaults_are_margin_20_and_6_cycles_per_day()
    {
        Assert.Equal(20, Planner.Options.SafetyMarginCycles);
        Assert.Equal(6.0, Planner.Options.CyclesPerDay);
    }
}
