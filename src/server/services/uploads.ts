import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError } from "@/server/errors";
import { upsertAsset } from "@/server/db/queries/assets";
import { createUploadUrl, deleteObject, objectExists, publicUrl, readObject, writeObject } from "@/server/storage";
import { sniffImage } from "@/server/storage/image";
import type { Action } from "@/lib/permissions";
import { authorizeAction } from "./workspaces";

/** Raster images only. SVG is refused: it can carry script (DEFERRED.md, SVG logo uploads). */
export const ALLOWED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

export const UPLOAD_LIMITS = {
  content: { maxBytes: 5 * 1024 * 1024, maxSide: 6000, action: "update.edit" },
  logo: { maxBytes: 1024 * 1024, maxSide: 2000, action: "products.manage" },
  // Theme images (Appearance): site logos, the favicon and the default social image.
  brand: { maxBytes: 1024 * 1024, maxSide: 2000, action: "settings.manage" },
  favicon: { maxBytes: 256 * 1024, maxSide: 512, action: "settings.manage" },
  social: { maxBytes: 5 * 1024 * 1024, maxSide: 4000, action: "settings.manage" },
} as const satisfies Record<string, { maxBytes: number; maxSide: number; action: Action }>;
const MAX_PIXELS = 36_000_000;

export type UploadPurpose = keyof typeof UPLOAD_LIMITS;

const requestSchema = z.object({
  purpose: z.enum(["content", "logo", "brand", "favicon", "social"]),
  contentType: z.enum(ALLOWED_IMAGE_TYPES, "Use a PNG, JPEG, GIF or WebP image."),
  byteSize: z.number().int().positive(),
});

const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

/** Step 1: a signed URL the browser uploads the file to directly. */
export async function requestUpload(userId: string, workspaceId: string, input: z.input<typeof requestSchema>) {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) throw new AppError("invalid", parsed.error.issues[0].message);
  const { purpose, byteSize } = parsed.data;
  await authorizeAction(userId, workspaceId, UPLOAD_LIMITS[purpose].action);
  const limit = UPLOAD_LIMITS[purpose];
  if (byteSize > limit.maxBytes) throw new AppError("invalid", `Images must be under ${megabytes(limit.maxBytes)}.`);
  const stagingKey = `staging/${workspaceId}/${crypto.randomUUID()}`;
  return { uploadUrl: createUploadUrl(stagingKey, limit.maxBytes), stagingKey };
}

/**
 * Step 2: verifies what was actually uploaded and publishes it under an immutable,
 * content-hashed name. The declared type is ignored; the bytes decide.
 */
export async function completeUpload(userId: string, workspaceId: string, input: { purpose: UploadPurpose; stagingKey: string }) {
  const limit = UPLOAD_LIMITS[input.purpose];
  if (!limit) throw new AppError("invalid", "Upload not found.");
  await authorizeAction(userId, workspaceId, limit.action);
  if (!input.stagingKey.startsWith(`staging/${workspaceId}/`)) throw new AppError("invalid", "Upload not found.");
  const body = await readObject(input.stagingKey);
  if (!body) throw new AppError("invalid", "Upload not found. Try again.");

  try {
    return await storeImage(userId, workspaceId, body, input.purpose);
  } finally {
    await deleteObject(input.stagingKey);
  }
}

/** Refuses anything that is not an image within the limits of `purpose`. The bytes decide, not a name or a type. */
export function checkImage(body: Buffer, purpose: UploadPurpose) {
  const limit = UPLOAD_LIMITS[purpose];
  if (body.byteLength > limit.maxBytes) throw new AppError("invalid", `Images must be under ${megabytes(limit.maxBytes)}.`);
  const image = sniffImage(body);
  if (!image) throw new AppError("invalid", "That file is not a PNG, JPEG, GIF or WebP image.");
  if (image.width > limit.maxSide || image.height > limit.maxSide || image.width * image.height > MAX_PIXELS) {
    throw new AppError("invalid", `Images can be at most ${limit.maxSide} pixels on each side.`);
  }
  return image;
}

/** Checks and stores an image. Callers authorize first. */
export async function storeImage(userId: string, workspaceId: string, body: Buffer, purpose: UploadPurpose) {
  const image = checkImage(body, purpose);
  const sha256 = createHash("sha256").update(body).digest("hex");
  const storageKey = `${workspaceId}/${sha256}.${image.ext}`;
  if (!(await objectExists(storageKey))) await writeObject(storageKey, body);
  const asset = await upsertAsset({ workspaceId }, userId, {
    storageKey,
    sha256,
    mimeType: image.mime,
    byteSize: body.byteLength,
    width: image.width,
    height: image.height,
  });
  return { id: asset.id, url: publicUrl(asset.storageKey), width: asset.width, height: asset.height };
}
