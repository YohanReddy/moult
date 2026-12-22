/**
 * Turns GitHub-flavored Markdown written by other tools (release notes, pull request bodies) into
 * Moult's restricted MDX. Never fails: what the allowlist does not cover is simplified or dropped.
 */
import type { BlockContent, Definition, Paragraph, PhrasingContent, Root, RootContent } from "mdast";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { canonicalizeMdx, stringifyMdx } from "./index";

const parser = unified().use(remarkParse);

const isSafe = (url: string) => {
  try {
    return ["http:", "https:", "mailto:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
};

type Definitions = Map<string, Definition>;

function phrasing(nodes: PhrasingContent[], definitions: Definitions): PhrasingContent[] {
  return nodes.flatMap((node): PhrasingContent[] => {
    switch (node.type) {
      case "text":
      case "inlineCode":
      case "break":
        return [node];
      case "strong":
      case "emphasis":
        return [{ ...node, children: phrasing(node.children, definitions) }];
      case "link":
      case "linkReference": {
        const children = phrasing(node.children, definitions).filter((child) => child.type !== "image");
        const url = node.type === "link" ? node.url : definitions.get(node.identifier)?.url;
        return url && isSafe(url) && children.length ? [{ type: "link", url, children }] : children;
      }
      case "image":
      case "imageReference": {
        const url = node.type === "image" ? node.url : definitions.get(node.identifier)?.url;
        return url && isSafe(url) && !url.startsWith("mailto:") ? [{ type: "image", url, alt: node.alt ?? "" }] : [];
      }
      default:
        return []; // Raw HTML and footnotes.
    }
  });
}

/** Images may only stand alone, so a paragraph that mixes them with text is split. */
function paragraphs(children: PhrasingContent[]): Paragraph[] {
  const out: Paragraph[] = [];
  let run: PhrasingContent[] = [];
  const flush = () => {
    if (run.some((node) => node.type !== "text" || node.value.trim())) out.push({ type: "paragraph", children: run });
    run = [];
  };
  for (const node of children) {
    if (node.type === "image") {
      flush();
      out.push({ type: "paragraph", children: [node] });
    } else run.push(node);
  }
  flush();
  return out;
}

function blocks(nodes: RootContent[], definitions: Definitions): BlockContent[] {
  return nodes.flatMap((node): BlockContent[] => {
    switch (node.type) {
      case "paragraph":
        return paragraphs(phrasing(node.children, definitions));
      case "heading": {
        const children = phrasing(node.children, definitions).filter((child) => child.type !== "image");
        return children.length ? [{ type: "heading", depth: Math.min(4, Math.max(2, node.depth)) as 2 | 3 | 4, children }] : [];
      }
      case "blockquote": {
        const children = blocks(node.children, definitions);
        return children.length ? [{ type: "blockquote", children }] : [];
      }
      case "list": {
        const children = node.children
          .map((item) => ({ type: "listItem" as const, spread: false, children: blocks(item.children, definitions) }))
          // An item must start with text.
          .filter((item) => item.children[0]?.type === "paragraph" && item.children[0].children[0]?.type !== "image");
        for (const item of children) {
          // Task list markers ("[x] ") are plain text without the GFM extension.
          const first = (item.children[0] as Paragraph).children[0];
          if (first.type === "text") first.value = first.value.replace(/^\[[ xX]\]\s+/, "");
        }
        return children.length ? [{ ...node, children }] : [];
      }
      case "code":
      case "thematicBreak":
        return [node];
      default:
        return [];
    }
  });
}

export function markdownToMdx(source: string): string {
  // Comments (pull request templates) can span blocks, so they go before parsing.
  const tree = parser.parse(source.slice(0, 150_000).replace(/<!--[\s\S]*?(?:-->|$)/g, "")) as Root;
  const definitions: Definitions = new Map();
  for (const node of tree.children) if (node.type === "definition") definitions.set(node.identifier, node);
  const mdx = stringifyMdx({ type: "root", children: blocks(tree.children, definitions) });
  // The result is ours, but it is still validated like anything else before it is stored.
  const canonical = canonicalizeMdx(mdx);
  return canonical.ok ? canonical.mdx : "";
}

/** "feat(api)!: add cursors (#214)" becomes "Add cursors". */
export function cleanTitle(title: string): string {
  const cleaned = title
    .replace(/^\s*(?:\[[^\]]*\]\s*)?(?:(?:feat|fix|perf|refactor|docs|chore|build|ci|style|test|revert)(?:\([^)]*\))?!?:\s*)?/i, "")
    .replace(/\s*\(#\d+\)\s*$/, "")
    .trim();
  const text = cleaned || title.trim();
  return (text.charAt(0).toUpperCase() + text.slice(1)).slice(0, 160);
}
