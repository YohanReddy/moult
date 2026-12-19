import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createWorkspaceFor, resetDatabase } from "@/test/db";
import { db } from "./db/client";
import { publishedUpdateExists, selectAllPublished, selectPublishedUpdate } from "./db/queries/site";
import { workspaceMembers, workspaces } from "./db/schema";
import { AppError } from "./errors";
import { sentInTests } from "./jobs/dispatch";
import { publishDueUpdates, publishScheduled, purgeTrash } from "./services/scheduler";
import { createProduct, deleteProduct, listCategories, listProducts, listTags } from "./services/taxonomy";
import { bulkUpdate, createDraft, getUpdate, saveDraft, transitionUpdate, trashUpdate } from "./services/updates";

type User = Awaited<ReturnType<typeof createUser>>;
type Workspace = Awaited<ReturnType<typeof createWorkspaceFor>>;

async function expectCode(promise: Promise<unknown>, code: AppError["code"]) {
  await expect(promise).rejects.toSatisfy((error: unknown) => error instanceof AppError && error.code === code);
}

const MINUTE = 60_000;

let owner: User;
let admin: User;
let editor: User;
let viewer: User;
let outsider: User;
let ws: Workspace;
let other: Workspace;
let productId: string;

async function setReview(on: boolean) {
  await db.update(workspaces).set({ requireReview: on }).where(eq(workspaces.id, ws.id));
}

/** A draft with a real title and body, ready to publish. */
async function readyDraft(by: User, title: string, product = productId, workspace = ws) {
  const { id } = await createDraft(by.id, workspace.id, { title });
  const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${crypto.randomUUID().slice(0, 6)}`;
  const saved = await saveDraft(by.id, workspace.id, id, {
    title,
    slug,
    summary: "",
    contentMdx: `What changed in ${title}.`,
    productId: product,
    categoryId: null,
    authorId: null,
    version: null,
    releaseDate: null,
    tags: [],
  });
  if ("issues" in saved) throw new Error(`Draft did not save: ${saved.issues[0].message}`);
  return { id, slug };
}

beforeAll(async () => {
  await resetDatabase();
  owner = await createUser("Owner");
  admin = await createUser("Admin");
  editor = await createUser("Editor");
  viewer = await createUser("Viewer");
  outsider = await createUser("Outsider");
  ws = await createWorkspaceFor(owner.id, "Harbor");
  other = await createWorkspaceFor(outsider.id, "Other");
  await db.insert(workspaceMembers).values([
    { workspaceId: ws.id, userId: admin.id, role: "admin" },
    { workspaceId: ws.id, userId: editor.id, role: "editor" },
    { workspaceId: ws.id, userId: viewer.id, role: "viewer" },
  ]);
  [{ id: productId }] = await listProducts(owner.id, ws.id);
});

describe("role matrix", () => {
  beforeEach(() => setReview(false));

  it("without review, editors publish, unpublish and trash live updates", async () => {
    const { id } = await readyDraft(editor, "Editor ships");
    await transitionUpdate(editor.id, ws.id, id, { transition: "publish" });
    await transitionUpdate(editor.id, ws.id, id, { transition: "unpublish" });
    await transitionUpdate(editor.id, ws.id, id, { transition: "publish" });
    await trashUpdate(editor.id, ws.id, id);
  });

  it("viewers change nothing", async () => {
    const { id } = await readyDraft(editor, "Viewer blocked");
    await expectCode(createDraft(viewer.id, ws.id), "forbidden");
    await expectCode(transitionUpdate(viewer.id, ws.id, id, { transition: "publish" }), "forbidden");
    await expectCode(transitionUpdate(viewer.id, ws.id, id, { transition: "submit" }), "forbidden");
    await expectCode(trashUpdate(viewer.id, ws.id, id), "forbidden");
  });

  it("editors never request changes, even without review", async () => {
    const { id } = await readyDraft(editor, "Peer review");
    await transitionUpdate(editor.id, ws.id, id, { transition: "submit" });
    await expectCode(transitionUpdate(editor.id, ws.id, id, { transition: "request_changes", note: "Tighten it" }), "forbidden");
  });

  it("with review, editors submit and withdraw but cannot publish, schedule or touch live updates", async () => {
    await setReview(true);
    const now = new Date();
    const { id } = await readyDraft(editor, "Needs review");
    await expectCode(transitionUpdate(editor.id, ws.id, id, { transition: "publish" }), "forbidden");
    await expectCode(
      transitionUpdate(editor.id, ws.id, id, { transition: "schedule", scheduledFor: new Date(now.getTime() + 60 * MINUTE).toISOString() }, now),
      "forbidden",
    );
    await transitionUpdate(editor.id, ws.id, id, { transition: "submit" });
    await transitionUpdate(editor.id, ws.id, id, { transition: "withdraw" });
    await transitionUpdate(editor.id, ws.id, id, { transition: "submit" });

    // An admin approves it; from then on the editor cannot unpublish, archive or trash it.
    await transitionUpdate(admin.id, ws.id, id, { transition: "publish" });
    await expectCode(transitionUpdate(editor.id, ws.id, id, { transition: "unpublish" }), "forbidden");
    await expectCode(transitionUpdate(editor.id, ws.id, id, { transition: "archive" }), "forbidden");
    await expectCode(trashUpdate(editor.id, ws.id, id), "forbidden");
    // Drafts stay the editor's to archive and trash.
    const loose = await readyDraft(editor, "Loose draft");
    await trashUpdate(editor.id, ws.id, loose.id);
  });

  it("with review, a change request needs a note and sends the update back to draft", async () => {
    await setReview(true);
    const { id } = await readyDraft(editor, "Round trip");
    await transitionUpdate(editor.id, ws.id, id, { transition: "submit" });
    await expectCode(transitionUpdate(admin.id, ws.id, id, { transition: "request_changes" }), "invalid");
    const row = await transitionUpdate(admin.id, ws.id, id, { transition: "request_changes", note: "Add the migration steps." });
    expect(row.status).toBe("draft");
    const update = await getUpdate(editor.id, ws.id, id);
    expect(update?.reviewNote).toBe("Add the migration steps.");
  });

  it("refuses transitions the workflow does not allow", async () => {
    const { id } = await readyDraft(owner, "Out of order");
    await expectCode(transitionUpdate(owner.id, ws.id, id, { transition: "unpublish" }), "invalid");
    await expectCode(transitionUpdate(owner.id, ws.id, id, { transition: "withdraw" }), "invalid");
    const empty = await createDraft(owner.id, ws.id);
    await expectCode(transitionUpdate(owner.id, ws.id, empty.id, { transition: "publish" }), "invalid");
  });
});

describe("bulk actions", () => {
  beforeAll(() => setReview(false));

  it("applies to 100 updates, reports per-item failures, and never reaches another workspace", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 97; i += 1) ids.push((await createDraft(owner.id, ws.id, { title: `Bulk ${i}` })).id);
    const scheduled = await readyDraft(owner, "Bulk scheduled");
    const now = new Date();
    await transitionUpdate(owner.id, ws.id, scheduled.id, { transition: "schedule", scheduledFor: new Date(now.getTime() + 60 * MINUTE).toISOString() }, now);
    const trashed = (await createDraft(owner.id, ws.id, { title: "Bulk trashed" })).id;
    await trashUpdate(owner.id, ws.id, trashed);
    const foreign = (await createDraft(outsider.id, other.id, { title: "Not yours" })).id;

    const { results } = await bulkUpdate(owner.id, ws.id, { ids: [...ids, scheduled.id, trashed, foreign], op: { type: "archive" } });
    expect(results).toHaveLength(100);
    expect(results.filter((result) => result.ok)).toHaveLength(97);
    const failed = Object.fromEntries(results.filter((result) => !result.ok).map((result) => [result.id, result]));
    expect(Object.keys(failed).sort()).toEqual([scheduled.id, trashed, foreign].sort());

    expect((await getUpdate(owner.id, ws.id, ids[0]))?.status).toBe("archived");
    expect((await getUpdate(owner.id, ws.id, scheduled.id))?.status).toBe("scheduled");
    expect((await getUpdate(outsider.id, other.id, foreign))?.status).toBe("draft");
  });

  it("refuses targets from another workspace before touching anything", async () => {
    const { id } = await readyDraft(owner, "Bulk target");
    const [{ id: foreignProduct }] = await listProducts(outsider.id, other.id);
    await expectCode(bulkUpdate(owner.id, ws.id, { ids: [id], op: { type: "set_product", productId: foreignProduct } }), "invalid");
    expect((await getUpdate(owner.id, ws.id, id))?.productId).toBe(productId);
  });

  it("reports a viewer's refusal per item instead of failing silently", async () => {
    const { id } = await readyDraft(owner, "Bulk viewer");
    const { results } = await bulkUpdate(viewer.id, ws.id, { ids: [id], op: { type: "trash" } });
    expect(results).toEqual([{ id, ok: false, error: expect.any(String) }]);
    expect((await getUpdate(owner.id, ws.id, id))?.deletedAt).toBeNull();
  });

  it("caps a request at 200 ids", async () => {
    const ids = Array.from({ length: 201 }, () => crypto.randomUUID());
    await expectCode(bulkUpdate(owner.id, ws.id, { ids, op: { type: "archive" } }), "invalid");
  });
});

describe("products", () => {
  it("cannot delete a product that still has updates, or the default product", async () => {
    const product = await createProduct(owner.id, ws.id, { name: "Gateway", slug: "gateway", description: "", accentColor: null, visibility: "public", logoAssetId: null });
    await readyDraft(owner, "On gateway", product.id);
    await expectCode(deleteProduct(owner.id, ws.id, product.id), "conflict");
    await expectCode(deleteProduct(owner.id, ws.id, productId), "invalid");
    await expectCode(
      createProduct(owner.id, ws.id, { name: "Gateway again", slug: "gateway", description: "", accentColor: null, visibility: "public", logoAssetId: null }),
      "conflict",
    );
    await expectCode(deleteProduct(editor.id, ws.id, product.id), "forbidden");
  });

  it("deletes an empty product", async () => {
    const product = await createProduct(owner.id, ws.id, { name: "Spare", slug: "spare", description: "", accentColor: null, visibility: "public", logoAssetId: null });
    await deleteProduct(owner.id, ws.id, product.id);
    expect((await listProducts(owner.id, ws.id)).some((row) => row.id === product.id)).toBe(false);
  });
});

describe("taxonomy counts", () => {
  it("counts each product's, category's and tag's own updates", async () => {
    const [features, fixes] = await listCategories(owner.id, ws.id);
    const product = await createProduct(owner.id, ws.id, { name: "Counted", slug: "counted", description: "", accentColor: null, visibility: "public", logoAssetId: null });
    const { id, slug } = await readyDraft(owner, "Counted update", product.id);
    await saveDraft(owner.id, ws.id, id, {
      title: "Counted update",
      slug,
      summary: "",
      contentMdx: "Counted.",
      productId: product.id,
      categoryId: fixes.id,
      authorId: null,
      version: null,
      releaseDate: null,
      tags: ["Counted tag"],
    });
    const products = await listProducts(owner.id, ws.id);
    expect(products.find((row) => row.id === product.id)?.updateCount).toBe(1);
    const categories = await listCategories(owner.id, ws.id);
    expect(categories.find((row) => row.id === fixes.id)?.updateCount).toBe(1);
    expect(categories.find((row) => row.id === features.id)?.updateCount).toBe(0);
    const tags = await listTags(owner.id, ws.id);
    expect(tags.find((row) => row.name === "Counted tag")?.updateCount).toBe(1);
  });
});

describe("scheduler", () => {
  beforeAll(() => setReview(false));

  it("publishes once at the scheduled time and ignores a stale job after a reschedule", async () => {
    const now = new Date();
    const first = new Date(now.getTime() + 30 * MINUTE);
    const second = new Date(now.getTime() + 90 * MINUTE);
    const { id, slug } = await readyDraft(owner, "Timed launch");

    sentInTests.length = 0;
    await transitionUpdate(owner.id, ws.id, id, { transition: "schedule", scheduledFor: first.toISOString() }, now);
    expect(sentInTests).toEqual([{ name: "update/scheduled", data: { workspaceId: ws.id, updateId: id, scheduledFor: first.toISOString() } }]);
    const staleJob = { workspaceId: ws.id, updateId: id, scheduledFor: first.toISOString() };

    expect(await publishScheduled(staleJob, now)).toBe("not_due");

    await transitionUpdate(owner.id, ws.id, id, { transition: "unschedule" }, now);
    await transitionUpdate(owner.id, ws.id, id, { transition: "schedule", scheduledFor: second.toISOString() }, now);
    expect(await publishScheduled(staleJob, first)).toBe("rescheduled");
    expect(await publishedUpdateExists(ws.id, slug)).toBe(false);

    const job = { workspaceId: ws.id, updateId: id, scheduledFor: second.toISOString() };
    expect(await publishScheduled(job, second)).toBe("published");
    expect(await publishScheduled(job, second)).toBe("not_scheduled");
    expect(await publishedUpdateExists(ws.id, slug)).toBe(true);
  });

  it("the sweep publishes overdue updates and leaves future ones", async () => {
    const now = new Date();
    const due = await readyDraft(owner, "Sweep due");
    const later = await readyDraft(owner, "Sweep later");
    await transitionUpdate(owner.id, ws.id, due.id, { transition: "schedule", scheduledFor: new Date(now.getTime() + 10 * MINUTE).toISOString() }, now);
    await transitionUpdate(owner.id, ws.id, later.id, { transition: "schedule", scheduledFor: new Date(now.getTime() + 600 * MINUTE).toISOString() }, now);

    const changed = await publishDueUpdates(new Date(now.getTime() + 20 * MINUTE));
    expect(changed).toContain(ws.id);
    expect((await getUpdate(owner.id, ws.id, due.id))?.status).toBe("published");
    expect((await getUpdate(owner.id, ws.id, later.id))?.status).toBe("scheduled");
    // Running it again changes nothing.
    expect(await publishDueUpdates(new Date(now.getTime() + 20 * MINUTE))).not.toContain(ws.id);
  });

  it("refuses times in the past or more than a year ahead", async () => {
    const now = new Date();
    const { id } = await readyDraft(owner, "Bad time");
    await expectCode(transitionUpdate(owner.id, ws.id, id, { transition: "schedule", scheduledFor: new Date(now.getTime() - MINUTE).toISOString() }, now), "invalid");
    await expectCode(
      transitionUpdate(owner.id, ws.id, id, { transition: "schedule", scheduledFor: new Date(now.getTime() + 400 * 24 * 60 * MINUTE).toISOString() }, now),
      "invalid",
    );
  });

  it("purges trash only after the retention period", async () => {
    const { id } = await readyDraft(owner, "Old trash");
    await trashUpdate(owner.id, ws.id, id);
    await purgeTrash(new Date());
    expect(await getUpdate(owner.id, ws.id, id)).not.toBeNull();
    await purgeTrash(new Date(Date.now() + 31 * 24 * 60 * MINUTE));
    expect(await getUpdate(owner.id, ws.id, id)).toBeNull();
  });
});

describe("public visibility", () => {
  it("only published updates in public products reach the public site, RSS and sitemap", async () => {
    await setReview(false);
    const hiddenProduct = await createProduct(owner.id, ws.id, { name: "Internal", slug: "internal", description: "", accentColor: null, visibility: "hidden", logoAssetId: null });
    const publish = async (title: string, product = productId) => {
      const draft = await readyDraft(owner, title, product);
      await transitionUpdate(owner.id, ws.id, draft.id, { transition: "publish" });
      return draft;
    };

    const visible = await publish("Visible");
    const archived = await publish("Archived later");
    await transitionUpdate(owner.id, ws.id, archived.id, { transition: "archive" });
    const trashed = await publish("Trashed later");
    await trashUpdate(owner.id, ws.id, trashed.id);
    const unpublished = await publish("Unpublished later");
    await transitionUpdate(owner.id, ws.id, unpublished.id, { transition: "unpublish" });
    const hidden = await publish("In hidden product", hiddenProduct.id);
    const draft = await readyDraft(owner, "Never published");
    const inReview = await readyDraft(owner, "Waiting");
    await transitionUpdate(owner.id, ws.id, inReview.id, { transition: "submit" });

    const feed = (await selectAllPublished(ws.id, { limit: 500 })).map((row) => row.slug);
    expect(feed).toContain(visible.slug);
    for (const excluded of [archived, trashed, unpublished, hidden, draft, inReview]) {
      expect(feed).not.toContain(excluded.slug);
      expect(await publishedUpdateExists(ws.id, excluded.slug)).toBe(false);
      expect(await selectPublishedUpdate(ws.id, excluded.slug)).toBeNull();
    }
    expect(await selectPublishedUpdate(ws.id, visible.slug)).not.toBeNull();
  });

  it("a published update keeps showing its published revision while the draft changes", async () => {
    const { id, slug } = await readyDraft(owner, "Stable copy");
    await transitionUpdate(owner.id, ws.id, id, { transition: "publish" });
    await saveDraft(owner.id, ws.id, id, {
      title: "Stable copy, edited",
      slug,
      summary: "",
      contentMdx: "Unreleased wording.",
      productId,
      categoryId: null,
      authorId: null,
      version: null,
      releaseDate: null,
      tags: [],
    });
    const live = await selectPublishedUpdate(ws.id, slug);
    expect(live?.title).toBe("Stable copy");
    expect(live?.contentMdx).not.toContain("Unreleased");
  });
});
