using System.Globalization;
using System.Text;
using EngineTwin.Api.Data;
using EngineTwin.Api.Inference;
using EngineTwin.Core.Features;
using EngineTwin.Core.Health;
using EngineTwin.Core.Models;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// Runs the shipped component map, baseline, anomaly rule, component scoring and the ONNX model with DEFAULT options
/// over the real FD003 files, against the TRUE remaining life, and prints the numbers quoted in ADR-0011..0014 and
/// docs/performance.md. Skipped when data/raw is absent (git-ignored, so always in CI).
///
/// Train engines run to failure, so true RUL at cycle c is (last cycle - c). Test engines stop early;
/// their true RUL at cycle c is RUL_FD003[unit] + (last cycle - c). Run with:
/// dotnet test --solution server/EngineTwin.sln -c Release --output Detailed --show-live-output on -- --filter-class EngineTwin.Tests.HealthCalibrationTests
/// </summary>
public sealed class HealthCalibrationTests
{
    private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    // True-RUL buckets; 88 and 50 are where RUL alone crosses the 70 and 40 bands (100 * RUL / 125).
    private static readonly (string Label, int Min, int Max)[] Buckets =
    [
        ("RUL > 125", 126, int.MaxValue),
        ("RUL 88-125", 88, 125),
        ("RUL 50-87", 50, 87),
        ("RUL 11-49", 11, 49),
        ("RUL 0-10", 0, 10),
    ];

    private sealed record CycleResult(int Cycle, int TrueRul, IReadOnlyList<ComponentHealth> Components)
    {
        // "Worst" ignores derived components (ADR-0015): only Fan and HPC can be named as the cause.
        public ComponentHealth Worst => Components.Where(c => c.Role == ComponentRole.RootCauseCandidate).MinBy(c => c.Score)!;
    }

    private sealed record EngineResult(int Unit, BaselineProfile Baseline, IReadOnlyList<CycleResult> Cycles, IReadOnlyList<(AnomalyEvent Event, int TrueRul)> Events);

    // ---------- Tests ----------

    [Fact]
    public void Train_set_drift_and_anomaly_calibration()
    {
        var (fleet, trueRulAtLast) = LoadOrSkip("train_FD003.txt", rulFile: null);
        var results = fleet.Select(h => Evaluate(h, trueRulAtLast(h.Unit), new AnomalyOptions(), scoreComponents: true)).ToArray();
        Write(Report("train_FD003 (100 engines, run to failure)", results) + RuleVariants(fleet, trueRulAtLast) + ZeroStdCounts(results));

        // Loose sanity checks of the defaults: these must hold or the bands would mislead the dashboard.
        Assert.True(MedianWorst(results, Buckets[0]) >= 70, "median worst component should be Healthy while true RUL > 125");
        Assert.True(MedianWorst(results, Buckets[^1]) < 40, "median worst component should be Critical in the last 10 cycles");
        Assert.All(results, r => Assert.NotEmpty(r.Events)); // every engine is flagged before it fails
    }

    [Fact]
    public void Test_set_drift_and_anomaly_calibration()
    {
        // The held-out set: defaults were chosen by looking at train only, so these numbers are the honest check.
        var (fleet, trueRulAtLast) = LoadOrSkip("test_FD003.txt", rulFile: "RUL_FD003.txt");
        var results = fleet.Select(h => Evaluate(h, trueRulAtLast(h.Unit), new AnomalyOptions(), scoreComponents: true)).ToArray();
        Write(Report("test_FD003 (100 engines, stop before failure)", results) + RuleVariants(fleet, trueRulAtLast));

        Assert.True(MedianWorst(results, Buckets[0]) >= 70, "median worst component should be Healthy while true RUL > 125");
    }

    [Fact]
    public void Planner_margin_against_model_error_on_the_test_set()
    {
        // For each test-set cycle: would "service at predicted RUL - margin" land AFTER the true failure?
        // That happens when predicted - true > margin. Uses the shipped ONNX model through the same C# path as the API.
        var (fleet, trueRulAtLast) = LoadOrSkip("test_FD003.txt", rulFile: "RUL_FD003.txt");
        var builder = new FeatureBuilder(Artifacts.Spec);
        using var predictor = new OnnxRulPredictor(Artifacts.Spec, Artifacts.ModelPath);

        var errors = new List<(double Error, int TrueRul, bool LastCycle)>();
        foreach (var history in fleet)
        {
            var predictions = predictor.PredictBatch(builder.BuildAll(history));
            var last = history.Readings[^1].Cycle;
            for (var i = 0; i < predictions.Count; i++)
            {
                var trueRul = trueRulAtLast(history.Unit) + (last - history.Readings[i].Cycle);
                errors.Add((predictions[i].Rul - trueRul, trueRul, i == predictions.Count - 1));
            }
        }

        var sb = new StringBuilder();
        sb.AppendLine("### Planner safety margin vs model error, test_FD003 (shipped ONNX model, clamped predictions)");
        sb.AppendLine();
        sb.AppendLine("A planned service is LATE when predicted RUL - margin > true RUL, i.e. the engine would fail first.");
        sb.AppendLine();
        sb.AppendLine("| Rows | Count | Late at margin 0 | 10 | 16 | 20 | 30 |");
        sb.AppendLine("|---|---|---|---|---|---|---|");
        void Row(string label, IReadOnlyList<(double Error, int TrueRul, bool LastCycle)> rows)
        {
            string Late(int m) => (100.0 * rows.Count(r => r.Error > m) / rows.Count).ToString("F1", Inv) + "%";
            sb.AppendLine(Inv, $"| {label} | {rows.Count} | {Late(0)} | {Late(10)} | {Late(16)} | {Late(20)} | {Late(30)} |");
        }
        Row("Last cycle of each engine (as in metrics.json)", errors.Where(e => e.LastCycle).ToArray());
        Row("All cycles with true RUL <= 60 (where planning matters)", errors.Where(e => e.TrueRul <= 60).ToArray());
        Row("All cycles with true RUL <= 125", errors.Where(e => e.TrueRul <= 125).ToArray());
        Write(sb.ToString());

        Assert.Equal(100, errors.Count(e => e.LastCycle));
    }

    // ---------- Replay ----------

    // Loads a fleet and a function unit -> true RUL after its last cycle (0 for train: run to failure).
    private static (IReadOnlyList<EngineHistory> Fleet, Func<int, int> TrueRulAtLast) LoadOrSkip(string file, string? rulFile)
    {
        var raw = Artifacts.RawDataDirectory();
        var path = raw is null ? null : Path.Combine(raw, file);
        Assert.SkipWhen(path is null || !File.Exists(path), $"data/raw/{file} is not present (git-ignored; expected in CI)");

        var fleet = CmapssLoader.LoadFleet(path!);
        if (rulFile is null) return (fleet, _ => 0);
        var rul = CmapssLoader.LoadTrueRul(Path.Combine(raw!, rulFile));
        return (fleet, unit => (int)rul[unit]);
    }

    // Replays one engine cycle by cycle, as the live service will: baseline, tracker, component scores.
    private static EngineResult Evaluate(EngineHistory history, int trueRulAtLast, AnomalyOptions options, bool scoreComponents)
    {
        var map = HealthFixtures.RealMap;
        var scorer = new HealthScorer(map, Artifacts.Spec.RulCap);
        var baseline = BaselineProfile.FromHistory(history, map);
        var tracker = new AnomalyDetector(map, options).CreateTracker(baseline);
        var last = history.Readings[^1].Cycle;

        var cycles = new List<CycleResult>();
        var events = new List<(AnomalyEvent, int)>();
        for (var i = 0; i < history.Count; i++)
        {
            var reading = history.Readings[i];
            var rul = trueRulAtLast + (last - reading.Cycle);
            foreach (var e in tracker.Observe(reading))
                events.Add((e, rul));
            if (reading.Cycle <= baseline.LastCycle)
                continue; // only post-baseline cycles are scored and counted
            var components = scoreComponents ? scorer.ScoreComponents(history.Take(i + 1), baseline) : [];
            cycles.Add(new CycleResult(reading.Cycle, rul, components));
        }
        return new EngineResult(history.Unit, baseline, cycles, events);
    }

    // ---------- Reports ----------

    private static void Write(string text) => TestContext.Current.TestOutputHelper?.WriteLine(text);

    private static double MedianWorst(IEnumerable<EngineResult> results, (string Label, int Min, int Max) bucket) =>
        Median(results.SelectMany(r => r.Cycles).Where(c => c.TrueRul >= bucket.Min && c.TrueRul <= bucket.Max).Select(c => c.Worst.Score));

    private static string Report(string title, IReadOnlyList<EngineResult> results)
    {
        var map = HealthFixtures.RealMap;
        var sb = new StringBuilder();
        sb.AppendLine(Inv, $"### {title}");
        sb.AppendLine();

        // Component drift by true-RUL bucket.
        sb.AppendLine("| True RUL | Cycles | Median worst root-cause score (Fan, HPC) | Worst root cause Healthy / Watch / Critical | " +
                      string.Join(" | ", map.Components.Select(c => $"{c.Name} median")) + " |");
        sb.AppendLine("|---|---|---|---|" + string.Concat(Enumerable.Repeat("---|", map.Components.Count)));
        foreach (var b in Buckets)
        {
            var rows = results.SelectMany(r => r.Cycles).Where(c => c.TrueRul >= b.Min && c.TrueRul <= b.Max).ToArray();
            if (rows.Length == 0) continue;
            string Share(HealthStatus s) => (100.0 * rows.Count(c => c.Worst.Status == s) / rows.Length).ToString("F1", Inv) + "%";
            var perComponent = map.Components
                .Select(comp => Median(rows.Select(r => r.Components.Single(c => c.Component == comp.Id).Score)).ToString("F1", Inv));
            var shares = $"{Share(HealthStatus.Healthy)} / {Share(HealthStatus.Watch)} / {Share(HealthStatus.Critical)}";
            var medianWorst = Median(rows.Select(r => r.Worst.Score)).ToString("F1", Inv);
            sb.AppendLine(Inv, $"| {b.Label} | {rows.Length} | {medianWorst} | {shares} | {string.Join(" | ", perComponent)} |");
        }
        sb.AppendLine();

        // Anomaly rule with defaults: false alarms while still healthy, and lead time of the first event.
        sb.AppendLine("| Anomaly rule (defaults: abs(z) >= 3 for 3 cycles, clear after 3) | Value |");
        sb.AppendLine("|---|---|");
        foreach (var (label, value) in AnomalyStats(results))
            sb.AppendLine(Inv, $"| {label} | {value} |");

        var total = results.Sum(r => r.Events.Count);
        var byComponent = results.SelectMany(r => r.Events).GroupBy(e => e.Event.Component).OrderByDescending(g => g.Count())
            .Select(g => $"{map.Component(g.Key).Name} {g.Count()}");
        sb.AppendLine(Inv, $"| All events by primary component ({total}) | {string.Join(", ", byComponent)} |");

        // Which part looks worst at each engine's last cycle. FD003 has two fault modes (HPC and fan), so the
        // root-cause row can only ever name those two; the second row ignores roles, to show what ADR-0015 changed.
        var worstAtEnd = results.Where(r => r.Cycles.Count > 0).GroupBy(r => r.Cycles[^1].Worst.Name)
            .OrderByDescending(g => g.Count()).Select(g => $"{g.Key} {g.Count()}");
        sb.AppendLine(Inv, $"| Worst root-cause component at each engine's last cycle | {string.Join(", ", worstAtEnd)} |");
        var worstAnyAtEnd = results.Where(r => r.Cycles.Count > 0).GroupBy(r => r.Cycles[^1].Components.MinBy(c => c.Score)!.Name)
            .OrderByDescending(g => g.Count()).Select(g => $"{g.Key} {g.Count()}");
        sb.AppendLine(Inv, $"| Lowest-scoring component at each engine's last cycle, derived parts included (ADR-0011 view) | {string.Join(", ", worstAnyAtEnd)} |");
        sb.AppendLine();
        return sb.ToString();
    }

    // The anomaly-rule numbers shared by the default report and the variants table.
    private static IEnumerable<(string Label, string Value)> AnomalyStats(IReadOnlyList<EngineResult> results)
    {
        var healthyCycles = results.Sum(r => r.Cycles.Count(c => c.TrueRul > 125));
        var healthyEvents = results.Sum(r => r.Events.Count(e => e.TrueRul > 125));
        var sensorCycles = healthyCycles * HealthFixtures.RealMap.Sensors.Count;
        var firstEventRul = results.Where(r => r.Events.Count > 0).Select(r => (double)r.Events.Max(e => e.TrueRul)).ToArray();

        yield return ("Post-baseline engine-cycles with true RUL > 125", healthyCycles.ToString(Inv));
        yield return ("Events raised in those cycles",
            $"{healthyEvents} ({(1000.0 * healthyEvents / sensorCycles).ToString("F2", Inv)} per 1,000 sensor-cycles)");
        yield return ("Engines with at least one event while true RUL > 125",
            $"{results.Count(r => r.Events.Any(e => e.TrueRul > 125))} of {results.Count}");
        yield return ("Engines never flagged", $"{results.Count(r => r.Events.Count == 0)} of {results.Count}");
        if (firstEventRul.Length > 0)
            yield return ("True RUL at each engine's first event: p10 / median / p90",
                $"{Percentile(firstEventRul, 10).ToString("F0", Inv)} / {Median(firstEventRul).ToString("F1", Inv)} / {Percentile(firstEventRul, 90).ToString("F0", Inv)}");
    }

    // The same fleet under other persistence lengths, so the ADR can compare 1, 2, 3 and 5 consecutive cycles.
    private static string RuleVariants(IReadOnlyList<EngineHistory> fleet, Func<int, int> trueRulAtLast)
    {
        var sb = new StringBuilder();
        sb.AppendLine("| Rule variant (abs(z) >= 3) | Events while true RUL > 125 | Engines flagged while RUL > 125 | Engines never flagged | First-event true RUL p10 / median / p90 |");
        sb.AppendLine("|---|---|---|---|---|");
        foreach (var k in new[] { 1, 2, 3, 5 })
        {
            var options = new AnomalyOptions { ConsecutiveCycles = k, ClearCycles = k };
            var results = fleet.Select(h => Evaluate(h, trueRulAtLast(h.Unit), options, scoreComponents: false)).ToArray();
            var stats = AnomalyStats(results).ToDictionary(s => s.Label, s => s.Value);
            stats.TryGetValue("True RUL at each engine's first event: p10 / median / p90", out var lead);
            sb.AppendLine(Inv, $"| {k} consecutive, clear after {k} | {stats["Events raised in those cycles"]} | " +
                               $"{stats["Engines with at least one event while true RUL > 125"]} | {stats["Engines never flagged"]} | {lead ?? "-"} |");
        }
        sb.AppendLine();
        return sb.ToString();
    }

    // How often the resolution floor decides the divisor: engines whose 20-cycle baseline std is below the sensor's
    // recording resolution. A constant sensor gives a two-pass std of ~1e-16 rather than exactly 0 (rounding of the
    // mean, as in ADR-0010), so "below resolution" is the meaningful count, not "== 0".
    private static string ZeroStdCounts(IReadOnlyList<EngineResult> results)
    {
        var counts = HealthFixtures.RealMap.Sensors
            .Select(s => (s.Id, s.Symbol, s.Resolution,
                Floored: results.Count(r => r.Baseline[s.Id].Std < s.Resolution),
                Constant: results.Count(r => r.Baseline[s.Id].Std < 1e-9)))
            .Where(x => x.Floored > 0)
            .Select(x => $"{x.Id} {x.Symbol} (resolution {x.Resolution.ToString(Inv)}): floored in {x.Floored} of {results.Count}, constant in {x.Constant}");
        return $"Baseline std below resolution (floor applied): {string.Join("; ", counts)}. All other sensors: 0 engines.{Environment.NewLine}";
    }

    private static double Median(IEnumerable<double> values)
    {
        var v = values.Order().ToArray();
        if (v.Length == 0) return double.NaN;
        return v.Length % 2 == 1 ? v[v.Length / 2] : (v[v.Length / 2 - 1] + v[v.Length / 2]) / 2.0;
    }

    // Nearest-rank percentile: the smallest value with at least p% of the values at or below it.
    private static double Percentile(IReadOnlyList<double> values, double p)
    {
        var v = values.Order().ToArray();
        var rank = (int)Math.Ceiling(p / 100.0 * v.Length);
        return v[Math.Clamp(rank - 1, 0, v.Length - 1)];
    }
}
