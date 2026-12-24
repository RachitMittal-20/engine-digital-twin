using EngineTwin.Core.Fleet;
using EngineTwin.Core.Maintenance;
using EngineTwin.Core.Models;
using Microsoft.Extensions.Options;

namespace EngineTwin.Api.Replay;

/// <summary>One cycle kept for charts: the prediction, the ground truth and the raw sensor row.</summary>
/// <param name="Cycle">Cycle number.</param>
/// <param name="Rul">Predicted RUL (clamped).</param>
/// <param name="TrueRul">Ground-truth RUL from RUL_FD003.txt.</param>
/// <param name="Health">Engine health 0 to 100.</param>
/// <param name="Reading">The raw row; shared with the loaded data, not copied.</param>
public sealed record HistoryPoint(int Cycle, double Rul, double TrueRul, double Health, SensorReading Reading);

/// <summary>
/// The last thing known about an engine that was serviced out of the fleet (ADR-0039): its state at its final cycle, the
/// plan line it had then, and the event that replaced it.
/// </summary>
/// <param name="Engine">State at the engine's last tick in the fleet.</param>
/// <param name="Recommendation">Its maintenance plan line at that tick, or null if it had none.</param>
/// <param name="Event">The service event that took it out (ADR-0021), or null if the tick carried none for it.</param>
public sealed record DepartedEngine(EngineState Engine, ServiceRecommendation? Recommendation, ServiceEvent? Event);

/// <summary>
/// In-memory, thread-safe state of the live fleet (ADR-0018): the latest state of every engine plus the last
/// <see cref="ReplayOptions.HistoryLength"/> cycles of each engine for charts. An engine that joins arrives with its
/// earlier cycles back-filled (ADR-0024), so its history starts at cycle 1, not at the cycle it joined.
///
/// One writer (FleetReplayService, once per tick through <see cref="Publish"/>), many readers (REST endpoints, the hub).
/// The latest state is an immutable object swapped atomically, so readers never see half a tick. The history rings
/// sit behind one lock; a read copies at most HistoryLength (default 500) small records.
///
/// An engine that leaves keeps its final state and history (ADR-0039), so its open page and its report still work. The
/// live fleet always wins over a departed record; one record per engine id, so the dataset (100 engines) bounds the memory.
/// </summary>
public sealed class FleetState
{
    private readonly int _historyLength;
    private readonly object _gate = new();
    private readonly Dictionary<int, Ring> _history = [];
    private readonly Dictionary<int, (DepartedEngine Final, Ring History)> _departed = []; // under _gate, ADR-0039
    private Published? _published;

    /// <summary>Registered as a singleton by Program.cs.</summary>
    public FleetState(IOptions<ReplayOptions> options)
    {
        _historyLength = options.Value.HistoryLength;
    }

    /// <summary>True once the first (opening) state is published. FleetReplayService does that before the host starts serving.</summary>
    public bool IsReady => Volatile.Read(ref _published) is not null;

    /// <summary>The snapshot DTO of the latest tick, or null before the first publish.</summary>
    public FleetSnapshotDto? Snapshot => Volatile.Read(ref _published)?.Snapshot;

    /// <summary>The latest tick (Core records), or null before the first publish.</summary>
    public TickResult? Latest => Volatile.Read(ref _published)?.Tick;

    /// <summary>Latest state of one engine, or null for an unknown id.</summary>
    public EngineState? Engine(int id) =>
        Volatile.Read(ref _published) is { } p && p.ByUnit.TryGetValue(id, out var e) ? e : null;

    /// <summary>The engine's row in the latest maintenance plan, or null (unknown id, or the engine is Serviced).</summary>
    public ServiceRecommendation? Recommendation(int id) =>
        Volatile.Read(ref _published) is { } p && p.PlanByUnit.TryGetValue(id, out var r) ? r : null;

    /// <summary>
    /// The final state of an engine that left the fleet, or null if this id never left it (ADR-0039). Ask
    /// <see cref="Engine"/> first: an engine that rotated back in is live again, and its old record is then out of date.
    /// </summary>
    public DepartedEngine? Departed(int id)
    {
        lock (_gate)
            return _departed.TryGetValue(id, out var d) ? d.Final : null;
    }

    /// <summary>
    /// Stores a finished tick: swaps in the new latest state and appends each running engine's new cycle to its history.
    /// A joining engine's back-fill (ADR-0024) replaces its history first, so its ring holds cycles 1..start before the
    /// live cycles follow. A new lifecycle (the engine restarted after service) starts a fresh history, so charts never
    /// join two lives; engines that left the fleet move to the departed records (ADR-0039).
    /// Called by FleetReplayService only.
    /// </summary>
    public void Publish(TickResult tick, FleetSnapshotDto snapshot)
    {
        lock (_gate)
        {
            // An engine serviced out of the fleet (ADR-0021) moves to _departed with its last state, plan line and history
            // (ADR-0039). If it is rotated back in later it starts a fresh life with a fresh ring in _history.
            var live = tick.Engines.Select(e => e.Unit).ToHashSet();
            foreach (var gone in _history.Keys.Where(u => !live.Contains(u)).ToArray())
            {
                if (Engine(gone) is { } last) // _published is still the previous tick here: the engine's final one
                    _departed[gone] = (new DepartedEngine(last, Recommendation(gone), tick.Events.FirstOrDefault(e => e.ServicedUnit == gone)), _history[gone]);
                _history.Remove(gone);
            }

            // Back-fill before the live cycle (ADR-0024): the ring starts over with cycles 1..start-1 of this life.
            // The ring keeps the newest HistoryLength points, so a back-fill longer than that keeps its tail.
            foreach (var b in tick.Backfills)
            {
                if (!_history.TryGetValue(b.Unit, out var seeded))
                    _history[b.Unit] = seeded = new Ring(_historyLength);
                seeded.Clear(b.Lifecycle);
                foreach (var p in b.Points)
                    seeded.Add(new HistoryPoint(p.Cycle, p.Rul, p.TrueRul, p.Health, p.Reading));
            }

            foreach (var e in tick.Engines)
            {
                if (!_history.TryGetValue(e.Unit, out var ring))
                    _history[e.Unit] = ring = new Ring(_historyLength);

                if (ring.Lifecycle != e.Lifecycle)
                    ring.Clear(e.Lifecycle);

                if (e.Phase == EnginePhase.Running && e.Cycle > ring.LastCycle)
                {
                    var a = e.Assessment;
                    ring.Add(new HistoryPoint(e.Cycle, a.Rul, e.TrueRul, a.Score, e.Reading));
                }
            }
        }

        Volatile.Write(ref _published, new Published(
            tick, snapshot,
            tick.Engines.ToDictionary(e => e.Unit),
            tick.Plan.ToDictionary(r => r.Unit)));
    }

    /// <summary>
    /// The most recent cycles of one engine, oldest first, and its lifecycle. <paramref name="last"/> trims to the newest
    /// N (default and maximum: everything kept). For an engine that left the fleet it is the history up to its final cycle
    /// (ADR-0039). Returns false for an id that has never been in the fleet.
    /// </summary>
    public bool TryGetHistory(int id, int? last, out int lifecycle, out IReadOnlyList<HistoryPoint> points)
    {
        lock (_gate)
        {
            if (!_history.TryGetValue(id, out var ring))
            {
                if (!_departed.TryGetValue(id, out var departed))
                {
                    lifecycle = 0;
                    points = [];
                    return false;
                }
                ring = departed.History;
            }

            lifecycle = ring.Lifecycle;
            points = ring.ToArray(last);
            return true;
        }
    }

    // Everything one tick publishes, swapped in as a unit.
    private sealed record Published(
        TickResult Tick,
        FleetSnapshotDto Snapshot,
        Dictionary<int, EngineState> ByUnit,
        Dictionary<int, ServiceRecommendation> PlanByUnit);

    // Fixed-size ring of the newest points of one engine. Used under FleetState's lock only.
    private sealed class Ring(int capacity)
    {
        private readonly HistoryPoint[] _items = new HistoryPoint[capacity];
        private int _next;
        private int _count;

        public int Lifecycle { get; private set; } = 1;
        public int LastCycle { get; private set; }

        public void Add(HistoryPoint point)
        {
            _items[_next] = point;
            _next = (_next + 1) % _items.Length;
            _count = Math.Min(_count + 1, _items.Length);
            LastCycle = point.Cycle;
        }

        public void Clear(int lifecycle)
        {
            Lifecycle = lifecycle;
            _next = 0;
            _count = 0;
            LastCycle = 0;
        }

        public HistoryPoint[] ToArray(int? last)
        {
            var take = last is { } n ? Math.Clamp(n, 0, _count) : _count;
            var result = new HistoryPoint[take];
            for (var i = 0; i < take; i++) // oldest of the newest `take` points first
                result[i] = _items[((_next - take + i) % _items.Length + _items.Length) % _items.Length];
            return result;
        }
    }
}
