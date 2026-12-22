using System.Text.Json;
using System.Text.Json.Serialization;
using EngineTwin.Core.Health;
using EngineTwin.Core.Models;

namespace EngineTwin.Api.Config;

/// <summary>
/// Reads Data/components.json (the indicative component-to-sensor map, ADR-0011) and hands it to
/// <see cref="ComponentMap.Create"/> for validation against the feature spec. This is the only place the file is
/// read; Core receives the parsed object. Called once at startup by Program.cs, and by the tests.
/// </summary>
public static class ComponentMapLoader
{
    /// <summary>Configuration key for an override path (absolute, or relative to the executable).</summary>
    public const string ConfigKey = "Components:Path";

    /// <summary>Default location in the build output; the csproj copies Data/components.json there.</summary>
    public const string DefaultRelativePath = "Data/components.json";

    // camelCase keys ("disclaimer", "rationale"); component ids are enum names ("Hpc"), read as strings.
    private static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        ReadCommentHandling = JsonCommentHandling.Skip,
        Converters = { new JsonStringEnumConverter<EngineComponent>(allowIntegerValues: false) },
    };

    /// <summary>
    /// Resolves the file path from an optional configured value. Relative paths are taken from
    /// AppContext.BaseDirectory, as ArtifactPaths does, so `dotnet run`, the published exe and tests agree.
    /// </summary>
    public static string ResolvePath(string? configured)
    {
        var path = string.IsNullOrWhiteSpace(configured) ? DefaultRelativePath : configured;
        return Path.GetFullPath(Path.IsPathRooted(path) ? path : Path.Combine(AppContext.BaseDirectory, path));
    }

    /// <summary>Parses the file without validating it. Throws FileNotFoundException or InvalidDataException naming the path.</summary>
    public static ComponentMapDefinition LoadDefinition(string path)
    {
        if (!File.Exists(path))
            throw new FileNotFoundException($"components.json not found at '{path}'", path);
        try
        {
            using var stream = File.OpenRead(path);
            return JsonSerializer.Deserialize<ComponentMapDefinition>(stream, Options)
                   ?? throw new InvalidDataException($"component map at '{path}' is empty");
        }
        catch (JsonException ex) // missing required key, unknown component id, wrong type
        {
            throw new InvalidDataException($"component map at '{path}' could not be parsed: {ex.Message}", ex);
        }
    }

    /// <summary>Parses and validates the file against <paramref name="spec"/>'s kept sensors. Validation errors name the path.</summary>
    public static ComponentMap Load(string path, FeatureSpec spec)
    {
        ArgumentNullException.ThrowIfNull(spec);
        var definition = LoadDefinition(path);
        try
        {
            return ComponentMap.Create(definition, spec.KeptSensors);
        }
        catch (ArgumentException ex)
        {
            throw new InvalidDataException($"component map at '{path}' is invalid: {ex.Message}", ex);
        }
    }
}
