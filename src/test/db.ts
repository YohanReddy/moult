import { sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import { subscriptions, users } from "@/server/db/schema";
import { createWorkspace } from "@/server/services/workspaces";

export async function resetDatabase() {
  await db.execute(sql`truncate table users, workspaces, verifications, github_events, billing_events restart identity cascade`);
}

export async function createUser(name: string, emailVerified = true) {
  const email = `${name.toLowerCase().replace(/\s+/g, ".")}-${crypto.randomUUID().slice(0, 8)}@example.test`;
  const [user] = await db.insert(users).values({ name, email, emailVerified }).returning();
  return user;
}

/**
 * On Pro unless asked otherwise, so tests of a feature are not also tests of its plan limit. Only
 * tests may write a subscription directly; the app does so only from the billing webhook.
 */
export async function createWorkspaceFor(userId: string, name: string, plan: "free" | "pro" = "pro") {
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${crypto.randomUUID().slice(0, 6)}`;
  const workspace = await createWorkspace(userId, { name, productName: `${name} App`, slug, colorMode: "light" });
  if (plan === "pro") {
    const end = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await db.insert(subscriptions).values({
      workspaceId: workspace.id,
      dodoSubscriptionId: `sub_test_${workspace.id}`,
      dodoCustomerId: `cus_test_${workspace.id}`,
      plan: "pro",
      status: "active",
      currentPeriodEnd: end,
      accessUntil: end,
      lastEventAt: new Date(),
    });
  }
  return workspace;
}
