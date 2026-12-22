import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createWorkspaceFor, resetDatabase } from "@/test/db";
import { db } from "./db/client";
import { webhookDeliveries, workspaceMembers } from "./db/schema";
import { withWorkspace } from "./db/tenant";
import { AppError } from "./errors";
import { selectPublishedUpdate } from "./db/queries/site";
import { addUpdatesToCollection, createCategory, createCollection, createProduct, getCollection, listCollections, listProducts } from "./services/taxonomy";
import { applyImport, exportContent, previewImport, requestImportUpload, type ConflictChoice } from "./services/transfer";
import { createDraft, getUpdate, listRevisions, listUpdates, saveDraft, transitionUpdate, trashUpdate, type DraftInput } from "./services/updates";
import { storeImage } from "./services/uploads";
import { createEndpoint } from "./services/webhooks";
import { readObject, writeObject } from "./storage";

type Workspace = Awaited<ReturnType<typeof createWorkspaceFor>>;
let owner: Awaited<ReturnType<typeof createUser>>;
let source: Workspace;
let target: Workspace;

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

async function stage(ws: Workspace, zip: Uint8Array) {
  const { stagingKey } = await requestImportUpload(owner.id, ws.id, zip.byteLength);
  await writeObject(stagingKey, zip);
  return stagingKey;
}
const zipOf = (files: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, typeof data === "string" ? strToU8(data) : data])));
const preview = async (ws: Workspace, files: Record<string, string | Uint8Array>, conflict: ConflictChoice = "skip") => previewImport(owner.id, ws.id, await stage(ws, zipOf(files)), conflict);
const apply = async (ws: Workspace, files: Record<string, string | Uint8Array>, conflict: ConflictChoice = "skip") => applyImport(owner.id, ws.id, await stage(ws, zipOf(files)), conflict);
const mdx = (front: Record<string, string>, body = "Hello.") => `---\n${Object.entries(front).map(([key, value]) => `${key}: ${value}`).join("\n")}\n---\n\n${body}\n`;
const exported = async (ws: Workspace, product?: string) => new Uint8Array(await new Response((await exportContent(owner.id, ws.id, product)).stream).arrayBuffer());
const bySlug = async (ws: Workspace, slug: string) => {
  const row = (await listUpdates(owner.id, ws.id, {})).items.find((item) => item.slug === slug);
  return row ? getUpdate(owner.id, ws.id, row.id) : null;
};

async function write(ws: Workspace, slug: string, patch: Partial<DraftInput> = {}) {
  const { id } = await createDraft(owner.id, ws.id, { title: slug });
  const current = (await getUpdate(owner.id, ws.id, id))!;
  const saved = await saveDraft(owner.id, ws.id, id, { title: `Title: ${slug} "quoted"`, slug, summary: "A: summary", contentMdx: "Body.", productId: current.productId, categoryId: null, authorId: owner.id, version: null, releaseDate: null, tags: [], ...patch });
  if ("issues" in saved) throw new Error(JSON.stringify(saved.issues));
  return id;
}

beforeAll(async () => {
  await resetDatabase();
  owner = await createUser("Olive Owner");
});
beforeEach(async () => {
  source = await createWorkspaceFor(owner.id, "Source");
  target = await createWorkspaceFor(owner.id, "Target");
});

describe("round trip", () => {
  it("reproduces every update, its details, images and collections in an empty workspace", async () => {
    const product = await createProduct(owner.id, source.id, { name: "CLI", slug: "cli", description: "Command line", accentColor: "teal", visibility: "hidden", logoAssetId: null });
    const category = await createCategory(owner.id, source.id, { name: "Performance", color: "pink" });
    const image = await storeImage(owner.id, source.id, PNG, "content");
    const rich = `## Heading\n\nText with **bold** and \`code\`.\n\n![Alt](${image.url})\n\n<Callout type="warning">\nCareful.\n</Callout>\n\n- one\n- two\n`;
    const first = await write(source, "first", { contentMdx: rich, productId: product.id, categoryId: category.id, version: "1.10", releaseDate: "2025-02-03", tags: ["Zeta", "api"] });
    await transitionUpdate(owner.id, source.id, first, { transition: "publish" });
    const second = await write(source, "second");
    await transitionUpdate(owner.id, source.id, second, { transition: "publish" });
    const live = (await getUpdate(owner.id, source.id, second))!;
    await saveDraft(owner.id, source.id, second, { title: "Edited", slug: "second", summary: "", contentMdx: "Not live yet.", productId: live.productId, categoryId: null, authorId: owner.id, version: null, releaseDate: null, tags: [] });
    const later = await write(source, "later");
    await transitionUpdate(owner.id, source.id, later, { transition: "schedule", scheduledFor: new Date(Date.now() + 86_400_000).toISOString() });
    await write(source, "plain-draft", { contentMdx: "" });
    await trashUpdate(owner.id, source.id, await write(source, "trashed"));
    const collection = await createCollection(owner.id, source.id, { name: "Launch", slug: "launch", description: "D" });
    await addUpdatesToCollection(owner.id, source.id, collection.id, [second, first]);

    const zip = await exported(source);
    const names = Object.keys(unzipSync(zip));
    expect(names).toEqual(expect.arrayContaining(["moult.json", "updates/first.mdx", "updates/second.mdx", "unpublished-changes/second.mdx"]));
    expect(names.some((name) => name.includes("trashed"))).toBe(false);
    expect(names.filter((name) => name.startsWith("assets/"))).toHaveLength(1);

    const report = await applyImport(owner.id, target.id, await stage(target, zip), "skip");
    expect(report.files.every((file) => file.action === "create")).toBe(true);
    expect([report.newProducts.includes("cli"), report.newCategories, report.newCollections]).toEqual([true, ["performance"], ["Launch"]]);

    const comparable = (update: Awaited<ReturnType<typeof getUpdate>>) => {
      const { id, productId, categoryId, updatedAt, ...rest } = update!;
      return JSON.parse(JSON.stringify(rest).replaceAll(source.id, "WS").replaceAll(target.id, "WS"));
    };
    for (const slug of ["first", "second", "later", "plain-draft"]) expect(comparable(await bySlug(target, slug)), slug).toEqual(comparable(await bySlug(source, slug)));
    expect((await selectPublishedUpdate(target.id, "second"))?.contentMdx).toBe("Body.\n");
    const copied = (await listProducts(owner.id, target.id)).find((row) => row.slug === "cli");
    expect(copied).toMatchObject({ name: "CLI", description: "Command line", accentColor: "teal", visibility: "hidden" });
    const [launch] = await listCollections(owner.id, target.id);
    expect((await getCollection(owner.id, target.id, launch.id))!.items.map((item) => item.title)).toEqual(["Edited", 'Title: first "quoted"']);
    // The image is the target's own copy, not a link into the other workspace.
    const imported = (await bySlug(target, "first"))!.contentMdx;
    expect(imported).not.toContain(source.id);
    expect(await readObject(`${target.id}/${/([0-9a-f]{64}\.png)/.exec(imported)![1]}`)).toEqual(PNG);

    // And a second export of the copy holds the same files, byte for byte, except when it was made.
    const again = unzipSync(await exported(target));
    const original = unzipSync(zip);
    for (const name of names.filter((entry) => entry !== "moult.json")) expect(strFromU8(again[name]), name).toBe(strFromU8(original[name]));
  });

  it("can export one product", async () => {
    const product = await createProduct(owner.id, source.id, { name: "CLI", slug: "cli", description: "", accentColor: null, visibility: "public", logoAssetId: null });
    await write(source, "in-cli", { productId: product.id });
    await write(source, "elsewhere");
    expect(Object.keys(unzipSync(await exported(source, "cli"))).sort()).toEqual(["moult.json", "updates/in-cli.mdx"]);
  });
});

describe("conflicts", () => {
  it("skips or updates as chosen, and says so before doing it", async () => {
    const id = await write(target, "same", { contentMdx: "Mine." });
    await transitionUpdate(owner.id, target.id, id, { transition: "publish" });
    const before = (await getUpdate(owner.id, target.id, id))!;
    const files = { "same.mdx": mdx({ title: "Theirs" }, "Theirs.") };
    expect((await preview(target, files, "skip")).files[0].action).toBe("skip");
    expect((await preview(target, files, "update")).files[0].action).toBe("update");
    await apply(target, files, "skip");
    expect((await getUpdate(owner.id, target.id, id))!.contentMdx).toBe("Mine.\n");
    await apply(target, files, "update");
    const after = (await getUpdate(owner.id, target.id, id))!;
    // No status in the file: it stays live, with its original date.
    expect(after).toMatchObject({ contentMdx: "Theirs.\n", status: "published", publishedAt: before.publishedAt, hasUnpublishedChanges: false });
    expect((await listRevisions(owner.id, target.id, id)).map((row) => row.reason)).toContain("import");
  });

  it("does not touch an update in the trash", async () => {
    await trashUpdate(owner.id, target.id, await write(target, "binned"));
    const { files } = await preview(target, { "binned.mdx": mdx({ title: "X" }) }, "update");
    expect(files[0]).toMatchObject({ action: "error" });
    expect(files[0].issues[0].message).toContain("trash");
  });
});

describe("files with problems", () => {
  it("are reported one by one while good ones go through", async () => {
    const report = await apply(target, {
      "good.mdx": mdx({ title: "Good" }),
      "script.mdx": mdx({ title: "S" }, "<script>alert(1)</script>"),
      "expression.mdx": mdx({ title: "E" }, "{process.env.DATABASE_URL}"),
      "import.mdx": mdx({ title: "I" }, 'import fs from "fs"'),
      "js-link.mdx": mdx({ title: "L" }, "[x](javascript:alert(1))"),
      "no-title.mdx": mdx({ summary: "S" }),
      "plain.mdx": "no frontmatter",
      "binary.mdx": new Uint8Array([0xff, 0xfe, 0x00]),
      "missing-image.mdx": mdx({ title: "M" }, "![a](/assets/none.png)"),
      "fake-image.mdx": mdx({ title: "F" }, "![a](/assets/fake.png)"),
      "assets/fake.png": "<svg onload=alert(1)>",
      "twin-a.mdx": mdx({ title: "A", slug: "twin" }),
      "twin-b.mdx": mdx({ title: "B", slug: "twin" }),
      "README.md": "ignored",
    });
    const actions = Object.fromEntries(report.files.map((file) => [file.file, file.action]));
    expect(actions).toEqual({
      "good.mdx": "create",
      "twin-a.mdx": "create",
      ...Object.fromEntries(["script", "expression", "import", "js-link", "no-title", "plain", "binary", "missing-image", "fake-image", "twin-b"].map((name) => [`${name}.mdx`, "error"])),
    });
    for (const file of report.files.filter((entry) => entry.action === "error")) expect(file.issues[0].message.length, file.file).toBeGreaterThan(10);
    expect((await listUpdates(owner.id, target.id, {})).counts.all).toBe(2);
  });

  it("keeps going when a schedule has passed or an author is unknown", async () => {
    const report = await apply(target, { "old.mdx": mdx({ title: "Old", status: "scheduled", scheduledFor: "2020-01-01T00:00:00Z", author: "ghost@example.test" }) });
    expect(report.files[0].notes).toHaveLength(2);
    expect(await bySlug(target, "old")).toMatchObject({ status: "draft", authorId: null });
  });
});

describe("archives", () => {
  it("are read when zipped as a folder on a Mac", async () => {
    const report = await preview(target, { "export/updates/a.mdx": mdx({ title: "A" }, "![i](/assets/i.png)"), "export/assets/i.png": PNG, "__MACOSX/export/updates/._a.mdx": "junk", "export/.DS_Store": "junk" });
    expect(report.files).toMatchObject([{ file: "export/updates/a.mdx", action: "create" }]);
  });

  it("are refused when they are not zips, hold nothing, or lie about their size", async () => {
    const problem = async (zip: Uint8Array) => previewImport(owner.id, target.id, await stage(target, zip), "skip").then(() => "none", (error) => (error as AppError).message);
    expect(await problem(strToU8("not a zip"))).toContain("not a zip");
    expect(await problem(zipOf({ "a.txt": "x" }))).toContain("no .mdx files");
    // 300 MB of zeros packs into 300 KB.
    expect(await problem(zipSync({ "assets/bomb.png": new Uint8Array(210 * 1024 * 1024) }, { level: 1 }))).toContain("200 MB");
    // The same trick with a false size in the index must not unpack past what it claims.
    const liar = zipSync({ "assets/x.png": new Uint8Array(20 * 1024 * 1024), "a.mdx": strToU8(mdx({ title: "A" })) });
    const view = new DataView(liar.buffer, liar.byteOffset);
    for (let i = 0; i < liar.length - 30; i++) if (view.getUint32(i, true) === 0x02014b50 && view.getUint32(i + 24, true) === 20 * 1024 * 1024) view.setUint32(i + 24, 10, true);
    const before = process.memoryUsage().arrayBuffers;
    await problem(liar);
    expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(15 * 1024 * 1024);
  });
});

it("needs an owner or admin, and an upload of the same workspace", async () => {
  const editor = await createUser("Eddie Editor");
  await db.insert(workspaceMembers).values({ workspaceId: target.id, userId: editor.id, role: "editor" });
  const code = (promise: Promise<unknown>) => promise.then(() => "ok", (error) => (error as AppError).code);
  expect(await code(exportContent(editor.id, target.id))).toBe("forbidden");
  expect(await code(requestImportUpload(editor.id, target.id, 10))).toBe("forbidden");
  const key = await stage(source, zipOf({ "a.mdx": mdx({ title: "A" }) }));
  expect(await code(previewImport(owner.id, target.id, key, "skip"))).toBe("not_found");
  expect(await code(applyImport(editor.id, target.id, key, "skip"))).toBe("forbidden");
});

it("sends no webhook events", async () => {
  await createEndpoint(owner.id, target.id, { url: "https://hooks.example.com/x", events: ["update.created", "update.published"] });
  await apply(target, { "a.mdx": mdx({ title: "A", status: "published" }) });
  expect((await bySlug(target, "a"))?.status).toBe("published");
  expect(await withWorkspace({ workspaceId: target.id }, (tx) => tx.select().from(webhookDeliveries))).toEqual([]);
});
