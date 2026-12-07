// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCivicReportDraft } from "../lib/civicReport.js";
import { compressImageForUpload } from "../lib/imageCompress.js";
import { evaluateGrapRules } from "../lib/grapRules.js";
import {
  redactPii,
  validateUploadMagicBytes,
  wrapUntrustedXml,
} from "../lib/security.js";
import {
  parseMessyInputDeterministic,
  parseMessyInputWithGemini,
} from "../lib/ai/bridgeParser.js";
import { buildFallbackAirQuality } from "../lib/fallbackAirQuality.js";
import { MAX_UPLOAD_BYTES, type ParsedBridgeSignals } from "../schemas/bridge.js";

const mockGenerateContent = vi.hoisted(() => vi.fn());

vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent: mockGenerateContent };
  },
}));

function makeSignals(
  overrides: Partial<ParsedBridgeSignals> = {},
): ParsedBridgeSignals {
  return {
    cityGuess: "Delhi",
    commuteIntent: "unknown",
    householdProfile: {
      hasChildren: false,
      hasElderly: false,
      hasRespiratoryOrHeart: false,
      hasPregnancy: false,
    },
    visualPollutionSource: "none",
    grapNewsSignals: {
      mentionedStage: "none",
      mentionsSchoolClosure: false,
      mentionsConstructionBan: false,
      mentionsFogOrInversion: false,
    },
    confidence: 0.8,
    ...overrides,
  };
}

describe("civicReport (src/lib/civicReport.ts)", () => {
  const baseAq = buildFallbackAirQuality("Delhi");

  it("returns null for non-reportable pollution sources", () => {
    expect(
      buildCivicReportDraft(makeSignals({ visualPollutionSource: "none" }), baseAq),
    ).toBeNull();
    expect(
      buildCivicReportDraft(
        makeSignals({ visualPollutionSource: "vehicular_haze" }),
        baseAq,
      ),
    ).toBeNull();
  });

  it("builds Critical, High, and Moderate drafts for reportable sources", () => {
    const critical = buildCivicReportDraft(
      makeSignals({ visualPollutionSource: "open_waste_burning" }),
      { ...baseAq, aqi: { ...baseAq.aqi, aqi: 340, band: "Very Poor" } },
    );
    expect(critical?.severity).toBe("Critical");
    expect(critical?.requiresHumanReview).toBe(true);

    const high = buildCivicReportDraft(
      makeSignals({ visualPollutionSource: "construction_dust" }),
      { ...baseAq, aqi: { ...baseAq.aqi, aqi: 240, band: "Poor" } },
    );
    expect(high?.severity).toBe("High");

    const moderate = buildCivicReportDraft(
      makeSignals({ visualPollutionSource: "industrial_smoke" }),
      { ...baseAq, aqi: { ...baseAq.aqi, aqi: 120, band: "Moderate" } },
    );
    expect(moderate?.severity).toBe("Moderate");
  });
});

describe("grapRules (src/lib/grapRules.ts)", () => {
  it("maps AQI thresholds across all 5 GRAP stages", () => {
    expect(evaluateGrapRules(120, "Moderate").stage).toBe("None");
    expect(evaluateGrapRules(220, "Poor").stage).toBe("Stage I (Poor)");
    expect(evaluateGrapRules(320, "Very Poor").stage).toBe(
      "Stage II (Very Poor)",
    );
    expect(evaluateGrapRules(420, "Severe").stage).toBe("Stage III (Severe)");
    expect(evaluateGrapRules(470, "Severe").stage).toBe("Stage IV (Severe+)");
  });

  it("upgrades GRAP stage when news signals mention a higher stage, without downgrading", () => {
    const upgraded = evaluateGrapRules(
      140,
      "Moderate",
      makeSignals({
        grapNewsSignals: {
          mentionedStage: "III",
          mentionsSchoolClosure: true,
          mentionsConstructionBan: true,
          mentionsFogOrInversion: false,
        },
      }),
    );
    expect(upgraded.stage).toBe("Stage III (Severe)");

    const notDowngraded = evaluateGrapRules(
      460,
      "Severe",
      makeSignals({
        grapNewsSignals: {
          mentionedStage: "I",
          mentionsSchoolClosure: false,
          mentionsConstructionBan: false,
          mentionsFogOrInversion: false,
        },
      }),
    );
    expect(notDowngraded.stage).toBe("Stage IV (Severe+)");
  });
});

describe("security (src/lib/security.ts)", () => {
  it("wraps untrusted XML safely and redacts PII", () => {
    const wrapped = wrapUntrustedXml("note!bad", " <script>hi</script> ");
    expect(wrapped).toBe("<note_bad>\n&lt;script&gt;hi&lt;/script&gt;\n</note_bad>");

    const redacted = redactPii(
      "Email user@example.com plate DL 01 AB 1234 phone +91 98765 43210 AQI 350",
    );
    expect(redacted).toContain("[REDACTED_EMAIL]");
    expect(redacted).toContain("[REDACTED_PLATE]");
    expect(redacted).toContain("[REDACTED_PHONE]");
    expect(redacted).toContain("AQI 350");
  });

  it("validates MIME types, base64 syntax, size bounds, and magic bytes", () => {
    expect(validateUploadMagicBytes("AAAA", "application/pdf").valid).toBe(false);
    expect(validateUploadMagicBytes("not@base64!", "image/jpeg").valid).toBe(false);
    expect(validateUploadMagicBytes("====", "image/jpeg").valid).toBe(false);

    const oversized = Buffer.alloc(MAX_UPLOAD_BYTES + 1, 0xff).toString("base64");
    expect(validateUploadMagicBytes(oversized, "image/jpeg").reason).toContain(
      "4 MB limit",
    );

    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString("base64");
    expect(
      validateUploadMagicBytes(`data:image/jpeg;base64,${jpeg}`, "image/jpeg").valid,
    ).toBe(true);
    expect(validateUploadMagicBytes("AAAAAA==", "image/jpeg").valid).toBe(false);

    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64");
    expect(validateUploadMagicBytes(png, "image/png").valid).toBe(true);
    expect(validateUploadMagicBytes("AAAAAA==", "image/png").valid).toBe(false);

    const webp = Buffer.concat([
      Buffer.from("RIFF", "ascii"),
      Buffer.alloc(4),
      Buffer.from("WEBP", "ascii"),
    ]).toString("base64");
    expect(validateUploadMagicBytes(webp, "image/webp").valid).toBe(true);
    expect(validateUploadMagicBytes(png, "image/webp").valid).toBe(false);

    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]).toString("base64");
    expect(validateUploadMagicBytes(webm, "audio/webm").valid).toBe(true);
    expect(validateUploadMagicBytes("AAAAAA==", "audio/webm").valid).toBe(false);

    const wav = Buffer.concat([
      Buffer.from("RIFF", "ascii"),
      Buffer.alloc(4),
      Buffer.from("WAVE", "ascii"),
    ]).toString("base64");
    expect(validateUploadMagicBytes(wav, "audio/wav").valid).toBe(true);
    expect(validateUploadMagicBytes(webp, "audio/wav").valid).toBe(false);

    const mp3Id3 = Buffer.from("ID3\x03\x00", "binary").toString("base64");
    const mp3Sync = Buffer.from([0xff, 0xfb, 0x90, 0x00]).toString("base64");
    expect(validateUploadMagicBytes(mp3Id3, "audio/mpeg").valid).toBe(true);
    expect(validateUploadMagicBytes(mp3Sync, "audio/mpeg").valid).toBe(true);
    expect(validateUploadMagicBytes("AAAAAA==", "audio/mpeg").valid).toBe(false);
  });
});

describe("imageCompress (src/lib/imageCompress.ts)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("downscales images and returns compressed JPEG base64", async () => {
    vi.stubGlobal(
      "FileReader",
      class {
        result: string | null = null;
        onload: (() => void) | null = null;
        readAsDataURL() {
          this.result = "data:image/png;base64,ZmFrZQ==";
          this.onload?.();
        }
      },
    );
    vi.stubGlobal(
      "Image",
      class {
        width = 2048;
        height = 1024;
        onload: (() => void) | null = null;
        set src(_v: string) {
          this.onload?.();
        }
      },
    );

    const drawImage = vi.fn();
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = origCreate(tag);
      if (tag === "canvas") {
        Object.assign(el, {
          getContext: () => ({ drawImage }),
          toDataURL: () => "data:image/jpeg;base64,compressed",
        });
      }
      return el;
    });

    const file = new File(["fake"], "smog.png", { type: "image/png" });
    const out = await compressImageForUpload(file);
    expect(out).toEqual({
      base64: "data:image/jpeg;base64,compressed",
      mimeType: "image/jpeg",
    });
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1024, 512);
  });

  it("rejects cleanly on FileReader error, invalid image, or missing canvas context", async () => {
    vi.stubGlobal(
      "FileReader",
      class {
        onerror: (() => void) | null = null;
        readAsDataURL() {
          this.onerror?.();
        }
      },
    );
    const file = new File(["bad"], "bad.png", { type: "image/png" });
    await expect(compressImageForUpload(file)).rejects.toThrow(
      "Failed to read image file.",
    );

    vi.stubGlobal(
      "FileReader",
      class {
        result = "data:image/png;base64,ZmFrZQ==";
        onload: (() => void) | null = null;
        readAsDataURL() {
          this.onload?.();
        }
      },
    );
    vi.stubGlobal(
      "Image",
      class {
        onerror: (() => void) | null = null;
        set src(_v: string) {
          this.onerror?.();
        }
      },
    );
    await expect(compressImageForUpload(file)).rejects.toThrow(
      "Invalid image file.",
    );

    vi.stubGlobal(
      "Image",
      class {
        width = 800;
        height = 600;
        onload: (() => void) | null = null;
        set src(_v: string) {
          this.onload?.();
        }
      },
    );
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = origCreate(tag);
      if (tag === "canvas") {
        Object.assign(el, { getContext: () => null });
      }
      return el;
    });
    await expect(compressImageForUpload(file)).rejects.toThrow(
      "Canvas 2D context unavailable.",
    );
  });
});

describe("bridgeParser (src/lib/ai/bridgeParser.ts)", () => {
  const originalKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalKey;
    }
    mockGenerateContent.mockReset();
  });

  it("extracts cities, commute intents, pollution sources, and GRAP stages deterministically", () => {
    const p1 = parseMessyInputDeterministic(
      "Noida GRAP Stage IV school closure & open burning garbage smoke",
      "Taking metro with asthma kids",
    );
    expect(p1.cityGuess).toBe("Noida");
    expect(p1.commuteIntent).toBe("public_transit");
    expect(p1.visualPollutionSource).toBe("open_waste_burning");
    expect(p1.grapNewsSignals.mentionedStage).toBe("IV");
    expect(p1.householdProfile.hasChildren).toBe(true);
    expect(p1.householdProfile.hasRespiratoryOrHeart).toBe(true);

    expect(parseMessyInputDeterministic("Work from home", "").commuteIntent).toBe(
      "wfh",
    );
    expect(
      parseMessyInputDeterministic("Riding scooter", "").commuteIntent,
    ).toBe("two_wheeler");
    expect(parseMessyInputDeterministic("Cycling", "").commuteIntent).toBe(
      "walk_cycle",
    );
    expect(parseMessyInputDeterministic("Driving car", "").commuteIntent).toBe(
      "car",
    );

    expect(
      parseMessyInputDeterministic("Uncovered construction dust", "")
        .visualPollutionSource,
    ).toBe("construction_dust");
    expect(
      parseMessyInputDeterministic("Factory chimney smoke", "")
        .visualPollutionSource,
    ).toBe("industrial_smoke");
    expect(
      parseMessyInputDeterministic("Heavy traffic jam", "")
        .visualPollutionSource,
    ).toBe("vehicular_haze");
    expect(
      parseMessyInputDeterministic("Dense fog haze", "").visualPollutionSource,
    ).toBe("general_smog");

    expect(
      parseMessyInputDeterministic("Stage III", "").grapNewsSignals.mentionedStage,
    ).toBe("III");
    expect(
      parseMessyInputDeterministic("Stage II", "").grapNewsSignals.mentionedStage,
    ).toBe("II");
    expect(
      parseMessyInputDeterministic("Stage I", "").grapNewsSignals.mentionedStage,
    ).toBe("I");
  });

  it("uses Gemini when API key is set and falls back cleanly on error", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify(
        makeSignals({ cityGuess: "Mumbai", commuteIntent: "public_transit" }),
      ),
    });

    const aiRes = await parseMessyInputWithGemini({
      rawText: "Mumbai rain haze",
      voiceTranscript: "",
      mediaBase64: "data:image/jpeg;base64,/9j/4A==",
      mediaMimeType: "image/jpeg",
    });
    expect(aiRes.usedAi).toBe(true);
    expect(aiRes.signals.cityGuess).toBe("Mumbai");

    mockGenerateContent.mockRejectedValueOnce(new Error("429 quota"));
    const fallbackRes = await parseMessyInputWithGemini({
      rawText: "Jaipur stage II dust",
      voiceTranscript: "",
    });
    expect(fallbackRes.usedAi).toBe(false);
    expect(fallbackRes.signals.cityGuess).toBe("Jaipur");
  });
});