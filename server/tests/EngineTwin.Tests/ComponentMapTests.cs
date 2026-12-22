using EngineTwin.Api.Config;
using EngineTwin.Core.Health;
using EngineTwin.Core.Models;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// ComponentMap.Create validation (one rule broken at a time on the synthetic definition) and the shipped
/// Data/components.json checked against the real feature spec (ADR-0011).
/// </summary>
public sealed class ComponentMapTests
{
    // ---------- The shipped map ----------

    [Fact]
    public void Shipped_map_links_exactly_the_kept_sensors_and_all_seven_components()
    {
        var map = HealthFixtures.RealMap;

        Assert.Equal(Artifacts.Spec.KeptSensors, map.Sensors.Select(s => s.Id));                 // s2..s21 minus the 5 dropped
        Assert.Equal(Enum.GetValues<EngineComponent>(), map.Components.Select(c => c.Id));      // gas-path order
        Assert.All(map.Sensors, s => Assert.True(s.Resolution > 0));
        Assert.Contains("indicative", map.Disclaimer, StringComparison.OrdinalIgnoreCase);     // honesty rule
    }

    [Fact]
    public void Only_fan_and_hpc_are_root_cause_candidates_in_the_shipped_map()
    {
        // FD003 has two fault modes, HPC and fan degradation (data/raw/readme.txt); ADR-0015.
        var map = HealthFixtures.RealMap;

        Assert.Equal([EngineComponent.Fan, EngineComponent.Hpc],
            map.Components.Where(c => c.Role == ComponentRole.RootCauseCandidate).Select(c => c.Id));
        Assert.Equal([EngineComponent.Lpc, EngineComponent.Combustor, EngineComponent.Hpt, EngineComponent.Lpt, EngineComponent.Nozzle],
            map.Components.Where(c => c.Role == ComponentRole.Derived).Select(c => c.Id));
    }

    [Fact]
    public void Shipped_file_states_degradableInSimulation_on_every_component()
    {
        var json = System.Text.Json.JsonDocument.Parse(File.ReadAllText(ComponentMapLoader.ResolvePath(null)));
        var components = json.RootElement.GetProperty("components").EnumerateArray().ToArray();

        Assert.Equal(7, components.Length);
        Assert.All(components, c => Assert.True(c.TryGetProperty("degradableInSimulation", out var v) && v.ValueKind is System.Text.Json.JsonValueKind.True or System.Text.Json.JsonValueKind.False));
    }

    [Fact]
    public void Shipped_catalogue_matches_the_cmapss_paper_symbols()
    {
        // Saxena et al. (PHM08), Table 2, in s1..s21 order.
        string[] table2 = ["T2", "T24", "T30", "T50", "P2", "P15", "P30", "Nf", "Nc", "epr", "Ps30", "phi",
                           "NRf", "NRc", "BPR", "farB", "htBleed", "Nf_dmd", "PCNfR_dmd", "W31", "W32"];
        var definition = ComponentMapLoader.LoadDefinition(ComponentMapLoader.ResolvePath(null));

        Assert.Equal(Enumerable.Range(1, 21).Select(i => $"s{i}"), definition.Sensors.Select(s => s.Id));
        Assert.Equal(table2, definition.Sensors.Select(s => s.Symbol));
    }

    [Theory]
    [InlineData("s2", EngineComponent.Lpc)]       // T24, LPC outlet temperature
    [InlineData("s3", EngineComponent.Hpc)]       // T30, HPC outlet temperature
    [InlineData("s4", EngineComponent.Lpt)]       // T50, LPT outlet temperature
    [InlineData("s8", EngineComponent.Fan)]       // Nf, physical fan speed
    [InlineData("s9", EngineComponent.Hpt)]       // Nc, physical core speed (HPT drives the core)
    [InlineData("s10", EngineComponent.Nozzle)]   // epr
    [InlineData("s12", EngineComponent.Combustor)]// phi, fuel flow / Ps30
    [InlineData("s14", EngineComponent.Hpc)]      // NRc, corrected core speed
    [InlineData("s20", EngineComponent.Hpt)]      // W31, HPT coolant bleed
    [InlineData("s21", EngineComponent.Lpt)]      // W32, LPT coolant bleed
    public void Shipped_map_primary_components(string sensor, EngineComponent expected) =>
        Assert.Equal(expected, HealthFixtures.RealMap.Sensor(sensor).PrimaryComponent);

    [Fact]
    public void Dropped_sensors_are_not_in_the_map()
    {
        foreach (var dropped in Artifacts.Spec.DroppedSensors)
            Assert.Throws<KeyNotFoundException>(() => HealthFixtures.RealMap.Sensor(dropped));
    }

    // ---------- Validation rules ----------

    [Fact]
    public void Synthetic_definition_is_valid_and_ties_go_to_the_earlier_component()
    {
        var map = HealthFixtures.Synthetic();

        Assert.Equal(["s2", "s3", "s4"], map.Sensors.Select(s => s.Id));
        Assert.Equal(EngineComponent.Fan, map.Sensor("s2").PrimaryComponent);   // Fan 1.0 ties Lpc 1.0
        Assert.Equal([EngineComponent.Fan, EngineComponent.Lpc, EngineComponent.Nozzle], map.Sensor("s2").Components);
        Assert.Equal(EngineComponent.Hpc, map.Sensor("s3").PrimaryComponent);   // Hpc 1.0 beats Lpc/Combustor 0.5
        Assert.Equal(EngineComponent.Hpt, map.Sensor("s4").PrimaryComponent);   // Hpt, Lpt, Nozzle all 1.0
        Assert.Equal(2, map.Sensor("s2").Number);
    }

    // Each case breaks exactly one rule of ComponentMap.Create and names a fragment of the expected message.
    public static TheoryData<string, string> BrokenDefinitions => new()
    {
        { "no-indicative", "indicative" },
        { "dropped-link", "drops" },
        { "unknown-link", "unknown sensor" },
        { "unlinked-kept", "not linked" },
        { "missing-component", "missing from the map" },
        { "duplicate-component", "defined twice" },
        { "zero-weight", "(0, 1]" },
        { "big-weight", "(0, 1]" },
        { "nan-weight", "(0, 1]" },
        { "no-resolution", "resolution" },
        { "duplicate-link", "twice" },
        { "no-rationale", "rationale" },
        { "kept-not-in-catalogue", "missing from the sensor catalogue" },
        { "bad-sensor-id", "not one of s1..s21" },
        { "empty-component", "links no sensors" },
    };

    [Theory]
    [MemberData(nameof(BrokenDefinitions))]
    public void Create_rejects_a_broken_definition(string brokenRule, string messageFragment)
    {
        var (definition, kept) = Break(brokenRule);

        var ex = Assert.ThrowsAny<ArgumentException>(() => ComponentMap.Create(definition, kept));
        Assert.Contains(messageFragment, ex.Message, StringComparison.Ordinal);
    }

    // Builds the synthetic definition with one rule broken.
    private static (ComponentMapDefinition Definition, IReadOnlyList<string> Kept) Break(string rule)
    {
        var d = HealthFixtures.SyntheticDefinition();
        var kept = HealthFixtures.SyntheticKept;
        var comps = d.Components.ToList();
        var sensors = d.Sensors.ToList();

        // Replaces the component with id `id` by `replacement`.
        void Replace(EngineComponent id, ComponentDefinition replacement) =>
            comps[comps.FindIndex(c => c.Id == id)] = replacement;

        switch (rule)
        {
            case "no-indicative": d = d with { Disclaimer = "Component health." }; break;
            case "dropped-link": Replace(EngineComponent.Fan, HealthFixtures.Component(EngineComponent.Fan, "Fan", ("s2", 1.0), ("s1", 1.0))); break;
            case "unknown-link": Replace(EngineComponent.Fan, HealthFixtures.Component(EngineComponent.Fan, "Fan", ("s9", 1.0))); break;
            case "unlinked-kept":
                // Remove every link to s4 (Hpt, Lpt, Nozzle) but keep the components valid.
                Replace(EngineComponent.Hpt, HealthFixtures.Component(EngineComponent.Hpt, "HPT", ("s3", 1.0)));
                Replace(EngineComponent.Lpt, HealthFixtures.Component(EngineComponent.Lpt, "LPT", ("s3", 1.0)));
                Replace(EngineComponent.Nozzle, HealthFixtures.Component(EngineComponent.Nozzle, "Nozzle/Bypass", ("s2", 1.0)));
                break;
            case "missing-component": comps.RemoveAll(c => c.Id == EngineComponent.Combustor); break;
            case "duplicate-component": comps.Add(HealthFixtures.Component(EngineComponent.Fan, "Fan", ("s2", 1.0))); break;
            case "zero-weight": Replace(EngineComponent.Fan, HealthFixtures.Component(EngineComponent.Fan, "Fan", ("s2", 0.0))); break;
            case "big-weight": Replace(EngineComponent.Fan, HealthFixtures.Component(EngineComponent.Fan, "Fan", ("s2", 1.5))); break;
            case "nan-weight": Replace(EngineComponent.Fan, HealthFixtures.Component(EngineComponent.Fan, "Fan", ("s2", double.NaN))); break;
            case "no-resolution": sensors[sensors.FindIndex(s => s.Id == "s3")] = HealthFixtures.Sensor("s3", "T30", null); break;
            case "duplicate-link": Replace(EngineComponent.Fan, HealthFixtures.Component(EngineComponent.Fan, "Fan", ("s2", 1.0), ("s2", 0.5))); break;
            case "no-rationale":
                Replace(EngineComponent.Fan, new ComponentDefinition
                {
                    Id = EngineComponent.Fan, Name = "Fan", Label = "Fan", DegradableInSimulation = true,
                    Sensors = [new SensorLinkDefinition { Sensor = "s2", Weight = 1.0, Rationale = " " }],
                });
                break;
            case "kept-not-in-catalogue": kept = [.. kept, "s5"]; break;
            case "bad-sensor-id": sensors.Add(HealthFixtures.Sensor("s22", "X", 1.0)); break;
            case "empty-component": Replace(EngineComponent.Fan, HealthFixtures.Component(EngineComponent.Fan, "Fan")); break;
            default: throw new ArgumentOutOfRangeException(nameof(rule), rule, null);
        }

        return (d with { Components = comps, Sensors = sensors }, kept);
    }

    // ---------- Loader ----------

    [Fact]
    public void Loader_reports_the_path_for_an_unknown_component_id()
    {
        var path = Path.Combine(Directory.CreateTempSubdirectory("enginetwin-map-").FullName, "components.json");
        File.WriteAllText(path, """{ "disclaimer": "Indicative.", "sensors": [], "components": [ { "id": "Gearbox", "name": "G", "label": "G", "sensors": [] } ] }""");
        try
        {
            var ex = Assert.Throws<InvalidDataException>(() => ComponentMapLoader.Load(path, Artifacts.Spec));
            Assert.Contains(path, ex.Message, StringComparison.Ordinal);
        }
        finally
        {
            Directory.Delete(Path.GetDirectoryName(path)!, recursive: true);
        }
    }

    [Fact]
    public void Loader_wraps_validation_errors_with_the_path()
    {
        var path = Path.Combine(Directory.CreateTempSubdirectory("enginetwin-map-").FullName, "components.json");
        // Parses, but maps nothing: the first kept sensor of the real spec is unlinked.
        File.WriteAllText(path, """{ "disclaimer": "Indicative.", "sensors": [], "components": [] }""");
        try
        {
            var ex = Assert.Throws<InvalidDataException>(() => ComponentMapLoader.Load(path, Artifacts.Spec));
            Assert.Contains("is invalid", ex.Message, StringComparison.Ordinal);
            Assert.Contains(path, ex.Message, StringComparison.Ordinal);
        }
        finally
        {
            Directory.Delete(Path.GetDirectoryName(path)!, recursive: true);
        }
    }

    [Fact]
    public void Loader_rejects_a_component_without_degradableInSimulation()
    {
        var path = Path.Combine(Directory.CreateTempSubdirectory("enginetwin-map-").FullName, "components.json");
        File.WriteAllText(path, """
            { "disclaimer": "Indicative.", "sensors": [], "components": [
              { "id": "Fan", "name": "Fan", "label": "Fan", "sensors": [ { "sensor": "s8", "weight": 1.0, "rationale": "x" } ] } ] }
            """);
        try
        {
            var ex = Assert.Throws<InvalidDataException>(() => ComponentMapLoader.LoadDefinition(path));
            Assert.Contains("degradableInSimulation", ex.Message, StringComparison.OrdinalIgnoreCase);
            Assert.Contains(path, ex.Message, StringComparison.Ordinal);
        }
        finally
        {
            Directory.Delete(Path.GetDirectoryName(path)!, recursive: true);
        }
    }

    [Fact]
    public void Loader_reports_a_missing_file() =>
        Assert.Throws<FileNotFoundException>(() => ComponentMapLoader.LoadDefinition(Path.Combine(Path.GetTempPath(), "no-such-components.json")));
}
