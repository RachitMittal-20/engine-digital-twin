using System.Net;
using System.Net.Http.Json;
using EngineTwin.Api.Replay;
using EngineTwin.Tests.Support;

namespace EngineTwin.Tests;

/// <summary>
/// GET /api/engines/{id}/baseline (ADR-0036): the Engine page shades the engine's own healthy band, so the numbers must be
/// the ones the anomaly rule uses: the mean and the sample std of the first 20 cycles, std floored at the resolution.
/// </summary>
public sealed class BaselineEndpointTests(FleetApiFactory factory) : IClassFixture<FleetApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Baseline_lists_the_mapped_sensors_with_units_and_the_rule_threshold()
    {
        using var client = factory.CreateClient();
        var id = FleetApiFactory.LongestLivedId((await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct))!);

        var baseline = await client.GetFromJsonAsync<BaselineDto>($"/api/engines/{id}/baseline", Ct);

        Assert.NotNull(baseline);
        Assert.Equal(id, baseline.Id);
        Assert.Equal(20, baseline.BaselineCycles);
        Assert.Equal(3.0, baseline.ZThreshold); // ADR-0012
        Assert.Equal(16, baseline.Sensors.Count); // the 16 sensors of components.json
        Assert.All(baseline.Sensors, s =>
        {
            Assert.True(s.Std > 0, $"{s.Sensor}: the effective std is never zero");
            Assert.False(string.IsNullOrEmpty(s.Units));
            Assert.False(string.IsNullOrEmpty(s.Symbol));
        });
    }

    [Fact]
    public async Task Baseline_equals_the_mean_and_sample_std_of_the_first_20_cycles_of_the_history()
    {
        using var client = factory.CreateClient();
        var id = FleetApiFactory.LongestLivedId((await client.GetFromJsonAsync<FleetSnapshotDto>("/api/fleet", Ct))!);
        var history = await client.GetFromJsonAsync<EngineHistoryDto>($"/api/engines/{id}/history?sensors=s3", Ct);
        var baseline = await client.GetFromJsonAsync<BaselineDto>($"/api/engines/{id}/baseline", Ct);

        Assert.Equal(1, history!.Cycles[0]); // the history starts at cycle 1 (ADR-0024), which is what makes the baseline possible
        var window = history.Sensors["s3"].Take(20).ToArray();
        var mean = window.Average();
        var std = Math.Sqrt(window.Sum(v => (v - mean) * (v - mean)) / (window.Length - 1));
        var s3 = baseline!.Sensors.Single(s => s.Sensor == "s3");

        Assert.Equal(mean, s3.Mean, 9);
        Assert.True(s3.Std >= std - 1e-9, $"effective std {s3.Std} must not be below the sample std {std}"); // floor only raises it
        Assert.Equal("T30", s3.Symbol);
    }

    [Fact]
    public async Task Baseline_of_an_unknown_engine_is_404()
    {
        using var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/engines/9999/baseline", Ct)).StatusCode);
    }
}
