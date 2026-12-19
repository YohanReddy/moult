"use server";

import { refresh, updateTag } from "next/cache";
import { actionContext } from "@/server/auth/session";
import { siteTag } from "@/server/cache-tags";
import { toResult } from "@/server/errors";
import {
  addUpdatesToCollection,
  archiveProduct,
  createCategory,
  createCollection,
  createProduct,
  deleteCategory,
  deleteCollection,
  deleteProduct,
  deleteTag,
  mergeTags,
  removeUpdateFromCollection,
  renameTag,
  reorderCategories,
  reorderCollection,
  setDefaultProduct,
  updateCategory,
  updateCollection,
  updateProduct,
  type CollectionInput,
  type ProductInput,
} from "@/server/services/taxonomy";

/**
 * Products, categories, tags and collections all show on the public site (names, filters,
 * related updates, collection pages), so changing any of them invalidates it.
 */
async function run<T>(workspaceSlug: string, fn: (userId: string, workspaceId: string) => Promise<T>, opts: { site?: boolean } = {}) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    const value = await fn(user.id, access.id);
    if (opts.site) updateTag(siteTag(access.id));
    refresh();
    return value;
  });
}

export async function createProductAction(ws: string, input: ProductInput) {
  return run(ws, async (u, w) => (await createProduct(u, w, input)).id, { site: true });
}
export async function updateProductAction(ws: string, id: string, input: ProductInput) {
  return run(ws, (u, w) => updateProduct(u, w, id, input), { site: true });
}
export async function archiveProductAction(ws: string, id: string, archived: boolean) {
  return run(ws, (u, w) => archiveProduct(u, w, id, archived), { site: true });
}
export async function setDefaultProductAction(ws: string, id: string) {
  return run(ws, (u, w) => setDefaultProduct(u, w, id), { site: true });
}
export async function deleteProductAction(ws: string, id: string) {
  return run(ws, (u, w) => deleteProduct(u, w, id), { site: true });
}

export async function createCategoryAction(ws: string, input: { name: string; color: string }) {
  return run(ws, async (u, w) => (await createCategory(u, w, input as Parameters<typeof createCategory>[2])).id, { site: true });
}
export async function updateCategoryAction(ws: string, id: string, input: { name: string; color: string }) {
  return run(ws, (u, w) => updateCategory(u, w, id, input as Parameters<typeof updateCategory>[3]), { site: true });
}
export async function deleteCategoryAction(ws: string, id: string) {
  return run(ws, (u, w) => deleteCategory(u, w, id), { site: true });
}
export async function reorderCategoriesAction(ws: string, ids: string[]) {
  return run(ws, (u, w) => reorderCategories(u, w, ids), { site: true });
}

export async function renameTagAction(ws: string, id: string, name: string) {
  return run(ws, (u, w) => renameTag(u, w, id, name), { site: true });
}
export async function mergeTagsAction(ws: string, sourceId: string, targetId: string) {
  return run(ws, (u, w) => mergeTags(u, w, sourceId, targetId), { site: true });
}
export async function deleteTagAction(ws: string, id: string) {
  return run(ws, (u, w) => deleteTag(u, w, id), { site: true });
}

export async function createCollectionAction(ws: string, input: CollectionInput) {
  return run(ws, async (u, w) => (await createCollection(u, w, input)).id, { site: true });
}
export async function updateCollectionAction(ws: string, id: string, input: CollectionInput) {
  return run(ws, (u, w) => updateCollection(u, w, id, input), { site: true });
}
export async function deleteCollectionAction(ws: string, id: string) {
  return run(ws, (u, w) => deleteCollection(u, w, id), { site: true });
}
export async function addToCollectionAction(ws: string, id: string, updateIds: string[]) {
  return run(ws, (u, w) => addUpdatesToCollection(u, w, id, updateIds), { site: true });
}
export async function removeFromCollectionAction(ws: string, id: string, updateId: string) {
  return run(ws, (u, w) => removeUpdateFromCollection(u, w, id, updateId), { site: true });
}
export async function reorderCollectionAction(ws: string, id: string, updateIds: string[]) {
  return run(ws, (u, w) => reorderCollection(u, w, id, updateIds), { site: true });
}
