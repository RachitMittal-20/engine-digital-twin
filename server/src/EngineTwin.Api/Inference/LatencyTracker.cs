namespace EngineTwin.Api.Inference;

/// <summary>A point-in-time copy of the rolling inference latency (milliseconds) and the running totals.</summary>
/// <param name="WindowSize">Most samples kept.</param>
/// <param name="Samples">Samples currently in the window (0 until the first tick).</param>
/// <param name="TotalCalls">Calls recorded since start or the last reset.</param>
/// <param name="TotalPredictions">Rows scored by those calls (one row = one engine at one cycle). The dashboard's
/// "predictions served" (step 7). Back-fill calls are not timed, so they are not counted here either (ADR-0024).</param>
/// <param name="P50Ms">Median of the window, or null with no samples.</param>
/// <param name="P95Ms">95th percentile of the window (nearest rank), or null with no samples.</param>
/// <param name="LastMs">Most recent sample, or null.</param>
/// <param name="MaxMs">Largest sample in the window, or null.</param>
public sealed record LatencySnapshot(
    int WindowSize, int Samples, long TotalCalls, long TotalPredictions, double? P50Ms, double? P95Ms, double? LastMs, double? MaxMs);

/// <summary>
/// Rolling window of the most recent inference timings. Written by <see cref="TimedRulPredictor"/> once per tick,
/// read by GET /api/model (the dashboard's model card, step 7). Thread-safe with a plain lock: one write per tick and a
/// few reads, so contention is irrelevant.
/// </summary>
public sealed class LatencyTracker
{
    private readonly object _gate = new();
    private readonly double[] _ring;
    private int _next;
    private int _count;
    private long _total;
    private long _rows;

    /// <summary>Keeps the last <paramref name="windowSize"/> samples (default 500: about six minutes at 750 ms per tick).</summary>
    public LatencyTracker(int windowSize = 500)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(windowSize, 1);
        _ring = new double[windowSize];
    }

    /// <summary>
    /// Adds one timing in milliseconds for a call that scored <paramref name="rows"/> rows; the oldest sample drops out
    /// when the window is full. Called by TimedRulPredictor.PredictBatch with the batch size.
    /// </summary>
    public void Record(double milliseconds, int rows = 1)
    {
        if (!double.IsFinite(milliseconds) || milliseconds < 0)
            throw new ArgumentOutOfRangeException(nameof(milliseconds), milliseconds, "latency must be a finite, non-negative number");
        ArgumentOutOfRangeException.ThrowIfNegative(rows);
        lock (_gate)
        {
            _ring[_next] = milliseconds;
            _next = (_next + 1) % _ring.Length;
            _count = Math.Min(_count + 1, _ring.Length);
            _total++;
            _rows += rows;
        }
    }

    /// <summary>Forgets every sample and both totals. Used once after the first (cold) model call at startup.</summary>
    public void Reset()
    {
        lock (_gate)
        {
            _next = 0;
            _count = 0;
            _total = 0;
            _rows = 0;
        }
    }

    /// <summary>Copies the window and computes p50 / p95.</summary>
    public LatencySnapshot Snapshot()
    {
        double[] sorted;
        double last;
        long total;
        long rows;
        lock (_gate)
        {
            if (_count == 0)
                return new LatencySnapshot(_ring.Length, 0, _total, _rows, null, null, null, null);
            sorted = new double[_count];
            Array.Copy(_ring, sorted, _count); // the ring is full once _count == length; before that, samples sit at 0.._count-1
            last = _ring[(_next - 1 + _ring.Length) % _ring.Length];
            total = _total;
            rows = _rows;
        }

        Array.Sort(sorted);
        return new LatencySnapshot(_ring.Length, sorted.Length, total, rows, Percentile(sorted, 0.50), Percentile(sorted, 0.95), last, sorted[^1]);
    }

    /// <summary>Nearest-rank percentile of an ascending array: the value at rank ceil(p * n). Public for the tests.</summary>
    public static double Percentile(double[] ascending, double p)
    {
        ArgumentOutOfRangeException.ThrowIfZero(ascending.Length);
        var rank = (int)Math.Ceiling(p * ascending.Length);
        return ascending[Math.Clamp(rank, 1, ascending.Length) - 1];
    }
}
