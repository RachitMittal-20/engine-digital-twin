// How long the replay's data takes to load. A .NET file-based app:
//   dotnet run -c Release tools/perf/load-dataset.cs -- data/raw
// The first call in a process is what a cold start pays (it includes JIT); the rest show the warm cost.
#:project ../../server/src/EngineTwin.Api/EngineTwin.Api.csproj
using System.Diagnostics;
using EngineTwin.Api.Data;

var directory = args.Length > 0 ? args[0] : "data/raw";
var test = Path.Combine(directory, "test_FD003.txt");
var rul = Path.Combine(directory, "RUL_FD003.txt");

var rows = 0;
double Load()
{
    var started = Stopwatch.GetTimestamp();
    var fleet = CmapssLoader.LoadFleet(test);
    _ = CmapssLoader.LoadTrueRul(rul);
    var ms = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
    rows = fleet.Sum(engine => engine.Readings.Count);
    return ms;
}

var first = Load();
var warm = Enumerable.Range(0, 20).Select(_ => Load()).Order().ToArray();
Console.WriteLine(FormattableString.Invariant($"rows {rows}; first call {first:F1} ms; warm median of 20 {(warm[9] + warm[10]) / 2:F1} ms"));
