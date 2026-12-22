using System.Globalization;
using EngineTwin.Core.Models;

namespace EngineTwin.Core.Health;

/// <summary>
/// The validated link between engine components and C-MAPSS sensors. This is an INDICATIVE HEURISTIC, not a physical
/// model (ADR-0011): C-MAPSS only says where each sensor sits in the gas path, not which part's wear moves it.
///
/// Built once at startup from components.json (EngineTwin.Api.Config.ComponentMapLoader) and checked against the
/// feature spec, so it can only map sensors the model also uses. Consumed by BaselineProfile (which sensors to
/// profile), AnomalyDetector (which component an anomaly points at) and HealthScorer (component drift).
/// Immutable after creation, so safe to share as a singleton.
/// </summary>
public sealed class ComponentMap
{
    private readonly Dictionary<string, MappedSensor> _sensorsById;
    private readonly Dictionary<EngineComponent, ComponentInfo> _componentsById;

    /// <summary>Text the UI shows next to component health ("indicative ..."). Always mentions that it is indicative.</summary>
    public string Disclaimer { get; }

    /// <summary>Every mapped sensor, in s1..s21 order. Equals the spec's kept sensors (validated in <see cref="Create"/>).</summary>
    public IReadOnlyList<MappedSensor> Sensors { get; }

    /// <summary>All seven components, in <see cref="EngineComponent"/> (gas-path) order.</summary>
    public IReadOnlyList<ComponentInfo> Components { get; }

    private ComponentMap(string disclaimer, IReadOnlyList<MappedSensor> sensors, IReadOnlyList<ComponentInfo> components)
    {
        Disclaimer = disclaimer;
        Sensors = sensors;
        Components = components;
        _sensorsById = sensors.ToDictionary(s => s.Id, StringComparer.Ordinal);
        _componentsById = components.ToDictionary(c => c.Id);
    }

    /// <summary>A mapped sensor by id ("s3"). Throws for a sensor that is not mapped (e.g. a dropped one).</summary>
    public MappedSensor Sensor(string id) =>
        _sensorsById.TryGetValue(id, out var sensor)
            ? sensor
            : throw new KeyNotFoundException($"sensor '{id}' is not in the component map");

    /// <summary>A component's definition and weighted sensor links.</summary>
    public ComponentInfo Component(EngineComponent id) => _componentsById[id];

    /// <summary>
    /// Validates <paramref name="definition"/> and builds the map. <paramref name="keptSensors"/> is
    /// FeatureSpec.KeptSensors. Rules, each with its own error message:
    /// the disclaimer says "indicative"; sensor ids are s1..s21 and unique; every component appears exactly once and
    /// links at least one sensor; a link names a kept sensor (not a dropped or unknown one) once per component, with a
    /// weight in (0, 1] and a rationale; every kept sensor is linked at least once and has a resolution &gt; 0.
    /// </summary>
    public static ComponentMap Create(ComponentMapDefinition definition, IReadOnlyCollection<string> keptSensors)
    {
        ArgumentNullException.ThrowIfNull(definition);
        ArgumentNullException.ThrowIfNull(keptSensors);

        // Honesty rule: the mapping must be labelled as a heuristic wherever it is shown.
        if (string.IsNullOrWhiteSpace(definition.Disclaimer) ||
            !definition.Disclaimer.Contains("indicative", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("component map disclaimer must state that the mapping is indicative", nameof(definition));

        // Sensor catalogue: unique, well-formed ids.
        var catalogue = new Dictionary<string, SensorDefinition>(StringComparer.Ordinal);
        foreach (var sensor in definition.Sensors)
        {
            SensorNumber(sensor.Id); // throws on a malformed id
            if (!catalogue.TryAdd(sensor.Id, sensor))
                throw new ArgumentException($"sensor '{sensor.Id}' is listed twice in the catalogue", nameof(definition));
        }

        var kept = new HashSet<string>(keptSensors, StringComparer.Ordinal);
        foreach (var id in kept)
            if (!catalogue.ContainsKey(id))
                throw new ArgumentException($"kept sensor '{id}' is missing from the sensor catalogue", nameof(definition));

        // Components: each enum value exactly once, each link valid. Collect sensor -> (component, weight) as we go.
        var links = kept.ToDictionary(id => id, _ => new List<(EngineComponent Component, double Weight)>(), StringComparer.Ordinal);
        var components = new Dictionary<EngineComponent, ComponentInfo>();
        foreach (var component in definition.Components)
        {
            if (!Enum.IsDefined(component.Id))
                throw new ArgumentException($"unknown component id '{component.Id}'", nameof(definition));
            if (components.ContainsKey(component.Id))
                throw new ArgumentException($"component '{component.Id}' is defined twice", nameof(definition));
            if (string.IsNullOrWhiteSpace(component.Name) || string.IsNullOrWhiteSpace(component.Label))
                throw new ArgumentException($"component '{component.Id}' needs a name and a label", nameof(definition));
            if (component.Sensors.Count == 0)
                throw new ArgumentException($"component '{component.Id}' links no sensors", nameof(definition));

            var seen = new HashSet<string>(StringComparer.Ordinal);
            var resolvedLinks = new List<ComponentSensorLink>();
            foreach (var link in component.Sensors)
            {
                if (!catalogue.TryGetValue(link.Sensor, out var sensorDef))
                    throw new ArgumentException($"component '{component.Id}' links unknown sensor '{link.Sensor}'", nameof(definition));
                if (!kept.Contains(link.Sensor))
                    throw new ArgumentException(
                        $"component '{component.Id}' links '{link.Sensor}', which the feature spec drops (constant in the training data)", nameof(definition));
                if (!seen.Add(link.Sensor))
                    throw new ArgumentException($"component '{component.Id}' links '{link.Sensor}' twice", nameof(definition));
                if (!(link.Weight > 0 && link.Weight <= 1)) // also rejects NaN
                    throw new ArgumentException(
                        $"component '{component.Id}' link to '{link.Sensor}' has weight {link.Weight}; it must be in (0, 1]", nameof(definition));
                if (string.IsNullOrWhiteSpace(link.Rationale))
                    throw new ArgumentException($"component '{component.Id}' link to '{link.Sensor}' needs a rationale", nameof(definition));

                resolvedLinks.Add(new ComponentSensorLink(link.Sensor, sensorDef.Symbol, link.Weight, link.Rationale));
                links[link.Sensor].Add((component.Id, link.Weight));
            }

            components.Add(component.Id, new ComponentInfo(component.Id, component.Name, component.Label, component.DegradableInSimulation, resolvedLinks));
        }

        foreach (var id in Enum.GetValues<EngineComponent>())
            if (!components.ContainsKey(id))
                throw new ArgumentException($"component '{id}' is missing from the map", nameof(definition));

        // Every kept sensor must point at some component, and must have a usable resolution (the std floor, ADR-0012).
        var mapped = new List<MappedSensor>();
        foreach (var id in kept.OrderBy(SensorNumber))
        {
            var sensorDef = catalogue[id];
            if (links[id].Count == 0)
                throw new ArgumentException($"kept sensor '{id}' ({sensorDef.Symbol}) is not linked to any component", nameof(definition));
            if (sensorDef.Resolution is not { } resolution || !(resolution > 0) || double.IsInfinity(resolution))
                throw new ArgumentException($"sensor '{id}' needs a resolution > 0", nameof(definition));

            // Primary component = highest weight; ties go to the earlier component in gas-path order.
            var ordered = links[id].OrderByDescending(l => l.Weight).ThenBy(l => l.Component).Select(l => l.Component).ToArray();
            mapped.Add(new MappedSensor(id, SensorNumber(id), sensorDef.Symbol, sensorDef.Description, sensorDef.Units,
                resolution, ordered[0], ordered));
        }

        var orderedComponents = Enum.GetValues<EngineComponent>().Select(c => components[c]).ToArray();
        return new ComponentMap(definition.Disclaimer, mapped, orderedComponents);
    }

    /// <summary>Parses "s7" into 7. Same id format as feature_spec.json and FeatureBuilder.</summary>
    internal static int SensorNumber(string id)
    {
        if (id is ['s', .. var digits] &&
            int.TryParse(digits, NumberStyles.None, CultureInfo.InvariantCulture, out var number) &&
            number is >= 1 and <= SensorReading.SensorCount)
            return number;
        throw new ArgumentException($"sensor id '{id}' is not one of s1..s{SensorReading.SensorCount}");
    }
}

/// <summary>A sensor the map uses, with its catalogue data and the components it indicates.</summary>
/// <param name="Id">"s3".</param>
/// <param name="Number">3: the 1-based C-MAPSS sensor number, for <see cref="SensorReading.Sensor"/>.</param>
/// <param name="Symbol">"T30".</param>
/// <param name="Description">"Total temperature at HPC outlet".</param>
/// <param name="Units">"°R".</param>
/// <param name="Resolution">Recording step; the floor for the baseline std (ADR-0012).</param>
/// <param name="PrimaryComponent">The component with the highest link weight: the one an anomaly on this sensor is reported against.</param>
/// <param name="Components">Every linked component, primary first.</param>
public sealed record MappedSensor(
    string Id,
    int Number,
    string Symbol,
    string Description,
    string Units,
    double Resolution,
    EngineComponent PrimaryComponent,
    IReadOnlyList<EngineComponent> Components);

/// <summary>A component with its role and weighted sensor links, as used by HealthScorer.</summary>
/// <param name="Id">Which component.</param>
/// <param name="Name">Short display name, "HPC".</param>
/// <param name="Label">Long display name, "High-pressure compressor".</param>
/// <param name="DegradableInSimulation">From components.json: can an FD003 fault mode degrade this part directly (ADR-0015)?</param>
/// <param name="Sensors">Weighted links to the sensors that indicate this component.</param>
public sealed record ComponentInfo(
    EngineComponent Id, string Name, string Label, bool DegradableInSimulation, IReadOnlyList<ComponentSensorLink> Sensors)
{
    /// <summary>RootCauseCandidate when degradable in the simulation, otherwise Derived.</summary>
    public ComponentRole Role => DegradableInSimulation ? ComponentRole.RootCauseCandidate : ComponentRole.Derived;
}

/// <summary>One weighted link from a component to a sensor.</summary>
public sealed record ComponentSensorLink(string Sensor, string Symbol, double Weight, string Rationale);
