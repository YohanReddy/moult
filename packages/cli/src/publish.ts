import type { UpdateFile } from "@moult/mdx/files";
import { slugify } from "@moult/mdx/slug";
import type { Api, RemoteUpdate } from "./api";
import { CliError, type LoadedFile } from "./files";

/*
 * Brings Moult in line with a file: creates or edits the update with its slug, then publishes or
 * schedules it if the file says so. Only differences are sent, so running it again does nothing.
 * It never takes anything off the site.
 */

const tagKey = (tags: string[]) => [...new Set(tags.map((tag) => slugify(tag, 40)).filter(Boolean))].sort().join(",");

/** The fields that differ. Left-out details count as empty, except the product, which stays as it is. */
function changes(file: UpdateFile, remote: RemoteUpdate) {
  const patch: Record<string, unknown> = {};
  if (file.title !== remote.title) patch.title = file.title;
  if (file.summary !== remote.summary) patch.summary = file.summary;
  if (file.content !== remote.content) patch.content = file.content;
  if (file.product && file.product !== remote.product.slug) patch.product = file.product;
  if (file.category !== (remote.category?.slug ?? null)) patch.category = file.category;
  if (tagKey(file.tags) !== tagKey(remote.tags)) patch.tags = file.tags;
  if (file.version !== remote.version) patch.version = file.version;
  if (file.releaseDate !== remote.releaseDate) patch.releaseDate = file.releaseDate;
  return patch;
}

type Goal = { kind: "save" } | { kind: "publish" } | { kind: "schedule"; at: string };

function goalOf(file: UpdateFile, draftOnly: boolean, now: number): Goal {
  if (draftOnly || file.status === "draft" || file.status === "in_review" || file.status === "archived") return { kind: "save" };
  if (file.status === "scheduled") {
    if (!file.scheduledFor) throw new CliError('Add scheduledFor, or change the status: "scheduled" needs a time.');
    // The API wants a minute's notice. A time that has passed means it should be live by now.
    if (Date.parse(file.scheduledFor) > now + 60_000) return { kind: "schedule", at: file.scheduledFor };
  }
  return { kind: "publish" };
}

export type Options = { draft: boolean; dryRun: boolean };

/** Returns what was done, or in a dry run what would be done, as short phrases. Empty means nothing. */
export async function publishFile(api: Api, { file }: LoadedFile, { draft, dryRun }: Options): Promise<{ done: string[]; url: string | null }> {
  const goal = goalOf(file, draft, Date.now());
  const done: string[] = [];
  let remote = await api.findBySlug(file.slug);
  if (remote?.status === "archived") return { done: ["left alone, because it is archived in Moult"], url: null };

  let edited = false;
  if (!remote) {
    done.push("create");
    if (!dryRun) {
      const { title, slug, summary, content, product, category, tags, version, releaseDate, author } = file;
      remote = await api.create({ title, slug, summary, content, category, tags, version, releaseDate, ...(product ? { product } : {}), ...(author ? { author } : {}) });
    }
  } else {
    const patch = changes(file, remote);
    if (Object.keys(patch).length) {
      edited = true;
      done.push(`edit ${Object.keys(patch).join(", ")}`);
      if (!dryRun) remote = await api.edit(remote.id, patch);
    }
  }

  const status = remote?.status ?? "draft";
  if (goal.kind === "publish") {
    const pending = remote?.hasUnpublishedChanges || (dryRun && edited);
    if (status !== "published" || pending) {
      done.push(status === "published" ? "publish the changes" : "publish");
      if (!dryRun && remote) remote = await api.publish(remote.id);
    }
  } else if (goal.kind === "schedule") {
    if (status === "published") done.push("keep it live, because it is already published");
    else if (status !== "scheduled" || Date.parse(remote?.scheduledFor ?? "") !== Date.parse(goal.at)) {
      done.push(`schedule for ${goal.at}`);
      if (!dryRun && remote) remote = await api.schedule(remote.id, goal.at);
    }
  }
  return { done, url: remote?.url ?? null };
}
