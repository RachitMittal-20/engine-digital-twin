namespace EngineTwin.Core.Models;

/// <summary>
/// The 64 model inputs for one engine at one cycle, in feature_spec.json "feature_names" order.
/// Mirrors one output row of ml/features.py::build_features (float64). Produced by FeatureBuilder,
/// consumed by IRulPredictor implementations (EngineTwin.Api.Inference.OnnxRulPredictor).
/// </summary>
/// <param name="Unit">Engine id.</param>
/// <param name="Cycle">The cycle these features describe (the newest row of the window).</param>
/// <param name="Values">Feature values in float64, the precision ml/features.py computes in.</param>
public sealed record FeatureVector(int Unit, int Cycle, IReadOnlyList<double> Values)
{
    /// <summary>
    /// The float32 ONNX boundary: casts every value to float, exactly as export_parity.py does with
    /// `feats.astype(np.float32)` before calling the model. Called by OnnxRulPredictor.PredictBatch.
    /// </summary>
    public float[] ToFloat32()
    {
        var result = new float[Values.Count];
        for (var i = 0; i < result.Length; i++)
            result[i] = (float)Values[i]; // round-to-nearest-even, same as numpy's float64 -> float32 cast
        return result;
    }
}
