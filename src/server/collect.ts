import "server-only";
import { clientAddress, rateLimit } from "@/server/ratelimit";
import { readBody } from "@/server/read-body";
import { recordVisit } from "@/server/services/analytics";
import { getTenant } from "@/server/services/site";
import { siteHost } from "@/server/site-url";

const MAX_BYTES = 4 * 1024;

/**
 * Where public sites and the widget report visits (D57). The answer is always the same and says
 * nothing about what was counted. The visitor's address is used for the limit and the daily hash,
 * then dropped.
 */
export async function handleCollect(request: Request, tenantKey: string) {
  const done = (status = 204) => new Response(null, { status, headers: { "cache-control": "no-store", "access-control-allow-origin": "*" } });
  const { headers } = request;
  // The page checks these too. Here they cover anything that did not.
  if (headers.get("dnt") === "1" || headers.get("sec-gpc") === "1") return done();
  const address = clientAddress(headers);
  if (!(await rateLimit("collect", address)).ok) return done(429);
  const tenant = await getTenant(tenantKey);
  if (!tenant) return done(404);
  const body = (await readBody(request, MAX_BYTES))?.toString("utf8");
  let report: unknown;
  try {
    report = JSON.parse(body ?? "");
  } catch {
    return done();
  }
  const siteHosts = [new URL(tenant.location.origin).hostname, siteHost(tenant.slug).split(":")[0]];
  await recordVisit(tenant.id, report, { address, userAgent: (headers.get("user-agent") ?? "").slice(0, 500), country: headers.get("x-vercel-ip-country"), siteHosts });
  return done();
}
