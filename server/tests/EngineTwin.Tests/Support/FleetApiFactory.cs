using System.Globalization;
using System.Text;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace EngineTwin.Tests.Support;

/// <summary>
/// Hosts the real Api in memory for integration tests, replaying a SYNTHETIC C-MAPSS-format fleet written to a temp
/// folder. The real data/raw folder is git-ignored and absent in CI (ADR-0002), and a synthetic fleet makes the tests
/// independent of the data. Everything else is real: the ONNX model, the component map, the hub and the endpoints.
/// Ticks run every 40 ms so a test never waits long. Used through IClassFixture.
/// </summary>
public sealed class FleetApiFactory : WebApplicationFactory<Program>
{
    /// <summary>Engines written to the synthetic test file. More than the 20 the fleet needs, so selection has a choice.</summary>
    public const int SyntheticEngines = 30;

    private readonly string _dataDirectory = Path.Combine(Path.GetTempPath(), "engine-twin-tests-" + Guid.NewGuid().ToString("N"));

    /// <summary>Writes test_FD003.txt and RUL_FD003.txt, then points the app at them.</summary>
    public FleetApiFactory()
    {
        Directory.CreateDirectory(_dataDirectory);
        WriteSyntheticFd003(_dataDirectory);
    }

    /// <inheritdoc />
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("Replay:DataDirectory", _dataDirectory);
        builder.UseSetting("Replay:TickIntervalMs", "40");
    }

    /// <inheritdoc />
    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing && Directory.Exists(_dataDirectory))
            Directory.Delete(_dataDirectory, recursive: true);
    }

    /// <summary>
    /// An engine id that will still be in the fleet a few seconds from now. Since ADR-0021 an engine that finishes its
    /// trajectory is swapped for another, and at 40 ms per tick that happens fast, so tests must not pick "the first
    /// engine": they pick the one with the most cycles left.
    /// </summary>
    public static int LongestLivedId(EngineTwin.Api.Replay.FleetSnapshotDto fleet) =>
        fleet.Engines.OrderByDescending(e => e.TotalCycles - e.Cycle).ThenBy(e => e.Id).First().Id;

    /// <summary>
    /// Writes a C-MAPSS-format test file (26 columns, no header) and its RUL file. Engine u has 60 + 4u cycles (all long
    /// enough for the default 30 + 15) and a true RUL of 5 + u after the last one. Sensors are a base value plus a small
    /// deterministic wobble and a slow drift, so the model gets plausible inputs; no claim is made that they are realistic.
    /// </summary>
    public static void WriteSyntheticFd003(string directory)
    {
        var data = new StringBuilder();
        var rul = new StringBuilder();
        for (var unit = 1; unit <= SyntheticEngines; unit++)
        {
            var length = 60 + 4 * unit;
            for (var cycle = 1; cycle <= length; cycle++)
            {
                data.Append(unit).Append(' ').Append(cycle).Append(" -0.0007 -0.0004 100.0");
                for (var s = 1; s <= 21; s++)
                {
                    var baseline = 20.0 * s;
                    var wobble = 0.05 * Math.Sin(cycle * 1.7 + s + unit);
                    var drift = 0.002 * s * cycle / length;
                    data.Append(' ').Append((baseline + wobble + drift).ToString("F4", CultureInfo.InvariantCulture));
                }
                data.Append('\n');
            }
            rul.Append(5 + unit).Append('\n');
        }

        File.WriteAllText(Path.Combine(directory, "test_FD003.txt"), data.ToString());
        File.WriteAllText(Path.Combine(directory, "RUL_FD003.txt"), rul.ToString());
    }
}
