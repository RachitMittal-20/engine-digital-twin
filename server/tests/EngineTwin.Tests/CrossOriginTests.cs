using System.Net;
using EngineTwin.Api.Hosting;
using EngineTwin.Tests.Support;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace EngineTwin.Tests;

/// <summary>
/// CORS for a web app on another host (ADR-0055), in Production as on Render: the configured origins may call REST and
/// SignalR with credentials, any other origin may not, and without configuration nothing changes (ADR-0020).
/// The Development default is covered by FleetApiTests.Cors_allows_the_vite_dev_server_only.
/// </summary>
public sealed class CrossOriginTests(FleetApiFactory factory) : IClassFixture<FleetApiFactory>
{
    private const string Allowed = "https://engine-twin.example";
    private const string AlsoAllowed = "https://preview.example";
    private const string AllowOrigin = "Access-Control-Allow-Origin";

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // The API as deployed: Production, with the given origins set the way Cors__AllowedOrigins__0, __1 set them.
    private WebApplicationFactory<Program> Production(params string[] origins) => factory.WithWebHostBuilder(builder =>
    {
        builder.UseEnvironment("Production");
        for (var i = 0; i < origins.Length; i++)
            builder.UseSetting($"{CrossOrigin.AllowedKey}:{i}", origins[i]);
    });

    private static HttpRequestMessage From(string origin, HttpMethod method, string path)
    {
        var request = new HttpRequestMessage(method, path);
        request.Headers.Add("Origin", origin);
        return request;
    }

    [Theory]
    [InlineData(Allowed, "/api/fleet")]
    [InlineData(AlsoAllowed, "/api/fleet")]
    [InlineData(Allowed, "/api/ping")] // polled by the web app's waking screen
    [InlineData(Allowed, "/health")]
    public async Task An_allowed_origin_gets_the_cors_headers(string origin, string path)
    {
        await using var app = Production(Allowed, AlsoAllowed + "/"); // as pasted from an address bar
        using var client = app.CreateClient();

        using var request = From(origin, HttpMethod.Get, path);
        using var response = await client.SendAsync(request, Ct);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(origin, Assert.Single(response.Headers.GetValues(AllowOrigin)));
        Assert.Equal("true", Assert.Single(response.Headers.GetValues("Access-Control-Allow-Credentials")));
    }

    [Fact]
    public async Task Another_origin_gets_none()
    {
        await using var app = Production(Allowed);
        using var client = app.CreateClient();

        foreach (var origin in new[] { "https://evil.example", "http://engine-twin.example", "http://localhost:5173" })
        {
            using var request = From(origin, HttpMethod.Get, "/api/fleet");
            using var response = await client.SendAsync(request, Ct);
            Assert.False(response.Headers.Contains(AllowOrigin), origin);
        }
    }

    [Theory]
    [InlineData(Allowed, true)]
    [InlineData("https://evil.example", false)]
    public async Task The_signalr_negotiate_preflight_passes_for_an_allowed_origin_only(string origin, bool passes)
    {
        await using var app = Production(Allowed);
        using var client = app.CreateClient();

        // What a browser asks before the SignalR client's POST, which carries these two headers.
        using var preflight = From(origin, HttpMethod.Options, "/hubs/fleet/negotiate?negotiateVersion=1");
        preflight.Headers.Add("Access-Control-Request-Method", "POST");
        preflight.Headers.Add("Access-Control-Request-Headers", "x-requested-with,x-signalr-user-agent");
        using var response = await client.SendAsync(preflight, Ct);

        Assert.Equal(passes, response.Headers.Contains(AllowOrigin));
        if (!passes)
            return;
        Assert.Equal("true", Assert.Single(response.Headers.GetValues("Access-Control-Allow-Credentials")));
        Assert.Contains("x-signalr-user-agent", string.Join(',', response.Headers.GetValues("Access-Control-Allow-Headers")));
    }

    [Fact]
    public async Task Without_configuration_production_has_no_cors()
    {
        await using var app = Production();
        using var client = app.CreateClient();

        using var request = From("http://localhost:5173", HttpMethod.Get, "/api/fleet");
        using var response = await client.SendAsync(request, Ct);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.False(response.Headers.Contains(AllowOrigin));
    }

    [Theory]
    [InlineData(null, true, "http://localhost:5173 http://127.0.0.1:5173")] // Development default, unchanged
    [InlineData(null, false, "")]                                           // Production default, unchanged
    [InlineData("", false, "")]                                             // a variable left empty is not an origin
    [InlineData(" https://a.example/ ", false, "https://a.example")]
    [InlineData("https://a.example", true, "https://a.example")]            // configured origins replace the dev ones
    public void Origins_come_from_configuration_first(string? configured, bool isDevelopment, string expected)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(configured is null ? [] : new Dictionary<string, string?> { [$"{CrossOrigin.AllowedKey}:0"] = configured })
            .Build();

        Assert.Equal(expected, string.Join(' ', CrossOrigin.Origins(configuration, isDevelopment)));
    }
}
