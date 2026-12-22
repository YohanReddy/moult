import { parseArgs } from "node:util";
import { Api } from "./api";
import { CliError, loadUpdates, localImageIssues, type BrokenFile, type LoadedFile } from "./files";
import { startPreview } from "./preview";
import { publishFile } from "./publish";

const DEFAULT_API_URL = "https://moult.app";
const STATUSES = ["draft", "in_review", "scheduled", "published", "archived"];

const HELP = `moult ${__VERSION__}

Usage
  moult validate <path>                Check update files. Exits with 1 if any has a problem.
  moult preview <path> [--port 4400]   See the files as they will look on your changelog.
  moult publish <path>                 Create, edit and publish updates from files.
      --dry-run                        Say what would happen and change nothing.
      --draft                          Save everything without publishing.
  moult updates list [--status s] [--json]
  moult updates publish <slug>
  moult updates unpublish <slug>

Options
  --api-url <url>   Where Moult runs. Default: ${DEFAULT_API_URL}, or MOULT_API_URL.
  --help, --version

<path> is an .mdx file, or a folder that is searched for them.
Commands that talk to Moult read your API key from MOULT_API_KEY.`;

const print = (line = "") => process.stdout.write(`${line}\n`);
const warn = (line: string) => process.stderr.write(`${line}\n`);

class UsageError extends CliError {}

function report(files: BrokenFile[]) {
  for (const file of files) for (const issue of file.issues) warn(`${file.path}${issue.line ? `:${issue.line}` : ""}: ${issue.message}`);
}

/** Loads and checks everything before anything is sent, so a bad file never leaves a half-done release. */
async function loadValid(target: string): Promise<LoadedFile[]> {
  const { good, broken } = await loadUpdates(target);
  const problems = [...broken, ...good.map((entry) => ({ path: entry.path, issues: localImageIssues(entry.file) })).filter((entry) => entry.issues.length)];
  if (!problems.length) return good;
  report(problems);
  const total = good.length + broken.length;
  throw new CliError(`${problems.length} of ${total} ${total === 1 ? "file has" : "files have"} problems.`);
}

const files = (count: number) => `${count} ${count === 1 ? "file" : "files"}`;

async function publish(api: Api, target: string, options: { draft: boolean; dryRun: boolean }) {
  // Oldest release first, so the newest ends up on top of the changelog.
  const updates = (await loadValid(target)).toSorted((a, b) => (a.file.releaseDate ?? "9999").localeCompare(b.file.releaseDate ?? "9999"));
  let failed = 0;
  for (const update of updates) {
    try {
      const { done, url } = await publishFile(api, update, options);
      print(`${update.path}: ${done.length ? done.join(", then ") : "no changes"}${url && done.length && !options.dryRun ? `\n  ${url}` : ""}`);
    } catch (error) {
      if (!(error instanceof CliError)) throw error;
      failed++;
      warn(`${update.path}: ${error.message}`);
    }
  }
  if (failed) throw new CliError(`${failed} of ${files(updates.length)} failed. The others are done; run the command again after fixing these.`);
  if (options.dryRun) print("\nThis was a dry run. Nothing was changed.");
}

async function updates(api: () => Api, [action, slug, ...rest]: string[], options: { status?: string; json: boolean }) {
  if (rest.length) throw new UsageError(`Unexpected argument: ${rest[0]}`);
  if (action === "list" && !slug) {
    if (options.status && !STATUSES.includes(options.status)) throw new UsageError(`--status must be one of: ${STATUSES.join(", ")}.`);
    const rows = await Array.fromAsync(api().list(options.status));
    if (options.json) return print(JSON.stringify(rows, null, 2));
    if (!rows.length) return print("No updates.");
    const width = Math.max(...rows.map((row) => row.slug.length));
    for (const row of rows) print(`${row.status.padEnd(9)}  ${row.slug.padEnd(width)}  ${row.title}${row.hasUnpublishedChanges ? "  (unpublished changes)" : ""}`);
    return;
  }
  if ((action === "publish" || action === "unpublish") && slug) {
    const client = api();
    const found = await client.findBySlug(slug);
    if (!found) throw new CliError(`There is no update with the slug "${slug}".`);
    if (action === "unpublish" && found.status !== "published") return print(`${slug} is not published.`);
    if (action === "publish" && found.status === "published" && !found.hasUnpublishedChanges) return print(`${slug} is already published.`);
    const { url } = await client[action](found.id);
    return print(`${slug}: ${action}ed${url ? `\n  ${url}` : ""}`);
  }
  throw new UsageError("Use: moult updates list, moult updates publish <slug>, or moult updates unpublish <slug>.");
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        "api-url": { type: "string" },
        "dry-run": { type: "boolean", default: false },
        draft: { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        status: { type: "string" },
        port: { type: "string", default: "4400" },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
      },
    });
  } catch (error) {
    throw new UsageError((error as Error).message.split(". ")[0]);
  }
  const { values, positionals } = parsed;
  const [command, ...args] = positionals;
  if (values.version) return print(__VERSION__);
  if (values.help || !command) return print(HELP);

  const apiUrl = values["api-url"] ?? process.env.MOULT_API_URL ?? DEFAULT_API_URL;
  const api = () => {
    const key = process.env.MOULT_API_KEY?.trim();
    if (!key) throw new CliError("Set MOULT_API_KEY to an API key from Developers in the Moult dashboard.");
    return new Api(apiUrl, key);
  };
  if (command === "updates") return updates(api, args, values);
  if (!["validate", "preview", "publish"].includes(command)) throw new UsageError(`Unknown command: ${command}.`);
  if (args.length !== 1) throw new UsageError(`Use: moult ${command} <path>.`);
  const [target] = args;

  if (command === "validate") return print(`${files((await loadValid(target)).length)} checked. No problems.`);
  if (command === "publish") return publish(api(), target, { draft: values.draft, dryRun: values["dry-run"] });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new UsageError("--port must be a number up to 65535.");
  try {
    print(`Preview at ${await startPreview(target, port, apiUrl)}\nReload the page to see changes. Press Ctrl+C to stop.`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") throw new CliError(`Port ${port} is in use. Choose another with --port.`);
    throw error;
  }
}

main().catch((error: unknown) => {
  warn(error instanceof CliError ? error.message : String((error as Error).stack ?? error));
  if (error instanceof UsageError) warn("Run moult --help to see how to use it.");
  process.exitCode = error instanceof UsageError ? 2 : 1;
});
