import "server-only";
import { z } from "zod";
import { PALETTE } from "@/lib/palette";
import { contentSlugProblem, slugify } from "@/lib/slug";
import type { Actor } from "@/server/actor";
import { AppError } from "@/server/errors";
import { assertProductWritable, assertWithinPlan } from "@/server/billing/entitlements";
import { selectLockedProductIds } from "@/server/db/queries/billing";
import { selectAsset } from "@/server/db/queries/assets";
import { isUniqueViolation } from "@/server/db/queries/workspaces";
import {
  addToCollection,
  deleteCategoryRow,
  deleteCollectionRow,
  deleteProductRow,
  deleteTagRow,
  insertCategory,
  insertCollection,
  insertProduct,
  insertTag,
  makeDefaultProduct,
  mergeTagRows,
  removeFromCollection,
  renameTagRow,
  reorderCategoryRows,
  reorderCollectionRows,
  selectCategories,
  selectCollection,
  selectCollections,
  selectProducts,
  selectProductState,
  selectTags,
  setProductArchived,
  updateCategoryRow,
  updateCollectionRow,
  updateProductRow,
} from "@/server/db/queries/taxonomy";
import { publicUrl } from "@/server/storage";
import { authorizeAction } from "./workspaces";

const uuid = z.uuid();
const isUuid = (value: string) => uuid.safeParse(value).success;

const slugField = z
  .string()
  .trim()
  .toLowerCase()
  .superRefine((value, ctx) => {
    const problem = contentSlugProblem(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError("invalid", issue.message, issue.path.join("."));
  }
  return parsed.data;
}

async function unique<T>(write: () => Promise<T>, message: string): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("conflict", message, "slug");
    throw error;
  }
}

/* ------------------------------------------------------------------ Products */

const productSchema = z.object({
  name: z.string().trim().min(1, "Name the product.").max(60, "Keep the name under 60 characters."),
  slug: slugField,
  description: z.string().trim().max(280, "Keep the description under 280 characters."),
  accentColor: z.enum(PALETTE).nullable(),
  visibility: z.enum(["public", "hidden"]),
  logoAssetId: uuid.nullable(),
});

export type ProductInput = z.input<typeof productSchema>;

export async function listProducts(actor: Actor, workspaceId: string) {
  await authorizeAction(actor, workspaceId, "products.read");
  const [rows, locked] = await Promise.all([selectProducts({ workspaceId }), selectLockedProductIds(workspaceId)]);
  /* `locked`: past the plan's limit, so read-only. */
  return rows.map(({ logoKey, ...row }) => ({ ...row, locked: locked.includes(row.id), logoUrl: logoKey ? publicUrl(logoKey) : null }));
}

async function checkLogo(workspaceId: string, logoAssetId: string | null) {
  if (logoAssetId && !(await selectAsset({ workspaceId }, logoAssetId))) throw new AppError("invalid", "Upload the logo again.", "logoAssetId");
}

export async function createProduct(actor: Actor, workspaceId: string, input: ProductInput) {
  await authorizeAction(actor, workspaceId, "products.manage");
  const values = parse(productSchema, input);
  await checkLogo(workspaceId, values.logoAssetId);
  await assertWithinPlan("create_product", workspaceId);
  return unique(() => insertProduct({ workspaceId }, actor, values), "Another product already uses this slug.");
}

export async function updateProduct(actor: Actor, workspaceId: string, productId: string, input: ProductInput) {
  await authorizeAction(actor, workspaceId, "products.manage");
  const values = parse(productSchema, input);
  await checkLogo(workspaceId, values.logoAssetId);
  await assertProductWritable(workspaceId, productId);
  const row = isUuid(productId) ? await unique(() => updateProductRow({ workspaceId }, actor, productId, values), "Another product already uses this slug.") : null;
  if (!row) throw new AppError("not_found", "Product not found.");
}

export async function archiveProduct(actor: Actor, workspaceId: string, productId: string, archived: boolean) {
  await authorizeAction(actor, workspaceId, "products.manage");
  const state = isUuid(productId) ? await selectProductState({ workspaceId }, productId) : null;
  if (!state) throw new AppError("not_found", "Product not found.");
  if (state.isDefault) throw new AppError("invalid", "Make another product the default before archiving this one.");
  if (!archived && state.archivedAt) await assertWithinPlan("create_product", workspaceId);
  await setProductArchived({ workspaceId }, actor, productId, archived);
}

export async function setDefaultProduct(actor: Actor, workspaceId: string, productId: string) {
  await authorizeAction(actor, workspaceId, "products.manage");
  if (!isUuid(productId) || !(await makeDefaultProduct({ workspaceId }, actor, productId))) {
    throw new AppError("invalid", "Only an active product can be the default.");
  }
}

export async function deleteProduct(actor: Actor, workspaceId: string, productId: string) {
  await authorizeAction(actor, workspaceId, "products.manage");
  const state = isUuid(productId) ? await selectProductState({ workspaceId }, productId) : null;
  if (!state) throw new AppError("not_found", "Product not found.");
  if (state.isDefault) throw new AppError("invalid", "The default product cannot be deleted.");
  if (state.updateCount > 0) {
    throw new AppError(
      "conflict",
      `${state.name} has ${state.updateCount} ${state.updateCount === 1 ? "update" : "updates"}. Move them to another product or archive this one instead.`,
    );
  }
  try {
    await deleteProductRow({ workspaceId }, actor, productId);
  } catch (error) {
    // Trashed updates still reference the product until they are purged.
    if ((error as { cause?: { code?: string } }).cause?.code === "23503") {
      throw new AppError("conflict", `${state.name} still has updates in the trash. Archive it instead, or empty them from the trash first.`);
    }
    throw error;
  }
}

/* ------------------------------------------------------------------ Categories */

const categorySchema = z.object({
  name: z.string().trim().min(1, "Name the category.").max(40, "Keep the name under 40 characters."),
  color: z.enum(PALETTE),
});

export async function listCategories(actor: Actor, workspaceId: string) {
  await authorizeAction(actor, workspaceId, "categories.read");
  return selectCategories({ workspaceId });
}

export async function createCategory(actor: Actor, workspaceId: string, input: z.input<typeof categorySchema>) {
  await authorizeAction(actor, workspaceId, "categories.manage");
  const values = parse(categorySchema, input);
  const slug = slugify(values.name, 40);
  if (contentSlugProblem(slug)) throw new AppError("invalid", "Pick another name.", "name");
  return unique(() => insertCategory({ workspaceId }, actor, { ...values, slug }), "A category with this name already exists.");
}

export async function updateCategory(actor: Actor, workspaceId: string, categoryId: string, input: z.input<typeof categorySchema>) {
  await authorizeAction(actor, workspaceId, "categories.manage");
  const values = parse(categorySchema, input);
  const slug = slugify(values.name, 40);
  if (contentSlugProblem(slug)) throw new AppError("invalid", "Pick another name.", "name");
  const row = isUuid(categoryId) ? await unique(() => updateCategoryRow({ workspaceId }, actor, categoryId, { ...values, slug }), "A category with this name already exists.") : null;
  if (!row) throw new AppError("not_found", "Category not found.");
}

export async function deleteCategory(actor: Actor, workspaceId: string, categoryId: string) {
  await authorizeAction(actor, workspaceId, "categories.manage");
  const row = isUuid(categoryId) ? await deleteCategoryRow({ workspaceId }, actor, categoryId) : null;
  if (!row) throw new AppError("invalid", "Default categories can be renamed and recolored, but not deleted.");
}

export async function reorderCategories(actor: Actor, workspaceId: string, ids: string[]) {
  await authorizeAction(actor, workspaceId, "categories.manage");
  if (!ids.every(isUuid) || !(await reorderCategoryRows({ workspaceId }, actor, ids))) {
    throw new AppError("conflict", "The categories changed. Reload and try again.");
  }
}

/* ------------------------------------------------------------------ Tags */

const tagName = z.string().trim().min(1, "Name the tag.").max(40, "Keep tags under 40 characters.");

export async function listTags(actor: Actor, workspaceId: string) {
  await authorizeAction(actor, workspaceId, "tags.read");
  return selectTags({ workspaceId });
}

export async function createTag(actor: Actor, workspaceId: string, name: string) {
  await authorizeAction(actor, workspaceId, "tags.manage");
  const value = parse(tagName, name);
  const slug = slugify(value, 40);
  if (!slug) throw new AppError("invalid", "Use letters or numbers.", "name");
  return unique(() => insertTag({ workspaceId }, actor, { name: value, slug }), "A tag with this name already exists.");
}

export async function renameTag(actor: Actor, workspaceId: string, tagId: string, name: string) {
  await authorizeAction(actor, workspaceId, "tags.manage");
  const value = parse(tagName, name);
  const slug = slugify(value, 40);
  if (!slug) throw new AppError("invalid", "Use letters or numbers.", "name");
  const row = isUuid(tagId)
    ? await unique(() => renameTagRow({ workspaceId }, actor, tagId, { name: value, slug }), "A tag with this name exists. Merge them instead.")
    : null;
  if (!row) throw new AppError("not_found", "Tag not found.");
}

export async function mergeTags(actor: Actor, workspaceId: string, sourceId: string, targetId: string) {
  await authorizeAction(actor, workspaceId, "tags.manage");
  if (sourceId === targetId) throw new AppError("invalid", "Pick a different tag to merge into.");
  if (!isUuid(sourceId) || !isUuid(targetId) || !(await mergeTagRows({ workspaceId }, actor, sourceId, targetId))) {
    throw new AppError("not_found", "Tag not found.");
  }
}

export async function deleteTag(actor: Actor, workspaceId: string, tagId: string) {
  await authorizeAction(actor, workspaceId, "tags.manage");
  if (!isUuid(tagId) || !(await deleteTagRow({ workspaceId }, actor, tagId))) throw new AppError("not_found", "Tag not found.");
}

/* ------------------------------------------------------------------ Collections */

const collectionSchema = z.object({
  name: z.string().trim().min(1, "Name the collection.").max(80, "Keep the name under 80 characters."),
  slug: slugField,
  description: z.string().trim().max(400, "Keep the description under 400 characters."),
});

export type CollectionInput = z.input<typeof collectionSchema>;

export async function listCollections(actor: Actor, workspaceId: string) {
  await authorizeAction(actor, workspaceId, "collections.read");
  return selectCollections({ workspaceId });
}

export async function getCollection(actor: Actor, workspaceId: string, collectionId: string) {
  await authorizeAction(actor, workspaceId, "collections.read");
  return isUuid(collectionId) ? selectCollection({ workspaceId }, collectionId) : null;
}

export async function createCollection(actor: Actor, workspaceId: string, input: CollectionInput) {
  await authorizeAction(actor, workspaceId, "collections.manage");
  const values = parse(collectionSchema, input);
  return unique(() => insertCollection({ workspaceId }, actor, values), "Another collection already uses this slug.");
}

export async function updateCollection(actor: Actor, workspaceId: string, collectionId: string, input: CollectionInput) {
  await authorizeAction(actor, workspaceId, "collections.manage");
  const values = parse(collectionSchema, input);
  const row = isUuid(collectionId) ? await unique(() => updateCollectionRow({ workspaceId }, actor, collectionId, values), "Another collection already uses this slug.") : null;
  if (!row) throw new AppError("not_found", "Collection not found.");
}

export async function deleteCollection(actor: Actor, workspaceId: string, collectionId: string) {
  await authorizeAction(actor, workspaceId, "collections.manage");
  if (!isUuid(collectionId) || !(await deleteCollectionRow({ workspaceId }, actor, collectionId))) throw new AppError("not_found", "Collection not found.");
}

export async function addUpdatesToCollection(actor: Actor, workspaceId: string, collectionId: string, updateIds: string[]) {
  await authorizeAction(actor, workspaceId, "collections.manage");
  const ids = parse(z.array(uuid).min(1).max(200), updateIds);
  const added = isUuid(collectionId) ? await addToCollection({ workspaceId }, collectionId, ids) : null;
  if (added === null) throw new AppError("not_found", "Collection not found.");
  return added;
}

export async function removeUpdateFromCollection(actor: Actor, workspaceId: string, collectionId: string, updateId: string) {
  await authorizeAction(actor, workspaceId, "collections.manage");
  if (!isUuid(collectionId) || !isUuid(updateId) || !(await removeFromCollection({ workspaceId }, collectionId, updateId))) {
    throw new AppError("not_found", "Not in this collection.");
  }
}

export async function reorderCollection(actor: Actor, workspaceId: string, collectionId: string, updateIds: string[]) {
  await authorizeAction(actor, workspaceId, "collections.manage");
  if (!isUuid(collectionId) || !updateIds.every(isUuid) || !(await reorderCollectionRows({ workspaceId }, collectionId, updateIds))) {
    throw new AppError("conflict", "The collection changed. Reload and try again.");
  }
}
