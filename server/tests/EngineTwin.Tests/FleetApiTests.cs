using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using EngineTwin.Api.Replay;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// REST endpoints of step 4, called over HTTP against the in-memory app replaying the synthetic fleet
/// (<see cref="FleetApiFactory"/>). Deserialises into the real DTO records, so a renamed property fails here.
/// </summary>
public sealed class FleetApiTests(FleetApiFactory factory) : IClassFixture<FleetApiFactory>
{
    private static readonly string[] Statuses = ["Healthy", "Watch", "Critical", "Serviced"];
    private static readonly string[] Components = ["Fan", "Lpc", "Hpc", "Combustor", "Hpt", "Lpt", "Nozzle"];
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Fleet_returns_20_engines_with_the_compact_fields()
    {
        using var client = factory.CreateClient();

        var fleet = await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct);

        Assert.NotNull(fleet);
        Assert.Equal(20, fleet.Engines.Count);
        Assert.Equal(20, fleet.Engines.Select(e => e.Id).Distinct().Count());
        Assert.All(fleet.Engines, e =>
        {
            Assert.Contains(e.Status, Statuses);
            Assert.InRange(e.Health, 0, 100);
            Assert.InRange(e.Rul, 0, 125);
            Assert.True(e.Cycle >= 1 && e.Cycle <= e.TotalCycles);
            Assert.Equal(Components, e.Components.Keys);
            Assert.All(e.Components.Values, v => Assert.InRange(v, 0, 100));
        });
        Assert.Equal(20, fleet.Counts.Healthy + fleet.Counts.Watch + fleet.Counts.Critical + fleet.Counts.Serviced);
    }

    [Fact]
    public async Task Fleet_snapshot_stays_small()
    {
        // ADR-0018 kept the per-tick message to current state only (about 4.5 KB for 20 engines); ADR-0034 added the
        // maintenance plan (about 6 KB more). 20 engines must stay below 16 KB with both.
        using var client = factory.CreateClient();

        var bytes = await client.GetByteArrayAsync("/api/fleet", Ct);

        Assert.InRange(bytes.Length, 1, 16 * 1024);
    }

    [Fact]
    public async Task Fleet_snapshot_carries_the_plan_of_its_own_tick()
    {
        // ADR-0034: the browser takes the plan from the snapshot, so the two must describe the same tick and the same engines.
        using var client = factory.CreateClient();

        var fleet = await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct);

        Assert.NotNull(fleet);
        Assert.Equal(fleet.Tick, fleet.Maintenance.Tick);
        Assert.Equal(fleet.Time, fleet.Maintenance.Time);
        Assert.Equal(30, fleet.Maintenance.SafetyMarginCycles); // ADR-0015
        Assert.NotEmpty(fleet.Maintenance.Items);
        Assert.Equal(Enumerable.Range(1, fleet.Maintenance.Items.Count), fleet.Maintenance.Items.Select(i => i.Rank));
        var running = fleet.Engines.Where(e => e.Status != "Serviced").Select(e => e.Id).ToHashSet();
        Assert.All(fleet.Maintenance.Items, i => Assert.Contains(i.EngineId, running)); // no engine that already left the fleet
    }

    [Fact]
    public async Task Engine_detail_has_components_and_sensor_drift()
    {
        using var client = factory.CreateClient();
        var fleet = await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct);
        var id = FleetApiFactory.LongestLivedId(fleet!);

        var detail = await client.GetFromJsonAsync<EngineDetailDto>($"/api/engines/{id}", Ct);

        Assert.NotNull(detail);
        Assert.Equal(id, detail.Id);
        Assert.Equal(7, detail.Components.Count);
        Assert.All(detail.Components, c => Assert.NotEmpty(c.Sensors));
        Assert.Contains("Indicative", detail.ComponentDisclaimer); // project rule: say that the mapping is indicative
        Assert.Equal(21, detail.Sensors.Count);
    }

    [Fact]
    public async Task Unknown_engine_is_404()
    {
        using var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/engines/9999", Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/engines/9999/history", Ct)).StatusCode);
    }

    [Fact]
    public async Task History_is_columnar_and_honours_sensors_and_last()
    {
        using var client = factory.CreateClient();
        var id = FleetApiFactory.LongestLivedId((await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct))!);

        // Let a few ticks pass so there is more than the opening cycle.
        await Task.Delay(400, Ct);
        var history = await client.GetFromJsonAsync<EngineHistoryDto>($"/api/engines/{id}/history?sensors=s2,s11&last=3", Ct);

        Assert.NotNull(history);
        Assert.InRange(history.Cycles.Count, 1, 3);
        Assert.Equal(history.Cycles.Count, history.Rul.Count);
        Assert.Equal(history.Cycles.Count, history.Health.Count);
        Assert.Equal(["s2", "s11"], history.Sensors.Keys);
        Assert.All(history.Sensors.Values, series => Assert.Equal(history.Cycles.Count, series.Count));
        Assert.Equal(history.Cycles.Order(), history.Cycles); // oldest first
    }

    [Fact]
    public async Task History_without_sensors_returns_only_rul_and_health()
    {
        using var client = factory.CreateClient();
        var id = FleetApiFactory.LongestLivedId((await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct))!);

        var history = await client.GetFromJsonAsync<EngineHistoryDto>($"/api/engines/{id}/history", Ct);

        Assert.NotNull(history);
        Assert.Empty(history.Sensors);
        Assert.NotEmpty(history.Cycles);
    }

    [Theory]
    [InlineData("sensors=s99")]
    [InlineData("sensors=temperature")]
    [InlineData("last=-1")]
    public async Task History_rejects_bad_query_values(string query)
    {
        using var client = factory.CreateClient();

        var response = await client.GetAsync($"/api/engines/1/history?{query}", Ct);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Maintenance_lists_running_engines_ranked_by_priority()
    {
        // The REST endpoint stays after ADR-0034 (the browser reads the snapshot): the CSV export and these tests use it.
        using var client = factory.CreateClient();

        var plan = await client.GetFromJsonAsync<MaintenanceDto>("/api/maintenance", Ct);

        Assert.NotNull(plan);
        Assert.Equal(30, plan.SafetyMarginCycles); // ADR-0015
        Assert.NotEmpty(plan.Items);
        Assert.Equal(Enumerable.Range(1, plan.Items.Count), plan.Items.Select(i => i.Rank));
    }

    [Fact]
    public async Task Model_card_has_metrics_json_and_live_latency()
    {
        using var client = factory.CreateClient();
        await Task.Delay(400, Ct); // a few ticks, so the latency window has samples

        var json = await client.GetStringAsync("/api/model", Ct);
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;

        Assert.Equal("rul_model.onnx", root.GetProperty("model").GetProperty("file").GetString());
        Assert.True(root.GetProperty("metrics").TryGetProperty("test_evaluation", out _)); // metrics.json passed through untouched
        var inference = root.GetProperty("inference");
        Assert.True(inference.GetProperty("samples").GetInt32() > 0);
        var p50 = inference.GetProperty("p50Ms").GetDouble();
        var p95 = inference.GetProperty("p95Ms").GetDouble();
        Assert.True(p50 > 0 && p95 >= p50, $"expected 0 < p50 <= p95, got p50={p50} p95={p95}");
        // Every timed call scores at least one engine, so rows served can never fall below calls made (step 7 model card).
        Assert.True(inference.GetProperty("totalPredictions").GetInt64() >= inference.GetProperty("totalCalls").GetInt64());
        Assert.Equal(70, root.GetProperty("health").GetProperty("healthyMin").GetDouble());
    }

    [Fact]
    public async Task Components_lists_seven_parts_with_names_and_roles_from_the_data_file()
    {
        using var client = factory.CreateClient();

        var info = await client.GetFromJsonAsync<ComponentsDto>("/api/components", Ct);

        Assert.NotNull(info);
        Assert.Equal(Components, info.Components.Select(c => c.Id)); // gas-path order, same ids as the snapshot
        Assert.Contains("Indicative", info.Disclaimer);
        // ADR-0015: only Fan and HPC degrade in FD003, so only they are root-cause candidates.
        Assert.Equal(["Fan", "Hpc"], info.Components.Where(c => c.Role == "RootCauseCandidate").Select(c => c.Id));
        Assert.All(info.Components, c => Assert.Contains(c.Role, new[] { "RootCauseCandidate", "Derived" }));
        Assert.Equal("HPC", info.Components.Single(c => c.Id == "Hpc").Name);
    }

    [Fact]
    public async Task Speed_can_be_changed_within_range_and_rejects_the_rest()
    {
        using var client = factory.CreateClient();

        var ok = await client.PostAsJsonAsync("/api/replay/speed", new SpeedRequest(2.0), Ct);
        var speed = await ok.Content.ReadFromJsonAsync<SpeedDto>(Ct);
        var fleet = await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct);
        var tooFast = await client.PostAsJsonAsync("/api/replay/speed", new SpeedRequest(1000), Ct);
        var zero = await client.PostAsJsonAsync("/api/replay/speed", new SpeedRequest(0), Ct);

        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        Assert.Equal(2.0, speed!.Speed);
        Assert.Equal(20.0, speed.TickIntervalMs); // 40 ms base interval (set by the factory) / 2
        Assert.Equal(2.0, fleet!.Speed);
        Assert.Equal(HttpStatusCode.BadRequest, tooFast.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, zero.StatusCode);
        Assert.Equal(2.0, (await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct))!.Speed); // a rejected request changed nothing
    }

    [Fact]
    public async Task The_fleet_keeps_advancing()
    {
        using var client = factory.CreateClient();
        var first = await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct);

        await Task.Delay(500, Ct);
        var later = await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct);

        Assert.True(later!.Tick > first!.Tick, $"tick {later.Tick} should be after {first.Tick}");
    }

    [Fact]
    public async Task OpenApi_document_lists_the_endpoints_in_development()
    {
        using var client = factory.CreateClient(); // WebApplicationFactory hosts in the Development environment

        var json = await client.GetStringAsync("/openapi/v1.json", Ct);

        foreach (var path in new[] { "/api/fleet", "/api/engines/{id}", "/api/engines/{id}/history", "/api/maintenance", "/api/model", "/api/components", "/api/replay/speed" })
            Assert.Contains($"\"{path}\"", json);
    }

    [Fact]
    public async Task Cors_allows_the_vite_dev_server_only()
    {
        using var client = factory.CreateClient();

        using var allowed = new HttpRequestMessage(HttpMethod.Get, "/api/fleet");
        allowed.Headers.Add("Origin", "http://localhost:5173");
        using var denied = new HttpRequestMessage(HttpMethod.Get, "/api/fleet");
        denied.Headers.Add("Origin", "http://evil.example");

        var okResponse = await client.SendAsync(allowed, Ct);
        var badResponse = await client.SendAsync(denied, Ct);

        Assert.True(okResponse.Headers.TryGetValues("Access-Control-Allow-Origin", out var origins));
        Assert.Equal("http://localhost:5173", Assert.Single(origins));
        Assert.False(badResponse.Headers.Contains("Access-Control-Allow-Origin"));
    }
}
