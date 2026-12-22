/**
 * Conversion between Moult's normalized mdast and the Tiptap (ProseMirror) document used by the
 * visual editor. Together with stringifyMdx this gives the lossless round trip required by D2:
 * canonical MDX -> mdast -> Tiptap JSON -> mdast -> the same canonical MDX.
 */
import type { JSONContent } from "@tiptap/core";
import type { BlockContent, ListItem, PhrasingContent, Root, RootContent } from "mdast";
import type { MdxJsxFlowElement } from "mdast-util-mdx-jsx";
import { calloutTypeOf, CALLOUT_TYPES, fromRuns, type CalloutType, type Run } from "./index";

type Mark = NonNullable<JSONContent["marks"]>[number];

/* ------------------------------------------------------------------ mdast -> Tiptap */

function inlineToTiptap(nodes: PhrasingContent[], marks: Mark[] = [], out: JSONContent[] = []): JSONContent[] {
  for (const node of nodes) {
    switch (node.type) {
      case "text":
        out.push(marks.length ? { type: "text", text: node.value, marks } : { type: "text", text: node.value });
        break;
      case "inlineCode": {
        const link = marks.filter((mark) => mark.type === "link");
        out.push({ type: "text", text: node.value, marks: [...link, { type: "code" }] });
        break;
      }
      case "break":
        out.push({ type: "hardBreak" });
        break;
      case "strong":
        inlineToTiptap(node.children, [...marks, { type: "bold" }], out);
        break;
      case "emphasis":
        inlineToTiptap(node.children, [...marks, { type: "italic" }], out);
        break;
      case "link":
        inlineToTiptap(node.children, [...marks, { type: "link", attrs: { href: node.url } }], out);
        break;
      default:
        break;
    }
  }
  return out;
}

function blockToTiptap(node: RootContent): JSONContent | null {
  switch (node.type) {
    case "paragraph": {
      const only = node.children[0];
      if (node.children.length === 1 && only.type === "image") {
        return { type: "image", attrs: { src: only.url, alt: only.alt ?? "", title: only.title ?? null } };
      }
      return { type: "paragraph", content: inlineToTiptap(node.children) };
    }
    case "heading":
      return { type: "heading", attrs: { level: node.depth }, content: inlineToTiptap(node.children) };
    case "blockquote":
      return { type: "blockquote", content: blocksToTiptap(node.children) };
    case "list":
      return node.ordered
        ? { type: "orderedList", attrs: { start: node.start ?? 1 }, content: node.children.map(listItemToTiptap) }
        : { type: "bulletList", content: node.children.map(listItemToTiptap) };
    case "code":
      return {
        type: "codeBlock",
        attrs: { language: node.lang ?? null },
        content: node.value ? [{ type: "text", text: node.value }] : [],
      };
    case "thematicBreak":
      return { type: "horizontalRule" };
    case "mdxJsxFlowElement":
      return { type: "callout", attrs: { type: calloutTypeOf(node) }, content: blocksToTiptap(node.children) };
    default:
      return null;
  }
}

function listItemToTiptap(item: ListItem): JSONContent {
  return { type: "listItem", content: blocksToTiptap(item.children) };
}

function blocksToTiptap(nodes: RootContent[]): JSONContent[] {
  return nodes.map(blockToTiptap).filter((node): node is JSONContent => node !== null);
}

export function mdastToTiptap(tree: Root): JSONContent {
  const content = blocksToTiptap(tree.children);
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

/* ------------------------------------------------------------------ Tiptap -> mdast */

function runsFromTiptap(nodes: JSONContent[] = []): Run[] {
  const runs: Run[] = [];
  for (const node of nodes) {
    if (node.type === "hardBreak") {
      runs.push({ kind: "break" });
      continue;
    }
    if (node.type !== "text" || !node.text) continue;
    const marks = node.marks ?? [];
    const link = marks.find((mark) => mark.type === "link");
    const href = typeof link?.attrs?.href === "string" ? link.attrs.href : null;
    if (marks.some((mark) => mark.type === "code")) {
      runs.push({ kind: "code", value: node.text, marks: { link: href, strong: false, emphasis: false } });
    } else {
      runs.push({
        kind: "text",
        value: node.text,
        marks: {
          link: href,
          strong: marks.some((mark) => mark.type === "bold"),
          emphasis: marks.some((mark) => mark.type === "italic"),
        },
      });
    }
  }
  return runs;
}

function asCalloutType(value: unknown): CalloutType {
  return (CALLOUT_TYPES as readonly unknown[]).includes(value) ? (value as CalloutType) : "info";
}

function blockFromTiptap(node: JSONContent): BlockContent | MdxJsxFlowElement | null {
  switch (node.type) {
    case "paragraph": {
      const children = fromRuns(runsFromTiptap(node.content));
      return children.length ? { type: "paragraph", children } : null;
    }
    case "heading": {
      const children = fromRuns(runsFromTiptap(node.content));
      const level = Math.min(4, Math.max(2, Number(node.attrs?.level ?? 2))) as 2 | 3 | 4;
      return children.length ? { type: "heading", depth: level, children } : null;
    }
    case "image": {
      const src = String(node.attrs?.src ?? "");
      if (!src) return null;
      return {
        type: "paragraph",
        children: [{ type: "image", url: src, alt: String(node.attrs?.alt ?? ""), title: (node.attrs?.title as string | null) ?? null }],
      };
    }
    case "blockquote": {
      const children = blocksFromTiptap(node.content) as BlockContent[];
      return children.length ? { type: "blockquote", children } : null;
    }
    case "bulletList":
    case "orderedList": {
      const items: ListItem[] = (node.content ?? [])
        .map((item) => ({ type: "listItem" as const, spread: false, children: blocksFromTiptap(item.content) as BlockContent[] }))
        .filter((item) => item.children.length > 0);
      if (!items.length) return null;
      return node.type === "orderedList"
        ? { type: "list", ordered: true, start: Number(node.attrs?.start ?? 1), spread: false, children: items }
        : { type: "list", ordered: false, spread: false, children: items };
    }
    case "codeBlock": {
      const value = (node.content ?? []).map((child) => child.text ?? "").join("");
      const language = typeof node.attrs?.language === "string" && node.attrs.language ? node.attrs.language : null;
      return { type: "code", lang: language, meta: null, value };
    }
    case "horizontalRule":
      return { type: "thematicBreak" };
    case "callout": {
      const children = blocksFromTiptap(node.content) as BlockContent[];
      if (!children.length) return null;
      return {
        type: "mdxJsxFlowElement",
        name: "Callout",
        attributes: [{ type: "mdxJsxAttribute", name: "type", value: asCalloutType(node.attrs?.type) }],
        children,
      };
    }
    default:
      return null;
  }
}

function blocksFromTiptap(nodes: JSONContent[] = []) {
  return nodes.map(blockFromTiptap).filter((node) => node !== null);
}

export function tiptapToMdast(doc: JSONContent): Root {
  return { type: "root", children: blocksFromTiptap(doc.content) as RootContent[] };
}
