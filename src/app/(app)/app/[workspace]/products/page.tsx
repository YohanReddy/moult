import type { Metadata } from "next";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";
import { listProducts } from "@/server/services/taxonomy";
import { ProductsManager } from "./products-manager";

export const metadata: Metadata = { title: "Products" };

export default async function ProductsPage({ params }: PageProps<"/app/[workspace]/products">) {
  const { workspace: slug } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/products`);
  const products = await listProducts(user.id, access.id);
  return (
    <ProductsManager
      workspaceSlug={access.slug}
      canManage={can(access.role, "products.manage", { requireReview: access.requireReview })}
      products={products.map((product) => ({
        id: product.id,
        name: product.name,
        slug: product.slug,
        description: product.description,
        accentColor: product.accentColor,
        visibility: product.visibility,
        isDefault: product.isDefault,
        locked: product.locked,
        archived: Boolean(product.archivedAt),
        logoAssetId: product.logoAssetId,
        logoUrl: product.logoUrl,
      }))}
    />
  );
}
