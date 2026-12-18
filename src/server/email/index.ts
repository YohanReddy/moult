import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";

export type Email = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  headers?: Record<string, string>;
};

export const OUTBOX_DIR = path.join(process.cwd(), ".data", "outbox");

async function sendWithResend(email: Email) {
  // Resend REST API: https://resend.com/docs/api-reference/emails/send-email
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [email.to],
      subject: email.subject,
      text: email.text,
      html: email.html,
      headers: email.headers,
    }),
  });
  if (!response.ok) {
    throw new Error(`Resend rejected the email (${response.status}): ${await response.text()}`);
  }
}

async function writeToOutbox(email: Email) {
  await mkdir(OUTBOX_DIR, { recursive: true });
  const file = path.join(OUTBOX_DIR, `${Date.now()}-${crypto.randomUUID()}.json`);
  await writeFile(file, JSON.stringify({ from: env.EMAIL_FROM, ...email, sentAt: new Date().toISOString() }, null, 2));
  console.info(`[email] ${email.subject} -> ${email.to} (${path.relative(process.cwd(), file)})`);
}

export async function sendEmail(email: Email) {
  if (env.EMAIL_TRANSPORT === "resend") return sendWithResend(email);
  return writeToOutbox(email);
}
