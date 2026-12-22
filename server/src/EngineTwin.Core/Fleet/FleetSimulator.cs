using EngineTwin.Core.Features;
using EngineTwin.Core.Health;
using EngineTwin.Core.Maintenance;
using EngineTwin.Core.Models;
using EngineTwin.Core.Prediction;

namespace EngineTwin.Core.Fleet;

/// <summary>Where an engine is in its replay life.</summary>
public enum EnginePhase
{
    /// <summary>Advancing one cycle per tick.</summary>
    Running,

    /// <summary>Reached the end of its test trajectory; waits a few ticks, then restarts from early cycles (ADR-0017).</summary>
    Serviced,
}

/// <summary>Everything the API knows about one engine after a tick. Immutable, so it can be shared between threads.</summary>
/// <param name="Assessment">Health, RUL, components and active anomalies at <see cref="Cycle"/>. For a Serviced engine: the last assessment before service.</param>
/// <param name="Phase">Running or Serviced.</param>
/// <param name="Lifecycle">1 for the first pass through the trajectory, 2 after the first service, and so on.</param>
/// <param name="TotalCycles">Length of the engine's test trajectory.</param>
/// <param name="TrueRul">Ground-truth RUL at this cycle, from RUL_FD003.txt. For charts only; the model never sees it.</param>
/// <param name="NewAnomalies">Anomalies raised at this tick only (empty most ticks).</param>
/// <param name="Reading">The raw sensor row of this cycle.</param>
public sealed record EngineState(
    EngineAssessment Assessment,
    EnginePhase Phase,
    int Lifecycle,
    int TotalCycles,
    double TrueRul,
    IReadOnlyList<AnomalyEvent> NewAnomalies,
    SensorReading Reading)
{
    /// <summary>Engine id.</summary>
    public int Unit => Assessment.Unit;

    /// <summary>Latest cycle.</summary>
    public int Cycle => Assessment.Cycle;
}

/// <summary>The fleet after one tick.</summary>
/// <param name="Tick">0 for the opening state, then 1, 2, ...</param>
/// <param name="Time">The 'now' passed in by the caller (also used for service dates).</param>
/// <param name="Engines">One state per engine, in engine-id order.</param>
/// <param name="Plan">Ranked service schedule over the engines that are Running (Serviced engines are not planned).</param>
public sealed record TickResult(long Tick, DateTimeOffset Time, IReadOnlyList<EngineState> Engines, IReadOnlyList<ServiceRecommendation> Plan);

/// <summary>
/// The replay brain (ADR-0017): holds every engine's position and advances the whole fleet one cycle per
/// <see cref="Tick"/>. Per tick it builds features for each running engine, makes ONE batched call to
/// <see cref="IRulPredictor.PredictBatch"/>, then updates health, anomalies and the maintenance plan.
///
/// Pure with respect to I/O: the clock arrives as an argument, data arrives as <see cref="FleetSlot"/>s, and the model is
/// an interface. Not thread-safe: FleetReplayService calls it from its single tick loop only; readers use FleetState.
/// </summary>
public sealed class FleetSimulator
{
    private readonly FeatureBuilder _features;
    private readonly IRulPredictor _predictor;
    private readonly AnomalyDetector _detector;
    private readonly HealthScorer _scorer;
    private readonly MaintenancePlanner _planner;
    private readonly FleetOptions _options;
    private readonly List<EngineRun> _runs;
    private long _tick = -1;

    /// <summary>Builds the simulator. Nothing is predicted until <see cref="Start"/>.</summary>
    public FleetSimulator(
        IReadOnlyList<FleetSlot> slots,
        ComponentMap map,
        FeatureBuilder features,
        IRulPredictor predictor,
        AnomalyDetector detector,
        HealthScorer scorer,
        MaintenancePlanner planner,
        FleetOptions options)
    {
        ArgumentNullException.ThrowIfNull(slots);
        ArgumentNullException.ThrowIfNull(map);
        _features = features ?? throw new ArgumentNullException(nameof(features));
        _predictor = predictor ?? throw new ArgumentNullException(nameof(predictor));
        _detector = detector ?? throw new ArgumentNullException(nameof(detector));
        _scorer = scorer ?? throw new ArgumentNullException(nameof(scorer));
        _planner = planner ?? throw new ArgumentNullException(nameof(planner));
        _options = options ?? throw new ArgumentNullException(nameof(options));
        _options.Validate();
        if (slots.Count == 0)
            throw new ArgumentException("a fleet needs at least one engine", nameof(slots));

        _runs = slots.OrderBy(s => s.Trajectory.Unit).Select(s => new EngineRun(s, map)).ToList();
    }

    /// <summary>Number of engines.</summary>
    public int EngineCount => _runs.Count;

    /// <summary>
    /// Opens the replay: every engine at its staggered start cycle, evaluated once, nobody advanced. Returns tick 0.
    /// Call exactly once, before <see cref="Tick"/>.
    /// </summary>
    public TickResult Start(DateTimeOffset now)
    {
        if (_tick >= 0)
            throw new InvalidOperationException("the simulator was already started");
        _tick = 0;
        foreach (var run in _runs)
            run.BeginAt(run.Slot.StartCycle, _detector);
        return Evaluate(now, _runs.ToList(), new Dictionary<int, IReadOnlyList<AnomalyEvent>>());
    }

    /// <summary>
    /// Advances the fleet by one cycle. Running engines move forward (or become Serviced at the end of their
    /// trajectory); Serviced engines count down their pause and restart from <see cref="FleetOptions.RestartCycle"/>.
    /// </summary>
    public TickResult Tick(DateTimeOffset now)
    {
        if (_tick < 0)
            throw new InvalidOperationException("call Start before Tick");
        _tick++;

        var toEvaluate = new List<EngineRun>(_runs.Count);
        var raised = new Dictionary<int, IReadOnlyList<AnomalyEvent>>();

        foreach (var run in _runs)
        {
            if (run.Phase == EnginePhase.Serviced)
            {
                if (--run.PauseLeft > 0)
                    continue; // still waiting; keeps its last (Serviced) state

                run.Lifecycle++;
                run.BeginAt(_options.RestartCycle, _detector); // early cycles again, fresh anomaly state
                toEvaluate.Add(run);
                continue;
            }

            if (run.Count >= run.Length)
            {
                // Past the last recorded cycle: the engine is serviced. Keep the last numbers, drop "new" anomalies.
                run.Phase = EnginePhase.Serviced;
                run.PauseLeft = _options.ServicedPauseTicks;
                run.State = run.State! with { Phase = EnginePhase.Serviced, NewAnomalies = [] };
                continue;
            }

            run.Count++;
            var events = run.Tracker!.Observe(run.Slot.Trajectory.Full.Readings[run.Count - 1]);
            if (events.Count > 0)
                raised[run.Unit] = events;
            toEvaluate.Add(run);
        }

        return Evaluate(now, toEvaluate, raised);
    }

    // Recomputes the state of the given runs with one batched prediction, then plans over every running engine.
    private TickResult Evaluate(DateTimeOffset now, List<EngineRun> runs, Dictionary<int, IReadOnlyList<AnomalyEvent>> raised)
    {
        if (runs.Count > 0)
        {
            var histories = runs.Select(r => r.Slot.Trajectory.Full.Take(r.Count)).ToArray();
            var vectors = histories.Select(_features.Build).ToArray();

            // THE one model call of this tick (ADR-0017): all engines that moved, in a single [N, 64] batch.
            var predictions = _predictor.PredictBatch(vectors);
            if (predictions.Count != runs.Count)
                throw new InvalidOperationException($"predictor returned {predictions.Count} results for {runs.Count} engines");

            for (var i = 0; i < runs.Count; i++)
            {
                var run = runs[i];
                var assessment = _scorer.Assess(histories[i], run.Baseline!, predictions[i], run.Tracker!.Active);
                run.State = new EngineState(
                    assessment, EnginePhase.Running, run.Lifecycle, run.Length,
                    run.Slot.Trajectory.TrueRulAt(run.Count),
                    raised.TryGetValue(run.Unit, out var events) ? events : [],
                    histories[i].Readings[^1]);
            }
        }

        var engines = _runs.Select(r => r.State!).ToArray();
        var plan = _planner.Plan(engines.Where(e => e.Phase == EnginePhase.Running).Select(e => e.Assessment).ToArray(), now);
        return new TickResult(_tick, now, engines, plan);
    }

    // Mutable per-engine bookkeeping. Private: only the tick loop touches it.
    private sealed class EngineRun
    {
        private readonly ComponentMap _map;

        public EngineRun(FleetSlot slot, ComponentMap map)
        {
            Slot = slot;
            _map = map;
        }

        public FleetSlot Slot { get; }
        public int Unit => Slot.Trajectory.Unit;
        public int Length => Slot.Trajectory.Length;
        public int Count { get; set; }
        public int Lifecycle { get; set; } = 1;
        public EnginePhase Phase { get; set; } = EnginePhase.Running;
        public int PauseLeft { get; set; }
        public BaselineProfile? Baseline { get; private set; }
        public AnomalyTracker? Tracker { get; private set; }
        public EngineState? State { get; set; }

        // Puts the engine at <count> recorded cycles. The baseline always comes from cycles 1..20 of the trajectory
        // (the healthy early life); the tracker replays the cycles before <count> silently, so anomalies already
        // active at that point are known, but not announced as "new".
        public void BeginAt(int count, AnomalyDetector detector)
        {
            Count = Math.Min(count, Length);
            Phase = EnginePhase.Running;
            PauseLeft = 0;
            Baseline ??= BaselineProfile.FromHistory(Slot.Trajectory.Full, _map);
            Tracker = detector.CreateTracker(Baseline);
            for (var i = 0; i < Count; i++)
                Tracker.Observe(Slot.Trajectory.Full.Readings[i]);
        }
    }
}
