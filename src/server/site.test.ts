import { beforeAll, describe, expect, it } from "vitest";
import { prefixTsQuery } from "@/lib/site-search";
import { DEFAULT_THEME } from "@/lib/theme/schema";
import { DEFAULT_ACCENT } from "@/lib/tokens/contrast";
import { createUser, createWorkspaceFor, resetDatabase } from "@/test/db";
import { db } from "./db/client";
import {
  publishedUpdateExists,
  searchPublished,
  selectAllPublished,
  selectFeedPage,
  selectNeighbors,
  selectPublishedUpdate,
  selectRedirectTarget,
  selectRelated,
  selectSiteFilters,
  type FeedCursor,
} from "./db/queries/site";
import { assets, workspaceMembers } from "./db/schema";
import { withWorkspace } from "./db/tenant";
import { AppError } from "./errors";
import { setSubdirectory } from "./services/domains";
import { routeSiteRequest } from "./services/site-routing";
import { createProduct, listProducts, updateProduct } from "./services/taxonomy";
import { getThemeSettings, previewTheme, saveTheme } from "./services/theme";
import { createDraft, saveDraft, transitionUpdate, trashUpdate } from "./services/updates";

type User = Awaited<ReturnType<typeof createUser>>;
type Workspace = Awaited<ReturnType<typeof createWorkspaceFor>>;

let owner: User;
let editor: User;
let outsider: User;
let ws: Workspace;
let other: Workspace;
let productId: string;
let hiddenProductId: string;

async function expectCode(promise: Promise<unknown>, code: AppError["code"]) {
  await expect(promise).rejects.toSatisfy((error: unknown) => error instanceof AppError && error.code === code);
}

type DraftOptions = { slug?: string; product?: string; releaseDate?: string | null; tags?: string[]; body?: string; version?: string | null; workspace?: Workspace; by?: User };

async function draft(title: string, options: DraftOptions = {}) {
  const workspace = options.workspace ?? ws;
  const by = options.by ?? owner;
  const { id } = await createDraft(by.id, workspace.id, { title });
  const slug = options.slug ?? title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const saved = await saveDraft(by.id, workspace.id, id, {
    title,
    slug,
    summary: "",
    contentMdx: options.body ?? `What changed in ${title}.`,
    productId: options.product ?? productId,
    categoryId: null,
    authorId: null,
    version: options.version ?? null,
    releaseDate: options.releaseDate ?? null,
    tags: options.tags ?? [],
  });
  if ("issues" in saved) throw new Error(`Draft did not save: ${saved.issues[0].message}`);
  return { id, slug };
}

async function published(title: string, options: DraftOptions = {}) {
  const made = await draft(title, options);
  await transitionUpdate((options.by ?? owner).id, (options.workspace ?? ws).id, made.id, { transition: "publish" });
  return made;
}

const route = (tenantKey: string, pathname: string, search = "") => routeSiteRequest({ tenantKey, host: `${tenantKey}.localhost:3000`, pathname, search });

beforeAll(async () => {
  await resetDatabase();
  owner = await createUser("Site Owner");
  editor = await createUser("Site Editor");
  outsider = await createUser("Outsider");
  ws = await createWorkspaceFor(owner.id, "Beacon");
  other = await createWorkspaceFor(outsider.id, "Elsewhere");
  await db.insert(workspaceMembers).values({ workspaceId: ws.id, userId: editor.id, role: "editor" });
  [{ id: productId }] = await listProducts(owner.id, ws.id);
  ({ id: hiddenProductId } = await createProduct(owner.id, ws.id, { name: "Internal", slug: "internal", description: "", accentColor: null, visibility: "hidden", logoAssetId: null }));
});

describe("feed pagination", () => {
  it("walks every public update exactly once, newest first, including ties on the same date", async () => {
    const titles = ["Paging one", "Paging two", "Paging three", "Paging four", "Paging five"];
    for (const title of titles) await published(title, { releaseDate: "2026-03-01" });
    await published("Paging older", { releaseDate: "2026-02-01" });

    const seen: string[] = [];
    let cursor: FeedCursor | undefined;
    for (let page = 0; page < 10; page++) {
      const result = await selectFeedPage(ws.id, { cursor, limit: 2 });
      seen.push(...result.items.map((item) => item.slug));
      if (!result.nextCursor) break;
      cursor = result.nextCursor;
    }
    const all = (await selectAllPublished(ws.id, { limit: 500 })).map((item) => item.slug);
    expect(seen).toEqual(all);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.at(-1)).toBe("paging-older");
  });
});

describe("hidden content never reaches public reads", () => {
  it("excludes drafts, trashed and archived updates and hidden products from every list", async () => {
    await published("Visible lighthouse", { tags: ["beam"] });
    await draft("Draft lighthouse", { tags: ["beam"] });
    const trashed = await published("Trashed lighthouse", { tags: ["beam"] });
    await trashUpdate(owner.id, ws.id, trashed.id);
    const archived = await published("Archived lighthouse", { tags: ["beam"] });
    await transitionUpdate(owner.id, ws.id, archived.id, { transition: "archive" });
    await published("Hidden lighthouse", { product: hiddenProductId, tags: ["beam"] });

    const slugs = (await selectAllPublished(ws.id, { limit: 500 })).map((item) => item.slug);
    const searched = (await searchPublished(ws.id, prefixTsQuery("lighthouse")!, 20)).map((item) => item.slug);
    const visible = (await selectPublishedUpdate(ws.id, "visible-lighthouse"))!;
    const related = (await selectRelated(ws.id, { id: visible.id, productId, categoryId: null, tagIds: visible.tags.map((tag) => tag.id) })).map((item) => item.slug);
    const filters = await selectSiteFilters(ws.id);

    for (const hidden of ["draft-lighthouse", "trashed-lighthouse", "archived-lighthouse", "hidden-lighthouse"]) {
      expect(slugs, hidden).not.toContain(hidden);
      expect(searched, hidden).not.toContain(hidden);
      expect(related, hidden).not.toContain(hidden);
      expect(await publishedUpdateExists(ws.id, hidden), hidden).toBe(false);
      expect(await selectPublishedUpdate(ws.id, hidden), hidden).toBeNull();
      expect((await route(ws.slug, `/${hidden}`)).kind, hidden).toBe("not_found");
      expect((await route(ws.slug, `/${hidden}/og.png`)).kind, hidden).toBe("not_found");
    }
    expect(searched).toEqual(["visible-lighthouse"]);
    expect(filters.products.map((product) => product.id)).not.toContain(hiddenProductId);
  });

  it("never returns another workspace's updates", async () => {
    const [{ id: foreignProduct }] = await listProducts(outsider.id, other.id);
    await published("Foreign beacon", { workspace: other, by: outsider, product: foreignProduct });
    expect((await selectAllPublished(ws.id, { limit: 500 })).map((item) => item.slug)).not.toContain("foreign-beacon");
    expect(await searchPublished(ws.id, prefixTsQuery("foreign")!, 20)).toEqual([]);
    expect((await route(ws.slug, "/foreign-beacon")).kind).toBe("not_found");
  });

  it("searches the published revision, not unpublished edits", async () => {
    const { id, slug } = await published("Search revision", { body: "The quasar gauge is live." });
    await saveDraft(owner.id, ws.id, id, {
      title: "Search revision",
      slug,
      summary: "",
      contentMdx: "The nebula gauge replaces it.",
      productId,
      categoryId: null,
      authorId: null,
      version: null,
      releaseDate: null,
      tags: [],
    });
    expect((await searchPublished(ws.id, prefixTsQuery("quasar")!, 5)).map((row) => row.slug)).toEqual([slug]);
    expect(await searchPublished(ws.id, prefixTsQuery("nebula")!, 5)).toEqual([]);
    // Prefix matching: a half-typed word still finds it.
    expect((await searchPublished(ws.id, prefixTsQuery("quas")!, 5)).map((row) => row.slug)).toEqual([slug]);
  });
});

describe("neighbors and related", () => {
  it("links to the next older and newer update, and versions within a product", async () => {
    const product = await createProduct(owner.id, ws.id, { name: "Neighbors", slug: "neighbors", description: "", accentColor: null, visibility: "public", logoAssetId: null });
    const a = await published("Release A", { product: product.id, releaseDate: "2025-01-01", version: "1.0.0" });
    await published("Note between", { product: product.id, releaseDate: "2025-01-02" });
    const c = await published("Release C", { product: product.id, releaseDate: "2025-01-03", version: "1.1.0" });

    const middle = (await selectPublishedUpdate(ws.id, "note-between"))!;
    const anchor = { id: middle.id, publishedAt: middle.publishedAt!, wentLiveAt: middle.wentLiveAt, productId: product.id, version: null };
    const around = await selectNeighbors(ws.id, anchor, { sameProduct: true });
    expect(around.older?.slug).toBe(a.slug);
    expect(around.newer?.slug).toBe(c.slug);

    const first = (await selectPublishedUpdate(ws.id, a.slug))!;
    const versions = await selectNeighbors(ws.id, { id: first.id, publishedAt: first.publishedAt!, wentLiveAt: first.wentLiveAt, productId: product.id, version: "1.0.0" }, { sameProduct: true, versionedOnly: true });
    expect(versions).toMatchObject({ older: null, newer: { slug: c.slug, version: "1.1.0" } });
  });

  it("ranks shared tags above a shared product", async () => {
    await published("Related anchor", { tags: ["sonar", "radar"] });
    await published("Related by tags", { tags: ["sonar", "radar"] });
    await published("Related by one tag", { tags: ["sonar"] });
    const anchor = (await selectPublishedUpdate(ws.id, "related-anchor"))!;
    const related = await selectRelated(ws.id, { id: anchor.id, productId, categoryId: null, tagIds: anchor.tags.map((tag) => tag.id) });
    expect(related.slice(0, 2).map((item) => item.slug)).toEqual(["related-by-tags", "related-by-one-tag"]);
    expect(related.map((item) => item.slug)).not.toContain("related-anchor");
  });
});

describe("slug redirects", () => {
  it("308s an old update slug to the new one, and only for updates that were published", async () => {
    const { id } = await published("Renamed update", { slug: "old-name" });
    const save = (slug: string) =>
      saveDraft(owner.id, ws.id, id, { title: "Renamed update", slug, summary: "", contentMdx: "Body.", productId, categoryId: null, authorId: null, version: null, releaseDate: null, tags: [] });
    await save("new-name");
    expect(await selectRedirectTarget(ws.id, "update", "old-name")).toBe("new-name");
    expect(await route(ws.slug, "/old-name", "?ref=x")).toEqual({ kind: "redirect", location: `http://${ws.slug}.localhost:3000/new-name?ref=x` });
    expect(await route(ws.slug, "/old-name/og.png")).toEqual({ kind: "redirect", location: `http://${ws.slug}.localhost:3000/new-name/og.png` });

    // Renaming back removes the redirect that would now loop.
    await save("old-name");
    expect(await selectRedirectTarget(ws.id, "update", "old-name")).toBeNull();
    expect(await selectRedirectTarget(ws.id, "update", "new-name")).toBe("old-name");

    const neverPublished = await draft("Never live", { slug: "never-a" });
    await saveDraft(owner.id, ws.id, neverPublished.id, { title: "Never live", slug: "never-b", summary: "", contentMdx: "Body.", productId, categoryId: null, authorId: null, version: null, releaseDate: null, tags: [] });
    expect(await selectRedirectTarget(ws.id, "update", "never-a")).toBeNull();
  });

  it("stops redirecting when the target is no longer public", async () => {
    const { id } = await published("Gone soon", { slug: "gone-a" });
    await saveDraft(owner.id, ws.id, id, { title: "Gone soon", slug: "gone-b", summary: "", contentMdx: "Body.", productId, categoryId: null, authorId: null, version: null, releaseDate: null, tags: [] });
    await trashUpdate(owner.id, ws.id, id);
    expect((await route(ws.slug, "/gone-a")).kind).toBe("not_found");
  });

  it("redirects a renamed product filter", async () => {
    const product = await createProduct(owner.id, ws.id, { name: "Old product", slug: "old-product", description: "", accentColor: null, visibility: "public", logoAssetId: null });
    await updateProduct(owner.id, ws.id, product.id, { name: "New product", slug: "new-product", description: "", accentColor: null, visibility: "public", logoAssetId: null });
    expect(await route(ws.slug, "/", "?product=old-product")).toEqual({ kind: "redirect", location: `http://${ws.slug}.localhost:3000/?product=new-product` });
    expect(await route(ws.slug, "/rss.xml", "?product=old-product")).toEqual({ kind: "redirect", location: `http://${ws.slug}.localhost:3000/rss.xml?product=new-product` });
  });
});

describe("subdirectory hosting", () => {
  it("validates the origin and path", async () => {
    await expectCode(setSubdirectory(editor.id, ws.id, { origin: "https://example.com", basePath: "/changelog" }), "forbidden");
    await expectCode(setSubdirectory(owner.id, ws.id, { origin: "ftp://example.com", basePath: "/changelog" }), "invalid");
    await expectCode(setSubdirectory(owner.id, ws.id, { origin: "https://example.com/blog", basePath: "/changelog" }), "invalid");
    await expectCode(setSubdirectory(owner.id, ws.id, { origin: "https://beacon.moult.site", basePath: "/changelog" }), "invalid");
    await expectCode(setSubdirectory(owner.id, ws.id, { origin: "https://example.com", basePath: "/Change Log" }), "invalid");
    await expectCode(setSubdirectory(owner.id, ws.id, { origin: "https://example.com", basePath: "/_moult" }), "invalid");
    await expectCode(setSubdirectory(owner.id, ws.id, { origin: "https://example.com", basePath: "/a/b/c/d" }), "invalid");
    const { value } = await setSubdirectory(owner.id, ws.id, { origin: "example.com", basePath: "docs/changelog/" });
    expect(value).toEqual({ canonicalOrigin: "https://example.com", basePath: "/docs/changelog" });
  });

  it("serves only under the base path and redirects everything else there", async () => {
    await setSubdirectory(owner.id, ws.id, { origin: "https://example.com", basePath: "/changelog" });
    expect(await route(ws.slug, "/changelog")).toEqual({ kind: "rewrite", path: `/sites/${ws.slug}` });
    expect(await route(ws.slug, "/changelog/visible-lighthouse")).toEqual({ kind: "rewrite", path: `/sites/${ws.slug}/visible-lighthouse` });
    expect(await route(ws.slug, "/changelog/rss.xml")).toEqual({ kind: "rewrite", path: `/sites/${ws.slug}/rss.xml` });
    expect(await route(ws.slug, "/visible-lighthouse", "?a=1")).toEqual({ kind: "redirect", location: "https://example.com/changelog/visible-lighthouse?a=1" });
    expect(await route(ws.slug, "/changelogx")).toEqual({ kind: "redirect", location: "https://example.com/changelog/changelogx" });
    expect((await route(ws.slug, "/changelog/nothing-here")).kind).toBe("not_found");

    await setSubdirectory(owner.id, ws.id, null);
    expect(await route(ws.slug, "/")).toEqual({ kind: "rewrite", path: `/sites/${ws.slug}` });
  });
});

describe("theme", () => {
  const theme = { ...DEFAULT_THEME };

  it("only owners and admins change it, and invalid values are refused with the field", async () => {
    await expectCode(saveTheme(editor.id, ws.id, theme), "forbidden");
    await expectCode(getThemeSettings(editor.id, ws.id), "forbidden");
    await expect(saveTheme(owner.id, ws.id, { ...theme, accentColor: "red" })).rejects.toMatchObject({ code: "invalid", field: "accentColor" });
    await expect(saveTheme(owner.id, ws.id, { ...theme, customCss: "body { background: url(https://evil.test/x.png) }" })).rejects.toMatchObject({ code: "invalid", field: "customCss" });
    await expect(saveTheme(owner.id, ws.id, { ...theme, navLinks: [{ label: "Docs", url: "javascript:alert(1)" }] })).rejects.toMatchObject({ code: "invalid" });
  });

  it("refuses another workspace's uploads", async () => {
    const [asset] = await withWorkspace({ workspaceId: other.id }, (tx) =>
      tx
        .insert(assets)
        .values({ workspaceId: other.id, storageKey: `${other.id}/${"a".repeat(64)}.png`, sha256: "a".repeat(64), mimeType: "image/png", byteSize: 10, width: 10, height: 10 })
        .returning(),
    );
    await expect(saveTheme(owner.id, ws.id, { ...theme, logoLightAssetId: asset.id })).rejects.toMatchObject({ code: "invalid" });
  });

  it("saves and reads back, and the preview reports problems instead of throwing", async () => {
    await saveTheme(owner.id, ws.id, { ...theme, accentColor: DEFAULT_ACCENT.toUpperCase(), font: "modern", headline: "What shipped", customCss: "h1 { letter-spacing: -0.01em }" });
    const saved = await getThemeSettings(owner.id, ws.id);
    expect(saved.theme).toMatchObject({ accentColor: DEFAULT_ACCENT, font: "modern", headline: "What shipped" });

    const preview = await previewTheme(owner.id, ws.id, { ...theme, accentColor: "nope", customCss: "@import url(x.css);" });
    expect(preview.issues.map((issue) => issue.field).sort()).toEqual(["accentColor", "customCss"]);
    expect(preview.theme.accentColor).toBeNull();
    expect(preview.stylesheet).not.toContain("@import");
    expect(preview.stylesheet).toContain("[data-moult-theme]");
  });
});

describe("isolation of public routing", () => {
  it("a slug from one workspace is never served under another", async () => {
    const [row] = await selectAllPublished(ws.id, { limit: 1 });
    expect((await route(other.slug, `/${row.slug}`)).kind).toBe("not_found");
  });
});
