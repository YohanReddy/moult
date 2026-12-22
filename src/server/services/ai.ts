import "server-only";
import { embedMany, Output, RetryError, streamText } from "ai";
import { z } from "zod";
import { LANGUAGES, MAX_DIGEST, MAX_NOTES, SELECTION_EDITS, type AiEvent, type AiRequest, type SelectionEdit, type Suggestion } from "@/lib/ai";
import type { Action } from "@/lib/permissions";
import type { Actor } from "@/server/actor";
import { aiConfigured, embeddingModel, embeddingModelName, languageModel, modelName, providerOptions } from "@/server/ai/model";
import { prompts, type Article } from "@/server/ai/prompts";
import { plainLine, safeContent } from "@/server/ai/suggest";
import { assertProductWritable, assertWithinPlan, getEntitlements } from "@/server/billing/entitlements";
import {
  applySuggestionRow,
  finishGeneration,
  insertGeneration,
  selectAiSettings,
  selectForDigest,
  selectSimilar,
  selectStaleEmbeddings,
  selectVoiceExamples,
  upsertAiSettings,
  upsertEmbeddings,
} from "@/server/db/queries/ai";
import { selectCategories, selectTags } from "@/server/db/queries/taxonomy";
import { insertDraft, selectUpdate } from "@/server/db/queries/updates";
import { AppError } from "@/server/errors";
import { rateLimit } from "@/server/ratelimit";
import { canonicalizeMdx } from "@moult/mdx";
import { slugify } from "@/lib/slug";
import { authorizeAction } from "./workspaces";

/*
 * AI suggests, people decide (D59). Nothing here can publish or schedule: this module and
 * everything it calls write drafts and revisions only, and ai.test.ts fails if that changes.
 */

/* ------------------------------------------------------------------ Settings */

/** "missing": this installation has no model, so AI is not mentioned anywhere. */
export type AiState = "missing" | "plan" | "off" | "on";

export async function getAiState(workspaceId: string): Promise<AiState> {
  if (!aiConfigured) return "missing";
  if (!(await getEntitlements(workspaceId)).features.ai) return "plan";
  return (await selectAiSettings({ workspaceId })).enabled ? "on" : "off";
}

export async function getAiSettings(userId: string, workspaceId: string) {
  await authorizeAction(userId, workspaceId, "settings.manage");
  return { state: await getAiState(workspaceId), ...(await selectAiSettings({ workspaceId })) };
}

const settingsSchema = z.object({
  enabled: z.boolean(),
  voiceGuide: z.string().trim().max(2_000, "Keep the voice guide under 2000 characters."),
});
export type AiSettingsInput = z.input<typeof settingsSchema>;

export async function saveAiSettings(userId: string, workspaceId: string, input: AiSettingsInput) {
  await authorizeAction(userId, workspaceId, "settings.manage");
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) throw new AppError("invalid", parsed.error.issues[0].message, String(parsed.error.issues[0].path[0]));
  // Turning it off must always work, also after a downgrade.
  if (parsed.data.enabled) {
    if (!aiConfigured) throw new AppError("invalid", "AI is not available here.");
    await assertWithinPlan("ai", workspaceId);
  }
  await upsertAiSettings({ workspaceId }, userId, parsed.data);
}

/** Every use of AI passes here: role, plan and the workspace's own switch, in that order. */
async function assertAiAllowed(actor: Actor, workspaceId: string, action: Action = "ai.use") {
  await authorizeAction(actor, workspaceId, action);
  if (!aiConfigured) throw new AppError("forbidden", "AI is not available here.");
  await assertWithinPlan("ai", workspaceId);
  const settings = await selectAiSettings({ workspaceId });
  if (!settings.enabled) throw new AppError("forbidden", "AI is turned off. An admin can turn it on in Settings.");
  return settings;
}

/* ------------------------------------------------------------------ Requests */

const updateId = z.uuid();
const requestSchema = z.discriminatedUnion("feature", [
  z.object({ feature: z.literal("draft"), updateId, notes: z.string().trim().min(20, "Paste a bit more to work from.").max(MAX_NOTES, `Keep the notes under ${MAX_NOTES} characters.`) }),
  z.object({ feature: z.literal("rewrite_source"), updateId }),
  z.object({ feature: z.literal("rewrite"), updateId }),
  z.object({ feature: z.literal("title_summary"), updateId }),
  z.object({ feature: z.literal("classify"), updateId }),
  z.object({ feature: z.literal("selection"), updateId, edit: z.enum(Object.keys(SELECTION_EDITS) as [SelectionEdit, ...SelectionEdit[]]), text: z.string().trim().min(1, "Select some text first.").max(MAX_NOTES, "Select a shorter passage.") }),
  z.object({ feature: z.literal("translate"), updateId, language: z.enum(LANGUAGES) }),
  z.object({ feature: z.literal("digest"), updateIds: z.array(updateId).min(2, "Select at least two updates.").max(MAX_DIGEST, `Select at most ${MAX_DIGEST} updates.`) }),
]) satisfies z.ZodType<AiRequest>;

const articleSchema = z.object({ title: z.string(), summary: z.string(), content: z.string() });
const headingSchema = z.object({ title: z.string(), summary: z.string() });
const passageSchema = z.object({ content: z.string() });
const classSchema = z.object({ category: z.string().nullable(), tags: z.array(z.string()) });
type Answer = Partial<z.output<typeof articleSchema> & z.output<typeof classSchema>>;

type Job = {
  schema: z.ZodType<Answer>;
  prompt: { instructions: string; prompt: string };
  updateId: string | null;
  sourceRef: string;
  /** Checks the model's answer and turns it into something a person can review. */
  finish: (answer: Answer) => Suggestion;
};

/** What the answer may carry over: addresses that appear here, and nothing else. */
const article = (materials: string[]) => (answer: Answer): Suggestion => ({
  title: plainLine(answer.title ?? "", 160),
  summary: plainLine(answer.summary ?? "", 400),
  content: safeContent(answer.content ?? "", materials.join("\n")),
});

async function prepare(workspaceId: string, request: AiRequest, guide: string): Promise<Job> {
  const ctx = { workspaceId };
  const voiceFor = async (id: string | null) => ({ guide, examples: await selectVoiceExamples(ctx, id, 3) });

  if (request.feature === "digest") {
    const rows = await selectForDigest(ctx, [...new Set(request.updateIds)]);
    if (rows.length < 2) throw new AppError("not_found", "Select at least two updates that still exist.");
    const articles = rows.map((row) => ({ title: row.title, summary: row.summary, content: row.content, url: row.url }));
    return {
      schema: articleSchema,
      prompt: prompts.digest(articles, { guide, examples: [] }),
      updateId: null,
      sourceRef: `updates:${rows.map((row) => row.id).join(",")}`,
      finish: article(articles.flatMap(({ content, url }) => [content, url ?? ""])),
    };
  }

  const update = await selectUpdate(ctx, request.updateId);
  if (!update || update.deletedAt) throw new AppError("not_found", "Update not found.");
  await assertProductWritable(workspaceId, update.productId);
  const current: Article = { title: update.title, summary: update.summary, content: update.contentMdx };
  const base = { updateId: update.id, sourceRef: update.source?.url ?? `update:${update.id}` };
  const written = () => {
    if (!current.content.trim()) throw new AppError("invalid", "Write something first.");
  };

  switch (request.feature) {
    case "draft":
      return { ...base, sourceRef: `notes:${update.id}`, schema: articleSchema, prompt: prompts.draft(request.notes, await voiceFor(update.id)), finish: article([request.notes]) };
    case "rewrite_source":
      if (!update.source) throw new AppError("invalid", "This update was not drafted from GitHub.");
      written();
      return { ...base, schema: articleSchema, prompt: prompts.rewrite_source(current, await voiceFor(update.id)), finish: article([current.content]) };
    case "rewrite":
      written();
      return { ...base, schema: articleSchema, prompt: prompts.rewrite(current, await voiceFor(update.id)), finish: article([current.content]) };
    case "translate":
      written();
      return { ...base, schema: articleSchema, prompt: prompts.translate(current, request.language), finish: article([current.content]) };
    case "title_summary":
      written();
      return {
        ...base,
        schema: headingSchema,
        prompt: prompts.title_summary(current, { guide, examples: [] }),
        finish: ({ title = "", summary = "" }) => ({ title: plainLine(title, 160), summary: plainLine(summary, 400) }),
      };
    case "selection":
      return { ...base, schema: passageSchema, prompt: prompts.selection(request.text, request.edit, { guide, examples: [] }), finish: ({ content = "" }) => ({ content: safeContent(content, request.text) }) };
    case "classify": {
      written();
      const [categories, tags] = await Promise.all([selectCategories(ctx), selectTags(ctx)]);
      if (!categories.length && !tags.length) throw new AppError("invalid", "Add categories or tags first.");
      const known = (name: string) => name.trim().toLowerCase();
      return {
        ...base,
        schema: classSchema,
        prompt: prompts.classify(current, categories.map(({ name }) => name), tags.map(({ name }) => name)),
        // Only what exists: a name the model made up is dropped.
        finish: ({ category, tags: chosen = [] }) => {
          const match = category ? categories.find(({ name }) => known(name) === known(category)) : undefined;
          return {
            category: match ? { id: match.id, name: match.name } : null,
            tags: tags.filter(({ name }) => chosen.some((other) => known(other) === known(name))).map(({ name }) => name).slice(0, 5),
          };
        },
      };
    }
  }
}

const isEmpty = (value: Suggestion) => ("content" in value ? !value.content : "title" in value ? !value.title : !value.category && !value.tags?.length);

function describeFailure(error: unknown) {
  // After a second try, the SDK wraps what the provider said.
  const { statusCode, name } = ((RetryError.isInstance(error) ? error.lastError : error) ?? {}) as { statusCode?: number; name?: string };
  // Never the error itself: it carries the request, and with it unpublished content.
  console.error(`[ai] generation failed: ${name ?? "unknown"} ${statusCode ?? ""}`);
  if (statusCode === 429) return "The AI service is busy. Try again in a minute.";
  return "The AI service could not finish this. Try again.";
}

/**
 * Checks everything first, so a refusal is an error and not half an answer, then returns the
 * answer as it is written. The model gets no tools and one call.
 */
export async function suggest(actor: string, workspaceId: string, input: unknown, signal: AbortSignal): Promise<AsyncGenerator<AiEvent, void>> {
  const settings = await assertAiAllowed(actor, workspaceId);
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) throw new AppError("invalid", parsed.error.issues[0].message);
  const job = await prepare(workspaceId, parsed.data, settings.voiceGuide);
  const limited = await rateLimit("ai", workspaceId);
  if (!limited.ok) {
    const minutes = Math.max(1, Math.ceil((limited.resetAt - Date.now()) / 60_000));
    throw new AppError("rate_limited", `This workspace has used its ${limited.limit} AI suggestions for the hour. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`);
  }
  const ctx = { workspaceId };
  const generationId = await insertGeneration(ctx, { userId: actor, updateId: job.updateId, feature: parsed.data.feature, model: modelName, sourceRef: job.sourceRef });
  return run(ctx, generationId, job, signal);
}

async function* run(ctx: { workspaceId: string }, generationId: string, job: Job, signal: AbortSignal): AsyncGenerator<AiEvent, void> {
  const end: Parameters<typeof finishGeneration>[2] = { status: "cancelled", inputTokens: null, outputTokens: null };
  try {
    let failure: unknown;
    const result = streamText({
      model: languageModel(),
      ...job.prompt,
      output: Output.object({ schema: job.schema }),
      maxOutputTokens: 8_000,
      maxRetries: 1,
      timeout: 120_000,
      abortSignal: signal,
      providerOptions,
      onError: ({ error }) => void (failure = error),
      onEnd: ({ usage }) => {
        end.inputTokens = usage.inputTokens ?? null;
        end.outputTokens = usage.outputTokens ?? null;
      },
    });
    let sent = 0;
    for await (const partial of result.partialOutputStream) {
      // The whole text each time, so not on every token.
      if (Date.now() - sent < 80) continue;
      sent = Date.now();
      const text = [partial.title, partial.content ?? partial.summary].filter(Boolean).join("\n\n");
      if (text) yield { type: "partial", text };
    }
    if (signal.aborted) return;
    end.status = "failed";
    if (failure) throw failure;
    const suggestion = job.finish((await result.output) as Answer);
    if (isEmpty(suggestion)) {
      yield { type: "error", message: "The AI had nothing usable to suggest. Try again, or give it more to work from." };
      return;
    }
    end.status = "completed";
    // Logged before it is offered: applying looks the generation up.
    await finishGeneration(ctx, generationId, end);
    yield { type: "done", generationId, suggestion };
  } catch (error) {
    if (signal.aborted) return;
    end.status = "failed";
    yield { type: "error", message: describeFailure(error) };
  } finally {
    if (end.status !== "completed") await finishGeneration(ctx, generationId, end);
  }
}

/* ------------------------------------------------------------------ Applying */

const applySchema = z.object({
  generationId: z.uuid(),
  title: z.string().trim().min(1).max(160).optional(),
  summary: z.string().trim().max(400).optional(),
  contentMdx: z.string().max(200_000).optional(),
});
export type ApplyInput = z.input<typeof applySchema>;

function checkApply(input: ApplyInput) {
  const parsed = applySchema.safeParse(input);
  if (!parsed.success) throw new AppError("invalid", parsed.error.issues[0].message);
  const { generationId, contentMdx, ...change } = parsed.data;
  if (contentMdx === undefined) return { generationId, change };
  const canonical = canonicalizeMdx(contentMdx);
  if (!canonical.ok) throw new AppError("invalid", canonical.issues[0].message);
  return { generationId, change: { ...change, contentMdx: canonical.mdx } };
}

/** Puts an accepted suggestion into the working copy. Readers see it only once a person publishes. */
export async function applySuggestion(actor: string, workspaceId: string, id: string, input: ApplyInput) {
  await authorizeAction(actor, workspaceId, "update.edit");
  const { generationId, change } = checkApply(input);
  const update = updateId.safeParse(id).success ? await selectUpdate({ workspaceId }, id) : null;
  if (!update || update.deletedAt) throw new AppError("not_found", "Update not found.");
  await assertProductWritable(workspaceId, update.productId);
  const applied = await applySuggestionRow({ workspaceId }, actor, id, generationId, change);
  if (!applied) throw new AppError("not_found", "This suggestion is no longer available.");
  return { title: applied.title, summary: applied.summary, contentMdx: applied.contentMdx, savedAt: applied.updatedAt.toISOString() };
}

/** A new draft from a digest or a translation. A translation keeps its original's product, category and version. */
export async function draftFromSuggestion(actor: string, workspaceId: string, input: ApplyInput, originalId?: string) {
  await authorizeAction(actor, workspaceId, "update.create");
  const { generationId, change } = checkApply(input);
  if (!change.title || !("contentMdx" in change)) throw new AppError("invalid", "This suggestion cannot become a draft.");
  const original = originalId && updateId.safeParse(originalId).success ? await selectUpdate({ workspaceId }, originalId) : null;
  if (original) await assertProductWritable(workspaceId, original.productId);
  const slug = `${slugify(change.title) || "update"}-${crypto.randomUUID().slice(0, 6)}`;
  const row = await insertDraft({ workspaceId }, actor, {
    title: change.title,
    slug,
    contentMdx: "",
    ...(original ? { productId: original.productId, categoryId: original.categoryId, version: original.version } : {}),
  });
  if (!row) throw new Error("A draft without a source key is always inserted");
  if (!(await applySuggestionRow({ workspaceId }, actor, row.id, generationId, change))) throw new AppError("not_found", "This suggestion is no longer available.");
  return row;
}

/* ------------------------------------------------------------------ Similar updates */

/** Cosine distance. Chosen by hand, to be tuned with real updates and the real model (D61). */
const SIMILAR_DISTANCE = 0.3;
const EMBED_AT_ONCE = 50;
const EMBED_CHARS = 8_000;

/**
 * Updates that seem to say the same as this one. Only updates whose text changed are sent to the
 * provider; a few older ones come along each time until all are known. It is a hint, so when the
 * provider fails the answer comes from what is known already.
 */
export async function similarUpdates(actor: string, workspaceId: string, id: string) {
  await assertAiAllowed(actor, workspaceId);
  const ctx = { workspaceId };
  const update = embeddingModelName && updateId.safeParse(id).success ? await selectUpdate(ctx, id) : null;
  if (!update || update.deletedAt || !update.contentMdx.trim()) return [];

  const stale = await selectStaleEmbeddings(ctx, id, embeddingModelName, EMBED_AT_ONCE);
  if (stale.length && (await rateLimit("ai_similar", workspaceId)).ok) {
    const generationId = await insertGeneration(ctx, { userId: actor, updateId: id, feature: "similar", model: embeddingModelName, sourceRef: `updates:${stale.map((row) => row.id).join(",")}` });
    try {
      const { embeddings, usage } = await embedMany({
        model: embeddingModel(),
        values: stale.map((row) => `${row.title}\n${row.summary}\n${row.content}`.slice(0, EMBED_CHARS)),
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(20_000),
        providerOptions,
      });
      await upsertEmbeddings(ctx, embeddingModelName, stale.map((row, index) => ({ updateId: row.id, contentHash: row.hash, embedding: embeddings[index] })));
      await finishGeneration(ctx, generationId, { status: "completed", inputTokens: Number.isFinite(usage.tokens) ? usage.tokens : null, outputTokens: null });
    } catch (error) {
      describeFailure(error);
      await finishGeneration(ctx, generationId, { status: "failed", inputTokens: null, outputTokens: null });
    }
  }
  return selectSimilar(ctx, id, embeddingModelName, SIMILAR_DISTANCE, 3);
}
