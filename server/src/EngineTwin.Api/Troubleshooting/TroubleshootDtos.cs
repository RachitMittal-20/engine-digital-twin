using EngineTwin.Core.Troubleshooting;

namespace EngineTwin.Api.Troubleshooting;

// Wire shapes of the troubleshooting endpoints (ADR-0022). Plain records with string enums, so the TypeScript client can
// mirror them one to one. camelCase on the wire (the ASP.NET Core default). Built by TroubleshootMapper.

/// <summary>A troubleshooting session: what the data already answered, what is still open and, at the end, the action.</summary>
/// <param name="SessionId">Opaque id; use it in POST /api/troubleshoot/{sessionId}/answer.</param>
/// <param name="EngineId">The engine.</param>
/// <param name="Component">Component id ("Hpc").</param>
/// <param name="Title">What the tree is for.</param>
/// <param name="Status">"InProgress" or "Complete".</param>
/// <param name="AsOfCycle">The engine cycle the auto-answers describe. Frozen for the session.</param>
/// <param name="AutoAnswered">How many steps the data answered, so the technician did not have to.</param>
/// <param name="Disclaimer">Says the content is illustrative, not an OEM procedure. Show it with the session.</param>
/// <param name="Steps">Answered steps, in order.</param>
/// <param name="Pending">The step waiting for the technician; null when complete.</param>
/// <param name="Outcome">The recommended action; null while in progress.</param>
public sealed record TroubleshootSessionDto(
    string SessionId,
    int EngineId,
    string Component,
    string Title,
    string Status,
    int AsOfCycle,
    int AutoAnswered,
    string Disclaimer,
    IReadOnlyList<StepDto> Steps,
    PendingStepDto? Pending,
    OutcomeDto? Outcome);

/// <summary>One answered step.</summary>
/// <param name="NodeId">Node id.</param>
/// <param name="Check">The question.</param>
/// <param name="Why">Why it matters.</param>
/// <param name="Expected">What is typically seen if this part is the problem.</param>
/// <param name="Answer">"yes" or "no".</param>
/// <param name="Source">"Data" (answered from live sensors) or "Technician".</param>
/// <param name="Evidence">For a Data answer, the reading behind it; null otherwise.</param>
public sealed record StepDto(string NodeId, string Check, string Why, string Expected, string Answer, string Source, string? Evidence);

/// <summary>The step waiting for an answer.</summary>
public sealed record PendingStepDto(string NodeId, string Check, string Why, string Expected);

/// <summary>The end of the walk.</summary>
/// <param name="NodeId">The leaf reached.</param>
/// <param name="Action">What to do.</param>
/// <param name="Urgency">"Monitor", "Inspect" or "Service".</param>
public sealed record OutcomeDto(string NodeId, string Action, string Urgency);

/// <summary>POST /api/troubleshoot/{sessionId}/answer body.</summary>
/// <param name="Answer">"yes" or "no" (any case).</param>
/// <param name="NodeId">Optional: the step being answered. If given and not the pending step, the answer is refused with 409.</param>
public sealed record AnswerRequest(string? Answer, string? NodeId);

/// <summary>Converts Core sessions to wire DTOs.</summary>
public static class TroubleshootMapper
{
    /// <summary>The DTO of a stored session, with the file's disclaimer.</summary>
    public static TroubleshootSessionDto ToDto(StoredSession stored, string disclaimer)
    {
        var s = stored.Session;
        return new TroubleshootSessionDto(
            stored.Id, stored.EngineId, s.Component.ToString(), s.Title,
            s.IsComplete ? "Complete" : "InProgress", s.Facts.Cycle, s.AutoAnswered, disclaimer,
            s.Steps.Select(x => new StepDto(x.NodeId, x.Check, x.Why, x.Expected, x.Answer ? "yes" : "no", x.Source.ToString(), x.Evidence)).ToArray(),
            s.Pending is { } p ? new PendingStepDto(p.NodeId, p.Check, p.Why, p.Expected) : null,
            s.Outcome is { } o ? new OutcomeDto(o.NodeId, o.Action, o.Urgency.ToString()) : null);
    }
}
