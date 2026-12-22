import type { Metadata } from "next";
import { io } from "next/cache";
import { siteButton } from "@/components/site/subscribe-form";
import { getSubscribeInfo } from "@/server/services/site";
import { openConfirmLink } from "@/server/services/subscriptions";
import { loadSite } from "../../data";
import { LinkProblemPage, SubscribeShell } from "../shell";

export const instant = false;

// The address holds a personal link: keep it out of search and out of the Referer header.
export const metadata: Metadata = { title: "Confirm your subscription", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function ConfirmPage({ params, searchParams }: PageProps<"/sites/[tenantKey]/subscribe/confirm">) {
  const { tenant, href } = await loadSite((await params).tenantKey);
  const raw = (await searchParams).token;
  const token = typeof raw === "string" ? raw : "";
  // The link is checked against the clock, so never prerender from here on.
  await io();
  const link = await openConfirmLink(tenant.id, token);
  if (link.problem !== undefined) return <LinkProblemPage problem={link.problem} subscribeHref={(await getSubscribeInfo(tenant.id)) ? href("/subscribe") : null} />;

  const topic = link.products.length ? `about ${new Intl.ListFormat("en").format(link.products)}` : null;
  if (link.active) {
    return (
      <SubscribeShell title="You’re subscribed">
        <p className="text-fg-muted">
          {link.email} gets an email when {link.info.name} publishes an update{topic ? ` ${topic}` : ""}.
        </p>
        <p className="flex flex-wrap gap-x-5 gap-y-2 font-medium">
          <a href={href("/")} className="text-accent-text hover:underline">
            Read the latest updates
          </a>
          <a href={href(`/subscribe/preferences?token=${link.manageToken}`)} className="text-accent-text hover:underline">
            Email preferences
          </a>
        </p>
      </SubscribeShell>
    );
  }
  return (
    <SubscribeShell title={`Get updates from ${link.info.name}?`}>
      <p className="text-fg-muted">
        Confirm that {link.email} should get updates{topic ? ` ${topic}` : ""}.
      </p>
      <form action={href("/subscribe/confirm/submit")} method="post">
        <input type="hidden" name="token" value={token} />
        <button type="submit" className={siteButton}>
          Confirm subscription
        </button>
      </form>
      <p className="text-sm text-fg-subtle">
        {link.info.statement.text}
        {link.info.privacyPolicyUrl ? (
          <>
            {" "}
            <a href={link.info.privacyPolicyUrl} className="text-fg-muted underline underline-offset-2 hover:text-fg">
              Privacy policy
            </a>
          </>
        ) : null}
      </p>
    </SubscribeShell>
  );
}
