using EngineTwin.Core.Models;
using EngineTwin.Core.Prediction;
using Microsoft.ML.OnnxRuntime;
using SessionOptions = Microsoft.ML.OnnxRuntime.SessionOptions; // ASP.NET Core has a class of the same name

namespace EngineTwin.Api.Inference;

/// <summary>
/// Runs ml/artifacts/rul_model.onnx with ONNX Runtime (ADR-0008). One InferenceSession is created in the constructor
/// and reused for every call; Program.cs registers this class as a singleton. InferenceSession.Run is thread-safe,
/// so concurrent callers (the replay loop, REST endpoints) can share it.
///
/// Contract (feature_spec.json "model", ADR-0007): input "features" float32 [N, 64]; output "rul" float32 [N, 1],
/// raw; we clamp to [0, rul_cap] here, as ml/scoring.py::clamp_rul does on the Python side.
/// </summary>
public sealed class OnnxRulPredictor : IRulPredictor, IDisposable
{
    private readonly InferenceSession _session;
    private readonly string _inputName;
    private readonly string _outputName;
    private readonly int _featureCount;
    private readonly double _cap;

    /// <summary>Path of the loaded model file (shown by /health).</summary>
    public string ModelPath { get; }

    /// <summary>
    /// Loads the model once and checks it against <paramref name="spec"/>: input and output names exist and the input
    /// width equals feature_count. A mismatched model fails at startup, not on the first prediction.
    /// </summary>
    public OnnxRulPredictor(FeatureSpec spec, string modelPath)
    {
        ArgumentNullException.ThrowIfNull(spec);
        if (!File.Exists(modelPath))
            throw new FileNotFoundException(
                $"ONNX model not found at '{modelPath}'. Run ml/train.py (step 1) and rebuild so the csproj copies it.", modelPath);

        _inputName = spec.Model.InputName;
        _outputName = spec.Model.OutputName;
        _featureCount = spec.FeatureCount;
        _cap = spec.RulCap;
        ModelPath = modelPath;
        using var options = SingleThreaded(); // read while the session is created, not kept by it
        _session = new InferenceSession(modelPath, options); // default CPU execution provider

        try
        {
            ValidateSession();
        }
        catch
        {
            _session.Dispose(); // do not leak the native session when validation fails
            throw;
        }
    }

    /// <summary>
    /// The model runs on the calling thread alone (ADR-0056). By default ONNX Runtime keeps one worker thread per visible
    /// core and lets them spin between calls, which costs far more CPU than scoring 20 engines once per tick, and uses
    /// up a small hosting quota.
    /// </summary>
    private static SessionOptions SingleThreaded()
    {
        var options = new SessionOptions { IntraOpNumThreads = 1, InterOpNumThreads = 1 }; // 1 = no worker threads
        // No effect without workers. Set so that raising a thread count later does not bring the spinning back.
        options.AddSessionConfigEntry("session.intra_op.allow_spinning", "0");
        options.AddSessionConfigEntry("session.inter_op.allow_spinning", "0");
        return options;
    }

    private void ValidateSession()
    {
        if (!_session.InputMetadata.TryGetValue(_inputName, out var input))
            throw new InvalidOperationException(
                $"model has no input '{_inputName}' (inputs: {string.Join(", ", _session.InputMetadata.Keys)})");
        if (input.ElementType != typeof(float))
            throw new InvalidOperationException($"model input '{_inputName}' is {input.ElementType.Name}, expected float32");
        var dims = input.Dimensions;
        if (dims.Length != 2 || dims[1] != _featureCount)
            throw new InvalidOperationException(
                $"model input '{_inputName}' has shape [{string.Join(", ", dims)}], expected [N, {_featureCount}]");
        if (!_session.OutputMetadata.ContainsKey(_outputName))
            throw new InvalidOperationException(
                $"model has no output '{_outputName}' (outputs: {string.Join(", ", _session.OutputMetadata.Keys)})");
    }

    /// <inheritdoc />
    public RulPrediction Predict(FeatureVector features) => PredictBatch([features])[0];

    /// <inheritdoc />
    public IReadOnlyList<RulPrediction> PredictBatch(IReadOnlyList<FeatureVector> features)
    {
        ArgumentNullException.ThrowIfNull(features);
        if (features.Count == 0)
            return [];

        // Pack all rows into one row-major float32 [N, 64] buffer: the float32 ONNX boundary (FeatureVector.ToFloat32).
        var n = features.Count;
        var buffer = new float[n * _featureCount];
        for (var r = 0; r < n; r++)
        {
            var row = features[r].ToFloat32();
            if (row.Length != _featureCount)
                throw new ArgumentException(
                    $"feature vector for unit {features[r].Unit} cycle {features[r].Cycle} has {row.Length} values, expected {_featureCount}",
                    nameof(features));
            row.CopyTo(buffer, r * _featureCount);
        }

        // One model call for the whole batch.
        using var input = OrtValue.CreateTensorValueFromMemory(buffer, [n, _featureCount]);
        using var runOptions = new RunOptions();
        using var outputs = _session.Run(runOptions, [_inputName], [input], [_outputName]);
        var raw = outputs[0].GetTensorDataAsSpan<float>(); // [N, 1] -> N values

        var result = new RulPrediction[n];
        for (var r = 0; r < n; r++)
        {
            double value = raw[r];
            result[r] = new RulPrediction(features[r].Unit, features[r].Cycle, value, Math.Clamp(value, 0.0, _cap));
        }
        return result;
    }

    /// <summary>Releases the native ONNX Runtime session. Called by the DI container at shutdown.</summary>
    public void Dispose() => _session.Dispose();
}
