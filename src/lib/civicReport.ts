import type { AirQualityData } from "../types/index.js";
import type { CivicReportDraft, ParsedBridgeSignals } from "../schemas/bridge.js";

/**
 * Generates an editable, human-reviewed Municipal / Green-App pollution report packet
 * when messy text or photo signals indicate open waste burning, uncovered construction dust,
 * or industrial smoke. Never auto-submitted.
 */
export function buildCivicReportDraft(
  signals: ParsedBridgeSignals,
  aq: AirQualityData,
): CivicReportDraft | null {
  const src = signals.visualPollutionSource;
  if (
    src !== "open_waste_burning" &&
    src !== "construction_dust" &&
    src !== "industrial_smoke"
  ) {
    return null;
  }

  const categoryLabels: Record<
    "open_waste_burning" | "construction_dust" | "industrial_smoke",
    { title: string; authority: string; sourceDesc: string }
  > = {
    open_waste_burning: {
      title: `Open Waste / Biomass Burning Report — ${aq.city}`,
      authority: "Municipal Corporation / CPCB Sameer & Green Delhi App",
      sourceDesc: "Open garbage or biomass burning releasing thick smoke",
    },
    construction_dust: {
      title: `Uncovered Construction Dust Violation — ${aq.city}`,
      authority: "Municipal Building Cell / State Pollution Control Board",
      sourceDesc: "Uncovered construction/demolition material or dust dispersion",
    },
    industrial_smoke: {
      title: `Industrial Smoke Emission Report — ${aq.city}`,
      authority: "State Pollution Control Board (SPCB) / CAQM Flying Squad",
      sourceDesc: "Visible dark industrial stack or unregulated fuel emission",
    },
  };

  const meta = categoryLabels[src];
  const severity =
    aq.aqi.aqi >= 301 ? "Critical" : aq.aqi.aqi >= 201 ? "High" : "Moderate";

  const aqiContext = `Current ${aq.city} CPCB AQI: ${aq.aqi.aqi} (${aq.aqi.band}), PM2.5: ${aq.current.pm2_5} µg/m³ (Open-Meteo CAMS ~${aq.gridResolutionKm} km model estimate).`;

  const bodyText = [
    `Subject: ${meta.title}`,
    `To: ${meta.authority}`,
    ``,
    `Location / City: ${aq.city} (approx. ${aq.latitude.toFixed(2)}, ${aq.longitude.toFixed(2)})`,
    `Observed Issue: ${meta.sourceDesc}`,
    `Air Quality Context: ${aqiContext}`,
    `Severity: ${severity}`,
    ``,
    `Request: Please inspect the site and enforce applicable CPCB / GRAP dust and open-burning control norms.`,
    `[Add exact street landmark or photo attachment before submitting]`,
  ].join("\n");

  return {
    title: meta.title,
    category: src,
    city: aq.city,
    severity,
    observedSource: meta.sourceDesc,
    aqiContext,
    recommendedAuthority: meta.authority,
    bodyText,
    requiresHumanReview: true,
  };
}

