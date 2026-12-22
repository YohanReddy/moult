/** Slugs shared by the app, the importer and the CLI, so a file that validates locally publishes. */
export function slugify(input: string, maxLength = 48) {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/**
 * Paths a public changelog uses, or will use, for its own pages. Update, product, category, tag and
 * collection slugs all live under one site, so none of them may take these.
 */
const RESERVED_CONTENT = new Set([
  "all", "api", "archive", "categories", "category", "collections", "collection", "feed", "new", "page",
  "products", "product", "robots", "rss", "search", "sitemap", "subscribe", "tags", "tag", "unsubscribe",
]);

export function contentSlugProblem(slug: string): string | null {
  if (slug.length < 1) return "Add a slug.";
  if (slug.length > 80) return "Use at most 80 characters.";
  if (!SLUG.test(slug)) return "Use lowercase letters, numbers and hyphens.";
  if (RESERVED_CONTENT.has(slug)) return "This slug is reserved for the changelog's own pages.";
  return null;
}
