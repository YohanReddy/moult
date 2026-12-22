import "server-only";
import { z } from "zod";
import { selectAuditPage } from "@/server/db/queries/audit";
import { authorizeAction } from "./workspaces";

export const AUDIT_AREAS = ["update", "member", "workspace", "product", "category", "tag", "collection", "domain", "api_key", "webhook", "github", "subscriber", "email", "content"] as const;

const querySchema = z.object({
  area: z.enum(AUDIT_AREAS).optional().catch(undefined),
  actor: z.uuid().optional().catch(undefined),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  cursor: z.string().max(200).optional().catch(undefined),
});

export type AuditQuery = Partial<Record<keyof z.output<typeof querySchema>, string>>;

const cursorSchema = z.object({ createdAt: z.iso.datetime(), id: z.uuid() });

/** The workspace audit log, newest first. Owners and admins only. */
export async function listAudit(userId: string, workspaceId: string, query: AuditQuery = {}) {
  await authorizeAction(userId, workspaceId, "audit.read");
  const q = querySchema.parse(query);
  let cursor: z.output<typeof cursorSchema> | undefined;
  try {
    const parsed = q.cursor ? cursorSchema.safeParse(JSON.parse(Buffer.from(q.cursor, "base64url").toString("utf8"))) : undefined;
    cursor = parsed?.success ? parsed.data : undefined;
  } catch {
    cursor = undefined;
  }
  const page = await selectAuditPage(workspaceId, { area: q.area, actorId: q.actor, from: q.from, to: q.to, cursor, limit: 50 });
  return { items: page.items, nextCursor: page.nextCursor ? Buffer.from(JSON.stringify(page.nextCursor)).toString("base64url") : null };
}
