using System.Text.Json;
using System.Text.Json.Serialization;
using EngineTwin.Core.Health;
using EngineTwin.Core.Troubleshooting;

namespace EngineTwin.Api.Config;

/// <summary>
/// Reads Data/troubleshooting.json (the illustrative decision trees, ADR-0022) and hands it to
/// <see cref="TroubleshootingEngine.Create"/> for validation against the component map. The only place the file is read;
/// Core receives the parsed object. Called once at startup by Program.cs, and by the tests.
/// </summary>
public static class TroubleshootingLoader
{
    /// <summary>Configuration key for an override path (absolute, or relative to the executable).</summary>
    public const string ConfigKey = "Troubleshooting:Path";

    /// <summary>Default location in the build output; the csproj copies Data/troubleshooting.json there.</summary>
    public const string DefaultRelativePath = "Data/troubleshooting.json";

    // camelCase keys; enums (components, rule kinds, urgency) are written as their names.
    private static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        ReadCommentHandling = JsonCommentHandling.Skip,
        Converters = { new JsonStringEnumConverter(allowIntegerValues: false) },
    };

    /// <summary>Resolves the path like <see cref="ComponentMapLoader.ResolvePath"/>: relative paths start at the executable.</summary>
    public static string ResolvePath(string? configured)
    {
        var path = string.IsNullOrWhiteSpace(configured) ? DefaultRelativePath : configured;
        return Path.GetFullPath(Path.IsPathRooted(path) ? path : Path.Combine(AppContext.BaseDirectory, path));
    }

    /// <summary>Parses the file without validating it. Throws FileNotFoundException or InvalidDataException naming the path.</summary>
    public static TroubleshootingDefinition LoadDefinition(string path)
    {
        if (!File.Exists(path))
            throw new FileNotFoundException($"troubleshooting.json not found at '{path}'", path);
        try
        {
            using var stream = File.OpenRead(path);
            return JsonSerializer.Deserialize<TroubleshootingDefinition>(stream, Options)
                   ?? throw new InvalidDataException($"troubleshooting file at '{path}' is empty");
        }
        catch (JsonException ex) // missing required key, unknown enum name, wrong type
        {
            throw new InvalidDataException($"troubleshooting file at '{path}' could not be parsed: {ex.Message}", ex);
        }
    }

    /// <summary>Parses and validates the file against <paramref name="map"/>. Validation errors name the path.</summary>
    public static TroubleshootingEngine Load(string path, ComponentMap map)
    {
        ArgumentNullException.ThrowIfNull(map);
        var definition = LoadDefinition(path);
        try
        {
            return TroubleshootingEngine.Create(definition, map);
        }
        catch (ArgumentException ex)
        {
            throw new InvalidDataException($"troubleshooting file at '{path}' is invalid: {ex.Message}", ex);
        }
    }
}
