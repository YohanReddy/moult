import "server-only";
import { z } from "zod";
import { env } from "@/lib/env";
import { selectEmailSettings, upsertEmailSettings } from "@/server/db/queries/email-settings";
import { AppError } from "@/server/errors";
import { authorizeAction } from "./workspaces";

/** Tracking needs its own sending domain, so it is offered only where one is set up (D51). */
export const trackingAvailable = Boolean(env.EMAIL_FROM_TRACKED);

const settingsSchema = z.object({
  senderName: z
    .string()
    .trim()
    .min(1, "Enter a sender name.")
    .max(60, "Keep the sender name under 60 characters.")
    .regex(/^[^\p{Cc}"\\<>@]+$/u, "Leave out quotes, angle brackets and @."),
  replyTo: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.").max(254)),
  postalAddress: z.string().trim().min(10, "Enter a full postal address.").max(300, "Keep the address under 300 characters."),
  emailOnPublish: z.boolean(),
  tracking: z.boolean(),
  privacyPolicyUrl: z
    .string()
    .trim()
    .max(500)
    .transform((value) => value || null)
    .pipe(z.url({ protocol: /^https$/, error: "Enter an address that starts with https://." }).nullable()),
});

export type EmailSettingsInput = z.input<typeof settingsSchema>;

export async function getEmailSettings(userId: string, workspaceId: string) {
  await authorizeAction(userId, workspaceId, "settings.manage");
  return selectEmailSettings({ workspaceId });
}

export async function saveEmailSettings(userId: string, workspaceId: string, input: EmailSettingsInput) {
  await authorizeAction(userId, workspaceId, "settings.manage");
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError("invalid", issue.message, String(issue.path[0]));
  }
  if (parsed.data.tracking && !trackingAvailable) throw new AppError("invalid", "Tracking is not available here.", "tracking");
  await upsertEmailSettings({ workspaceId }, userId, parsed.data, new Date().toISOString().slice(0, 10));
}
