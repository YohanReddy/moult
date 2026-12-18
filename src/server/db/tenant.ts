import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Transaction } from "./client";

export type WorkspaceContext = { workspaceId: string };

const workspaceId = z.uuid();

/**
 * The only way to touch tenant tables. Opens a transaction, sets the transaction-local
 * `app.workspace_id` that row level security policies read, and runs `fn` inside it.
 * Queries in `fn` must still filter by workspace_id explicitly: RLS is the backstop, not the filter.
 */
export async function withWorkspace<T>(ctx: WorkspaceContext, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  const id = workspaceId.parse(ctx.workspaceId);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.workspace_id', ${id}, true)`);
    return fn(tx);
  });
}
