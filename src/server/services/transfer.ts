import "server-only";
import { strToU8, unzipSync, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { z } from "zod";
import { parseMdx, imageUrls, mapImageUrls } from "@moult/mdx";
import { parseUpdateFile, serializeUpdateFile, type UpdateFile } from "@moult/mdx/files";
import { PALETTE } from "@/lib/palette";
import { contentSlugProblem } from "@/lib/slug";
import { addToCollection, insertCategory, insertCollection, insertProduct, selectCategories, selectCollection, selectCollections, selectProducts } from "@/server/db/queries/taxonomy";
import { auditTransfer, selectMemberIdsByEmail, selectUpdatesBySlug, selectUpdatesForExport, selectWorkspaceName, writeImportedUpdate } from "@/server/db/queries/transfer";
import { assertProductWritable, assertWithinPlan } from "@/server/billing/entitlements";
import { AppError } from "@/server/errors";
import { dispatch } from "@/server/jobs/dispatch";
import { createUploadUrl, deleteObject, publicUrl, readObject } from "@/server/storage";
import { dedupeTags } from "./updates";
import { checkImage, storeImage } from "./uploads";
import { authorizeAction } from "./workspaces";

/**
 * Content in and out as a zip: one .mdx file per update with its details as frontmatter, the images
 * it uses in assets/, and a manifest for what files cannot hold (D45).
 *
 *   moult.json                      products, categories and collections
 *   updates/<slug>.mdx              what readers see, or the draft
 *   unpublished-changes/<slug>.mdx  edits of a live update that are not published yet
 *   assets/<name>                   images, linked from the files as /assets/<name>
 */

const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 200 * 1024 * 1024;
const MAX_FILES = 5000;
const MAX_TEXT_BYTES = 1024 * 1024;
const PENDING_DIR = "unpublished-changes/";

const slugField = z.string().refine((value) => !contentSlugProblem(value));
const manifestSchema = z.object({
  format: z.literal("moult-export"),
  version: z.literal(1),
  exportedAt: z.string(),
  workspace: z.object({ name: z.string(), slug: z.string() }),
  products: z.array(
    z.object({
      name: z.string().min(1).max(60),
      slug: slugField,
      description: z.string().max(280),
      accentColor: z.enum(PALETTE).nullable(),
      visibility: z.enum(["public", "hidden"]),
    }),
  ),
  categories: z.array(z.object({ name: z.string().min(1).max(40), slug: slugField, color: z.enum(PALETTE) })),
  collections: z.array(z.object({ name: z.string().min(1).max(80), slug: slugField, description: z.string().max(400), updates: z.array(z.string()) })),
});
type Manifest = z.output<typeof manifestSchema>;

/* ------------------------------------------------------------------ Export */

/** Streams the archive, one file at a time, so its size never has to fit in memory. */
export async function exportContent(userId: string, workspaceId: string, productSlug?: string) {
  await authorizeAction(userId, workspaceId, "content.transfer");
  const ctx = { workspaceId };
  const [workspace, products, categories, collectionRows] = await Promise.all([selectWorkspaceName(workspaceId), selectProducts(ctx), selectCategories(ctx), selectCollections(ctx)]);
  const product = productSlug ? products.find((row) => row.slug === productSlug) : undefined;
  if (productSlug && !product) throw new AppError("not_found", "Product not found.");
  const rows = await selectUpdatesForExport(ctx, product?.id);
  const slugs = new Map(rows.map((row) => [row.id, row.slug]));
  const collections = await Promise.all(collectionRows.map((row) => selectCollection(ctx, row.id)));

  const manifest: Manifest = {
    format: "moult-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    workspace,
    products: (product ? [product] : products).map(({ name, slug, description, accentColor, visibility }) => ({ name, slug, description, accentColor: accentColor as Manifest["products"][number]["accentColor"], visibility })),
    categories: categories.map(({ name, slug, color }) => ({ name, slug, color: color as Manifest["categories"][number]["color"] })),
    collections: collections.flatMap((row) => {
      const updates = row?.items.flatMap((item) => slugs.get(item.id) ?? []) ?? [];
      return row && (updates.length || !product) ? [{ name: row.name, slug: row.slug, description: row.description, updates }] : [];
    }),
  };

  const ownImages = publicUrl(`${workspaceId}/`);
  const assets = new Set<string>();
  const bundle = (source: string) =>
    mapImageUrls(source, (url) => {
      if (!url.startsWith(ownImages)) return url;
      const name = url.slice(ownImages.length);
      assets.add(name);
      return `/assets/${name}`;
    });

  async function* files(): AsyncGenerator<{ name: string; data: Uint8Array; stored?: boolean }> {
    yield { name: "moult.json", data: strToU8(`${JSON.stringify(manifest, null, 2)}\n`) };
    for (const row of rows) {
      const live = row.liveTitle === null ? row : { title: row.liveTitle, summary: row.liveSummary ?? "", contentMdx: row.liveContentMdx ?? "" };
      const file: UpdateFile = {
        title: live.title,
        slug: row.slug,
        summary: live.summary,
        product: row.product,
        category: row.category,
        tags: row.tags,
        version: row.version,
        releaseDate: row.releaseDate,
        status: row.status,
        author: row.author,
        publishedAt: row.publishedAt?.toISOString() ?? null,
        scheduledFor: row.scheduledFor?.toISOString() ?? null,
        content: bundle(live.contentMdx),
      };
      yield { name: `updates/${row.slug}.mdx`, data: strToU8(serializeUpdateFile(file)) };
      if (live.title !== row.title || live.summary !== row.summary || live.contentMdx !== row.contentMdx) {
        yield { name: `${PENDING_DIR}${row.slug}.mdx`, data: strToU8(serializeUpdateFile({ ...file, title: row.title, summary: row.summary, content: bundle(row.contentMdx) })) };
      }
    }
    for (const name of assets) {
      const data = await readObject(`${workspaceId}/${name}`);
      if (data) yield { name: `assets/${name}`, data, stored: true };
    }
  }

  await auditTransfer(ctx, userId, "content.exported", { ...(product ? { name: product.name } : {}), updates: rows.length });
  const source = files();
  let zip: Zip;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      zip = new Zip((error, chunk, final) => {
        if (error) return controller.error(error);
        controller.enqueue(chunk);
        if (final) controller.close();
      });
    },
    async pull() {
      const { done, value } = await source.next();
      if (done) return zip.end();
      // Images are compressed already.
      const entry = value.stored ? new ZipPassThrough(value.name) : new ZipDeflate(value.name);
      zip.add(entry);
      entry.push(value.data, true);
    },
  });
  return { stream, filename: `${workspace.slug}${product ? `-${product.slug}` : ""}-${manifest.exportedAt.slice(0, 10)}.zip` };
}

/* ------------------------------------------------------------------ Import */

/** Step 1: a signed URL the browser uploads the archive to. */
export async function requestImportUpload(userId: string, workspaceId: string, byteSize: number) {
  await authorizeAction(userId, workspaceId, "content.transfer");
  if (!Number.isInteger(byteSize) || byteSize <= 0) throw new AppError("invalid", "Choose a zip file.");
  if (byteSize > MAX_ARCHIVE_BYTES) throw new AppError("invalid", "The zip must be under 50 MB. Export one product at a time, or split it.");
  const stagingKey = `staging/${workspaceId}/${crypto.randomUUID()}`;
  return { uploadUrl: createUploadUrl(stagingKey, MAX_ARCHIVE_BYTES, 900), stagingKey };
}

export type ImportFileReport = {
  file: string;
  title: string | null;
  action: "create" | "update" | "skip" | "error";
  issues: { message: string; line?: number }[];
  /** Things worth knowing that do not stop the file. */
  notes: string[];
};
export type ImportReport = { files: ImportFileReport[]; newProducts: string[]; newCategories: string[]; newCollections: string[] };
export type ConflictChoice = "skip" | "update";

type PlannedFile = { report: ImportFileReport; file: UpdateFile; pending: UpdateFile | null; existing: { id: string; status: UpdateFile["status"]; publishedAt: Date | null } | null };

function readArchive(body: Buffer) {
  let total = 0;
  let count = 0;
  const wanted = (name: string) => !name.endsWith("/") && !/(^|\/)(__MACOSX\/|\.)/.test(name) && (/\.mdx$/i.test(name) || /(^|\/)assets\//.test(name) || /(^|\/)moult\.json$/.test(name));
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(body, {
      // Sizes come from the archive's index. fflate never writes past the declared size, so
      // checking it here bounds what unpacking can use.
      filter: ({ name, originalSize }) => {
        if (!wanted(name)) return false;
        total += originalSize;
        if (++count > MAX_FILES) throw new AppError("invalid", `The zip has more than ${MAX_FILES} files. Split it into several.`);
        if (total > MAX_UNPACKED_BYTES) throw new AppError("invalid", "The zip unpacks to more than 200 MB. Split it into several.");
        return true;
      },
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("invalid", "This file is not a zip that can be read.");
  }
  // Zipping a folder puts everything one level down; the shallowest manifest marks the top.
  const names = Object.keys(entries);
  const manifestName = names.filter((name) => /(^|\/)moult\.json$/.test(name)).sort((a, b) => a.length - b.length)[0];
  const text = (name: string) => new TextDecoder("utf-8", { fatal: true }).decode(entries[name]);
  let manifest: Manifest | null = null;
  if (manifestName) {
    try {
      manifest = manifestSchema.parse(JSON.parse(text(manifestName)));
    } catch {
      throw new AppError("invalid", "moult.json in this zip is damaged. Export again, or remove it to import only the updates.");
    }
  }
  const assets = new Map(names.flatMap((name) => (/(^|\/)assets\//.test(name) ? [[name.replace(/^.*?(^|\/)assets\//, ""), Buffer.from(entries[name])] as const] : [])));
  return { entries, names, text, manifest, assets };
}

const ASSET_URL = "/assets/";

/** Reads the whole archive and works out what each file would do. Writes nothing. */
async function plan(workspaceId: string, body: Buffer, conflict: ConflictChoice, now: Date) {
  const ctx = { workspaceId };
  const archive = readArchive(body);
  const mdxNames = archive.names.filter((name) => /\.mdx$/i.test(name)).sort();
  if (!mdxNames.length) throw new AppError("invalid", "There are no .mdx files in this zip.");
  const isPending = (name: string) => new RegExp(`(^|/)${PENDING_DIR}`).test(name);
  const [products, categories, collections, members] = await Promise.all([selectProducts(ctx), selectCategories(ctx), selectCollections(ctx), selectMemberIdsByEmail(workspaceId)]);

  const parsed = mdxNames.map((name) => {
    const bytes = archive.entries[name];
    if (bytes.byteLength > MAX_TEXT_BYTES) return { name, result: { ok: false as const, issues: [{ message: "The file is over 1 MB." }] } };
    let source: string;
    try {
      source = archive.text(name);
    } catch {
      return { name, result: { ok: false as const, issues: [{ message: "The file is not UTF-8 text." }] } };
    }
    return { name, result: parseUpdateFile(source, name) };
  });
  const slugsInZip = parsed.flatMap(({ result }) => (result.ok ? [result.file.slug] : []));
  const existing = new Map((await selectUpdatesBySlug(ctx, [...new Set(slugsInZip)])).map((row) => [row.slug, row]));

  const checkedAssets = new Map<string, string | null>();
  const assetProblem = (name: string) => {
    if (!checkedAssets.has(name)) {
      const data = archive.assets.get(name);
      let problem: string | null = data ? null : `The image assets/${name} is not in the zip.`;
      if (data) {
        try {
          checkImage(data, "content");
        } catch (error) {
          problem = `assets/${name}: ${(error as Error).message}`;
        }
      }
      checkedAssets.set(name, problem);
    }
    return checkedAssets.get(name) ?? null;
  };

  const pending = new Map<string, { name: string; file: UpdateFile }>();
  const planned: PlannedFile[] = [];
  const failed: ImportFileReport[] = [];
  const seen = new Map<string, string>();
  const newProducts = new Set<string>();
  const newCategories = new Set<string>();

  for (const { name, result } of parsed) {
    const report: ImportFileReport = { file: name, title: result.ok ? result.file.title : null, action: "create", issues: result.ok ? [] : result.issues, notes: [] };
    if (!result.ok) {
      failed.push({ ...report, action: "error" });
      continue;
    }
    const { file } = result;
    const tree = parseMdx(file.content);
    for (const url of new Set(tree.ok ? imageUrls(tree.tree) : [])) {
      if (url.startsWith(ASSET_URL)) {
        const problem = assetProblem(url.slice(ASSET_URL.length));
        if (problem) report.issues.push({ message: problem });
      } else if (url.startsWith("/")) report.issues.push({ message: `The image ${url} needs a full URL, or a file in assets/.` });
    }
    if (isPending(name)) {
      if (report.issues.length) failed.push({ ...report, action: "error" });
      else pending.set(file.slug, { name, file });
      continue;
    }
    const twin = seen.get(file.slug);
    if (twin) report.issues.push({ message: `${twin} has the same slug, "${file.slug}".` });
    seen.set(file.slug, twin ?? name);
    for (const [label, value] of [["product", file.product], ["category", file.category]] as const) {
      const problem = value ? contentSlugProblem(value) : null;
      if (problem) report.issues.push({ message: `${label}: use its slug, like "mobile-app". ${problem}` });
    }
    const match = existing.get(file.slug);
    if (match?.deletedAt) report.issues.push({ message: `An update in the trash uses the slug "${file.slug}". Restore or rename it first.` });
    if (report.issues.length) {
      failed.push({ ...report, action: "error" });
      continue;
    }

    report.action = match ? conflict : "create";
    if (report.action !== "skip") {
      if (file.product && !products.some((row) => row.slug === file.product)) newProducts.add(file.product);
      if (file.category && !categories.some((row) => row.slug === file.category)) newCategories.add(file.category);
      if (file.author && !members.has(file.author.toLowerCase())) report.notes.push(`${file.author} is not a member here, so the update has no author.`);
      if (file.status === "scheduled" && !(file.scheduledFor && new Date(file.scheduledFor).getTime() > now.getTime() + 60_000)) {
        report.notes.push("Its scheduled time has passed, so it is imported as a draft.");
      }
    }
    planned.push({ report, file, pending: null, existing: match ? { id: match.id, status: match.status, publishedAt: match.publishedAt } : null });
  }

  for (const [slug, { name, file }] of pending) {
    const main = planned.find((entry) => entry.file.slug === slug);
    if (main?.file.status === "published") main.pending = file;
    else failed.push({ file: name, title: file.title, action: "error", issues: [{ message: `There is no importable published update with the slug "${slug}" for these changes.` }], notes: [] });
  }

  const known = new Set(collections.map((row) => row.slug));
  const report: ImportReport = {
    files: [...planned.map((entry) => entry.report), ...failed].sort((a, b) => (a.file < b.file ? -1 : 1)),
    newProducts: [...newProducts],
    newCategories: [...newCategories],
    newCollections: archive.manifest?.collections.filter((row) => !known.has(row.slug)).map((row) => row.name) ?? [],
  };
  return { archive, planned, report, products, categories, collections, members };
}

async function readStaged(workspaceId: string, stagingKey: string) {
  const body = stagingKey.startsWith(`staging/${workspaceId}/`) ? await readObject(stagingKey) : null;
  if (!body) throw new AppError("not_found", "The upload expired. Choose the zip again.");
  return body;
}

/** Step 2: reports what the import would do, file by file. Changes nothing. */
export async function previewImport(userId: string, workspaceId: string, stagingKey: string, conflict: ConflictChoice, now = new Date()) {
  await authorizeAction(userId, workspaceId, "content.transfer");
  return (await plan(workspaceId, await readStaged(workspaceId, stagingKey), conflict, now)).report;
}

const titleFromSlug = (slug: string) => (slug.charAt(0).toUpperCase() + slug.slice(1)).replaceAll("-", " ");

/**
 * Step 3: applies the import. Files with errors are left out and reported; the rest are written one
 * by one, so a problem with one never undoes another. Running it again gives the same result.
 */
export async function applyImport(userId: string, workspaceId: string, stagingKey: string, conflict: ConflictChoice, now = new Date()) {
  await authorizeAction(userId, workspaceId, "content.transfer");
  const ctx = { workspaceId };
  const { archive, planned, report, products, categories, collections, members } = await plan(workspaceId, await readStaged(workspaceId, stagingKey), conflict, now);

  if (report.newProducts.length) await assertWithinPlan("create_product", workspaceId, report.newProducts.length);
  const used = new Set(planned.map((entry) => entry.file.product));
  for (const row of products) if (used.has(row.slug)) await assertProductWritable(workspaceId, row.id);
  const productIds = new Map(products.map((row) => [row.slug, row.id]));
  for (const slug of report.newProducts) {
    const details = archive.manifest?.products.find((row) => row.slug === slug) ?? { name: titleFromSlug(slug).slice(0, 60), slug, description: "", accentColor: null, visibility: "public" as const };
    productIds.set(slug, (await insertProduct(ctx, userId, { ...details, logoAssetId: null })).id);
  }
  const defaultProductId = products.find((row) => row.isDefault)!.id;
  const categoryIds = new Map(categories.map((row) => [row.slug, row.id]));
  for (const slug of report.newCategories) {
    const details = archive.manifest?.categories.find((row) => row.slug === slug) ?? { name: titleFromSlug(slug).slice(0, 40), slug, color: "gray" as const };
    categoryIds.set(slug, (await insertCategory(ctx, userId, details)).id);
  }

  const uploaded = new Map<string, string>();
  const withImages = async (content: string) => {
    const tree = parseMdx(content);
    for (const url of tree.ok ? imageUrls(tree.tree) : []) {
      if (url.startsWith(ASSET_URL) && !uploaded.has(url)) uploaded.set(url, (await storeImage(userId, workspaceId, archive.assets.get(url.slice(ASSET_URL.length))!, "content")).url);
    }
    return mapImageUrls(content, (url) => uploaded.get(url) ?? url);
  };

  const importedIds = new Map<string, string>();
  for (const { report: entry, file, pending, existing } of planned) {
    if (existing) importedIds.set(file.slug, existing.id);
    if (entry.action === "skip") continue;
    let status = file.status ?? existing?.status ?? "draft";
    let scheduledFor = status === "scheduled" && file.scheduledFor ? new Date(file.scheduledFor) : null;
    if (status === "scheduled" && !(scheduledFor && scheduledFor.getTime() > now.getTime() + 60_000)) {
      status = "draft";
      scheduledFor = null;
    }
    const publishedAt = status === "published" ? new Date(file.publishedAt ?? existing?.publishedAt ?? now) : status === "archived" && file.publishedAt ? new Date(file.publishedAt) : null;
    const row = await writeImportedUpdate(ctx, userId, existing?.id ?? null, {
      title: file.title,
      slug: file.slug,
      summary: file.summary,
      contentMdx: await withImages(file.content),
      productId: file.product ? productIds.get(file.product)! : defaultProductId,
      categoryId: file.category ? categoryIds.get(file.category)! : null,
      authorId: (file.author && members.get(file.author.toLowerCase())) || null,
      version: file.version,
      releaseDate: file.releaseDate,
      status,
      publishedAt,
      scheduledFor,
      tags: dedupeTags(file.tags),
      pending: pending ? { title: pending.title, summary: pending.summary, contentMdx: await withImages(pending.content) } : null,
    });
    if (!row) {
      entry.action = "error";
      entry.issues.push({ message: "Someone moved this update to trash during the import." });
      continue;
    }
    importedIds.set(file.slug, row.id);
    if (scheduledFor) await dispatch({ name: "update/scheduled", data: { workspaceId, updateId: row.id, scheduledFor: scheduledFor.toISOString() } });
  }

  for (const { updates: slugs, ...values } of archive.manifest?.collections ?? []) {
    const id = collections.find((row) => row.slug === values.slug)?.id ?? (await insertCollection(ctx, userId, values)).id;
    const ids = slugs.flatMap((slug) => importedIds.get(slug) ?? []);
    if (ids.length) await addToCollection(ctx, id, ids);
  }

  const count = (action: ImportFileReport["action"]) => report.files.filter((entry) => entry.action === action).length;
  await auditTransfer(ctx, userId, "content.imported", { created: count("create"), updated: count("update"), skipped: count("skip"), failed: count("error") });
  await deleteObject(stagingKey);
  return report;
}
