using System.Net;
using EngineTwin.Api.Hosting;
using EngineTwin.Api.Replay;
using EngineTwin.Tests.Support;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace EngineTwin.Tests;

/// <summary>
/// What the published package relies on (ADR-0051): the API serves the built web app from its web root, finds the data
/// beside the executable, and knows which address to open. The web app here is a two-file stand-in.
/// </summary>
public sealed class PackagingTests : IClassFixture<FleetApiFactory>, IDisposable
{
    private const string Index = "<!doctype html><title>stand-in</title><div id=\"root\"></div>";

    private readonly string _folder = Path.Combine(Path.GetTempPath(), "engine-twin-ui-" + Guid.NewGuid().ToString("N"));
    private readonly WebApplicationFactory<Program> _app;

    public PackagingTests(FleetApiFactory factory)
    {
        var webRoot = Path.Combine(_folder, "wwwroot");
        Directory.CreateDirectory(Path.Combine(webRoot, "assets"));
        File.WriteAllText(Path.Combine(webRoot, "index.html"), Index);
        File.WriteAllText(Path.Combine(webRoot, "assets", "app-1234.js"), "console.log('app')");
        _app = factory.WithWebHostBuilder(builder => builder.UseWebRoot(webRoot));
    }

    public void Dispose()
    {
        _app.Dispose();
        Directory.Delete(_folder, recursive: true);
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/index.html")]
    [InlineData("/twin")]
    [InlineData("/engines/40")]
    [InlineData("/maintenance?from=bookmark")]
    public async Task Page_addresses_get_the_web_app_and_are_not_cached_blindly(string path)
    {
        var response = await _app.CreateClient().GetAsync(path, TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(Index, await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal("no-cache", response.Headers.CacheControl?.ToString());
    }

    [Fact]
    public async Task Built_files_are_served_as_themselves()
    {
        var response = await _app.CreateClient().GetAsync("/assets/app-1234.js", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/javascript", response.Content.Headers.ContentType?.MediaType);
    }

    [Theory]
    [InlineData("/api/nothing-here")]
    [InlineData("/api/engines/999999")]
    [InlineData("/hubs/nothing-here")]
    [InlineData("/assets/missing.js")]
    public async Task Missing_api_hub_and_file_addresses_stay_404(string path)
    {
        var response = await _app.CreateClient().GetAsync(path, TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Theory]
    [InlineData("/api/fleet")]
    [InlineData("/api/ping")]
    [InlineData("/health")]
    public async Task The_api_still_answers(string path)
    {
        var response = await _app.CreateClient().GetAsync(path, TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/json", response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public void Data_beside_the_executable_is_found_before_the_repository()
    {
        Directory.CreateDirectory(Path.Combine(_folder, "cmapss"));

        Assert.Equal(Path.Combine(_folder, "cmapss"), FleetReplayService.ResolveDataDirectory(null, _folder));
    }

    [Fact]
    public void A_folder_with_wwwroot_is_the_content_root_and_one_without_is_not()
    {
        Assert.Equal(_folder, WebUi.PackagedContentRoot(_folder));
        Assert.Null(WebUi.PackagedContentRoot(Path.Combine(_folder, "wwwroot", "assets")));
    }

    [Theory]
    [InlineData("http://localhost:5080", "http://localhost:5080")]
    [InlineData("http://[::]:5080", "http://localhost:5080")]
    [InlineData("http://0.0.0.0:6000", "http://localhost:6000")]
    [InlineData("http://*:8080", "http://localhost:8080")]
    [InlineData("https://localhost:5443;http://127.0.0.1:5081", "http://127.0.0.1:5081")]
    [InlineData("", "http://localhost:5080")]
    public void The_address_to_open_is_one_a_browser_accepts(string listening, string expected) =>
        Assert.Equal(expected, BrowserLaunch.BrowseUrl(listening.Split(';', StringSplitOptions.RemoveEmptyEntries)));

    [Theory]
    [InlineData(true, true, true, true)]
    [InlineData(false, true, true, false)]  // macOS and Linux
    [InlineData(true, false, true, false)]  // no web app to show
    [InlineData(true, true, false, false)]  // OpenBrowser=false
    public void The_browser_opens_only_on_windows_with_a_page_and_no_opt_out(bool windows, bool webUi, bool enabled, bool expected) =>
        Assert.Equal(expected, BrowserLaunch.ShouldOpen(windows, webUi, enabled));
}
