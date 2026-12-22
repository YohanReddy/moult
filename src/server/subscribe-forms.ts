import "server-only";
import { after } from "next/server";
import { z } from "zod";
import { clientAddress, peekRateLimit, rateLimit } from "@/server/ratelimit";
import { readBody } from "@/server/read-body";
import { keyedHash } from "@/server/secrets";
import { getSubscribeInfo, getTenant, type SiteTenant } from "@/server/services/site";
import { confirmSubscription, hasRoomForSubscribers, requestSubscription, savePreferences, subscribeSchema, unsubscribe, type LinkProblem } from "@/server/services/subscriptions";
import { absoluteUrl } from "@/server/site-url";

/*
 * The endpoints behind the subscription forms. They work without JavaScript: a plain form post is
 * answered with a redirect to a page that says what happened, a scripted one with JSON. Nothing
 * here reads a cookie, so there is no session another site could ride on.
 */

type Params = { params: Promise<{ tenantKey: string }> };

const MAX_BYTES = 16 * 1024;
/** The widget posts from the customer's own pages. */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST, OPTIONS", "access-control-max-age": "86400" };

const loadTenant = async ({ params }: Params) => getTenant(decodeURIComponent((await params).tenantKey));
const goTo = (tenant: SiteTenant, path: string) => new Response(null, { status: 303, headers: { location: absoluteUrl(tenant.location, path), "cache-control": "no-store" } });
const missing = () => new Response("Not found", { status: 404 });

/** A form or JSON body as plain values, or null when it is neither or too large. */
async function readForm(request: Request): Promise<{ values: Record<string, unknown>; json: boolean } | null> {
  const body = (await readBody(request, MAX_BYTES))?.toString("utf8");
  if (body === undefined) return null;
  if (request.headers.get("content-type")?.includes("application/json")) {
    try {
      const values: unknown = JSON.parse(body);
      return values && typeof values === "object" && !Array.isArray(values) ? { values: values as Record<string, unknown>, json: true } : null;
    } catch {
      return null;
    }
  }
  const form = new URLSearchParams(body);
  const products = form.getAll("products");
  return { values: { ...Object.fromEntries(form), products: form.get("scope") === "all" ? [] : products }, json: false };
}

/* ------------------------------------------------------------------ Subscribe */

const messages = {
  sent: "Check your inbox. We sent you a link to confirm your subscription.",
  invalid: "Enter a valid email address.",
  full: "This list isn’t taking new subscribers right now.",
  limited: "Too many attempts. Try again in a little while.",
} as const;
export type SubscribeState = keyof typeof messages;
export const subscribeMessage = (state: string | undefined) => (state && state in messages ? { state: state as SubscribeState, text: messages[state as SubscribeState] } : null);

/** Gives everyone the same answer, whatever is known about the address (see requestSubscription). */
export async function handleSubscribe(request: Request, context: Params) {
  const tenant = await loadTenant(context);
  if (!tenant || !(await getSubscribeInfo(tenant.id))) return missing();
  const form = await readForm(request);
  const answer = (state: SubscribeState, status: number) =>
    form?.json ? Response.json({ ok: state === "sent", message: messages[state] }, { status, headers: { ...CORS, "cache-control": "no-store" } }) : goTo(tenant, `/subscribe?state=${state}`);

  if (!(await rateLimit("subscribe", clientAddress(request.headers))).ok) return answer("limited", 429);
  const parsed = form ? subscribeSchema.safeParse(form.values) : null;
  if (!parsed?.success) return answer("invalid", 422);
  const { email, products, source, website } = parsed.data;
  // A bot filled in the field people cannot see. Let it think it worked.
  if (website) return answer("sent", 202);
  // The same for every address, so it says nothing about who is subscribed.
  if (!(await hasRoomForSubscribers(tenant.id))) return answer("full", 409);
  if (!(await rateLimit("subscribe_email", keyedHash("subscribe-limit", `${tenant.id}:${email}`))).ok) return answer("limited", 429);
  after(async () => {
    try {
      await requestSubscription(tenant.id, { email, products, source });
    } catch (error) {
      console.error("[subscribe] could not handle a request", error);
    }
  });
  return answer("sent", 202);
}

export const handleSubscribePreflight = () => new Response(null, { status: 204, headers: CORS });

/* ------------------------------------------------------------------ Links from emails */

/** Runs a change allowed by a signed link. Repeated bad links from one address are cut off. */
async function withLink(request: Request, tenant: SiteTenant, page: string, run: (token: string, values: Record<string, unknown>) => Promise<LinkProblem | "no_products" | null>, done = "") {
  const address = clientAddress(request.headers);
  if (!(await peekRateLimit("email_link_failure", address)).ok) return new Response("Too many attempts. Try again in a minute.", { status: 429 });
  const form = await readForm(request);
  const token = z.string().max(1000).catch("").parse(form?.values.token);
  const problem = await run(token, form?.values ?? {});
  if (problem === "invalid") await rateLimit("email_link_failure", address);
  const note = problem === "no_products" ? "&state=no_products" : problem ? "" : done;
  return goTo(tenant, `${page}?token=${encodeURIComponent(token)}${note}`);
}

export async function handleConfirm(request: Request, context: Params) {
  const tenant = await loadTenant(context);
  if (!tenant) return missing();
  return withLink(request, tenant, "/subscribe/confirm", (token) => confirmSubscription(tenant.id, token, clientAddress(request.headers)));
}

const preferencesSchema = z.object({ scope: z.enum(["all", "some"]).catch("some"), products: z.array(z.uuid()).max(100).catch([]) });

export async function handlePreferences(request: Request, context: Params) {
  const tenant = await loadTenant(context);
  if (!tenant) return missing();
  return withLink(
    request,
    tenant,
    "/subscribe/preferences",
    (token, values) => {
      if (values.action === "unsubscribe") return unsubscribe(tenant.id, token);
      const { scope, products } = preferencesSchema.parse(values);
      return savePreferences(tenant.id, token, { all: scope === "all", products });
    },
    "&state=saved",
  );
}

/** One-click unsubscribe (RFC 8058): mail apps post here themselves. The token is in the address. */
export async function handleOneClickUnsubscribe(request: Request, context: Params) {
  const tenant = await loadTenant(context);
  if (!tenant) return missing();
  const address = clientAddress(request.headers);
  if (!(await peekRateLimit("email_link_failure", address)).ok) return new Response(null, { status: 429 });
  const problem = await unsubscribe(tenant.id, new URL(request.url).searchParams.get("token") ?? undefined);
  if (!problem) return new Response(null, { status: 200 });
  await rateLimit("email_link_failure", address);
  return new Response(null, { status: 400 });
}

/** Someone opened the link instead. Mail scanners do too, so this only leads to a page with a button. */
export async function handleUnsubscribeLink(request: Request, context: Params) {
  const tenant = await loadTenant(context);
  if (!tenant) return missing();
  const token = new URL(request.url).searchParams.get("token") ?? "";
  return goTo(tenant, `/subscribe/preferences?token=${encodeURIComponent(token)}&state=leaving`);
}
