import { useState, useEffect, useCallback, useRef } from "react";
import type {
  AirQualityData,
  HouseholdProfile,
  PersonalizedPlan,
} from "../types/index.js";
import {
  loadHouseholdProfile,
  saveHouseholdProfile,
  decodeProfileShareUrl,
} from "../lib/storage.js";
import { generateDeterministicPlanFallback } from "../lib/ai/geminiAdapter.js";
import { buildFallbackAirQuality } from "../lib/fallbackAirQuality.js";

const MAX_CACHED_CITIES = 20;

function loadInitialProfile(): HouseholdProfile {
  if (typeof window !== "undefined") {
    const shareParam = new URLSearchParams(window.location.search).get("share");
    if (shareParam) {
      const decoded = decodeProfileShareUrl(shareParam);
      if (decoded) return decoded;
    }
  }
  return loadHouseholdProfile();
}

async function readApiErrorMessage(res: Response): Promise<string> {
  try {
    const body: unknown = await res.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof (body as { error: unknown }).error === "string"
    ) {
      return (body as { error: string }).error;
    }
  } catch {
    // Ignore non-JSON error bodies
  }
  return `HTTP error ${res.status}`;
}

/**
 * Manages household profile persistence, bounded air-quality caching,
 * abort-safe API fetching, and personalized plan synthesis.
 */
export function useAirWiseSession(activeTab: "dashboard" | "plan") {
  const [profile, setProfile] = useState<HouseholdProfile>(loadInitialProfile);
  const [searchInput, setSearchInput] = useState(profile.city);
  const [aqData, setAqData] = useState<AirQualityData | null>(null);
  const [plan, setPlan] = useState<PersonalizedPlan | null>(null);
  const [loadingAq, setLoadingAq] = useState(false);
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const cityCacheRef = useRef(new Map<string, AirQualityData>());
  const loadedCityRef = useRef<string | null>(null);
  const aqAbortRef = useRef<AbortController | null>(null);
  const planAbortRef = useRef<AbortController | null>(null);

  const fetchAirQuality = useCallback(async (targetCity: string) => {
    const key = targetCity.trim().toLowerCase();
    const cached = cityCacheRef.current.get(key);
    if (cached) {
      loadedCityRef.current = key;
      setAqData(cached);
      return;
    }

    aqAbortRef.current?.abort();
    const controller = new AbortController();
    aqAbortRef.current = controller;

    setLoadingAq(true);
    setErrorNotice(null);

    try {
      const res = await fetch(
        `/api/air-quality?city=${encodeURIComponent(targetCity)}`,
        { signal: controller.signal },
      );
      if (!res.ok) {
        throw new Error(await readApiErrorMessage(res));
      }

      const data = (await res.json()) as AirQualityData;
      if (cityCacheRef.current.size >= MAX_CACHED_CITIES) {
        const oldestKey = cityCacheRef.current.keys().next().value;
        if (oldestKey !== undefined) {
          cityCacheRef.current.delete(oldestKey);
        }
      }
      cityCacheRef.current.set(key, data);
      loadedCityRef.current = key;
      setAqData(data);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to fetch live air quality";
      setErrorNotice(
        `Data Notice: ${msg}. Showing verified CPCB baseline data.`,
      );
      loadedCityRef.current = key;
      setAqData(buildFallbackAirQuality(targetCity));
    } finally {
      if (!controller.signal.aborted) {
        setLoadingAq(false);
      }
    }
  }, []);

  const fetchPlan = useCallback(
    async (curProfile: HouseholdProfile, curAq: AirQualityData) => {
      planAbortRef.current?.abort();
      const controller = new AbortController();
      planAbortRef.current = controller;

      setLoadingPlan(true);
      try {
        const res = await fetch("/api/generate-plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            profile: curProfile,
            aqi: curAq.aqi.aqi,
            band: curAq.aqi.band,
            pm25: curAq.current.pm2_5,
          }),
        });

        if (!res.ok) {
          throw new Error(`Plan API error: ${res.status}`);
        }

        const data = (await res.json()) as PersonalizedPlan;
        setPlan(data);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setPlan(
          generateDeterministicPlanFallback(
            curProfile.city,
            curAq.aqi.band,
            curProfile.members,
            curProfile.commuteMode,
            curProfile.commuteDistanceKm,
          ),
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoadingPlan(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    void fetchAirQuality(profile.city);
    return () => aqAbortRef.current?.abort();
  }, [profile.city, fetchAirQuality]);

  useEffect(() => {
    return () => planAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    const cityKey = profile.city.trim().toLowerCase();
    if (
      activeTab === "plan" &&
      !plan &&
      aqData &&
      loadedCityRef.current === cityKey
    ) {
      void fetchPlan(profile, aqData);
    }
  }, [activeTab, plan, aqData, fetchPlan, profile]);

  const selectCity = useCallback((cityName: string) => {
    const clean = cityName.trim();
    if (!clean) return;
    setSearchInput(clean);
    setProfile((prev) => {
      const updated = { ...prev, city: clean };
      saveHouseholdProfile(updated);
      return updated;
    });
    setPlan(null);
  }, []);

  const updateProfile = useCallback((updated: HouseholdProfile) => {
    setProfile(updated);
    setSearchInput(updated.city);
    saveHouseholdProfile(updated);
    setPlan(null);
  }, []);

  const regeneratePlan = useCallback(() => {
    if (aqData) {
      void fetchPlan(profile, aqData);
    }
  }, [aqData, fetchPlan, profile]);

  return {
    profile,
    searchInput,
    setSearchInput,
    aqData,
    plan,
    loadingAq,
    loadingPlan,
    errorNotice,
    selectCity,
    updateProfile,
    regeneratePlan,
  };
}