using EngineTwin.Core.Models;

namespace EngineTwin.Core.Prediction;

/// <summary>
/// Predicts remaining useful life from feature vectors. Core logic (health scoring and the maintenance planner, step 3)
/// depends on this interface only; the ONNX implementation lives in EngineTwin.Api.Inference.OnnxRulPredictor,
/// so Core stays free of I/O and native libraries.
/// </summary>
public interface IRulPredictor
{
    /// <summary>Predicts RUL for one feature vector.</summary>
    RulPrediction Predict(FeatureVector features);

    /// <summary>Predicts RUL for many vectors in one model call. Output order matches input order; empty in, empty out.</summary>
    IReadOnlyList<RulPrediction> PredictBatch(IReadOnlyList<FeatureVector> features);
}

/// <summary>One RUL prediction.</summary>
/// <param name="Unit">Engine id, copied from the feature vector.</param>
/// <param name="Cycle">Cycle the prediction refers to.</param>
/// <param name="RawRul">The model output before clamping, in cycles (parity_samples.json "expected_prediction").</param>
/// <param name="Rul">RawRul clamped to [0, rul_cap] (parity_samples.json "expected_prediction_clamped"). Use this one.</param>
public sealed record RulPrediction(int Unit, int Cycle, double RawRul, double Rul);
