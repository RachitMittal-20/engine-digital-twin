using EngineTwin.Api.Data;
using EngineTwin.Api.Inference;
using EngineTwin.Core.Fleet;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// Checks the demo claim "the fleet opens with a mix of Healthy, Watch and Critical" on the REAL FD003 test set and the
/// REAL model (ADR-0019). Skips itself when data/raw is absent (git-ignored, so skipped in CI).
/// </summary>
public sealed class RealFleetTests
{
    [Fact]
    public void Real_test_set_opens_with_a_mix_of_all_three_statuses_and_every_engine_has_runway()
    {
        var raw = Artifacts.RawDataDirectory();
        Assert.SkipWhen(raw is null || !File.Exists(Path.Combine(raw, "test_FD003.txt")),
            "data/raw/test_FD003.txt is not present (git-ignored; expected in CI)");

        var trueRul = CmapssLoader.LoadTrueRul(Path.Combine(raw!, "RUL_FD003.txt"));
        var candidates = CmapssLoader.LoadFleet(Path.Combine(raw!, "test_FD003.txt"))
            .Select(h => new EngineTrajectory(h.Unit, h, trueRul[h.Unit])).ToArray();
        var options = new FleetOptions();
        var slots = FleetSelector.Select(candidates, options);

        using var onnx = new OnnxRulPredictor(Artifacts.Spec, Artifacts.ModelPath);
        var opening = FleetFixtures.Simulator(slots, onnx, options).Start(DateTimeOffset.UnixEpoch);

        Assert.Equal(20, slots.Count);
        Assert.All(slots, s => Assert.True(s.Trajectory.Length - s.StartCycle >= options.MinRunwayCycles));
        var byStatus = opening.Engines.GroupBy(e => e.Assessment.Status).ToDictionary(g => g.Key, g => g.Count());
        // At least 3 of each of the three bands: the demo must show all three colours on the first screen.
        Assert.True(byStatus.GetValueOrDefault(EngineTwin.Core.Health.HealthStatus.Healthy) >= 3, string.Join(", ", byStatus));
        Assert.True(byStatus.GetValueOrDefault(EngineTwin.Core.Health.HealthStatus.Watch) >= 3, string.Join(", ", byStatus));
        Assert.True(byStatus.GetValueOrDefault(EngineTwin.Core.Health.HealthStatus.Critical) >= 3, string.Join(", ", byStatus));
    }
}
