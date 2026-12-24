using System.Diagnostics;
using Microsoft.AspNetCore.Http;

namespace EngineTwin.Api.Hosting;

/// <summary>
/// What happens once the server is listening in Production (Program.cs): the address is logged and, on Windows, opened
/// in the default browser, because the package is started by double-clicking the exe. Set OpenBrowser=false (setting,
/// environment variable or --OpenBrowser=false) to stop that, as the release smoke test does.
/// </summary>
public static class BrowserLaunch
{
    private const string Fallback = "http://localhost:5080"; // appsettings.Production.json

    /// <summary>
    /// The address to visit, from the addresses Kestrel listens on: http before https, and "localhost" where the
    /// server listens on every interface, since a browser cannot open 0.0.0.0, [::] or *.
    /// </summary>
    public static string BrowseUrl(IEnumerable<string> addresses)
    {
        var all = addresses.ToArray();
        var first = all.FirstOrDefault(a => a.StartsWith("http://", StringComparison.OrdinalIgnoreCase)) ?? all.FirstOrDefault();
        if (first is null)
            return Fallback;

        var address = BindingAddress.Parse(first);
        var host = address.Host is "0.0.0.0" or "[::]" or "*" or "+" ? "localhost" : address.Host;
        return $"{address.Scheme}://{host}:{address.Port}{address.PathBase}";
    }

    /// <summary>Open a browser only where there is a page to show and someone expects a window.</summary>
    public static bool ShouldOpen(bool isWindows, bool hasWebUi, bool enabled) => isWindows && hasWebUi && enabled;

    /// <summary>Called by Program.cs on ApplicationStarted. A browser that will not open is a warning, not a crash.</summary>
    public static void OnStarted(WebApplication app, bool hasWebUi)
    {
        var url = BrowseUrl(app.Urls);
        app.Logger.LogInformation("Engine Digital Twin is running at {Url} (Ctrl+C or close this window to stop)", url);

        if (!ShouldOpen(OperatingSystem.IsWindows(), hasWebUi, app.Configuration.GetValue("OpenBrowser", true)))
            return;

        try
        {
            using var browser = Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); // the user's default
        }
        catch (Exception ex)
        {
            app.Logger.LogWarning(ex, "Could not open a browser; open {Url} yourself", url);
        }
    }
}
