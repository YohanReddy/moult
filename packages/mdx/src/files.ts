/**
 * Updates as files: YAML frontmatter plus MDX. The one format behind export, import and the CLI.
 * Exports link their images as /assets/…, which only an import can resolve; everything else in an
 * exported file validates, previews and publishes with the CLI as it is.
 */
import { parseDocument, stringify } from "yaml";
import { z } from "zod";
import { canonicalizeMdx, type MdxIssue } from "./index";
import { contentSlugProblem, slugify } from "./slug";

export const FILE_STATUSES = ["draft", "in_review", "scheduled", "published", "archived"] as const;

const optionalText = (max: number, label: string) =>
  z.string().trim().max(max, `Keep the ${label} under ${max} characters.`).transform((value) => value || null).optional();
const dateTime = z.iso.datetime({ offset: true, error: "Use a date and time with a zone, like 2026-03-01T09:00:00Z." }).optional();

const metaSchema = z.strictObject({
  title: z.string({ error: "Add a title." }).trim().min(1, "Add a title.").max(160, "Keep the title under 160 characters."),
  slug: z.string().trim().optional(),
  summary: z.string().trim().max(400, "Keep the summary under 400 characters.").default(""),
  product: optionalText(80, "product"),
  category: optionalText(80, "category"),
  tags: z
    .array(z.string().trim().min(1).max(40, "Keep tags under 40 characters."), { error: "Write tags as a list: [api, billing]." })
    .max(20, "Use at most 20 tags.")
    .default([]),
  version: optionalText(40, "version"),
  releaseDate: z.iso.date("Use a date like 2026-03-01.").optional(),
  status: z.enum(FILE_STATUSES, `Status must be one of: ${FILE_STATUSES.join(", ")}.`).optional(),
  author: optionalText(200, "author"),
  publishedAt: dateTime,
  scheduledFor: dateTime,
});

export type UpdateFile = {
  title: string;
  slug: string;
  summary: string;
  /** Product slug. Null means the workspace's default product. */
  product: string | null;
  /** Category slug. */
  category: string | null;
  tags: string[];
  version: string | null;
  releaseDate: string | null;
  /** Null when the file does not say. */
  status: (typeof FILE_STATUSES)[number] | null;
  /** Email address of the author. */
  author: string | null;
  publishedAt: string | null;
  scheduledFor: string | null;
  content: string;
};

export type FileResult = { ok: true; file: UpdateFile } | { ok: false; issues: MdxIssue[] };

const FRONTMATTER = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)(?:\r?\n)?---[ \t]*(?:\r?\n|$)/;

/** `filename` supplies the slug when the frontmatter has none. */
export function parseUpdateFile(source: string, filename: string): FileResult {
  const match = FRONTMATTER.exec(source);
  if (!match) return { ok: false, issues: [{ message: "Start the file with frontmatter between --- lines, with at least a title.", line: 1 }] };

  // The failsafe schema keeps every scalar as written: version 1.10 stays "1.10", not the number 1.1.
  const doc = parseDocument(match[1], { schema: "failsafe" });
  if (doc.errors.length) {
    const error = doc.errors[0];
    return { ok: false, issues: [{ message: `Frontmatter: ${error.message.split("\n")[0]}`, line: (error.linePos?.[0].line ?? 0) + 1 }] };
  }
  let raw: unknown;
  try {
    raw = doc.toJS();
  } catch {
    return { ok: false, issues: [{ message: "Frontmatter could not be read.", line: 1 }] };
  }
  // An empty value ("version:") means not set.
  const entries = raw && typeof raw === "object" && !Array.isArray(raw) ? Object.entries(raw).filter(([, value]) => value !== "" && value !== null) : [];
  const meta = metaSchema.safeParse(Object.fromEntries(entries));
  const issues: MdxIssue[] = [];
  if (!meta.success) {
    for (const issue of meta.error.issues) {
      if (issue.code === "unrecognized_keys") issues.push({ message: `Unknown frontmatter field: ${issue.keys.join(", ")}.`, line: 1 });
      else issues.push({ message: `${String(issue.path[0] ?? "Frontmatter")}: ${issue.message}`, line: 1 });
    }
  }
  const basename = filename.split("/").at(-1)!.replace(/\.mdx?$/, "");
  const slug = (meta.data?.slug ?? slugify(basename, 80)).toLowerCase();
  const slugProblem = contentSlugProblem(slug);
  if (slugProblem) issues.push({ message: `slug: ${slugProblem}`, line: 1 });

  const canonical = canonicalizeMdx(source.slice(match[0].length));
  if (!canonical.ok) {
    // Report lines as they are in the file, not in the body.
    const offset = match[0].split("\n").length - 1;
    issues.push(...canonical.issues.map((issue) => ({ ...issue, line: issue.line === undefined ? undefined : issue.line + offset })));
  }
  if (issues.length || !meta.success || !canonical.ok) return { ok: false, issues };
  const { product, category, version, releaseDate, status, author, publishedAt, scheduledFor, ...rest } = meta.data;
  return {
    ok: true,
    file: {
      ...rest,
      slug,
      product: product ?? null,
      category: category ?? null,
      version: version ?? null,
      releaseDate: releaseDate ?? null,
      status: status ?? null,
      author: author ?? null,
      publishedAt: publishedAt ?? null,
      scheduledFor: scheduledFor ?? null,
      content: canonical.mdx,
    },
  };
}

export function serializeUpdateFile({ content, ...meta }: UpdateFile): string {
  const present = Object.fromEntries(Object.entries(meta).filter(([, value]) => value !== null && value !== "" && !(Array.isArray(value) && !value.length)));
  return `---\n${stringify(present, { lineWidth: 0 })}---\n${content ? `\n${content}` : ""}`;
}
