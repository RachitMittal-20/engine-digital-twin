using EngineTwin.Core.Models;

namespace EngineTwin.Core.Health;

/// <summary>
/// Flags sensors that have moved away from the engine's own healthy baseline (ADR-0012).
///
/// Rule, per sensor, evaluated cycle by cycle after the baseline window:
/// z = (reading - baseline mean) / baseline effective std. A cycle is out of range when |z| &gt;= ZThreshold.
/// ConsecutiveCycles out-of-range cycles in a row raise ONE <see cref="AnomalyEvent"/>, at the cycle that completes
/// the run. The anomaly then stays active, without new events, until ClearCycles in-range cycles in a row clear it.
/// A later run raises a new event.
///
/// Two ways to use it, with identical results:
/// <see cref="CreateTracker"/> for streaming (the replay service, step 4, feeds one cycle per tick), and
/// <see cref="Scan"/> for a whole history at once (REST, reports and tests). Stateless itself, so a singleton is fine.
/// </summary>
public sealed class AnomalyDetector
{
    private readonly ComponentMap _map;

    /// <summary>The rule settings in use.</summary>
    public AnomalyOptions Options { get; }

    /// <summary>Validates <paramref name="options"/> once, so a bad configuration fails at startup.</summary>
    public AnomalyDetector(ComponentMap map, AnomalyOptions? options = null)
    {
        ArgumentNullException.ThrowIfNull(map);
        _map = map;
        Options = options ?? new AnomalyOptions();
        Options.Validate();
    }

    /// <summary>A fresh per-engine tracker. Feed it readings in cycle order with <see cref="AnomalyTracker.Observe"/>.</summary>
    public AnomalyTracker CreateTracker(BaselineProfile baseline)
    {
        ArgumentNullException.ThrowIfNull(baseline);
        return new AnomalyTracker(_map, Options, baseline);
    }

    /// <summary>
    /// Runs the rule over a whole history: every event raised, and the anomalies still active at its last cycle.
    /// Readings inside the baseline window are skipped. Equivalent to observing each reading with a tracker.
    /// </summary>
    public AnomalyScan Scan(EngineHistory history, BaselineProfile baseline)
    {
        ArgumentNullException.ThrowIfNull(history);
        var tracker = CreateTracker(baseline);
        var events = new List<AnomalyEvent>();
        foreach (var reading in history.Readings)
            events.AddRange(tracker.Observe(reading));
        return new AnomalyScan(events, tracker.Active);
    }
}

/// <summary>
/// Streaming state of the anomaly rule for ONE engine: per sensor, the current out-of-range and in-range run lengths
/// and the active anomaly, if any. Created by <see cref="AnomalyDetector.CreateTracker"/>.
/// Not thread-safe: the replay service owns one per engine and updates it from its tick loop only.
/// </summary>
public sealed class AnomalyTracker
{
    private readonly AnomalyOptions _options;
    private readonly BaselineProfile _baseline;
    private readonly SensorState[] _states; // one per mapped sensor, in the map's sensor order

    /// <summary>Engine id; readings for other engines are rejected.</summary>
    public int Unit => _baseline.Unit;

    /// <summary>The last cycle observed, or null before the first reading.</summary>
    public int? LastCycle { get; private set; }

    internal AnomalyTracker(ComponentMap map, AnomalyOptions options, BaselineProfile baseline)
    {
        _options = options;
        _baseline = baseline;
        _states = map.Sensors.Select(s => new SensorState(s, baseline[s.Id])).ToArray();
    }

    /// <summary>Anomalies active after the last observed cycle, as the events that raised them, in sensor order.</summary>
    public IReadOnlyList<AnomalyEvent> Active =>
        _states.Where(s => s.Active is not null).Select(s => s.Active!).ToArray();

    /// <summary>Signed z of each sensor at the last observed cycle (empty until a post-baseline cycle is seen).</summary>
    public IReadOnlyDictionary<string, double> LatestZ =>
        _states.Where(s => s.LatestZ.HasValue).ToDictionary(s => s.Sensor.Id, s => s.LatestZ!.Value, StringComparer.Ordinal);

    /// <summary>
    /// Feeds one cycle. Returns the anomalies RAISED at this cycle (usually none). Readings at or before the
    /// baseline's last cycle are part of the baseline and are ignored. Cycles must arrive in increasing order.
    /// </summary>
    public IReadOnlyList<AnomalyEvent> Observe(SensorReading reading)
    {
        ArgumentNullException.ThrowIfNull(reading);
        if (reading.Unit != Unit)
            throw new ArgumentException($"reading for unit {reading.Unit} sent to the tracker of unit {Unit}", nameof(reading));
        if (LastCycle is { } last && reading.Cycle <= last)
            throw new ArgumentException($"cycle {reading.Cycle} of unit {Unit} arrived after cycle {last}", nameof(reading));
        LastCycle = reading.Cycle;

        if (reading.Cycle <= _baseline.LastCycle)
            return []; // still inside the healthy baseline window

        List<AnomalyEvent>? raised = null;
        foreach (var state in _states)
        {
            var z = state.Baseline.ZScore(reading.Sensor(state.Sensor.Number));
            state.LatestZ = z;

            if (Math.Abs(z) >= _options.ZThreshold) // ">=": exactly 3.0 counts as out of range
            {
                state.OutOfRangeRun++;
                state.InRangeRun = 0;
                if (state.OutOfRangeRun == 1)
                    state.RunStartCycle = reading.Cycle;

                // Raise exactly once per run, on the cycle that completes the required streak.
                if (state.Active is null && state.OutOfRangeRun >= _options.ConsecutiveCycles)
                {
                    state.Active = new AnomalyEvent(Unit, state.Sensor.Id, state.Sensor.Symbol, state.Sensor.PrimaryComponent,
                        state.Sensor.Components, reading.Cycle, state.RunStartCycle, z);
                    (raised ??= []).Add(state.Active);
                }
            }
            else
            {
                state.InRangeRun++;
                state.OutOfRangeRun = 0;
                if (state.Active is not null && state.InRangeRun >= _options.ClearCycles)
                    state.Active = null; // cleared; a new run will raise a new event
            }
        }

        return raised ?? (IReadOnlyList<AnomalyEvent>)[];
    }

    // Mutable per-sensor state of the rule. Private to the tracker.
    private sealed class SensorState(MappedSensor sensor, SensorBaseline baseline)
    {
        public MappedSensor Sensor { get; } = sensor;
        public SensorBaseline Baseline { get; } = baseline;
        public int OutOfRangeRun { get; set; }
        public int InRangeRun { get; set; }
        public int RunStartCycle { get; set; }
        public AnomalyEvent? Active { get; set; }
        public double? LatestZ { get; set; }
    }
}

/// <summary>A sensor confirmed out of its healthy range.</summary>
/// <param name="Unit">Engine id.</param>
/// <param name="Sensor">Sensor id, "s3".</param>
/// <param name="Symbol">Sensor symbol, "T30".</param>
/// <param name="Component">The sensor's primary component in the (indicative) component map.</param>
/// <param name="Components">Every component the sensor is linked to, primary first.</param>
/// <param name="Cycle">The cycle at which the rule fired (the last cycle of the qualifying streak).</param>
/// <param name="FirstCycle">The first out-of-range cycle of that streak.</param>
/// <param name="Z">Signed z-score at <paramref name="Cycle"/>.</param>
public sealed record AnomalyEvent(
    int Unit,
    string Sensor,
    string Symbol,
    EngineComponent Component,
    IReadOnlyList<EngineComponent> Components,
    int Cycle,
    int FirstCycle,
    double Z);

/// <summary>Result of <see cref="AnomalyDetector.Scan"/>.</summary>
/// <param name="Events">Every event raised over the history, in cycle order (sensor order within a cycle).</param>
/// <param name="Active">Anomalies still active at the last cycle.</param>
public sealed record AnomalyScan(IReadOnlyList<AnomalyEvent> Events, IReadOnlyList<AnomalyEvent> Active);
