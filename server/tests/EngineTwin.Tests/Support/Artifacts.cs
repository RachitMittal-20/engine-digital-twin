using System.Text.Json;
using EngineTwin.Api.Config;
using EngineTwin.Core.Models;

namespace EngineTwin.Tests.Support;

/// <summary>
/// Loads the step 1 artifacts once per test run: the feature spec (through the same Api loader the app uses)
/// and ml/artifacts/parity_samples.json (the parity contract written by ml/export_parity.py).
/// Files come from the test output's artifacts/ folder, populated by the csproj links.
/// </summary>
public static class Artifacts
{
    // Declared first: the static initialisers below read it.
    private static readonly ArtifactPaths ArtifactFolder = ArtifactPaths.Resolve(null);
    private static readonly Lazy<FeatureSpec> LazySpec = new(() => FeatureSpecLoader.Load(ArtifactFolder.SpecPath));
    private static readonly Lazy<ParityFile> LazyParity = new(LoadParity);

    /// <summary>The artifacts folder beside the test assembly.</summary>
    public static ArtifactPaths Paths => ArtifactFolder;

    /// <summary>The real feature_spec.json.</summary>
    public static FeatureSpec Spec => LazySpec.Value;

    /// <summary>Path of the real rul_model.onnx.</summary>
    public static string ModelPath => Paths.ModelPath(Spec.Model.File);

    /// <summary>The 50 parity samples.</summary>
    public static ParityFile Parity => LazyParity.Value;

    /// <summary>
    /// The repo's data/raw folder if it exists (it is git-ignored, so absent in CI), found by walking up from the
    /// test assembly folder. Used by the real-data loader test, which skips when this is null.
    /// </summary>
    public static string? RawDataDirectory()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var candidate = Path.Combine(dir.FullName, "data", "raw");
            if (Directory.Exists(candidate) && Directory.Exists(Path.Combine(dir.FullName, "ml")))
                return candidate;
        }
        return null;
    }

    private static ParityFile LoadParity()
    {
        var path = Path.Combine(Paths.Directory, "parity_samples.json");
        using var stream = File.OpenRead(path);
        return JsonSerializer.Deserialize<ParityFile>(stream, new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower })
               ?? throw new InvalidDataException($"{path} is empty");
    }
}

/// <summary>Top level of parity_samples.json.</summary>
public sealed record ParityFile(double Tolerance, IReadOnlyList<string> FeatureNames, IReadOnlyList<ParitySample> Samples)
{
    /// <summary>Finds a sample by engine id (the 50 samples come from 50 distinct engines).</summary>
    public ParitySample ByUnit(int unit) => Samples.Single(s => s.Unit == unit);
}

/// <summary>One parity sample: an engine's raw history up to `cycle`, and what Python computed from it.</summary>
public sealed record ParitySample(
    int Unit,
    int Cycle,
    int HistoryLength,
    ParityHistory History,
    IReadOnlyList<double> Features,
    double ExpectedPrediction,
    double ExpectedPredictionClamped)
{
    /// <summary>Rebuilds the history as Core records, exactly as CmapssLoader would have produced them.</summary>
    public EngineHistory ToEngineHistory() =>
        EngineHistory.Create(Unit, History.Cycles.Select((cycle, i) =>
            new SensorReading(Unit, cycle, History.Settings[i], History.Sensors[i])));

    /// <summary>The Python feature vector as a Core record, for predictor-only parity.</summary>
    public FeatureVector ToPythonFeatureVector() => new(Unit, Cycle, Features);
}

/// <summary>"history" block: row i is cycle Cycles[i]; settings and sensors in raw column order.</summary>
public sealed record ParityHistory(
    IReadOnlyList<int> Cycles,
    IReadOnlyList<IReadOnlyList<double>> Settings,
    IReadOnlyList<IReadOnlyList<double>> Sensors);
