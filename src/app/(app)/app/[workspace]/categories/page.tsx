import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";
import { listCategories } from "@/server/services/taxonomy";
import { CategoriesManager } from "./categories-manager";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage({ params }: PageProps<"/app/[workspace]/categories">) {
  const { workspace: slug } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/categories`);
  const categories = await listCategories(user.id, access.id);
  return (
    <CategoriesManager
      workspaceSlug={access.slug}
      canManage={can(access.role, "categories.manage", { requireReview: access.requireReview })}
      categories={categories.map(({ id, name, color, defaultKey, updateCount }) => ({ id, name, color, builtIn: defaultKey !== null, updateCount }))}
    />
  );
}
