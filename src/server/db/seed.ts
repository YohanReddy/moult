/**
 * Development seed: one demo workspace with realistic changelog content.
 * Creates real rows through the same services the app uses. Never creates analytics,
 * subscriber data or billing state (CLAUDE.md, Seed).
 *
 *   pnpm db:seed
 *
 * Sign in afterwards as demo@moult.test with the password below (local only).
 */
import { hashPassword } from "better-auth/crypto";
import { and, eq, sql } from "drizzle-orm";
import { env } from "@/lib/env";
import { createDraft, publishUpdate, saveDraft } from "@/server/services/updates";
import { createWorkspace } from "@/server/services/workspaces";
import { db } from "./client";
import { accounts, updates, users, workspaces } from "./schema";

const DEMO_EMAIL = "demo@moult.test";
const DEMO_PASSWORD = "moult-demo-password";
const DEMO_SLUG = "halyard";

const posts: { title: string; slug: string; summary: string; daysAgo: number | null; mdx: string }[] = [
  {
    title: "Build cache for monorepos",
    slug: "monorepo-build-cache",
    summary: "Builds reuse work across packages, so a one-line change no longer rebuilds everything.",
    daysAgo: 21,
    mdx: `Halyard now keeps a content-addressed cache for every package in a monorepo. When a deploy starts, only packages whose inputs changed are rebuilt.

On our own repository, median build time dropped from 6 minutes 40 seconds to 1 minute 55 seconds.

## What counts as an input

- Source files in the package
- Its lockfile entries
- Environment variables listed in \`halyard.toml\`

<Callout type="info">
  The cache is scoped to your team. Nothing is shared between organizations.
</Callout>
`,
  },
  {
    title: "Faster log search",
    slug: "faster-log-search",
    summary: "Searching runtime logs across a week now returns in under a second.",
    daysAgo: 12,
    mdx: `We rebuilt the log index around time-partitioned segments. Searches over seven days of logs that used to take 8 to 12 seconds now return in under one.

Filters by status code, path and deployment combine without slowing down.

## Try it

\`\`\`bash
halyard logs --env production --since 7d --status 500
\`\`\`
`,
  },
  {
    title: "Deploy windows for production",
    slug: "deploy-windows",
    summary: "Block production deploys outside the hours your team agrees on.",
    daysAgo: 3,
    mdx: `Teams with change freezes told us they were guarding production with calendar reminders. Deploy windows make the rule part of the platform.

Set the days and hours when production deploys may run. Outside a window, Halyard queues the deploy and starts it when the window opens.

## How it works

1. Open **Settings → Environments → Production**.
2. Add one or more windows.
3. Choose who may override a closed window.

<Callout type="warning">
  Preview environments are never restricted. If you relied on a freeze for previews, use branch protection instead.
</Callout>

Read the [environment settings guide](https://example.com/docs/environments) for the full reference.
`,
  },
  {
    title: "Fixed: duplicate webhook deliveries",
    slug: "duplicate-webhook-fix",
    summary: "Some deploy webhooks were sent twice when a build was retried.",
    daysAgo: 1,
    mdx: `When a build failed and was retried automatically, the \`deploy.succeeded\` webhook could be sent twice. Every delivery now carries an idempotency key, and retries reuse it.

No action is needed. If you deduplicated deliveries yourself, that code keeps working.
`,
  },
  {
    title: "Usage alerts by email",
    slug: "usage-alerts",
    summary: "Get an email when a project crosses a threshold you set.",
    daysAgo: null,
    mdx: `Set a build-minute or bandwidth threshold per project, and Halyard emails the project owners when usage crosses it.

## Still to decide

- Default thresholds for new projects
- Whether alerts go to Slack too
`,
  },
];

function assertSafeTarget() {
  if (env.NODE_ENV !== "development") {
    throw new Error(`db:seed runs only with NODE_ENV=development (got ${env.NODE_ENV}).`);
  }
  const host = new URL(env.DATABASE_URL).hostname;
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error(`db:seed refuses to write to a non-local database (${host}).`);
  }
}

async function main() {
  assertSafeTarget();

  const [existing] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.slug, DEMO_SLUG));
  if (existing) {
    console.log(`The "${DEMO_SLUG}" workspace already exists. Nothing to do.`);
    return;
  }

  let [user] = await db.select().from(users).where(eq(users.email, DEMO_EMAIL));
  if (!user) {
    [user] = await db.insert(users).values({ name: "Mara Okafor", email: DEMO_EMAIL, emailVerified: true }).returning();
    await db.insert(accounts).values({
      userId: user.id,
      accountId: user.id,
      providerId: "credential",
      password: await hashPassword(DEMO_PASSWORD),
    });
  }

  const workspace = await createWorkspace(user.id, { name: "Halyard", productName: "Halyard Platform", slug: DEMO_SLUG, colorMode: "light" });

  for (const post of posts) {
    const { id } = await createDraft(user.id, workspace.id);
    const saved = await saveDraft(user.id, workspace.id, id, { title: post.title, slug: post.slug, summary: post.summary, contentMdx: post.mdx });
    if ("issues" in saved) throw new Error(`Seed content for "${post.title}" is invalid: ${saved.issues[0].message}`);
    if (post.daysAgo === null) continue;
    await publishUpdate(user.id, workspace.id, id);
    // Spread publish dates so the feed reads like a real history.
    await db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.workspace_id', ${workspace.id}, true)`);
      await tx
        .update(updates)
        .set({ publishedAt: sql`now() - make_interval(days => ${post.daysAgo})` })
        .where(and(eq(updates.workspaceId, workspace.id), eq(updates.id, id)));
    });
  }

  console.log(`Seeded "${workspace.name}". Sign in as ${DEMO_EMAIL}. If the dev server was already running, hard-refresh the site once to skip its cached data. The site is at ${env.SITES_DOMAIN.includes("localhost") ? "http" : "https"}://${DEMO_SLUG}.${env.SITES_DOMAIN}`);
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
