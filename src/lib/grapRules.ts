import type { AQIBand } from "../types/index.js";
import type { ParsedBridgeSignals } from "../schemas/bridge.js";

export type GRAPStage = "None" | "Stage I (Poor)" | "Stage II (Very Poor)" | "Stage III (Severe)" | "Stage IV (Severe+)";

export interface GRAPRuleSet {
  stage: GRAPStage;
  aqiRange: string;
  keyMeasures: string[];
  commuteAction: string;
  householdAction: string;
  disclaimer: string;
}

/**
 * Deterministic lookup translating verified CPCB AQI & news signals into
 * official CAQM Graded Response Action Plan (GRAP) stages I–IV.
 * Strictly general civic/environmental guidance, not medical advice.
 */
export function evaluateGrapRules(
  aqi: number,
  band: AQIBand,
  signals?: ParsedBridgeSignals,
): GRAPRuleSet {
  const stageFromAqi: GRAPStage =
    aqi >= 451
      ? "Stage IV (Severe+)"
      : aqi >= 401 || band === "Severe"
        ? "Stage III (Severe)"
        : aqi >= 301 || band === "Very Poor"
          ? "Stage II (Very Poor)"
          : aqi >= 201 || band === "Poor"
            ? "Stage I (Poor)"
            : "None";

  const mentioned = signals?.grapNewsSignals.mentionedStage ?? "none";
  const effectiveStage = upgradeStageIfNeeded(stageFromAqi, mentioned);

  switch (effectiveStage) {
    case "Stage IV (Severe+)":
      return {
        stage: effectiveStage,
        aqiRange: "AQI > 450",
        keyMeasures: [
          "All non-essential construction and demolition halted.",
          "Schools shifted to hybrid/online mode per local CAQM/state orders.",
          "Heavy diesel trucks restricted; only essential/CNG/EV entry permitted.",
        ],
        commuteAction: "Avoid private diesel/petrol trips; work from home or use metro/EV transit.",
        householdAction: "Keep windows sealed; run HEPA/Corsi-Rosenthal filtration continuously.",
        disclaimer: "General guidance, not medical advice.",
      };
    case "Stage III (Severe)":
      return {
        stage: effectiveStage,
        aqiRange: "AQI 401–450",
        keyMeasures: [
          "Strict ban on non-essential construction & demolition dust.",
          "Primary classes (up to Class 5) advised online/hybrid where notified.",
          "BS-III petrol and BS-IV diesel four-wheelers restricted in NCR zones.",
        ],
        commuteAction: "Switch to metro/public transit; wear an N95/FFP2 respirator outdoors.",
        householdAction: "Use wet mopping instead of dry sweeping; avoid indoor incense/coils.",
        disclaimer: "General guidance, not medical advice.",
      };
    case "Stage II (Very Poor)":
      return {
        stage: effectiveStage,
        aqiRange: "AQI 301–400",
        keyMeasures: [
          "Ban on coal/firewood tandoors and non-essential diesel generator (DG) sets.",
          "Increased mechanized road sweeping and water sprinkling on hotspots.",
          "Enhanced parking fees to discourage private vehicle use.",
        ],
        commuteAction: "Prefer public transit or carpooling; avoid peak-hour open-road walking.",
        householdAction: "Ventilate only during the cleanest midday window; run air purifier on auto/high.",
        disclaimer: "General guidance, not medical advice.",
      };
    case "Stage I (Poor)":
      return {
        stage: effectiveStage,
        aqiRange: "AQI 201–300",
        keyMeasures: [
          "Strict enforcement of dust-control norms at construction sites.",
          "Zero tolerance for open garbage/biomass burning; report violations.",
          "PUC (Pollution Under Control) checks and anti-idling at traffic signals.",
        ],
        commuteAction: "Turn off engine at red lights; consider metro/bus for longer commutes.",
        householdAction: "Limit strenuous outdoor exercise for children and older adults.",
        disclaimer: "General guidance, not medical advice.",
      };
    default:
      return {
        stage: "None",
        aqiRange: "AQI <= 200",
        keyMeasures: [
          "Standard clean-air vigilance; no emergency GRAP restrictions active.",
          "Maintain vehicle PUC compliance and avoid open waste burning.",
        ],
        commuteAction: "Normal commute; walking or cycling is fine during low-traffic hours.",
        householdAction: "Natural cross-ventilation is safe during the cleanest forecast hours.",
        disclaimer: "General guidance, not medical advice.",
      };
  }
}

function upgradeStageIfNeeded(
  aqiStage: GRAPStage,
  mentioned: "none" | "I" | "II" | "III" | "IV",
): GRAPStage {
  const rank: Record<GRAPStage, number> = {
    None: 0,
    "Stage I (Poor)": 1,
    "Stage II (Very Poor)": 2,
    "Stage III (Severe)": 3,
    "Stage IV (Severe+)": 4,
  };
  const mentionedMap: Record<"none" | "I" | "II" | "III" | "IV", GRAPStage> = {
    none: "None",
    I: "Stage I (Poor)",
    II: "Stage II (Very Poor)",
    III: "Stage III (Severe)",
    IV: "Stage IV (Severe+)",
  };
  const mStage = mentionedMap[mentioned];
  return rank[mStage] > rank[aqiStage] ? mStage : aqiStage;
}

