import type { VercelRequest, VercelResponse } from "@vercel/node";
import { computeAQI } from "../src/lib/aqi.js";
import { getCached, setCached } from "../src/lib/rateLimit.js";
import { fetchJson } from "../src/lib/fetchJson.js";
import { findIndexedCity } from "../src/lib/cityIndex.js";
import { fetchOpenAQCurrent, round1 } from "../src/lib/openAqClient.js";
import type {
  AirQualityData,
  CurrentPollutants,
  HourlyForecastItem,
} from "../src/types/index.js";
import { applyCorsAndGuards } from "./_lib/routeHelpers.js";

const AQ_RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;
const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_CONTROL = "public, s-maxage=900, stale-while-revalidate=1800";
const MIN_CITY_LENGTH = 2;
const MAX_CITY_LENGTH = 60;
const GRID_RESOLUTION_KM = 11;

interface GeocodingResult {
  results?: Array<{
    id: number;
    name: string;
    latitude: number;
    longitude: number;
    country: string;
    admin1?: string;
    timezone?: string;
  }>;
}

interface OpenMeteoAirQualityResponse {
  latitude: number;
  longitude: number;
  timezone: string;
  current?: {
    time: string;
    pm2_5: number | null;
    pm10: number | null;
    nitrogen_dioxide?: number | null;
    sulphur_dioxide?: number | null;
    ozone?: number | null;
    carbon_monoxide?: number | null;
  };
  hourly?: {
    time: string[];
    pm2_5: Array<number | null>;
    pm10: Array<number | null>;
  };
}

interface ResolvedLocation {
  latitude: number;
  longitude: number;
  resolvedCityName: string;
  timezone: string;
}

function parseCityParam(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (value ?? "Delhi").trim();
}

async function resolveCityLocation(
  city: string,
): Promise<ResolvedLocation | null> {
  const indexed = findIndexedCity(city);
  if (indexed) {
    return {
      latitude: indexed.latitude,
      longitude: indexed.longitude,
      resolvedCityName: indexed.city,
      timezone: indexed.timezone,
    };
  }

  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`;
  const geoData = await fetchJson<GeocodingResult>(geoUrl);
  const match = geoData.results?.[0];
  if (!match) {
    return null;
  }

  return {
    latitude: match.latitude,
    longitude: match.longitude,
    resolvedCityName: match.name,
    timezone: match.timezone || "auto",
  };
}

function buildHourlyForecast(
  hourly: OpenMeteoAirQualityResponse["hourly"],
): HourlyForecastItem[] {
  const times = hourly?.time ?? [];
  const pm25s = hourly?.pm2_5 ?? [];
  const pm10s = hourly?.pm10 ?? [];
  const items: HourlyForecastItem[] = [];

  for (let i = 0; i < times.length; i++) {
    const p25 = pm25s[i];
    const p10 = pm10s[i];
    if (p25 == null || p10 == null) continue;

    const pm2_5 = round1(p25);
    const pm10 = round1(p10);
    const subAqi = computeAQI({ pm2_5, pm10 });
    items.push({
      time: times[i],
      pm2_5,
      pm10,
      aqi: subAqi.aqi,
      band: subAqi.band,
    });
  }

  return items;
}

/**
 * Vercel Serverless Route: GET /api/air-quality?city=...
 * Resolves city coordinates, merges OpenAQ station readings (if available) with
 * Open-Meteo CAMS forecast data, and computes CPCB NAQI sub-indices.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const proceed = applyCorsAndGuards(req, res, {
    method: "GET",
    rateLimitPrefix: "aq",
    maxRequests: AQ_RATE_LIMIT,
    windowMs: RATE_WINDOW_MS,
    rateLimitError:
      "Rate limit exceeded. Please wait a moment before refreshing air quality data.",
  });
  if (!proceed) return;

  const city = parseCityParam(req.query.city);
  if (city.length < MIN_CITY_LENGTH || city.length > MAX_CITY_LENGTH) {
    return res.status(400).json({
      error: "Invalid city name parameter (2-60 characters required).",
    });
  }

  const cacheKey = `aq_${city.toLowerCase()}`;
  const cached = getCached<AirQualityData>(cacheKey);
  if (cached) {
    res.setHeader("Cache-Control", CACHE_CONTROL);
    res.setHeader(
      "X-AQ-Source",
      cached.isModelledEstimate ? "open-meteo-cached" : "openaq-cached",
    );
    return res.status(200).json(cached);
  }

  try {
    const location = await resolveCityLocation(city);
    if (!location) {
      return res
        .status(404)
        .json({ error: `City "${city}" not found. Please verify spelling.` });
    }

    const { latitude, longitude, resolvedCityName, timezone } = location;
    const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${latitude}&longitude=${longitude}&current=pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone&hourly=pm10,pm2_5&forecast_days=2&timezone=${encodeURIComponent(timezone)}`;

    const [openMeteoResult, openAqResult] = await Promise.allSettled([
      fetchJson<OpenMeteoAirQualityResponse>(aqUrl),
      fetchOpenAQCurrent(latitude, longitude),
    ]);

    if (openMeteoResult.status !== "fulfilled") {
      throw openMeteoResult.reason;
    }

    const aqData = openMeteoResult.value;
    const cur = aqData.current;
    if (!cur) {
      throw new Error(
        "Current air quality data missing in Open-Meteo response",
      );
    }
    if (cur.pm2_5 == null || cur.pm10 == null) {
      throw new Error("Particulate readings are unavailable for this location");
    }

    const liveStation =
      openAqResult.status === "fulfilled" ? openAqResult.value.reading : null;
    const aqSource =
      openAqResult.status === "fulfilled"
        ? openAqResult.value.status
        : "openaq-rejected";

    const currentPollutants: CurrentPollutants = {
      pm2_5: liveStation?.pm2_5 ?? round1(cur.pm2_5),
      pm10: liveStation?.pm10 ?? round1(cur.pm10),
      nitrogen_dioxide:
        liveStation?.nitrogen_dioxide ?? round1(cur.nitrogen_dioxide),
      sulphur_dioxide:
        liveStation?.sulphur_dioxide ?? round1(cur.sulphur_dioxide),
      ozone: liveStation?.ozone ?? round1(cur.ozone),
      carbon_monoxide:
        liveStation?.carbon_monoxide ?? round1(cur.carbon_monoxide),
    };

    const payload: AirQualityData = {
      city: resolvedCityName,
      latitude,
      longitude,
      timezone: aqData.timezone || timezone,
      timestamp:
        liveStation?.timestamp || cur.time || new Date().toISOString(),
      current: currentPollutants,
      aqi: computeAQI(currentPollutants),
      hourly: buildHourlyForecast(aqData.hourly),
      sourceAttribution: liveStation
        ? `Live station data by OpenAQ (${liveStation.stationName}); 48h forecast by Open-Meteo.com, CAMS ENSEMBLE`
        : "Air quality data by Open-Meteo.com, CAMS ENSEMBLE data provider",
      isModelledEstimate: !liveStation,
      gridResolutionKm: GRID_RESOLUTION_KM,
    };

    setCached(cacheKey, payload, CACHE_TTL_MS);

    res.setHeader("Cache-Control", CACHE_CONTROL);
    res.setHeader("X-AQ-Source", aqSource);
    return res.status(200).json(payload);
  } catch (error: unknown) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to fetch air quality data";
    const safeCity = city.replace(/[\r\n]/g, " ").slice(0, MAX_CITY_LENGTH);
    console.error(`Air quality fetch error for city "${safeCity}": ${message}`);
    return res.status(502).json({
      error:
        "Could not retrieve live air quality data right now. Please try again shortly.",
    });
  }
}