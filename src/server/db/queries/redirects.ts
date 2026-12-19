import "server-only";
import { and, eq } from "drizzle-orm";
import type { Transaction } from "../client";
import { slugRedirects } from "../schema";

/**
 * Keeps an old public slug pointing at its update or product after a rename, so shared links
 * keep working (308 from proxy.ts). Redirects point at the row, not at a slug, so a chain of
 * renames always lands on the current one. A slug that becomes live again stops redirecting.
 */
export async function recordSlugChange(
  tx: Transaction,
  input: { workspaceId: string; kind: "update" | "product"; targetId: string; from: string; to: string },
) {
  if (input.from === input.to) return;
  const scope = and(eq(slugRedirects.workspaceId, input.workspaceId), eq(slugRedirects.kind, input.kind));
  await tx.delete(slugRedirects).where(and(scope, eq(slugRedirects.fromSlug, input.to)));
  await tx
    .insert(slugRedirects)
    .values({ workspaceId: input.workspaceId, kind: input.kind, fromSlug: input.from, targetId: input.targetId })
    .onConflictDoUpdate({ target: [slugRedirects.workspaceId, slugRedirects.kind, slugRedirects.fromSlug], set: { targetId: input.targetId, createdAt: new Date() } });
}
