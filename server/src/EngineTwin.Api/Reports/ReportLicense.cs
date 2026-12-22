using QuestPDF.Infrastructure;

namespace EngineTwin.Api.Reports;

/// <summary>
/// Sets the QuestPDF licence once per process (ADR-0023). Called from Program.cs at start-up and from the static
/// constructor of <see cref="EngineReportBuilder"/>, so the report builder also works when it is used on its own (tests).
/// </summary>
public static class ReportLicense
{
    private static readonly object Gate = new();
    private static bool _done;

    /// <summary>Selects the QuestPDF Community licence. Safe to call many times.</summary>
    public static void EnsureCommunity()
    {
        lock (Gate)
        {
            if (_done) return;

            // QuestPDF is source-available and must be told which licence applies; without this line, generating a PDF
            // throws. The Community licence (read from the package's LICENSE.md, version 3.0, 6 July 2026) is free of
            // charge for, among others: individuals (personal projects, and learning or evaluation), charities,
            // publicly funded academic institutions, OSI-licensed open-source projects, and organisations with annual
            // gross revenue below USD 1,000,000. It is NOT available to publicly traded companies or to public-sector
            // bodies other than academic institutions, whatever their revenue; those need a paid Professional or
            // Enterprise licence before production use. This project is a personal learning and portfolio demo, so the
            // Community licence applies to it as it stands. Anyone who deploys this code for a company that is outside
            // those categories must buy a licence or swap the report builder (ADR-0023).
            QuestPDF.Settings.License = LicenseType.Community;
            _done = true;
        }
    }
}
