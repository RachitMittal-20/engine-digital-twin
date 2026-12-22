using EngineTwin.Api.Data;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// CmapssLoader against small synthetic files (always run) and against the real test_FD003.txt
/// (skipped when data/raw is absent, e.g. in CI, because the raw data is git-ignored, ADR-0002).
/// </summary>
public sealed class CmapssLoaderTests : IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory("enginetwin-tests-").FullName;

    public void Dispose() => Directory.Delete(_dir, recursive: true);

    private string WriteFile(string name, params string[] lines)
    {
        var path = Path.Combine(_dir, name);
        File.WriteAllLines(path, lines);
        return path;
    }

    // A C-MAPSS style line: unit, cycle, 3 settings, 21 sensors, with the trailing spaces the real files have.
    private static string Line(int unit, int cycle, double firstSensor) =>
        $"{unit} {cycle} -0.0005 0.0004 100.0 {firstSensor} " + string.Join(' ', Enumerable.Range(2, 20).Select(i => (i * 1.5).ToString("R", System.Globalization.CultureInfo.InvariantCulture))) + "  ";

    [Fact]
    public void Parses_rows_and_sorts_by_unit_then_cycle()
    {
        var path = WriteFile("train.txt", Line(2, 1, 518.67), Line(1, 2, 518.5), Line(1, 1, 518.1), "");

        var rows = CmapssLoader.LoadReadings(path);

        Assert.Equal([(1, 1), (1, 2), (2, 1)], rows.Select(r => (r.Unit, r.Cycle)));
        Assert.Equal(518.1, rows[0].Sensor(1));
        Assert.Equal(-0.0005, rows[0].Settings[0]);
        Assert.Equal(100.0, rows[0].Settings[2]);
        Assert.Equal(31.5, rows[0].Sensor(21)); // sensors 2..21 hold i * 1.5, so s21 = 21 * 1.5
    }

    [Fact]
    public void Groups_rows_into_one_history_per_engine()
    {
        var path = WriteFile("fleet.txt", Line(2, 1, 1), Line(1, 1, 1), Line(1, 2, 1), Line(2, 2, 1), Line(2, 3, 1));

        var fleet = CmapssLoader.LoadFleet(path);

        Assert.Equal([1, 2], fleet.Select(h => h.Unit));
        Assert.Equal([2, 3], fleet.Select(h => h.Count));
    }

    [Fact]
    public void Wrong_column_count_names_file_and_line()
    {
        var path = WriteFile("bad.txt", Line(1, 1, 1), "1 2 3");

        var ex = Assert.Throws<FormatException>(() => CmapssLoader.LoadReadings(path));
        Assert.Contains("bad.txt:2", ex.Message);
        Assert.Contains("expected 26 columns", ex.Message);
    }

    [Fact]
    public void Non_numeric_value_is_rejected()
    {
        var path = WriteFile("nan.txt", Line(1, 1, 1).Replace("518", "abc", StringComparison.Ordinal).Replace("100.0", "x", StringComparison.Ordinal));
        Assert.Throws<FormatException>(() => CmapssLoader.LoadReadings(path));
    }

    [Fact]
    public void Missing_file_fails_with_a_clear_message()
    {
        var ex = Assert.Throws<FileNotFoundException>(() => CmapssLoader.LoadReadings(Path.Combine(_dir, "nope.txt")));
        Assert.Contains("C-MAPSS file not found", ex.Message);
    }

    [Fact]
    public void Reads_true_rul_file_with_one_based_units()
    {
        var path = WriteFile("RUL.txt", "44 ", "51 ", "27 ");

        var rul = CmapssLoader.LoadTrueRul(path);

        Assert.Equal(3, rul.Count);
        Assert.Equal(44.0, rul[1]);
        Assert.Equal(27.0, rul[3]);
    }

    [Fact]
    public void Real_test_FD003_matches_parity_histories()
    {
        // End-to-end check of the loader on the real file: every parity sample's history (which Python read with
        // pandas) must equal the rows CmapssLoader reads, value for value.
        var raw = Artifacts.RawDataDirectory();
        var file = raw is null ? null : Path.Combine(raw, "test_FD003.txt");
        Assert.SkipWhen(file is null || !File.Exists(file), "data/raw/test_FD003.txt is not present (git-ignored; expected in CI)");

        var fleet = CmapssLoader.LoadFleet(file!).ToDictionary(h => h.Unit);
        Assert.Equal(100, fleet.Count); // FD003 has 100 test engines (ADR-0002)

        foreach (var sample in Artifacts.Parity.Samples)
        {
            var loaded = fleet[sample.Unit].Take(sample.HistoryLength);
            for (var i = 0; i < sample.HistoryLength; i++)
            {
                Assert.Equal(sample.History.Cycles[i], loaded.Readings[i].Cycle);
                Assert.Equal(sample.History.Settings[i], loaded.Readings[i].Settings);
                Assert.Equal(sample.History.Sensors[i], loaded.Readings[i].Sensors);
            }
        }

        var rul = CmapssLoader.LoadTrueRul(Path.Combine(raw!, "RUL_FD003.txt"));
        Assert.Equal(100, rul.Count);
    }
}
