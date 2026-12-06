export interface MessyBridgePreset {
  id: string;
  label: string;
  badge: string;
  rawText: string;
  voiceTranscript: string;
}

/**
 * 3 One-Click "Messy Real-World Presets" so judges can test the entire
 * unstructured-to-verified AirWise Bridge flow immediately.
 */
export const MESSY_BRIDGE_PRESETS: MessyBridgePreset[] = [
  {
    id: "delhi-garbage-burning",
    label: "Delhi Morning + Garbage Burning",
    badge: "Open Burning + School",
    rawText:
      "CAQM bulletin: Dense winter fog & temperature inversion across Delhi NCR. Visibility < 200m on Ring Road. GRAP Stage III curbs active; primary schools advised hybrid.",
    voiceTranscript:
      "Dropping my 7-year-old at school in Delhi by car, saw open garbage burning smoke near the park gate.",
  },
  {
    id: "gurugram-fog-grap",
    label: "Gurugram Fog + GRAP-IV Alert",
    badge: "Severe+ Commute",
    rawText:
      "Traffic alert NH-48 Gurugram: Heavy smog + 45 min jam near CyberHub. News ticker: GRAP Stage IV invoked as AQI crosses 450; WFH advisory for offices.",
    voiceTranscript:
      "I usually ride a two-wheeler 12 km to Gurugram office, my elderly parents live with me.",
  },
  {
    id: "noida-construction-dust",
    label: "Noida Construction Dust + Asthma",
    badge: "Dust Violation + Health",
    rawText:
      "RWA WhatsApp forward Noida Sector 62: Uncovered demolition & cement dust blowing into apartments all afternoon. No green net or water sprinkling.",
    voiceTranscript:
      "My mother has asthma and we have no air purifier yet, should we open windows in Noida?",
  },
];

