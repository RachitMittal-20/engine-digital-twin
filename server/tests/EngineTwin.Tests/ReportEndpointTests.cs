using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EngineTwin.Api.Replay;
using EngineTwin.Api.Reports;
using EngineTwin.Core.Fleet;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>GET /api/engines/{id}/report.pdf (ADR-0023) over HTTP, against the in-memory app replaying the synthetic fleet.</summary>
public sealed class ReportEndpointTests(FleetApiFactory factory) : IClassFixture<FleetApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task The_report_is_a_pdf_of_real_size()
    {
        using var client = factory.CreateClient();
        var id = FleetApiFactory.LongestLivedId((await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct))!);
        await Task.Delay(300, Ct); // a few ticks, so there is history to chart

        var response = await client.GetAsync($"/api/engines/{id}/report.pdf", Ct);
        var bytes = await response.Content.ReadAsByteArrayAsync(Ct);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/pdf", response.Content.Headers.ContentType!.MediaType);
        Assert.Equal($"inline; filename=\"engine-{id}-report.pdf\"", response.Content.Headers.ContentDisposition!.ToString());
        Assert.Equal("%PDF-", System.Text.Encoding.ASCII.GetString(bytes, 0, 5));
        Assert.Contains("%%EOF", System.Text.Encoding.ASCII.GetString(bytes, bytes.Length - 32, 32));
        // "Non-trivial": a table-and-chart page with embedded fonts is tens of kilobytes; an empty page is under 2 KB.
        Assert.True(bytes.Length > 10_000, $"report is only {bytes.Length} bytes");
    }

    [Fact]
    public async Task An_unknown_engine_is_404()
    {
        using var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/engines/9999/report.pdf", Ct)).StatusCode);
    }

    [Fact]
    public async Task Reports_are_live_snapshots_not_a_cached_file()
    {
        using var client = factory.CreateClient();
        var id = FleetApiFactory.LongestLivedId((await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct))!);

        var first = await client.GetAsync($"/api/engines/{id}/report.pdf", Ct);
        await Task.Delay(300, Ct);
        var second = await client.GetByteArrayAsync($"/api/engines/{id}/report.pdf", Ct);

        Assert.Equal("no-store", first.Headers.CacheControl!.ToString());
        Assert.NotEqual(await first.Content.ReadAsByteArrayAsync(Ct), second); // the engine moved on, so the PDF differs
    }

    [Fact]
    public async Task The_endpoint_is_listed_in_the_openapi_document()
    {
        using var client = factory.CreateClient();

        var json = await client.GetStringAsync("/openapi/v1.json", Ct);

        Assert.Contains("\"/api/engines/{id}/report.pdf\"", json);
        Assert.Contains("\"/api/troubleshoot/{engineId}/{component}\"", json);
        Assert.Contains("\"/api/troubleshoot/{sessionId}/answer\"", json);
    }
}

/// <summary>The report builder without HTTP: edge cases of the data it is given.</summary>
public sealed class EngineReportBuilderTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static readonly DateTimeOffset Now = new(2026, 12, 22, 9, 0, 0, TimeSpan.Zero);

    private static (EngineState Engine, TickResult Tick) OneEngine(int length = 120, int start = 90)
    {
        var sim = FleetFixtures.Simulator([FleetFixtures.Slot(FleetFixtures.Trajectory(7, length), start)], new CountingPredictor(60));
        var tick = sim.Start(Now);
        return (tick.Engines[0], tick);
    }

    private static ReportContext Context(ReportMetrics? metrics = null) =>
        new("Indicative only (test).", 70, 40, 30, 6, 125, 64, 30, metrics ?? ReportMetrics.None);

    private static byte[] Build(EngineState e, Core.Maintenance.ServiceRecommendation? plan, IReadOnlyList<HistoryPoint> history, ReportContext? ctx = null) =>
        new EngineReportBuilder(new FixedTime(Now)).Build(e, plan, history, ctx ?? Context());

    private sealed class FixedTime(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private static HistoryPoint[] History(EngineState e, int n) =>
        Enumerable.Range(0, n).Select(i => new HistoryPoint(i + 1, 60 + i, 70 + i, 55 + i * 0.5, e.Reading)).ToArray();

    [Fact]
    public void A_report_builds_with_a_plan_and_a_history()
    {
        var (engine, tick) = OneEngine();

        var pdf = Build(engine, tick.Plan.Single(), History(engine, 40));

        Assert.Equal("%PDF-", System.Text.Encoding.ASCII.GetString(pdf, 0, 5));
        Assert.True(pdf.Length > 10_000);
    }

    [Fact]
    public void A_report_builds_with_no_plan_no_history_and_no_metrics()
    {
        var (engine, _) = OneEngine();

        var pdf = Build(engine, plan: null, history: [], Context(ReportMetrics.None));

        Assert.Equal("%PDF-", System.Text.Encoding.ASCII.GetString(pdf, 0, 5));
    }

    [Fact]
    public void A_one_point_history_is_drawn_not_rejected()
    {
        var (engine, tick) = OneEngine();

        Assert.NotEmpty(Build(engine, tick.Plan.Single(), History(engine, 1)));
    }

    [Fact]
    public async Task The_same_input_gives_the_same_report_even_a_second_later()
    {
        // Deterministic: the clock is injected and nothing random is drawn, so a report can be tested and diffed.
        var (engine, tick) = OneEngine();
        var history = History(engine, 25);

        var first = Build(engine, tick.Plan.Single(), history);
        // PDF dates have one-second resolution: waiting past it makes any read of the system clock show up every run.
        await Task.Delay(1100, Ct);
        var second = Build(engine, tick.Plan.Single(), history);

        Assert.Equal(first, second); // every byte, metadata included
    }

    [Fact]
    public void The_pdf_dates_come_from_the_injected_clock()
    {
        var (engine, tick) = OneEngine();

        var text = System.Text.Encoding.Latin1.GetString(Build(engine, tick.Plan.Single(), History(engine, 5)));

        // Production injects TimeProvider.System, so this is what keeps a real report's dates real.
        Assert.Contains("/CreationDate (D:20261222090000", text);
        Assert.Contains("/ModDate (D:20261222090000", text);
    }

    [Fact]
    public void A_serviced_engine_without_a_plan_still_gets_a_report()
    {
        // The no-replacement fallback (ADR-0021): an engine at the end of its data waits as Serviced and is not in the plan.
        var sim = FleetFixtures.Simulator([FleetFixtures.Slot(FleetFixtures.Trajectory(7, 60), 60)], new CountingPredictor());
        sim.Start(Now);
        var serviced = sim.Tick(Now).Engines[0];

        Assert.Equal(EnginePhase.Serviced, serviced.Phase);
        Assert.NotEmpty(Build(serviced, plan: null, history: []));
    }
}

/// <summary>The line chart drawing and the metrics read from metrics.json (ADR-0023).</summary>
public sealed class ReportPartsTests
{
    [Fact]
    public void The_chart_is_an_svg_with_one_polyline_per_series_and_no_text()
    {
        var svg = LineChartSvg.Render(
            [new ChartSeries([1, 2, 3, 4], "#ff0000"), new ChartSeries([4, 3, 2, 1], "#0000ff", Dashed: true)], 0, 5,
            [new ChartGuide(2.5, "#999999")]);

        Assert.StartsWith("<svg", svg);
        Assert.Equal(2, CountOf(svg, "<polyline"));
        Assert.Contains("stroke-dasharray=\"4 3\"", svg);    // the dashed series
        Assert.Contains("stroke-dasharray=\"2 3\"", svg);    // the guide
        Assert.DoesNotContain("<text", svg);                  // no fonts needed by the renderer
        System.Xml.Linq.XDocument.Parse(svg);                 // well-formed
    }

    [Fact]
    public void Points_are_inside_the_box_even_for_wild_values_and_gaps_are_gaps()
    {
        var svg = LineChartSvg.Render([new ChartSeries([1, 9999, double.NaN, -9999, 2, 3], "#123456")], 0, 10);

        Assert.Equal(2, CountOf(svg, "<polyline")); // split at the NaN: "1, clamped" and "clamped, 2, 3"
        foreach (var point in System.Text.RegularExpressions.Regex.Matches(svg, @"points=""([^""]+)""").Cast<System.Text.RegularExpressions.Match>()
                     .SelectMany(m => m.Groups[1].Value.Split(' ')))
        {
            var y = double.Parse(point.Split(',')[1], System.Globalization.CultureInfo.InvariantCulture);
            Assert.InRange(y, 0, 130);
        }
    }

    [Fact]
    public void A_lone_point_becomes_a_dot_and_an_empty_chart_is_just_the_frame()
    {
        Assert.Contains("<circle", LineChartSvg.Render([new ChartSeries([5], "#123456")], 0, 10));
        var empty = LineChartSvg.Render([], 0, 10);
        Assert.DoesNotContain("<polyline", empty);
        System.Xml.Linq.XDocument.Parse(empty);
    }

    [Fact]
    public void A_degenerate_range_is_refused()
    {
        Assert.Throws<ArgumentException>(() => LineChartSvg.Render([], 5, 5));
        Assert.Throws<ArgumentException>(() => LineChartSvg.Render([], 0, double.PositiveInfinity));
    }

    [Fact]
    public void Metrics_are_read_from_the_shipped_metrics_json_not_retyped()
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(Artifacts.Paths.Directory, "metrics.json")));

        var metrics = ReportMetrics.From(doc.RootElement);

        var selected = doc.RootElement.GetProperty("selected_model").GetString();
        var expected = doc.RootElement.GetProperty("models").GetProperty(selected!).GetProperty("test").GetProperty("rmse").GetDouble();
        Assert.Equal(selected, metrics.Model);
        Assert.Equal(expected, metrics.TestRmse);
        Assert.Equal(100, metrics.TestEngines);
        Assert.NotNull(metrics.CvRmse);
        Assert.Contains(expected.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture), metrics.Describe());
        Assert.Contains("no confidence interval", metrics.Describe());
    }

    [Fact]
    public void Missing_or_incomplete_metrics_say_so_instead_of_inventing_numbers()
    {
        Assert.Contains("not found", ReportMetrics.From(null).Describe());
        using var partial = JsonDocument.Parse("""{"selected_model":"m"}""");
        Assert.Contains("not found", ReportMetrics.From(partial.RootElement).Describe());
    }

    private static int CountOf(string text, string needle) => text.Split(needle).Length - 1;
}
