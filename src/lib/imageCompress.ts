/**
 * Downscales an image file client-side using an HTML Canvas before upload
 * to keep payloads fast and well under the 4 MB server limit.
 */
export async function compressImageForUpload(
  file: File,
  maxDimension = 1024,
  quality = 0.78,
): Promise<{ base64: string; mimeType: "image/jpeg" | "image/webp" | "image/png" }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Invalid image file."));
    el.src = dataUrl;
  });

  const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable.");
  }
  ctx.drawImage(img, 0, 0, width, height);

  const outMime = "image/jpeg" as const;
  const compressedUrl = canvas.toDataURL(outMime, quality);
  return { base64: compressedUrl, mimeType: outMime };
}
