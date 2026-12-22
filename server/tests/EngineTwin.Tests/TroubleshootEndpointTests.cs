using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using EngineTwin.Api.Troubleshooting;
using EngineTwin.Core.Health;
using EngineTwin.Core.Troubleshooting;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// GET /api/troubleshoot/{engineId}/{component} and POST /api/troubleshoot/{sessionId}/answer (ADR-0022) over HTTP,
/// against the in-memory app. Two hosts: the shipped trees on the synthetic fleet, and a host whose trees have no auto
/// rules at all, so every session is guaranteed to wait for the technician.
/// </summary>
public sealed class TroubleshootEndpointTests(FleetApiFactory factory) : IClassFixture<FleetApiFactory>, IDisposable
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;
    private readonly List<string> _tempFiles = [];

    public void Dispose()
    {
        foreach (var file in _tempFiles.Where(File.Exists))
            File.Delete(file);
    }

    // ---- Shipped trees --------------------------------------------------------------------------------------------------

    [Theory]
    [InlineData("Fan")]
    [InlineData("lpc")]
    [InlineData("HPC")]
    [InlineData("Combustor")]
    [InlineData("hpt")]
    [InlineData("Lpt")]
    [InlineData("nozzle")]
    public async Task Starting_a_session_works_for_every_component_and_the_session_is_coherent(string component)
    {
        using var client = factory.CreateClient();
        var id = await EngineId(client);

        var response = await client.GetAsync($"/api/troubleshoot/{id}/{component}", Ct);
        var session = await response.Content.ReadFromJsonAsync<TroubleshootSessionDto>(Ct);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.NotNull(session);
        Assert.Equal(32, session.SessionId.Length);
        Assert.Equal(id, session.EngineId);
        Assert.Equal(component, session.Component, ignoreCase: true);
        Assert.InRange(session.AsOfCycle, 1, 400);
        Assert.Contains("Illustrative", session.Disclaimer);
        Assert.Contains("OEM", session.Disclaimer);
        // Exactly one of: a pending step, or an outcome.
        Assert.True((session.Pending is null) != (session.Outcome is null));
        Assert.Equal(session.Pending is null ? "Complete" : "InProgress", session.Status);
        Assert.Equal(session.Steps.Count(s => s.Source == "Data"), session.AutoAnswered);
        Assert.All(session.Steps.Where(s => s.Source == "Data"), s => Assert.False(string.IsNullOrWhiteSpace(s.Evidence)));
    }

    [Fact]
    public async Task An_unknown_engine_is_404_and_an_unknown_component_is_400()
    {
        using var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/troubleshoot/9999/Hpc", Ct)).StatusCode);
        var bad = await client.GetAsync($"/api/troubleshoot/{await EngineId(client)}/Wing", Ct);
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.Contains("Hpc", await bad.Content.ReadAsStringAsync(Ct)); // lists the valid names
        // Enum.TryParse would accept "3" as Hpc; the endpoint refuses numbers.
        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync($"/api/troubleshoot/{await EngineId(client)}/3", Ct)).StatusCode);
    }

    [Fact]
    public async Task Answering_an_unknown_session_is_404_and_a_bad_answer_is_400()
    {
        using var client = factory.CreateClient();

        var unknown = await client.PostAsJsonAsync("/api/troubleshoot/does-not-exist/answer", new AnswerRequest("yes", null), Ct);
        var bad = await client.PostAsJsonAsync("/api/troubleshoot/does-not-exist/answer", new AnswerRequest("maybe", null), Ct);
        var missing = await client.PostAsJsonAsync("/api/troubleshoot/does-not-exist/answer", new AnswerRequest(null, null), Ct);

        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
    }

    [Fact]
    public async Task Each_get_starts_a_new_independent_session()
    {
        using var client = factory.CreateClient();
        var id = await EngineId(client);

        var a = await client.GetFromJsonAsync<TroubleshootSessionDto>($"/api/troubleshoot/{id}/Hpc", Ct);
        var b = await client.GetFromJsonAsync<TroubleshootSessionDto>($"/api/troubleshoot/{id}/Hpc", Ct);

        Assert.NotEqual(a!.SessionId, b!.SessionId);
    }

    // ---- Trees without auto rules: a session always waits for the technician -------------------------------------------

    // m1 (manual) --yes--> m2 (manual) --yes--> service | --no--> inspect ;  m1 --no--> monitor. Same tree for all seven components.
    private HttpClient ManualOnlyClient()
    {
        var tree = (EngineComponent c) => new TreeDefinition
        {
            Component = c, Title = $"{c}: manual walk", Start = "m1",
            Nodes =
            [
                new NodeDefinition { Id = "m1", Check = "First look?", Why = "why 1", Expected = "exp 1", Yes = "m2", No = "monitor" },
                new NodeDefinition { Id = "m2", Check = "Second look?", Why = "why 2", Expected = "exp 2", Yes = "service", No = "inspect" },
                new NodeDefinition { Id = "service", Action = "Repair it.", Urgency = TroubleshootingUrgency.Service },
                new NodeDefinition { Id = "inspect", Action = "Inspect it.", Urgency = TroubleshootingUrgency.Inspect },
                new NodeDefinition { Id = "monitor", Action = "Watch it.", Urgency = TroubleshootingUrgency.Monitor },
            ],
        };
        var definition = new TroubleshootingDefinition
        {
            Disclaimer = "Illustrative test trees, not an OEM procedure.",
            Trees = Enum.GetValues<EngineComponent>().Select(tree).ToArray(),
        };
        var options = new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
            Converters = { new JsonStringEnumConverter() },
        };
        var path = Path.Combine(Path.GetTempPath(), $"troubleshooting-test-{Guid.NewGuid():N}.json");
        File.WriteAllText(path, JsonSerializer.Serialize(definition, options));
        _tempFiles.Add(path);

        return factory.WithWebHostBuilder(b => b.UseSetting("Troubleshooting:Path", path)).CreateClient();
    }

    [Fact]
    public async Task A_manual_session_waits_for_the_technician_and_walks_to_the_outcome()
    {
        using var client = ManualOnlyClient();
        var id = await EngineId(client);

        var start = await client.GetFromJsonAsync<TroubleshootSessionDto>($"/api/troubleshoot/{id}/Hpc", Ct);
        Assert.Equal("InProgress", start!.Status);
        Assert.Equal(0, start.AutoAnswered);
        Assert.Empty(start.Steps);
        Assert.Equal(("m1", "First look?", "why 1", "exp 1"), (start.Pending!.NodeId, start.Pending.Check, start.Pending.Why, start.Pending.Expected));

        var second = await Answer(client, start.SessionId, "yes", "m1");
        Assert.Equal("InProgress", second.Status);
        Assert.Equal("m2", second.Pending!.NodeId);
        var step = Assert.Single(second.Steps);
        Assert.Equal(("m1", "yes", "Technician"), (step.NodeId, step.Answer, step.Source));
        Assert.Null(step.Evidence);

        var done = await Answer(client, start.SessionId, "YES", null); // case-insensitive, node id optional
        Assert.Equal("Complete", done.Status);
        Assert.Null(done.Pending);
        Assert.Equal(("service", "Repair it.", "Service"), (done.Outcome!.NodeId, done.Outcome.Action, done.Outcome.Urgency));
        Assert.Equal(["yes", "yes"], done.Steps.Select(s => s.Answer));
    }

    [Fact]
    public async Task The_no_branch_leads_somewhere_else()
    {
        using var client = ManualOnlyClient();
        var start = await client.GetFromJsonAsync<TroubleshootSessionDto>($"/api/troubleshoot/{await EngineId(client)}/Fan", Ct);

        var done = await Answer(client, start!.SessionId, "no", null);

        Assert.Equal("monitor", done.Outcome!.NodeId);
        Assert.Equal("Monitor", done.Outcome.Urgency);
    }

    [Fact]
    public async Task A_stale_step_or_an_answer_after_the_end_is_409_and_changes_nothing()
    {
        using var client = ManualOnlyClient();
        var start = await client.GetFromJsonAsync<TroubleshootSessionDto>($"/api/troubleshoot/{await EngineId(client)}/Lpt", Ct);

        var stale = await client.PostAsJsonAsync($"/api/troubleshoot/{start!.SessionId}/answer", new AnswerRequest("yes", "m2"), Ct);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        Assert.Contains("m1", await stale.Content.ReadAsStringAsync(Ct)); // names the pending step

        await Answer(client, start.SessionId, "no", "m1"); // finishes the session
        var late = await client.PostAsJsonAsync($"/api/troubleshoot/{start.SessionId}/answer", new AnswerRequest("yes", null), Ct);
        Assert.Equal(HttpStatusCode.Conflict, late.StatusCode);
    }

    // ---- Helpers ------------------------------------------------------------------------------------------------------

    private static async Task<int> EngineId(HttpClient client) =>
        FleetApiFactory.LongestLivedId((await client.GetFromJsonAsync<EngineTwin.Api.Replay.FleetSnapshotDto>("/api/fleet", Ct))!);

    private static async Task<TroubleshootSessionDto> Answer(HttpClient client, string sessionId, string answer, string? nodeId)
    {
        var response = await client.PostAsJsonAsync($"/api/troubleshoot/{sessionId}/answer", new AnswerRequest(answer, nodeId), Ct);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<TroubleshootSessionDto>(Ct))!;
    }
}

/// <summary>The in-memory session store (ADR-0022): lifetime, size cap, and atomic updates.</summary>
public sealed class TroubleshootingSessionStoreTests
{
    // A clock the test moves by hand.
    private sealed class ManualTime(DateTimeOffset start) : TimeProvider
    {
        private DateTimeOffset _now = start;
        public override DateTimeOffset GetUtcNow() => _now;
        public void Advance(TimeSpan by) => _now += by;
    }

    private static TroubleshootingSession Session() => new()
    {
        Component = EngineComponent.Hpc, Title = "t", Steps = [],
        Facts = new TroubleshootingFacts
        {
            Cycle = 1, Rul = 100, SensorZ = new Dictionary<string, double>(), Symbols = new Dictionary<string, string>(),
            AnomalySensors = new HashSet<string>(), ComponentStatus = new Dictionary<EngineComponent, HealthStatus>(),
        },
        Pending = new PendingStep("n1", "c", "w", "e"),
    };

    [Fact]
    public void Sessions_get_distinct_ids_and_can_be_read_back()
    {
        var store = new TroubleshootingSessionStore(new ManualTime(DateTimeOffset.UnixEpoch));

        var a = store.Add(1, Session());
        var b = store.Add(2, Session());

        Assert.NotEqual(a.Id, b.Id);
        Assert.Equal(2, store.Get(b.Id)!.EngineId);
        Assert.Null(store.Get("nope"));
    }

    [Fact]
    public void A_session_expires_after_its_lifetime_but_activity_keeps_it_alive()
    {
        var clock = new ManualTime(DateTimeOffset.UnixEpoch);
        var store = new TroubleshootingSessionStore(clock);
        var idle = store.Add(1, Session());
        var active = store.Add(1, Session());

        clock.Advance(TroubleshootingSessionStore.Lifetime - TimeSpan.FromMinutes(1));
        store.Update(active.Id, s => s); // touched just before it would expire
        clock.Advance(TimeSpan.FromMinutes(2));

        Assert.Null(store.Get(idle.Id));
        Assert.NotNull(store.Get(active.Id));
        Assert.Null(store.Update(idle.Id, s => s)); // an expired session cannot be answered either
    }

    [Fact]
    public void The_store_never_holds_more_than_the_cap_and_drops_the_oldest_first()
    {
        var clock = new ManualTime(DateTimeOffset.UnixEpoch);
        var store = new TroubleshootingSessionStore(clock);
        var first = store.Add(1, Session());
        for (var i = 0; i < TroubleshootingSessionStore.MaxSessions + 20; i++)
        {
            clock.Advance(TimeSpan.FromMilliseconds(1));
            store.Add(1, Session());
        }

        Assert.True(store.Count <= TroubleshootingSessionStore.MaxSessions);
        Assert.Null(store.Get(first.Id));
    }

    [Fact]
    public void A_failing_update_leaves_the_stored_session_as_it_was()
    {
        var store = new TroubleshootingSessionStore(new ManualTime(DateTimeOffset.UnixEpoch));
        var stored = store.Add(1, Session());

        Assert.Throws<InvalidOperationException>(() => store.Update(stored.Id, _ => throw new InvalidOperationException("stale")));

        Assert.Same(stored.Session, store.Get(stored.Id)!.Session);
    }
}
