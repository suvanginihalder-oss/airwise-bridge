import type { VercelRequest, VercelResponse } from "@vercel/node";
import { MessyBridgeInputSchema } from "../src/schemas/bridge.js";
import { redactPii, validateUploadMagicBytes } from "../src/lib/security.js";
import { parseMessyInputWithGemini } from "../src/lib/ai/bridgeParser.js";
import { getCached, setCached } from "../src/lib/rateLimit.js";
import { applyPostCorsAndGuards, hashCacheKey } from "./_lib/routeHelpers.js";

const BRIDGE_RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60_000;
const BRIDGE_CACHE_TTL_MS = 15 * 60 * 1000;

type BridgeParseResult = Awaited<ReturnType<typeof parseMessyInputWithGemini>>;

/**
 * Vercel Serverless Route: POST /api/bridge-parse
 * Validates messy multimodal inputs (MIME + magic bytes <= 4MB),
 * redacts PII before logging, and parses structured signals via @google/genai
 * with deterministic fallback.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const proceed = applyPostCorsAndGuards(req, res, {
    rateLimitPrefix: "bridge",
    maxRequests: BRIDGE_RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
    rateLimitError:
      "Rate limit exceeded. Please wait a minute before parsing again.",
  });
  if (!proceed) return;

  const parsedInput = MessyBridgeInputSchema.safeParse(req.body);
  if (!parsedInput.success) {
    return res.status(400).json({
      error: "Invalid bridge input payload.",
      details: parsedInput.error.flatten().fieldErrors,
    });
  }

  const { rawText, voiceTranscript, mediaBase64, mediaMimeType } =
    parsedInput.data;

  if (!rawText.trim() && !voiceTranscript.trim() && !mediaBase64) {
    return res.status(400).json({
      error: "Please provide text, voice transcript, or a photo/audio file.",
    });
  }

  if (mediaBase64) {
    if (!mediaMimeType) {
      return res.status(400).json({
        error: "mediaMimeType is required when uploading media.",
      });
    }
    const validation = validateUploadMagicBytes(mediaBase64, mediaMimeType);
    if (!validation.valid) {
      console.warn(
        `Rejected media upload: ${redactPii(validation.reason ?? "invalid file")}`,
      );
      return res.status(400).json({
        error: validation.reason ?? "Invalid media upload.",
      });
    }
  }

  const cacheKey = mediaBase64
    ? null
    : hashCacheKey("bridge", { rawText, voiceTranscript });

  if (cacheKey) {
    const cached = getCached<BridgeParseResult>(cacheKey);
    if (cached) {
      return res.status(200).json(cached);
    }
  }

  try {
    const result = await parseMessyInputWithGemini({
      rawText,
      voiceTranscript,
      mediaBase64,
      mediaMimeType,
    });

    if (cacheKey) {
      setCached(cacheKey, result, BRIDGE_CACHE_TTL_MS);
    }

    return res.status(200).json(result);
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Unexpected parse error";
    console.warn(`Bridge parse failed: ${redactPii(message.slice(0, 200))}`);
    return res.status(500).json({
      error: "Failed to parse bridge input.",
    });
  }
}