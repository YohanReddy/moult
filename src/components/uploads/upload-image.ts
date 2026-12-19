"use client";

import { completeUploadAction, requestUploadAction } from "@/app/(app)/app/update-actions";

export type UploadedImage = { id: string; url: string; width: number; height: number };
export type UploadPurpose = "content" | "logo" | "brand" | "favicon" | "social";

/**
 * Uploads one image: asks the server for a signed URL, sends the file straight to storage, then
 * asks the server to verify it. The server, not the browser, decides whether it is an image.
 */
export async function uploadImage(workspaceSlug: string, purpose: UploadPurpose, file: File): Promise<UploadedImage | { error: string }> {
  const grant = await requestUploadAction(workspaceSlug, { purpose, contentType: file.type, byteSize: file.size });
  if (!grant.ok) return { error: grant.error };
  try {
    const response = await fetch(grant.data.uploadUrl, { method: "PUT", body: file, headers: { "content-type": file.type } });
    if (!response.ok) return { error: (await response.text()) || "The upload failed. Try again." };
  } catch {
    return { error: "The upload failed. Check your connection and try again." };
  }
  const done = await completeUploadAction(workspaceSlug, { purpose, stagingKey: grant.data.stagingKey });
  return done.ok ? done.data : { error: done.error };
}
