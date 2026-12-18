import "server-only";
import { z } from "zod";
import { canonicalizeMdx, type MdxIssue } from "@/lib/mdx";
import { contentSlugProblem, slugify } from "@/lib/slug";
import { AppError } from "@/server/errors";
import { isUniqueViolation } from "@/server/db/queries/workspaces";
import {
  insertDraft,
  markPublished,
  markUnpublished,
  removeUpdate,
  restoreRevisionRow,
  selectPublishedSnapshot,
  selectRevisions,
  selectUpdate,
  selectUpdates,
  writeDraft,
} from "@/server/db/queries/updates";
import { authorize } from "./workspaces";

const id = z.uuid();

export async function listUpdates(userId: string, workspaceId: string) {
  await authorize(userId, workspaceId, "viewer");
  return selectUpdates({ workspaceId });
}

export async function getUpdate(userId: string, workspaceId: string, updateId: string) {
  await authorize(userId, workspaceId, "viewer");
  if (!id.safeParse(updateId).success) return null;
  const [update, published] = await Promise.all([
    selectUpdate({ workspaceId }, updateId),
    selectPublishedSnapshot({ workspaceId }, updateId),
  ]);
  return update ? { ...update, published } : null;
}

export async function createDraft(userId: string, workspaceId: string, input?: { title?: string; contentMdx?: string }) {
  await authorize(userId, workspaceId, "editor");
  const title = input?.title?.trim() || "Untitled update";
  const canonical = canonicalizeMdx(input?.contentMdx ?? "");
  if (!canonical.ok) throw new AppError("invalid", canonical.issues[0].message);
  // A random suffix keeps draft slugs unique until the author sets a real one.
  const slug = `${slugify(title) || "update"}-${crypto.randomUUID().slice(0, 6)}`;
  return insertDraft({ workspaceId }, userId, { title, slug, contentMdx: canonical.mdx });
}

const draftSchema = z.object({
  title: z.string().trim().max(160, "Keep the title under 160 characters."),
  slug: z.string().trim().toLowerCase(),
  summary: z.string().trim().max(400, "Keep the summary under 400 characters."),
  contentMdx: z.string(),
});

export type SaveDraftResult = { savedAt: string; mdx: string } | { issues: MdxIssue[] };

/**
 * Autosave target. Invalid MDX is not saved: the editor shows the issues and keeps the text
 * locally until it validates, so the stored content is always renderable.
 */
export async function saveDraft(userId: string, workspaceId: string, updateId: string, input: z.input<typeof draftSchema>): Promise<SaveDraftResult> {
  await authorize(userId, workspaceId, "editor");
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) throw new AppError("invalid", parsed.error.issues[0].message, String(parsed.error.issues[0].path[0]));
  const slugProblem = contentSlugProblem(parsed.data.slug);
  if (slugProblem) throw new AppError("invalid", slugProblem, "slug");
  const canonical = canonicalizeMdx(parsed.data.contentMdx);
  if (!canonical.ok) return { issues: canonical.issues };
  try {
    const row = await writeDraft({ workspaceId }, userId, updateId, { ...parsed.data, contentMdx: canonical.mdx });
    if (!row) throw new AppError("not_found", "Update not found.");
    return { savedAt: row.updatedAt.toISOString(), mdx: canonical.mdx };
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("conflict", "Another update already uses this slug.", "slug");
    throw error;
  }
}

export async function publishUpdate(userId: string, workspaceId: string, updateId: string) {
  await authorize(userId, workspaceId, "editor");
  const update = await selectUpdate({ workspaceId }, updateId);
  if (!update) throw new AppError("not_found", "Update not found.");
  if (!update.title.trim() || update.title === "Untitled update") throw new AppError("invalid", "Give the update a title before publishing.", "title");
  const canonical = canonicalizeMdx(update.contentMdx);
  if (!canonical.ok) throw new AppError("invalid", `Fix the content before publishing: ${canonical.issues[0].message}`);
  if (!canonical.tree.children.length) throw new AppError("invalid", "Write something before publishing.");
  const result = await markPublished({ workspaceId }, userId, updateId);
  if (!result) throw new AppError("not_found", "Update not found.");
  return result;
}

export async function unpublishUpdate(userId: string, workspaceId: string, updateId: string) {
  await authorize(userId, workspaceId, "editor");
  if (!(await markUnpublished({ workspaceId }, userId, updateId))) throw new AppError("invalid", "This update is not published.");
}

export async function deleteUpdate(userId: string, workspaceId: string, updateId: string) {
  await authorize(userId, workspaceId, "editor");
  const row = await removeUpdate({ workspaceId }, userId, updateId);
  if (!row) throw new AppError("not_found", "Update not found.");
  return row;
}

export async function listRevisions(userId: string, workspaceId: string, updateId: string) {
  await authorize(userId, workspaceId, "viewer");
  return selectRevisions({ workspaceId }, updateId);
}

export async function restoreRevision(userId: string, workspaceId: string, updateId: string, revisionId: string) {
  await authorize(userId, workspaceId, "editor");
  if (!id.safeParse(revisionId).success) throw new AppError("not_found", "Revision not found.");
  const values = await restoreRevisionRow({ workspaceId }, userId, updateId, revisionId);
  if (!values) throw new AppError("not_found", "Revision not found.");
  return values;
}
