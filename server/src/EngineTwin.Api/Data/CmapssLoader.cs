using System.Globalization;
using EngineTwin.Core.Models;

namespace EngineTwin.Api.Data;

/// <summary>
/// Reads NASA C-MAPSS text files (simulated turbofan run-to-failure data, ADR-0002) into Core records.
/// Mirrors ml/data.py::load_cmapss: 26 whitespace-separated numbers per line, no header, trailing spaces allowed,
/// output sorted by (unit, cycle). Used by the replay service (step 4) and by the tests.
/// </summary>
public static class CmapssLoader
{
    /// <summary>Columns per line: unit, cycle, setting1..3, s1..s21 (data/raw/readme.txt).</summary>
    public const int ColumnCount = 2 + SensorReading.SettingCount + SensorReading.SensorCount;

    /// <summary>
    /// Reads every row of a train_/test_FDxxx.txt file, sorted by (unit, cycle).
    /// Numbers are parsed with the invariant culture, so a Windows machine set to a decimal-comma locale reads
    /// "0.0023" correctly.
    /// </summary>
    /// <exception cref="FileNotFoundException">The file does not exist.</exception>
    /// <exception cref="FormatException">A line has the wrong column count or a non-numeric value; the message names file and line.</exception>
    public static IReadOnlyList<SensorReading> LoadReadings(string path)
    {
        EnsureExists(path);
        var readings = new List<SensorReading>();
        var lineNumber = 0;

        foreach (var line in File.ReadLines(path))
        {
            lineNumber++;
            // Python: sep=r"\s+" absorbs the trailing spaces at the end of every C-MAPSS line.
            var parts = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length == 0)
                continue; // blank line (e.g. a trailing newline at the end of the file)
            if (parts.Length != ColumnCount)
                throw new FormatException($"{path}:{lineNumber}: expected {ColumnCount} columns, found {parts.Length}");

            var unit = ParseInt(parts[0], path, lineNumber);   // Python: df["unit"].astype(np.int64)
            var cycle = ParseInt(parts[1], path, lineNumber);  // Python: df["cycle"].astype(np.int64)
            var settings = new double[SensorReading.SettingCount];
            for (var i = 0; i < settings.Length; i++)
                settings[i] = ParseDouble(parts[2 + i], path, lineNumber);
            var sensors = new double[SensorReading.SensorCount];
            for (var i = 0; i < sensors.Length; i++)
                sensors[i] = ParseDouble(parts[2 + SensorReading.SettingCount + i], path, lineNumber);

            readings.Add(new SensorReading(unit, cycle, settings, sensors));
        }

        // Python: df.sort_values(["unit", "cycle"], kind="stable"). LINQ OrderBy/ThenBy is stable.
        return readings.OrderBy(r => r.Unit).ThenBy(r => r.Cycle).ToArray();
    }

    /// <summary>
    /// Reads a file and groups it into one <see cref="EngineHistory"/> per unit, ordered by unit id.
    /// EngineHistory.Create rejects duplicate cycles, as features.py does.
    /// </summary>
    public static IReadOnlyList<EngineHistory> LoadFleet(string path) =>
        LoadReadings(path)
            .GroupBy(r => r.Unit)
            .OrderBy(g => g.Key)
            .Select(g => EngineHistory.Create(g.Key, g))
            .ToArray();

    /// <summary>
    /// Reads RUL_FDxxx.txt: line i (1-based) is the true RUL after the LAST recorded cycle of test unit i.
    /// Mirrors the `rul` series of ml/data.py::load_fd003. Returns unit id -> true RUL in cycles.
    /// </summary>
    public static IReadOnlyDictionary<int, double> LoadTrueRul(string path)
    {
        EnsureExists(path);
        var result = new Dictionary<int, double>();
        var lineNumber = 0;
        var unit = 0;

        foreach (var line in File.ReadLines(path))
        {
            lineNumber++;
            var parts = line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length == 0)
                continue;
            if (parts.Length != 1)
                throw new FormatException($"{path}:{lineNumber}: expected 1 column, found {parts.Length}");
            unit++; // unit ids are 1-based and in file order
            result[unit] = ParseDouble(parts[0], path, lineNumber);
        }

        return result;
    }

    private static void EnsureExists(string path)
    {
        if (!File.Exists(path))
            throw new FileNotFoundException(
                $"C-MAPSS file not found at '{path}'. Download the data into data/raw/ (see README.md).", path);
    }

    private static int ParseInt(string text, string path, int lineNumber)
    {
        // C-MAPSS stores unit and cycle as integers; accept "12" and also "12.0" defensively, but reject fractions.
        if (int.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out var value))
            return value;
        var d = ParseDouble(text, path, lineNumber);
        if (d == Math.Floor(d) && d is >= int.MinValue and <= int.MaxValue)
            return (int)d;
        throw new FormatException($"{path}:{lineNumber}: '{text}' is not a whole number");
    }

    private static double ParseDouble(string text, string path, int lineNumber) =>
        double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var value)
            ? value
            : throw new FormatException($"{path}:{lineNumber}: '{text}' is not a number");
}
