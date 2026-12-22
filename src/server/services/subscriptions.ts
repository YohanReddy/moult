import "server-only";
import { z } from "zod";
import { consentStatement } from "@/lib/consent";
import { DEFAULT_ACCENT, accentPalette } from "@/lib/tokens/contrast";
import { selectEmailSettings } from "@/server/db/queries/email-settings";
import { selectSubscribableProducts, selectTenantById } from "@/server/db/queries/site";
import {
  confirmSubscriber,
  purgeUnconfirmed,
  recordSubscribeRequest,
  selectSubscription,
  unsubscribeSubscriber,
  updateSubscriptionProducts,
  type Consent,
  type ProductChoice,
} from "@/server/db/queries/subscribers";
import { selectAllWorkspaceIds } from "@/server/db/queries/workspaces";
import { sendEmail, senderAddress } from "@/server/email";
import { renderAlreadySubscribedEmail, renderConfirmEmail, type EmailBrand } from "@/server/email/templates";
import { CONFIRM_TTL_MS, readEmailToken, signEmailToken } from "@/server/email/tokens";
import { assertWithinPlan } from "@/server/billing/entitlements";
import { AppError } from "@/server/errors";
import { keyedHash } from "@/server/secrets";
import { absoluteUrl, siteLocation } from "@/server/site-url";
import { trackingAvailable } from "./email-settings";
import { getThemeForEmail } from "./theme";

/*
 * What readers do: subscribe, confirm, change what they get, leave. There is no login. Every step
 * after the first is allowed by a signed link that only the owner of the address receives.
 */

export async function loadSubscribeInfo(workspaceId: string) {
  const settings = await selectEmailSettings({ workspaceId });
  if (!settings) return null;
  return {
    name: settings.senderName,
    statement: consentStatement(settings.senderName, settings.tracking && trackingAvailable),
    tracking: settings.tracking && trackingAvailable,
    privacyPolicyUrl: settings.privacyPolicyUrl,
    privacyPolicyVersion: settings.privacyPolicyVersion,
    products: await selectSubscribableProducts(workspaceId),
  };
}

export type SubscribeInfo = NonNullable<Awaited<ReturnType<typeof loadSubscribeInfo>>>;

/** The look and address of a workspace's emails, and the site its links lead to. */
export async function loadEmailBrand(workspaceId: string, sender: { name: string; postalAddress: string }) {
  const tenant = await selectTenantById(workspaceId);
  if (!tenant) throw new Error("Workspace not found");
  const location = siteLocation(tenant);
  const { accentColor, logo } = await getThemeForEmail(workspaceId);
  const palette = accentPalette(accentColor ?? DEFAULT_ACCENT, "light");
  const brand: EmailBrand = {
    ...sender,
    // The readable variant everywhere: the same color has to work for links and for the button.
    accent: palette.accentText,
    accentFg: accentPalette(palette.accentText, "light").accentFg,
    logo,
    siteUrl: absoluteUrl(location, "/"),
  };
  return { brand, location, url: (path: string) => absoluteUrl(location, path) };
}

/* ------------------------------------------------------------------ Subscribe */

export const subscribeSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  // Empty means everything.
  products: z.array(z.uuid()).max(100).default([]),
  source: z.enum(["page", "widget"]).default("page"),
  /** The honeypot: hidden from people, filled in by bots. */
  website: z.string().max(1000).default(""),
});

/** Whether the plan covers one more subscriber. Readers are told the list is closed, not why. */
export async function hasRoomForSubscribers(workspaceId: string) {
  try {
    await assertWithinPlan("add_subscriber", workspaceId);
    return true;
  } catch (error) {
    if (error instanceof AppError) return false;
    throw error;
  }
}

/** Keeps only products people may choose. Null, meaning everything, also covers products added later. */
function productChoice(chosen: string[], available: { id: string }[]): ProductChoice {
  const valid = available.filter((product) => chosen.includes(product.id)).map((product) => product.id);
  return valid.length ? valid : null;
}

/**
 * Handles a filled-in form after the visitor already has their answer, so neither the answer nor
 * its timing says whether the address is known. Mail goes only to the address itself.
 */
export async function requestSubscription(workspaceId: string, input: { email: string; products: string[]; source: "page" | "widget" }) {
  const settings = await selectEmailSettings({ workspaceId });
  if (!settings) return;
  const available = await selectSubscribableProducts(workspaceId);
  const choice = productChoice(input.products, available);
  const row = await recordSubscribeRequest({ workspaceId }, input.email, choice);
  if (!row || row.status === "bounced" || row.status === "complained") return;

  const { brand, url } = await loadEmailBrand(workspaceId, { name: settings.senderName, postalAddress: settings.postalAddress });
  const common = { to: input.email, from: senderAddress(settings.senderName), replyTo: settings.replyTo, tags: { workspace: workspaceId, subscriber: row.id } };
  const { unsubscribeUrl, preferencesUrl, headers } = subscriberLinks(url, signEmailToken({ k: "manage", w: workspaceId, s: row.id }));
  if (row.status === "active") {
    await sendEmail({ ...common, subject: `You’re already subscribed to ${settings.senderName}`, headers, ...(await renderAlreadySubscribedEmail(brand, { preferencesUrl, unsubscribeUrl })) });
    return;
  }
  const token = signEmailToken({ k: "confirm", w: workspaceId, s: row.id, t: Date.now(), from: input.source });
  const names = available.filter((product) => choice?.includes(product.id)).map((product) => product.name);
  await sendEmail({
    ...common,
    subject: `Confirm your subscription to ${settings.senderName}`,
    headers,
    ...(await renderConfirmEmail(brand, { url: url(`/subscribe/confirm?token=${token}`), unsubscribeUrl, products: names, days: CONFIRM_TTL_MS / 86_400_000 })),
  });
}

/** The links every email to a subscriber carries, in the text and in the headers mail apps read (RFC 8058). */
export function subscriberLinks(url: (path: string) => string, token: string) {
  const unsubscribeUrl = url(`/unsubscribe?token=${token}`);
  return {
    unsubscribeUrl,
    preferencesUrl: url(`/subscribe/preferences?token=${token}`),
    headers: { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}

/* ------------------------------------------------------------------ Links */

export type LinkProblem = "invalid" | "expired" | "gone" | "full" | "test";

/** Everything the confirmation page needs. Opening it changes nothing: mail scanners open links too. */
export async function openConfirmLink(workspaceId: string, raw: string | undefined): Promise<{ problem: LinkProblem } | { problem?: undefined; info: SubscribeInfo; email: string; active: boolean; products: string[]; manageToken: string }> {
  const token = readEmailToken(raw, workspaceId);
  if (token === "expired") return { problem: "expired" };
  if (typeof token === "string" || token.k !== "confirm") return { problem: "invalid" };
  const [info, subscription] = await Promise.all([loadSubscribeInfo(workspaceId), selectSubscription({ workspaceId }, token.s)]);
  if (!info || !subscription || subscription.status === "bounced" || subscription.status === "complained") return { problem: "gone" };
  if (subscription.status !== "active" && subscription.unsubscribedAt && subscription.unsubscribedAt.getTime() >= token.t) return { problem: "expired" };
  return {
    info,
    email: maskEmail(subscription.email),
    active: subscription.status === "active",
    products: subscription.allProducts ? [] : info.products.filter((product) => subscription.productIds.includes(product.id)).map((product) => product.name),
    manageToken: signEmailToken({ k: "manage", w: workspaceId, s: token.s }),
  };
}

/** Activates the subscription and stores the consent. Returns why not, or null. */
export async function confirmSubscription(workspaceId: string, raw: string | undefined, address: string): Promise<LinkProblem | null> {
  const token = readEmailToken(raw, workspaceId);
  if (token === "expired") return "expired";
  if (typeof token === "string" || token.k !== "confirm") return "invalid";
  const info = await loadSubscribeInfo(workspaceId);
  if (!info) return "gone";
  const subscription = await selectSubscription({ workspaceId }, token.s);
  if (subscription?.status !== "active" && !(await hasRoomForSubscribers(workspaceId))) return "full";
  const consent: Consent = {
    ipHash: keyedHash(`consent-ip:${workspaceId}`, address),
    source: token.from,
    consentVersion: info.statement.version,
    consentText: info.statement.text,
    privacyPolicyUrl: info.privacyPolicyUrl,
    privacyPolicyVersion: info.privacyPolicyVersion,
  };
  const outcome = await confirmSubscriber({ workspaceId }, token.s, new Date(token.t), consent, info.tracking);
  return outcome === "gone" || outcome === "expired" ? outcome : null;
}

function readManageToken(workspaceId: string, raw: string | undefined): { id: string } | { problem: LinkProblem } {
  const token = readEmailToken(raw, workspaceId);
  if (typeof token === "string" || token.k === "confirm") return { problem: "invalid" };
  return token.k === "test" ? { problem: "test" } : { id: token.s };
}

export async function openPreferences(workspaceId: string, raw: string | undefined) {
  const link = readManageToken(workspaceId, raw);
  if ("problem" in link) return link;
  const [subscription, products] = await Promise.all([selectSubscription({ workspaceId }, link.id), selectSubscribableProducts(workspaceId)]);
  if (!subscription) return { problem: "gone" as const };
  return { email: maskEmail(subscription.email), status: subscription.status, allProducts: subscription.allProducts, productIds: subscription.productIds, products };
}

export async function savePreferences(workspaceId: string, raw: string | undefined, input: { all: boolean; products: string[] }): Promise<LinkProblem | "no_products" | null> {
  const link = readManageToken(workspaceId, raw);
  if ("problem" in link) return link.problem;
  const available = await selectSubscribableProducts(workspaceId);
  const choice = input.all ? null : productChoice(input.products, available);
  if (!input.all && !choice) return "no_products";
  return (await updateSubscriptionProducts({ workspaceId }, link.id, choice)) ? null : "gone";
}

/** Unsubscribing twice, or after being removed, is still a success: the person gets no more email. */
export async function unsubscribe(workspaceId: string, raw: string | undefined): Promise<LinkProblem | null> {
  const link = readManageToken(workspaceId, raw);
  if ("problem" in link) return link.problem === "test" ? null : link.problem;
  await unsubscribeSubscriber({ workspaceId }, link.id);
  return null;
}

/** Links travel with forwarded emails, so their pages show only enough of the address to recognize it. */
function maskEmail(email: string) {
  const at = email.lastIndexOf("@");
  return `${email.slice(0, 1)}•••${email.slice(at)}`;
}

/** Deletes requests nobody confirmed while their link still worked. */
export async function purgeUnconfirmedSubscribers(now: Date) {
  for (const workspaceId of await selectAllWorkspaceIds()) await purgeUnconfirmed({ workspaceId }, new Date(now.getTime() - CONFIRM_TTL_MS));
}
