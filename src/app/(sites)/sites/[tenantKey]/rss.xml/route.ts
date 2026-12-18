import { plainText } from "@/lib/mdx";
import { getSiteFeed, getTenant } from "@/server/services/site";
import { tenantBaseUrl } from "@/server/site-url";
import { escapeXml, xmlResponse } from "../feed-xml";

export async function GET(_request: Request, { params }: RouteContext<"/sites/[tenantKey]/rss.xml">) {
  const tenantKey = decodeURIComponent((await params).tenantKey);
  const tenant = await getTenant(tenantKey);
  if (!tenant) return new Response("Not found", { status: 404 });
  const base = tenantBaseUrl(tenantKey);
  const feed = await getSiteFeed(tenant.id);
  const items = feed
    .slice(0, 50)
    .map((update) => {
      const description = update.summary || (update.tree ? plainText(update.tree).slice(0, 400) : "");
      return `    <item>
      <title>${escapeXml(update.title)}</title>
      <link>${base}/${update.slug}</link>
      <guid isPermaLink="true">${base}/${update.slug}</guid>
      ${update.publishedAt ? `<pubDate>${update.publishedAt.toUTCString()}</pubDate>` : ""}
      <category>${escapeXml(update.productName)}</category>
      <description>${escapeXml(description)}</description>
    </item>`;
    })
    .join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(`${tenant.name} Changelog`)}</title>
    <link>${base}</link>
    <description>${escapeXml(`New features, improvements and fixes from ${tenant.name}.`)}</description>
    <language>en</language>
    <atom:link href="${base}/rss.xml" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>
`;
  return xmlResponse(body, "application/rss+xml");
}
