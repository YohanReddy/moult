import { plainText } from "@moult/mdx";
import { getFeedEntries, getTenant } from "@/server/services/site";
import { absoluteUrl } from "@/server/site-url";
import { escapeXml, xmlResponse } from "../feed-xml";

/** The site's RSS feed, or one product's with ?product=<slug>. */
export async function GET(request: Request, { params }: RouteContext<"/sites/[tenantKey]/rss.xml">) {
  const tenant = await getTenant(decodeURIComponent((await params).tenantKey));
  if (!tenant) return new Response("Not found", { status: 404 });
  const productSlug = new URL(request.url).searchParams.get("product");
  const feed = await getFeedEntries(tenant.id, productSlug ? productSlug.slice(0, 100) : null);
  if (!feed) return new Response("Not found", { status: 404 });
  const url = (path: string) => absoluteUrl(tenant.location, path);
  const title = feed.product ? `${tenant.name} Changelog: ${feed.product.name}` : `${tenant.name} Changelog`;
  const self = url(feed.product ? `/rss.xml?product=${encodeURIComponent(feed.product.slug)}` : "/rss.xml");
  const items = feed.items
    .map((update) => {
      const description = update.summary || (update.tree ? plainText(update.tree).slice(0, 400) : "");
      return `    <item>
      <title>${escapeXml(update.title)}</title>
      <link>${escapeXml(url(`/${update.slug}`))}</link>
      <guid isPermaLink="true">${escapeXml(url(`/${update.slug}`))}</guid>
      <pubDate>${update.publishedAt.toUTCString()}</pubDate>
      <category>${escapeXml(update.productName)}</category>${update.categoryName ? `\n      <category>${escapeXml(update.categoryName)}</category>` : ""}
      <description>${escapeXml(description)}</description>
    </item>`;
    })
    .join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(title)}</title>
    <link>${escapeXml(url("/"))}</link>
    <description>${escapeXml(`New features, improvements and fixes from ${tenant.name}.`)}</description>
    <language>en</language>
    <atom:link href="${escapeXml(self)}" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>
`;
  return xmlResponse(body, "application/rss+xml");
}
