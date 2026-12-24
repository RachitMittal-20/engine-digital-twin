namespace EngineTwin.Api.Hosting;

/// <summary>
/// Which other origins may call the API from a browser (ADR-0055). Used by Program.cs to decide whether a CORS policy
/// exists at all: none is needed when the API serves the web app itself (ADR-0051).
/// </summary>
public static class CrossOrigin
{
    /// <summary>Origins of the deployed web app. As environment variables: Cors__AllowedOrigins__0, __1 and so on.</summary>
    public const string AllowedKey = "Cors:AllowedOrigins";

    /// <summary>Origins of the Vite dev server, read in Development only (ADR-0020).</summary>
    public const string DevKey = "Cors:DevOrigins";

    /// <summary>
    /// The configured origins in any environment; without them the Vite dev server in Development; otherwise none, and
    /// browsers block cross-origin calls. Blank entries are skipped and a trailing slash is removed, because a browser
    /// never sends one and an address copied from its address bar has one.
    /// </summary>
    public static string[] Origins(IConfiguration configuration, bool isDevelopment)
    {
        var allowed = (configuration.GetSection(AllowedKey).Get<string[]>() ?? [])
            .Where(origin => !string.IsNullOrWhiteSpace(origin))
            .Select(origin => origin.Trim().TrimEnd('/'))
            .ToArray();
        if (allowed.Length > 0)
            return allowed;

        return isDevelopment
            ? configuration.GetSection(DevKey).Get<string[]>() ?? ["http://localhost:5173", "http://127.0.0.1:5173"]
            : [];
    }
}
