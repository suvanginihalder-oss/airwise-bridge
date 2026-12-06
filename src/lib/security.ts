import { ALLOWED_UPLOAD_MIME_TYPES, MAX_UPLOAD_BYTES } from "../schemas/bridge.js";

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
    // Email addresses
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[REDACTED_EMAIL]")
    // Indian vehicle registration plates (e.g., DL 01 AB 1234, MH-12-DE-1433)
    .replace(/\b[A-Z]{2}[\s-]?\d{1,2}[\s-]?[A-Z]{1,3}[\s-]?\d{3,4}\b/gi, "[REDACTED_PLATE]")
    // Phone numbers (+91 / 10-digit / dashed)
    .replace(/(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4,5}/g, (match) => {
      const digits = match.replace(/\D/g, "");
      return digits.length >= 10 ? "[REDACTED_PHONE]" : match;
    });
}

export interface UploadValidationResult {
  valid: boolean;
  reason?: string;
  byteLength?: number;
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
    ? base64Data.split(",")[1] ?? ""
    : base64Data;

  if (!cleanBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
    return { valid: false, reason: "Invalid base64 payload." };
  }

  const buffer = Buffer.from(cleanBase64, "base64");
  if (buffer.byteLength === 0) {
    return { valid: false, reason: "Empty file upload." };
  }
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    return {
      valid: false,
      reason: `File exceeds 4 MB limit (${(buffer.byteLength / (1024 * 1024)).toFixed(2)} MB).`,
    };
  }

  const b0 = buffer[0];
  const b1 = buffer[1];
  const b2 = buffer[2];
  const b3 = buffer[3];

  if (mimeType === "image/jpeg") {
    if (b0 !== 0xff || b1 !== 0xd8 || b2 !== 0xff) {
      return { valid: false, reason: "Magic-byte mismatch for JPEG image." };
    }
  } else if (mimeType === "image/png") {
    if (b0 !== 0x89 || b1 !== 0x50 || b2 !== 0x4e || b3 !== 0x47) {
      return { valid: false, reason: "Magic-byte mismatch for PNG image." };
    }
  } else if (mimeType === "image/webp") {
    const riff = buffer.subarray(0, 4).toString("ascii");
    const webp = buffer.subarray(8, 12).toString("ascii");
    if (riff !== "RIFF" || webp !== "WEBP") {
      return { valid: false, reason: "Magic-byte mismatch for WebP image." };
    }
  } else if (mimeType === "audio/webm") {
    if (b0 !== 0x1a || b1 !== 0x45 || b2 !== 0xdf || b3 !== 0xa3) {
      return { valid: false, reason: "Magic-byte mismatch for WebM audio." };
    }
  } else if (mimeType === "audio/wav") {
    const riff = buffer.subarray(0, 4).toString("ascii");
    const wave = buffer.subarray(8, 12).toString("ascii");
    if (riff !== "RIFF" || wave !== "WAVE") {
      return { valid: false, reason: "Magic-byte mismatch for WAV audio." };
    }
  } else if (mimeType === "audio/mpeg") {
    const id3 = buffer.subarray(0, 3).toString("ascii") === "ID3";
    const mpegSync = b0 === 0xff && (b1 & 0xe0) === 0xe0;
    if (!id3 && !mpegSync) {
      return { valid: false, reason: "Magic-byte mismatch for MP3 audio." };
    }
  }

  return { valid: true, byteLength: buffer.byteLength };
}

