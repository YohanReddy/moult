/**
 * Moult's restricted MDX (D1). Isomorphic and pure: used by the editor in the browser and by
 * services on save and on render. MDX is parsed into an mdast tree and never evaluated.
 */
import type { BlockContent, DefinitionContent, Paragraph, PhrasingContent, Root, RootContent } from "mdast";
import type { MdxJsxAttribute, MdxJsxFlowElement } from "mdast-util-mdx-jsx";
import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";

export const CALLOUT_TYPES = ["info", "success", "warning", "danger"] as const;
export type CalloutType = (typeof CALLOUT_TYPES)[number];

export const ALLOWED_COMPONENTS = ["Callout"] as const;

const URL_PROTOCOLS = ["http:", "https:", "mailto:"];
const MAX_SOURCE_LENGTH = 200_000;

export type MdxIssue = { message: string; line?: number };
export type ParseResult = { ok: true; tree: Root } | { ok: false; issues: MdxIssue[] };

const parser = unified().use(remarkParse).use(remarkMdx);
const stringifier = unified()
  .use(remarkMdx)
  .use(remarkStringify, {
    bullet: "-",
    emphasis: "_",
    strong: "*",
    rule: "-",
    fence: "`",
    fences: true,
    listItemIndent: "one",
    incrementListMarker: true,
    resourceLink: true,
    // A paragraph that starts with one of these words would read as code when parsed again.
    unsafe: [
      { atBreak: true, character: "i", after: "mport[ \\t]" },
      { atBreak: true, character: "e", after: "xport[ \\t]" },
    ],
  });

/* ------------------------------------------------------------------ Parse and validate */

function line(node: { position?: { start: { line: number } } }) {
  return node.position?.start.line;
}

function safeUrl(url: string, { allowMailto }: { allowMailto: boolean }) {
  if (url.startsWith("/") || url.startsWith("#")) return !url.startsWith("//");
  try {
    const protocol = new URL(url).protocol;
    return URL_PROTOCOLS.includes(protocol) && (allowMailto || protocol !== "mailto:");
  } catch {
    return false;
  }
}

function calloutType(node: Pick<MdxJsxFlowElement, "attributes">): CalloutType | null {
  const attribute = node.attributes.find(
    (attr): attr is MdxJsxAttribute => attr.type === "mdxJsxAttribute" && attr.name === "type",
  );
  const value = attribute?.value;
  return typeof value === "string" && (CALLOUT_TYPES as readonly string[]).includes(value) ? (value as CalloutType) : null;
}

function validate(tree: Root): MdxIssue[] {
  const issues: MdxIssue[] = [];
  const report = (message: string, node: { position?: { start: { line: number } } }) =>
    issues.push({ message, line: line(node) });

  const visit = (node: Root | RootContent, parent: Root | RootContent | null) => {
    switch (node.type) {
      case "root":
      case "paragraph":
      case "text":
      case "emphasis":
      case "strong":
      case "inlineCode":
      case "break":
      case "blockquote":
      case "thematicBreak":
        break;
      case "heading":
        if (node.depth === 1) report("Use ## for section headings. The update title is the only top-level heading.", node);
        if (node.depth > 4) report("Headings go down to #### (level 4).", node);
        break;
      case "list":
        break;
      case "listItem":
        if (node.children.length > 0 && node.children[0].type !== "paragraph") {
          report("A list item must start with text.", node);
        }
        break;
      case "code":
        break;
      case "link":
        if (!safeUrl(node.url, { allowMailto: true })) report(`Links must use http, https or mailto: "${node.url}"`, node);
        break;
      case "image": {
        if (!safeUrl(node.url, { allowMailto: false })) report(`Images must use an http or https URL: "${node.url}"`, node);
        const siblings = parent && "children" in parent ? parent.children : [];
        if (parent?.type !== "paragraph" || siblings.length !== 1) report("Put each image on its own line.", node);
        break;
      }
      case "mdxJsxFlowElement":
      case "mdxJsxTextElement": {
        const standalone =
          node.type === "mdxJsxFlowElement" ||
          (parent?.type === "paragraph" && parent.children.length === 1);
        if (node.name !== "Callout") {
          report(`<${node.name ?? "fragment"}> is not an allowed component. Allowed: ${ALLOWED_COMPONENTS.join(", ")}.`, node);
          return;
        }
        if (node.attributes.some((attr) => attr.type !== "mdxJsxAttribute" || attr.name !== "type" || typeof attr.value !== "string")) {
          report('Callout accepts only a type attribute written as a plain string, for example type="info".', node);
        } else if (!calloutType(node)) {
          report(`Callout type must be one of: ${CALLOUT_TYPES.join(", ")}.`, node);
        }
        if (!standalone) {
          report("Components cannot be used inside a line of text. Put the Callout on its own lines.", node);
          return;
        }
        if (node.children.length === 0) report("A Callout needs some text.", node);
        break;
      }
      case "mdxjsEsm":
        report("import and export statements are not allowed.", node);
        return;
      case "mdxFlowExpression":
      case "mdxTextExpression":
        report("Expressions in curly braces are not allowed. Escape a literal brace as \\{.", node);
        return;
      case "html":
        report("Raw HTML is not allowed.", node);
        return;
      case "definition":
      case "linkReference":
      case "imageReference":
      case "footnoteDefinition":
      case "footnoteReference":
        report("Reference-style links are not supported. Write links inline: [text](https://example.com).", node);
        return;
      default:
        report(`Unsupported content (${node.type}).`, node);
        return;
    }
    if ("children" in node) for (const child of node.children) visit(child, node);
  };

  visit(tree, null);
  return issues;
}

export function parseMdx(source: string): ParseResult {
  if (source.length > MAX_SOURCE_LENGTH) {
    return { ok: false, issues: [{ message: `Content is too long (max ${MAX_SOURCE_LENGTH.toLocaleString("en-US")} characters).` }] };
  }
  let tree: Root;
  try {
    tree = parser.parse(source);
  } catch (error) {
    const err = error as { reason?: string; message?: string; line?: number; place?: { line?: number; start?: { line: number } } };
    const at = err.line ?? err.place?.line ?? err.place?.start?.line;
    // Errors at the end of the input (an unclosed tag) carry no position: point at the last line.
    return { ok: false, issues: [{ message: err.reason ?? err.message ?? "Could not parse the content.", line: at ?? source.split("\n").length }] };
  }
  const issues = validate(tree);
  return issues.length ? { ok: false, issues } : { ok: true, tree: normalize(tree) };
}

/* ------------------------------------------------------------------ Normalization */

/**
 * Inline content flattened to runs. Visual mode stores marks as a set, so nesting order is not
 * meaningful; rebuilding phrasing from runs in a fixed order (link, strong, emphasis) gives one
 * canonical tree for every way of writing the same formatting.
 */
type Marks = { link: string | null; strong: boolean; emphasis: boolean };
export type Run =
  | { kind: "text"; value: string; marks: Marks }
  | { kind: "code"; value: string; marks: Marks }
  | { kind: "break" };

const noMarks: Marks = { link: null, strong: false, emphasis: false };

function toRuns(nodes: PhrasingContent[], marks: Marks = noMarks, out: Run[] = []): Run[] {
  for (const node of nodes) {
    switch (node.type) {
      case "text":
        if (node.value) out.push({ kind: "text", value: node.value, marks });
        break;
      case "inlineCode":
        // Code ignores bold and italic in visual mode, so only a surrounding link is kept.
        out.push({ kind: "code", value: node.value, marks: { ...noMarks, link: marks.link } });
        break;
      case "break":
        out.push({ kind: "break" });
        break;
      case "strong":
        toRuns(node.children, { ...marks, strong: true }, out);
        break;
      case "emphasis":
        toRuns(node.children, { ...marks, emphasis: true }, out);
        break;
      case "link":
        toRuns(node.children, { ...marks, link: node.url }, out);
        break;
      default:
        break;
    }
  }
  return out;
}

const LEVELS = ["link", "strong", "emphasis"] as const;

function markKey(run: Run, level: (typeof LEVELS)[number]) {
  if (run.kind === "break") return level === "link" ? null : false;
  return run.marks[level];
}

export function fromRuns(runs: Run[], depth = 0): PhrasingContent[] {
  if (depth === LEVELS.length) {
    const out: PhrasingContent[] = [];
    for (const run of runs) {
      if (run.kind === "break") out.push({ type: "break" });
      else if (run.kind === "code") out.push({ type: "inlineCode", value: run.value });
      else {
        const last = out.at(-1);
        if (last?.type === "text") last.value += run.value;
        else out.push({ type: "text", value: run.value });
      }
    }
    return out;
  }
  const level = LEVELS[depth];
  const out: PhrasingContent[] = [];
  let index = 0;
  while (index < runs.length) {
    const key = markKey(runs[index], level);
    let end = index + 1;
    while (end < runs.length && markKey(runs[end], level) === key) end++;
    const children = fromRuns(runs.slice(index, end), depth + 1);
    if (key === null || key === false) out.push(...children);
    else if (level === "link") out.push({ type: "link", url: key as string, children });
    else out.push({ type: level, children } as PhrasingContent);
    index = end;
  }
  return out;
}

function normalizeParagraph(node: Paragraph): Paragraph | null {
  if (node.children.length === 1 && node.children[0].type === "image") {
    const { url, alt, title } = node.children[0];
    return { type: "paragraph", children: [{ type: "image", url, alt: alt ?? "", title: title ?? null }] };
  }
  const children = fromRuns(toRuns(node.children));
  return children.length ? { type: "paragraph", children } : null;
}

type FlowContent = BlockContent | DefinitionContent | MdxJsxFlowElement;

function normalizeBlocks(nodes: RootContent[]): FlowContent[] {
  const out: FlowContent[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case "paragraph": {
        const only = node.children[0];
        if (node.children.length === 1 && only.type === "mdxJsxTextElement") {
          const inner = normalizeParagraph({ type: "paragraph", children: only.children as PhrasingContent[] });
          out.push({
            type: "mdxJsxFlowElement",
            name: "Callout",
            attributes: [{ type: "mdxJsxAttribute", name: "type", value: calloutType(only) ?? "info" }],
            children: inner ? [inner] : [],
          });
          break;
        }
        const paragraph = normalizeParagraph(node);
        if (paragraph) out.push(paragraph);
        break;
      }
      case "heading": {
        const children = fromRuns(toRuns(node.children));
        if (children.length) out.push({ type: "heading", depth: node.depth, children });
        break;
      }
      case "blockquote":
        out.push({ type: "blockquote", children: normalizeBlocks(node.children) as BlockContent[] });
        break;
      case "list": {
        const items = node.children
          .map((item) => ({ type: "listItem" as const, spread: false, children: normalizeBlocks(item.children) as BlockContent[] }))
          .filter((item) => item.children.length > 0);
        if (items.length) {
          out.push(
            node.ordered
              ? { type: "list", ordered: true, start: node.start ?? 1, spread: false, children: items }
              : { type: "list", ordered: false, spread: false, children: items },
          );
        }
        break;
      }
      case "code":
        out.push({ type: "code", lang: node.lang || null, meta: null, value: node.value });
        break;
      case "thematicBreak":
        out.push({ type: "thematicBreak" });
        break;
      case "mdxJsxFlowElement":
        out.push({
          type: "mdxJsxFlowElement",
          name: "Callout",
          attributes: [{ type: "mdxJsxAttribute", name: "type", value: calloutType(node) ?? "info" }],
          children: normalizeBlocks(node.children) as BlockContent[],
        });
        break;
      default:
        break;
    }
  }
  return out;
}

function normalize(tree: Root): Root {
  return { type: "root", children: normalizeBlocks(tree.children) as RootContent[] };
}

/* ------------------------------------------------------------------ Serialize */

/** Serializes a normalized tree to the canonical MDX text stored in the database. */
export function stringifyMdx(tree: Root): string {
  if (tree.children.length === 0) return "";
  return stringifier.stringify(normalize(tree));
}

/** Validates and canonicalizes MDX source. Throws nothing: check `ok`. */
export function canonicalizeMdx(source: string): { ok: true; mdx: string; tree: Root } | { ok: false; issues: MdxIssue[] } {
  const parsed = parseMdx(source);
  if (!parsed.ok) return parsed;
  return { ok: true, mdx: stringifyMdx(parsed.tree), tree: parsed.tree };
}

export function calloutTypeOf(node: MdxJsxFlowElement): CalloutType {
  return calloutType(node) ?? "info";
}

/** Plain text of a tree, for excerpts and search. */
const BLOCK_CONTAINERS = new Set(["list", "listItem", "blockquote", "mdxJsxFlowElement"]);

export function plainText(tree: Root | RootContent): string {
  if ("value" in tree && typeof tree.value === "string" && tree.type !== "code") return tree.value;
  if ("children" in tree) {
    const separator = tree.type === "root" ? "\n\n" : BLOCK_CONTAINERS.has(tree.type) ? "\n" : "";
    return (tree.children as RootContent[]).map(plainText).join(separator);
  }
  return "";
}

/** Every image in a tree, in order. */
function images(node: Root | RootContent, out: Extract<RootContent, { type: "image" }>[] = []) {
  if (node.type === "image") out.push(node);
  if ("children" in node) for (const child of node.children) images(child as RootContent, out);
  return out;
}

export const imageUrls = (tree: Root) => images(tree).map((image) => image.url);

/** Canonical MDX with every image URL passed through `map`. Used to bundle images with exported files. */
export function mapImageUrls(source: string, map: (url: string) => string): string {
  const parsed = parseMdx(source);
  if (!parsed.ok) return source;
  for (const image of images(parsed.tree)) image.url = map(image.url);
  return stringifyMdx(parsed.tree);
}
