import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { execFile, execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import postgres from "postgres";
import { capture as captureAt, PORT, settle, signUp, siteOriginFor, upgrade } from "./helpers";

/*
 * Phase 4 developer platform, end to end and through the real server: an owner creates an API key,
 * publishes from the CLI, receives a signed webhook, exports and imports content, gets a draft from
 * a GitHub release, and finds all of it in the audit log.
 *
 * GitHub itself is not involved: the connection is written to the database the way the callback
 * writes it (its own tests cover that), and the release event is signed with the test server's
 * secret (playwright.config.ts).
 */

const outDir = "moult-docs/screenshots/phase-4";
const run = Date.now().toString(36);
const slug = `tern-${run}`;
const site = siteOriginFor(slug);
const origin = `http://localhost:${PORT}`;
const cli = path.resolve("packages/cli/dist/moult.mjs");

test.describe.configure({ mode: "serial", timeout: 120_000 });

let context: BrowserContext;
let page: Page;
let dir: string;
let receiver: Server;
let receiverUrl: string;
let answer = 200;
const received: { headers: IncomingHttpHeaders; body: string }[] = [];
let apiKey = "";
let secret = "";

const capture = (target: Page, name: string) => captureAt(target, outDir, name);
const developers = (tab: string) => `/app/${slug}/developers/${tab}`;

function moult(...args: string[]) {
  return new Promise<{ code: number; out: string }>((resolve) => {
    execFile(process.execPath, [cli, ...args], { cwd: dir, env: { ...process.env, MOULT_API_KEY: apiKey, MOULT_API_URL: origin } }, (error, out, err) => resolve({ code: error ? Number(error.code) : 0, out: out + err }));
  });
}

/** Calls the job endpoint the way the Inngest runner does, since no runner is up during tests. */
async function runJob(id: string) {
  const event = { name: "inngest/scheduled.timer", data: {} };
  const response = await page.request.post(`/api/inngest?fnId=moult-${id}&stepId=step`, {
    data: { version: 1, event, events: [event], steps: {}, ctx: { run_id: randomUUID(), attempt: 0, disable_immediate_execution: false, use_api: false, stack: { stack: [], current: 0 } } },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

test.beforeAll(async ({ browser }) => {
  execFileSync(process.execPath, [path.resolve("packages/cli/build.mjs")], { stdio: "pipe" });
  dir = await mkdtemp(path.join(tmpdir(), "moult-e2e-"));
  receiver = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += String(chunk);
    received.push({ headers: request.headers, body });
    response.writeHead(answer).end(answer === 200 ? "ok" : "not today");
  });
  await new Promise<void>((done) => receiver.listen(0, "127.0.0.1", done));
  receiverUrl = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/moult`;
  context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  page = await context.newPage();
});

test.afterAll(async () => {
  receiver?.close();
  await context.close();
  await rm(dir, { recursive: true, force: true });
});

test("an owner creates an API key, shown once", async () => {
  await signUp(page, "Noor Haddad", `owner4-${run}@example.test`, `e2e-password-${run}`);
  await page.getByLabel("Company or team name").fill(`Tern ${run}`);
  await page.getByLabel("Product name").fill("Tern");
  await expect(page.getByText("Available.")).toBeVisible();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/${slug}/updates$`));
  // What this phase built is part of Pro.
  await upgrade(page, slug);

  await page.getByRole("link", { name: "Developers" }).click();
  await expect(page).toHaveURL(new RegExp(`${developers("keys")}$`));
  await capture(page, "keys-empty");
  await page.getByRole("button", { name: "Create key" }).click();
  await page.getByRole("button", { name: "Create key" }).last().click();
  await expect(page.getByRole("alert").filter({ hasText: "Name the key." })).toBeVisible();
  await capture(page, "keys-create");
  await page.getByLabel("Name", { exact: true }).fill("Release pipeline");
  await page.getByRole("button", { name: "Create key" }).last().click();
  const shown = page.getByLabel("API key", { exact: true });
  await expect(shown).toHaveText(/^moult_live_/);
  apiKey = (await shown.innerText()).trim();
  await page.getByRole("button", { name: "I have saved it" }).click();
  await expect(page.getByText("Never used")).toBeVisible();
  expect(await page.content()).not.toContain(apiKey);
});

test("a webhook is added and tested, and failures are explained", async () => {
  await page.goto(developers("webhooks"));
  await page.getByRole("button", { name: "Add webhook" }).click();
  await page.getByLabel("URL", { exact: true }).fill(receiverUrl);
  await page.getByRole("checkbox", { name: /update\.created/ }).click();
  await capture(page, "webhook-create");
  await page.getByRole("button", { name: "Add webhook" }).last().click();
  secret = (await page.getByLabel("Signing secret", { exact: true }).innerText()).trim();
  expect(secret).toMatch(/^whsec_/);
  await page.getByRole("button", { name: "I have saved it" }).click();
  await expect(page.getByRole("heading", { name: receiverUrl })).toBeVisible();

  answer = 500;
  await page.getByRole("button", { name: "Send test event" }).click();
  await expect(page.getByText("Answered 500.").filter({ visible: true }).first()).toBeVisible();
  answer = 200;
  await page.getByText("webhook.test").first().click();
  await capture(page, "webhook-detail");
  await page.getByRole("button", { name: "Redeliver" }).click();
  await expect(page.getByText("Your server accepted the event.")).toBeVisible();
  // A redelivery repeats the id and the payload, so receivers can tell it is the same event.
  expect(received).toHaveLength(2);
  expect(received[1].headers["webhook-id"]).toBe(received[0].headers["webhook-id"]);
  expect(received[1].body).toBe(received[0].body);
});

test("the CLI publishes a folder, and the webhook says so", async () => {
  received.length = 0;
  await writeFile(path.join(dir, "faster-sync.mdx"), "---\ntitle: Faster sync\ntags: [performance]\n---\n\nLarge projects now sync in **seconds**.\n");
  expect(await moult("validate", ".")).toMatchObject({ code: 0 });
  const dry = await moult("publish", ".", "--dry-run");
  expect(dry, dry.out).toMatchObject({ code: 0 });
  expect((await page.request.get(`${site}/faster-sync`)).status()).toBe(404);

  const published = await moult("publish", ".");
  expect(published, published.out).toMatchObject({ code: 0 });
  await page.goto(`${site}/faster-sync`);
  await expect(page.getByRole("heading", { name: "Faster sync" })).toBeVisible();

  const event = () => received.find(({ body }) => (JSON.parse(body) as { type: string }).type === "update.published");
  await runJob("sweep-webhooks");
  await expect.poll(event).toBeTruthy();
  const { headers, body } = event()!;
  const signature = createHmac("sha256", Buffer.from(secret.slice("whsec_".length), "base64")).update(`${String(headers["webhook-id"])}.${String(headers["webhook-timestamp"])}.${body}`).digest("base64");
  expect(headers["webhook-signature"]).toBe(`v1,${signature}`);
  expect(JSON.parse(body)).toMatchObject({ data: { update: { title: "Faster sync", status: "published" } } });

  await moult("updates", "unpublish", "faster-sync");
  expect((await page.request.get(`${site}/faster-sync`)).status()).toBe(404);
});

test("content is exported, checked and imported again", async () => {
  await page.goto(developers("transfer"));
  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download zip" }).click();
  const files = unzipSync(await readFile(await (await downloading).path()));
  const name = Object.keys(files).find((file) => file.endsWith("faster-sync.mdx"))!;
  expect(strFromU8(files[name])).toContain("title: Faster sync");

  const added = "---\ntitle: Keyboard shortcuts\nstatus: published\n---\n\nPress `?` to see them all.\n";
  const hostile = "---\ntitle: Broken\n---\n\n<script>alert(1)</script>\n";
  await page.getByLabel("Zip file").setInputFiles({
    name: "content.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(zipSync({ ...files, "updates/keyboard-shortcuts.mdx": strToU8(added), "updates/broken.mdx": strToU8(hostile) })),
  });
  await expect(page.getByText("content.zip: 1 new, 0 to replace, 1 to skip, 1 problem.")).toBeVisible();
  expect((await page.request.get(`${site}/keyboard-shortcuts`)).status()).toBe(404);
  await capture(page, "import-review");
  await page.getByRole("button", { name: "Import 1 file" }).click();
  await expect(page.getByText("Done. 1 update imported")).toBeVisible();
  await page.goto(`${site}/keyboard-shortcuts`);
  await expect(page.getByRole("heading", { name: "Keyboard shortcuts" })).toBeVisible();
});

test("a GitHub release becomes a draft that says where it came from", async () => {
  await page.goto(developers("github"));
  await expect(page.getByText("No GitHub account connected")).toBeVisible();
  await capture(page, "github-empty");
  const start = await page.request.get(developers("github/connect"), { maxRedirects: 0 });
  expect(start.headers().location).toMatch(/^https:\/\/github\.com\/apps\/moult-e2e\/installations\/new\?state=/);

  const fixture = await readFile("src/server/github/fixtures/release-published.json", "utf8");
  const installationId = Date.now();
  const event = JSON.stringify({ ...(JSON.parse(fixture) as object), installation: { id: installationId } });
  process.loadEnvFile(".env");
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  await sql.begin(async (tx) => {
    const [{ id }] = await tx`select id from workspaces where slug = ${slug}`;
    await tx`select set_config('app.workspace_id', ${id as string}, true)`;
    await tx`insert into github_installations (workspace_id, installation_id, account_login, repositories) values (${id as string}, ${installationId}, 'octo-org', ${tx.json([{ id: 186853002, fullName: "octo-org/hello-world" }])})`;
  });
  await sql.end();

  await page.reload();
  await page.getByRole("button", { name: "Add repository" }).click();
  await page.getByLabel("Repository", { exact: true }).click();
  await page.getByRole("option", { name: "octo-org/hello-world" }).click();
  await page.getByRole("button", { name: "Add repository" }).last().click();
  await expect(page.getByText("Releases → Tern")).toBeVisible();
  await capture(page, "github-connected");

  const post = (signature: string) =>
    page.request.post("/api/github/webhook", { data: event, headers: { "content-type": "application/json", "x-github-event": "release", "x-github-delivery": randomUUID(), "x-hub-signature-256": signature } });
  expect((await post(`sha256=${"0".repeat(64)}`)).status()).toBe(401);
  const good = `sha256=${createHmac("sha256", "e2e-webhook-secret").update(event).digest("hex")}`;
  expect((await post(good)).ok()).toBe(true);
  // The same release again, as GitHub may send it, changes nothing.
  expect((await post(good)).ok()).toBe(true);

  await page.goto(`/app/${slug}/updates`);
  const draft = page.getByRole("link", { name: /v2\.1\.0/ });
  await expect(draft).toHaveCount(1);
  await draft.click();
  await expect(page.getByRole("link", { name: "Release v2.1.0" })).toHaveAttribute("href", "https://github.com/octo-org/hello-world/releases/tag/v2.1.0");
  await capture(page, "editor-source");
});

test("the audit log names keys and GitHub, and a revoked key stops working", async () => {
  await page.goto(`/app/${slug}/audit`);
  await expect(page.getByText(/API key “Release pipeline”/).first()).toBeVisible();
  await expect(page.getByText("GitHub", { exact: true }).first()).toBeVisible();
  await capture(page, "audit");

  await page.goto(developers("keys"));
  await expect(page.getByText(/Used /)).toBeVisible();
  await capture(page, "keys");
  await page.getByRole("button", { name: "Revoke Release pipeline" }).click();
  await page.getByRole("button", { name: "Revoke key" }).click();
  await expect(page.getByText("Revoked", { exact: true })).toBeVisible();
  expect((await page.request.get("/api/v1/updates", { headers: { authorization: `Bearer ${apiKey}` } })).status()).toBe(401);
  expect((await moult("updates", "list")).code).not.toBe(0);
});

test("the developer docs are readable and accessible", async ({ page: visitor }) => {
  for (const doc of ["api", "webhooks", "cli", "github", "files"]) {
    await visitor.goto(`/docs/${doc}`);
    await expect(visitor.getByRole("heading", { level: 1 })).toBeVisible();
    await settle(visitor);
    await capture(visitor, `docs-${doc}`);
  }
});
