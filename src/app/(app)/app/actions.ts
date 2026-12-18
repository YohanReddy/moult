"use server";

import { refresh, updateTag } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "@/lib/roles";
import { auth } from "@/server/auth/auth";
import { actionContext, getSessionUser } from "@/server/auth/session";
import { siteTag, tenantTag } from "@/server/cache-tags";
import { toResult, type ActionResult } from "@/server/errors";
import {
  createDraft,
  deleteUpdate,
  publishUpdate,
  restoreRevision,
  saveDraft,
  unpublishUpdate,
  type SaveDraftResult,
} from "@/server/services/updates";
import {
  acceptInvitation,
  changeMemberRole,
  checkWorkspaceSlug,
  createWorkspace,
  inviteMember,
  removeMember,
  revokeInvitation,
  updateWorkspaceSettings,
} from "@/server/services/workspaces";

const invalidateSite = (workspaceId: string) => updateTag(siteTag(workspaceId));

/* ------------------------------------------------------------------ Session */

export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/sign-in");
}

/* ------------------------------------------------------------------ Workspaces */

export type CreateWorkspaceState = { error?: string; field?: string; values?: Record<string, string> };

export async function createWorkspaceAction(_prev: CreateWorkspaceState, form: FormData): Promise<CreateWorkspaceState> {
  const values = {
    name: String(form.get("name") ?? ""),
    productName: String(form.get("productName") ?? ""),
    slug: String(form.get("slug") ?? ""),
    colorMode: String(form.get("colorMode") ?? "light"),
  };
  const user = await getSessionUser();
  if (!user) return { error: "Your session ended. Sign in again.", values };
  const result = await toResult(() =>
    createWorkspace(user.id, { ...values, colorMode: values.colorMode as "light" | "dark" | "system" }),
  );
  if (!result.ok) return { error: result.error, field: result.field, values };
  // A visitor may have hit this address before it existed; drop the cached "not found".
  updateTag(tenantTag(result.data.slug));
  redirect(`/app/${result.data.slug}/updates`);
}

export async function checkSlugAction(slug: string) {
  if (!(await getSessionUser())) return null;
  return checkWorkspaceSlug(slug.trim().toLowerCase());
}

export async function updateSettingsAction(workspaceSlug: string, input: { name: string; slug: string }) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const { after: updated } = await updateWorkspaceSettings(user.id, access.id, input);
    updateTag(tenantTag(access.slug));
    updateTag(tenantTag(updated.slug));
    invalidateSite(access.id);
    return { slug: updated.slug };
  });
}

/* ------------------------------------------------------------------ Members */

export async function inviteMemberAction(workspaceSlug: string, input: { email: string; role: "admin" | "editor" | "viewer" }) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    await inviteMember(user.id, access.id, input);
    refresh();
  });
}

export async function revokeInvitationAction(workspaceSlug: string, invitationId: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    await revokeInvitation(user.id, access.id, invitationId);
    refresh();
  });
}

export async function changeRoleAction(workspaceSlug: string, targetUserId: string, role: Role) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    await changeMemberRole(user.id, access.id, targetUserId, role);
    refresh();
  });
}

export async function removeMemberAction(workspaceSlug: string, targetUserId: string) {
  const result = await toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    await removeMember(user.id, access.id, targetUserId);
    return user.id === targetUserId;
  });
  if (result.ok && result.data) redirect("/app");
  if (result.ok) refresh();
  return result;
}

export async function acceptInvitationAction(token: string): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "Sign in to accept this invitation." };
  const result = await toResult(() => acceptInvitation(user, token));
  if (!result.ok) return result;
  redirect(`/app/${result.data}/updates`);
}

/* ------------------------------------------------------------------ Updates */

export async function newUpdateAction(workspaceSlug: string) {
  const { user, access } = await actionContext(workspaceSlug);
  const draft = await createDraft(user.id, access.id);
  redirect(`/app/${access.slug}/updates/${draft.id}`);
}

export async function saveDraftAction(
  workspaceSlug: string,
  updateId: string,
  input: { title: string; slug: string; summary: string; contentMdx: string },
): Promise<ActionResult<SaveDraftResult>> {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    return saveDraft(user.id, access.id, updateId, input);
  });
}

export async function publishAction(workspaceSlug: string, updateId: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const published = await publishUpdate(user.id, access.id, updateId);
    invalidateSite(access.id);
    refresh();
    return published;
  });
}

export async function unpublishAction(workspaceSlug: string, updateId: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    await unpublishUpdate(user.id, access.id, updateId);
    invalidateSite(access.id);
    refresh();
  });
}

export async function deleteUpdateAction(workspaceSlug: string, updateId: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const removed = await deleteUpdate(user.id, access.id, updateId);
    if (removed.status === "published") invalidateSite(access.id);
    refresh();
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

