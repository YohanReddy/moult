export { contentSlugProblem, slugify } from "@moult/mdx/slug";

/** Subdomains and paths Moult keeps for itself. A workspace can never claim these. */
const RESERVED = new Set([
  "admin", "api", "app", "assets", "auth", "blog", "cdn", "dashboard", "dev", "docs", "help", "mail",
  "moult", "new", "preview", "sign-in", "sign-up", "signin", "signup", "static", "status", "support", "www",
]);

const SLUG = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/** Returns a reason the workspace slug cannot be used, or null when it is valid. */
export function workspaceSlugProblem(slug: string): string | null {
  if (slug.length < 3) return "Use at least 3 characters.";
  if (slug.length > 40) return "Use at most 40 characters.";
  if (!SLUG.test(slug) || slug.includes("--")) return "Use lowercase letters, numbers and single hyphens.";
  if (RESERVED.has(slug)) return "This address is reserved.";
  return null;
}
