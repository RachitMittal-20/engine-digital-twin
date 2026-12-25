using EngineTwin.Api.Config;
using EngineTwin.Api.Endpoints;
using EngineTwin.Api.Hosting;
using EngineTwin.Api.Inference;
using EngineTwin.Api.Replay;
using EngineTwin.Api.Reports;
using EngineTwin.Api.Troubleshooting;
using EngineTwin.Core.Features;
using EngineTwin.Core.Fleet;
using EngineTwin.Core.Health;
using EngineTwin.Core.Maintenance;
using EngineTwin.Core.Models;
using EngineTwin.Core.Prediction;
using EngineTwin.Core.Troubleshooting;

// Entry point of the ASP.NET Core minimal API. Step 2 wired the model, step 3 the health/anomaly/planner logic from Core.
// Step 4 added the live part: the replay service, the SignalR hub at /hubs/fleet and the REST endpoints.
// Step 5 adds guided troubleshooting (/api/troubleshoot) and the PDF report (/api/engines/{id}/report.pdf).
// Step 11 lets the published package serve the built web app and open it in a browser (Hosting/, ADR-0051).
// Step 14 lets a web app on another host call it: CORS by configuration (Hosting/CrossOrigin.cs, ADR-0055).
var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    // In the published package wwwroot/ and appsettings*.json sit beside the exe, so the app must look there even when
    // it is started from another folder. In a source checkout this is null and the usual default applies.
    ContentRootPath = WebUi.PackagedContentRoot(AppContext.BaseDirectory),
});

// Load the artifacts once at startup (from <output>/artifacts/, copied there by the csproj). Loading here,
// instead of lazily, means a missing or mismatched model stops the app at start with a clear message.
var paths = ArtifactPaths.Resolve(builder.Configuration[ArtifactPaths.ConfigKey]);
var spec = FeatureSpecLoader.Load(paths.SpecPath);

// The indicative component-to-sensor map (ADR-0011), validated against the spec's kept sensors right now,
// so a typo in components.json stops startup instead of producing silent wrong colours on the twin.
var componentMapPath = ComponentMapLoader.ResolvePath(builder.Configuration[ComponentMapLoader.ConfigKey]);
var componentMap = ComponentMapLoader.Load(componentMapPath, spec);

// The illustrative troubleshooting trees (ADR-0022), validated against the component map right now: a typo in a
// sensor id, a dangling "yes"/"no" target or a loop stops startup instead of breaking a session later.
var troubleshootingPath = TroubleshootingLoader.ResolvePath(builder.Configuration[TroubleshootingLoader.ConfigKey]);
var troubleshooting = TroubleshootingLoader.Load(troubleshootingPath, componentMap);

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
builder.Services.AddSingleton(componentMap);
builder.Services.AddSingleton(new AnomalyDetector(componentMap, anomalyOptions));
builder.Services.AddSingleton(new HealthScorer(componentMap, spec.RulCap, healthOptions));
builder.Services.AddSingleton(new MaintenancePlanner(plannerOptions));

// ---- Step 4: live replay -------------------------------------------------------------------------------------------
// "Replay" (timing, data folder) and "Fleet" (size, staggered starts, restart) are bound lazily through IOptions, so
// values set by tests or environment variables are seen. Validation runs when FleetReplayService starts.
builder.Services.AddOptions<ReplayOptions>().Bind(builder.Configuration.GetSection("Replay"));
builder.Services.AddOptions<FleetOptions>().Bind(builder.Configuration.GetSection("Fleet"));
builder.Services.AddSingleton(TimeProvider.System);                 // the one clock; tests can replace it
builder.Services.AddSingleton<ReplayClock>();                       // speed, shared by POST /api/replay/speed and the loop
builder.Services.AddSingleton<FleetState>();                        // latest state + last 500 cycles per engine (ADR-0024)
builder.Services.AddSingleton<LatencyTracker>();                    // rolling p50/p95 of the ONNX call
builder.Services.AddSingleton(sp => new TimedRulPredictor(          // the simulator's predictor: ONNX + Stopwatch
    sp.GetRequiredService<OnnxRulPredictor>(), sp.GetRequiredService<LatencyTracker>()));
builder.Services.AddSingleton(sp => MetricsDocument.Load(           // ml/artifacts/metrics.json for GET /api/model
    sp.GetRequiredService<ArtifactPaths>(), sp.GetRequiredService<ILoggerFactory>().CreateLogger("Metrics")));
builder.Services.AddHostedService<FleetReplayService>();

// ---- Step 5: guided troubleshooting and PDF reports ------------------------------------------------------------------
builder.Services.AddSingleton(troubleshooting);                     // the validated decision trees (Core)
builder.Services.AddSingleton<TroubleshootingSessionStore>();       // in-memory sessions, swept by age and count
ReportLicense.EnsureCommunity();                                    // QuestPDF Community licence; terms in Reports/ReportLicense.cs
builder.Services.AddSingleton<EngineReportBuilder>();               // lays out the one-engine PDF

builder.Services.AddSignalR();                                      // hub: /hubs/fleet (mapped below)

// OpenAPI document (ADR-0020). Served and browsable in Development only.
builder.Services.AddOpenApi();

// CORS: the deployed web app's origins when Cors:AllowedOrigins names any (ADR-0055), else the Vite dev server in
// Development (ADR-0020). With neither, no CORS policy exists at all, so browsers block cross-origin calls: the web app
// is then served from this origin (ADR-0001).
const string CorsPolicy = "WebApp";
var corsOrigins = CrossOrigin.Origins(builder.Configuration, builder.Environment.IsDevelopment()); // Hosting/CrossOrigin.cs
if (corsOrigins.Length > 0)
{
    builder.Services.AddCors(o => o.AddPolicy(CorsPolicy, p => p
        .WithOrigins(corsOrigins)
        .AllowAnyHeader()
        .AllowAnyMethod()
        .AllowCredentials())); // SignalR's negotiate call sends credentials; that requires explicit origins, never "*"
}

var app = builder.Build();

// Build the predictor now, not on the first request, so startup fails if the model cannot load.
var predictor = app.Services.GetRequiredService<OnnxRulPredictor>();
app.Logger.LogInformation("Loaded {Model} ({Type}, {Count} features) from {Path}",
    spec.Model.File, spec.Model.Type, spec.FeatureCount, predictor.ModelPath);
app.Logger.LogInformation("Loaded troubleshooting trees ({Trees} trees) from {Path}", Enum.GetValues<EngineComponent>().Length, troubleshootingPath);
app.Logger.LogInformation("Loaded component map ({Components} components, {Sensors} sensors) from {Path}",
    componentMap.Components.Count, componentMap.Sensors.Count, componentMapPath);

var hasWebUi = WebUi.IsPresent(app.Environment);                    // true in the package, false from source (Vite serves it)

if (corsOrigins.Length > 0)
    app.UseCors(CorsPolicy);                                        // before the endpoints, so it also answers preflights

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();                                               // GET /openapi/v1.json
    app.UseSwaggerUI(o => o.SwaggerEndpoint("/openapi/v1.json", "Engine Twin API v1")); // GET /swagger
    if (!hasWebUi)
        app.MapGet("/", () => Results.Redirect("/swagger")).ExcludeFromDescription();
}

// GET /health: liveness plus a summary of the loaded model and component map, for Render's health check, the release
// smoke test and tools/perf. Checked by HealthEndpointTests.
app.MapGet("/health", (FeatureSpec s, FeatureBuilder fb, ComponentMap map) => Results.Ok(new
{
    status = "ok",
    model = s.Model.File,
    modelType = s.Model.Type,
    featureCount = fb.FeatureCount,
    window = s.Window,
    rulCap = s.RulCap,
    components = map.Components.Count,
})).WithTags("Health");

// GET /api/ping: the same "is this the API" answer for the web app's waking screen (checkPing in web/src/api/client.ts).
// Apart from /health because ad and tracker blockers refuse a cross-origin request to onrender.com/health (ADR-0055).
app.MapGet("/api/ping", () => Results.Ok(new { status = "ok" })).WithTags("Health");

app.MapFleetApi();                                                  // /api/... (Endpoints/FleetEndpoints.cs)
app.MapTroubleshootApi();                                           // /api/troubleshoot/... (Endpoints/TroubleshootEndpoints.cs)
app.MapReportApi();                                                 // /api/engines/{id}/report.pdf (Endpoints/ReportEndpoints.cs)
app.MapHub<FleetHub>("/hubs/fleet");                                // live snapshots (Replay/FleetHub.cs)

if (hasWebUi)
    app.MapWebUi();                                                 // static files and the SPA fallback (Hosting/WebUi.cs)

if (app.Environment.IsProduction())                                 // log the address; on Windows also open it
    app.Lifetime.ApplicationStarted.Register(() => BrowserLaunch.OnStarted(app, hasWebUi));

app.Run();

/// <summary>Made public so EngineTwin.Tests can host the app in memory with WebApplicationFactory&lt;Program&gt;.</summary>
public partial class Program;
