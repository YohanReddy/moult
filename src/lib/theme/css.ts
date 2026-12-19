import postcss, { type AtRule, type ChildNode, type Container, type Declaration, type Rule } from "postcss";

/*
 * Custom CSS for public themes (CLAUDE.md, Content and MDX safety). The input is parsed, never
 * pattern-matched as text, and every node is checked against an allowlist:
 * - at-rules: only @media, @supports and @keyframes (no @import, @font-face, @charset, @namespace),
 * - no url(), image-set(), expression(), javascript:, behavior or -moz-binding anywhere,
 * - no backslash escapes (they can spell any of the above), no "<" (it could close the style tag),
 * - a size limit.
 * Every selector is then scoped under the theme root, so custom CSS cannot restyle anything outside
 * the public site frame. The output is re-serialized from the checked tree. It is rendered inline,
 * under a CSP that allows no external styles, fonts or images (defense in depth).
 */

export const CUSTOM_CSS_MAX_BYTES = 20_000;
export const THEME_ROOT = "[data-moult-theme]";

const ALLOWED_AT_RULES = new Set(["media", "supports", "keyframes"]);
const FORBIDDEN_VALUE = /url\s*\(|image-set\s*\(|image\s*\(|expression\s*\(|javascript:|vbscript:|data:|@import/i;
const FORBIDDEN_PROPERTY = /^(behavior|-moz-binding|-ms-behavior)$/i;
const ROOT_SELECTOR = /^(:root|html|body)(?=$|[\s.#:[>+~])/i;

export type CssResult = { ok: true; css: string } | { ok: false; error: string; line?: number };

function fail(error: string, node?: ChildNode | Declaration): CssResult {
  return { ok: false, error, line: node?.source?.start?.line };
}

function scopeSelector(selector: string): string {
  const trimmed = selector.trim();
  if (ROOT_SELECTOR.test(trimmed)) return trimmed.replace(ROOT_SELECTOR, THEME_ROOT);
  return `${THEME_ROOT} ${trimmed}`;
}

function check(container: Container, insideKeyframes: boolean): CssResult | null {
  for (const node of container.nodes ?? []) {
    if (node.type === "comment") continue;
    if (node.type === "atrule") {
      const rule = node as AtRule;
      const name = rule.name.toLowerCase();
      if (!ALLOWED_AT_RULES.has(name)) return fail(`@${rule.name} is not allowed.`, rule);
      if (FORBIDDEN_VALUE.test(rule.params)) return fail(`@${rule.name} uses something that is not allowed.`, rule);
      const nested = check(rule, name === "keyframes");
      if (nested) return nested;
      continue;
    }
    if (node.type === "rule") {
      const rule = node as Rule;
      if (!insideKeyframes) rule.selectors = rule.selectors.map(scopeSelector);
      const nested = check(rule, false);
      if (nested) return nested;
      continue;
    }
    if (node.type === "decl") {
      const decl = node as Declaration;
      if (container.type === "root") return fail("Declarations must be inside a rule.", decl);
      if (FORBIDDEN_PROPERTY.test(decl.prop)) return fail(`${decl.prop} is not allowed.`, decl);
      if (FORBIDDEN_VALUE.test(decl.value)) return fail(`${decl.prop}: external resources, url() and scripts are not allowed.`, decl);
    }
  }
  return null;
}

/** Parses, checks and scopes customer CSS. Returns the CSS to render, or the first problem found. */
export function sanitizeCustomCss(input: string): CssResult {
  if (new TextEncoder().encode(input).length > CUSTOM_CSS_MAX_BYTES) {
    return fail(`Keep custom CSS under ${CUSTOM_CSS_MAX_BYTES / 1000} KB.`);
  }
  if (!input.trim()) return { ok: true, css: "" };
  if (input.includes("\\")) return fail("Backslash escapes are not allowed.");
  if (input.includes("<")) return fail("The < character is not allowed.");

  let root;
  try {
    root = postcss.parse(input);
  } catch (error) {
    const line = (error as { line?: number }).line;
    return { ok: false, error: "This CSS could not be parsed.", line };
  }
  const problem = check(root, false);
  if (problem) return problem;

  const css = root.toString();
  // The serialized output is checked once more: nothing that was rejected may reappear.
  if (css.includes("<") || css.includes("\\") || FORBIDDEN_VALUE.test(css)) return fail("This CSS is not allowed.");
  return { ok: true, css };
}
