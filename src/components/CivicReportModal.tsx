import React, { useState, useEffect } from "react";
import { X, Copy, Check, FileWarning } from "lucide-react";
import type { CivicReportDraft } from "../schemas/bridge.js";

interface CivicReportModalProps {
  draft: CivicReportDraft;
  onClose: () => void;
}

/**
 * Accessible dialog (role="dialog", aria-modal="true", Escape to close)
 * for reviewing, editing, and copying a Municipal / Green-App pollution report packet.
 */
export const CivicReportModal: React.FC<CivicReportModalProps> = ({
  draft,
  onClose,
}) => {
  const [bodyText, setBodyText] = useState(draft.bodyText);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(bodyText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="civic-modal-title"
    >
      <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-xl border border-slate-200">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <FileWarning className="w-5 h-5 text-amber-600" aria-hidden="true" />
            <h2 id="civic-modal-title" className="text-base font-bold text-slate-900">
              Human-Reviewed Civic Smoke-Report Draft
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close civic report draft"
            className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <p className="text-xs text-slate-600 mb-3">
          This draft is <strong>never auto-submitted</strong>. Review and add your exact
          street landmark before copying to <strong>{draft.recommendedAuthority}</strong>.
        </p>

        <label htmlFor="civic-report-textarea" className="sr-only">
          Editable civic report text
        </label>
        <textarea
          id="civic-report-textarea"
          rows={10}
          value={bodyText}
          onChange={(e) => setBodyText(e.target.value)}
          className="w-full rounded-xl border border-slate-300 p-3 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
        />

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 text-slate-800 hover:bg-slate-200"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-700 text-white hover:bg-emerald-800"
          >
            {copied ? (
              <Check className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Copy className="w-4 h-4" aria-hidden="true" />
            )}
            {copied ? "Copied!" : "Copy Report Packet"}
          </button>
        </div>
      </div>
    </div>
  );
};

