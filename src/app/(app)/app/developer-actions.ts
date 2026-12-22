"use server";

import { refresh, updateTag } from "next/cache";
import { actionContext } from "@/server/auth/session";
import { siteTag } from "@/server/cache-tags";
import { toResult } from "@/server/errors";
import { createApiKey, revokeApiKey, type ApiKeyInput } from "@/server/services/api-keys";
import { disconnectInstallation, followRepository, unfollowRepository, type FollowInput } from "@/server/services/github";
import { applyImport, previewImport, requestImportUpload, type ConflictChoice } from "@/server/services/transfer";
import { createEndpoint, deleteEndpoint, redeliver, rotateSecret, sendTestEvent, updateEndpoint, type EndpointInput } from "@/server/services/webhooks";

type Context = { userId: string; workspaceId: string };

/** Runs a change as the signed-in member, then re-renders the page it came from. */
async function change<T>(workspaceSlug: string, fn: (context: Context) => Promise<T>) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const result = await fn({ userId: user.id, workspaceId: access.id });
    refresh();
    return result;
  });
}

/* ---------------------------------------------------------------- API keys */

export async function createApiKeyAction(slug: string, input: ApiKeyInput) {
  return change(slug, async ({ userId, workspaceId }) => ({ key: (await createApiKey(userId, workspaceId, input)).key }));
}

export async function revokeApiKeyAction(slug: string, id: string) {
  return change(slug, ({ userId, workspaceId }) => revokeApiKey(userId, workspaceId, id));
}

/* ---------------------------------------------------------------- Webhooks */

export async function createEndpointAction(slug: string, input: EndpointInput) {
  return change(slug, ({ userId, workspaceId }) => createEndpoint(userId, workspaceId, input));
}

export async function updateEndpointAction(slug: string, id: string, input: Partial<EndpointInput>) {
  return change(slug, ({ userId, workspaceId }) => updateEndpoint(userId, workspaceId, id, input));
}

export async function deleteEndpointAction(slug: string, id: string) {
  return change(slug, ({ userId, workspaceId }) => deleteEndpoint(userId, workspaceId, id));
}

export async function rotateSecretAction(slug: string, id: string) {
  return change(slug, ({ userId, workspaceId }) => rotateSecret(userId, workspaceId, id));
}

export async function sendTestEventAction(slug: string, id: string) {
  return change(slug, async ({ userId, workspaceId }) => {
    const outcome = await sendTestEvent(userId, workspaceId, id);
    return { delivered: outcome?.status === "delivered", error: outcome?.error ?? null };
  });
}

export async function redeliverAction(slug: string, deliveryId: string) {
  return change(slug, async ({ userId, workspaceId }) => {
    const outcome = await redeliver(userId, workspaceId, deliveryId);
    return { delivered: outcome?.status === "delivered", error: outcome?.error ?? null };
  });
}

/* ---------------------------------------------------------------- GitHub */

export async function followRepositoryAction(slug: string, input: FollowInput) {
  return change(slug, ({ userId, workspaceId }) => followRepository(userId, workspaceId, input));
}

export async function unfollowRepositoryAction(slug: string, id: string) {
  return change(slug, ({ userId, workspaceId }) => unfollowRepository(userId, workspaceId, id));
}

export async function disconnectGithubAction(slug: string, id: string) {
  return change(slug, ({ userId, workspaceId }) => disconnectInstallation(userId, workspaceId, id));
}

/* ---------------------------------------------------------------- Import */

export async function requestImportUploadAction(slug: string, byteSize: number) {
  return toResult(async () => {
    const { user, access } = await actionContext(slug);
    return requestImportUpload(user.id, access.id, byteSize);
  });
}

export async function previewImportAction(slug: string, stagingKey: string, conflict: ConflictChoice) {
  return toResult(async () => {
    const { user, access } = await actionContext(slug);
    return previewImport(user.id, access.id, stagingKey, conflict);
  });
}

export async function applyImportAction(slug: string, stagingKey: string, conflict: ConflictChoice) {
  return toResult(async () => {
    const { user, access } = await actionContext(slug);
    try {
      return await applyImport(user.id, access.id, stagingKey, conflict);
    } finally {
      // Files are written one by one, so some may be live even when a later one failed.
      updateTag(siteTag(access.id));
      refresh();
    }
  });
}
