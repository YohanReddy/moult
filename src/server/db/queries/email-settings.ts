import "server-only";
import { eq } from "drizzle-orm";
import type { Transaction } from "../client";
import { emailSettings } from "../schema";
import { withWorkspace } from "../tenant";
import { appendAudit } from "./workspaces";

type Ctx = { workspaceId: string };
export type EmailSettingsRow = typeof emailSettings.$inferSelect;
type Values = Omit<typeof emailSettings.$inferInsert, "workspaceId" | "privacyPolicyVersion" | "createdAt" | "updatedAt">;

export async function readEmailSettings(tx: Transaction, workspaceId: string) {
  const [row] = await tx.select().from(emailSettings).where(eq(emailSettings.workspaceId, workspaceId));
  return row ?? null;
}

/** Null until an admin has filled in the sender details. A row always has all three, so a row means email works. */
export const selectEmailSettings = (ctx: Ctx) => withWorkspace(ctx, (tx) => readEmailSettings(tx, ctx.workspaceId));

export async function upsertEmailSettings(ctx: Ctx, actorId: string, values: Values, today: string) {
  return withWorkspace(ctx, async (tx) => {
    const before = await readEmailSettings(tx, ctx.workspaceId);
    const url = values.privacyPolicyUrl ?? null;
    const privacyPolicyVersion = url ? (before?.privacyPolicyUrl === url ? before.privacyPolicyVersion : today) : null;
    const set = { ...values, privacyPolicyVersion };
    const [after] = await tx.insert(emailSettings).values({ workspaceId: ctx.workspaceId, ...set }).onConflictDoUpdate({ target: emailSettings.workspaceId, set }).returning();
    const fields = (Object.keys(values) as (keyof Values)[]).filter((key) => (before?.[key] ?? null) !== (after[key] ?? null));
    if (fields.length) await appendAudit(tx, { workspaceId: ctx.workspaceId, actorId, action: "email.settings_changed", targetType: "workspace", targetId: ctx.workspaceId, metadata: { fields } });
    return after;
  });
}
