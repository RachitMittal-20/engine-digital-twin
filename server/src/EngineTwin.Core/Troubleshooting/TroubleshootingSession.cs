using EngineTwin.Core.Health;

namespace EngineTwin.Core.Troubleshooting;

/// <summary>Who supplied the answer of a step.</summary>
public enum AnswerSource
{
    /// <summary>Worked out by the engine from live sensor data.</summary>
    Data,

    /// <summary>Given by the technician.</summary>
    Technician,
}

/// <summary>One answered step of a session.</summary>
/// <param name="NodeId">Node answered.</param>
/// <param name="Check">The question, copied from the tree.</param>
/// <param name="Why">Why the step matters.</param>
/// <param name="Expected">The expected observation if this part is the problem.</param>
/// <param name="Answer">True for yes.</param>
/// <param name="Source">Data (auto-answered) or Technician.</param>
/// <param name="Evidence">For a Data answer: the reading that decided it, in words. Null for a technician's answer.</param>
public sealed record AnsweredStep(string NodeId, string Check, string Why, string Expected, bool Answer, AnswerSource Source, string? Evidence);

/// <summary>The end of a walk: the leaf that was reached.</summary>
/// <param name="NodeId">The leaf.</param>
/// <param name="Action">The recommended action.</param>
/// <param name="Urgency">How urgent it is.</param>
public sealed record TroubleshootingOutcome(string NodeId, string Action, TroubleshootingUrgency Urgency);

/// <summary>The step that is waiting for the technician.</summary>
/// <param name="NodeId">Node id.</param>
/// <param name="Check">The question.</param>
/// <param name="Why">Why it matters.</param>
/// <param name="Expected">The expected observation if this part is the problem.</param>
public sealed record PendingStep(string NodeId, string Check, string Why, string Expected);

/// <summary>
/// The state of one walk through one tree. Immutable: <see cref="TroubleshootingEngine.Answer"/> returns the next
/// state, so a session can be stored, compared or replayed in a test. Created by <c>TroubleshootingEngine.Start</c>.
/// The Api keeps sessions in memory and gives them an id (it owns identity and time; Core has neither).
/// </summary>
public sealed record TroubleshootingSession
{
    /// <summary>The component the walk is about.</summary>
    public required EngineComponent Component { get; init; }

    /// <summary>The tree's title.</summary>
    public required string Title { get; init; }

    /// <summary>The live data the auto-answers used, frozen at the start.</summary>
    public required TroubleshootingFacts Facts { get; init; }

    /// <summary>Every answered step, in order: auto-answered and technician-answered.</summary>
    public required IReadOnlyList<AnsweredStep> Steps { get; init; }

    /// <summary>The step waiting for the technician, or null when the walk is complete.</summary>
    public PendingStep? Pending { get; init; }

    /// <summary>The leaf reached, or null while the walk is still open.</summary>
    public TroubleshootingOutcome? Outcome { get; init; }

    /// <summary>True once a leaf is reached.</summary>
    public bool IsComplete => Outcome is not null;

    /// <summary>How many steps the data answered, so the technician did not have to.</summary>
    public int AutoAnswered => Steps.Count(s => s.Source == AnswerSource.Data);
}
