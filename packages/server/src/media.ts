import { createHash } from "node:crypto";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  type GetObjectCommandOutput,
} from "@aws-sdk/client-s3";
import sharp from "sharp";
import type { Env } from "./env.ts";

export interface MediaVariant {
  width: number;
  key: string;
}

export interface MediaEntry {
  id: string;
  /** Public path, e.g. `/media/ab12cd34ef56-el-nino.webp`. */
  src: string;
  name: string;
  type: string;
  size: number;
  width?: number;
  height?: number;
  alt: Record<string, string>;
  variants: MediaVariant[];
  uploadedAt: string;
  uploadedBy: string;
}

export const MAX_UPLOAD_BYTES = 60 * 1024 * 1024;
const MAX_PIXELS = 100_000_000;
const MASTER_WIDTH = 2560;
const VARIANT_WIDTHS = [480, 960, 1600];

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/tiff",
]);
const FILE_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/geo+json": "geojson",
  "image/svg+xml": "svg",
};

export function slugify(name: string): string {
  return (
    name
      .replace(/\.[^.]+$/, "")
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "file"
  );
}

export function sniffType(name: string, declared: string): string {
  if (/\.geojson$/i.test(name)) {
    return "application/geo+json";
  }
  return declared;
}

export interface Store {
  put(key: string, body: Buffer, type: string): Promise<void>;
  get(key: string): Promise<GetObjectCommandOutput | undefined>;
}

export function s3Store(config: Env["s3"]): Store {
  const client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    credentials: { accessKeyId: config.key, secretAccessKey: config.secret },
  });
  return {
    async put(key, body, type) {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: config.prefix + key,
          Body: body,
          ContentType: type,
          CacheControl: "public, max-age=31536000, immutable",
        }),
      );
    },
    async get(key) {
      try {
        return await client.send(
          new GetObjectCommand({
            Bucket: config.bucket,
            Key: config.prefix + key,
          }),
        );
      } catch (error) {
        if ((error as { name?: string }).name === "NoSuchKey") {
          return undefined;
        }
        throw error;
      }
    },
  };
}

/** In-memory store for tests and offline demos. */
export function memoryStore(): Store & {
  objects: Map<string, { body: Buffer; type: string }>;
} {
  const objects = new Map<string, { body: Buffer; type: string }>();
  return {
    objects,
    async put(key, body, type) {
      objects.set(key, { body, type });
    },
    async get(key) {
      const object = objects.get(key);
      if (!object) {
        return undefined;
      }
      return {
        Body: { transformToByteArray: async () => new Uint8Array(object.body) },
        ContentType: object.type,
        $metadata: {},
      } as unknown as GetObjectCommandOutput;
    },
  };
}

/**
 * Turns an upload into web-ready files: images become a WebP master (max
 * 2560 px, EXIF and GPS stripped, orientation applied) plus responsive
 * widths. Documents are stored as-is.
 */
export async function processUpload(
  store: Store,
  file: { name: string; type: string; data: Buffer },
  user: string,
): Promise<MediaEntry> {
  const type = sniffType(file.name, file.type);
  const slug = slugify(file.name);
  const uploadedAt = new Date().toISOString();

  if (IMAGE_TYPES.has(type)) {
    const input = sharp(file.data, {
      limitInputPixels: MAX_PIXELS,
      failOn: "error",
    }).rotate();
    const master = await input
      .clone()
      .resize({ width: MASTER_WIDTH, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    const hash = createHash("sha256")
      .update(master.data)
      .digest("hex")
      .slice(0, 12);
    const id = `${hash}-${slug}`;
    const key = `${id}.webp`;
    await store.put(key, master.data, "image/webp");

    const variants: MediaVariant[] = [];
    for (const width of VARIANT_WIDTHS.filter((w) => w < master.info.width)) {
      const variant = await sharp(master.data)
        .resize({ width })
        .webp({ quality: 80 })
        .toBuffer();
      const variantKey = `${id}-${width}.webp`;
      await store.put(variantKey, variant, "image/webp");
      variants.push({ width, key: variantKey });
    }
    return {
      id,
      src: `/media/${key}`,
      name: file.name,
      type: "image/webp",
      size: master.data.length,
      width: master.info.width,
      height: master.info.height,
      alt: {},
      variants,
      uploadedAt,
      uploadedBy: user,
    };
  }

  const extension = FILE_TYPES[type];
  if (!extension) {
    throw new UploadError(`Unsupported file type: ${type || "unknown"}`);
  }
  if (type === "application/geo+json") {
    try {
      const parsed = JSON.parse(file.data.toString("utf8")) as {
        type?: string;
      };
      if (!parsed.type) {
        throw new Error();
      }
    } catch {
      throw new UploadError("Invalid GeoJSON");
    }
  }
  if (type === "image/svg+xml") {
    // SVG can carry scripts; only served with a strict CSP from /media.
    if (/<script|on\w+\s*=|javascript:/i.test(file.data.toString("utf8"))) {
      throw new UploadError(
        "SVG with scripts or event handlers is not allowed",
      );
    }
  }
  const hash = createHash("sha256")
    .update(file.data)
    .digest("hex")
    .slice(0, 12);
  const id = `${hash}-${slug}`;
  const key = `${id}.${extension}`;
  await store.put(key, file.data, type);
  return {
    id,
    src: `/media/${key}`,
    name: file.name,
    type,
    size: file.data.length,
    alt: {},
    variants: [],
    uploadedAt,
    uploadedBy: user,
  };
}

export class UploadError extends Error {}
