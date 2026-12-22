import type { Metadata } from "next";
import Link from "next/link";
import { getEmailSettings } from "@/server/services/email-settings";
import { browseSubscribers, getSubscriberCounts } from "@/server/services/subscribers";
import { listProducts } from "@/server/services/taxonomy";
import { readQuery, requireSubscriberAccess } from "./access";
import { SubscriberList } from "./subscriber-list";

export const metadata: Metadata = { title: "Subscribers" };

export default async function SubscribersPage({ params, searchParams }: PageProps<"/app/[workspace]/subscribers">) {
  const { user, access } = await requireSubscriberAccess((await params).workspace);
  const query = readQuery(await searchParams);
  const [page, counts, products, settings] = await Promise.all([
    browseSubscribers(user.id, access.id, query),
    getSubscriberCounts(user.id, access.id),
    listProducts(user.id, access.id),
    getEmailSettings(user.id, access.id),
  ]);
  return (
    <>
      <div className="flex flex-col gap-0.5">
        <h1 className="text-lg font-semibold tracking-tight">Subscribers</h1>
        <p className="text-sm text-fg-muted">People who asked for your updates by email and confirmed it.</p>
      </div>
      {settings ? null : (
        <p className="rounded-lg border bg-warning-subtle px-4 py-3 text-sm text-warning-subtle-fg">
          Nobody can subscribe yet.{" "}
          <Link href={`/app/${access.slug}/settings#email`} className="font-medium underline underline-offset-2">
            Add your sender details
          </Link>{" "}
          to show the subscribe form on your changelog and in the widget.
        </p>
      )}
      <SubscriberList
        workspaceSlug={access.slug}
        query={query}
        counts={counts}
        nextCursor={page.nextCursor}
        products={products.map(({ id, name }) => ({ id, name }))}
        subscribers={page.items.map((row) => ({
          id: row.id,
          email: row.email,
          status: row.status,
          products: row.allProducts ? "All products" : row.products.join(", ") || "None",
          confirmedAt: row.confirmedAt?.toISOString() ?? null,
          createdAt: row.createdAt.toISOString(),
        }))}
      />
    </>
  );
}
