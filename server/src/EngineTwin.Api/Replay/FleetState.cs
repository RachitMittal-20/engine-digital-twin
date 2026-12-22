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
/// In-memory, thread-safe state of the live fleet (ADR-0018): the latest state of every engine plus the last
/// <see cref="ReplayOptions.HistoryLength"/> cycles of each engine for charts. An engine that joins arrives with its
/// earlier cycles back-filled (ADR-0024), so its history starts at cycle 1, not at the cycle it joined.
///
/// One writer (FleetReplayService, once per tick through <see cref="Publish"/>), many readers (REST endpoints, the hub).
/// The latest state is an immutable object swapped atomically, so readers never see half a tick. The history rings
/// sit behind one lock; a read copies at most HistoryLength (default 500) small records.
/// </summary>
public sealed class FleetState
{
    private readonly int _historyLength;
    private readonly object _gate = new();
    private readonly Dictionary<int, Ring> _history = [];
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
    /// Stores a finished tick: swaps in the new latest state and appends each running engine's new cycle to its history.
    /// A joining engine's back-fill (ADR-0024) replaces its history first, so its ring holds cycles 1..start before the
    /// live cycles follow. A new lifecycle (the engine restarted after service) starts a fresh history, so charts never
    /// join two lives; engines that left the fleet are dropped.
    /// Called by FleetReplayService only.
    /// </summary>
    public void Publish(TickResult tick, FleetSnapshotDto snapshot)
    {
        lock (_gate)
        {
            // An engine serviced out of the fleet (ADR-0021) takes its history with it: it is no longer a known engine,
            // and if it is rotated back in later it starts a fresh life with a fresh history.
            if (_history.Count > tick.Engines.Count)
            {
                var live = tick.Engines.Select(e => e.Unit).ToHashSet();
                foreach (var gone in _history.Keys.Where(u => !live.Contains(u)).ToArray())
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
    /// N (default and maximum: everything kept). Returns false for an unknown engine id.
    /// </summary>
    public bool TryGetHistory(int id, int? last, out int lifecycle, out IReadOnlyList<HistoryPoint> points)
    {
        lock (_gate)
        {
            if (!_history.TryGetValue(id, out var ring))
            {
                lifecycle = 0;
                points = [];
                return false;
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
