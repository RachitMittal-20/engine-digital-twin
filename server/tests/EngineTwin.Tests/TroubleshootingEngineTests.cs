using EngineTwin.Core.Health;
using EngineTwin.Core.Troubleshooting;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// The Core troubleshooting engine (ADR-0022) on hand-built trees: walking, auto-answering from frozen facts, and the
/// validation that stops a broken troubleshooting.json at start-up. No files, no server.
/// </summary>
public sealed class TroubleshootingEngineTests
{
    // ---- A small tree that exercises every kind of step --------------------------------------------------------------
    //   t1  auto: T30 above +2 std?   yes -> t2   no -> leaf-ok
    //   t2  manual: borescope shows damage?   yes -> leaf-service   no -> t3
    //   t3  auto: P30 below -2 std?   yes -> leaf-inspect   no -> leaf-monitor
    private static NodeDefinition Decision(string id, string yes, string no, AutoRuleDefinition? auto = null) => new()
    {
        Id = id, Check = $"check {id}?", Why = $"why {id}", Expected = $"expected {id}", Auto = auto, Yes = yes, No = no,
    };

    private static NodeDefinition Leaf(string id, TroubleshootingUrgency urgency) =>
        new() { Id = id, Action = $"do {id}", Urgency = urgency };

    private static TreeDefinition SampleTree(EngineComponent component) => new()
    {
        Component = component, Title = $"{component} tree", Start = "t1",
        Nodes =
        [
            Decision("t1", "t2", "leaf-ok", new AutoRuleDefinition { Kind = AutoRuleKind.SensorAbove, Sensor = "s3", Threshold = 2.0 }),
            Decision("t2", "leaf-service", "t3"),
            Decision("t3", "leaf-inspect", "leaf-monitor", new AutoRuleDefinition { Kind = AutoRuleKind.SensorBelow, Sensor = "s7", Threshold = 2.0 }),
            Leaf("leaf-ok", TroubleshootingUrgency.Monitor),
            Leaf("leaf-service", TroubleshootingUrgency.Service),
            Leaf("leaf-inspect", TroubleshootingUrgency.Inspect),
            Leaf("leaf-monitor", TroubleshootingUrgency.Monitor),
        ],
    };

    private static TroubleshootingDefinition Definition(Func<EngineComponent, TreeDefinition>? tree = null) => new()
    {
        Disclaimer = "Illustrative only, not an OEM procedure.",
        Trees = Enum.GetValues<EngineComponent>().Select(tree ?? SampleTree).ToArray(),
    };

    private static TroubleshootingEngine Engine() => TroubleshootingEngine.Create(Definition(), HealthFixtures.RealMap);

    private static TroubleshootingFacts Facts(
        double t30 = 0, double p30 = 0, double rul = 100, string[]? anomalies = null, HealthStatus hpc = HealthStatus.Healthy) => new()
    {
        Cycle = 77,
        Rul = rul,
        SensorZ = new Dictionary<string, double> { ["s3"] = t30, ["s7"] = p30 },
        Symbols = new Dictionary<string, string> { ["s3"] = "T30", ["s7"] = "P30" },
        AnomalySensors = (anomalies ?? []).ToHashSet(),
        ComponentStatus = Enum.GetValues<EngineComponent>().ToDictionary(c => c, c => c == EngineComponent.Hpc ? hpc : HealthStatus.Healthy),
    };

    // ---- Walking ------------------------------------------------------------------------------------------------------

    [Fact]
    public void Data_answers_the_first_step_and_the_walk_stops_at_the_first_step_only_a_person_can_answer()
    {
        var session = Engine().Start(EngineComponent.Hpc, Facts(t30: 2.8));

        Assert.False(session.IsComplete);
        var step = Assert.Single(session.Steps);
        Assert.Equal(("t1", true, AnswerSource.Data), (step.NodeId, step.Answer, step.Source));
        Assert.Contains("T30 (s3)", step.Evidence);
        Assert.Contains("+2.8", step.Evidence);
        Assert.Equal("t2", session.Pending!.NodeId);
        Assert.Equal(1, session.AutoAnswered);
        Assert.Equal(77, session.Facts.Cycle);
    }

    [Fact]
    public void A_technician_answer_continues_through_further_auto_answered_steps_to_a_leaf()
    {
        var engine = Engine();
        var session = engine.Start(EngineComponent.Hpc, Facts(t30: 2.8, p30: -0.5));

        var done = engine.Answer(session, answer: false); // t2: no damage seen -> t3 is answered by data (P30 is fine) -> leaf

        Assert.True(done.IsComplete);
        Assert.Null(done.Pending);
        Assert.Equal(["t1", "t2", "t3"], done.Steps.Select(s => s.NodeId));
        Assert.Equal([AnswerSource.Data, AnswerSource.Technician, AnswerSource.Data], done.Steps.Select(s => s.Source));
        Assert.Null(done.Steps[1].Evidence); // a person's answer has no sensor evidence
        Assert.Equal(("leaf-monitor", TroubleshootingUrgency.Monitor), (done.Outcome!.NodeId, done.Outcome.Urgency));
        Assert.Equal(2, done.AutoAnswered);
    }

    [Fact]
    public void A_yes_from_the_technician_takes_the_yes_branch()
    {
        var engine = Engine();

        var done = engine.Answer(engine.Start(EngineComponent.Hpc, Facts(t30: 5)), answer: true);

        Assert.Equal("leaf-service", done.Outcome!.NodeId);
        Assert.Equal(TroubleshootingUrgency.Service, done.Outcome.Urgency);
        Assert.Equal("do leaf-service", done.Outcome.Action);
    }

    [Fact]
    public void When_the_data_answers_every_step_the_session_is_complete_at_once_and_nobody_is_asked_anything()
    {
        var session = Engine().Start(EngineComponent.Hpc, Facts(t30: 0.2));

        Assert.True(session.IsComplete);
        Assert.Null(session.Pending);
        Assert.Equal("leaf-ok", session.Outcome!.NodeId);
        Assert.Equal(session.Steps.Count, session.AutoAnswered);
    }

    [Fact]
    public void Answering_a_complete_session_or_the_wrong_step_is_refused_and_changes_nothing()
    {
        var engine = Engine();
        var open = engine.Start(EngineComponent.Hpc, Facts(t30: 3));
        var done = engine.Start(EngineComponent.Hpc, Facts(t30: 0));

        Assert.Throws<InvalidOperationException>(() => engine.Answer(done, true));
        var ex = Assert.Throws<InvalidOperationException>(() => engine.Answer(open, true, nodeId: "t3"));
        Assert.Contains("t2", ex.Message); // names the step that is pending
        Assert.Equal("t2", open.Pending!.NodeId); // sessions are immutable: the failed call left it alone
        Assert.Equal("leaf-service", engine.Answer(open, true, nodeId: "t2").Outcome!.NodeId); // the right node id is accepted
    }

    [Fact]
    public void Every_path_through_every_tree_ends_at_a_leaf_within_the_node_count()
    {
        var engine = Engine();
        foreach (var component in Enum.GetValues<EngineComponent>())
        foreach (var facts in new[] { Facts(), Facts(t30: 4, p30: -4), Facts(t30: 4, p30: 0) })
        {
            // Depth-first over every yes/no the technician could give.
            void Explore(TroubleshootingSession session)
            {
                Assert.True(session.Steps.Count <= engine.NodeCount(component));
                if (session.IsComplete) return;
                Explore(engine.Answer(session, true));
                Explore(engine.Answer(session, false));
            }
            Explore(engine.Start(component, facts));
        }
    }

    // ---- Auto-answer rules ---------------------------------------------------------------------------------------------

    [Theory]
    [InlineData(AutoRuleKind.SensorAbove, 2.0, true)]    // exactly on the threshold counts
    [InlineData(AutoRuleKind.SensorAbove, 1.99, false)]
    [InlineData(AutoRuleKind.SensorAbove, -3.0, false)]  // far below is not "above"
    [InlineData(AutoRuleKind.SensorBelow, -2.0, true)]
    [InlineData(AutoRuleKind.SensorBelow, -1.99, false)]
    [InlineData(AutoRuleKind.SensorBelow, 3.0, false)]
    [InlineData(AutoRuleKind.SensorShifted, 2.0, true)]
    [InlineData(AutoRuleKind.SensorShifted, -2.0, true)]  // either direction
    [InlineData(AutoRuleKind.SensorShifted, 0.5, false)]
    public void Sensor_rules_compare_the_smoothed_z_with_the_threshold(AutoRuleKind kind, double z, bool expected)
    {
        var rule = new AutoRuleDefinition { Kind = kind, Sensor = "s3", Threshold = 2.0 };

        var result = TroubleshootingEngine.Evaluate(rule, Facts(t30: z));

        Assert.Equal(expected, result!.Answer);
        Assert.Contains("T30", result.Evidence);
    }

    [Fact]
    public void Anomaly_status_and_rul_rules_read_their_own_facts()
    {
        var anomaly = new AutoRuleDefinition { Kind = AutoRuleKind.AnomalyActive, Sensor = "s7" };
        var status = new AutoRuleDefinition { Kind = AutoRuleKind.ComponentNotHealthy, Component = EngineComponent.Hpc };
        var rul = new AutoRuleDefinition { Kind = AutoRuleKind.RulBelow, Threshold = 50 };

        Assert.True(TroubleshootingEngine.Evaluate(anomaly, Facts(anomalies: ["s7"]))!.Answer);
        Assert.False(TroubleshootingEngine.Evaluate(anomaly, Facts(anomalies: ["s3"]))!.Answer);
        Assert.True(TroubleshootingEngine.Evaluate(status, Facts(hpc: HealthStatus.Watch))!.Answer);
        Assert.True(TroubleshootingEngine.Evaluate(status, Facts(hpc: HealthStatus.Critical))!.Answer);
        Assert.False(TroubleshootingEngine.Evaluate(status, Facts(hpc: HealthStatus.Healthy))!.Answer);
        Assert.True(TroubleshootingEngine.Evaluate(rul, Facts(rul: 49.9))!.Answer);
        Assert.False(TroubleshootingEngine.Evaluate(rul, Facts(rul: 50))!.Answer);
    }

    [Fact]
    public void A_rule_the_facts_cannot_decide_is_left_to_the_technician()
    {
        var rule = new AutoRuleDefinition { Kind = AutoRuleKind.SensorAbove, Sensor = "s11", Threshold = 2.0 }; // no s11 in these facts

        Assert.Null(TroubleshootingEngine.Evaluate(rule, Facts()));
    }

    [Fact]
    public void Facts_are_frozen_when_the_session_starts()
    {
        var engine = Engine();
        var facts = Facts(t30: 3);
        var session = engine.Start(EngineComponent.Hpc, facts);

        // Later readings do not exist in the session: its answers always describe cycle 77.
        Assert.Same(facts, session.Facts);
        Assert.True(session.Steps[0].Answer);
    }

    // ---- Validation ---------------------------------------------------------------------------------------------------

    private static void AssertInvalid(TroubleshootingDefinition definition, string expectedFragment)
    {
        var ex = Assert.Throws<ArgumentException>(() => TroubleshootingEngine.Create(definition, HealthFixtures.RealMap));
        Assert.Contains(expectedFragment, ex.Message);
    }

    // Replaces the Hpc tree with the given nodes (start stays "t1") and keeps the other six valid.
    private static TroubleshootingDefinition WithHpcNodes(params NodeDefinition[] nodes) =>
        Definition(c => c == EngineComponent.Hpc ? SampleTree(c) with { Nodes = nodes } : SampleTree(c));

    [Fact]
    public void The_sample_definition_is_valid()
    {
        Assert.NotNull(Engine());
        Assert.Equal(7, Engine().NodeCount(EngineComponent.Hpc));
    }

    [Fact]
    public void The_disclaimer_must_say_illustrative()
    {
        AssertInvalid(Definition() with { Disclaimer = "Official procedure." }, "illustrative");
        AssertInvalid(Definition() with { Disclaimer = " " }, "illustrative");
    }

    [Fact]
    public void Every_component_needs_exactly_one_tree()
    {
        AssertInvalid(Definition() with { Trees = Definition().Trees.Where(t => t.Component != EngineComponent.Lpt).ToArray() }, "Lpt");
        AssertInvalid(Definition() with { Trees = [.. Definition().Trees, SampleTree(EngineComponent.Fan)] }, "more than one tree");
    }

    [Fact]
    public void Node_ids_must_be_unique_and_the_start_node_must_exist()
    {
        AssertInvalid(WithHpcNodes(Leaf("t1", TroubleshootingUrgency.Monitor), Leaf("t1", TroubleshootingUrgency.Service)), "appears twice");
        AssertInvalid(Definition(c => SampleTree(c) with { Start = "nope" }), "start node 'nope'");
    }

    [Fact]
    public void Yes_and_no_must_point_at_existing_nodes_other_than_themselves()
    {
        AssertInvalid(WithHpcNodes(Decision("t1", "ghost", "leaf"), Leaf("leaf", TroubleshootingUrgency.Monitor)), "'ghost' does not exist");
        AssertInvalid(WithHpcNodes(Decision("t1", "t1", "leaf"), Leaf("leaf", TroubleshootingUrgency.Monitor)), "points at itself");
    }

    [Fact]
    public void A_loop_and_an_unreachable_node_are_refused()
    {
        AssertInvalid(WithHpcNodes(
            Decision("t1", "t2", "leaf"), Decision("t2", "t1", "leaf"), Leaf("leaf", TroubleshootingUrgency.Monitor)), "loop");
        AssertInvalid(WithHpcNodes(
            Decision("t1", "leaf", "leaf"), Leaf("leaf", TroubleshootingUrgency.Monitor), Leaf("orphan", TroubleshootingUrgency.Service)), "orphan");
    }

    [Fact]
    public void A_leaf_needs_an_action_and_urgency_and_nothing_else()
    {
        var ok = Leaf("leaf", TroubleshootingUrgency.Monitor);
        AssertInvalid(WithHpcNodes(Decision("t1", "leaf", "leaf"), ok with { Urgency = null }), "urgency");
        AssertInvalid(WithHpcNodes(Decision("t1", "leaf", "leaf"), ok with { Action = " " }), "action");
        AssertInvalid(WithHpcNodes(Decision("t1", "leaf", "leaf"), ok with { Yes = "t1" }), "only an action");
    }

    [Fact]
    public void A_decision_node_needs_a_check_why_expected_and_both_branches()
    {
        var leaf = Leaf("leaf", TroubleshootingUrgency.Monitor);
        AssertInvalid(WithHpcNodes(Decision("t1", "leaf", "leaf") with { Check = "" }, leaf), "check is empty");
        AssertInvalid(WithHpcNodes(Decision("t1", "leaf", "leaf") with { Why = null }, leaf), "why is empty");
        AssertInvalid(WithHpcNodes(Decision("t1", "leaf", "leaf") with { Expected = null }, leaf), "expected is empty");
        AssertInvalid(WithHpcNodes(Decision("t1", "leaf", "leaf") with { No = null }, leaf), "both yes and no");
        AssertInvalid(WithHpcNodes(Decision("t1", "leaf", "leaf") with { Urgency = TroubleshootingUrgency.Service }, leaf), "only a leaf has an urgency");
    }

    [Theory]
    [InlineData(AutoRuleKind.SensorAbove, "s99", 2.0, "not in the component map")]  // unknown sensor
    [InlineData(AutoRuleKind.SensorShifted, "s1", 2.0, "not in the component map")]  // a real C-MAPSS sensor the model drops
    [InlineData(AutoRuleKind.SensorBelow, null, 2.0, "not in the component map")]
    [InlineData(AutoRuleKind.SensorAbove, "s3", 0.0, "threshold above 0")]
    [InlineData(AutoRuleKind.SensorAbove, "s3", null, "threshold above 0")]
    [InlineData(AutoRuleKind.SensorAbove, "s3", -1.0, "threshold above 0")]
    [InlineData(AutoRuleKind.AnomalyActive, "s99", null, "not in the component map")]
    public void Auto_rules_must_name_mapped_sensors_and_sensible_thresholds(AutoRuleKind kind, string? sensor, double? threshold, string expected)
    {
        var rule = new AutoRuleDefinition { Kind = kind, Sensor = sensor, Threshold = threshold };

        AssertInvalid(WithHpcNodes(Decision("t1", "leaf", "leaf", rule), Leaf("leaf", TroubleshootingUrgency.Monitor)), expected);
    }

    [Fact]
    public void Component_and_rul_rules_need_their_own_fields()
    {
        var leaf = Leaf("leaf", TroubleshootingUrgency.Monitor);
        AssertInvalid(WithHpcNodes(
            Decision("t1", "leaf", "leaf", new AutoRuleDefinition { Kind = AutoRuleKind.ComponentNotHealthy }), leaf), "needs a component");
        AssertInvalid(WithHpcNodes(
            Decision("t1", "leaf", "leaf", new AutoRuleDefinition { Kind = AutoRuleKind.RulBelow }), leaf), "threshold above 0");
    }

    [Fact]
    public void Error_messages_name_the_tree_and_the_node()
    {
        var ex = Assert.Throws<ArgumentException>(() => TroubleshootingEngine.Create(
            WithHpcNodes(Decision("t1", "ghost", "leaf"), Leaf("leaf", TroubleshootingUrgency.Monitor)), HealthFixtures.RealMap));

        Assert.Contains("tree Hpc", ex.Message);
        Assert.Contains("node 't1'", ex.Message);
    }
}
