using EngineTwin.Core.Health;

namespace EngineTwin.Core.Models;

/// <summary>
/// The raw contents of EngineTwin.Api/Data/components.json, before validation. EngineTwin.Api.Config.ComponentMapLoader
/// deserialises the file into this record (camelCase JSON keys), and <see cref="ComponentMap.Create"/> checks it
/// against the feature spec. Core never reads the file itself (project rule: Core does no I/O).
/// </summary>
public sealed record ComponentMapDefinition
{
    /// <summary>"disclaimer": the text the UI shows beside component health. Must say the mapping is indicative (ADR-0011).</summary>
    public required string Disclaimer { get; init; }

    /// <summary>"sensors": the C-MAPSS sensor catalogue (Saxena et al. 2008, Table 2), s1..s21.</summary>
    public required IReadOnlyList<SensorDefinition> Sensors { get; init; }

    /// <summary>"components": one entry per <see cref="EngineComponent"/>, each with the sensors that indicate it.</summary>
    public required IReadOnlyList<ComponentDefinition> Components { get; init; }
}

/// <summary>One C-MAPSS sensor as described in Table 2 of the C-MAPSS paper.</summary>
public sealed record SensorDefinition
{
    /// <summary>"id": column name as in feature_spec.json, "s1".."s21".</summary>
    public required string Id { get; init; }

    /// <summary>"symbol": the paper's symbol, e.g. "T30".</summary>
    public required string Symbol { get; init; }

    /// <summary>"description": the paper's description, e.g. "Total temperature at HPC outlet".</summary>
    public required string Description { get; init; }

    /// <summary>"units": e.g. "°R", "psia", "rpm"; "-" for dimensionless.</summary>
    public string Units { get; init; } = "-";

    /// <summary>
    /// "resolution": smallest step in which the sensor is recorded in the data files (0.01 for most).
    /// Used as the floor of the baseline standard deviation (ADR-0012). Required for every mapped sensor.
    /// </summary>
    public double? Resolution { get; init; }
}

/// <summary>One engine component and the sensors that most plausibly reflect it.</summary>
public sealed record ComponentDefinition
{
    /// <summary>"id": the <see cref="EngineComponent"/> name, e.g. "Hpc".</summary>
    public required EngineComponent Id { get; init; }

    /// <summary>"name": short display name used in the UI and planner reasons, e.g. "HPC".</summary>
    public required string Name { get; init; }

    /// <summary>"label": long display name, e.g. "High-pressure compressor".</summary>
    public required string Label { get; init; }

    /// <summary>
    /// "degradableInSimulation": true when a C-MAPSS FD003 fault mode can degrade this part directly (Fan and HPC,
    /// per data/raw/readme.txt). Required on every component, so the choice is always explicit (ADR-0015).
    /// Decides the <see cref="ComponentRole"/>.
    /// </summary>
    public required bool DegradableInSimulation { get; init; }

    /// <summary>"sensors": weighted links to sensors. At least one.</summary>
    public required IReadOnlyList<SensorLinkDefinition> Sensors { get; init; }
}

/// <summary>A link from a component to one sensor, with a weight and the reason for the link.</summary>
public sealed record SensorLinkDefinition
{
    /// <summary>"sensor": sensor id, e.g. "s3".</summary>
    public required string Sensor { get; init; }

    /// <summary>"weight": 1.0 for a primary indicator, 0.5 for a secondary one. Must be in (0, 1].</summary>
    public required double Weight { get; init; }

    /// <summary>"rationale": one line on why the sensor reflects this component. Shown in tooltips; required.</summary>
    public required string Rationale { get; init; }
}
