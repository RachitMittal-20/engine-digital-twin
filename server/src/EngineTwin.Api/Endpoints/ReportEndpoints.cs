using EngineTwin.Api.Config;
using EngineTwin.Api.Replay;
using EngineTwin.Api.Reports;
using EngineTwin.Core.Health;
using EngineTwin.Core.Maintenance;
using EngineTwin.Core.Models;
using Microsoft.AspNetCore.Http.HttpResults;

namespace EngineTwin.Api.Endpoints;

/// <summary>
/// GET /api/engines/{id}/report.pdf (ADR-0023): the one-engine PDF report. It snapshots the engine's latest state, its
/// row in the maintenance plan and its recent history from <see cref="FleetState"/>, then lays them out with
/// <see cref="EngineReportBuilder"/>. Nothing is stored; each request renders afresh. Mapped in Program.cs.
/// </summary>
public static class ReportEndpoints
{
    /// <summary>Registers the endpoint under the "Reports" tag.</summary>
    public static IEndpointRouteBuilder MapReportApi(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/engines/{id:int}/report.pdf",
                Results<FileContentHttpResult, NotFound<string>> (
                    int id, HttpContext http, FleetState state, EngineReportBuilder builder, HealthScorer scorer,
                    MaintenancePlanner planner, FeatureSpec spec, MetricsDocument metrics, ComponentMap map) =>
                {
                    if (state.Engine(id) is not { } engine)
                        return TypedResults.NotFound($"engine {id} not found");

                    // Read the history after the state: if a tick lands between the two, the chart is at least as new as the table.
                    state.TryGetHistory(id, null, out _, out var history);

                    var context = new ReportContext(
                        map.Disclaimer, scorer.Options.HealthyMin, scorer.Options.WatchMin,
                        planner.Options.SafetyMarginCycles, planner.Options.CyclesPerDay,
                        spec.RulCap, spec.FeatureCount, spec.Window, ReportMetrics.From(metrics.Content));
                    var pdf = builder.Build(engine, state.Recommendation(id), history, context);

                    // Inline: a browser tab shows it, with a sensible name if the user saves it. Not cached: it is a live snapshot.
                    http.Response.Headers.ContentDisposition = $"inline; filename=\"engine-{id}-report.pdf\"";
                    http.Response.Headers.CacheControl = "no-store";
                    return TypedResults.File(pdf, "application/pdf");
                })
            .WithTags("Reports")
            .WithName("GetEngineReport")
            .WithSummary("A PDF report of one engine: health and RUL, components, anomalies, maintenance recommendation and two charts. Simulated data; component health is indicative.");

        return app;
    }
}
