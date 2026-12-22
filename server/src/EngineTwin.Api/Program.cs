using EngineTwin.Api.Config;
using EngineTwin.Api.Inference;
using EngineTwin.Core.Features;
using EngineTwin.Core.Health;
using EngineTwin.Core.Maintenance;
using EngineTwin.Core.Models;
using EngineTwin.Core.Prediction;

// Entry point of the ASP.NET Core minimal API. Step 2 wires up the model; step 3 adds the health, anomaly and planner
// logic from Core. The replay, SignalR hub and REST endpoints follow in step 4.
var builder = WebApplication.CreateBuilder(args);

// Load the artifacts once at startup (from <output>/artifacts/, copied there by the csproj). Loading here,
// instead of lazily, means a missing or mismatched model stops the app at start with a clear message.
var paths = ArtifactPaths.Resolve(builder.Configuration[ArtifactPaths.ConfigKey]);
var spec = FeatureSpecLoader.Load(paths.SpecPath);

// The indicative component-to-sensor map (ADR-0011), validated against the spec's kept sensors right now,
// so a typo in components.json stops startup instead of producing silent wrong colours on the twin.
var componentMapPath = ComponentMapLoader.ResolvePath(builder.Configuration[ComponentMapLoader.ConfigKey]);
var componentMap = ComponentMapLoader.Load(componentMapPath, spec);

// Rule settings: defaults live in the Core options records (ADR-0012..0014); appsettings may override them.
var anomalyOptions = builder.Configuration.GetSection("Anomaly").Get<AnomalyOptions>() ?? new AnomalyOptions();
var healthOptions = builder.Configuration.GetSection("Health").Get<HealthOptions>() ?? new HealthOptions();
var plannerOptions = builder.Configuration.GetSection("Planner").Get<PlannerOptions>() ?? new PlannerOptions();

builder.Services.AddSingleton(paths);
builder.Services.AddSingleton(spec);                                // feature contract, shared by Core services
builder.Services.AddSingleton<FeatureBuilder>();                    // pure Core logic, receives the spec object
builder.Services.AddSingleton<OnnxRulPredictor>(_ =>                // ONE InferenceSession for the whole process
    new OnnxRulPredictor(spec, paths.ModelPath(spec.Model.File)));
builder.Services.AddSingleton<IRulPredictor>(sp => sp.GetRequiredService<OnnxRulPredictor>());

// Step 3 Core services. All stateless after construction; their constructors validate the options (fail fast).
// Used by the replay service and the REST endpoints in step 4.
builder.Services.AddSingleton(componentMap);
builder.Services.AddSingleton(new AnomalyDetector(componentMap, anomalyOptions));
builder.Services.AddSingleton(new HealthScorer(componentMap, spec.RulCap, healthOptions));
builder.Services.AddSingleton(new MaintenancePlanner(plannerOptions));

var app = builder.Build();

// Build the predictor now, not on the first request, so startup fails if the model cannot load.
var predictor = app.Services.GetRequiredService<OnnxRulPredictor>();
app.Logger.LogInformation("Loaded {Model} ({Type}, {Count} features) from {Path}",
    spec.Model.File, spec.Model.Type, spec.FeatureCount, predictor.ModelPath);
app.Logger.LogInformation("Loaded component map ({Components} components, {Sensors} sensors) from {Path}",
    componentMap.Components.Count, componentMap.Sensors.Count, componentMapPath);

// GET /health: liveness plus a summary of the loaded model and component map. Checked by HealthEndpointTests.
app.MapGet("/health", (FeatureSpec s, FeatureBuilder fb, ComponentMap map) => Results.Ok(new
{
    status = "ok",
    model = s.Model.File,
    modelType = s.Model.Type,
    featureCount = fb.FeatureCount,
    window = s.Window,
    rulCap = s.RulCap,
    components = map.Components.Count,
}));

app.Run();

/// <summary>Made public so EngineTwin.Tests can host the app in memory with WebApplicationFactory&lt;Program&gt;.</summary>
public partial class Program;
