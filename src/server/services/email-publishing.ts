import "server-only";
import { parseMdx } from "@moult/mdx";
import { z } from "zod";
import { env } from "@/lib/env";
import type { Cursor } from "@/server/cursor";
import { selectEmailSettings } from "@/server/db/queries/email-settings";
import {
  claimBatch,
  countAudience,
  emailsByDefault,
  markFailed,
  markSent,
  returnBatch,
  saveRendered,
  selectOpenSendIds,
  selectSendContent,
  selectSends,
  splitBatch,
  type Batch,
} from "@/server/db/queries/email-sends";
import { setEmailChoice, selectUpdate } from "@/server/db/queries/updates";
import { findUserEmail, selectAllWorkspaceIds } from "@/server/db/queries/workspaces";
import { sendEmail, sendEmailBatch, senderAddress, type Email } from "@/server/email";
import { renderUpdateEmail } from "@/server/email/templates";
import { signEmailToken } from "@/server/email/tokens";
import { AppError } from "@/server/errors";
import { rateLimit } from "@/server/ratelimit";
import { loadEmailBrand, subscriberLinks } from "./subscriptions";
import { authorizeAction } from "./workspaces";

/*
 * Emails a published update to its subscribers (D49). The email is rendered once and stored with a
 * marker where each person's own link token goes; every recipient's copy differs only there.
 */

type Rendered = { subject: string; html: string; text: string; siteBase: string };

/** Unguessable to authors, so nothing written in an update can be mistaken for it. */
const tokenMarker = (sendId: string) => `token-${sendId}`;

async function render(
  workspaceId: string,
  sender: { name: string; postalAddress: string },
  content: { title: string; summary: string; contentMdx: string; slug: string; version: string | null; productName: string },
  marker: string,
  updateUrl?: string,
): Promise<Rendered> {
  const parsed = parseMdx(content.contentMdx);
  if (!parsed.ok) throw new AppError("invalid", `Fix the content before emailing it: ${parsed.issues[0].message}`);
  const { brand, url } = await loadEmailBrand(workspaceId, sender);
  const { unsubscribeUrl, preferencesUrl } = subscriberLinks(url, marker);
  const email = await renderUpdateEmail(brand, {
    title: content.title,
    summary: content.summary,
    tree: parsed.tree,
    meta: [content.productName === sender.name ? null : content.productName, content.version].filter(Boolean).join(" · ") || null,
    url: updateUrl ?? url(`/${content.slug}`),
    preferencesUrl,
    unsubscribeUrl,
  });
  return { subject: content.title, ...email, siteBase: brand.siteUrl.replace(/\/$/, "") };
}

function personalize(rendered: Rendered, marker: string, token: string) {
  const { headers } = subscriberLinks((path) => `${rendered.siteBase}${path}`, token);
  return { subject: rendered.subject, html: rendered.html.replaceAll(marker, token), text: rendered.text.replaceAll(marker, token), headers };
}

/* ------------------------------------------------------------------ Sending */

export type SendProgress = "more" | "wait" | "done";

async function prepare(workspaceId: string, sendId: string) {
  const content = await selectSendContent({ workspaceId }, sendId);
  if (!content || content.rendered) return;
  await saveRendered({ workspaceId }, sendId, await render(workspaceId, { name: content.senderName, postalAddress: content.postalAddress }, content, tokenMarker(sendId)));
}

function toEmails(workspaceId: string, sendId: string, { send, recipients }: Batch): Email[] {
  return recipients.map((recipient) => ({
    to: recipient.email,
    from: senderAddress(send.senderName, recipient.tracked && env.EMAIL_FROM_TRACKED ? env.EMAIL_FROM_TRACKED : env.EMAIL_FROM),
    replyTo: send.replyTo,
    tags: { workspace: workspaceId, recipient: recipient.id },
    ...personalize(send, tokenMarker(sendId), signEmailToken({ k: "manage", w: workspaceId, s: recipient.subscriberId })),
  }));
}

/**
 * Sends one batch. Safe to run again at any point, and from several places at once: people are
 * claimed in the database first, and a batch is repeated only with the key it was first sent with.
 */
export async function sendNextBatch(workspaceId: string, sendId: string, now = new Date()): Promise<SendProgress> {
  const ctx = { workspaceId };
  await prepare(workspaceId, sendId);
  const claim = await claimBatch(ctx, sendId, now);
  if (claim.kind !== "batch") return claim.kind;

  const { batch } = claim;
  const emails = toEmails(workspaceId, sendId, batch);
  const ids = batch.recipients.map((recipient) => recipient.id);
  const result = await sendEmailBatch(emails, `batch-${batch.id}`);
  if (result.status === "sent") {
    await markSent(ctx, ids, result.ids, new Date());
    return "more";
  }
  if (result.status === "retry") {
    await returnBatch(ctx, batch.id);
    throw new Error(result.message);
  }
  // Left claimed: once the lease runs out, the same batch goes again with the same key.
  if (result.status === "unknown") throw new Error(result.message);

  // One address the provider refuses fails the whole batch, so everyone in it gets a turn alone.
  if (ids.length > 1) await splitBatch(ctx, batch.id);
  else await markFailed(ctx, ids[0], result.message);
  return "more";
}

/** Catch-up sweep: carries on with every send that has not finished, one batch after another. */
export async function continueSends() {
  let failed = 0;
  for (const workspaceId of await selectAllWorkspaceIds()) {
    for (const sendId of await selectOpenSendIds({ workspaceId })) {
      try {
        while ((await sendNextBatch(workspaceId, sendId)) === "more");
      } catch (error) {
        failed += 1;
        console.error(`[email] send ${sendId} stopped; the next sweep continues it`, error);
      }
    }
  }
  return { failed };
}

/* ------------------------------------------------------------------ Editor */

const uuid = z.uuid();

/** What the editor shows about email for one update. */
export async function getUpdateEmailState(userId: string, workspaceId: string, update: { id: string; productId: string; releaseDate: string | null; emailSubscribers: boolean | null }) {
  await authorizeAction(userId, workspaceId, "update.read");
  const ctx = { workspaceId };
  const [settings, sends, audience] = await Promise.all([selectEmailSettings(ctx), selectSends(ctx, { updateId: update.id, limit: 1 }), countAudience(ctx, update.productId)]);
  const send = sends.items[0];
  return {
    ready: Boolean(settings),
    choice: update.emailSubscribers,
    byDefault: emailsByDefault(settings, update.releaseDate),
    /** The setting is on, but this update's date says it is not news. */
    backdated: Boolean(settings?.emailOnPublish) && !emailsByDefault(settings, update.releaseDate),
    audience,
    send: send ? { status: send.status, sent: send.sent, waiting: send.waiting } : null,
  };
}

export type UpdateEmailState = Awaited<ReturnType<typeof getUpdateEmailState>>;

export async function chooseUpdateEmail(userId: string, workspaceId: string, updateId: string, emailSubscribers: boolean) {
  await authorizeAction(userId, workspaceId, "update.edit");
  const row = uuid.safeParse(updateId).success ? await setEmailChoice({ workspaceId }, updateId, z.boolean().parse(emailSubscribers)) : null;
  if (!row) throw new AppError("not_found", "Update not found.");
}

/** Sends the working copy to the signed-in person, exactly as subscribers would get it. */
export async function sendTestEmail(userId: string, workspaceId: string, updateId: string) {
  await authorizeAction(userId, workspaceId, "update.edit");
  const update = uuid.safeParse(updateId).success ? await selectUpdate({ workspaceId }, updateId) : null;
  if (!update || update.deletedAt) throw new AppError("not_found", "Update not found.");
  const [settings, to] = await Promise.all([selectEmailSettings({ workspaceId }), findUserEmail(userId)]);
  if (!settings || !to) throw new AppError("invalid", "Add the sender details in Settings first.");
  if (!(await rateLimit("test_email", userId)).ok) throw new AppError("invalid", "That’s a lot of test emails. Try again in a few minutes.");
  const token = signEmailToken({ k: "test", w: workspaceId });
  const rendered = await render(workspaceId, { name: settings.senderName, postalAddress: settings.postalAddress }, update, token);
  await sendEmail({ to, from: senderAddress(settings.senderName), replyTo: settings.replyTo, ...personalize(rendered, token, token), subject: `[Test] ${rendered.subject}` });
  return { to };
}

/* ------------------------------------------------------------------ Dashboard */

export async function listSends(userId: string, workspaceId: string, opts: { cursor?: Cursor; limit: number }) {
  await authorizeAction(userId, workspaceId, "subscribers.read");
  return selectSends({ workspaceId }, opts);
}
