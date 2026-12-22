namespace EngineTwin.Core.Models;

/// <summary>
/// One row of a C-MAPSS file: one engine (unit) at one cycle, with its 3 operational settings and 21 sensors.
/// Mirrors one row of the DataFrame returned by ml/data.py::load_cmapss (columns unit, cycle, setting1..3, s1..s21).
/// Created by EngineTwin.Api.Data.CmapssLoader; grouped per engine into <see cref="EngineHistory"/>.
/// </summary>
public sealed record SensorReading
{
    /// <summary>Number of operational settings per row (setting1..setting3).</summary>
    public const int SettingCount = 3;

    /// <summary>Number of sensors per row (s1..s21).</summary>
    public const int SensorCount = 21;

    /// <summary>Engine id, 1-based, as in the C-MAPSS files.</summary>
    public int Unit { get; }

    /// <summary>Operating cycle number, 1-based and contiguous in C-MAPSS.</summary>
    public int Cycle { get; }

    /// <summary>setting1..setting3, in file order. Not used by the features (feature_spec.json: operational_settings_used = false).</summary>
    public IReadOnlyList<double> Settings { get; }

    /// <summary>s1..s21, in file order: index 0 is s1, index 20 is s21.</summary>
    public IReadOnlyList<double> Sensors { get; }

    /// <summary>Creates a reading and checks the row shape, so a malformed row fails here rather than inside the feature maths.</summary>
    public SensorReading(int unit, int cycle, IReadOnlyList<double> settings, IReadOnlyList<double> sensors)
    {
        ArgumentNullException.ThrowIfNull(settings);
        ArgumentNullException.ThrowIfNull(sensors);
        if (settings.Count != SettingCount)
            throw new ArgumentException($"expected {SettingCount} settings, got {settings.Count}", nameof(settings));
        if (sensors.Count != SensorCount)
            throw new ArgumentException($"expected {SensorCount} sensors, got {sensors.Count}", nameof(sensors));

        Unit = unit;
        Cycle = cycle;
        // Copy to arrays so callers cannot mutate a reading after it is created.
        Settings = settings.ToArray();
        Sensors = sensors.ToArray();
    }

    /// <summary>Sensor value by its 1-based C-MAPSS number: Sensor(2) is s2. Used by FeatureBuilder and tests.</summary>
    public double Sensor(int number)
    {
        if (number is < 1 or > SensorCount)
            throw new ArgumentOutOfRangeException(nameof(number), number, $"sensor numbers run from 1 to {SensorCount}");
        return Sensors[number - 1];
    }
}
