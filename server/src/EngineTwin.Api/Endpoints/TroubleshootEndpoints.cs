using EngineTwin.Api.Replay;
using EngineTwin.Api.Troubleshooting;
using EngineTwin.Core.Health;
using EngineTwin.Core.Troubleshooting;
using Microsoft.AspNetCore.Http.HttpResults;

namespace EngineTwin.Api.Endpoints;

/// <summary>
/// Guided troubleshooting under /api/troubleshoot (ADR-0022). GET starts a session for one engine and one component:
/// the engine walks the component's tree and answers every step the live sensor data can answer. POST answers the step
/// that is left, and the walk continues the same way until a leaf is reached. Sessions live in
/// <see cref="TroubleshootingSessionStore"/>. Mapped in Program.cs next to the fleet endpoints.
/// </summary>
public static class TroubleshootEndpoints
{
    /// <summary>Registers the endpoints under the "Troubleshooting" tag.</summary>
    public static IEndpointRouteBuilder MapTroubleshootApi(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api/troubleshoot").WithTags("Troubleshooting");

        // GET /api/troubleshoot/{engineId}/{component}: starts a session. A GET that creates state is unusual; it is a
        // GET because the brief asks for one and because nothing outside the session store changes (ADR-0022).
        api.MapGet("/{engineId:int}/{component}",
                Results<Ok<TroubleshootSessionDto>, NotFound<string>, BadRequest<string>> (
                    int engineId, string component, FleetState state, TroubleshootingEngine engine, TroubleshootingSessionStore store) =>
                {
                    if (!TryParseComponent(component, out var parsed))
                        return TypedResults.BadRequest($"unknown component '{component}'; use one of {string.Join(", ", Enum.GetNames<EngineComponent>())}");
                    if (state.Engine(engineId) is not { } e)
                        return TypedResults.NotFound($"engine {engineId} not found");

                    // The facts are frozen from the engine's latest assessment: every auto-answer is "as of cycle N".
                    var stored = store.Add(engineId, engine.Start(parsed, e.Assessment));
                    return TypedResults.Ok(TroubleshootMapper.ToDto(stored, engine.Disclaimer));
                })
            .WithName("StartTroubleshooting")
            .WithSummary("Start a guided troubleshooting session for one component of one engine. Steps that live sensor data can answer are answered for you. Illustrative content, not an OEM procedure.");

        // POST /api/troubleshoot/{sessionId}/answer {"answer":"yes","nodeId":"hpc-6"}
        api.MapPost("/{sessionId}/answer",
                Results<Ok<TroubleshootSessionDto>, NotFound<string>, BadRequest<string>, Conflict<string>> (
                    string sessionId, AnswerRequest body, TroubleshootingEngine engine, TroubleshootingSessionStore store) =>
                {
                    if (!TryParseAnswer(body.Answer, out var answer))
                        return TypedResults.BadRequest("answer must be \"yes\" or \"no\"");
                    try
                    {
                        var updated = store.Update(sessionId, s => engine.Answer(s, answer, body.NodeId));
                        return updated is null
                            ? TypedResults.NotFound($"session '{sessionId}' not found (it may have expired)")
                            : TypedResults.Ok(TroubleshootMapper.ToDto(updated, engine.Disclaimer));
                    }
                    catch (InvalidOperationException ex) // complete already, or answering a step that is not the pending one
                    {
                        return TypedResults.Conflict(ex.Message);
                    }
                })
            .WithName("AnswerTroubleshooting")
            .WithSummary("Answer the pending step of a session with yes or no. The walk then continues through any steps the data can answer.");

        return app;
    }

    // Case-insensitive, names only: "hpc", "Hpc", "HPC". Numbers are refused (Enum.TryParse would accept "3").
    private static bool TryParseComponent(string text, out EngineComponent component) =>
        Enum.TryParse(text, ignoreCase: true, out component) && Enum.IsDefined(component) && !int.TryParse(text, out _);

    private static bool TryParseAnswer(string? text, out bool answer)
    {
        answer = false;
        switch (text?.Trim().ToLowerInvariant())
        {
            case "yes": answer = true; return true;
            case "no": return true;
            default: return false;
        }
    }
}
