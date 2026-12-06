import React, { useState, useRef } from "react";
import { Mic, MicOff, Camera, Sparkles, Loader2, X, FileAudio } from "lucide-react";
import { MESSY_BRIDGE_PRESETS, type MessyBridgePreset } from "../lib/bridgePresets.js";
import { compressImageForUpload } from "../lib/imageCompress.js";
import type { ParsedBridgeSignals } from "../schemas/bridge.js";

interface BridgeInputPanelProps {
  onBridgeResolved: (result: {
    signals: ParsedBridgeSignals;
    usedAi: boolean;
    modelUsed?: string;
  }) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

/**
 * Messy Multimodal Input Bridge: accepts voice/speech notes, compressed
 * street/pollution photos, pasted weather/fog/GRAP bulletins, and 3 one-click presets.
 */
export const BridgeInputPanel: React.FC<BridgeInputPanelProps> = ({
  onBridgeResolved,
}) => {
  const [rawText, setRawText] = useState("");
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [mediaBase64, setMediaBase64] = useState<string | undefined>();
  const [mediaMimeType, setMediaMimeType] = useState<
    "image/jpeg" | "image/png" | "image/webp" | "audio/webm" | "audio/mpeg" | "audio/wav" | undefined
  >();
  const [mediaLabel, setMediaLabel] = useState<string>("");
  const [isListening, setIsListening] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const runBridgeParse = async (
    textToParse: string,
    voiceToParse: string,
    b64?: string,
    mime?: typeof mediaMimeType,
  ) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/bridge-parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          rawText: textToParse,
          voiceTranscript: voiceToParse,
          mediaBase64: b64,
          mediaMimeType: mime,
        }),
      });
      const data = (await res.json()) as {
        signals?: ParsedBridgeSignals;
        usedAi?: boolean;
        modelUsed?: string;
        error?: string;
      };
      if (!res.ok || !data.signals) {
        throw new Error(data.error || "Failed to parse messy input.");
      }
      onBridgeResolved({
        signals: data.signals,
        usedAi: Boolean(data.usedAi),
        modelUsed: data.modelUsed,
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
      setErrorMsg(err instanceof Error ? err.message : "Bridge request failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const handlePreset = (preset: MessyBridgePreset) => {
    setRawText(preset.rawText);
    setVoiceTranscript(preset.voiceTranscript);
    setMediaBase64(undefined);
    setMediaMimeType(undefined);
    setMediaLabel("");
    void runBridgeParse(preset.rawText, preset.voiceTranscript);
  };

  const handleToggleMic = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setErrorMsg("Web Speech API is not supported in this browser. You can type or upload audio.");
      return;
    }

    const rec = new SpeechCtor();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      setVoiceTranscript((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const compressed = await compressImageForUpload(file);
      setMediaBase64(compressed.base64);
      setMediaMimeType(compressed.mimeType);
      setMediaLabel(`Photo: ${file.name} (compressed)`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Could not process photo.");
    }
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    if (file.size > 4 * 1024 * 1024) {
      setErrorMsg("Audio file exceeds 4 MB limit.");
      return;
    }
    const allowedAudio = ["audio/webm", "audio/mpeg", "audio/wav"] as const;
    if (!(allowedAudio as readonly string[]).includes(file.type)) {
      setErrorMsg("Unsupported audio format. Use WebM, MP3, or WAV.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setMediaBase64(String(reader.result ?? ""));
      setMediaMimeType(file.type as "audio/webm" | "audio/mpeg" | "audio/wav");
      setMediaLabel(`Audio: ${file.name}`);
    };
    reader.readAsDataURL(file);
  };

  return (
    <section
      aria-labelledby="bridge-input-heading"
      className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm mt-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2
            id="bridge-input-heading"
            className="text-lg font-bold text-slate-800 flex items-center gap-2"
          >
            <Sparkles className="w-5 h-5 text-emerald-600" aria-hidden="true" />
            Messy Real-World Input Bridge
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Paste weather/fog/GRAP bulletins, speak a quick note, or upload a street/smoke photo.
            AI only extracts signals; verified CPCB &amp; GRAP rules decide the actions.
          </p>
        </div>
      </div>

      {/* 3 One-Click Messy Real-World Presets */}
      <div className="mb-4">
        <div className="text-xs font-semibold text-slate-700 mb-2">
          One-Click Messy Real-World Presets (for instant testing):
        </div>
        <div className="flex flex-wrap gap-2">
          {MESSY_BRIDGE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handlePreset(preset)}
              disabled={isLoading}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-900 border border-emerald-200 hover:bg-emerald-100 focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:opacity-50 transition-colors"
            >
              {preset.label}{" "}
              <span className="text-[10px] font-normal text-emerald-700">
                ({preset.badge})
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label
            htmlFor="bridge-raw-text"
            className="block text-xs font-semibold text-slate-700 mb-1"
          >
            Pasted News / Traffic / GRAP Bulletin
          </label>
          <textarea
            id="bridge-raw-text"
            rows={3}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="e.g. Dense fog on NH-48 Gurugram, GRAP Stage III curbs active, uncovered construction dust..."
            className="w-full rounded-xl border border-slate-300 p-3 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        <div>
          <label
            htmlFor="bridge-voice-text"
            className="block text-xs font-semibold text-slate-700 mb-1"
          >
            Voice / Quick Household Note
          </label>
          <textarea
            id="bridge-voice-text"
            rows={3}
            value={voiceTranscript}
            onChange={(e) => setVoiceTranscript(e.target.value)}
            placeholder="e.g. Dropping my child at school by car, saw open garbage burning..."
            className="w-full rounded-xl border border-slate-300 p-3 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
      </div>

      {/* Multimodal Controls */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleMic}
            aria-pressed={isListening}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border focus:outline-none focus:ring-2 focus:ring-emerald-600 ${
              isListening
                ? "bg-rose-50 text-rose-800 border-rose-300"
                : "bg-slate-50 text-slate-800 border-slate-300 hover:bg-slate-100"
            }`}
          >
            {isListening ? (
              <MicOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Mic className="w-4 h-4" aria-hidden="true" />
            )}
            {isListening ? "Stop Mic" : "Speak Note"}
          </button>

          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-50 text-slate-800 border border-slate-300 hover:bg-slate-100 cursor-pointer focus-within:ring-2 focus-within:ring-emerald-600">
            <Camera className="w-4 h-4" aria-hidden="true" />
            <span>Upload Street Photo</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handlePhotoUpload}
              className="sr-only"
            />
          </label>

          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-50 text-slate-800 border border-slate-300 hover:bg-slate-100 cursor-pointer focus-within:ring-2 focus-within:ring-emerald-600">
            <FileAudio className="w-4 h-4" aria-hidden="true" />
            <span>Upload Audio</span>
            <input
              type="file"
              accept="audio/webm,audio/mpeg,audio/wav"
              onChange={handleAudioUpload}
              className="sr-only"
            />
          </label>

          {mediaLabel && (
            <span className="inline-flex items-center gap-1 text-xs bg-emerald-50 text-emerald-800 px-2.5 py-1 rounded-full border border-emerald-200">
              {mediaLabel}
              <button
                type="button"
                aria-label="Remove attached media"
                onClick={() => {
                  setMediaBase64(undefined);
                  setMediaMimeType(undefined);
                  setMediaLabel("");
                }}
                className="hover:text-emerald-950"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={isLoading || (!rawText.trim() && !voiceTranscript.trim() && !mediaBase64)}
          onClick={() =>
            void runBridgeParse(rawText, voiceTranscript, mediaBase64, mediaMimeType)
          }
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-700 text-white hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:opacity-50"
        >
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          )}
          {isLoading ? "Bridging..." : "Bridge to Verified Actions"}
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800"
        >
          {errorMsg}
        </div>
      )}
    </section>
  );
};

