namespace EngineTwin.Core.Health;

/// <summary>
/// The seven parts of the simulated turbofan that the twin colours by health, in gas-path order (front to back).
/// The SET is fixed here because the 3D model (step 7) and the troubleshooting trees (step 5) are built per component;
/// which sensors describe each part is data, kept in EngineTwin.Api/Data/components.json (ADR-0011).
/// In components.json a component is named by these enum names ("Fan", "Lpc", ...).
/// </summary>
public enum EngineComponent
{
    /// <summary>Fan: the large first stage that drives most of the air through the bypass duct.</summary>
    Fan,

    /// <summary>LPC: low-pressure compressor (booster), on the same shaft as the fan.</summary>
    Lpc,

    /// <summary>HPC: high-pressure compressor, on the core shaft. One of FD003's two simulated fault modes.</summary>
    Hpc,

    /// <summary>Combustor (burner). Not a degradable module in C-MAPSS; its health here is drift only (ADR-0011).</summary>
    Combustor,

    /// <summary>HPT: high-pressure turbine, drives the HPC.</summary>
    Hpt,

    /// <summary>LPT: low-pressure turbine, drives the fan and LPC.</summary>
    Lpt,

    /// <summary>Nozzle and bypass duct. Not a degradable module in C-MAPSS; drift only (ADR-0011).</summary>
    Nozzle,
}
