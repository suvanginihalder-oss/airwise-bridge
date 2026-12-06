import type { VercelRequest, VercelResponse } from "@vercel/node";
import { MessyBridgeInputSchema } from "../src/schemas/bridge.js";
import { redactPii, validateUploadMagicBytes } from "../src/lib/security.js";
import { parseMessyInputWithGemini } from "../src/lib/ai/bridgeParser.js";
import { checkRateLimit, getCached, setCached } from "../src/lib/rateLimit.js";
import { getClientIp } from "../src/lib/clientIp.js";

/**
 * Vercel Serverless Route: POST /api/bridge-parse
 * Validates messy multimodal inputs (MIME + magic bytes <= 4MB),
 * redacts PII before logging, and parses structured signals via @google/genai
 * with deterministic fallback.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const clientIp = getClientIp(req);
  const { allowed } = checkRateLimit(`bridge_${clientIp}`, 20, 60_000);
  if (!allowed) {
    return res.status(429).json({
      error: "Rate limit exceeded. Please wait a minute before parsing again.",
    });
  }

  const parsedInput = MessyBridgeInputSchema.safeParse(req.body);
  if (!parsedInput.success) {
    return res.status(400).json({
      error: "Invalid bridge input payload.",
      details: parsedInput.error.flatten().fieldErrors,
    });
  }

  const { rawText, voiceTranscript, mediaBase64, mediaMimeType } = parsedInput.data;
  if (!rawText.trim() && !voiceTranscript.trim() && !mediaBase64) {
    return res.status(400).json({
      error: "Please provide text, voice transcript, or a photo/audio file.",
    });
  }

  if (mediaBase64) {
    if (!mediaMimeType) {
      return res.status(400).json({ error: "mediaMimeType is required when uploading media." });
    }
    const validation = validateUploadMagicBytes(mediaBase64, mediaMimeType);
    if (!validation.valid) {
      console.warn(
        `Rejected upload from ${clientIp}: ${redactPii(validation.reason ?? "invalid file")}`,
      );
      return res.status(400).json({ error: validation.reason ?? "Invalid media upload." });
    }
  }

  const cacheKey = `bridge_${rawText.slice(0, 120)}_${voiceTranscript.slice(0, 120)}_${mediaMimeType ?? "none"}`;
  const cached = getCached<{ signals: unknown; usedAi: boolean; modelUsed?: string }>(cacheKey);
  if (cached && !mediaBase64) {
    return res.status(200).json(cached);
  }

  const result = await parseMessyInputWithGemini({
    rawText,
    voiceTranscript,
    mediaBase64,
    mediaMimeType,
  });

  if (!mediaBase64) {
    setCached(cacheKey, result, 15 * 60 * 1000);
  }

  return res.status(200).json(result);
}

