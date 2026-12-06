import React, { useState } from "react";
import { ShieldAlert, Volume2, VolumeX, FileWarning, Info } from "lucide-react";
import type { GRAPRuleSet } from "../lib/grapRules.js";
import type { CivicReportDraft } from "../schemas/bridge.js";

interface GrapRoutineCardProps {
  grap: GRAPRuleSet;
  city: string;
  aqi: number;
  civicDraft: CivicReportDraft | null;
  onOpenCivicModal: () => void;
}

/**
 * Displays verified CAQM GRAP Stage rules, a "Read Plan Aloud" speechSynthesis
 * button for accessibility, and a trigger for the Human-Reviewed Civic Smoke-Report Draft.
 */
export const GrapRoutineCard: React.FC<GrapRoutineCardProps> = ({
  grap,
  city,
  aqi,
  civicDraft,
  onOpenCivicModal,
}) => {
  const [isSpeaking, setIsSpeaking] = useState(false);

  const handleReadAloud = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }

    const summaryText = [
      `AirWise Bridge verified summary for ${city}.`,
      `Current CPCB AQI is ${aqi}.`,
      `Active GRAP level: ${grap.stage}.`,
      `Commute action: ${grap.commuteAction}`,
      `Household action: ${grap.householdAction}`,
      grap.disclaimer,
    ].join(" ");

    const utterance = new SpeechSynthesisUtterance(summaryText);
    utterance.lang = "en-IN";
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <section
      aria-labelledby="grap-rules-heading"
      className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm mt-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2
            id="grap-rules-heading"
            className="text-lg font-bold text-slate-800 flex items-center gap-2"
          >
            <ShieldAlert className="w-5 h-5 text-amber-600" aria-hidden="true" />
            Verified GRAP Stage &amp; Civic Action Bridge
          </h2>
          <p className="text-xs text-slate-600 mt-0.5 flex items-center gap-1">
            <Info className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            {grap.disclaimer}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleReadAloud}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-800 border border-slate-300 hover:bg-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          >
            {isSpeaking ? (
              <VolumeX className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            )}
            {isSpeaking ? "Stop Reading" : "Read Plan Aloud"}
          </button>

          {civicDraft && (
            <button
              type="button"
              onClick={onOpenCivicModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-600 text-white hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-600"
            >
              <FileWarning className="w-4 h-4" aria-hidden="true" />
              Review Civic Smoke-Report Draft
            </button>
          )}
        </div>
      </div>

      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span className="text-sm font-bold text-slate-900">
            Active Status: {grap.stage}
          </span>
          <span className="text-xs font-mono text-slate-700 bg-white px-2.5 py-0.5 rounded-full border border-slate-200">
            {grap.aqiRange}
          </span>
        </div>
        <ul className="list-disc pl-5 text-xs text-slate-700 space-y-1">
          {grap.keyMeasures.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
          <div className="font-bold text-emerald-900 mb-1">Verified Commute Action</div>
          <p className="text-emerald-800">{grap.commuteAction}</p>
        </div>
        <div className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-200">
          <div className="font-bold text-sky-900 mb-1">Verified Household Action</div>
          <p className="text-sky-800">{grap.householdAction}</p>
        </div>
      </div>
    </section>
  );
};

