/** Subdomains and paths Moult keeps for itself. A workspace can never claim these. */
const RESERVED = new Set([
  "admin", "api", "app", "assets", "auth", "blog", "cdn", "dashboard", "dev", "docs", "help", "mail",
  "moult", "new", "preview", "sign-in", "sign-up", "signin", "signup", "static", "status", "support", "www",
]);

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

/** Returns a reason the workspace slug cannot be used, or null when it is valid. */
export function workspaceSlugProblem(slug: string): string | null {
  if (slug.length < 3) return "Use at least 3 characters.";
  if (slug.length > 40) return "Use at most 40 characters.";
  if (!SLUG.test(slug) || slug.includes("--")) return "Use lowercase letters, numbers and single hyphens.";
  if (RESERVED.has(slug)) return "This address is reserved.";
  return null;
}

export function contentSlugProblem(slug: string): string | null {
  if (slug.length < 1) return "Add a slug.";
  if (slug.length > 80) return "Use at most 80 characters.";
  if (!SLUG.test(slug)) return "Use lowercase letters, numbers and hyphens.";
  return null;
}
