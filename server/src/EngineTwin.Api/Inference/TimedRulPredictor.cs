using System.Diagnostics;
using EngineTwin.Core.Models;
using EngineTwin.Core.Prediction;

namespace EngineTwin.Api.Inference;

/// <summary>
/// Decorator that times every <see cref="PredictBatch"/> call with a Stopwatch and records it, with the number of rows
/// scored, in a <see cref="LatencyTracker"/>. Only the replay simulator uses this wrapper, so the numbers are "one
/// batched ONNX call per tick" and nothing else: tensor packing plus InferenceSession.Run, without feature building
/// (ADR-0017). The row count feeds the model card's "predictions served" (step 7).
/// </summary>
public sealed class TimedRulPredictor(IRulPredictor inner, LatencyTracker tracker) : IRulPredictor
{
    /// <inheritdoc />
    public RulPrediction Predict(FeatureVector features) => PredictBatch([features])[0];

    /// <inheritdoc />
    public IReadOnlyList<RulPrediction> PredictBatch(IReadOnlyList<FeatureVector> features)
    {
        var start = Stopwatch.GetTimestamp();
        var result = inner.PredictBatch(features);
        tracker.Record(Stopwatch.GetElapsedTime(start).TotalMilliseconds, features.Count);
        return result;
    }
}
