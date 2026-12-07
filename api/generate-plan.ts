import type { VercelRequest, VercelResponse } from "@vercel/node";
import { z } from "zod";
import {
  callGeminiJson,
  generateDeterministicPlanFallback,
} from "../src/lib/ai/geminiAdapter.js";
import {
  buildPlanPrompts,
  PLAN_JSON_EXAMPLE,
  type AirReading,
} from "../src/lib/ai/planPrompt.js";
import { calculateCommuteSwap } from "../src/lib/emissions.js";
import { getCached, setCached } from "../src/lib/rateLimit.js";
import {
  HouseholdProfileSchema,
  PersonalizedPlanSchema,
} from "../src/types/index.js";
import type { HouseholdProfile, PersonalizedPlan } from "../src/types/index.js";
import { applyPostCorsAndGuards, hashCacheKey } from "./_lib/routeHelpers.js";

const PLAN_RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60_000;
const PLAN_CACHE_TTL_MS = 30 * 60 * 1000;
const AQI_BUCKET_SIZE = 25;

const DEFAULT_AIR_READING: AirReading = {
  known: false,
  aqi: 250,
  band: "Poor",
  pm25: 120,
};

const GeneratePlanEnvelopeSchema = z.object({
  profile: HouseholdProfileSchema,
});

const AirReadingFieldsSchema = z.object({
  aqi: z.number().finite().min(0).max(500),
  band: z.string().min(1).max(20),
  pm25: z.number().finite().min(0).max(2000),
});

function parseAirReading(body: unknown): AirReading {
  const parsed = AirReadingFieldsSchema.safeParse(body);
  if (!parsed.success) {
    return DEFAULT_AIR_READING;
  }
  return {
    known: true,
    aqi: parsed.data.aqi,
    band: parsed.data.band,
    pm25: parsed.data.pm25,
  };
}

function sendFallback(
  res: VercelResponse,
  profile: HouseholdProfile,
  reading: AirReading,
  reason: string,
) {
  const fallback = generateDeterministicPlanFallback(
    profile.city,
    reading.band,
    profile.members,
    profile.commuteMode,
    profile.commuteDistanceKm,
  );
  res.setHeader("X-AirWise-Source", "fallback");
  res.setHeader("X-AirWise-Fallback-Reason", reason);
  return res.status(200).json(fallback);
}

/**
 * Vercel Serverless Route: POST /api/generate-plan
 * Validates household profile and air reading, returns a cached or Gemini-generated
 * routine, and falls back to deterministic rules when AI is unavailable.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const proceed = applyPostCorsAndGuards(req, res, {
    rateLimitPrefix: "plan",
    maxRequests: PLAN_RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
    rateLimitError:
      "Plan generation rate limit reached. Please wait 60 seconds.",
    exposeHeaders: ["X-AirWise-Source", "X-AirWise-Fallback-Reason"],
  });
  if (!proceed) return;

  const envelope = GeneratePlanEnvelopeSchema.safeParse(req.body);
  if (!envelope.success) {
    return res.status(400).json({
      error: "Invalid request payload.",
      details: envelope.error.flatten().fieldErrors,
    });
  }

  const { profile } = envelope.data;
  const reading = parseAirReading(req.body);

  const cacheKey = hashCacheKey("plan", {
    profile,
    known: reading.known,
    band: reading.band,
    aqiStep: Math.round(reading.aqi / AQI_BUCKET_SIZE),
  });

  const cached = getCached<PersonalizedPlan>(cacheKey);
  if (cached) {
    res.setHeader("X-AirWise-Source", "live-ai");
    return res.status(200).json(cached);
  }

  if (!process.env.GEMINI_API_KEY) {
    return sendFallback(res, profile, reading, "no_api_key");
  }

  const { systemPrompt, userPrompt } = buildPlanPrompts(profile, reading);

  try {
    const { data } = await callGeminiJson<PersonalizedPlan>(
      systemPrompt,
      userPrompt,
      PersonalizedPlanSchema,
      PLAN_JSON_EXAMPLE,
    );

    const routine = data.lowEmissionRoutine;
    const routineSteps =
      routine.morning.length + routine.commute.length + routine.evening.length;
    if (routineSteps === 0 || data.indoorAirHacks.length === 0) {
      throw new Error("AI plan was empty or did not match the expected shape");
    }

    const commuteImpact = calculateCommuteSwap(
      profile.commuteMode,
      profile.commuteDistanceKm,
    );
    data.sustainableCommuteSwap = {
      ...data.sustainableCommuteSwap,
      monthlyCo2SavedKg: commuteImpact.monthlyCo2SavingsKg,
    };

    setCached(cacheKey, data, PLAN_CACHE_TTL_MS);
    res.setHeader("X-AirWise-Source", "live-ai");
    return res.status(200).json(data);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(
      `Gemini plan generation failed; delivering deterministic fallback: ${message.slice(0, 300)}`,
    );
    return sendFallback(res, profile, reading, "ai_error");
  }
}