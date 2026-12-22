using System.Text.Json;

namespace EngineTwin.Api.Config;

/// <summary>
/// The parsed content of ml/artifacts/metrics.json, kept as raw JSON so GET /api/model can serve it untouched
/// (project honesty rule: every metric is quoted from the file that code wrote, never retyped).
/// <see cref="Content"/> is null when the file is missing.
/// </summary>
public sealed record MetricsDocument(JsonElement? Content)
{
    /// <summary>
    /// Reads metrics.json from the artifacts folder (the csproj links it there). A missing file is NOT fatal: the model
    /// card just has no metrics, which is honest. A file that exists but is not valid JSON IS fatal.
    /// </summary>
    public static MetricsDocument Load(ArtifactPaths paths, ILogger? log = null)
    {
        var path = Path.Combine(paths.Directory, "metrics.json");
        if (!File.Exists(path))
        {
            log?.LogWarning("metrics.json not found at {Path}; GET /api/model will report no training metrics", path);
            return new MetricsDocument((JsonElement?)null);
        }

        try
        {
            using var stream = File.OpenRead(path);
            using var doc = JsonDocument.Parse(stream);
            return new MetricsDocument(doc.RootElement.Clone()); // Clone: the document is disposed here
        }
        catch (JsonException ex)
        {
            throw new InvalidDataException($"metrics.json at '{path}' could not be parsed: {ex.Message}", ex);
        }
    }
}
