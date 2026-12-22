using EngineTwin.Api.Config;
using EngineTwin.Core.Health;
using EngineTwin.Core.Models;
using EngineTwin.Core.Prediction;
using EngineTwin.Core.Troubleshooting;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// The SHIPPED server/src/EngineTwin.Api/Data/troubleshooting.json (ADR-0022): it loads and validates against the real
/// component map, it is labelled illustrative, and its auto-answers behave on engines built from the real health logic.
/// </summary>
public sealed class TroubleshootingDataTests
{
    private static readonly string Path = TroubleshootingLoader.ResolvePath(null);
    private static TroubleshootingEngine Engine => TroubleshootingLoader.Load(Path, HealthFixtures.RealMap);

    [Fact]
    public void The_shipped_file_loads_and_validates_against_the_real_component_map()
    {
        var engine = Engine;

        Assert.Contains("illustrative", engine.Disclaimer, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("OEM", engine.Disclaimer);
        foreach (var component in Enum.GetValues<EngineComponent>())
        {
            Assert.False(string.IsNullOrWhiteSpace(engine.TitleOf(component)));
            Assert.True(engine.NodeCount(component) >= 6, $"{component} tree is too small to be a useful check list");
        }
    }

    [Fact]
    public void Every_tree_can_end_in_monitor_inspect_and_service_and_every_step_explains_itself()
    {
        var definition = TroubleshootingLoader.LoadDefinition(Path);

        Assert.Equal(7, definition.Trees.Count);
        foreach (var tree in definition.Trees)
        {
            var leaves = tree.Nodes.Where(n => n.IsLeaf).ToArray();
            Assert.Contains(leaves, l => l.Urgency == TroubleshootingUrgency.Monitor);
            Assert.Contains(leaves, l => l.Urgency == TroubleshootingUrgency.Inspect);
            Assert.Contains(leaves, l => l.Urgency == TroubleshootingUrgency.Service);
            Assert.All(tree.Nodes.Where(n => !n.IsLeaf), n =>
            {
                Assert.False(string.IsNullOrWhiteSpace(n.Why));
                Assert.False(string.IsNullOrWhiteSpace(n.Expected));
            });
            // At least one step per tree is for a person (a look at the hardware), and at least one is answered by data.
            Assert.Contains(tree.Nodes, n => !n.IsLeaf && n.Auto is null);
            Assert.Contains(tree.Nodes, n => !n.IsLeaf && n.Auto is not null);
        }
    }

    [Fact]
    public void No_text_in_the_file_names_a_real_engine_maker()
    {
        // Project rule: no real branding.
        var text = File.ReadAllText(Path);

        foreach (var brand in new[] { "Rolls-Royce", "Rolls Royce", "MTU", "General Electric", "Pratt", "CFM" })
            Assert.DoesNotContain(brand, text, StringComparison.OrdinalIgnoreCase);
    }

    // ---- Auto-answers on real assessments -----------------------------------------------------------------------------

    // 20 flat baseline cycles, then 6 cycles with the given sensors shifted by +/-1.0. The real map floors the baseline
    // std at the sensor's resolution (0.01), so a shift of 1.0 is a z-score of about 100: far past any threshold.
    private static EngineAssessment Assess(params (int Sensor, double Value)[] shifted)
    {
        var map = HealthFixtures.RealMap;
        var history = HealthFixtures.HistoryWith(1, Enumerable.Range(0, 6).Select<int, Func<int, SensorReading>>(_ => cycle => HealthFixtures.Reading(1, cycle, shifted)));
        var baseline = BaselineProfile.FromHistory(history, map);
        var active = new AnomalyDetector(map).Scan(history, baseline).Active;
        return new HealthScorer(map, 125).Assess(history, baseline, new RulPrediction(1, history.Count, 80, 80), active);
    }

    [Fact]
    public void A_healthy_engine_is_cleared_by_data_alone()
    {
        var session = Engine.Start(EngineComponent.Hpc, Assess());

        Assert.True(session.IsComplete);
        Assert.Equal("hpc-leaf-monitor", session.Outcome!.NodeId);
        Assert.All(session.Steps, s => Assert.Equal(AnswerSource.Data, s.Source));
        Assert.Contains("T30 (s3) reads 0.0 std", session.Steps[0].Evidence);
    }

    [Fact]
    public void A_drifting_hpc_is_walked_by_data_until_the_borescope_question()
    {
        // T30 up, P30 down, Ps30 up: three steps are answered by data, the fourth is "does the borescope show damage?".
        var session = Engine.Start(EngineComponent.Hpc, Assess((3, 101.0), (7, 99.0), (11, 101.0)));

        Assert.Equal(["hpc-1", "hpc-2", "hpc-3"], session.Steps.Select(s => s.NodeId));
        Assert.All(session.Steps, s => Assert.True(s.Answer));
        Assert.Equal(3, session.AutoAnswered);
        Assert.Equal("hpc-6", session.Pending!.NodeId);
        Assert.Contains("borescope", session.Pending.Check, StringComparison.OrdinalIgnoreCase);

        var done = Engine.Answer(session, answer: true);
        Assert.Equal(("hpc-leaf-service", TroubleshootingUrgency.Service), (done.Outcome!.NodeId, done.Outcome.Urgency));
    }

    [Fact]
    public void The_direction_of_a_drift_matters_for_directional_checks()
    {
        // T30 BELOW baseline does not answer "is T30 above its baseline?" with yes.
        var session = Engine.Start(EngineComponent.Hpc, Assess((3, 99.0)));

        var first = session.Steps[0];
        Assert.Equal("hpc-1", first.NodeId);
        Assert.False(first.Answer);
        Assert.Contains("-", first.Evidence);
    }

    [Theory]
    [MemberData(nameof(Components))]
    public void Every_component_can_be_started_on_healthy_and_on_drifting_data_and_every_walk_ends(EngineComponent component)
    {
        var engine = Engine;
        foreach (var assessment in new[] { Assess(), Assess((2, 101.0), (3, 101.0), (4, 101.0), (8, 101.0), (9, 99.0), (12, 99.0)) })
        {
            void Explore(TroubleshootingSession s)
            {
                Assert.True(s.Steps.Count <= engine.NodeCount(component));
                if (s.IsComplete)
                {
                    Assert.False(string.IsNullOrWhiteSpace(s.Outcome!.Action));
                    return;
                }
                Assert.NotNull(s.Pending);
                Explore(engine.Answer(s, true));
                Explore(engine.Answer(s, false));
            }
            Explore(engine.Start(component, assessment));
        }
    }

    /// <summary>Theory data: the seven components.</summary>
    public static TheoryData<EngineComponent> Components() => new(Enum.GetValues<EngineComponent>());
}
