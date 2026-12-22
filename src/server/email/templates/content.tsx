import type { PhrasingContent, Root, RootContent } from "mdast";
import type { CSSProperties, ReactNode } from "react";
import { calloutTypeOf } from "@moult/mdx";
import { EMAIL_COLORS as C } from "@/lib/tokens/email";

/*
 * The email counterpart of components/site/mdx-content.tsx: a validated mdast tree through a fixed
 * set of elements with inline styles, which is all email clients agree on. Text only ever becomes
 * React text, so nothing in an update can add markup.
 */

const mono = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const block: CSSProperties = { margin: "0 0 16px" };
const labels = { info: "Note", success: "Success", warning: "Warning", danger: "Important" } as const;

/** Resolves site-relative links, which would point nowhere from an inbox. In-page anchors open the update. */
export type ResolveUrl = (url: string) => string;

function inline(nodes: PhrasingContent[], resolve: ResolveUrl, accent: string): ReactNode[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return node.value;
      case "strong":
        return <strong key={index}>{inline(node.children, resolve, accent)}</strong>;
      case "emphasis":
        return <em key={index}>{inline(node.children, resolve, accent)}</em>;
      case "inlineCode":
        return (
          <code key={index} style={{ fontFamily: mono, fontSize: 14, background: C.subtle, padding: "1px 4px", borderRadius: 3 }}>
            {node.value}
          </code>
        );
      case "link":
        return (
          <a key={index} href={resolve(node.url)} style={{ color: accent, textDecoration: "underline" }}>
            {inline(node.children, resolve, accent)}
          </a>
        );
      case "break":
        return <br key={index} />;
      default:
        return null;
    }
  });
}

const headings = { 2: { fontSize: 20, lineHeight: "28px" }, 3: { fontSize: 17, lineHeight: "26px" }, 4: { fontSize: 15, lineHeight: "24px" } } as const;

function blocks(nodes: RootContent[], resolve: ResolveUrl, accent: string, tight = false): ReactNode[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "paragraph": {
        const only = node.children[0];
        if (node.children.length === 1 && only.type === "image") {
          return (
            <div key={index} style={block}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={resolve(only.url)} alt={only.alt ?? ""} width="100%" style={{ display: "block", width: "100%", height: "auto", borderRadius: 8, border: `1px solid ${C.border}` }} />
              {only.title ? <p style={{ margin: "6px 0 0", fontSize: 13, color: C.faint }}>{only.title}</p> : null}
            </div>
          );
        }
        return (
          <p key={index} style={tight ? { margin: 0 } : block}>
            {inline(node.children, resolve, accent)}
          </p>
        );
      }
      case "heading": {
        const level = Math.min(4, Math.max(2, node.depth)) as 2 | 3 | 4;
        const Tag = `h${level}` as const;
        return (
          <Tag key={index} style={{ ...headings[level], margin: "28px 0 10px", fontWeight: 600 }}>
            {inline(node.children, resolve, accent)}
          </Tag>
        );
      }
      case "list": {
        const items = node.children.map((item, itemIndex) => (
          <li key={itemIndex} style={{ margin: "0 0 6px" }}>
            {blocks(item.children, resolve, accent, true)}
          </li>
        ));
        const style = { margin: "0 0 16px", paddingLeft: 24 };
        return node.ordered ? (
          <ol key={index} start={node.start ?? undefined} style={style}>
            {items}
          </ol>
        ) : (
          <ul key={index} style={style}>
            {items}
          </ul>
        );
      }
      case "blockquote":
        return (
          <blockquote key={index} style={{ margin: "0 0 16px", padding: "0 0 0 16px", borderLeft: `3px solid ${C.border}`, color: C.muted }}>
            {blocks(node.children, resolve, accent)}
          </blockquote>
        );
      case "code":
        return (
          <pre key={index} style={{ margin: "0 0 16px", padding: 14, background: C.subtle, borderRadius: 8, fontFamily: mono, fontSize: 13, lineHeight: "20px", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
            <code>{node.value}</code>
          </pre>
        );
      case "thematicBreak":
        return <hr key={index} style={{ margin: "24px 0", border: 0, borderTop: `1px solid ${C.border}` }} />;
      case "mdxJsxFlowElement": {
        const tone = calloutTypeOf(node);
        return (
          <div key={index} style={{ margin: "0 0 16px", padding: "14px 16px 0", borderRadius: 8, ...C.callout[tone] }}>
            <p style={{ margin: "0 0 4px", fontSize: 13, fontWeight: 600 }}>{labels[tone]}</p>
            {blocks(node.children, resolve, accent)}
          </div>
        );
      }
      default:
        return null;
    }
  });
}

export function EmailContent({ tree, resolve, accent }: { tree: Root; resolve: ResolveUrl; accent: string }) {
  return <>{blocks(tree.children, resolve, accent)}</>;
}
