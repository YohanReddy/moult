import "server-only";
import { and, eq } from "drizzle-orm";
import { assets } from "../schema";
import { withWorkspace } from "../tenant";

type Ctx = { workspaceId: string };

export type AssetValues = { storageKey: string; sha256: string; mimeType: string; byteSize: number; width: number; height: number };

/** Inserts the asset, or returns the existing one when the workspace already has the same bytes. */
export async function upsertAsset(ctx: Ctx, uploadedById: string, values: AssetValues) {
  return withWorkspace(ctx, async (tx) => {
    await tx.insert(assets).values({ workspaceId: ctx.workspaceId, uploadedById, ...values }).onConflictDoNothing();
    const [row] = await tx
      .select({ id: assets.id, storageKey: assets.storageKey, width: assets.width, height: assets.height })
      .from(assets)
      .where(and(eq(assets.workspaceId, ctx.workspaceId), eq(assets.sha256, values.sha256)));
    return row;
  });
}

export async function selectAsset(ctx: Ctx, id: string) {
  return withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .select({ id: assets.id, storageKey: assets.storageKey })
      .from(assets)
      .where(and(eq(assets.workspaceId, ctx.workspaceId), eq(assets.id, id)));
    return row ?? null;
  });
}
