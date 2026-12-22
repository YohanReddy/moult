import "server-only";
import { and, cosineDistance, desc, eq, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { actorUserId, type Actor } from "@/server/actor";
import { aiGenerations, aiSettings, updateEmbeddings, updateRevisions, updates } from "../schema";
import { withWorkspace } from "../tenant";
import { selectUpdateResources } from "./resources";
import { enqueueUpdateEvent } from "./webhook-outbox";
import { appendAudit } from "./workspaces";

type Ctx = { workspaceId: string };

export async function selectAiSettings(ctx: Ctx) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx.select({ enabled: aiSettings.enabled, voiceGuide: aiSettings.voiceGuide }).from(aiSettings).where(eq(aiSettings.workspaceId, ctx.workspaceId));
    return row ?? { enabled: false, voiceGuide: "" };
  });
}

export async function upsertAiSettings(ctx: Ctx, actorId: string, values: { enabled: boolean; voiceGuide: string }) {
  return withWorkspace(ctx, async (tx) => {
    await tx.insert(aiSettings).values({ workspaceId: ctx.workspaceId, ...values }).onConflictDoUpdate({ target: aiSettings.workspaceId, set: values });
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "ai.settings_changed", targetType: "workspace", targetId: ctx.workspaceId, metadata: { enabled: values.enabled } });
  });
}

/* ------------------------------------------------------------------ Generations */

export async function insertGeneration(ctx: Ctx, values: { userId: string; updateId: string | null; feature: string; model: string; sourceRef: string | null }) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx.insert(aiGenerations).values({ workspaceId: ctx.workspaceId, ...values }).returning({ id: aiGenerations.id });
    return row.id;
  });
}

export async function finishGeneration(ctx: Ctx, id: string, values: { status: "completed" | "failed" | "cancelled"; inputTokens: number | null; outputTokens: number | null }) {
  await withWorkspace(ctx, (tx) =>
    tx.update(aiGenerations).set({ ...values, finishedAt: new Date() }).where(and(eq(aiGenerations.workspaceId, ctx.workspaceId), eq(aiGenerations.id, id))),
  );
}

/* ------------------------------------------------------------------ What a model may read */

/** The newest published updates, as examples of the workspace's tone. */
export async function selectVoiceExamples(ctx: Ctx, exceptId: string | null, limit: number) {
  return withWorkspace(ctx, (tx) =>
    tx
      .select({ title: updateRevisions.title, summary: updateRevisions.summary, content: updateRevisions.contentMdx })
      .from(updates)
      .innerJoin(updateRevisions, eq(updateRevisions.id, updates.publishedRevisionId))
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.status, "published"), isNull(updates.deletedAt), isNotNull(updates.publishedAt), exceptId ? ne(updates.id, exceptId) : undefined))
      .orderBy(desc(updates.publishedAt))
      .limit(limit),
  );
}

/** Updates with their public address, in the order asked for. Trashed ones and other workspaces' are left out. */
export async function selectForDigest(ctx: Ctx, ids: string[]) {
  return withWorkspace(ctx, async (tx) => {
    const rows = await tx.select({ id: updates.id }).from(updates).where(and(eq(updates.workspaceId, ctx.workspaceId), inArray(updates.id, ids), isNull(updates.deletedAt)));
    const kept = new Set(rows.map((row) => row.id));
    return selectUpdateResources(tx, ctx.workspaceId, ids.filter((id) => kept.has(id)));
  });
}

/* ------------------------------------------------------------------ Similar updates */

const textHash = sql<string>`md5(${updates.title} || E'\\n' || ${updates.summary} || E'\\n' || ${updates.contentMdx})`;

/** Updates whose embedding is missing or out of date: the one asked about first, then the newest. */
export async function selectStaleEmbeddings(ctx: Ctx, firstId: string, model: string, limit: number) {
  return withWorkspace(ctx, (tx) =>
    tx
      .select({ id: updates.id, title: updates.title, summary: updates.summary, content: updates.contentMdx, hash: textHash })
      .from(updates)
      .leftJoin(updateEmbeddings, eq(updateEmbeddings.updateId, updates.id))
      .where(
        and(
          eq(updates.workspaceId, ctx.workspaceId),
          isNull(updates.deletedAt),
          ne(updates.contentMdx, ""),
          or(isNull(updateEmbeddings.updateId), ne(updateEmbeddings.model, model), ne(updateEmbeddings.contentHash, textHash)),
        ),
      )
      .orderBy(desc(eq(updates.id, firstId)), desc(updates.updatedAt))
      .limit(limit),
  );
}

export async function upsertEmbeddings(ctx: Ctx, model: string, rows: { updateId: string; contentHash: string; embedding: number[] }[]) {
  await withWorkspace(ctx, (tx) =>
    tx
      .insert(updateEmbeddings)
      .values(rows.map((row) => ({ ...row, model, workspaceId: ctx.workspaceId })))
      .onConflictDoUpdate({ target: updateEmbeddings.updateId, set: { contentHash: sql`excluded.content_hash`, model: sql`excluded.model`, embedding: sql`excluded.embedding`, updatedAt: sql`now()` } }),
  );
}

/** The closest other updates of the workspace. Reads every row: a workspace has hundreds, not millions (D61). */
export async function selectSimilar(ctx: Ctx, updateId: string, model: string, maxDistance: number, limit: number) {
  return withWorkspace(ctx, async (tx) => {
    const [own] = await tx
      .select({ embedding: updateEmbeddings.embedding })
      .from(updateEmbeddings)
      .where(and(eq(updateEmbeddings.workspaceId, ctx.workspaceId), eq(updateEmbeddings.updateId, updateId), eq(updateEmbeddings.model, model)));
    if (!own) return [];
    const distance = cosineDistance(updateEmbeddings.embedding, own.embedding);
    return tx
      .select({ id: updates.id, title: updates.title, status: updates.status })
      .from(updateEmbeddings)
      .innerJoin(updates, eq(updates.id, updateEmbeddings.updateId))
      .where(and(eq(updateEmbeddings.workspaceId, ctx.workspaceId), eq(updateEmbeddings.model, model), ne(updates.id, updateId), isNull(updates.deletedAt), lte(distance, maxDistance)))
      .orderBy(distance)
      .limit(limit);
  });
}

/* ------------------------------------------------------------------ Applying */

type Applied = { title: string; summary: string; contentMdx: string };

/**
 * Writes a suggestion that a person accepted into the working copy, with a revision marked as
 * written by AI. The text it replaces is kept as a revision first. Never touches the status or the
 * published revision: what readers see changes only when a person publishes.
 */
export async function applySuggestionRow(ctx: Ctx, actor: Actor, updateId: string, generationId: string, change: Partial<Applied>) {
  return withWorkspace(ctx, async (tx) => {
    const [generation] = await tx
      .update(aiGenerations)
      .set({ appliedAt: sql`coalesce(${aiGenerations.appliedAt}, now())` })
      .where(and(eq(aiGenerations.workspaceId, ctx.workspaceId), eq(aiGenerations.id, generationId), eq(aiGenerations.status, "completed")))
      .returning({ feature: aiGenerations.feature });
    const [current] = await tx
      .select({ title: updates.title, summary: updates.summary, contentMdx: updates.contentMdx })
      .from(updates)
      .where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, updateId), isNull(updates.deletedAt)))
      .for("update");
    if (!generation || !current) return null;

    const [latest] = await tx
      .select({ title: updateRevisions.title, summary: updateRevisions.summary, contentMdx: updateRevisions.contentMdx })
      .from(updateRevisions)
      .where(and(eq(updateRevisions.workspaceId, ctx.workspaceId), eq(updateRevisions.updateId, updateId)))
      .orderBy(desc(updateRevisions.createdAt))
      .limit(1);
    const kept = latest && latest.title === current.title && latest.summary === current.summary && latest.contentMdx === current.contentMdx;
    const next: Applied = { ...current, ...change };
    const authorId = actorUserId(actor);
    const now = Date.now();
    if (!kept && current.contentMdx) {
      await tx.insert(updateRevisions).values({ workspaceId: ctx.workspaceId, updateId, authorId, reason: "autosave", createdAt: new Date(now - 1), ...current });
    }
    await tx.insert(updateRevisions).values({ workspaceId: ctx.workspaceId, updateId, authorId, reason: "suggestion", source: "ai", createdAt: new Date(now), ...next });
    const [row] = await tx.update(updates).set(next).where(and(eq(updates.workspaceId, ctx.workspaceId), eq(updates.id, updateId))).returning({ updatedAt: updates.updatedAt });
    await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId: actor, action: "update.suggestion_applied", targetType: "update", targetId: updateId, metadata: { title: next.title, feature: generation.feature } });
    await enqueueUpdateEvent(tx, ctx.workspaceId, updateId, "update.updated");
    return { ...next, updatedAt: row.updatedAt };
  });
}
