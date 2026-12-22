using EngineTwin.Api.Config;
using EngineTwin.Api.Inference;
using EngineTwin.Core.Features;
using EngineTwin.Core.Models;
using EngineTwin.Core.Prediction;

// Entry point of the ASP.NET Core minimal API. Step 2 wires up the model; the replay, SignalR hub and REST endpoints
// follow in later steps.
var builder = WebApplication.CreateBuilder(args);

// Load the artifacts once at startup (from <output>/artifacts/, copied there by the csproj). Loading here,
// instead of lazily, means a missing or mismatched model stops the app at start with a clear message.
var paths = ArtifactPaths.Resolve(builder.Configuration[ArtifactPaths.ConfigKey]);
var spec = FeatureSpecLoader.Load(paths.SpecPath);

builder.Services.AddSingleton(paths);
builder.Services.AddSingleton(spec);                                // feature contract, shared by Core services
builder.Services.AddSingleton<FeatureBuilder>();                    // pure Core logic, receives the spec object
builder.Services.AddSingleton<OnnxRulPredictor>(_ =>                // ONE InferenceSession for the whole process
    new OnnxRulPredictor(spec, paths.ModelPath(spec.Model.File)));
builder.Services.AddSingleton<IRulPredictor>(sp => sp.GetRequiredService<OnnxRulPredictor>());

var app = builder.Build();

// Build the predictor now, not on the first request, so startup fails if the model cannot load.
var predictor = app.Services.GetRequiredService<OnnxRulPredictor>();
app.Logger.LogInformation("Loaded {Model} ({Type}, {Count} features) from {Path}",
    spec.Model.File, spec.Model.Type, spec.FeatureCount, predictor.ModelPath);

// GET /health: liveness plus a summary of the loaded model. Checked by HealthEndpointTests.
app.MapGet("/health", (FeatureSpec s, FeatureBuilder fb) => Results.Ok(new
{
    status = "ok",
    model = s.Model.File,
    modelType = s.Model.Type,
    featureCount = fb.FeatureCount,
    window = s.Window,
    rulCap = s.RulCap,
}));

app.Run();

/// <summary>Made public so EngineTwin.Tests can host the app in memory with WebApplicationFactory&lt;Program&gt;.</summary>
public partial class Program;
