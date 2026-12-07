import type { AirQualityData } from "../types/index.js";
import type { CivicReportDraft, ParsedBridgeSignals } from "../schemas/bridge.js";

type ReportablePollutionSource =
  | "open_waste_burning"
  | "construction_dust"
  | "industrial_smoke";

interface CategoryMetadata {
  titlePrefix: string;
  authority: string;
  sourceDesc: string;
}

const CRITICAL_AQI_THRESHOLD = 301;
const HIGH_AQI_THRESHOLD = 201;

const CATEGORY_METADATA: Record<ReportablePollutionSource, CategoryMetadata> = {
  open_waste_burning: {
    titlePrefix: "Open Waste / Biomass Burning Report",
    authority: "Municipal Corporation / CPCB Sameer & Green Delhi App",
    sourceDesc: "Open garbage or biomass burning releasing thick smoke",
  },
  construction_dust: {
    titlePrefix: "Uncovered Construction Dust Violation",
    authority: "Municipal Building Cell / State Pollution Control Board",
    sourceDesc: "Uncovered construction/demolition material or dust dispersion",
  },
  industrial_smoke: {
    titlePrefix: "Industrial Smoke Emission Report",
    authority: "State Pollution Control Board (SPCB) / CAQM Flying Squad",
    sourceDesc: "Visible dark industrial stack or unregulated fuel emission",
  },
};

function isReportableSource(src: string): src is ReportablePollutionSource {
  return src in CATEGORY_METADATA;
}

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
  if (!isReportableSource(src)) {
    return null;
  }

  const meta = CATEGORY_METADATA[src];
  const title = `${meta.titlePrefix} — ${aq.city}`;
  const severity =
    aq.aqi.aqi >= CRITICAL_AQI_THRESHOLD
      ? "Critical"
      : aq.aqi.aqi >= HIGH_AQI_THRESHOLD
        ? "High"
        : "Moderate";

  const aqiContext = `Current ${aq.city} CPCB AQI: ${aq.aqi.aqi} (${aq.aqi.band}), PM2.5: ${aq.current.pm2_5} µg/m³ (Open-Meteo CAMS ~${aq.gridResolutionKm} km model estimate).`;

  const bodyText = [
    `Subject: ${title}`,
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
    title,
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