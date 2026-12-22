import "server-only";
import { and, desc, eq, like, sql, type SQL } from "drizzle-orm";
import { apiKeys, auditLogs, users } from "../schema";
import { withWorkspace } from "../tenant";

export type AuditFilters = {
  area?: string; // the action prefix: "update", "member", "product", ...
  actorId?: string;
  from?: string;
  to?: string;
  cursor?: { createdAt: string; id: string };
  limit: number;
};

export async function selectAuditPage(workspaceId: string, filters: AuditFilters) {
  const where: SQL[] = [eq(auditLogs.workspaceId, workspaceId)];
  if (filters.area) where.push(like(auditLogs.action, `${filters.area}.%`));
  if (filters.actorId) where.push(eq(auditLogs.actorId, filters.actorId));
  if (filters.from) where.push(sql`${auditLogs.createdAt} >= ${filters.from}::date`);
  if (filters.to) where.push(sql`${auditLogs.createdAt} < (${filters.to}::date + 1)`);
  if (filters.cursor) {
    where.push(sql`(${auditLogs.createdAt}, ${auditLogs.id}) < (${filters.cursor.createdAt}::timestamptz, ${filters.cursor.id}::uuid)`);
  }
  const rows = await withWorkspace({ workspaceId }, (tx) =>
    tx
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        targetType: auditLogs.targetType,
        targetId: auditLogs.targetId,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
        actorName: users.name,
        actorEmail: users.email,
        apiKeyName: apiKeys.name,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorId))
      .leftJoin(apiKeys, eq(apiKeys.id, auditLogs.apiKeyId))
      .where(and(...where))
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(filters.limit + 1),
  );
  const items = rows.slice(0, filters.limit);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > filters.limit && last ? { createdAt: last.createdAt.toISOString(), id: last.id } : null };
}
