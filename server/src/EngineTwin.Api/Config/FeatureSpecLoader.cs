using System.Text.Json;
using EngineTwin.Core.Models;

namespace EngineTwin.Api.Config;

/// <summary>
/// Reads ml/artifacts/feature_spec.json into the Core <see cref="FeatureSpec"/> record. This is the only place the
/// spec file is touched; Core gets the object (project rule: Core does no I/O). Called once at startup by Program.cs,
/// and by the tests.
/// </summary>
public static class FeatureSpecLoader
{
    // The JSON uses snake_case keys ("kept_sensors"); the C# records use PascalCase (KeptSensors).
    private static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        ReadCommentHandling = JsonCommentHandling.Skip,
    };

    /// <summary>Loads and parses the spec. Throws <see cref="FileNotFoundException"/> or <see cref="InvalidDataException"/> with the path.</summary>
    public static FeatureSpec Load(string path)
    {
        if (!File.Exists(path))
            throw new FileNotFoundException(
                $"feature_spec.json not found at '{path}'. Run ml/train.py (step 1) and rebuild so the csproj copies it.", path);

        try
        {
            using var stream = File.OpenRead(path);
            return JsonSerializer.Deserialize<FeatureSpec>(stream, Options)
                   ?? throw new InvalidDataException($"feature spec at '{path}' is empty");
        }
        catch (JsonException ex) // e.g. a required key such as "kept_sensors" is missing
        {
            throw new InvalidDataException($"feature spec at '{path}' could not be parsed: {ex.Message}", ex);
        }
    }
}
