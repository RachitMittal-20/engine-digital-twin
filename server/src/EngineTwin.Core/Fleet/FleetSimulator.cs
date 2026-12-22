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

    /// <summary>
    /// Reached the end of its test trajectory with no replacement available; waits a few ticks, then restarts from
    /// early cycles (ADR-0017). With a reserve of test engines (ADR-0021) an engine is swapped out at once instead, so
    /// this phase only appears when the reserve is empty or fully cooling down.
    /// </summary>
    Serviced,
}

/// <summary>Everything the API knows about one engine after a tick. Immutable, so it can be shared between threads.</summary>
/// <param name="Assessment">Health, RUL, components and active anomalies at <see cref="Cycle"/>. For a Serviced engine: the last assessment before service.</param>
/// <param name="Phase">Running or Serviced.</param>
/// <param name="Lifecycle">1 for the first pass through the trajectory, 2 after the first restart, and so on. A replacement engine starts at 1.</param>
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

/// <summary>One back-filled cycle: what the live loop would have shown at that cycle had the engine been in the fleet then.</summary>
/// <param name="Cycle">Cycle number.</param>
/// <param name="Rul">Predicted RUL (clamped), from the same model and features as a live tick.</param>
/// <param name="TrueRul">Ground-truth RUL at this cycle. For charts only.</param>
/// <param name="Health">Engine health 0 to 100, with the anomalies active at this cycle.</param>
/// <param name="Reading">The raw sensor row; shared with the loaded data, not copied.</param>
public sealed record BackfillPoint(int Cycle, double Rul, double TrueRul, double Health, SensorReading Reading);

/// <summary>
/// History of the cycles an engine lived before it joined the fleet (ADR-0024): cycles 1 to its start cycle minus one.
/// The joining cycle itself is the engine's normal state in <see cref="TickResult.Engines"/>. Consumed by FleetState.Publish,
/// which seeds the engine's chart history with it.
/// </summary>
/// <param name="Unit">Engine id.</param>
/// <param name="Lifecycle">The lifecycle these points belong to (1 for a fresh engine, 2+ after a restart).</param>
/// <param name="Points">Oldest first; empty when the engine joins at cycle 1.</param>
public sealed record HistoryBackfill(int Unit, int Lifecycle, IReadOnlyList<BackfillPoint> Points);

/// <summary>The fleet after one tick.</summary>
/// <param name="Tick">0 for the opening state, then 1, 2, ...</param>
/// <param name="Time">The 'now' passed in by the caller (also used for service dates).</param>
/// <param name="Engines">One state per engine, in engine-id order.</param>
/// <param name="Events">Service events of this tick (an engine finished and another took its slot, ADR-0021). Empty on most ticks.</param>
/// <param name="Plan">Ranked service schedule over the engines that are Running (Serviced engines are not planned).</param>
public sealed record TickResult(long Tick, DateTimeOffset Time, IReadOnlyList<EngineState> Engines, IReadOnlyList<ServiceEvent> Events, IReadOnlyList<ServiceRecommendation> Plan)
{
    /// <summary>
    /// History back-filled for every engine that joined the fleet at this tick (ADR-0024): all 20 at tick 0, a
    /// replacement after a swap, an engine restarting after service. Empty on most ticks.
    /// </summary>
    public IReadOnlyList<HistoryBackfill> Backfills { get; init; } = [];

    /// <summary>Convenience for tests and callers with no events (the opening state).</summary>
    public TickResult(long tick, DateTimeOffset time, IReadOnlyList<EngineState> engines, IReadOnlyList<ServiceRecommendation> plan)
        : this(tick, time, engines, [], plan)
    {
    }
}

/// <summary>
/// The replay brain (ADR-0017): holds every engine's position and advances the whole fleet one cycle per
/// <see cref="Tick"/>. Per tick it builds features for each running engine, makes ONE batched call to
/// <see cref="IRulPredictor.PredictBatch"/>, then updates health, anomalies and the maintenance plan.
///
/// Rotation (ADR-0021): when an engine runs past its last recorded cycle it is swapped for a different test engine from
/// the reserve, staged by <see cref="FleetSelector.Stage"/> (same runway rules) for the ladder target the rest of the fleet covers worst, and a
/// <see cref="ServiceEvent"/> is raised on that tick. The fleet therefore never fills up with restarted early-life
/// engines, and its Healthy/Watch/Critical mix stays close to the opening mix however long the demo runs.
///
/// Back-fill (ADR-0024): an engine that joins (at <see cref="Start"/>, as a replacement, or restarting after service)
/// also gets its cycles 1 to start-1 scored, so its charts have a full history from the moment it appears. All engines
/// joining on one tick share ONE extra batched model call, made through the back-fill predictor so it does not
/// distort the per-tick latency figure.
///
/// Pure with respect to I/O: the clock arrives as an argument, data arrives as <see cref="FleetSlot"/>s and
/// <see cref="EngineTrajectory"/>s, and the model is an interface. Not thread-safe: FleetReplayService calls it from its
/// single tick loop only; readers use FleetState.
/// </summary>
public sealed class FleetSimulator
{
    // A reserve engine plus the swap number at which it last left the fleet (very negative = never in the fleet).
    private sealed record ReserveEntry(EngineTrajectory Trajectory, long LeftAtSwap);

    private const long NeverServiced = long.MinValue / 2; // far enough from zero that "swaps - NeverServiced" cannot overflow

    private readonly FeatureBuilder _features;
    private readonly IRulPredictor _predictor;
    private readonly IRulPredictor _backfillPredictor;
    private readonly AnomalyDetector _detector;
    private readonly HealthScorer _scorer;
    private readonly MaintenancePlanner _planner;
    private readonly FleetOptions _options;
    private readonly List<EngineRun> _runs;
    private readonly List<ReserveEntry> _reserve;
    private long _tick = -1;
    private long _swaps; // engines serviced out so far; the clock of the replacement cooldown

    /// <summary>
    /// Builds the simulator. Nothing is predicted until <see cref="Start"/>.
    /// <paramref name="reserve"/> holds the test engines that are NOT in the fleet: replacements are drawn from it. Null or
    /// empty turns rotation off, and a finished engine restarts from <see cref="FleetOptions.RestartCycle"/> (step 4 behaviour).
    /// <paramref name="backfillPredictor"/> scores the history of joining engines (ADR-0024); null uses <paramref name="predictor"/>.
    /// The Api passes the untimed ONNX predictor here, so the per-tick latency tracker sees tick calls only.
    /// </summary>
    public FleetSimulator(
        IReadOnlyList<FleetSlot> slots,
        ComponentMap map,
        FeatureBuilder features,
        IRulPredictor predictor,
        AnomalyDetector detector,
        HealthScorer scorer,
        MaintenancePlanner planner,
        FleetOptions options,
        IReadOnlyList<EngineTrajectory>? reserve = null,
        IRulPredictor? backfillPredictor = null)
    {
        ArgumentNullException.ThrowIfNull(slots);
        ArgumentNullException.ThrowIfNull(map);
        _features = features ?? throw new ArgumentNullException(nameof(features));
        _predictor = predictor ?? throw new ArgumentNullException(nameof(predictor));
        _backfillPredictor = backfillPredictor ?? _predictor;
        _detector = detector ?? throw new ArgumentNullException(nameof(detector));
        _scorer = scorer ?? throw new ArgumentNullException(nameof(scorer));
        _planner = planner ?? throw new ArgumentNullException(nameof(planner));
        _options = options ?? throw new ArgumentNullException(nameof(options));
        _options.Validate();
        if (slots.Count == 0)
            throw new ArgumentException("a fleet needs at least one engine", nameof(slots));

        _runs = slots.OrderBy(s => s.Trajectory.Unit).Select(s => new EngineRun(s, map)).ToList();

        // Only engines that can be staged are useful as replacements; one in the fleet can never also be in reserve.
        var inFleet = _runs.Select(r => r.Unit).ToHashSet();
        var spare = (reserve ?? []).Where(t => FleetSelector.IsEligible(t, _options)).ToList();
        if (spare.Any(t => inFleet.Contains(t.Unit)))
            throw new ArgumentException("an engine cannot be in the fleet and in the reserve at once", nameof(reserve));
        if (spare.GroupBy(t => t.Unit).Any(g => g.Count() > 1))
            throw new ArgumentException("the reserve lists an engine twice", nameof(reserve));
        _reserve = spare.OrderBy(t => t.Unit).Select(t => new ReserveEntry(t, NeverServiced)).ToList();
    }

    /// <summary>Number of engines.</summary>
    public int EngineCount => _runs.Count;

    /// <summary>Number of test engines waiting as possible replacements right now (including those cooling down).</summary>
    public int ReserveCount => _reserve.Count;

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
        var backfills = Backfill(_runs); // every engine joins at tick 0
        return Evaluate(now, _runs.ToList(), new Dictionary<int, IReadOnlyList<AnomalyEvent>>(), []) with { Backfills = backfills };
    }

    /// <summary>
    /// Advances the fleet by one cycle. Running engines move forward. An engine past its last cycle is replaced by a
    /// reserve engine (ADR-0021), or, if none is available, becomes Serviced and restarts from
    /// <see cref="FleetOptions.RestartCycle"/> after its pause.
    /// </summary>
    public TickResult Tick(DateTimeOffset now)
    {
        if (_tick < 0)
            throw new InvalidOperationException("call Start before Tick");
        _tick++;

        var toEvaluate = new List<EngineRun>(_runs.Count);
        var raised = new Dictionary<int, IReadOnlyList<AnomalyEvent>>();
        var events = new List<ServiceEvent>();
        var joined = new List<EngineRun>(); // engines that (re)started this tick: they get a back-fill (ADR-0024)

        foreach (var run in _runs)
        {
            if (run.Phase == EnginePhase.Serviced)
            {
                if (--run.PauseLeft > 0)
                    continue; // still waiting; keeps its last (Serviced) state

                run.Lifecycle++;
                run.BeginAt(_options.RestartCycle, _detector); // early cycles again, fresh anomaly state
                joined.Add(run);
                toEvaluate.Add(run);
                continue;
            }

            if (run.Count >= run.Length)
            {
                // Past the last recorded cycle: the engine is serviced.
                if (TryReplace(run) is { } serviceEvent)
                {
                    events.Add(serviceEvent); // a different engine now sits in this slot, already evaluated below
                    joined.Add(run);
                    toEvaluate.Add(run);
                    continue;
                }

                // No replacement: keep the last numbers, drop "new" anomalies, restart after the pause.
                run.Phase = EnginePhase.Serviced;
                run.PauseLeft = _options.ServicedPauseTicks;
                run.State = run.State! with { Phase = EnginePhase.Serviced, NewAnomalies = [] };
                continue;
            }

            run.Count++;
            var anomalies = run.Tracker!.Observe(run.Slot.Trajectory.Full.Readings[run.Count - 1]);
            if (anomalies.Count > 0)
                raised[run.Unit] = anomalies;
            toEvaluate.Add(run);
        }

        // Swaps change engine ids; keep "engine-id order" true for every consumer.
        if (events.Count > 0)
            _runs.Sort((a, b) => a.Unit.CompareTo(b.Unit));

        var backfills = Backfill(joined);
        return Evaluate(now, toEvaluate, raised, events) with { Backfills = backfills };
    }

    // Scores cycles 1..Count-1 of every joining engine with ONE batched call (ADR-0024). Each back-filled cycle is
    // computed exactly as a live tick at that cycle would have been: the same features (BuildAll row t equals
    // Build(Take(t + 1)), no look-ahead), the same model, the same baseline and the anomalies active at that cycle,
    // captured by BeginAt while it replayed the tracker. Called by Start and Tick, before Evaluate.
    private IReadOnlyList<HistoryBackfill> Backfill(IReadOnlyList<EngineRun> joined)
    {
        if (joined.Count == 0)
            return [];

        var rows = new List<FeatureVector>();
        foreach (var run in joined.Where(r => r.Count > 1))
            rows.AddRange(_features.BuildAll(run.Slot.Trajectory.Full.Take(run.Count - 1)));

        // THE back-fill call of this tick: every row of every engine that joined, in one [rows, 64] batch.
        var predictions = rows.Count > 0 ? _backfillPredictor.PredictBatch(rows) : [];
        if (predictions.Count != rows.Count)
            throw new InvalidOperationException($"back-fill predictor returned {predictions.Count} results for {rows.Count} rows");

        var result = new HistoryBackfill[joined.Count];
        var offset = 0;
        for (var j = 0; j < joined.Count; j++)
        {
            var run = joined[j];
            var full = run.Slot.Trajectory.Full;
            var points = new BackfillPoint[Math.Max(0, run.Count - 1)];
            for (var c = 1; c <= points.Length; c++)
            {
                var prediction = predictions[offset + c - 1];
                var assessment = _scorer.Assess(full.Take(c), run.Baseline!, prediction, run.ActiveBefore[c - 1]);
                points[c - 1] = new BackfillPoint(c, assessment.Rul, run.Slot.Trajectory.TrueRulAt(c), assessment.Score, full.Readings[c - 1]);
            }
            offset += points.Length;
            run.ActiveBefore = []; // only needed once; frees the per-cycle anomaly lists
            result[j] = new HistoryBackfill(run.Unit, run.Lifecycle, points);
        }
        return result;
    }

    // Swaps a finished engine for the reserve engine that is closest to the emptiest rung of the target ladder (ADR-0021).
    // Returns the event, or null when nothing can be swapped in. The finished engine joins the reserve, behind the cooldown.
    private ServiceEvent? TryReplace(EngineRun run)
    {
        if (_reserve.Count == 0)
            return null;

        var ready = _reserve
            .Where(r => _swaps - r.LeftAtSwap >= _options.ReplacementCooldown) // long enough since it was last in the fleet
            .Select(r => r.Trajectory)
            .ToList();

        // Aim for the rung of the opening ladder that the OTHER engines cover worst (ground-truth RUL, used for staging only).
        var others = _runs.Where(r => r != run && r.Phase == EnginePhase.Running).Select(r => r.Slot.Trajectory.TrueRulAt(r.Count)).ToArray();
        var slot = FleetSelector.Stage(ready, FleetSelector.NextTarget(others, ready, _options), _options);
        if (slot is null)
            return null;

        var leaving = run.Slot.Trajectory;
        var servicedCycle = run.Count;

        _reserve.RemoveAll(r => r.Trajectory.Unit == slot.Trajectory.Unit);
        _reserve.Add(new ReserveEntry(leaving, _swaps));
        _swaps++;

        run.Replace(slot, _detector); // new baseline, fresh anomaly state, lifecycle 1
        return new ServiceEvent(leaving.Unit, servicedCycle, slot.Trajectory.Unit, slot.StartCycle, slot.StartTrueRul);
    }

    // Recomputes the state of the given runs with one batched prediction, then plans over every running engine.
    private TickResult Evaluate(
        DateTimeOffset now, List<EngineRun> runs, Dictionary<int, IReadOnlyList<AnomalyEvent>> raised, IReadOnlyList<ServiceEvent> events)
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
                    raised.TryGetValue(run.Unit, out var anomalies) ? anomalies : [],
                    histories[i].Readings[^1]);
            }
        }

        var engines = _runs.Select(r => r.State!).ToArray();
        var plan = _planner.Plan(engines.Where(e => e.Phase == EnginePhase.Running).Select(e => e.Assessment).ToArray(), now);
        return new TickResult(_tick, now, engines, events, plan);
    }

    // Mutable per-engine bookkeeping. Private: only the tick loop touches it. A "run" is a SLOT of the fleet: after a
    // swap it holds a different engine (Replace).
    private sealed class EngineRun
    {
        private readonly ComponentMap _map;

        public EngineRun(FleetSlot slot, ComponentMap map)
        {
            Slot = slot;
            _map = map;
        }

        public FleetSlot Slot { get; private set; }
        public int Unit => Slot.Trajectory.Unit;
        public int Length => Slot.Trajectory.Length;
        public int Count { get; set; }
        public int Lifecycle { get; set; } = 1;
        public EnginePhase Phase { get; set; } = EnginePhase.Running;
        public int PauseLeft { get; set; }
        public BaselineProfile? Baseline { get; private set; }
        public AnomalyTracker? Tracker { get; private set; }
        public EngineState? State { get; set; }

        // Anomalies active after each cycle 1..Count-1, recorded by BeginAt for the back-fill (ADR-0024), then cleared.
        public IReadOnlyList<IReadOnlyList<AnomalyEvent>> ActiveBefore { get; set; } = [];

        // Puts the engine at <count> recorded cycles. The baseline always comes from cycles 1..20 of the trajectory
        // (the healthy early life); the tracker replays the cycles before <count> silently, so anomalies already
        // active at that point are known, but not announced as "new". The active set after each earlier cycle is kept
        // for the back-fill, so a back-filled cycle carries the same anomaly penalty a live tick would have.
        public void BeginAt(int count, AnomalyDetector detector)
        {
            Count = Math.Min(count, Length);
            Phase = EnginePhase.Running;
            PauseLeft = 0;
            Baseline ??= BaselineProfile.FromHistory(Slot.Trajectory.Full, _map);
            Tracker = detector.CreateTracker(Baseline);
            var activeBefore = new IReadOnlyList<AnomalyEvent>[Math.Max(0, Count - 1)];
            for (var i = 0; i < Count; i++)
            {
                Tracker.Observe(Slot.Trajectory.Full.Readings[i]);
                if (i < activeBefore.Length)
                    activeBefore[i] = Tracker.Active;
            }
            ActiveBefore = activeBefore;
        }

        // A different engine takes over the slot: its own baseline, a fresh anomaly state, first lifecycle.
        public void Replace(FleetSlot slot, AnomalyDetector detector)
        {
            Slot = slot;
            Baseline = null; // BeginAt builds it from the new engine's first cycles
            Lifecycle = 1;
            BeginAt(slot.StartCycle, detector);
        }
    }
}
