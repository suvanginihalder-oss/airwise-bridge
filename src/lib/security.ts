import {
  ALLOWED_UPLOAD_MIME_TYPES,
  MAX_UPLOAD_BYTES,
} from "../schemas/bridge.js";

const BYTES_PER_MB = 1024 * 1024;
const BASE64_PATTERN = /^[A-Za-z0-9+/=]+$/;

export interface UploadValidationResult {
  valid: boolean;
  reason?: string;
  byteLength?: number;
}

interface MagicByteCheck {
  label: string;
  matches: (buffer: Buffer) => boolean;
}

const MAGIC_BYTE_VALIDATORS: Record<string, MagicByteCheck> = {
  "image/jpeg": {
    label: "JPEG image",
    matches: (buf) => buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  },
  "image/png": {
    label: "PNG image",
    matches: (buf) =>
      buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47,
  },
  "image/webp": {
    label: "WebP image",
    matches: (buf) =>
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP",
  },
  "audio/webm": {
    label: "WebM audio",
    matches: (buf) =>
      buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3,
  },
  "audio/wav": {
    label: "WAV audio",
    matches: (buf) =>
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WAVE",
  },
  "audio/mpeg": {
    label: "MP3 audio",
    matches: (buf) => {
      const id3 = buf.subarray(0, 3).toString("ascii") === "ID3";
      const b0 = buf[0] ?? 0;
      const b1 = buf[1] ?? 0;
      const mpegSync = b0 === 0xff && (b1 & 0xe0) === 0xe0;
      return id3 || mpegSync;
    },
  },
};

/**
 * Wraps untrusted user text, voice transcripts, or pasted news/traffic snippets
 * in XML delimiter tags to mitigate prompt injection.
 */
export function wrapUntrustedXml(tagName: string, content: string): string {
  const safeTag = tagName.replace(/[^a-zA-Z0-9_-]/g, "_");
  const sanitized = content
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .trim();
  return `<${safeTag}>\n${sanitized}\n</${safeTag}>`;
}

/**
 * Redacts PII (Indian/international phone numbers, email addresses, and vehicle plates)
 * before any server-side logging.
 */
export function redactPii(input: string): string {
  return input
    .replace(
      /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
      "[REDACTED_EMAIL]",
    )
    .replace(
      /\b[A-Z]{2}[\s-]?\d{1,2}[\s-]?[A-Z]{1,3}[\s-]?\d{3,4}\b/gi,
      "[REDACTED_PLATE]",
    )
    .replace(
      /(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4,5}/g,
      (match) => {
        const digits = match.replace(/\D/g, "");
        return digits.length >= 10 ? "[REDACTED_PHONE]" : match;
      },
    );
}

/**
 * Validates uploaded media base64 payload against MIME allowlist,
 * maximum size (<= 4 MB), and magic-byte file signatures.
 */
export function validateUploadMagicBytes(
  base64Data: string,
  mimeType: string,
): UploadValidationResult {
  if (!(ALLOWED_UPLOAD_MIME_TYPES as readonly string[]).includes(mimeType)) {
    return { valid: false, reason: `Unsupported MIME type: ${mimeType}` };
  }

  const cleanBase64 = base64Data.includes(",")
    ? (base64Data.split(",")[1] ?? "")
    : base64Data;

  if (!cleanBase64 || !BASE64_PATTERN.test(cleanBase64)) {
    return { valid: false, reason: "Invalid base64 payload." };
  }

  const buffer = Buffer.from(cleanBase64, "base64");
  if (buffer.byteLength === 0) {
    return { valid: false, reason: "Empty file upload." };
  }
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    return {
      valid: false,
      reason: `File exceeds 4 MB limit (${(buffer.byteLength / BYTES_PER_MB).toFixed(2)} MB).`,
    };
  }

  const validator = MAGIC_BYTE_VALIDATORS[mimeType];
  if (validator && !validator.matches(buffer)) {
    return {
      valid: false,
      reason: `Magic-byte mismatch for ${validator.label}.`,
    };
  }

  return { valid: true, byteLength: buffer.byteLength };
}