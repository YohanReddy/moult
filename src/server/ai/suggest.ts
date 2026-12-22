import "server-only";
import { canonicalizeMdx, stringifyMdx } from "@moult/mdx";
import { markdownToMdx } from "@moult/mdx/markdown";
import type { Root, RootContent } from "mdast";

/** One line of plain text, cut at a word where possible. */
export function plainLine(value: string, max: number) {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  return cut.slice(0, cut.lastIndexOf(" ") > max / 2 ? cut.lastIndexOf(" ") : max).trim();
}

/**
 * Turns what a model wrote into content that is safe to suggest. Anything the MDX rules refuse is
 * simplified away. Links and images survive only when their address was in the material, so text
 * hidden in a pull request cannot make the model add an address of its own, such as an image that
 * would send what it read to someone else's server.
 */
export function safeContent(raw: string, material: string): string {
  // Some models wrap the whole answer in a fence.
  const text = raw.trim().replace(/^```(?:mdx?|markdown)?\n([\s\S]*)\n```$/, "$1");
  const first = canonicalizeMdx(text);
  const parsed = first.ok ? first : canonicalizeMdx(markdownToMdx(text));
  if (!parsed.ok) return "";

  type Node = Root | RootContent;
  const prune = (node: Node) => {
    if (!("children" in node)) return;
    const children = (node.children as RootContent[]).flatMap((child): RootContent[] => {
      if (child.type === "image" && !material.includes(child.url)) return [];
      prune(child);
      if (child.type === "link" && !material.includes(child.url)) return child.children;
      // A paragraph that held only a removed image.
      if (child.type === "paragraph" && !child.children.length) return [];
      return [child];
    });
    (node as { children: RootContent[] }).children = children;
  };
  prune(parsed.tree);
  const result = canonicalizeMdx(stringifyMdx(parsed.tree));
  return result.ok ? result.mdx : "";
}
