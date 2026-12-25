using System.Globalization;
using EngineTwin.Api.Replay;
using EngineTwin.Core.Fleet;
using EngineTwin.Core.Health;
using EngineTwin.Core.Maintenance;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace EngineTwin.Api.Reports;

/// <summary>The fixed settings a report quotes: bands, planner assumptions, model contract and the metrics footer.</summary>
/// <param name="ComponentDisclaimer">The component map's "indicative" text (ADR-0011), printed under the component table.</param>
/// <param name="HealthyMin">Lowest Healthy score (ADR-0013); drawn on the health chart.</param>
/// <param name="WatchMin">Lowest Watch score; drawn on the health chart.</param>
/// <param name="SafetyMarginCycles">Planner safety margin (ADR-0015), quoted in the maintenance section.</param>
/// <param name="CyclesPerDay">Planner assumption (ADR-0014), quoted next to calendar dates.</param>
/// <param name="RulCap">Model cap (ADR-0005): the RUL chart is at least this tall.</param>
/// <param name="FeatureCount">Model input width.</param>
/// <param name="Window">Feature window in cycles.</param>
/// <param name="Metrics">Figures from metrics.json for the footer.</param>
public sealed record ReportContext(
    string ComponentDisclaimer, double HealthyMin, double WatchMin, int SafetyMarginCycles, double CyclesPerDay,
    double RulCap, int FeatureCount, int Window, ReportMetrics Metrics);

/// <summary>
/// Lays out the one-engine PDF report with QuestPDF (ADR-0023): header, health and RUL summary, status, component
/// table, anomaly list, maintenance recommendation, two line charts, and a footer with the model metrics and the dataset
/// disclaimer. Every figure is passed in; the only thing it reads itself is the clock, to stamp "generated at" and the PDF dates.
/// Called by ReportEndpoints for GET /api/engines/{id}/report.pdf. Stateless, so one instance serves all requests.
/// </summary>
public sealed class EngineReportBuilder(TimeProvider time)
{
    // Print palette: the dashboard's violet and teal, on white.
    private const string Ink = "#1b1530", Muted = "#6b6785", Line = "#d9d6e8", Violet = "#6d4aff", Teal = "#12a37f", Amber = "#c77f00", Red = "#d6336c";

    private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    // Not "Replay of a real engine": the footer says what the data is (project honesty rules).
    private const string DatasetDisclaimer =
        "Data: NASA C-MAPSS FD003, a SIMULATED turbofan run-to-failure dataset, replayed here as a live feed. It is not data from a real engine, " +
        "and not from a diesel or marine engine. Component health links sensors to parts by an indicative heuristic, not a physical model. " +
        "\"True RUL\" is the dataset's ground truth, shown for comparison in this replay only.";

    // The licence must be chosen before the first document is generated (see ReportLicense).
    static EngineReportBuilder() => ReportLicense.EnsureCommunity();

    /// <summary>
    /// Builds the PDF. <paramref name="plan"/> is the engine's row of the maintenance plan (null if it is not in the plan);
    /// <paramref name="history"/> is the engine's recent cycles, oldest first (may be empty). <paramref name="departed"/> is set
    /// when the engine has left the fleet (ADR-0039): the header then says that this is its final state.
    /// </summary>
    public byte[] Build(EngineState engine, ServiceRecommendation? plan, IReadOnlyList<HistoryPoint> history, ReportContext ctx, DepartedEngine? departed = null)
    {
        ArgumentNullException.ThrowIfNull(engine);
        ArgumentNullException.ThrowIfNull(history);
        ArgumentNullException.ThrowIfNull(ctx);
        var generated = time.GetUtcNow();

        return Document.Create(document => document.Page(page =>
        {
            page.Size(PageSizes.A4);
            page.PageColor(Colors.White); // explicit: some viewers draw an unset page as transparent (black)
            page.Margin(28);
            page.DefaultTextStyle(t => t.FontSize(9.5f).FontColor(Ink));

            page.Header().Element(c => Header(c, engine, generated, departed));
            page.Content().PaddingVertical(8).Column(col =>
            {
                col.Spacing(11);
                col.Item().Element(c => Summary(c, engine, ctx));
                col.Item().Element(c => Components(c, engine, ctx));
                col.Item().Element(c => Anomalies(c, engine));
                col.Item().Element(c => Maintenance(c, engine, plan, ctx));
                col.Item().ShowEntire().Element(c => Charts(c, history, ctx)); // heading and charts move to the next page together
            });
            page.Footer().Element(c => Footer(c, ctx));
        }))
        // QuestPDF would otherwise stamp the PDF's own dates from the system clock; using ours keeps one time per report
        // and makes the bytes repeatable under a fixed clock (ADR-0058). Production passes TimeProvider.System.
        .WithMetadata(new DocumentMetadata { CreationDate = generated, ModifiedDate = generated })
        .GeneratePdf();
    }

    // ---- Sections -----------------------------------------------------------------------------------------------

    private static void Header(IContainer c, EngineState e, DateTimeOffset generated, DepartedEngine? departed) =>
        c.BorderBottom(1).BorderColor(Line).PaddingBottom(6).Row(row =>
        {
            row.RelativeItem().Column(col =>
            {
                col.Item().Text("Engine health report").FontSize(18).SemiBold().FontColor(Violet);
                col.Item().Text($"Engine {e.Unit.ToString(Inv)}  |  simulated turbofan, C-MAPSS FD003 replay").FontSize(10).FontColor(Muted);
                // A departed engine: every figure below is from its last cycle, not from now.
                if (departed is not null)
                    col.Item().Text(departed.Event is { } ev
                        ? $"Final state: serviced at cycle {ev.ServicedCycle.ToString(Inv)} and replaced by engine {ev.ReplacementUnit.ToString(Inv)}"
                        : "Final state: this engine has left the fleet").FontSize(10).SemiBold().FontColor(Violet);
            });
            row.ConstantItem(190).AlignRight().Column(col =>
            {
                col.Item().AlignRight().Text($"Generated {generated.UtcDateTime.ToString("yyyy-MM-dd HH:mm", Inv)} UTC").FontSize(9);
                col.Item().AlignRight().Text($"Replay cycle {e.Cycle.ToString(Inv)} of {e.TotalCycles.ToString(Inv)}").FontSize(9).FontColor(Muted);
            });
        });

    private static void Summary(IContainer c, EngineState e, ReportContext ctx)
    {
        var a = e.Assessment;
        var status = StatusText(e);
        var rul = a.RulAtCap ? $"{ctx.RulCap.ToString("0", Inv)}+ cycles" : $"{a.Rul.ToString("0.0", Inv)} cycles";

        c.Column(col =>
        {
            col.Item().Row(row =>
            {
                row.Spacing(8);
                Kpi(row.RelativeItem(), "Engine health", $"{a.Score.ToString("0.0", Inv)} / 100", StatusColor(status));
                Kpi(row.RelativeItem(), "Status", status, StatusColor(status));
                Kpi(row.RelativeItem(), "Predicted RUL", rul, Ink);
                Kpi(row.RelativeItem(), "Cycle", $"{e.Cycle.ToString(Inv)} / {e.TotalCycles.ToString(Inv)}", Ink);
            });

            col.Item().PaddingTop(4).Text(t =>
            {
                t.Span($"Health = RUL score {a.RulScore.ToString("0.0", Inv)} minus anomaly penalty {a.AnomalyPenalty.ToString("0.0", Inv)}. ").FontColor(Muted);
                if (a.RulAtCap)
                    t.Span($"The model is at its cap of {ctx.RulCap.ToString("0", Inv)}: no degradation is visible yet, so this is not a measured remaining life. ").FontColor(Muted);
                t.Span($"Dataset ground truth for this replay: true RUL {e.TrueRul.ToString("0", Inv)} cycles.").FontColor(Muted);
            });
        });
    }

    private static void Kpi(IContainer c, string label, string value, string color) =>
        c.Border(1).BorderColor(Line).Padding(7).Column(col =>
        {
            col.Item().Text(label).FontSize(8).FontColor(Muted);
            col.Item().Text(value).FontSize(14).SemiBold().FontColor(color);
        });

    private static void Components(IContainer c, EngineState e, ReportContext ctx) =>
        c.Column(col =>
        {
            col.Item().Element(Heading("Component health (indicative)"));
            col.Item().PaddingTop(3).Table(table =>
            {
                table.ColumnsDefinition(d =>
                {
                    d.RelativeColumn(2.2f); d.RelativeColumn(3f); d.ConstantColumn(48); d.ConstantColumn(58); d.ConstantColumn(58); d.RelativeColumn(2.6f);
                });
                table.Header(h =>
                {
                    foreach (var title in new[] { "Component", "Role", "Score", "Status", "Drift (std)", "Most drifted sensor" })
                        h.Cell().Element(HeadCell).Text(title);
                });

                foreach (var comp in e.Assessment.Components)
                {
                    var top = comp.Sensors.OrderByDescending(s => Math.Abs(s.Z)).FirstOrDefault();
                    table.Cell().Element(BodyCell).Text(comp.Name);
                    table.Cell().Element(BodyCell).Text(comp.Role == ComponentRole.RootCauseCandidate ? "Root-cause candidate" : "Derived (knock-on drift)").FontColor(Muted);
                    table.Cell().Element(BodyCell).Text(comp.Score.ToString("0.0", Inv));
                    table.Cell().Element(BodyCell).Text(comp.Status.ToString()).FontColor(StatusColor(comp.Status.ToString())).SemiBold();
                    table.Cell().Element(BodyCell).Text(comp.Drift.ToString("0.00", Inv));
                    table.Cell().Element(BodyCell).Text(top is null ? "-" : $"{top.Symbol} ({top.Z.ToString("+0.0;-0.0;0.0", Inv)})").FontColor(Muted);
                }
            });
            col.Item().PaddingTop(3).Text(ctx.ComponentDisclaimer).FontSize(8).Italic().FontColor(Muted);
        });

    private static void Anomalies(IContainer c, EngineState e) =>
        c.Column(col =>
        {
            col.Item().Element(Heading("Active sensor anomalies"));
            var active = e.Assessment.ActiveAnomalies;
            if (active.Count == 0)
            {
                col.Item().PaddingTop(3).Text("None. No sensor is currently outside its own healthy range for 3 or more consecutive cycles.").FontColor(Muted);
                return;
            }

            col.Item().PaddingTop(3).Table(table =>
            {
                table.ColumnsDefinition(d =>
                {
                    d.RelativeColumn(2f); d.RelativeColumn(2.4f); d.ConstantColumn(70); d.ConstantColumn(70); d.ConstantColumn(58);
                });
                table.Header(h =>
                {
                    foreach (var title in new[] { "Sensor", "Points at (primary)", "First cycle", "Raised at", "z" })
                        h.Cell().Element(HeadCell).Text(title);
                });
                foreach (var a in active)
                {
                    table.Cell().Element(BodyCell).Text($"{a.Symbol} ({a.Sensor})");
                    table.Cell().Element(BodyCell).Text(a.Component.ToString());
                    table.Cell().Element(BodyCell).Text(a.FirstCycle.ToString(Inv));
                    table.Cell().Element(BodyCell).Text(a.Cycle.ToString(Inv));
                    table.Cell().Element(BodyCell).Text(a.Z.ToString("+0.0;-0.0;0.0", Inv));
                }
            });
        });

    private static void Maintenance(IContainer c, EngineState e, ServiceRecommendation? plan, ReportContext ctx) =>
        c.Column(col =>
        {
            col.Item().Element(Heading("Maintenance recommendation"));
            if (plan is null)
            {
                col.Item().PaddingTop(3).Text(e.Phase == EnginePhase.Serviced
                    ? "This engine has reached the end of its recorded data and is waiting to restart, so it is not in the current plan."
                    : "This engine is not in the current maintenance plan.").FontColor(Muted);
                return;
            }

            col.Item().PaddingTop(3).Text(t =>
            {
                t.Span($"Priority {plan.Priority}").SemiBold().FontColor(PriorityColor(plan.Priority));
                t.Span($"  |  rank {plan.Rank.ToString(Inv)} in the fleet plan  |  reason: {plan.Reason}");
            });
            col.Item().PaddingTop(2).Text(plan.CyclesUntilService == 0
                ? $"Service now: predicted RUL {plan.PredictedRul.ToString("0.0", Inv)} cycles is already within the {ctx.SafetyMarginCycles.ToString(Inv)}-cycle safety margin."
                : $"Service at cycle {plan.ServiceCycle.ToString(Inv)}, in {plan.CyclesUntilService.ToString(Inv)} cycles" +
                  $" (about {plan.DaysUntilService.ToString("0.0", Inv)} days, around {plan.ServiceDate.UtcDateTime.ToString("yyyy-MM-dd", Inv)}).");
            col.Item().PaddingTop(2).Text(
                    $"Basis: predicted RUL minus a {ctx.SafetyMarginCycles.ToString(Inv)}-cycle safety margin; calendar dates assume {ctx.CyclesPerDay.ToString("0.#", Inv)} cycles per day (an assumption, not data)." +
                    (plan.AffectedDerived.Count > 0 ? $" Also affected (derived): {string.Join(", ", plan.AffectedDerived)}." : ""))
                .FontSize(8).FontColor(Muted);
        });

    private static void Charts(IContainer c, IReadOnlyList<HistoryPoint> history, ReportContext ctx) =>
        c.Column(col =>
        {
            col.Item().Element(Heading("Trends"));
            if (history.Count == 0)
            {
                col.Item().PaddingTop(3).Text("No history has been recorded for this engine yet.").FontColor(Muted);
                return;
            }

            var cycles = $"cycles {history[0].Cycle.ToString(Inv)} to {history[^1].Cycle.ToString(Inv)}";
            var rul = history.Select(p => p.Rul).ToArray();
            var truth = history.Select(p => p.TrueRul).ToArray();
            var top = Math.Max(ctx.RulCap, Math.Max(rul.Max(), truth.Max()));
            var rulMax = Math.Ceiling(top / 25.0) * 25.0; // a round top, so the labelled range is honest

            var rulSvg = LineChartSvg.Render(
                [new ChartSeries(truth, "#8e8aa8", 1.3, Dashed: true), new ChartSeries(rul, Violet)],
                0, rulMax, [new ChartGuide(ctx.RulCap, "#bdb9d6")]);
            var healthSvg = LineChartSvg.Render(
                [new ChartSeries(history.Select(p => p.Health).ToArray(), Teal)],
                0, 100, [new ChartGuide(ctx.HealthyMin, "#bdb9d6"), new ChartGuide(ctx.WatchMin, "#e6a8be")]);

            col.Item().PaddingTop(4).Row(row =>
            {
                row.Spacing(10);
                row.RelativeItem().Column(inner =>
                {
                    inner.Item().Text("Remaining useful life (cycles)").SemiBold().FontSize(9);
                    inner.Item().Svg(rulSvg).FitWidth(); // the SVG has a fixed aspect ratio; fill the column width and let the height follow
                    inner.Item().Text(t =>
                    {
                        t.DefaultTextStyle(s => s.FontSize(7.5f));
                        t.Span("-- ").FontColor("#8e8aa8").SemiBold();
                        t.Span("true RUL (dataset ground truth)   ").FontColor(Muted);
                        t.Span("- ").FontColor(Violet).SemiBold();
                        t.Span("predicted").FontColor(Muted);
                    });
                    inner.Item().Text($"{cycles}; vertical range 0 to {rulMax.ToString("0", Inv)}; dotted line = model cap {ctx.RulCap.ToString("0", Inv)}").FontSize(7.5f).FontColor(Muted);
                });
                row.RelativeItem().Column(inner =>
                {
                    inner.Item().Text("Engine health score (0 to 100)").SemiBold().FontSize(9);
                    inner.Item().Svg(healthSvg).FitWidth();
                    inner.Item().Text($"{cycles}; dotted lines = Healthy from {ctx.HealthyMin.ToString("0", Inv)}, Watch from {ctx.WatchMin.ToString("0", Inv)}").FontSize(7.5f).FontColor(Muted);
                });
            });
        });

    private static void Footer(IContainer c, ReportContext ctx) =>
        c.BorderTop(1).BorderColor(Line).PaddingTop(5).Column(col =>
        {
            col.Spacing(2);
            col.Item().Text(ctx.Metrics.Describe() + $" Features: {ctx.FeatureCount.ToString(Inv)} over a {ctx.Window.ToString(Inv)}-cycle window.").FontSize(7).FontColor(Muted);
            col.Item().Text(DatasetDisclaimer).FontSize(7).FontColor(Muted);
            col.Item().AlignRight().Text(t =>
            {
                t.DefaultTextStyle(s => s.FontSize(7).FontColor(Muted));
                t.Span("Engine Digital Twin demo  |  page ");
                t.CurrentPageNumber();
                t.Span(" of ");
                t.TotalPages();
            });
        });

    // ---- Small helpers ------------------------------------------------------------------------------------------

    private static Action<IContainer> Heading(string text) =>
        c => c.BorderBottom(1).BorderColor(Line).PaddingBottom(2).Text(text).FontSize(11).SemiBold().FontColor(Violet);

    private static IContainer HeadCell(IContainer c) =>
        c.BorderBottom(1).BorderColor(Line).PaddingVertical(3).DefaultTextStyle(t => t.FontSize(8).SemiBold().FontColor(Muted));

    private static IContainer BodyCell(IContainer c) =>
        c.BorderBottom(0.5f).BorderColor("#efedf7").PaddingVertical(3).DefaultTextStyle(t => t.FontSize(9));

    private static string StatusText(EngineState e) => FleetMapper.StatusOf(e);

    private static string StatusColor(string status) => status switch
    {
        "Healthy" => Teal,
        "Watch" => Amber,
        "Critical" => Red,
        _ => Muted,
    };

    private static string PriorityColor(ServicePriority p) => p switch
    {
        ServicePriority.Immediate => Red,
        ServicePriority.High => Amber,
        _ => Ink,
    };
}
