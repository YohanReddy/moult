import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createUser, createWorkspaceFor, resetDatabase } from "@/test/db";
import { db } from "../db/client";
import { workspaceMembers } from "../db/schema";
import { AppError } from "../errors";
import { listProducts, createProduct } from "../services/taxonomy";
import { disconnectInstallation, finishSignIn, followRepository, getGithubSettings, readConnectState, startInstall, startSignIn, unfollowRepository, type FollowInput } from "../services/github";
import { getUpdate, listUpdates, trashUpdate } from "../services/updates";
import pullRequest from "./fixtures/pull-request-merged.json";
import release from "./fixtures/release-published.json";
import { handleGithubWebhook } from "./receiver";

const WEBHOOK_SECRET = "test-webhook-secret";
const REPO = 186853002;
type Workspace = Awaited<ReturnType<typeof createWorkspaceFor>>;
let owner: Awaited<ReturnType<typeof createUser>>;
let ws: Workspace;
let productId: string;

vi.mock("@/lib/env", async (load) => {
  const { env } = await load<typeof import("@/lib/env")>();
  return { env: { ...env, GITHUB_APP_SLUG: "changelog-test", GITHUB_APP_CLIENT_ID: "client", GITHUB_APP_CLIENT_SECRET: "secret", GITHUB_APP_WEBHOOK_SECRET: "test-webhook-secret" } };
});

/** GitHub, as far as connecting goes: who can see which installations and repositories. */
function github(installations: Record<number, { login: string; repositories: [number, string][] }>) {
  const calls: { url: string; body?: string }[] = [];
  const fetcher = (async (input: string, init?: RequestInit) => {
    calls.push({ url: input, body: init?.body as string });
    const url = new URL(input);
    if (url.pathname === "/login/oauth/access_token") return Response.json(JSON.parse(init!.body as string).code === "good" ? { access_token: "ghu_x", token_type: "bearer" } : { error: "bad_verification_code" });
    const page = Number(url.searchParams.get("page"));
    const slice = <T,>(rows: T[]) => rows.slice((page - 1) * 100, page * 100);
    if (url.pathname === "/user/installations") {
      return Response.json({ total_count: 1, installations: slice([{ id: 1, app_slug: "someone-elses-app", account: { login: "x" } }, ...Object.entries(installations).map(([id, { login }]) => ({ id: Number(id), app_slug: "changelog-test", account: { login } }))]) });
    }
    const id = Number(/\/user\/installations\/(\d+)\/repositories/.exec(url.pathname)?.[1]);
    return Response.json({ total_count: 1, repositories: slice(installations[id].repositories.map(([repo, full_name]) => ({ id: repo, full_name }))) });
  }) as typeof fetch;
  return { fetcher, calls };
}
const octo = { 4242: { login: "octo-org", repositories: [[REPO, "octo-org/hello-world"]] as [number, string][] } };

const stateOf = (url: string, userId = owner.id) => readConnectState(new URL(url).searchParams.get("state"), userId)!;
async function connect(workspace = ws, user = owner, installationId: number | undefined = 4242, world: Parameters<typeof github>[0] = octo) {
  return finishSignIn(stateOf(await startSignIn(user.id, workspace, installationId), user.id), "good", github(world).fetcher);
}
async function follow(input: Partial<FollowInput> = {}) {
  const { installations } = await getGithubSettings(owner.id, ws.id);
  await followRepository(owner.id, ws.id, { installationId: installations[0].id, repositoryId: REPO, productId, onRelease: true, onPullRequest: true, ...input });
}
const drafts = async (workspace = ws, user = owner) => (await listUpdates(user.id, workspace.id, {})).items;

function deliver(event: string, payload: unknown, options: { id?: string; secret?: string; signature?: string; body?: string; address?: string } = {}) {
  const body = options.body ?? JSON.stringify(payload);
  const signature = options.signature ?? `sha256=${createHmac("sha256", options.secret ?? WEBHOOK_SECRET).update(body).digest("hex")}`;
  return handleGithubWebhook(
    new Request("http://localhost/api/github/webhook", { method: "POST", body, headers: { "x-github-event": event, "x-github-delivery": options.id ?? crypto.randomUUID(), "x-hub-signature-256": signature, "x-real-ip": options.address ?? "192.0.2.1" } }),
  );
}
const outcome = async (response: Response) => ({ status: response.status, message: ((await response.json()) as { message: string }).message });

beforeEach(async () => {
  await resetDatabase();
  owner = await createUser("Olive Owner");
  ws = await createWorkspaceFor(owner.id, "Acme");
  productId = (await createProduct(owner.id, ws.id, { name: "API", slug: "api-product", description: "", accentColor: null, visibility: "public", logoAssetId: null })).id;
});

describe("connecting", () => {
  it("links an installation only after GitHub confirms the person can access it", async () => {
    const install = await startInstall(owner.id, ws);
    expect(install).toContain("https://github.com/apps/changelog-test/installations/new?state=");
    expect(await connect(ws, owner, 9999)).toBe("none");
    expect(await connect()).toBe("connected");
    const settings = await getGithubSettings(owner.id, ws.id);
    expect(settings.installations).toMatchObject([{ accountLogin: "octo-org", repositories: [{ id: REPO, fullName: "octo-org/hello-world" }] }]);
  });

  it("sends the PKCE verifier that matches the challenge, and rejects a bad code", async () => {
    const url = await startSignIn(owner.id, ws, 4242);
    const state = stateOf(url);
    const { fetcher, calls } = github(octo);
    await finishSignIn(state, "good", fetcher);
    expect(JSON.parse(calls[0].body!).code_verifier).toBe(state.verifier);
    expect(url).not.toContain(state.verifier);
    await expect(finishSignIn(state, "bad", fetcher)).rejects.toThrow("did not confirm");
  });

  it("refuses a state that is forged, expired or someone else's", async () => {
    const token = new URL(await startInstall(owner.id, ws)).searchParams.get("state")!;
    expect(readConnectState(token, owner.id)).toMatchObject({ workspaceId: ws.id });
    expect(readConnectState(token, "someone-else")).toBeNull();
    expect(readConnectState(token, owner.id, Date.now() + 31 * 60_000)).toBeNull();
    expect(readConnectState(`${token.slice(0, -4)}AAAA`, owner.id)).toBeNull();
    expect(readConnectState(null, owner.id)).toBeNull();
  });

  it("does not take an installation from another workspace", async () => {
    await connect();
    const other = await createWorkspaceFor(owner.id, "Second");
    expect(await connect(other)).toBe("taken");
    expect(await finishSignIn(stateOf(await startSignIn(owner.id, other)), "good", github(octo).fetcher)).toBe("none");
  });

  it("refreshes the repository list, and links a single installed app without its id", async () => {
    expect(await finishSignIn(stateOf(await startSignIn(owner.id, ws)), "good", github(octo).fetcher)).toBe("connected");
    const many = { 4242: { login: "octo-org", repositories: Array.from({ length: 150 }, (_, i) => [i + 1, `octo-org/r${i}`] as [number, string]) } };
    expect(await finishSignIn(stateOf(await startSignIn(owner.id, ws)), "good", github(many).fetcher)).toBe("connected");
    expect((await getGithubSettings(owner.id, ws.id)).installations[0].repositories).toHaveLength(150);
    const second = await createWorkspaceFor(owner.id, "Second");
    expect(await finishSignIn(stateOf(await startSignIn(owner.id, second)), "good", github({ 5: { login: "a", repositories: [] }, 6: { login: "b", repositories: [] } }).fetcher)).toBe("several");
  });

  it("follows only listed repositories, into products of the workspace, for owners and admins", async () => {
    await connect();
    const code = (promise: Promise<unknown>) => promise.then(() => "ok", (error) => (error as AppError).code);
    expect(await code(follow({ repositoryId: 1 }))).toBe("not_found");
    expect(await code(follow({ onRelease: false, onPullRequest: false }))).toBe("invalid");
    const outsider = await createUser("Oscar Outsider");
    const elsewhere = await createWorkspaceFor(outsider.id, "Globex");
    const [foreign] = await listProducts(outsider.id, elsewhere.id);
    expect(await code(follow({ productId: foreign.id }))).toBe("not_found");
    expect(await code(follow())).toBe("ok");
    const { followed, installations } = await getGithubSettings(owner.id, ws.id);
    expect(await code(unfollowRepository(outsider.id, elsewhere.id, followed[0].id))).toBe("not_found");
    expect(await code(disconnectInstallation(outsider.id, elsewhere.id, installations[0].id))).toBe("not_found");
    const editor = await createUser("Eddie Editor");
    await db.insert(workspaceMembers).values({ workspaceId: ws.id, userId: editor.id, role: "editor" });
    expect(await code(getGithubSettings(editor.id, ws.id))).toBe("forbidden");
    expect(await code(startInstall(editor.id, ws))).toBe("forbidden");
    expect(await code(unfollowRepository(owner.id, ws.id, followed[0].id))).toBe("ok");
    expect(await code(disconnectInstallation(owner.id, ws.id, installations[0].id))).toBe("ok");
  });
});

describe("events", () => {
  beforeEach(async () => {
    await connect();
    await follow();
  });

  it("turns a release into a draft in the mapped product, with its source", async () => {
    expect(await outcome(await deliver("release", release))).toEqual({ status: 200, message: "drafted" });
    const [row] = await drafts();
    const update = (await getUpdate(owner.id, ws.id, row.id))!;
    expect(update).toMatchObject({
      title: "hello-world v2.1.0",
      status: "draft",
      version: "v2.1.0",
      productId,
      authorId: null,
      source: { kind: "github_release", repository: "octo-org/hello-world", reference: "v2.1.0", url: release.release.html_url, commitSha: null },
    });
    expect(update.contentMdx).toContain("## What's Changed");
    expect(update.contentMdx).toContain("![Shot](https://user-images.githubusercontent.com/1/shot.png)");
    for (const gone of ["<details", "<!--", "Release notes generated"]) expect(update.contentMdx).not.toContain(gone);
  });

  it("turns a merged pull request into a draft with a cleaned title and safe text", async () => {
    await deliver("pull_request", pullRequest);
    const [row] = await drafts();
    const update = (await getUpdate(owner.id, ws.id, row.id))!;
    expect(update).toMatchObject({ title: "Add cursors", status: "draft", source: { kind: "github_pull_request", reference: `#${pullRequest.number}`, commitSha: pullRequest.pull_request.merge_commit_sha } });
    expect(update.contentMdx).toContain("Offsets were slow.");
    for (const gone of ["<script", "javascript:", "[x]", "Describe your change"]) expect(update.contentMdx).not.toContain(gone);
  });

  it("drafts once, whether GitHub repeats the delivery or sends the event anew, even after the draft was trashed", async () => {
    await deliver("release", release, { id: "same" });
    expect((await outcome(await deliver("release", release, { id: "same" }))).message).toBe("duplicate");
    await trashUpdate(owner.id, ws.id, (await drafts())[0].id);
    expect((await outcome(await deliver("release", release))).message).toBe("duplicate");
    expect(await drafts()).toHaveLength(0);
    const raced = await Promise.all(Array.from({ length: 5 }, () => deliver("pull_request", pullRequest).then(outcome)));
    expect(raced.filter((entry) => entry.message === "drafted")).toHaveLength(1);
  });

  it("ignores what did not ship", async () => {
    const variants: [string, unknown][] = [
      ["release", { ...release, action: "edited" }],
      ["release", { ...release, release: { ...release.release, prerelease: true } }],
      ["pull_request", { ...pullRequest, pull_request: { ...pullRequest.pull_request, merged: false } }],
      ["pull_request", { ...pullRequest, pull_request: { ...pullRequest.pull_request, base: { ref: "develop" } } }],
      ["pull_request", { ...pullRequest, repository: { ...pullRequest.repository, id: 1 } }],
      ["pull_request", { ...pullRequest, installation: { id: 77 } }],
      ["ping", { zen: "Keep it logically awesome." }],
      ["star", {}],
    ];
    for (const [event, payload] of variants) expect((await outcome(await deliver(event, payload))).message, event).toBe("ignored");
    await follow({ onPullRequest: false });
    expect((await outcome(await deliver("pull_request", pullRequest))).message).toBe("ignored");
    expect(await drafts()).toHaveLength(0);
  });

  it("rejects bad signatures, and slows an address down that keeps sending them", async () => {
    const body = JSON.stringify(release);
    const attempts = [
      deliver("release", release, { secret: "wrong" }),
      deliver("release", release, { signature: "" }),
      deliver("release", release, { signature: "sha1=abc" }),
      deliver("release", release, { signature: `sha256=${createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex")}`, body: body.replace("v2.1.0", "v9.9.9") }),
    ];
    for (const attempt of attempts) expect((await attempt).status).toBe(401);
    expect(await drafts()).toHaveLength(0);
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await deliver("release", release, { secret: "wrong", address: "192.0.2.99" })).status;
    expect(last).toBe(429);
    expect((await deliver("release", release)).status).toBe(200);
  });

  it("can be sent again after a payload it could not handle", async () => {
    expect((await deliver("release", { action: "published" }, { id: "broken" })).status).toBe(422);
    expect((await outcome(await deliver("release", release, { id: "broken" }))).message).toBe("drafted");
    expect((await deliver("release", null, { body: "{" })).status).toBe(400);
  });

  it("follows removals and uninstalls on GitHub", async () => {
    await deliver("installation", { action: "suspend", installation: { id: 4242 } });
    expect((await getGithubSettings(owner.id, ws.id)).installations[0].suspendedAt).not.toBeNull();
    await deliver("installation_repositories", { action: "removed", installation: { id: 4242 }, repositories_removed: [{ id: REPO }] });
    let settings = await getGithubSettings(owner.id, ws.id);
    expect([settings.followed, settings.installations[0].repositories]).toEqual([[], []]);
    await deliver("installation", { action: "deleted", installation: { id: 4242 } });
    settings = await getGithubSettings(owner.id, ws.id);
    expect(settings.installations).toEqual([]);
  });

  it("shows a renamed repository under its new name", async () => {
    await deliver("release", { ...release, repository: { ...release.repository, full_name: "octo-org/renamed" } });
    expect((await getGithubSettings(owner.id, ws.id)).followed[0].fullName).toBe("octo-org/renamed");
  });
});
