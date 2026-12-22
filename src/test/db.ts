import { sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { createWorkspace } from "@/server/services/workspaces";

export async function resetDatabase() {
  await db.execute(sql`truncate table users, workspaces, verifications, github_events restart identity cascade`);
}

export async function createUser(name: string, emailVerified = true) {
  const email = `${name.toLowerCase().replace(/\s+/g, ".")}-${crypto.randomUUID().slice(0, 8)}@example.test`;
  const [user] = await db.insert(users).values({ name, email, emailVerified }).returning();
  return user;
}

export async function createWorkspaceFor(userId: string, name: string) {
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${crypto.randomUUID().slice(0, 6)}`;
  return createWorkspace(userId, { name, productName: `${name} App`, slug, colorMode: "light" });
}
