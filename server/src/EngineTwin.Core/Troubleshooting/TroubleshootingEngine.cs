using System.Globalization;
using EngineTwin.Core.Health;

namespace EngineTwin.Core.Troubleshooting;

/// <summary>
/// Walks the per-component decision trees of troubleshooting.json (ADR-0022) and answers the steps that live sensor data
/// already answers, so the technician only sees the checks the data cannot decide (a borescope look, a visual check).
///
/// Two phases, both pure:
/// 1. <see cref="Create"/> validates the whole definition once, at start-up (every component has a tree, every id
///    resolves, no cycle, no unreachable node, every auto rule names a mapped sensor).
/// 2. <c>Start</c> and <see cref="Answer"/> turn one session into the next. After every answer the walk
///    continues through any steps that the frozen <see cref="TroubleshootingFacts"/> can answer, until it reaches a step
///    that needs a person or a leaf.
///
/// The thresholds of the auto rules are illustrative, like the whole file (project rule: label heuristics). Immutable after
/// creation, so thread-safe. Called by EngineTwin.Api's troubleshooting endpoints.
/// </summary>
public sealed class TroubleshootingEngine
{
    private readonly Dictionary<EngineComponent, Tree> _trees;

    /// <summary>The "illustrative, not an OEM procedure" text from the file; shown with every session.</summary>
    public string Disclaimer { get; }

    private TroubleshootingEngine(string disclaimer, Dictionary<EngineComponent, Tree> trees)
    {
        Disclaimer = disclaimer;
        _trees = trees;
    }

    /// <summary>The title of a component's tree.</summary>
    public string TitleOf(EngineComponent component) => _trees[component].Title;

    /// <summary>Number of nodes (decision nodes and leaves) of a component's tree.</summary>
    public int NodeCount(EngineComponent component) => _trees[component].Nodes.Count;

    // ---- Creation and validation ---------------------------------------------------------------------------------

    /// <summary>
    /// Validates <paramref name="definition"/> against <paramref name="map"/> (auto rules may only name mapped sensors)
    /// and builds the engine. Throws <see cref="ArgumentException"/> naming the tree and node of the first problem.
    /// </summary>
    public static TroubleshootingEngine Create(TroubleshootingDefinition definition, ComponentMap map)
    {
        ArgumentNullException.ThrowIfNull(definition);
        ArgumentNullException.ThrowIfNull(map);

        // Honesty rule: the file must say it is illustrative, not an OEM procedure.
        if (string.IsNullOrWhiteSpace(definition.Disclaimer) ||
            !definition.Disclaimer.Contains("illustrative", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("the disclaimer must say that the content is illustrative");

        var trees = new Dictionary<EngineComponent, Tree>();
        foreach (var tree in definition.Trees)
        {
            if (!trees.TryAdd(tree.Component, BuildTree(tree, map)))
                throw new ArgumentException($"component {tree.Component} has more than one tree");
        }

        var missing = Enum.GetValues<EngineComponent>().Where(c => !trees.ContainsKey(c)).ToArray();
        if (missing.Length > 0)
            throw new ArgumentException($"no tree for component(s): {string.Join(", ", missing)}");

        return new TroubleshootingEngine(definition.Disclaimer, trees);
    }

    private static Tree BuildTree(TreeDefinition def, ComponentMap map)
    {
        var where = $"tree {def.Component}";
        if (string.IsNullOrWhiteSpace(def.Title))
            throw new ArgumentException($"{where}: title is empty");

        var nodes = new Dictionary<string, NodeDefinition>(StringComparer.Ordinal);
        foreach (var node in def.Nodes)
        {
            if (string.IsNullOrWhiteSpace(node.Id))
                throw new ArgumentException($"{where}: a node has no id");
            if (!nodes.TryAdd(node.Id, node))
                throw new ArgumentException($"{where}: node id '{node.Id}' appears twice");
        }

        if (!nodes.ContainsKey(def.Start))
            throw new ArgumentException($"{where}: start node '{def.Start}' does not exist");

        foreach (var node in nodes.Values)
            ValidateNode(where, node, nodes, map);

        // Every node must be reachable, and the walk must not loop: a depth-first search from the start node.
        var state = new Dictionary<string, int>(StringComparer.Ordinal); // 1 = on the current path, 2 = finished
        void Visit(string id)
        {
            if (state.TryGetValue(id, out var s))
            {
                if (s == 1) throw new ArgumentException($"{where}: node '{id}' is part of a loop");
                return;
            }

            state[id] = 1;
            var node = nodes[id];
            if (!node.IsLeaf)
            {
                Visit(node.Yes!);
                Visit(node.No!);
            }
            state[id] = 2;
        }
        Visit(def.Start);

        var unreachable = nodes.Keys.Where(id => !state.ContainsKey(id)).ToArray();
        if (unreachable.Length > 0)
            throw new ArgumentException($"{where}: node(s) not reachable from '{def.Start}': {string.Join(", ", unreachable)}");

        return new Tree(def.Title, def.Start, nodes);
    }

    private static void ValidateNode(string treeName, NodeDefinition node, Dictionary<string, NodeDefinition> nodes, ComponentMap map)
    {
        var where = $"{treeName}, node '{node.Id}'";

        if (node.IsLeaf)
        {
            if (string.IsNullOrWhiteSpace(node.Action))
                throw new ArgumentException($"{where}: a leaf needs an action");
            if (node.Urgency is null)
                throw new ArgumentException($"{where}: a leaf needs an urgency");
            if (node.Check is not null || node.Why is not null || node.Expected is not null || node.Auto is not null ||
                node.Yes is not null || node.No is not null)
                throw new ArgumentException($"{where}: a leaf has only an action and an urgency");
            return;
        }

        if (string.IsNullOrWhiteSpace(node.Check)) throw new ArgumentException($"{where}: check is empty");
        if (string.IsNullOrWhiteSpace(node.Why)) throw new ArgumentException($"{where}: why is empty");
        if (string.IsNullOrWhiteSpace(node.Expected)) throw new ArgumentException($"{where}: expected is empty");
        if (node.Urgency is not null) throw new ArgumentException($"{where}: only a leaf has an urgency");
        if (node.Yes is null || node.No is null) throw new ArgumentException($"{where}: a decision node needs both yes and no");
        foreach (var target in new[] { node.Yes, node.No })
        {
            if (!nodes.ContainsKey(target))
                throw new ArgumentException($"{where}: next node '{target}' does not exist");
            if (target == node.Id)
                throw new ArgumentException($"{where}: points at itself");
        }

        if (node.Auto is { } rule)
            ValidateRule(where, rule, map);
    }

    private static void ValidateRule(string where, AutoRuleDefinition rule, ComponentMap map)
    {
        switch (rule.Kind)
        {
            case AutoRuleKind.SensorAbove or AutoRuleKind.SensorBelow or AutoRuleKind.SensorShifted:
                RequireSensor(where, rule, map);
                if (rule.Threshold is not > 0 || double.IsInfinity(rule.Threshold.Value))
                    throw new ArgumentException($"{where}: {rule.Kind} needs a threshold above 0 (in baseline standard deviations)");
                break;
            case AutoRuleKind.AnomalyActive:
                RequireSensor(where, rule, map);
                break;
            case AutoRuleKind.ComponentNotHealthy:
                if (rule.Component is null || !Enum.IsDefined(rule.Component.Value))
                    throw new ArgumentException($"{where}: ComponentNotHealthy needs a component");
                break;
            case AutoRuleKind.RulBelow:
                if (rule.Threshold is not > 0 || double.IsInfinity(rule.Threshold.Value))
                    throw new ArgumentException($"{where}: RulBelow needs a threshold above 0 (cycles)");
                break;
            default:
                throw new ArgumentException($"{where}: unknown auto rule kind {rule.Kind}");
        }
    }

    private static void RequireSensor(string where, AutoRuleDefinition rule, ComponentMap map)
    {
        if (string.IsNullOrWhiteSpace(rule.Sensor) || !map.Sensors.Any(s => s.Id == rule.Sensor))
            throw new ArgumentException($"{where}: {rule.Kind} names sensor '{rule.Sensor}', which is not in the component map");
    }

    // ---- Walking ------------------------------------------------------------------------------------------------

    /// <summary>
    /// Starts a session for <paramref name="component"/> from the engine's latest assessment: freezes the facts, then
    /// auto-answers from the first node on, up to the first step that needs the technician (or a leaf).
    /// </summary>
    public TroubleshootingSession Start(EngineComponent component, EngineAssessment assessment) =>
        Start(component, TroubleshootingFacts.From(assessment));

    /// <summary>Same, from ready-made facts (tests and callers that already hold them).</summary>
    public TroubleshootingSession Start(EngineComponent component, TroubleshootingFacts facts)
    {
        ArgumentNullException.ThrowIfNull(facts);
        if (!_trees.TryGetValue(component, out var tree))
            throw new ArgumentException($"no tree for component {component}", nameof(component));

        return Walk(component, tree, facts, tree.Start, []);
    }

    /// <summary>
    /// Records the technician's answer to the pending step and walks on. <paramref name="nodeId"/>, when given, must be
    /// the pending node: it stops a stale or double-clicked answer from landing on the wrong question.
    /// Throws <see cref="InvalidOperationException"/> if the session is complete or <paramref name="nodeId"/> is not pending.
    /// </summary>
    public TroubleshootingSession Answer(TroubleshootingSession session, bool answer, string? nodeId = null)
    {
        ArgumentNullException.ThrowIfNull(session);
        if (session.Pending is not { } pending)
            throw new InvalidOperationException("the session is complete: there is no step to answer");
        if (nodeId is not null && nodeId != pending.NodeId)
            throw new InvalidOperationException($"step '{nodeId}' is not the pending step; the pending step is '{pending.NodeId}'");

        var tree = _trees[session.Component];
        var node = tree.Nodes[pending.NodeId];
        var steps = session.Steps.Append(
            new AnsweredStep(node.Id, node.Check!, node.Why!, node.Expected!, answer, AnswerSource.Technician, null)).ToList();

        return Walk(session.Component, tree, session.Facts, answer ? node.Yes! : node.No!, steps);
    }

    // Follows the tree from nodeId. A decision node with an auto rule that the facts can decide is answered by data and
    // the walk continues; the first node that cannot be decided becomes the pending step; a leaf ends the walk.
    // The tree has no loops (validated), so this terminates after at most NodeCount iterations.
    private static TroubleshootingSession Walk(
        EngineComponent component, Tree tree, TroubleshootingFacts facts, string nodeId, List<AnsweredStep> steps)
    {
        while (true)
        {
            var node = tree.Nodes[nodeId];

            if (node.IsLeaf)
            {
                return new TroubleshootingSession
                {
                    Component = component, Title = tree.Title, Facts = facts, Steps = steps,
                    Outcome = new TroubleshootingOutcome(node.Id, node.Action!, node.Urgency!.Value),
                };
            }

            if (node.Auto is { } rule && Evaluate(rule, facts) is { } result)
            {
                steps.Add(new AnsweredStep(node.Id, node.Check!, node.Why!, node.Expected!, result.Answer, AnswerSource.Data, result.Evidence));
                nodeId = result.Answer ? node.Yes! : node.No!;
                continue;
            }

            return new TroubleshootingSession
            {
                Component = component, Title = tree.Title, Facts = facts, Steps = steps,
                Pending = new PendingStep(node.Id, node.Check!, node.Why!, node.Expected!),
            };
        }
    }

    // ---- Auto-answering -----------------------------------------------------------------------------------------

    /// <summary>The verdict of an auto rule and the reading behind it, in words.</summary>
    /// <param name="Answer">True for yes.</param>
    /// <param name="Evidence">For example "T30 reads +2.8 std from its baseline (yes needs at least +2.0)".</param>
    public sealed record AutoResult(bool Answer, string Evidence);

    /// <summary>
    /// Decides a check from the facts, or returns null when the facts do not cover it (a sensor with no reading), in
    /// which case the technician is asked. Public so tests and the report can reuse the exact rule.
    /// </summary>
    public static AutoResult? Evaluate(AutoRuleDefinition rule, TroubleshootingFacts facts)
    {
        ArgumentNullException.ThrowIfNull(rule);
        ArgumentNullException.ThrowIfNull(facts);
        var inv = CultureInfo.InvariantCulture;

        switch (rule.Kind)
        {
            case AutoRuleKind.SensorAbove or AutoRuleKind.SensorBelow or AutoRuleKind.SensorShifted:
            {
                if (rule.Sensor is null || rule.Threshold is not { } t || !facts.SensorZ.TryGetValue(rule.Sensor, out var z))
                    return null;
                var name = Name(facts, rule.Sensor);
                var (yes, need) = rule.Kind switch
                {
                    AutoRuleKind.SensorAbove => (z >= t, $"at least +{t.ToString("0.0", inv)}"),
                    AutoRuleKind.SensorBelow => (z <= -t, $"at most -{t.ToString("0.0", inv)}"),
                    _ => (Math.Abs(z) >= t, $"an absolute value of at least {t.ToString("0.0", inv)}"),
                };
                return new AutoResult(yes, $"{name} reads {z.ToString("+0.0;-0.0;0.0", inv)} std from its own baseline (yes needs {need})");
            }

            case AutoRuleKind.AnomalyActive:
            {
                if (rule.Sensor is null) return null;
                var active = facts.AnomalySensors.Contains(rule.Sensor);
                return new AutoResult(active, $"{Name(facts, rule.Sensor)} has {(active ? "an active" : "no active")} anomaly");
            }

            case AutoRuleKind.ComponentNotHealthy:
            {
                if (rule.Component is not { } c || !facts.ComponentStatus.TryGetValue(c, out var status)) return null;
                return new AutoResult(status != HealthStatus.Healthy, $"indicative health of {c} is {status}");
            }

            case AutoRuleKind.RulBelow:
            {
                if (rule.Threshold is not { } t) return null;
                return new AutoResult(facts.Rul < t, $"predicted RUL is {facts.Rul.ToString("0.0", inv)} cycles (yes needs below {t.ToString("0.0", inv)})");
            }

            default:
                return null;
        }
    }

    // "T30 (s3)" when the symbol is known, else "s3".
    private static string Name(TroubleshootingFacts facts, string sensor) =>
        facts.Symbols.TryGetValue(sensor, out var symbol) ? $"{symbol} ({sensor})" : sensor;

    // A validated tree: its nodes by id.
    private sealed record Tree(string Title, string Start, Dictionary<string, NodeDefinition> Nodes);
}
