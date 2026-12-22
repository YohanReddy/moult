import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SubscribeForm } from "@/components/site/subscribe-form";
import { getSubscribeInfo } from "@/server/services/site";
import { subscribeMessage } from "@/server/subscribe-forms";
import { loadSite } from "../data";
import { SubscribeShell } from "./shell";

/** Site pages block on cached reads rather than streaming a skeleton (see the layout). */
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/sites/[tenantKey]/subscribe">): Promise<Metadata> {
  const { tenant, absolute } = await loadSite((await params).tenantKey);
  return { title: "Subscribe by email", description: `Get updates from ${tenant.name} by email.`, alternates: { canonical: absolute("/subscribe") } };
}

export default async function SubscribePage({ params, searchParams }: PageProps<"/sites/[tenantKey]/subscribe">) {
  const { tenant, href } = await loadSite((await params).tenantKey);
  const info = await getSubscribeInfo(tenant.id);
  if (!info) notFound();
  const { state } = await searchParams;
  const message = subscribeMessage(typeof state === "string" ? state : undefined);
  return (
    <SubscribeShell title={`Updates from ${info.name}, by email`}>
      <SubscribeForm
        action={href("/subscribe/submit")}
        products={info.products}
        statement={info.statement.text}
        privacyPolicyUrl={info.privacyPolicyUrl}
        initial={message ? { ok: message.state === "sent", text: message.text } : null}
        pickerOpen
      />
    </SubscribeShell>
  );
}
