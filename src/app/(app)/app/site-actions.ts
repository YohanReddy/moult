"use server";

import { refresh, updateTag } from "next/cache";
import type { ThemeInput } from "@/lib/theme/schema";
import { actionContext } from "@/server/auth/session";
import { siteTag, tenantTag } from "@/server/cache-tags";
import { toResult } from "@/server/errors";
import { dispatch } from "@/server/jobs/dispatch";
import { addDomain, checkDomainNow, removeDomain, setSubdirectory } from "@/server/services/domains";
import { previewTheme, saveTheme } from "@/server/services/theme";

/** Saves the site theme and refreshes every cached page of the public site. */
export async function saveThemeAction(workspaceSlug: string, input: ThemeInput) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    await saveTheme(user.id, access.id, input);
    updateTag(siteTag(access.id));
    refresh();
  });
}

/** Renders unsaved theme values for the live preview. Saves nothing. */
export async function previewThemeAction(workspaceSlug: string, input: ThemeInput) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    return previewTheme(user.id, access.id, input);
  });
}

/* ---------------------------------------------------------------- Domains */

/**
 * Invalidates everything cached about where the site lives. Host routing in Proxy keeps its own
 * short-lived cache and catches up within 30 seconds (D34).
 */
function invalidateSiteLocation(workspaceId: string, ...keys: string[]) {
  updateTag(siteTag(workspaceId));
  for (const key of keys) updateTag(tenantTag(key));
}

export async function addDomainAction(workspaceSlug: string, hostname: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const domain = await addDomain(user.id, access.id, hostname);
    await dispatch({ name: "domain/added", data: { workspaceId: access.id, domainId: domain.id } });
    refresh();
    return { id: domain.id };
  });
}

export async function checkDomainAction(workspaceSlug: string, domainId: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const outcome = await checkDomainNow(user.id, access.id, domainId);
    if (outcome?.siteChanged) invalidateSiteLocation(access.id, outcome.hostname, access.slug);
    refresh();
    return { status: outcome?.status ?? null };
  });
}

export async function removeDomainAction(workspaceSlug: string, domainId: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const removed = await removeDomain(user.id, access.id, domainId);
    invalidateSiteLocation(access.id, removed.hostname, access.slug);
    refresh();
  });
}

/** Turns subdirectory hosting on (with a path and origin) or off (null). */
export async function setSubdirectoryAction(workspaceSlug: string, input: { origin: string; basePath: string } | null) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const { value, tenantKeys } = await setSubdirectory(user.id, access.id, input);
    invalidateSiteLocation(access.id, ...tenantKeys);
    refresh();
    return value;
  });
}
