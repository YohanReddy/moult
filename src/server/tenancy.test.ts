import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { createUser, createWorkspaceFor, resetDatabase } from "@/test/db";
import { db } from "./db/client";
import { selectAllPublished, selectPublishedUpdate } from "./db/queries/site";
import { auditLogs, updates, workspaceMembers } from "./db/schema";
import { withWorkspace } from "./db/tenant";
import { AppError } from "./errors";
import { routeSiteRequest } from "./services/site-routing";
import {
  createDraft,
  getUpdate,
  listRevisions,
  listUpdates,
  restoreRevision,
  saveDraft,
  transitionUpdate,
  trashUpdate,
} from "./services/updates";
import { listProducts } from "./services/taxonomy";
import {
  acceptInvitation,
  changeMemberRole,
  getMembers,
  inviteMember,
  removeMember,
  updateWorkspaceSettings,
} from "./services/workspaces";

type User = Awaited<ReturnType<typeof createUser>>;
type Workspace = Awaited<ReturnType<typeof createWorkspaceFor>>;

let alice: User;
let bob: User;
let wsA: Workspace;
let wsB: Workspace;
let draftA: string;
let draftB: string;
let publishedB: string;
let productA: string;
let productB: string;

async function expectCode(promise: Promise<unknown>, code: AppError["code"]) {
  await expect(promise).rejects.toSatisfy((error: unknown) => error instanceof AppError && error.code === code);
}

const draft = (title: string, productId = productB) => ({
  title,
  slug: title.toLowerCase().replace(/\s+/g, "-"),
  summary: "",
  contentMdx: `Body of ${title}.`,
  productId,
  categoryId: null,
  authorId: null,
  version: null,
  releaseDate: null,
  tags: [],
});

const settings = (name: string, slug: string) => ({ name, slug, timezone: "UTC", requireReview: false });

beforeAll(async () => {
  await resetDatabase();
  alice = await createUser("Alice");
  bob = await createUser("Bob");
  wsA = await createWorkspaceFor(alice.id, "Alpha");
  wsB = await createWorkspaceFor(bob.id, "Beta");
  draftA = (await createDraft(alice.id, wsA.id, { title: "Alpha draft" })).id;
  draftB = (await createDraft(bob.id, wsB.id, { title: "Beta draft" })).id;
  publishedB = (await createDraft(bob.id, wsB.id)).id;
  [{ id: productA }] = await listProducts(alice.id, wsA.id);
  [{ id: productB }] = await listProducts(bob.id, wsB.id);
  await saveDraft(bob.id, wsB.id, publishedB, draft("Beta launch"));
  await transitionUpdate(bob.id, wsB.id, publishedB, { transition: "publish" });
});

describe("cross-tenant isolation through services", () => {
  it("lists only the caller's workspace", async () => {
    const { items } = await listUpdates(alice.id, wsA.id);
    expect(items.map((row) => row.id)).toEqual([draftA]);
  });

  it("refuses every operation on another workspace", async () => {
    await expectCode(listUpdates(alice.id, wsB.id), "not_found");
    await expectCode(getUpdate(alice.id, wsB.id, draftB), "not_found");
    await expectCode(createDraft(alice.id, wsB.id), "not_found");
    await expectCode(saveDraft(alice.id, wsB.id, draftB, draft("Hijack")), "not_found");
    await expectCode(transitionUpdate(alice.id, wsB.id, draftB, { transition: "publish" }), "not_found");
    await expectCode(transitionUpdate(alice.id, wsB.id, publishedB, { transition: "unpublish" }), "not_found");
    await expectCode(trashUpdate(alice.id, wsB.id, draftB), "not_found");
    await expectCode(listRevisions(alice.id, wsB.id, publishedB), "not_found");
    await expectCode(getMembers(alice.id, wsB.id), "not_found");
    await expectCode(inviteMember(alice.id, wsB.id, { email: "x@example.test", role: "editor" }), "not_found");
    await expectCode(updateWorkspaceSettings(alice.id, wsB.id, settings("Owned", "owned-by-alice")), "not_found");
    await expectCode(changeMemberRole(alice.id, wsB.id, bob.id, "viewer"), "not_found");
    await expectCode(removeMember(alice.id, wsB.id, bob.id), "not_found");
  });

  it("cannot reach another workspace's update through its own workspace", async () => {
    expect(await getUpdate(alice.id, wsA.id, draftB)).toBeNull();
    await expectCode(saveDraft(alice.id, wsA.id, draftB, draft("Hijack", productA)), "not_found");
    // Pointing one's own update at another workspace's product is refused too.
    await expectCode(saveDraft(alice.id, wsA.id, draftA, draft("Hijack", productB)), "invalid");
    await expectCode(transitionUpdate(alice.id, wsA.id, draftB, { transition: "publish" }), "not_found");
    await expectCode(trashUpdate(alice.id, wsA.id, draftB), "not_found");
    const [revision] = await listRevisions(bob.id, wsB.id, publishedB);
    await expectCode(restoreRevision(alice.id, wsA.id, draftA, revision.id), "not_found");
    const untouched = await getUpdate(bob.id, wsB.id, draftB);
    expect(untouched?.title).toBe("Beta draft");
  });
});

describe("row level security backstop", () => {
  it("the application role cannot bypass RLS", async () => {
    const [role] = await db.execute<{ rolsuper: boolean; rolbypassrls: boolean }>(
      sql`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
    );
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it("returns no tenant rows without a workspace context", async () => {
    const rows = await db.select({ id: updates.id }).from(updates);
    expect(rows).toEqual([]);
  });

  it("hides other workspaces' rows even when a query forgets its filter", async () => {
    const rows = await withWorkspace({ workspaceId: wsA.id }, (tx) => tx.select({ id: updates.id }).from(updates));
    expect(rows.map((row) => row.id)).toEqual([draftA]);
  });

  it("rejects writes that target another workspace", async () => {
    await expect(
      withWorkspace({ workspaceId: wsA.id }, (tx) =>
        tx.update(updates).set({ title: "pwned" }).where(eq(updates.id, draftB)).returning({ id: updates.id }),
      ),
    ).resolves.toEqual([]);
    await expect(
      withWorkspace({ workspaceId: wsA.id }, async (tx) => {
        const [product] = await tx.execute<{ id: string }>(sql`select id from products limit 1`);
        await tx.insert(updates).values({ workspaceId: wsB.id, productId: product.id, title: "x", slug: "x" });
      }),
    ).rejects.toSatisfy((error: unknown) => /row-level security/.test(String((error as { cause?: Error }).cause?.message)));
  });

  it("keeps the audit log append-only", async () => {
    const before = await withWorkspace({ workspaceId: wsA.id }, (tx) => tx.select({ id: auditLogs.id }).from(auditLogs));
    expect(before.length).toBeGreaterThan(0);
    await withWorkspace({ workspaceId: wsA.id }, (tx) => tx.delete(auditLogs).where(eq(auditLogs.workspaceId, wsA.id)));
    await withWorkspace({ workspaceId: wsA.id }, (tx) => tx.update(auditLogs).set({ action: "tampered" }).where(eq(auditLogs.workspaceId, wsA.id)));
    const after = await withWorkspace({ workspaceId: wsA.id }, (tx) => tx.select({ id: auditLogs.id, action: auditLogs.action }).from(auditLogs));
    expect(after.length).toBe(before.length);
    expect(after.some((row) => row.action === "tampered")).toBe(false);
  });
});

describe("public reads never leak drafts", () => {
  it("excludes drafts from the feed and from direct lookup", async () => {
    const feed = await selectAllPublished(wsB.id, { limit: 500 });
    expect(feed.map((row) => row.title)).toEqual(["Beta launch"]);
    const draftRow = await getUpdate(bob.id, wsB.id, draftB);
    expect(await selectPublishedUpdate(wsB.id, draftRow!.slug)).toBeNull();
  });

  it("serves the published revision, not later edits to the working copy", async () => {
    await saveDraft(bob.id, wsB.id, publishedB, { ...draft("Beta launch"), contentMdx: "Unreviewed edit." });
    const live = await selectPublishedUpdate(wsB.id, "beta-launch");
    expect(live?.contentMdx).toBe("Body of Beta launch.\n");
    const working = await getUpdate(bob.id, wsB.id, publishedB);
    expect(working?.hasUnpublishedChanges).toBe(true);
  });

  it("removes unpublished updates from the site", async () => {
    await transitionUpdate(bob.id, wsB.id, publishedB, { transition: "unpublish" });
    expect(await selectAllPublished(wsB.id, { limit: 500 })).toEqual([]);
    expect(await route(wsB.slug, "/beta-launch")).toEqual({ kind: "not_found", site: "Beta" });
    await transitionUpdate(bob.id, wsB.id, publishedB, { transition: "publish" });
    expect((await selectAllPublished(wsB.id, { limit: 500 })).length).toBe(1);
  });

  it("answers 404 in the proxy for drafts, other tenants' updates and unknown sites", async () => {
    const draftRow = await getUpdate(bob.id, wsB.id, draftB);
    expect(await route(wsB.slug, "/")).toEqual({ kind: "rewrite" });
    expect(await route(wsB.slug, "/beta-launch")).toEqual({ kind: "rewrite" });
    expect(await route(wsB.slug, `/${draftRow!.slug}`)).toEqual({ kind: "not_found", site: "Beta" });
    expect(await route(wsA.slug, "/beta-launch")).toEqual({ kind: "not_found", site: "Alpha" });
    expect(await route(wsB.slug, "/beta-launch/extra")).toEqual({ kind: "not_found", site: "Beta" });
    expect(await route("nobody-here", "/")).toEqual({ kind: "not_found", site: null });
  });
});

async function route(slug: string, pathname: string) {
  const result = await routeSiteRequest({ tenantKey: slug, host: `${slug}.localhost:3000`, pathname, search: "" });
  return result.kind === "not_found" ? { kind: result.kind, site: result.site?.name ?? null } : { kind: result.kind };
}

describe("roles are enforced in services", () => {
  let carol: User;
  let dave: User;

  beforeAll(async () => {
    carol = await createUser("Carol");
    dave = await createUser("Dave");
    await db.insert(workspaceMembers).values([
      { workspaceId: wsA.id, userId: carol.id, role: "viewer" },
      { workspaceId: wsA.id, userId: dave.id, role: "editor" },
    ]);
  });

  it("viewers read but do not write", async () => {
    expect((await listUpdates(carol.id, wsA.id)).items).toHaveLength(1);
    await expectCode(createDraft(carol.id, wsA.id), "forbidden");
    await expectCode(saveDraft(carol.id, wsA.id, draftA, draft("No")), "forbidden");
    await expectCode(transitionUpdate(carol.id, wsA.id, draftA, { transition: "publish" }), "forbidden");
  });

  it("editors write but do not manage members or settings", async () => {
    await expect(createDraft(dave.id, wsA.id)).resolves.toHaveProperty("id");
    await expectCode(inviteMember(dave.id, wsA.id, { email: "y@example.test", role: "viewer" }), "forbidden");
    await expectCode(changeMemberRole(dave.id, wsA.id, carol.id, "editor"), "forbidden");
    await expectCode(updateWorkspaceSettings(dave.id, wsA.id, settings("Renamed", "renamed-alpha")), "forbidden");
  });

  it("only the owner transfers ownership, and nobody edits their own role", async () => {
    await changeMemberRole(alice.id, wsA.id, dave.id, "admin");
    await expectCode(changeMemberRole(dave.id, wsA.id, carol.id, "owner"), "forbidden");
    await expectCode(changeMemberRole(dave.id, wsA.id, alice.id, "viewer"), "forbidden");
    await expectCode(changeMemberRole(alice.id, wsA.id, alice.id, "viewer"), "forbidden");
    await changeMemberRole(alice.id, wsA.id, dave.id, "owner");
    const roles = await db
      .select({ userId: workspaceMembers.userId, role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, wsA.id)));
    expect(roles.find((row) => row.userId === dave.id)?.role).toBe("owner");
    expect(roles.find((row) => row.userId === alice.id)?.role).toBe("admin");
  });
});

describe("invitations", () => {
  it("can only be accepted by the invited, verified address", async () => {
    const erin = await createUser("Erin");
    await inviteMember(bob.id, wsB.id, { email: erin.email, role: "editor" });
    const { readdir, readFile } = await import("node:fs/promises");
    const { OUTBOX_DIR } = await import("./email");
    const files = (await readdir(OUTBOX_DIR)).sort();
    const email = JSON.parse(await readFile(`${OUTBOX_DIR}/${files.at(-1)}`, "utf8")) as { to: string; text: string };
    expect(email.to).toBe(erin.email);
    const token = /\/invite\/([\w-]+)/.exec(email.text)?.[1] ?? "";

    await expectCode(acceptInvitation({ ...alice, emailVerified: true }, token), "forbidden");
    await expectCode(acceptInvitation({ ...erin, emailVerified: false }, token), "forbidden");
    await expect(acceptInvitation(erin, token)).resolves.toBe(wsB.slug);
    await expectCode(acceptInvitation(erin, token), "invalid");
    await expect(listUpdates(erin.id, wsB.id)).resolves.toBeDefined();
  });
});
