namespace EngineTwin.Api.Config;

/// <summary>
/// Where the model artifacts live at run time. The csproj copies rul_model.onnx and feature_spec.json from
/// ml/artifacts into &lt;output&gt;/artifacts/, so by default we look there. Override with the "Artifacts:Directory"
/// setting (absolute, or relative to the executable). Used by Program.cs at startup.
/// </summary>
public sealed record ArtifactPaths(string Directory)
{
    /// <summary>Configuration key for an override directory.</summary>
    public const string ConfigKey = "Artifacts:Directory";

    /// <summary>Default folder name inside the build output, set by the Link="artifacts\…" items in the csproj.</summary>
    public const string DefaultFolder = "artifacts";

    /// <summary>Full path of feature_spec.json.</summary>
    public string SpecPath => Path.Combine(Directory, "feature_spec.json");

    /// <summary>Full path of the ONNX model named in the spec ("model.file").</summary>
    public string ModelPath(string modelFile) => Path.Combine(Directory, modelFile);

    /// <summary>
    /// Resolves the folder from an optional configured value. Relative paths are taken from AppContext.BaseDirectory
    /// (the folder of the executable or test assembly), not the working directory, so `dotnet run` and tests agree.
    /// </summary>
    public static ArtifactPaths Resolve(string? configured)
    {
        var folder = string.IsNullOrWhiteSpace(configured) ? DefaultFolder : configured;
        var full = Path.IsPathRooted(folder) ? folder : Path.Combine(AppContext.BaseDirectory, folder);
        return new ArtifactPaths(Path.GetFullPath(full));
    }
}
