# AirWise Bridge

Built for **PromptWars x Hoollow 1.0** (Hack2skill).

---

## 1. Chosen Vertical

**Societal Benefit** — Helping urban families and communities across India navigate severe winter smog by bridging messy, unstructured real-world inputs (voice notes, street smoke photos, traffic/fog alerts, and GRAP bulletins) into verified, accessible, non-medical air-safety and civic actions.

---

## 2. Approach and Logic

AirWise Bridge is built on an **"AI Parses, Verified Rules Decide"** zero-hallucination architecture:

1. **AI Parses Only (`@google/genai`)**: Gemini is used strictly as a structured signal extractor (`api/bridge-parse.ts` + `src/lib/ai/bridgeParser.ts`). Untrusted user text, voice transcripts, and pasted bulletins are wrapped in XML delimiter tags (`wrapUntrustedXml`) to mitigate prompt injection. Gemini **never** invents AQI numbers or medical diagnoses.
2. **Verified Rules Decide (Deterministic TypeScript)**:
   - `src/lib/cityIndex.ts` + Open-Meteo Air Quality API fetch real pollutant concentrations (`pm2_5`, `pm10`, `no2`, `so2`, `o3`, `co`).
   - `src/lib/aqi.ts` computes exact **CPCB NAQI (2014)** breakpoint sub-indices and compares against **WHO 2021** guidelines.
   - `src/lib/timeWindow.ts` identifies the cleanest 48-hour outdoor/ventilation windows.
   - `src/lib/grapRules.ts` + `src/lib/baselineAdvice.ts` map verified AQI bands and news signals to official **CAQM GRAP Stages I–IV** and a tickable daily routine.
   - `src/lib/civicReport.ts` generates a **human-reviewed** Municipal / Green-App smoke-report draft when open waste burning or uncovered construction dust is detected (never auto-submitted).

---

## 3. How the Solution Works

```
Messy Inputs (Voice/Speech, Compressed Photo, Pasted Fog/GRAP News, 3 Presets)
   │
   ▼  POST /api/bridge-parse (MIME + Magic-Byte <= 4MB, PII Redaction, Rate Limit)
@google/genai Signal Extractor (or Deterministic Keyword Fallback)
   │
   ▼  Verified Context (cityGuess, commuteIntent, householdProfile, visualPollutionSource)
Deterministic Engines (Open-Meteo CAMS + CPCB AQI + WHO 2021 + GRAP I–IV + 48h Windows)
   │
   ▼
Accessible Outputs (WCAG 2.1/2.2 AA, Read Plan Aloud, Civic Smoke-Report Draft)
```

- **Tech Stack**: React 18, TypeScript (`strict: true`), Vite, Tailwind CSS, Recharts, Lucide, Zod, `lz-string`, `@google/genai`, Vercel Serverless Functions (`api/`), Vitest + React Testing Library.
- **Security**: Server-side `GEMINI_API_KEY`, XML prompt-injection delimiters, PII log redaction (`redactPii`), magic-byte upload validation (`validateUploadMagicBytes`), sliding-window rate limiting, and strict HTTP security headers in `vercel.json`.

---

## 4. Assumptions Made

1. **Open-Meteo CAMS Grid Limitations**: Air quality readings come from the Open-Meteo Air Quality API (CAMS ENSEMBLE ~11 km atmospheric model grid), not hyper-local ground-station monitors. The UI discloses this clearly with the attribution: *"Air quality data by Open-Meteo.com, CAMS ENSEMBLE data provider"*.
2. **Free-Tier Gemini Fallback Behavior**: If `GEMINI_API_KEY` is missing, rate-limited (HTTP 429), or unavailable, `api/bridge-parse.ts` and `api/generate-plan.ts` automatically fall back to deterministic keyword/rule engines so the app remains 100% functional.
3. **Non-Medical General Guidance Boundary**: All routines, mask notes, and GRAP advisories are strictly general environmental/civic guidance—never medical diagnosis or medication advice—and display *"General guidance, not medical advice."*


## 5. Run & Verify Locally

npm install
cp .env.example .env   
npm run lint
npx tsc --noEmit
npm run test:coverage
npm run build
