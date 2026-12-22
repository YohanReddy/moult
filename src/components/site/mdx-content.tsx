import type { PhrasingContent, Root, RootContent } from "mdast";
import type { ReactNode } from "react";
import { calloutTypeOf, plainText } from "@moult/mdx";
import { slugify } from "@/lib/slug";
import {
  Blockquote,
  Callout,
  CodeBlock,
  Figure,
  Heading,
  InlineCode,
  List,
  ListItem,
  Paragraph,
  Prose,
  TextLink,
} from "./prose";

/*
 * Renders a validated mdast tree through the fixed component map. Nothing is evaluated, and any
 * node type outside the allowlist renders nothing (parseMdx rejects those before we get here).
 */

function inline(nodes: PhrasingContent[]): ReactNode[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return node.value;
      case "strong":
        return <strong key={index} className="font-semibold">{inline(node.children)}</strong>;
      case "emphasis":
        return <em key={index}>{inline(node.children)}</em>;
      case "inlineCode":
        return <InlineCode key={index}>{node.value}</InlineCode>;
      case "link":
        return (
          <TextLink key={index} href={node.url}>
            {inline(node.children)}
          </TextLink>
        );
      case "break":
        return <br key={index} />;
      default:
        return null;
    }
  });
}

function createIds() {
  const used = new Map<string, number>();
  return (text: string) => {
    const base = slugify(text) || "section";
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    return count ? `${base}-${count + 1}` : base;
  };
}

function blocks(nodes: RootContent[], nextId: (text: string) => string, tight = false): ReactNode[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "paragraph": {
        const only = node.children[0];
        if (node.children.length === 1 && only.type === "image") {
          return <Figure key={index} src={only.url} alt={only.alt ?? ""} title={only.title} />;
        }
        return tight ? <span key={index}>{inline(node.children)}</span> : <Paragraph key={index}>{inline(node.children)}</Paragraph>;
      }
      case "heading": {
        const level = Math.min(4, Math.max(2, node.depth)) as 2 | 3 | 4;
        return (
          <Heading key={index} level={level} id={nextId(plainText(node))}>
            {inline(node.children)}
          </Heading>
        );
      }
      case "list":
        return (
          <List key={index} ordered={Boolean(node.ordered)} start={node.start ?? undefined}>
            {node.children.map((item, itemIndex) => (
              <ListItem key={itemIndex}>
                {item.children.length === 1 ? blocks(item.children, nextId, true) : <div className="flex flex-col">{blocks(item.children, nextId, true)}</div>}
              </ListItem>
            ))}
          </List>
        );
      case "blockquote":
        return <Blockquote key={index}>{blocks(node.children, nextId)}</Blockquote>;
      case "code":
        return <CodeBlock key={index} language={node.lang} code={node.value} />;
      case "thematicBreak":
        return <hr key={index} className="border-border" />;
      case "mdxJsxFlowElement":
        return (
          <Callout key={index} tone={calloutTypeOf(node)}>
            {blocks(node.children, nextId)}
          </Callout>
        );
      default:
        return null;
    }
  });
}

/** `excerpt` renders the lead of an update for the feed: blocks before the first heading, at most two. */
export function MdxContent({ tree, excerpt = false }: { tree: Root; excerpt?: boolean }) {
  let nodes = tree.children;
  if (excerpt) {
    const firstHeading = nodes.findIndex((node) => node.type === "heading");
    nodes = nodes.slice(0, Math.min(2, firstHeading === -1 ? nodes.length : firstHeading));
  }
  return <Prose>{blocks(nodes, createIds())}</Prose>;
}
