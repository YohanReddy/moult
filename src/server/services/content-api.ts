import "server-only";
import { slugify } from "@/lib/slug";
import type { ApiKeyActor } from "@/server/actor";
import { selectMemberRef, selectUpdateRefs } from "@/server/db/queries/api-refs";
import { selectApiUpdate, selectApiUpdatePage, type ApiListFilters } from "@/server/db/queries/updates";
import { AppError, ContentError } from "@/server/errors";
import { createFullDraft, draftSlug, saveDraft, transitionUpdate, type DraftInput, type TransitionInput } from "./updates";
import { authorizeAction } from "./workspaces";

/**
 * Updates as the API sees them: fields can be sent alone, and products, categories and authors can
 * be named by id or by the slug or email people know. Writing and publishing use the same
 * functions as the dashboard.
 */

export type UpdatePatch = Partial<{
  title: string;
  slug: string;
  summary: string;
  content: string;
  product: string;
  category: string | null;
  author: string | null;
  tags: string[];
  version: string | null;
  releaseDate: string | null;
}>;

export async function listUpdateResources(actor: ApiKeyActor, workspaceId: string, filters: ApiListFilters) {
  await authorizeAction(actor, workspaceId, "update.read");
  return selectApiUpdatePage({ workspaceId }, filters);
}

async function find(workspaceId: string, id: string) {
  const update = await selectApiUpdate({ workspaceId }, id);
  if (!update) throw new AppError("not_found", "Update not found.");
  return update;
}

export async function getUpdateResource(actor: ApiKeyActor, workspaceId: string, id: string) {
  await authorizeAction(actor, workspaceId, "update.read");
  return find(workspaceId, id);
}

/** Turns names into ids. `undefined` stays undefined, so callers can tell "not sent" from "cleared". */
async function resolveRefs(workspaceId: string, patch: UpdatePatch) {
  const refs = await selectUpdateRefs({ workspaceId }, { product: patch.product, category: patch.category ?? undefined });
  if (patch.product !== undefined && !refs.productId) throw new AppError("invalid", `There is no product "${patch.product}".`, "product");
  if (patch.category && !refs.categoryId) throw new AppError("invalid", `There is no category "${patch.category}".`, "category");
  const authorId = patch.author ? await selectMemberRef(workspaceId, patch.author) : (patch.author as null | undefined);
  if (patch.author && !authorId) throw new AppError("invalid", `"${patch.author}" is not a member of this workspace.`, "author");
  return { productId: refs.productId, defaultProductId: refs.defaultProductId, categoryId: patch.category === null ? null : refs.categoryId, authorId };
}

export async function createUpdateResource(actor: ApiKeyActor, workspaceId: string, input: UpdatePatch & { title: string }) {
  await authorizeAction(actor, workspaceId, "update.create");
  const refs = await resolveRefs(workspaceId, input);
  const { id } = await createFullDraft(actor, workspaceId, {
    title: input.title,
    slug: input.slug ?? (slugify(input.title) || draftSlug(input.title)),
    summary: input.summary ?? "",
    contentMdx: input.content ?? "",
    productId: refs.productId ?? refs.defaultProductId,
    categoryId: refs.categoryId ?? null,
    authorId: refs.authorId ?? null,
    version: input.version ?? null,
    releaseDate: input.releaseDate ?? null,
    tags: input.tags ?? [],
  });
  return find(workspaceId, id);
}

/** Details that readers see change at once on a live update; only text waits for publishing (D24). */
const LIVE_FIELDS = ["slug", "product", "category", "tags", "version", "releaseDate"] as const;

export async function patchUpdateResource(actor: ApiKeyActor, workspaceId: string, id: string, patch: UpdatePatch) {
  await authorizeAction(actor, workspaceId, "update.edit");
  const current = await find(workspaceId, id);
  const live = current.status === "published" && LIVE_FIELDS.some((field) => patch[field] !== undefined);
  // So a key that may only write drafts cannot change what readers see.
  if (live) await authorizeAction(actor, workspaceId, "update.publish_changes", { live: true });
  const refs = await resolveRefs(workspaceId, patch);
  const input: DraftInput = {
    title: patch.title ?? current.title,
    slug: patch.slug ?? current.slug,
    summary: patch.summary ?? current.summary,
    contentMdx: patch.content ?? current.content,
    productId: refs.productId ?? current.product.id,
    categoryId: refs.categoryId === undefined ? (current.category?.id ?? null) : refs.categoryId,
    // A former member stays credited until someone changes the author.
    authorId: refs.authorId === undefined ? (current.author?.id ?? null) : refs.authorId,
    version: patch.version === undefined ? current.version : patch.version,
    releaseDate: patch.releaseDate === undefined ? current.releaseDate : patch.releaseDate,
    tags: patch.tags ?? current.tags,
  };
  const saved = await saveDraft(actor, workspaceId, id, input);
  if ("issues" in saved) throw new ContentError(saved.issues);
  return { update: await find(workspaceId, id), siteChanged: live };
}

/** Publishes a draft, or pushes pending edits of a live update. Repeating it changes nothing. */
export async function publishUpdateResource(actor: ApiKeyActor, workspaceId: string, id: string) {
  await authorizeAction(actor, workspaceId, "update.publish");
  const current = await find(workspaceId, id);
  if (current.status === "published" && !current.hasUnpublishedChanges) return { update: current, siteChanged: false };
  return transitionResource(actor, workspaceId, id, { transition: current.status === "published" ? "publish_changes" : "publish" });
}

export async function transitionResource(actor: ApiKeyActor, workspaceId: string, id: string, input: TransitionInput) {
  const { siteChanged } = await transitionUpdate(actor, workspaceId, id, input);
  return { update: await find(workspaceId, id), siteChanged };
}
