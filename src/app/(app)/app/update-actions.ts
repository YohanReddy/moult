"use server";

import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { actionContext } from "@/server/auth/session";
import { siteTag } from "@/server/cache-tags";
import { toResult, type ActionResult } from "@/server/errors";
import {
  bulkUpdate,
  compareRevisions,
  createDraft,
  duplicateUpdate,
  listUpdates,
  restoreRevision,
  saveDraft,
  transitionUpdate,
  trashUpdate,
  untrashUpdate,
  type BulkInput,
  type DraftInput,
  type SaveDraftResult,
  type TransitionInput,
} from "@/server/services/updates";
import { completeUpload, requestUpload, type UploadPurpose } from "@/server/services/uploads";

const invalidateSite = (workspaceId: string) => updateTag(siteTag(workspaceId));

export async function newUpdateAction(workspaceSlug: string) {
  const { user, access } = await actionContext(workspaceSlug);
  const draft = await createDraft(user.id, access.id);
  redirect(`/app/${access.slug}/updates/${draft.id}`);
}

export async function saveDraftAction(workspaceSlug: string, updateId: string, input: DraftInput): Promise<ActionResult<SaveDraftResult>> {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    return saveDraft(user.id, access.id, updateId, input);
  });
}

export async function transitionAction(workspaceSlug: string, updateId: string, input: TransitionInput) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const result = await transitionUpdate(user.id, access.id, updateId, input);
    if (result.siteChanged) invalidateSite(access.id);
    refresh();
    return { status: result.status, slug: result.slug, scheduledFor: result.scheduledFor?.toISOString() ?? null };
  });
}

export async function trashAction(workspaceSlug: string, updateId: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const result = await trashUpdate(user.id, access.id, updateId);
    if (result.siteChanged) invalidateSite(access.id);
    refresh();
  });
}

export async function untrashAction(workspaceSlug: string, updateId: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    await untrashUpdate(user.id, access.id, updateId);
    refresh();
  });
}

export async function duplicateAction(workspaceSlug: string, updateId: string) {
  const result = await toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const copy = await duplicateUpdate(user.id, access.id, updateId);
    return `/app/${access.slug}/updates/${copy.id}`;
  });
  if (result.ok) redirect(result.data);
  return result;
}

export async function bulkAction(workspaceSlug: string, input: BulkInput) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const result = await bulkUpdate(user.id, access.id, input);
    if (result.siteChanged) invalidateSite(access.id);
    refresh();
    return result.results;
  });
}

export async function compareRevisionsAction(workspaceSlug: string, updateId: string, fromId: string, toId: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    return compareRevisions(user.id, access.id, updateId, fromId, toId);
  });
}

export async function restoreRevisionAction(workspaceSlug: string, updateId: string, revisionId: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const values = await restoreRevision(user.id, access.id, updateId, revisionId);
    refresh();
    return values;
  });
}

export async function requestUploadAction(workspaceSlug: string, input: { purpose: UploadPurpose; contentType: string; byteSize: number }) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    return requestUpload(user.id, access.id, input as Parameters<typeof requestUpload>[2]);
  });
}

export async function completeUploadAction(workspaceSlug: string, input: { purpose: UploadPurpose; stagingKey: string }) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    return completeUpload(user.id, access.id, input);
  });
}

/** Updates matching a search, for pickers such as "add to collection". Trash is excluded. */
export async function searchUpdatesAction(workspaceSlug: string, q: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const page = await listUpdates(user.id, access.id, { q: q.slice(0, 200) });
    return page.items.slice(0, 20).map((item) => ({ id: item.id, title: item.title, status: item.status }));
  });
}
