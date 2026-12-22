using EngineTwin.Core.Health;

namespace EngineTwin.Core.Troubleshooting;

/// <summary>
/// The raw contents of EngineTwin.Api/Data/troubleshooting.json, before validation (ADR-0022). EngineTwin.Api.Config.
/// TroubleshootingLoader deserialises the file into this record (camelCase JSON keys), and
/// <see cref="TroubleshootingEngine.Create"/> validates it. Core never reads the file itself (project rule: no I/O in Core).
/// </summary>
public sealed record TroubleshootingDefinition
{
    /// <summary>"disclaimer": must say the content is illustrative. Shown with every session (project rule: label heuristics).</summary>
    public required string Disclaimer { get; init; }

    /// <summary>"trees": exactly one per <see cref="EngineComponent"/>.</summary>
    public required IReadOnlyList<TreeDefinition> Trees { get; init; }
}

/// <summary>One decision tree: the checks for ONE component.</summary>
public sealed record TreeDefinition
{
    /// <summary>"component": the enum name ("Fan", "Lpc", "Hpc", "Combustor", "Hpt", "Lpt", "Nozzle").</summary>
    public required EngineComponent Component { get; init; }

    /// <summary>"title": what the tree is for, shown at the top of a session.</summary>
    public required string Title { get; init; }

    /// <summary>"start": id of the first node.</summary>
    public required string Start { get; init; }

    /// <summary>"nodes": decision nodes and leaves, in any order. Every node must be reachable from <see cref="Start"/>.</summary>
    public required IReadOnlyList<NodeDefinition> Nodes { get; init; }
}

/// <summary>
/// One node. A DECISION node has <see cref="Check"/>, <see cref="Why"/>, <see cref="Expected"/>, <see cref="Yes"/> and
/// <see cref="No"/>, and may have an <see cref="Auto"/> rule. A LEAF has <see cref="Action"/> and <see cref="Urgency"/>
/// and nothing else.
/// </summary>
public sealed record NodeDefinition
{
    /// <summary>"id": unique inside its tree.</summary>
    public required string Id { get; init; }

    /// <summary>"check": the question or check, phrased so that "yes" and "no" are clear. Decision nodes only.</summary>
    public string? Check { get; init; }

    /// <summary>"why": why the step matters. Decision nodes only.</summary>
    public string? Why { get; init; }

    /// <summary>"expected": what is typically observed if this part IS the problem. Decision nodes only.</summary>
    public string? Expected { get; init; }

    /// <summary>"auto": when the live sensor data can answer the check, how. Absent = only the technician can answer.</summary>
    public AutoRuleDefinition? Auto { get; init; }

    /// <summary>"yes": id of the next node when the answer is yes.</summary>
    public string? Yes { get; init; }

    /// <summary>"no": id of the next node when the answer is no.</summary>
    public string? No { get; init; }

    /// <summary>"action": the recommended action of a leaf.</summary>
    public string? Action { get; init; }

    /// <summary>"urgency": how urgent the leaf's action is. Leaves only.</summary>
    public TroubleshootingUrgency? Urgency { get; init; }

    /// <summary>True for a leaf (it has an action).</summary>
    public bool IsLeaf => Action is not null;
}

/// <summary>How urgent the recommended action of a leaf is.</summary>
public enum TroubleshootingUrgency
{
    /// <summary>Nothing found: keep watching the trend.</summary>
    Monitor,

    /// <summary>Plan an inspection at the next opportunity.</summary>
    Inspect,

    /// <summary>A fault is likely: plan the repair.</summary>
    Service,
}

/// <summary>How a check can be answered from live data (the vocabulary of "auto" rules).</summary>
public enum AutoRuleKind
{
    /// <summary>Yes when the sensor's smoothed z-score is at least +Threshold (the sensor reads ABOVE its own baseline).</summary>
    SensorAbove,

    /// <summary>Yes when the sensor's smoothed z-score is at most -Threshold (BELOW its own baseline).</summary>
    SensorBelow,

    /// <summary>Yes when the sensor's smoothed |z| is at least Threshold, in either direction.</summary>
    SensorShifted,

    /// <summary>Yes when the anomaly detector has an active anomaly on the sensor (ADR-0012).</summary>
    AnomalyActive,

    /// <summary>Yes when the component's indicative health is Watch or Critical (ADR-0013).</summary>
    ComponentNotHealthy,

    /// <summary>Yes when the predicted RUL is below Threshold cycles.</summary>
    RulBelow,
}

/// <summary>An "auto" rule as written in the JSON. Which fields are needed depends on <see cref="Kind"/>.</summary>
public sealed record AutoRuleDefinition
{
    /// <summary>"kind": see <see cref="AutoRuleKind"/>.</summary>
    public required AutoRuleKind Kind { get; init; }

    /// <summary>"sensor": "s3". For the three Sensor* kinds and AnomalyActive.</summary>
    public string? Sensor { get; init; }

    /// <summary>"component": for ComponentNotHealthy.</summary>
    public EngineComponent? Component { get; init; }

    /// <summary>"threshold": z-score in baseline standard deviations for the Sensor* kinds (positive); cycles for RulBelow.</summary>
    public double? Threshold { get; init; }
}
