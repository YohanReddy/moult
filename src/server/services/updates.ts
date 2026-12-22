import "server-only";
import { z } from "zod";
import { diffLines } from "@/lib/diff";
import { canonicalizeMdx, type MdxIssue } from "@moult/mdx";
import { contentSlugProblem, slugify } from "@/lib/slug";
import { isLive, nextStatus, statusLabels, TAKES_DOWN, TRANSITIONS, UPDATE_STATUSES, type Transition } from "@/lib/workflow";
import type { Actor } from "@/server/actor";
import { assertProductWritable } from "@/server/billing/entitlements";
import { AppError, ContentError } from "@/server/errors";
import { dispatch } from "@/server/jobs/dispatch";
import { findMemberRole, isUniqueViolation } from "@/server/db/queries/workspaces";
import { selectTagIds, selectUpdateFieldTargets } from "@/server/db/queries/taxonomy";
import {
  applyStatusChange,
  countByView,
  duplicateRow,
  insertDraft,
  restoreRevisionRow,
  selectPublishedSnapshot,
  selectRevisionContents,
  selectRevisions,
  selectUpdate,
  selectUpdatePage,
  selectUpdateState,
  setTrashed,
  setUpdateField,
  writeDraft,
  type ListFilters,
} from "@/server/db/queries/updates";
import { assertCan, authorizeAction, loadAccess } from "./workspaces";

const uuid = z.uuid();
const isUuid = (value: string) => uuid.safeParse(value).success;

/* ------------------------------------------------------------------ Listing */

const listSchema = z.object({
  view: z.enum([...UPDATE_STATUSES, "all", "trash"]).catch("all"),
  product: uuid.optional().catch(undefined),
  category: uuid.optional().catch(undefined),
  tag: uuid.optional().catch(undefined),
  author: uuid.optional().catch(undefined),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  q: z.string().trim().max(200).optional().catch(undefined),
  sort: z.enum(["updated", "date", "title"]).catch("updated"),
  dir: z.enum(["asc", "desc"]).catch("desc"),
  cursor: z.string().max(400).optional().catch(undefined),
});

/** Raw values as they arrive from the URL. */
export type UpdateListQuery = Partial<Record<keyof z.output<typeof listSchema>, string>>;

const cursorSchema = z.object({ value: z.string().max(300), id: uuid });

function decodeCursor(raw: string | undefined) {
  if (!raw) return undefined;
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

const encodeCursor = (cursor: { value: string; id: string }) => Buffer.from(JSON.stringify(cursor)).toString("base64url");

export const PAGE_SIZE = 50;

/** One page of the updates table. Unknown or malformed filter values are ignored, never trusted. */
export async function listUpdates(actor: Actor, workspaceId: string, query: UpdateListQuery = {}) {
  await authorizeAction(actor, workspaceId, "update.read");
  const q = listSchema.parse(query);
  const filters: ListFilters = {
    view: q.view,
    productId: q.product,
    categoryId: q.category,
    tagId: q.tag,
    authorId: q.author,
    from: q.from,
    to: q.to,
    q: q.q || undefined,
    sort: q.sort,
    dir: q.dir,
    cursor: decodeCursor(q.cursor),
    limit: PAGE_SIZE,
  };
  const [page, counts] = await Promise.all([selectUpdatePage({ workspaceId }, filters), countByView({ workspaceId })]);
  return { items: page.items, nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null, counts };
}

/* ------------------------------------------------------------------ Single update */

export async function getUpdate(actor: Actor, workspaceId: string, updateId: string) {
  await authorizeAction(actor, workspaceId, "update.read");
  if (!isUuid(updateId)) return null;
  const [update, published] = await Promise.all([
    selectUpdate({ workspaceId }, updateId),
    selectPublishedSnapshot({ workspaceId }, updateId),
  ]);
  return update ? { ...update, published } : null;
}

export function draftSlug(title: string) {
  // A random suffix keeps draft slugs unique until the author sets a real one.
  return `${slugify(title) || "update"}-${crypto.randomUUID().slice(0, 6)}`;
}

export async function createDraft(actor: Actor, workspaceId: string, input?: { title?: string; contentMdx?: string }) {
  await authorizeAction(actor, workspaceId, "update.create");
  const title = input?.title?.trim() || "Untitled update";
  const canonical = canonicalizeMdx(input?.contentMdx ?? "");
  if (!canonical.ok) throw new AppError("invalid", canonical.issues[0].message);
  const row = await insertDraft({ workspaceId }, actor, { title, slug: draftSlug(title), contentMdx: canonical.mdx });
  if (!row) throw new Error("A draft without a source key is always inserted");
  return row;
}

const draftSchema = z.object({
  title: z.string().trim().max(160, "Keep the title under 160 characters."),
  slug: z.string().trim().toLowerCase(),
  summary: z.string().trim().max(400, "Keep the summary under 400 characters."),
  contentMdx: z.string().max(200_000, "This update is too long. Split it into several."),
  productId: uuid,
  categoryId: uuid.nullable(),
  authorId: uuid.nullable(),
  version: z
    .string()
    .trim()
    .max(40, "Keep the version under 40 characters.")
    .transform((value) => value || null)
    .nullable(),
  releaseDate: z.iso.date("Use a valid date.").nullable(),
  tags: z.array(z.string().trim().min(1).max(40, "Keep tags under 40 characters.")).max(20, "Use at most 20 tags."),
});

export type DraftInput = z.input<typeof draftSchema>;
export type SaveDraftResult = { savedAt: string; mdx: string } | { issues: MdxIssue[] };

/**
 * Autosave target. Invalid MDX is not saved: the editor shows the issues and keeps the text
 * locally until it validates, so the stored content is always renderable.
 */
export async function saveDraft(actor: Actor, workspaceId: string, updateId: string, input: DraftInput): Promise<SaveDraftResult> {
  await authorizeAction(actor, workspaceId, "update.edit");
  const { values, tagList } = await checkDraft(workspaceId, input, updateId);
  const canonical = canonicalizeMdx(values.contentMdx);
  if (!canonical.ok) return { issues: canonical.issues };
  const row = await uniqueSlug(() => writeDraft({ workspaceId }, actor, updateId, { ...values, contentMdx: canonical.mdx }, tagList));
  if (!row) throw new AppError("not_found", "Update not found.");
  return { savedAt: row.updatedAt.toISOString(), mdx: canonical.mdx };
}

/** Creates a draft with every field set at once, for the API. */
export async function createFullDraft(actor: Actor, workspaceId: string, input: DraftInput) {
  await authorizeAction(actor, workspaceId, "update.create");
  const { values, tagList } = await checkDraft(workspaceId, input);
  const canonical = canonicalizeMdx(values.contentMdx);
  if (!canonical.ok) throw new ContentError(canonical.issues);
  const { tags, ...columns } = values;
  const row = await uniqueSlug(() => insertDraft({ workspaceId }, actor, { ...columns, contentMdx: canonical.mdx }, tagList));
  if (!row) throw new Error("A draft without a source key is always inserted");
  return row;
}

async function uniqueSlug<T>(write: () => Promise<T>) {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolation(error, "updates_workspace_slug_idx")) throw new AppError("conflict", "Another update already uses this slug.", "slug");
    throw error;
  }
}

/** Field rules and references shared by every way of writing a draft. MDX is checked by the callers. */
async function checkDraft(workspaceId: string, input: DraftInput, updateId?: string) {
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError("invalid", issue.message, String(issue.path[0]));
  }
  const values = parsed.data;
  const slugProblem = contentSlugProblem(values.slug);
  if (slugProblem) throw new AppError("invalid", slugProblem, "slug");

  const targets = await selectUpdateFieldTargets({ workspaceId }, { productId: values.productId, categoryId: values.categoryId });
  if (!targets.product) throw new AppError("invalid", "Choose a product.", "productId");
  if (values.categoryId && !targets.category) throw new AppError("invalid", "Choose a category.", "categoryId");
  if (values.authorId && !(await findMemberRole(workspaceId, values.authorId))) {
    // Someone who left stays credited on what they wrote; they just cannot be picked anew.
    const current = updateId && isUuid(updateId) ? await selectUpdate({ workspaceId }, updateId) : null;
    if (current?.authorId !== values.authorId) throw new AppError("invalid", "The author must be a member.", "authorId");
  }

  // Only where it is going counts, so an update can always leave a read-only product.
  await assertProductWritable(workspaceId, values.productId);
  return { values, tagList: dedupeTags(values.tags) };
}

export function dedupeTags(names: string[]) {
  const bySlug = new Map<string, { name: string; slug: string }>();
  for (const name of names) {
    const slug = slugify(name, 40);
    if (slug && !bySlug.has(slug)) bySlug.set(slug, { name: name.replace(/\s+/g, " "), slug });
  }
  return [...bySlug.values()];
}

/* ------------------------------------------------------------------ Status changes */

const MIN_SCHEDULE_LEAD_MS = 60_000;
const MAX_SCHEDULE_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;

const transitionSchema = z.object({
  transition: z.enum(Object.keys(TRANSITIONS) as [Transition, ...Transition[]]),
  note: z.string().trim().max(1000, "Keep the note under 1000 characters.").optional(),
  scheduledFor: z.iso.datetime({ offset: true }).optional(),
});

export type TransitionInput = z.input<typeof transitionSchema>;

function assertPublishable(update: { title: string; contentMdx: string }) {
  if (!update.title.trim() || update.title === "Untitled update") throw new AppError("invalid", "Give the update a title before publishing.", "title");
  const canonical = canonicalizeMdx(update.contentMdx);
  if (!canonical.ok) throw new AppError("invalid", `Fix the content before publishing: ${canonical.issues[0].message}`);
  if (!canonical.tree.children.length) throw new AppError("invalid", "Write something before publishing.");
}

/**
 * The one entry point for status changes. Checks the workflow table, the caller's permission for
 * this transition (including the review setting), and the content when it is about to go live.
 * Returns whether the public site changed, so the caller can invalidate its cache.
 */
export async function transitionUpdate(actor: Actor, workspaceId: string, updateId: string, input: TransitionInput, now = new Date()) {
  const parsed = transitionSchema.safeParse(input);
  if (!parsed.success) throw new AppError("invalid", parsed.error.issues[0].message);
  const { transition, note, scheduledFor } = parsed.data;
  const access = await loadAccess(actor, workspaceId);
  const [state] = isUuid(updateId) ? await selectUpdateState({ workspaceId }, [updateId]) : [];
  if (!state || state.deletedAt) throw new AppError("not_found", "Update not found.");

  assertCan(access, `update.${transition}`, { live: isLive(state.status) });
  const to = nextStatus(state.status, transition);
  if (!to) throw new AppError("invalid", `A ${statusLabels[state.status].toLowerCase()} update cannot be changed this way.`);

  if (!TAKES_DOWN.includes(transition)) await assertProductWritable(workspaceId, state.productId);
  if (transition === "request_changes" && !note) throw new AppError("invalid", "Say what needs to change.", "note");
  if (to === "published" || to === "scheduled") assertPublishable(state);

  let when: Date | null = null;
  if (to === "scheduled") {
    if (!scheduledFor) throw new AppError("invalid", "Pick a date and time.", "scheduledFor");
    when = new Date(scheduledFor);
    if (when.getTime() < now.getTime() + MIN_SCHEDULE_LEAD_MS) throw new AppError("invalid", "Pick a time at least a minute from now.", "scheduledFor");
    if (when.getTime() > now.getTime() + MAX_SCHEDULE_AHEAD_MS) throw new AppError("invalid", "Pick a time within the next year.", "scheduledFor");
  }

  const row = await applyStatusChange({ workspaceId }, actor, updateId, { transition, from: state.status, to, note, scheduledFor: when });
  if (!row) throw new AppError("conflict", "Someone changed this update just now. Reload and try again.");
  if (to === "scheduled" && when) {
    await dispatch({ name: "update/scheduled", data: { workspaceId, updateId, scheduledFor: when.toISOString() } });
  }
  return { ...row, siteChanged: state.status === "published" || to === "published" };
}

/* ------------------------------------------------------------------ Trash and duplicate */

export async function trashUpdate(actor: Actor, workspaceId: string, updateId: string) {
  const access = await loadAccess(actor, workspaceId);
  const [state] = isUuid(updateId) ? await selectUpdateState({ workspaceId }, [updateId]) : [];
  if (!state || state.deletedAt) throw new AppError("not_found", "Update not found.");
  assertCan(access, "update.trash", { live: isLive(state.status) });
  const row = await setTrashed({ workspaceId }, actor, updateId, true);
  if (!row) throw new AppError("conflict", "Someone changed this update just now. Reload and try again.");
  return { siteChanged: state.status === "published" };
}

export async function untrashUpdate(actor: Actor, workspaceId: string, updateId: string) {
  await authorizeAction(actor, workspaceId, "update.untrash");
  const row = isUuid(updateId) ? await setTrashed({ workspaceId }, actor, updateId, false) : null;
  if (!row) throw new AppError("not_found", "Update not found in trash.");
}

export async function duplicateUpdate(actor: Actor, workspaceId: string, updateId: string) {
  await authorizeAction(actor, workspaceId, "update.duplicate");
  const source = isUuid(updateId) ? await selectUpdate({ workspaceId }, updateId) : null;
  if (!source || source.deletedAt) throw new AppError("not_found", "Update not found.");
  await assertProductWritable(workspaceId, source.productId);
  const copy = await duplicateRow({ workspaceId }, actor, updateId, draftSlug(`${source.title} copy`));
  if (!copy) throw new AppError("not_found", "Update not found.");
  return copy;
}

/* ------------------------------------------------------------------ Bulk */

export const BULK_LIMIT = 200;

const bulkSchema = z.object({
  ids: z.array(uuid).min(1, "Select at least one update.").max(BULK_LIMIT, `Select at most ${BULK_LIMIT} updates.`),
  op: z.discriminatedUnion("type", [
    z.object({ type: z.literal("archive") }),
    z.object({ type: z.literal("restore") }),
    z.object({ type: z.literal("trash") }),
    z.object({ type: z.literal("untrash") }),
    z.object({ type: z.literal("set_product"), productId: uuid }),
    z.object({ type: z.literal("set_category"), categoryId: uuid.nullable() }),
    z.object({ type: z.literal("add_tag"), tagId: uuid }),
    z.object({ type: z.literal("remove_tag"), tagId: uuid }),
  ]),
});

export type BulkInput = z.input<typeof bulkSchema>;
export type BulkItemResult = { id: string; ok: true } | { id: string; ok: false; error: string };

/**
 * Applies one operation to many updates. Each item runs on its own, so one failure (a refused
 * permission, a status that does not allow the change) does not undo the others. Every result is
 * reported back. Ids from another workspace are simply not found.
 */
export async function bulkUpdate(actor: Actor, workspaceId: string, input: BulkInput) {
  const parsed = bulkSchema.safeParse(input);
  if (!parsed.success) throw new AppError("invalid", parsed.error.issues[0].message);
  const { ids, op } = parsed.data;
  const access = await loadAccess(actor, workspaceId);
  const unique = [...new Set(ids)];

  // Targets are checked once, up front, so a bad product or tag fails the whole request clearly.
  if (op.type === "set_product" || op.type === "set_category") {
    assertCan(access, "update.edit");
    const targets = await selectUpdateFieldTargets({ workspaceId }, op.type === "set_product" ? { productId: op.productId } : { categoryId: op.categoryId });
    if (op.type === "set_product" && (!targets.product || targets.product.archivedAt)) throw new AppError("invalid", "Choose an active product.");
    if (op.type === "set_product") await assertProductWritable(workspaceId, op.productId);
    if (op.type === "set_category" && op.categoryId && !targets.category) throw new AppError("invalid", "Choose a category.");
  }
  if (op.type === "add_tag" || op.type === "remove_tag") {
    assertCan(access, "update.edit");
    if (!(await selectTagIds({ workspaceId }, [op.tagId])).length) throw new AppError("invalid", "Choose a tag.");
  }

  const states = new Map((await selectUpdateState({ workspaceId }, unique)).map((state) => [state.id, state]));
  const results: BulkItemResult[] = [];
  let siteChanged = false;

  for (const id of unique) {
    const state = states.get(id);
    try {
      if (!state) throw new AppError("not_found", "Not found.");
      const trashed = Boolean(state.deletedAt);
      if (op.type === "untrash") {
        if (!trashed) throw new AppError("invalid", "Not in trash.");
        await untrashUpdate(actor, workspaceId, id);
      } else if (trashed) {
        throw new AppError("invalid", "In trash. Restore it first.");
      } else if (op.type === "archive" || op.type === "restore") {
        const result = await transitionUpdate(actor, workspaceId, id, { transition: op.type });
        siteChanged ||= result.siteChanged;
      } else if (op.type === "trash") {
        const result = await trashUpdate(actor, workspaceId, id);
        siteChanged ||= result.siteChanged;
      } else {
        if (op.type !== "set_product") await assertProductWritable(workspaceId, state.productId);
        const change =
          op.type === "set_product"
            ? { productId: op.productId }
            : op.type === "set_category"
              ? { categoryId: op.categoryId }
              : op.type === "add_tag"
                ? { addTagId: op.tagId }
                : { removeTagId: op.tagId };
        if (!(await setUpdateField({ workspaceId }, actor, id, change))) throw new AppError("not_found", "Not found.");
        siteChanged ||= state.status === "published";
      }
      results.push({ id, ok: true });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      results.push({ id, ok: false, error: error.message });
    }
  }
  return { results, siteChanged };
}

/* ------------------------------------------------------------------ Revisions */

export async function listRevisions(actor: Actor, workspaceId: string, updateId: string) {
  await authorizeAction(actor, workspaceId, "update.read");
  if (!isUuid(updateId)) return [];
  return selectRevisions({ workspaceId }, updateId);
}

/**
 * Line diff of the MDX between two revisions, older first. Pass "current" as the second id to
 * compare against the working copy.
 */
export async function compareRevisions(actor: Actor, workspaceId: string, updateId: string, fromId: string, toId: string | "current") {
  await authorizeAction(actor, workspaceId, "update.read");
  if (!isUuid(updateId) || !isUuid(fromId) || (toId !== "current" && !isUuid(toId))) throw new AppError("not_found", "Revision not found.");
  const ids = toId === "current" ? [fromId] : [fromId, toId];
  const rows = await selectRevisionContents({ workspaceId }, updateId, ids);
  const from = rows.find((row) => row.id === fromId);
  const to = toId === "current" ? await selectUpdate({ workspaceId }, updateId) : rows.find((row) => row.id === toId);
  if (!from || !to) throw new AppError("not_found", "Revision not found.");
  return {
    title: { from: from.title, to: to.title },
    summary: { from: from.summary, to: to.summary },
    lines: diffLines(from.contentMdx, to.contentMdx),
  };
}

export async function restoreRevision(actor: Actor, workspaceId: string, updateId: string, revisionId: string) {
  await authorizeAction(actor, workspaceId, "update.edit");
  if (!isUuid(updateId) || !isUuid(revisionId)) throw new AppError("not_found", "Revision not found.");
  const [state] = await selectUpdateState({ workspaceId }, [updateId]);
  if (state) await assertProductWritable(workspaceId, state.productId);
  const values = await restoreRevisionRow({ workspaceId }, actor, updateId, revisionId);
  if (!values) throw new AppError("not_found", "Revision not found.");
  return values;
}

