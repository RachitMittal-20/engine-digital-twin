namespace EngineTwin.Api.Hosting;

/// <summary>
/// Serves the built web app (web/dist, copied to wwwroot/ by server/packaging/Package.targets) from the same origin as
/// the API, so the package needs one process, one port and no CORS (ADR-0001, ADR-0051). Used by Program.cs.
/// A source checkout has no wwwroot/: there the Vite dev server serves the UI and none of this is active.
/// </summary>
public static class WebUi
{
    /// <summary>The executable's folder when it holds wwwroot/ (the package), otherwise null (keep the default).</summary>
    public static string? PackagedContentRoot(string appDirectory) =>
        Directory.Exists(Path.Combine(appDirectory, "wwwroot")) ? appDirectory : null;

    /// <summary>Is there a built web app to serve?</summary>
    public static bool IsPresent(IWebHostEnvironment environment) =>
        environment.WebRootFileProvider.GetFileInfo("index.html").Exists;

    /// <summary>
    /// Files from wwwroot/, and index.html for every other page address so React Router can handle /engines/7 after a
    /// reload. Unknown /api and /hubs addresses stay 404: a client must not get a web page where it expects JSON.
    /// </summary>
    public static void MapWebUi(this WebApplication app)
    {
        var files = new StaticFileOptions
        {
            // Asset names carry a content hash, index.html does not. Without this a browser could keep showing the
            // index.html of an older release on the same port, pointing at files that no longer exist.
            OnPrepareResponse = context =>
            {
                if (context.File.Name == "index.html")
                    context.Context.Response.Headers.CacheControl = "no-cache";
            },
        };

        app.UseStaticFiles(files);
        app.MapFallback("/api/{**rest}", () => Results.NotFound()).ExcludeFromDescription();
        app.MapFallback("/hubs/{**rest}", () => Results.NotFound()).ExcludeFromDescription();
        app.MapFallbackToFile("index.html", files); // only addresses without a file extension
    }
}
