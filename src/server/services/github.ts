import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  claimGithubEvent,
  deleteFollowedRepository,
  deleteInstallation,
  releaseGithubEvent,
  removeInstallation,
  removeInstallationRepositories,
  selectEventRepository,
  selectFollowedRepositories,
  selectInstallation,
  selectInstallations,
  selectLinkedInstallationIds,
  setInstallationSuspended,
  upsertFollowedRepository,
  upsertInstallation,
} from "@/server/db/queries/github";
import { insertDraft } from "@/server/db/queries/updates";
import { assertWithinPlan, getEntitlements } from "@/server/billing/entitlements";
import { AppError } from "@/server/errors";
import { authorizeUrl, exchangeCode, githubApp, installUrl, listUserInstallations, listUserRepositories } from "@/server/github/client";
import { decryptSecret, encryptSecret } from "@/server/secrets";
import { cleanTitle, markdownToMdx } from "@moult/mdx/markdown";
import { draftSlug } from "./updates";
import { authorizeAction } from "./workspaces";

/**
 * Drafts updates from GitHub releases and merged pull requests. Nothing here publishes.
 *
 * Connecting takes two steps on GitHub: installing the app, then signing in. The installation id in
 * the address after installing can be forged, so it is used only once GitHub has confirmed that the
 * signed-in person can access that installation (D46).
 */

function requireApp() {
  const app = githubApp();
  if (!app) throw new AppError("invalid", "GitHub is not set up on this installation of Moult.");
  return app;
}

/* ------------------------------------------------------------------ Connecting */

const STATE_TTL_MS = 30 * 60 * 1000;
const stateSchema = z.object({ workspaceId: z.uuid(), workspaceSlug: z.string(), userId: z.string(), installationId: z.number().int().optional(), verifier: z.string(), expires: z.number() });
type State = z.output<typeof stateSchema>;

/** Encrypted, so it can neither be read nor made up. It is good for one person and half an hour. */
const seal = (state: Omit<State, "expires" | "verifier">) => {
  const full: State = { ...state, verifier: randomBytes(32).toString("base64url"), expires: Date.now() + STATE_TTL_MS };
  return { token: encryptSecret(JSON.stringify(full)), verifier: full.verifier };
};

/** The state GitHub handed back, or null when it is missing, forged, expired or another person's. */
export function readConnectState(token: string | null, userId: string, now = Date.now()): State | null {
  try {
    const state = stateSchema.parse(JSON.parse(decryptSecret(token ?? "")));
    return state.userId === userId && state.expires > now ? state : null;
  } catch {
    return null;
  }
}

type Workspace = { id: string; slug: string };

/** Where to send someone to install the app on an account. */
export async function startInstall(userId: string, workspace: Workspace) {
  await authorizeAction(userId, workspace.id, "github.manage");
  await assertWithinPlan("github", workspace.id);
  return installUrl(requireApp(), seal({ workspaceId: workspace.id, workspaceSlug: workspace.slug, userId }).token);
}

/** Where to send someone to confirm who they are: after installing, or to refresh the repository list. */
export async function startSignIn(userId: string, workspace: Workspace, installationId?: number) {
  await authorizeAction(userId, workspace.id, "github.manage");
  await assertWithinPlan("github", workspace.id);
  const { token, verifier } = seal({ workspaceId: workspace.id, workspaceSlug: workspace.slug, userId, installationId });
  return authorizeUrl(requireApp(), token, verifier);
}

/**
 * Finishes connecting. With an installation id, links that one. Without, refreshes the ones linked
 * here, or links the person's only unlinked one. GitHub's token is used here and then forgotten.
 */
export async function finishSignIn(state: State, code: string, fetcher: typeof fetch = fetch): Promise<"connected" | "none" | "several" | "taken"> {
  const { workspaceId, userId } = state;
  await authorizeAction(userId, workspaceId, "github.manage");
  await assertWithinPlan("github", workspaceId);
  const app = requireApp();
  const token = await exchangeCode(app, code, state.verifier, fetcher);
  const accessible = await listUserInstallations(app, token, fetcher);

  let chosen = accessible.filter((row) => row.installationId === state.installationId);
  if (state.installationId === undefined) {
    const here = new Set((await selectInstallations(workspaceId)).map((row) => row.installationId));
    chosen = accessible.filter((row) => here.has(row.installationId));
    if (!chosen.length) {
      const linked = new Set(await selectLinkedInstallationIds(accessible.map((row) => row.installationId)));
      const free = accessible.filter((row) => !linked.has(row.installationId));
      if (free.length > 1) return "several";
      chosen = free;
    }
  }
  if (!chosen.length) return "none";
  for (const installation of chosen) {
    const repositories = await listUserRepositories(installation.installationId, token, fetcher);
    if (!(await upsertInstallation({ workspaceId }, userId, { ...installation, repositories }))) return "taken";
  }
  return "connected";
}

/* ------------------------------------------------------------------ Settings */

export async function getGithubSettings(userId: string, workspaceId: string) {
  await authorizeAction(userId, workspaceId, "github.manage");
  const [installations, followed] = await Promise.all([selectInstallations(workspaceId), selectFollowedRepositories({ workspaceId })]);
  return { available: githubApp() !== null, installations, followed };
}

const followSchema = z
  .object({ installationId: z.uuid(), repositoryId: z.number().int(), productId: z.uuid("Choose a product."), onRelease: z.boolean(), onPullRequest: z.boolean() })
  .refine((value) => value.onRelease || value.onPullRequest, "Choose releases, pull requests or both.");
export type FollowInput = z.input<typeof followSchema>;

/** Follows a repository, or changes how it is followed. */
export async function followRepository(userId: string, workspaceId: string, input: FollowInput) {
  await authorizeAction(userId, workspaceId, "github.manage");
  await assertWithinPlan("github", workspaceId);
  const parsed = followSchema.safeParse(input);
  if (!parsed.success) throw new AppError("invalid", parsed.error.issues[0].message);
  const { installationId, repositoryId, ...following } = parsed.data;
  const installation = (await selectInstallations(workspaceId)).find((row) => row.id === installationId);
  const repository = installation?.repositories.find((row) => row.id === repositoryId);
  if (!repository) throw new AppError("not_found", "This repository is not in the list any more. Refresh the list from GitHub.");
  if (!(await upsertFollowedRepository({ workspaceId }, userId, installationId, repository, following))) throw new AppError("not_found", "Product not found.");
}

export async function unfollowRepository(userId: string, workspaceId: string, id: string) {
  await authorizeAction(userId, workspaceId, "github.manage");
  if (!z.uuid().safeParse(id).success || !(await deleteFollowedRepository({ workspaceId }, userId, id))) throw new AppError("not_found", "Repository not found.");
}

export async function disconnectInstallation(userId: string, workspaceId: string, id: string) {
  await authorizeAction(userId, workspaceId, "github.manage");
  if (!z.uuid().safeParse(id).success || !(await deleteInstallation({ workspaceId }, userId, id))) throw new AppError("not_found", "Connection not found.");
}

/* ------------------------------------------------------------------ Events */

const repositorySchema = z.object({ id: z.number().int(), name: z.string(), full_name: z.string(), default_branch: z.string() });
const installationRef = z.object({ id: z.number().int() });
const releaseSchema = z.object({
  action: z.string(),
  installation: installationRef,
  repository: repositorySchema,
  release: z.object({ id: z.number().int(), tag_name: z.string(), name: z.string().nullable(), body: z.string().nullable(), html_url: z.url(), draft: z.boolean(), prerelease: z.boolean(), target_commitish: z.string() }),
});
const pullRequestSchema = z.object({
  action: z.string(),
  installation: installationRef,
  repository: repositorySchema,
  pull_request: z.object({ number: z.number().int(), title: z.string(), body: z.string().nullable(), html_url: z.url(), merged: z.boolean(), merge_commit_sha: z.string().nullable(), base: z.object({ ref: z.string() }) }),
});
const installationEventSchema = z.object({ action: z.string(), installation: installationRef });
const repositoriesEventSchema = z.object({ installation: installationRef, repositories_removed: z.array(z.object({ id: z.number().int() })) });

type Outcome = "drafted" | "handled" | "ignored" | "duplicate";

async function draftFrom(kind: "release" | "pull_request", installationId: number, repository: z.output<typeof repositorySchema>, draft: Omit<Parameters<typeof insertDraft>[2], "slug" | "productId">): Promise<Outcome> {
  const installation = await selectInstallation(installationId);
  if (!installation || !(await getEntitlements(installation.workspaceId)).features.github) return "ignored";
  const ctx = { workspaceId: installation.workspaceId };
  const followed = await selectEventRepository(ctx, installation.id, { id: repository.id, fullName: repository.full_name });
  if (!followed || !(kind === "release" ? followed.onRelease : followed.onPullRequest)) return "ignored";
  const row = await insertDraft(ctx, null, { ...draft, slug: draftSlug(draft.title), productId: followed.productId });
  return row ? "drafted" : "duplicate";
}

const isSha = (value: string) => /^[0-9a-f]{40}$/.test(value);

async function handleEvent(event: string, payload: unknown): Promise<Outcome> {
  switch (event) {
    case "release": {
      const { action, installation, repository, release } = releaseSchema.parse(payload);
      if (action !== "published" || release.draft || release.prerelease) return "ignored";
      const name = release.name?.trim();
      return draftFrom("release", installation.id, repository, {
        // Many releases are named after their tag, which says little on a changelog.
        title: name && name !== release.tag_name ? name.slice(0, 160) : `${repository.name} ${release.tag_name}`.slice(0, 160),
        contentMdx: markdownToMdx(release.body ?? ""),
        version: release.tag_name.slice(0, 40),
        source: { kind: "github_release", repository: repository.full_name, reference: release.tag_name, url: release.html_url, commitSha: isSha(release.target_commitish) ? release.target_commitish : null },
        sourceKey: `github:release:${release.id}`,
      });
    }
    case "pull_request": {
      const { action, installation, repository, pull_request: pull } = pullRequestSchema.parse(payload);
      // Merging into another branch is a step on the way, not something that shipped.
      if (action !== "closed" || !pull.merged || pull.base.ref !== repository.default_branch) return "ignored";
      return draftFrom("pull_request", installation.id, repository, {
        title: cleanTitle(pull.title),
        contentMdx: markdownToMdx(pull.body ?? ""),
        source: { kind: "github_pull_request", repository: repository.full_name, reference: `#${pull.number}`, url: pull.html_url, commitSha: pull.merge_commit_sha },
        sourceKey: `github:pull:${repository.id}:${pull.number}`,
      });
    }
    case "installation": {
      const { action, installation } = installationEventSchema.parse(payload);
      if (action === "deleted") await removeInstallation(installation.id);
      else if (action === "suspend") await setInstallationSuspended(installation.id, new Date());
      else if (action === "unsuspend") await setInstallationSuspended(installation.id, null);
      else return "ignored";
      return "handled";
    }
    case "installation_repositories": {
      const { installation, repositories_removed: removed } = repositoriesEventSchema.parse(payload);
      const linked = await selectInstallation(installation.id);
      if (!linked) return "ignored";
      await removeInstallationRepositories({ workspaceId: linked.workspaceId }, linked.id, removed.map((row) => row.id));
      return "handled";
    }
    default:
      return "ignored";
  }
}

/** Handles a verified event once. When handling fails, the delivery can be sent again from GitHub. */
export async function receiveGithubEvent(deliveryId: string, event: string, payload: unknown): Promise<Outcome> {
  if (!(await claimGithubEvent(deliveryId))) return "duplicate";
  try {
    return await handleEvent(event, payload);
  } catch (error) {
    await releaseGithubEvent(deliveryId);
    throw error;
  }
}
