import { z } from "zod";

/**
 * Allowed MIME types for uploaded street/pollution photos and voice/audio notes.
 */
export const ALLOWED_UPLOAD_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "audio/webm",
  "audio/mpeg",
  "audio/wav",
] as const;

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB

/**
 * Strict schema for messy multimodal bridge inputs from the client.
 */
export const MessyBridgeInputSchema = z.object({
  rawText: z.string().max(4000).default(""),
  voiceTranscript: z.string().max(2000).default(""),
  presetId: z.string().max(80).optional(),
  mediaBase64: z.string().max(6_000_000).optional(),
  mediaMimeType: z.enum(ALLOWED_UPLOAD_MIME_TYPES).optional(),
  mediaFileName: z.string().max(180).optional(),
});

export type MessyBridgeInput = z.infer<typeof MessyBridgeInputSchema>;

/**
 * Lenient schema for Gemini-parsed structured signals.
 * Uses catch/defaults so partial or noisy model output never crashes the pipeline.
 */
export const ParsedBridgeSignalsSchema = z.object({
  cityGuess: z.string().min(2).max(60).catch("Delhi"),
  commuteIntent: z
    .enum(["car", "two_wheeler", "public_transit", "walk_cycle", "wfh", "unknown"])
    .catch("unknown"),
  householdProfile: z
    .object({
      hasChildren: z.boolean().catch(false),
      hasElderly: z.boolean().catch(false),
      hasRespiratoryOrHeart: z.boolean().catch(false),
      hasPregnancy: z.boolean().catch(false),
    })
    .catch({
      hasChildren: false,
      hasElderly: false,
      hasRespiratoryOrHeart: false,
      hasPregnancy: false,
    }),
  visualPollutionSource: z
    .enum([
      "none",
      "open_waste_burning",
      "construction_dust",
      "vehicular_haze",
      "industrial_smoke",
      "general_smog",
    ])
    .catch("none"),
  grapNewsSignals: z
    .object({
      mentionedStage: z.enum(["none", "I", "II", "III", "IV"]).catch("none"),
      mentionsSchoolClosure: z.boolean().catch(false),
      mentionsConstructionBan: z.boolean().catch(false),
      mentionsFogOrInversion: z.boolean().catch(false),
    })
    .catch({
      mentionedStage: "none",
      mentionsSchoolClosure: false,
      mentionsConstructionBan: false,
      mentionsFogOrInversion: false,
    }),
  confidence: z.number().min(0).max(1).catch(0.6),
});

export type ParsedBridgeSignals = z.infer<typeof ParsedBridgeSignalsSchema>;

/**
 * Structured, human-reviewed Municipal / Green-App pollution report packet.
 */
export const CivicReportDraftSchema = z.object({
  title: z.string(),
  category: z.enum(["open_waste_burning", "construction_dust", "industrial_smoke"]),
  city: z.string(),
  severity: z.enum(["Moderate", "High", "Critical"]),
  observedSource: z.string(),
  aqiContext: z.string(),
  recommendedAuthority: z.string(),
  bodyText: z.string(),
  requiresHumanReview: z.literal(true),
});

export type CivicReportDraft = z.infer<typeof CivicReportDraftSchema>;

