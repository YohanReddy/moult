import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { imageUrls, parseMdx, type MdxIssue } from "@moult/mdx";
import { parseUpdateFile, type UpdateFile } from "@moult/mdx/files";

/** A problem the person can fix: printed as is, without a stack trace. */
export class CliError extends Error {}

export type LoadedFile = { path: string; file: UpdateFile };
export type BrokenFile = { path: string; issues: MdxIssue[] };

/** An export keeps unpublished edits of live updates here; only an import can restore those. */
const PENDING_DIR = "unpublished-changes";

async function findFiles(target: string): Promise<string[]> {
  const info = await stat(target).catch(() => null);
  if (!info) throw new CliError(`${target} does not exist.`);
  if (info.isFile()) return [target];
  const entries = await readdir(target, { withFileTypes: true });
  const nested = await Promise.all(
    entries
      .filter((entry) => !entry.name.startsWith(".") && entry.name !== "node_modules" && entry.name !== PENDING_DIR)
      .map((entry) => {
        const full = path.join(target, entry.name);
        if (entry.isDirectory()) return findFiles(full);
        return /\.mdx$/i.test(entry.name) ? [full] : [];
      }),
  );
  return nested.flat().sort();
}

/** Reads every update under `target` with the same rules the server applies. */
export async function loadUpdates(target: string): Promise<{ good: LoadedFile[]; broken: BrokenFile[] }> {
  const good: LoadedFile[] = [];
  const broken: BrokenFile[] = [];
  const slugs = new Map<string, string>();
  for (const file of await findFiles(target)) {
    const result = parseUpdateFile(await readFile(file, "utf8"), path.basename(file));
    if (!result.ok) {
      broken.push({ path: file, issues: result.issues });
      continue;
    }
    const twin = slugs.get(result.file.slug);
    if (twin) broken.push({ path: file, issues: [{ message: `${twin} has the same slug, "${result.file.slug}".`, line: 1 }] });
    else {
      slugs.set(result.file.slug, file);
      good.push({ path: file, file: result.file });
    }
  }
  if (!good.length && !broken.length) throw new CliError(`There are no .mdx files in ${target}.`);
  return { good, broken };
}

/** Images the site could not load, because the API takes text only. */
export function localImageIssues({ content }: UpdateFile): MdxIssue[] {
  const parsed = parseMdx(content);
  const local = parsed.ok ? imageUrls(parsed.tree).filter((url) => url.startsWith("/")) : [];
  return [...new Set(local)].map((url) => ({ message: `The image ${url} is a local path. Use a full https URL, or import a zip in the dashboard to upload images.` }));
}
