import React, { useState, useMemo, useRef, lazy, Suspense } from "react";
import { Wind, Info, Sparkles, RefreshCw } from "lucide-react";
import type { HouseholdProfile } from "./types/index.js";
import { analyzeTimeWindows } from "./lib/timeWindow.js";
import { generateBaselineAdvice } from "./lib/baselineAdvice.js";
import { evaluateGrapRules } from "./lib/grapRules.js";
import { buildCivicReportDraft } from "./lib/civicReport.js";
import type { ParsedBridgeSignals } from "./schemas/bridge.js";
import { useAirWiseSession } from "./hooks/useAirWiseSession.js";

import { AlertBanner } from "./components/AlertBanner.js";
import { AQIGauge } from "./components/AQIGauge.js";
import { PollutantCards } from "./components/PollutantCards.js";
import { ForecastChart } from "./components/ForecastChart.js";
import { AppHeader } from "./components/AppHeader.js";
import { RegionFilterCard } from "./components/RegionFilterCard.js";
import { BaselineProtocolsCard } from "./components/BaselineProtocolsCard.js";
import { BridgeInputPanel } from "./components/BridgeInputPanel.js";
import { GrapRoutineCard } from "./components/GrapRoutineCard.js";
import { CivicReportModal } from "./components/CivicReportModal.js";
import { ErrorBoundary } from "./components/ErrorBoundary.js";

const DEFAULT_FALLBACK_AQI = 250;
const DEFAULT_FALLBACK_BAND = "Poor" as const;

const MyPlanView = lazy(() =>
  import("./components/MyPlanView.js").then((m) => ({ default: m.MyPlanView })),
);
const ChatDrawer = lazy(() =>
  import("./components/ChatDrawer.js").then((m) => ({ default: m.ChatDrawer })),
);
const ProfileFormModal = lazy(() =>
  import("./components/ProfileFormModal.js").then((m) => ({
    default: m.ProfileFormModal,
  })),
);

export function App() {
  const [activeTab, setActiveTab] = useState<"dashboard" | "plan">("dashboard");
  const [bridgeSignals, setBridgeSignals] =
    useState<ParsedBridgeSignals | null>(null);
  const [showCivicModal, setShowCivicModal] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [selectedRegion, setSelectedRegion] = useState<string>("All");

  const dashboardTabRef = useRef<HTMLButtonElement>(null);
  const planTabRef = useRef<HTMLButtonElement>(null);

  const {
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
  } = useAirWiseSession(activeTab);

  const handleSaveProfile = (updated: HouseholdProfile) => {
    updateProfile(updated);
    setActiveTab("plan");
  };

  const handleBridgeResolved = ({
    signals,
  }: {
    signals: ParsedBridgeSignals;
  }) => {
    setBridgeSignals(signals);
    if (
      signals.cityGuess &&
      signals.cityGuess.toLowerCase() !== profile.city.toLowerCase()
    ) {
      selectCity(signals.cityGuess);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setActiveTab("plan");
      planTabRef.current?.focus();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setActiveTab("dashboard");
      dashboardTabRef.current?.focus();
    }
  };

  const timeWindows = useMemo(
    () => analyzeTimeWindows(aqData?.hourly || []),
    [aqData?.hourly],
  );

  const baselineAdvice = useMemo(
    () => generateBaselineAdvice(aqData?.aqi.band || DEFAULT_FALLBACK_BAND, profile),
    [aqData?.aqi.band, profile],
  );

  const grapEvaluation = useMemo(
    () =>
      aqData
        ? evaluateGrapRules(
            aqData.aqi.aqi,
            aqData.aqi.band,
            bridgeSignals ?? undefined,
          )
        : null,
    [aqData, bridgeSignals],
  );

  const civicDraft = useMemo(
    () =>
      aqData && bridgeSignals
        ? buildCivicReportDraft(bridgeSignals, aqData)
        : null,
    [aqData, bridgeSignals],
  );

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 z-50 bg-emerald-600 text-white px-4 py-2 rounded-lg font-bold shadow-lg"
      >
        Skip to main content
      </a>

      {aqData && (
        <AlertBanner
          band={aqData.aqi.band}
          aqi={aqData.aqi.aqi}
          city={aqData.city}
        />
      )}

      <AppHeader
        searchInput={searchInput}
        onSearchInputChange={setSearchInput}
        onCitySubmit={selectCity}
        loadingAq={loadingAq}
        onOpenProfile={() => setIsProfileModalOpen(true)}
        onOpenChat={() => setIsChatOpen(true)}
      />

      <main
        id="main-content"
        className="flex-1 max-w-6xl mx-auto px-4 sm:px-6 py-6 w-full"
      >
        {errorNotice && (
          <div
            role="status"
            className="mb-6 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5"
          >
            <Info
              className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>{errorNotice}</span>
          </div>
        )}

        <RegionFilterCard
          selectedRegion={selectedRegion}
          onSelectRegion={setSelectedRegion}
          activeCity={profile.city}
          onSelectCity={selectCity}
        />

        <div
          role="tablist"
          aria-label="AirWise Sections"
          onKeyDown={handleTabKeyDown}
          className="flex border-b border-slate-200 mb-6 gap-6"
        >
          <button
            ref={dashboardTabRef}
            type="button"
            role="tab"
            id="tab-dashboard"
            aria-selected={activeTab === "dashboard"}
            aria-controls="panel-dashboard"
            tabIndex={activeTab === "dashboard" ? 0 : -1}
            onClick={() => setActiveTab("dashboard")}
            className={`pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-emerald-500 focus:outline-none rounded-t ${
              activeTab === "dashboard"
                ? "border-emerald-600 text-emerald-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Wind className="w-4 h-4" aria-hidden="true" />
            <span>Live Air Quality &amp; Forecast</span>
          </button>

          <button
            ref={planTabRef}
            type="button"
            role="tab"
            id="tab-plan"
            aria-selected={activeTab === "plan"}
            aria-controls="panel-plan"
            tabIndex={activeTab === "plan" ? 0 : -1}
            onClick={() => setActiveTab("plan")}
            className={`pb-3 text-sm font-bold border-b-2 transition-colors flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-emerald-500 focus:outline-none rounded-t ${
              activeTab === "plan"
                ? "border-emerald-600 text-emerald-700"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Sparkles className="w-4 h-4 text-emerald-600" aria-hidden="true" />
            <span>My Personalized Plan</span>
            {loadingPlan && (
              <RefreshCw
                className="w-3.5 h-3.5 animate-spin text-slate-400"
                aria-hidden="true"
              />
            )}
          </button>
        </div>

        <div
          role="tabpanel"
          id="panel-dashboard"
          aria-labelledby="tab-dashboard"
          hidden={activeTab !== "dashboard"}
        >
          {aqData && grapEvaluation ? (
            <div>
              <BridgeInputPanel onBridgeResolved={handleBridgeResolved} />
              <AQIGauge data={aqData} />
              <GrapRoutineCard
                grap={grapEvaluation}
                city={aqData.city}
                aqi={aqData.aqi.aqi}
                civicDraft={civicDraft}
                onOpenCivicModal={() => setShowCivicModal(true)}
              />
              {showCivicModal && civicDraft && (
                <CivicReportModal
                  draft={civicDraft}
                  onClose={() => setShowCivicModal(false)}
                />
              )}
              <PollutantCards pollutants={aqData.current} />
              <ForecastChart
                hourly={aqData.hourly}
                timeWindows={timeWindows}
              />
              <BaselineProtocolsCard
                band={aqData.aqi.band}
                advice={baselineAdvice}
                onViewPlan={() => setActiveTab("plan")}
              />
            </div>
          ) : (
            <div className="p-12 text-center text-slate-500">
              <RefreshCw
                className="w-8 h-8 animate-spin mx-auto text-emerald-600 mb-2"
                aria-hidden="true"
              />
              <p>Fetching real air quality data for {profile.city}...</p>
            </div>
          )}
        </div>

        <div
          role="tabpanel"
          id="panel-plan"
          aria-labelledby="tab-plan"
          hidden={activeTab !== "plan"}
        >
          {plan ? (
            <ErrorBoundary fallbackTitle="Unable to display your personalized plan.">
              <Suspense
                fallback={
                  <div className="p-12 text-center text-slate-500">
                    Loading plan view...
                  </div>
                }
              >
                <MyPlanView
                  plan={plan}
                  profile={profile}
                  onRegenerate={regeneratePlan}
                  isLoading={loadingPlan}
                />
              </Suspense>
            </ErrorBoundary>
          ) : (
            <div className="p-12 text-center text-slate-500">
              <RefreshCw
                className="w-8 h-8 animate-spin mx-auto text-emerald-600 mb-2"
                aria-hidden="true"
              />
              <p>Synthesizing personalized low-emission routine...</p>
            </div>
          )}
        </div>
      </main>

      <footer className="bg-white border-t border-slate-200 mt-12 py-8 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div>
            <p className="font-semibold text-slate-700">
              AirWise Bridge • Built for PromptWars x Hoollow 1.0
            </p>
            <p className="mt-1">
              Required Attribution:{" "}
              <strong>
                Air quality data by Open-Meteo.com, CAMS ENSEMBLE data provider
              </strong>
              .
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              CPCB National Air Quality Index (NAQI) Breakpoint Standards (2014)
              &amp; WHO Global Air Quality Guidelines (2021).
            </p>
          </div>
          <div className="flex items-center gap-4 text-emerald-700 font-semibold">
            <button
              type="button"
              onClick={() => setIsProfileModalOpen(true)}
              className="hover:underline focus-visible:ring-2 focus-visible:ring-emerald-500 focus:outline-none rounded"
            >
              Household Profile
            </button>
            <span aria-hidden="true">•</span>
            <button
              type="button"
              onClick={() => setIsChatOpen(true)}
              className="hover:underline focus-visible:ring-2 focus-visible:ring-emerald-500 focus:outline-none rounded"
            >
              Ask AI Assistant
            </button>
          </div>
        </div>
      </footer>

      <ErrorBoundary fallbackTitle="Unable to load assistant drawer.">
        <Suspense fallback={null}>
          {isChatOpen && (
            <ChatDrawer
              isOpen={isChatOpen}
              onClose={() => setIsChatOpen(false)}
              city={aqData?.city || profile.city}
              aqi={aqData?.aqi.aqi ?? DEFAULT_FALLBACK_AQI}
              band={aqData?.aqi.band || DEFAULT_FALLBACK_BAND}
              members={profile.members}
            />
          )}
        </Suspense>
      </ErrorBoundary>

      <ErrorBoundary fallbackTitle="Unable to load profile editor.">
        <Suspense fallback={null}>
          {isProfileModalOpen && (
            <ProfileFormModal
              isOpen={isProfileModalOpen}
              onClose={() => setIsProfileModalOpen(false)}
              profile={profile}
              onSave={handleSaveProfile}
            />
          )}
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

export default App;