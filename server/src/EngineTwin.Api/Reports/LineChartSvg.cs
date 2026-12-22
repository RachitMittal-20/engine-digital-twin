using System.Globalization;
using System.Text;

namespace EngineTwin.Api.Reports;

/// <summary>One line of a chart.</summary>
/// <param name="Values">One value per x position, oldest first. NaN leaves a gap.</param>
/// <param name="Color">SVG colour, "#6d4aff".</param>
/// <param name="Width">Stroke width in chart units.</param>
/// <param name="Dashed">Draw dashed (used for ground truth).</param>
public sealed record ChartSeries(IReadOnlyList<double> Values, string Color, double Width = 1.6, bool Dashed = false);

/// <summary>A horizontal reference line at y.</summary>
/// <param name="Y">Value on the y axis.</param>
/// <param name="Color">SVG colour.</param>
public sealed record ChartGuide(double Y, string Color);

/// <summary>
/// Draws a small line chart as an SVG string, for QuestPDF's Svg element (ADR-0023). The chart has NO text: SVG text
/// would depend on fonts being available to the renderer, so axis ranges, titles and legends are written by the report
/// layout as ordinary PDF text beside it. Pure and deterministic. Used by <see cref="EngineReportBuilder"/>.
/// </summary>
public static class LineChartSvg
{
    private const double PadLeft = 4, PadRight = 4, PadTop = 6, PadBottom = 6;

    /// <summary>
    /// Renders the chart. <paramref name="yMin"/> and <paramref name="yMax"/> fix the vertical range (values outside it
    /// are clamped to the edge, so one wild value cannot push the line out of the box). All series share the x axis;
    /// the longest decides how many positions there are.
    /// </summary>
    public static string Render(
        IReadOnlyList<ChartSeries> series, double yMin, double yMax, IReadOnlyList<ChartGuide>? guides = null,
        double width = 320, double height = 130)
    {
        ArgumentNullException.ThrowIfNull(series);
        if (!(yMax > yMin) || double.IsInfinity(yMax) || double.IsInfinity(yMin))
            throw new ArgumentException($"yMax ({yMax}) must be above yMin ({yMin})");

        var inv = CultureInfo.InvariantCulture;
        var plotW = width - PadLeft - PadRight;
        var plotH = height - PadTop - PadBottom;
        var n = series.Count == 0 ? 0 : series.Max(s => s.Values.Count);

        // Value to chart coordinates. A single position sits in the middle.
        double X(int i) => PadLeft + (n <= 1 ? plotW / 2 : plotW * i / (n - 1));
        double Y(double v) => PadTop + plotH * (1 - (Math.Clamp(v, yMin, yMax) - yMin) / (yMax - yMin));
        string F(double v) => v.ToString("0.##", inv);

        var svg = new StringBuilder();
        svg.Append(inv, $"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {F(width)} {F(height)}\" width=\"{F(width)}\" height=\"{F(height)}\">");
        svg.Append(inv, $"<rect x=\"0.5\" y=\"0.5\" width=\"{F(width - 1)}\" height=\"{F(height - 1)}\" fill=\"#ffffff\" stroke=\"#d9d6e8\" stroke-width=\"1\"/>");

        // Four even gridlines (25 %, 50 %, 75 %, plus the box edges already drawn).
        for (var k = 1; k <= 3; k++)
        {
            var y = PadTop + plotH * k / 4;
            svg.Append(inv, $"<line x1=\"{F(PadLeft)}\" y1=\"{F(y)}\" x2=\"{F(width - PadRight)}\" y2=\"{F(y)}\" stroke=\"#efedf7\" stroke-width=\"0.8\"/>");
        }

        foreach (var guide in guides ?? [])
        {
            if (guide.Y < yMin || guide.Y > yMax) continue; // outside the range: nothing to show
            svg.Append(inv, $"<line x1=\"{F(PadLeft)}\" y1=\"{F(Y(guide.Y))}\" x2=\"{F(width - PadRight)}\" y2=\"{F(Y(guide.Y))}\" stroke=\"{guide.Color}\" stroke-width=\"0.8\" stroke-dasharray=\"2 3\"/>");
        }

        foreach (var line in series)
        {
            // Split at NaN so a gap is a gap, not a line to zero.
            var run = new List<string>();
            void Flush()
            {
                if (run.Count >= 2)
                {
                    svg.Append(inv, $"<polyline fill=\"none\" stroke=\"{line.Color}\" stroke-width=\"{F(line.Width)}\" stroke-linejoin=\"round\" stroke-linecap=\"round\"");
                    if (line.Dashed) svg.Append(" stroke-dasharray=\"4 3\"");
                    svg.Append(" points=\"").Append(string.Join(' ', run)).Append("\"/>");
                }
                run.Clear();
            }

            for (var i = 0; i < line.Values.Count; i++)
            {
                var v = line.Values[i];
                if (double.IsNaN(v))
                {
                    Flush();
                    continue;
                }
                run.Add($"{F(X(i))},{F(Y(v))}");
                // A lone point (a single position, or an island between gaps) is drawn as a dot, since a line needs two.
                var isolated = (i == 0 || double.IsNaN(line.Values[i - 1])) && (i == line.Values.Count - 1 || double.IsNaN(line.Values[i + 1]));
                if (isolated)
                    svg.Append(inv, $"<circle cx=\"{F(X(i))}\" cy=\"{F(Y(v))}\" r=\"2\" fill=\"{line.Color}\"/>");
            }
            Flush();
        }

        svg.Append("</svg>");
        return svg.ToString();
    }
}
