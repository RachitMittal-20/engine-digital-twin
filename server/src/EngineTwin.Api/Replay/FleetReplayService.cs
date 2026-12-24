using System.Diagnostics;
using EngineTwin.Api.Data;
using EngineTwin.Api.Inference;
using EngineTwin.Core.Features;
using EngineTwin.Core.Fleet;
using EngineTwin.Core.Health;
using EngineTwin.Core.Maintenance;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Options;

namespace EngineTwin.Api.Replay;

/// <summary>
/// The live loop (ADR-0017). At start it loads the C-MAPSS TEST set (ADR-0016), picks the staggered fleet
/// (ADR-0019) with the other test engines as its reserve (ADR-0021) and publishes the opening state, all before the host begins serving, so GET /api/fleet never sees an
/// empty fleet. Then, once per tick, it advances the <see cref="FleetSimulator"/> (one batched ONNX call), stores the
/// result in <see cref="FleetState"/> and pushes a compact snapshot, maintenance plan included (ADR-0034), to every SignalR client.
///
/// Engines that join (all of them at start, a replacement after a swap) arrive with cycles 1..start-1 back-filled in
/// one extra batched call (ADR-0024). That call goes to the untimed <see cref="OnnxRulPredictor"/>, so the latency
/// tracker behind GET /api/model keeps measuring the per-tick call only.
///
/// The tick interval is read after every tick, so POST /api/replay/speed takes effect on the next one.
/// </summary>
public sealed class FleetReplayService : BackgroundService
{
    private readonly ReplayOptions _replay;
    private readonly FleetOptions _fleet;
    private readonly ReplayClock _clock;
    private readonly FleetState _state;
    private readonly IHubContext<FleetHub, IFleetClient> _hub;
    private readonly TimedRulPredictor _predictor;
    private readonly OnnxRulPredictor _backfillPredictor;
    private readonly LatencyTracker _latency;
    private readonly FeatureBuilder _features;
    private readonly ComponentMap _map;
    private readonly AnomalyDetector _detector;
    private readonly HealthScorer _scorer;
    private readonly MaintenancePlanner _planner;
    private readonly TimeProvider _time;
    private readonly ILogger<FleetReplayService> _log;
    private FleetSimulator? _simulator;

    /// <summary>All dependencies come from the container (see Program.cs).</summary>
    public FleetReplayService(
        IOptions<ReplayOptions> replay,
        IOptions<FleetOptions> fleet,
        ReplayClock clock,
        FleetState state,
        IHubContext<FleetHub, IFleetClient> hub,
        TimedRulPredictor predictor,
        OnnxRulPredictor backfillPredictor,
        LatencyTracker latency,
        FeatureBuilder features,
        ComponentMap map,
        AnomalyDetector detector,
        HealthScorer scorer,
        MaintenancePlanner planner,
        TimeProvider time,
        ILogger<FleetReplayService> log)
    {
        _replay = replay.Value;
        _fleet = fleet.Value;
        _clock = clock;
        _state = state;
        _hub = hub;
        _predictor = predictor;
        _backfillPredictor = backfillPredictor;
        _latency = latency;
        _features = features;
        _map = map;
        _detector = detector;
        _scorer = scorer;
        _planner = planner;
        _time = time;
        _log = log;
    }

    /// <summary>
    /// Loads the data and publishes tick 0 BEFORE starting the loop. Runs inside host startup, so a missing data
    /// folder stops the app with a clear message instead of leaving an API that has no fleet.
    /// </summary>
    public override Task StartAsync(CancellationToken cancellationToken)
    {
        _replay.Validate();
        _fleet.Validate();

        var dataDirectory = ResolveDataDirectory(_replay.DataDirectory);
        var testFile = Path.Combine(dataDirectory, $"test_{_replay.Dataset}.txt");
        var rulFile = Path.Combine(dataDirectory, $"RUL_{_replay.Dataset}.txt");

        // TEST set only (ADR-0016): the model never trained on these engines.
        var histories = CmapssLoader.LoadFleet(testFile);
        var trueRul = CmapssLoader.LoadTrueRul(rulFile);
        var candidates = histories
            .Select(h => trueRul.TryGetValue(h.Unit, out var end)
                ? new EngineTrajectory(h.Unit, h, end)
                : throw new InvalidDataException($"{rulFile} has no RUL for engine {h.Unit} of {testFile}"))
            .ToArray();

        var slots = FleetSelector.Select(candidates, _fleet);

        // Every test engine that is not in the fleet is a possible replacement (ADR-0021).
        var inFleet = slots.Select(s => s.Trajectory.Unit).ToHashSet();
        var reserve = candidates.Where(c => !inFleet.Contains(c.Unit)).ToArray();
        _simulator = new FleetSimulator(slots, _map, _features, _predictor, _detector, _scorer, _planner, _fleet, reserve, _backfillPredictor);

        // Opening state plus the back-fill of all engines (ADR-0024), timed for the start-up log (docs/performance.md).
        var started = Stopwatch.GetTimestamp();
        var opening = _simulator.Start(_time.GetUtcNow());
        Publish(opening);
        var openingMs = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        _latency.Reset(); // the first ONNX call includes session warm-up; do not let it distort p95

        _log.LogInformation(
            "Opening fleet with back-fill: {Rows} history cycles for {Engines} engines scored in {Ms:F1} ms (one batched back-fill call, includes ONNX warm-up)",
            opening.Backfills.Sum(b => b.Points.Count), opening.Backfills.Count, openingMs);

        _log.LogInformation(
            "Replaying {Count} {Dataset} test engines ({Reserve} in reserve) from {Dir}; tick {Interval} ms at {Speed}x; opening mix: {Healthy} Healthy, {Watch} Watch, {Critical} Critical",
            slots.Count, _replay.Dataset, _simulator.ReserveCount, dataDirectory, _clock.BaseIntervalMs, _clock.Speed,
            _state.Snapshot!.Counts.Healthy, _state.Snapshot.Counts.Watch, _state.Snapshot.Counts.Critical);

        return base.StartAsync(cancellationToken);
    }

    /// <summary>The tick loop. A failing tick is logged and skipped so a demo keeps running.</summary>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(_clock.Interval);
        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                try
                {
                    var tick = _simulator!.Tick(_time.GetUtcNow());
                    var snapshot = Publish(tick);
                    if (tick.Backfills.Count > 0)
                        _log.LogDebug("Back-filled {Rows} cycles for joining engines {Units}",
                            tick.Backfills.Sum(b => b.Points.Count), string.Join(",", tick.Backfills.Select(b => b.Unit)));
                    await _hub.Clients.All.Snapshot(snapshot); // push the snapshot (engines + maintenance plan) to every dashboard
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    _log.LogError(ex, "Replay tick failed; skipping it");
                }

                timer.Period = _clock.Interval; // speed changes (POST /api/replay/speed) apply from the next tick
            }
        }
        catch (OperationCanceledException)
        {
            // Normal shutdown.
        }
    }

    // Maps and stores a tick; returns the snapshot DTO for broadcasting. The planner options give the snapshot's
    // maintenance block its margin and cycles-per-day (ADR-0034).
    private FleetSnapshotDto Publish(TickResult tick)
    {
        var snapshot = FleetMapper.ToSnapshot(tick, _clock.Speed, _clock.Interval.TotalMilliseconds, _planner.Options);
        _state.Publish(tick, snapshot);
        return snapshot;
    }

    /// <summary>
    /// The folder with test_FD003.txt, in this order: the configured one; cmapss/ beside the executable (the published
    /// package, ADR-0051); data/raw found by walking up from the executable (and from the working directory) to the
    /// repo root, which has both data/raw and ml/. The package folder is not called data/ because Windows ignores case
    /// and it would merge with Data/, where the component map lives.
    /// </summary>
    internal static string ResolveDataDirectory(string? configured, string? appDirectory = null)
    {
        var app = appDirectory ?? AppContext.BaseDirectory;
        if (!string.IsNullOrWhiteSpace(configured))
        {
            var full = Path.GetFullPath(Path.IsPathRooted(configured) ? configured : Path.Combine(app, configured));
            return Directory.Exists(full)
                ? full
                : throw new DirectoryNotFoundException($"Replay:DataDirectory '{full}' does not exist.");
        }

        var packaged = Path.Combine(app, "cmapss");
        if (Directory.Exists(packaged))
            return packaged;

        foreach (var start in new[] { app, Directory.GetCurrentDirectory() })
        {
            for (var dir = new DirectoryInfo(start); dir is not null; dir = dir.Parent)
            {
                var candidate = Path.Combine(dir.FullName, "data", "raw");
                if (Directory.Exists(candidate) && Directory.Exists(Path.Combine(dir.FullName, "ml")))
                    return candidate;
            }
        }

        throw new DirectoryNotFoundException(
            "C-MAPSS data not found. Put test_FD003.txt and RUL_FD003.txt in data/raw/ (docs/RUNNING.md), or set Replay:DataDirectory.");
    }
}
