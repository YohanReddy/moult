import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { assets, themes } from "../schema";
import { withWorkspace } from "../tenant";
import { appendAudit } from "./workspaces";

export type ThemeRow = typeof themes.$inferSelect;
export type ThemeValues = Omit<typeof themes.$inferInsert, "workspaceId" | "createdAt" | "updatedAt">;

export async function selectThemeRow(workspaceId: string) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [row] = await tx.select().from(themes).where(eq(themes.workspaceId, workspaceId));
    return row ?? null;
  });
}

/** Writes the theme and records which fields changed. */
export async function upsertThemeRow(workspaceId: string, actorId: string, values: ThemeValues) {
  return withWorkspace({ workspaceId }, async (tx) => {
    const [before] = await tx.select().from(themes).where(eq(themes.workspaceId, workspaceId));
    const [after] = await tx
      .insert(themes)
      .values({ workspaceId, ...values })
      .onConflictDoUpdate({ target: themes.workspaceId, set: values })
      .returning();
    const changed = (Object.keys(values) as (keyof ThemeValues)[]).filter(
      (key) => JSON.stringify(before?.[key] ?? null) !== JSON.stringify(values[key] ?? null),
    );
    if (changed.length) {
      await appendAudit(tx, {
        workspaceId,
        actorId,
        action: "workspace.theme_changed",
        targetType: "workspace",
        targetId: workspaceId,
        // Field names only: values such as custom CSS can be long.
        metadata: { fields: changed },
      });
    }
    return after;
  });
}

export async function selectAssetsByIds(workspaceId: string, ids: string[]) {
  if (!ids.length) return [];
  return withWorkspace({ workspaceId }, (tx) =>
    tx
      .select({ id: assets.id, storageKey: assets.storageKey, width: assets.width, height: assets.height, mimeType: assets.mimeType })
      .from(assets)
      .where(and(eq(assets.workspaceId, workspaceId), inArray(assets.id, ids))),
  );
}
