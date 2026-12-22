import "server-only";
import { and, eq, or, sql } from "drizzle-orm";
import { db } from "../client";
import { categories, products, users, workspaceMembers } from "../schema";
import { withWorkspace } from "../tenant";

/** Finds a product and a category by id or slug, along with the default product. */
export async function selectUpdateRefs(ctx: { workspaceId: string }, refs: { product?: string; category?: string }) {
  return withWorkspace(ctx, async (tx) => {
    const found = await tx
      .select({ id: products.id, isDefault: products.isDefault, matches: sql<boolean>`(${products.id}::text = ${refs.product ?? ""} or ${products.slug} = ${refs.product ?? ""})` })
      .from(products)
      .where(eq(products.workspaceId, ctx.workspaceId));
    const [category] = refs.category
      ? await tx
          .select({ id: categories.id })
          .from(categories)
          .where(and(eq(categories.workspaceId, ctx.workspaceId), or(sql`${categories.id}::text = ${refs.category}`, eq(categories.slug, refs.category))))
      : [];
    const fallback = found.find((product) => product.isDefault);
    if (!fallback) throw new Error("Workspace has no default product");
    return { productId: found.find((product) => product.matches)?.id, categoryId: category?.id, defaultProductId: fallback.id };
  });
}

/** A member by user id or email address. */
export async function selectMemberRef(workspaceId: string, ref: string) {
  const [row] = await db
    .select({ id: users.id })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), or(sql`${users.id}::text = ${ref}`, sql`lower(${users.email}) = lower(${ref})`)))
    .limit(1);
  return row?.id ?? null;
}
