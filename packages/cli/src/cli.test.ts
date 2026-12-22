import { execFile, execFileSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SCOPES } from "@/lib/scopes";
import { handleApiRequest } from "@/server/api/handler";
import { createApiKey } from "@/server/services/api-keys";
import { transitionUpdate } from "@/server/services/updates";
import { createUser, createWorkspaceFor, resetDatabase } from "@/test/db";

/** The built program, run as people run it, against the real API handlers over HTTP. */

const root = path.resolve(import.meta.dirname, "..");
const bin = path.join(root, "dist/moult.mjs");
let server: http.Server;
let origin: string;
let owner: Awaited<ReturnType<typeof createUser>>;
let workspaceId: string;
let key: string;
let dir: string;
let requests: string[] = [];
/** Answers the next requests with these statuses instead of handling them. */
let failNext: number[] = [];

function run(...args: string[]) {
  return new Promise<{ code: number; out: string; err: string }>((resolve) => {
    execFile(process.execPath, [bin, ...args], { cwd: dir, env: { NODE_ENV: "production", PATH: process.env.PATH, MOULT_API_KEY: key, MOULT_API_URL: origin } }, (error, out, err) => resolve({ code: error ? Number(error.code) : 0, out, err }));
  });
}
const write = async (files: Record<string, string>) => {
  for (const [name, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await writeFile(path.join(dir, name), content);
  }
};
const mdx = (front: string, body = "Hello.") => `---\n${front}\n---\n\n${body}\n`;
const writes = () => requests.filter((request) => !request.startsWith("GET"));
const list = async () => JSON.parse((await run("updates", "list", "--json")).out) as { slug: string; status: string; title: string; tags: string[]; content: string; hasUnpublishedChanges: boolean; id: string }[];

beforeAll(async () => {
  execFileSync(process.execPath, [path.join(root, "build.mjs")], { stdio: "pipe" });
  await resetDatabase();
  owner = await createUser("Olive Owner");
  server = http.createServer(async (request, response) => {
    requests.push(`${request.method} ${request.url}`);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const forced = failNext.shift();
    if (forced) return void response.writeHead(forced, forced === 429 ? { "retry-after": "1" } : {}).end("busy");
    const reply = await handleApiRequest(
      new Request(`http://localhost${request.url}`, { method: request.method, headers: request.headers as Record<string, string>, body: chunks.length ? Buffer.concat(chunks) : undefined }),
      () => {},
    );
    response.writeHead(reply.status, Object.fromEntries(reply.headers)).end(Buffer.from(await reply.arrayBuffer()));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);
afterAll(() => void server.close());

beforeEach(async () => {
  workspaceId = (await createWorkspaceFor(owner.id, "Acme")).id;
  key = (await createApiKey(owner.id, workspaceId, { name: "CI", scopes: [...SCOPES], expires: "never" })).key;
  dir = await mkdtemp(path.join(tmpdir(), "moult-cli-"));
  requests = [];
  failNext = [];
  return () => rm(dir, { recursive: true });
});

describe("validate", () => {
  it("passes good files without a key or a connection", async () => {
    await write({ "a.mdx": mdx("title: A"), "nested/b.mdx": mdx("title: B"), "node_modules/x/c.mdx": "broken", ".hidden/d.mdx": "broken", "notes.md": "ignored" });
    expect(await run("validate", ".")).toMatchObject({ code: 0, out: "2 files checked. No problems.\n" });
    expect(requests).toEqual([]);
  });

  it("names the file and line of every problem and exits with 1", async () => {
    await write({ "a.mdx": mdx("title: A", "ok\n\n{process.env.SECRET}"), "b.mdx": mdx("summary: no title"), "c.mdx": mdx("title: C\nslug: same"), "d.mdx": mdx("title: D\nslug: same"), "e.mdx": mdx("title: E", "![x](/assets/x.png)") });
    const { code, err } = await run("validate", ".");
    expect(code).toBe(1);
    expect(err).toMatch(/a\.mdx:7: /);
    expect(err).toMatch(/b\.mdx:1: title: Add a title/);
    expect(err).toMatch(/d\.mdx:1: c\.mdx has the same slug/);
    expect(err).toMatch(/e\.mdx: The image \/assets\/x\.png is a local path/);
    expect(err).toContain("4 of 5 files have problems.");
  });
});

describe("publish", () => {
  it("creates and publishes, then does nothing when run again", async () => {
    await write({ "dark-mode.mdx": mdx("title: Dark mode\nsummary: S\ncategory: features\ntags: [Design, API]\nversion: 1.10\nreleaseDate: 2026-01-02", "Hi **you**.\n\n* one\n* two"), "draft.mdx": mdx("title: Later\nstatus: draft") });
    const first = await run("publish", ".");
    expect(first, first.err).toMatchObject({ code: 0 });
    expect(first.out).toMatch(/dark-mode\.mdx: create, then publish\n {2}http/);
    expect(Object.fromEntries((await list()).map((row) => [row.slug, row.status]))).toEqual({ "dark-mode": "published", draft: "draft" });
    requests = [];
    const second = await run("publish", ".");
    expect(second.out).toBe("dark-mode.mdx: no changes\ndraft.mdx: no changes\n");
    expect(writes()).toEqual([]);
  });

  it("sends only what changed and puts it live", async () => {
    await write({ "a.mdx": mdx("title: A\ntags: [x]", "One.") });
    await run("publish", ".");
    await write({ "a.mdx": mdx("title: A", "Two.") });
    expect((await run("publish", "a.mdx")).out).toContain("a.mdx: edit content, tags, then publish the changes");
    expect((await list())[0]).toMatchObject({ content: "Two.\n", tags: [], status: "published", hasUnpublishedChanges: false });
  });

  it("changes nothing in a dry run, and says the same as the real run", async () => {
    await write({ "a.mdx": mdx("title: A") });
    const dry = await run("publish", ".", "--dry-run");
    expect(dry.out).toContain("a.mdx: create, then publish");
    expect(writes()).toEqual([]);
    await run("publish", ".");
    await write({ "a.mdx": mdx("title: A2") });
    requests = [];
    expect((await run("publish", ".", "--dry-run")).out).toContain("a.mdx: edit title, then publish the changes");
    expect(writes()).toEqual([]);
  });

  it("saves without publishing with --draft, and never takes anything down", async () => {
    await write({ "a.mdx": mdx("title: A") });
    await run("publish", ".", "--draft");
    expect((await list())[0].status).toBe("draft");
    await run("publish", ".");
    await write({ "a.mdx": mdx("title: A2\nstatus: draft") });
    await run("publish", ".");
    expect((await list())[0]).toMatchObject({ status: "published", hasUnpublishedChanges: true });
    await transitionUpdate(owner.id, workspaceId, (await list())[0].id, { transition: "archive" });
    await write({ "a.mdx": mdx("title: A3") });
    expect((await run("publish", ".")).out).toContain("left alone");
    expect((await list())[0]).toMatchObject({ status: "archived", title: "A2" });
  });

  it("schedules, once", async () => {
    const at = new Date(Date.now() + 86_400_000).toISOString();
    await write({ "a.mdx": mdx(`title: A\nstatus: scheduled\nscheduledFor: ${at}`) });
    expect((await run("publish", ".")).out).toContain("create, then schedule for");
    expect((await list())[0].status).toBe("scheduled");
    expect((await run("publish", ".")).out).toContain("no changes");
  });

  it("sends nothing when any file has a problem", async () => {
    await write({ "a.mdx": mdx("title: A"), "b.mdx": mdx("title: B", "<b>") });
    expect((await run("publish", ".")).code).toBe(1);
    expect(requests).toEqual([]);
  });

  it("carries on past a file the server refuses, and exits with 1", async () => {
    await write({ "a.mdx": mdx("title: A\nproduct: nope"), "b.mdx": mdx("title: B") });
    const { code, err } = await run("publish", ".");
    expect(code).toBe(1);
    expect(err).toContain('a.mdx: There is no product "nope".');
    expect((await list()).map((row) => row.slug)).toEqual(["b"]);
  });

  it("waits out rate limits and server errors without acting twice", async () => {
    await write({ "a.mdx": mdx("title: A") });
    failNext = [503, 429];
    expect((await run("publish", ".")).code).toBe(0);
    expect(await list()).toHaveLength(1);
  });
});

describe("updates", () => {
  it("lists, publishes and unpublishes by slug", async () => {
    await write({ "a.mdx": mdx("title: Alpha") });
    await run("publish", ".", "--draft");
    expect((await run("updates", "list")).out).toMatch(/^draft\s+a\s+Alpha\n$/);
    expect((await run("updates", "publish", "a")).out).toContain("a: published\n  http");
    expect((await run("updates", "list", "--status", "draft")).out).toBe("No updates.\n");
    expect((await run("updates", "unpublish", "a")).out).toContain("a: unpublished");
    expect(await run("updates", "publish", "nope")).toMatchObject({ code: 1, err: 'There is no update with the slug "nope".\n' });
  });
});

describe("mistakes", () => {
  it("are explained, with 2 for wrong usage and 1 for the rest", async () => {
    expect((await run("frobnicate")).code).toBe(2);
    expect((await run("publish")).code).toBe(2);
    expect((await run("publish", ".", "--nope")).code).toBe(2);
    expect((await run("updates")).code).toBe(2);
    expect(await run("validate", "missing")).toMatchObject({ code: 1, err: "missing does not exist.\n" });
    expect((await run("updates", "list", "--api-url", "http://example.com")).err).toContain("must use https");
    const good = key;
    key = "";
    expect((await run("updates", "list")).err).toContain("Set MOULT_API_KEY");
    key = "moult_live_wrong";
    const { code, err } = await run("updates", "list");
    expect(code).toBe(1);
    expect(err).not.toContain("moult_live_wrong");
    key = good;
  });
});

describe("preview", () => {
  it("renders the feed, pages, problems and images of a folder, and follows edits", async () => {
    await write({ "a.mdx": mdx("title: Alpha\ntags: [api]", '## Part\n\n<Callout type="warning">\nCareful.\n</Callout>'), "bad.mdx": mdx("title: Bad", "{1+1}"), "assets/i.png": "png", "assets/secret.txt": "secret", "outside.png": "outside" });
    const child = spawn(process.execPath, [bin, "preview", ".", "--port", "0"], { cwd: dir, env: { NODE_ENV: "production", PATH: process.env.PATH } });
    try {
      const url = await new Promise<string>((resolve) => child.stdout.on("data", (chunk) => /http:\S+/.exec(String(chunk)) && resolve(/http:\S+/.exec(String(chunk))![0])));
      const get = async (pathname: string) => {
        const response = await fetch(url + pathname);
        return { status: response.status, body: await response.text() };
      };
      const feed = await get("/");
      expect(feed.body).toContain("Alpha");
      expect(feed.body).toContain("These files will not publish");
      const page = await get("/a");
      expect(page.body).toContain('aria-label="Warning"');
      expect(page.body).toContain('id="part"');
      expect((await get("/_moult/preview.css")).body).toContain("bg-warning-subtle");
      expect((await get("/bad")).status).toBe(404);
      expect((await get("/assets/i.png")).body).toBe("png");
      for (const secret of ["/assets/secret.txt", "/assets/..%2foutside.png", "/assets/%2e%2e/outside.png"]) expect((await get(secret)).status, secret).toBe(404);
      await write({ "a.mdx": mdx("title: Beta") });
      expect((await get("/a")).body).toContain("Beta");
      const foreign = await new Promise<number>((resolve) => http.get(url, { headers: { host: "evil.example" } }, (response) => resolve(response.statusCode!)));
      expect(foreign).toBe(403);
    } finally {
      child.kill();
    }
  });
});
