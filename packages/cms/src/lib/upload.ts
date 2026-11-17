import { api, type MediaEntry } from "./api";

const RESIZABLE = new Set(["image/jpeg", "image/png", "image/webp"]);
/** Above this, shrink in the browser first: saves bandwidth on 50 MB photos. */
const SHRINK_ABOVE_BYTES = 4 * 1024 * 1024;
const MAX_EDGE = 3200;

export interface PreparedFile {
  blob: Blob;
  name: string;
  originalSize: number;
}

/**
 * The server does the real work (WebP, sizes, metadata stripping). This only
 * reduces huge photos before they leave the browser.
 */
export async function prepare(file: File): Promise<PreparedFile> {
  const result = {
    blob: file as Blob,
    name: file.name,
    originalSize: file.size,
  };
  if (!RESIZABLE.has(file.type) || file.size <= SHRINK_ABOVE_BYTES) {
    return result;
  }
  try {
    const bitmap = await createImageBitmap(file, {
      imageOrientation: "from-image",
    });
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) {
      return result;
    }
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await canvas.convertToBlob({
      type: "image/webp",
      quality: 0.92,
    });
    if (blob.size >= file.size) {
      return result;
    }
    return {
      blob,
      name: file.name.replace(/\.[^.]+$/, ".webp"),
      originalSize: file.size,
    };
  } catch {
    return result;
  }
}

export async function uploadFile(
  file: File,
): Promise<{ entry: MediaEntry; prepared: PreparedFile }> {
  const prepared = await prepare(file);
  const entry = await api.upload(prepared.blob, prepared.name);
  return { entry, prepared };
}

export function variantSrc(entry: MediaEntry, width = 480): string {
  const variant =
    entry.variants.find((candidate) => candidate.width >= width) ??
    entry.variants.at(-1);
  return variant ? `/media/${variant.key}` : entry.src;
}
