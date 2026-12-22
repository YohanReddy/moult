import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";

export type Email = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  headers?: Record<string, string>;
  /** Defaults to EMAIL_FROM. Build it with senderAddress(). */
  from?: string;
  replyTo?: string;
  /** Sent back with every delivery event. Ids only: letters, digits, "-" and "_". */
  tags?: Record<string, string>;
};

/**
 * What happened to a batch. `sent` lists the provider's ids in order; it is empty when an earlier
 * attempt with this key already went out. `rejected`: nothing was sent, and the same batch will
 * never be accepted. `retry`: nothing was sent, try later. `unknown`: it may have been sent, so it
 * may only be repeated with the same key.
 */
export type BatchResult = { status: "sent"; ids: string[] } | { status: "rejected" | "retry" | "unknown"; message: string };

export const OUTBOX_DIR = path.join(process.cwd(), ".data", "outbox");
const TIMEOUT_MS = 30_000;

/** The shared sending address with the workspace's name in front. */
export function senderAddress(name: string, base = env.EMAIL_FROM) {
  const address = /<([^>]+)>/.exec(base)?.[1] ?? base;
  return `"${name.replace(/[\p{Cc}"\\<>]/gu, " ").replace(/\s+/g, " ").trim()}" <${address}>`;
}

/* ------------------------------------------------------------------ Resend */

const payload = (email: Email) => ({
  from: email.from ?? env.EMAIL_FROM,
  to: [email.to],
  subject: email.subject,
  text: email.text,
  html: email.html,
  headers: email.headers,
  reply_to: email.replyTo,
  tags: email.tags ? Object.entries(email.tags).map(([name, value]) => ({ name, value })) : undefined,
});

function post(url: string, body: unknown, key?: string) {
  return fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

async function sendWithResend(email: Email) {
  // Resend REST API: https://resend.com/docs/api-reference/emails/send-email
  const response = await post("https://api.resend.com/emails", payload(email));
  if (!response.ok) throw new Error(`Resend rejected the email (${response.status}): ${await response.text()}`);
}

/** https://resend.com/docs/api-reference/emails/send-batch-emails and .../emails/idempotency-keys */
async function sendBatchWithResend(emails: Email[], key: string): Promise<BatchResult> {
  let response: Response;
  let text: string;
  try {
    response = await post("https://api.resend.com/emails/batch", emails.map(payload), key);
    text = await response.text();
  } catch (error) {
    return { status: "unknown", message: `Could not reach Resend: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (response.ok) {
    const data = (JSON.parse(text) as { data?: { id: string }[] }).data ?? [];
    return { status: "sent", ids: data.map((row) => row.id) };
  }
  const message = `Resend answered ${response.status}: ${text.slice(0, 300)}`;
  if (response.status === 409) {
    // The key was used with a slightly different body (someone unsubscribed in between), so the
    // first attempt did go out. The other 409 means that attempt is still running.
    return text.includes("invalid_idempotent_request") ? { status: "sent", ids: [] } : { status: "unknown", message };
  }
  if (response.status >= 500) return { status: "unknown", message };
  // 401 and 403 are our own setup, not the emails: wait for someone to fix it.
  if ([401, 403, 429].includes(response.status)) return { status: "retry", message };
  return { status: "rejected", message };
}

/* ------------------------------------------------------------------ Outbox (development and tests) */

async function writeToOutbox(email: Email) {
  await mkdir(OUTBOX_DIR, { recursive: true });
  const id = crypto.randomUUID();
  const file = path.join(OUTBOX_DIR, `${Date.now()}-${id}.json`);
  await writeFile(file, JSON.stringify({ ...email, from: email.from ?? env.EMAIL_FROM, sentAt: new Date().toISOString() }, null, 2));
  console.info(`[email] ${email.subject} -> ${email.to} (${path.relative(process.cwd(), file)})`);
  return id;
}

/** Remembers keys like the real provider does, so a repeated batch writes nothing. */
async function writeBatchToOutbox(emails: Email[], key: string): Promise<BatchResult> {
  const keys = `${OUTBOX_DIR}-keys`;
  const seen = path.join(keys, createHash("sha256").update(key).digest("hex"));
  const earlier = await readFile(seen, "utf8").catch(() => null);
  if (earlier) return { status: "sent", ids: JSON.parse(earlier) as string[] };
  await mkdir(keys, { recursive: true });
  const ids: string[] = [];
  for (const email of emails) ids.push(await writeToOutbox(email));
  await writeFile(seen, JSON.stringify(ids));
  return { status: "sent", ids };
}

/* ------------------------------------------------------------------ Sending */

export async function sendEmail(email: Email) {
  if (env.EMAIL_TRANSPORT === "resend") await sendWithResend(email);
  else await writeToOutbox(email);
}

/** Sends up to 100 emails at once. The same key within 24 hours never sends them twice. */
export function sendEmailBatch(emails: Email[], key: string): Promise<BatchResult> {
  return env.EMAIL_TRANSPORT === "resend" ? sendBatchWithResend(emails, key) : writeBatchToOutbox(emails, key);
}
