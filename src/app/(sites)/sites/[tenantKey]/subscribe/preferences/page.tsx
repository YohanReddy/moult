import type { Metadata } from "next";
import { io } from "next/cache";
import { ProductPicker, siteButton } from "@/components/site/subscribe-form";
import { getSubscribeInfo } from "@/server/services/site";
import { openPreferences } from "@/server/services/subscriptions";
import { loadSite } from "../../data";
import { LinkProblemPage, SubscribeShell } from "../shell";

export const instant = false;

export const metadata: Metadata = { title: "Email preferences", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function PreferencesPage({ params, searchParams }: PageProps<"/sites/[tenantKey]/subscribe/preferences">) {
  const { tenant, href } = await loadSite((await params).tenantKey);
  const query = await searchParams;
  const token = typeof query.token === "string" ? query.token : "";
  const info = await getSubscribeInfo(tenant.id);
  const subscribeHref = info ? href("/subscribe") : null;
  // The link is checked against the clock, so never prerender from here on.
  await io();
  const link = await openPreferences(tenant.id, token);
  if ("problem" in link) return <LinkProblemPage problem={link.problem} subscribeHref={subscribeHref} />;

  const name = info?.name ?? tenant.name;
  if (link.status !== "active") {
    return (
      <SubscribeShell title="You’re not subscribed">
        <p className="text-fg-muted">
          {link.email} gets no updates from {name}.
        </p>
        {subscribeHref && link.status !== "bounced" && link.status !== "complained" ? (
          <p>
            <a href={subscribeHref} className="font-medium text-accent-text hover:underline">
              Subscribe again
            </a>
          </p>
        ) : null}
      </SubscribeShell>
    );
  }

  const action = href("/subscribe/preferences/submit");
  const leaving = query.state === "leaving";
  const unsubscribe = (
    <form action={action} method="post" className="flex flex-col items-start gap-3">
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="action" value="unsubscribe" />
      <button type="submit" className={leaving ? siteButton : "h-10 rounded-md border border-border-strong px-4 text-base font-medium hover:bg-subtle"}>
        {leaving ? "Unsubscribe" : "Unsubscribe from everything"}
      </button>
    </form>
  );
  const products =
    link.products.length > 1 ? (
      <form action={action} method="post" className="flex flex-col items-start gap-4">
        <input type="hidden" name="token" value={token} />
        <ProductPicker products={link.products} all={link.allProducts && query.state !== "no_products"} selected={link.productIds} />
        {query.state === "no_products" ? (
          <p role="alert" className="text-sm font-medium text-danger-text">
            Choose at least one product, or unsubscribe.
          </p>
        ) : null}
        <button type="submit" className={leaving ? "h-10 rounded-md border border-border-strong px-4 text-base font-medium hover:bg-subtle" : siteButton}>
          Save
        </button>
      </form>
    ) : null;

  return (
    <SubscribeShell title={leaving ? `Unsubscribe from ${name}?` : "Email preferences"}>
      <p className="text-fg-muted">
        {leaving ? `${link.email} will get no more updates.` : `${link.email} gets an email when ${name} publishes an update.`}
      </p>
      {query.state === "saved" ? (
        <p role="status" className="w-fit rounded-lg bg-success-subtle px-4 py-3 text-base text-success-subtle-fg">
          Saved.
        </p>
      ) : null}
      {leaving ? unsubscribe : products}
      {products ? <hr className="border-border" /> : null}
      {leaving ? (
        products ? (
          <>
            <p className="text-fg-muted">Or get fewer emails:</p>
            {products}
          </>
        ) : null
      ) : (
        unsubscribe
      )}
    </SubscribeShell>
  );
}
