using System.Net;
using System.Net.Http.Json;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// Hosts the real Api in memory and calls GET /health and GET /api/ping. Passing proves the DI wiring in Program.cs, that the artifacts
/// and Data/components.json were copied into the build output, that the ONNX model loads at startup, and that the
/// component map validates against the feature spec (step 3, ADR-0011). Since step 4 the host also starts the replay
/// service, so it needs a data folder: <see cref="FleetApiFactory"/> supplies a synthetic one.
/// </summary>
public sealed class HealthEndpointTests(FleetApiFactory factory) : IClassFixture<FleetApiFactory>
{
    private sealed record HealthResponse(string Status, string Model, string ModelType, int FeatureCount, int Window, double RulCap, int Components);

    [Fact]
    public async Task Health_returns_ok_with_model_summary()
    {
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/health", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<HealthResponse>(TestContext.Current.CancellationToken);
        Assert.NotNull(body);
        Assert.Equal("ok", body.Status);
        Assert.Equal("rul_model.onnx", body.Model);
        Assert.Equal(64, body.FeatureCount);
        Assert.Equal(30, body.Window);
        Assert.Equal(125.0, body.RulCap);
        Assert.Equal(7, body.Components); // Fan, LPC, HPC, Combustor, HPT, LPT, Nozzle/Bypass
    }

    // What the web app's waking screen asks (ADR-0055). It reads `status`, so the body matters, not only the 200.
    [Fact]
    public async Task Ping_returns_ok_and_nothing_else()
    {
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/api/ping", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("""{"status":"ok"}""", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
    }
}
