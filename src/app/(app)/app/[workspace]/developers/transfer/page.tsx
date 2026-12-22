import type { Metadata } from "next";
import { listProducts } from "@/server/services/taxonomy";
import { requireDeveloper } from "../access";
import { PageHeader } from "../page-header";
import { ExportCard, ImportCard } from "./transfer-cards";

export const metadata: Metadata = { title: "Import and export" };

export default async function TransferPage({ params }: PageProps<"/app/[workspace]/developers/transfer">) {
  const { user, access } = await requireDeveloper((await params).workspace, "/transfer");
  const products = await listProducts(user.id, access.id);
  return (
    <>
      <PageHeader title="Import and export" docs={{ href: "/docs/files", label: "Read about the file format" }}>
        Take your content with you, or bring it in, as plain .mdx files.
      </PageHeader>
      <ExportCard workspaceSlug={access.slug} products={products.map(({ name, slug }) => ({ name, slug }))} />
      <ImportCard workspaceSlug={access.slug} />
    </>
  );
}
