import { createHash } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { checkRateLimit } from "../../src/lib/rateLimit.js";
import { getClientIp } from "../../src/lib/clientIp.js";

export interface RouteGuardOptions {
  method: "GET" | "POST";
  rateLimitPrefix: string;
  maxRequests: number;
  windowMs: number;
  rateLimitError: string;
  exposeHeaders?: string[];
}

export type PostGuardOptions = Omit<RouteGuardOptions, "method">;

/** Builds a collision-resistant SHA-256 cache key for arbitrary request payloads. */
export function hashCacheKey(prefix: string, payload: unknown): string {
  const digest = createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");
  return `${prefix}_${digest}`;
}

/**
 * Applies standard CORS headers, handles OPTIONS preflight, enforces the allowed
 * HTTP method, and applies prefixed per-IP sliding-window rate limiting.
 */
export function applyCorsAndGuards(
  req: VercelRequest,
  res: VercelResponse,
  options: RouteGuardOptions,
): boolean {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", `${options.method}, OPTIONS`);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (options.exposeHeaders?.length) {
    res.setHeader(
      "Access-Control-Expose-Headers",
      options.exposeHeaders.join(", "),
    );
  }

  if (req.method === "OPTIONS") {
    res.status(200).end();
    return false;
  }

  if (req.method !== options.method) {
    res.status(405).json({ error: "Method not allowed" });
    return false;
  }

  const clientIp = getClientIp(req);
  const { allowed } = checkRateLimit(
    `${options.rateLimitPrefix}_${clientIp}`,
    options.maxRequests,
    options.windowMs,
  );

  if (!allowed) {
    res.status(429).json({ error: options.rateLimitError });
    return false;
  }

  return true;
}

/** Convenience wrapper for POST endpoints. */
export function applyPostCorsAndGuards(
  req: VercelRequest,
  res: VercelResponse,
  options: PostGuardOptions,
): boolean {
  return applyCorsAndGuards(req, res, { ...options, method: "POST" });
}