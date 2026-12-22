using EngineTwin.Core.Features;
using EngineTwin.Core.Fleet;
using EngineTwin.Core.Health;
using EngineTwin.Core.Maintenance;
using EngineTwin.Core.Models;
using EngineTwin.Core.Prediction;

namespace EngineTwin.Tests.Support;

/// <summary>
/// Shared inputs for the step 4 fleet tests: flat trajectories (every sensor 100 until a test sets an override), a
/// predictor that counts its calls, and a ready-made simulator. Uses the real feature spec and the real component
/// map, so the tests exercise the same maths as the app; only the model is replaced.
/// </summary>
public static class FleetFixtures
{
    /// <summary>A trajectory of <paramref name="length"/> flat cycles for engine <paramref name="unit"/>, plus optional per-cycle overrides.</summary>
    public static EngineTrajectory Trajectory(int unit, int length, double trueRulAtEnd = 5.0, Func<int, (int Sensor, double Value)[]>? overrides = null)
    {
        var readings = Enumerable.Range(1, length)
            .Select(c => HealthFixtures.Reading(unit, c, overrides?.Invoke(c) ?? []));
        return new EngineTrajectory(unit, EngineHistory.Create(unit, readings), trueRulAtEnd);
    }

    /// <summary>
    /// Builds a simulator over the given slots with real Core services and the given predictor. A reserve turns rotation
    /// on (ADR-0021). The back-fill (ADR-0024) goes to <paramref name="backfill"/>, or to a separate CountingPredictor when
    /// null, as in the app (where it is the untimed ONNX predictor). So <paramref name="predictor"/>'s BatchSizes still
    /// list exactly one call per tick; back-fill tests pass their own predictor to inspect.
    /// </summary>
    public static FleetSimulator Simulator(
        IReadOnlyList<FleetSlot> slots, IRulPredictor predictor, FleetOptions? options = null, IReadOnlyList<EngineTrajectory>? reserve = null,
        IRulPredictor? backfill = null)
    {
        var map = HealthFixtures.RealMap;
        return new FleetSimulator(
            slots, map, new FeatureBuilder(Artifacts.Spec), predictor,
            new AnomalyDetector(map), new HealthScorer(map, Artifacts.Spec.RulCap), new MaintenancePlanner(),
            options ?? new FleetOptions(), reserve, backfill ?? new CountingPredictor());
    }

    /// <summary>A slot that starts at <paramref name="startCycle"/>.</summary>
    public static FleetSlot Slot(EngineTrajectory trajectory, int startCycle) => new(trajectory, startCycle, trajectory.TrueRulAt(startCycle));
}

/// <summary>
/// A predictor that returns a fixed RUL and remembers the size of every batch it was given, so a test can prove
/// "one call per tick, containing every running engine".
/// </summary>
public sealed class CountingPredictor(double rul = 100.0) : IRulPredictor
{
    /// <summary>Size of each PredictBatch call, in order.</summary>
    public List<int> BatchSizes { get; } = [];

    /// <inheritdoc />
    public RulPrediction Predict(FeatureVector features) => PredictBatch([features])[0];

    /// <inheritdoc />
    public IReadOnlyList<RulPrediction> PredictBatch(IReadOnlyList<FeatureVector> features)
    {
        BatchSizes.Add(features.Count);
        return features.Select(f => new RulPrediction(f.Unit, f.Cycle, rul, rul)).ToArray();
    }
}
