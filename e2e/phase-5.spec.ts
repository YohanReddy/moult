import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createHmac, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { capture as captureAt, emailLink, expectAccessible, PORT, settle, signUp, siteOriginFor } from "./helpers";

/*
 * Phase 5 distribution, end to end and through the real server: readers subscribe with a double
 * opt-in, get a published update by email, and leave with one click or on the preference page.
 * Then abuse, suppression, the subscriber list, and the widget on somebody else's page.
 *
 * No mail provider is involved: email lands in the dev outbox, and delivery events are signed with
 * the test server's secret (playwright.config.ts).
 */

const outDir = "moult-docs/screenshots/phase-5";
const run = Date.now().toString(36);
const slug = `heron-${run}`;
const site = siteOriginFor(slug);
const reader = (name: string) => `${name}-${run}@example.test`;
const RESEND_SECRET = Buffer.from("ZTJlLXJlc2VuZC1zZWNyZXQ=", "base64");

test.describe.configure({ mode: "serial", timeout: 120_000 });

let context: BrowserContext;
let page: Page;
let visitorContext: BrowserContext;
let visitor: Page;
let host: Server;
let hostUrl: string;

type Mail = { to: string; from: string; subject: string; text: string; html: string; headers: Record<string, string>; tags: Record<string, string> };

/** Everything the dev outbox holds for one address, oldest first. */
async function mailTo(address: string) {
  const outbox = path.resolve(".data/outbox");
  const files = (await readdir(outbox)).filter((file) => file.endsWith(".json") && Number(file.split("-")[0]) > parseInt(run, 36)).sort();
  const all = await Promise.all(files.map(async (file) => JSON.parse(await readFile(path.join(outbox, file), "utf8")) as Mail));
  return all.filter((mail) => mail.to === address);
}

const byte = () => Math.floor(Math.random() * 256);
/** Every call comes from its own network address, so rate limits meet only the tests about them, also across reruns. */
const from = (address = `10.${byte()}.${byte()}.${byte()}`) => ({ "x-forwarded-for": address, "x-real-ip": address });
const submit = (data: object, headers = from()) => page.request.post(`${site}/subscribe/submit`, { data, headers });

async function runJob(id: string) {
  const event = { name: "inngest/scheduled.timer", data: {} };
  const response = await page.request.post(`/api/inngest?fnId=moult-${id}&stepId=step`, {
    data: { version: 1, event, events: [event], steps: {}, ctx: { run_id: randomUUID(), attempt: 0, disable_immediate_execution: false, use_api: false, stack: { stack: [], current: 0 } } },
  });
  expect(response.ok(), await response.text()).toBe(true);
}

/** Subscribes through the endpoint and confirms on the page. */
async function join(address: string) {
  expect((await submit({ email: address })).status()).toBe(202);
  await visitor.goto(await emailLink(address, /(http\S+\/subscribe\/confirm\?token=\S+)/));
  await visitor.getByRole("button", { name: "Confirm subscription" }).click();
  await expect(visitor.getByRole("heading", { name: "You’re subscribed" })).toBeVisible();
}

async function writeUpdate(title: string, body: string) {
  await page.goto(`/app/${slug}/updates`);
  await page.getByRole("button", { name: /^(New update|Write the first update)$/ }).first().click();
  await expect(page).toHaveURL(/\/updates\/[0-9a-f-]{36}$/);
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  await page.getByRole("textbox", { name: "Update content" }).click();
  await page.keyboard.type(body);
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
}

test.beforeAll(async ({ browser }) => {
  // Somebody else's product: another origin, a strict policy, and styles that would wreck the widget.
  host = createServer((request, response) => {
    const query = new URL(request.url ?? "/", "http://host").searchParams;
    response.writeHead(200, { "content-type": "text/html", "content-security-policy": `default-src 'none'; style-src 'nonce-host'; script-src ${site}; connect-src ${site}` });
    response.end(`<!doctype html><html lang="en"><head><title>Host app</title>
      <style nonce="host">* { font-family: serif !important; } body { margin: 24px; } button { background: rgb(255, 0, 0) !important; font-size: 40px !important; } h2 { text-transform: uppercase !important; }</style></head>
      <body><main><h1>Host app</h1><h2 id="theirs">Orders</h2><button id="mine" type="button">Host button</button></main>
      <script src="${site}/widget.js" ${query.get("attributes") ?? ""} async></script></body></html>`);
  });
  await new Promise<void>((done) => host.listen(0, "127.0.0.1", done));
  hostUrl = `http://127.0.0.1:${(host.address() as AddressInfo).port}/`;
  const options = { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" } as const;
  context = await browser.newContext(options);
  page = await context.newPage();
  visitorContext = await browser.newContext(options);
  await visitorContext.route("**/subscribe/submit", (route) => route.continue({ headers: { ...route.request().headers(), ...from() } }));
  visitor = await visitorContext.newPage();
});

test.afterAll(async () => {
  host?.close();
  await context.close();
  await visitorContext.close();
});

const capture = (target: Page, name: string) => captureAt(target, outDir, name);

test("nobody can subscribe until the sender details are filled in", async () => {
  await signUp(page, "Mara Lind", `owner5-${run}@example.test`, `e2e-password-${run}`);
  await page.getByLabel("Company or team name").fill(`Heron ${run}`);
  await page.getByLabel("Product name").fill("Web app");
  await expect(page.getByText("Available.")).toBeVisible();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/${slug}/updates$`));

  expect((await visitor.goto(`${site}/subscribe`))?.status()).toBe(404);
  expect((await submit({ email: reader("early") })).status()).toBe(404);

  await page.getByRole("link", { name: "Subscribers" }).click();
  await expect(page.getByText("Nobody can subscribe yet.")).toBeVisible();
  await capture(page, "subscribers-empty");
  await page.getByRole("link", { name: "Add your sender details" }).click();
  await page.getByLabel("Sender name").fill("Heron");
  await page.getByLabel("Reply-to address").fill("hello@heron.test");
  await page.getByLabel("Postal address").fill("12 Harbour Lane\nBristol BS1 4QA, UK");
  await page.getByLabel("Privacy policy (optional)").fill("http://heron.test/privacy");
  await page.getByRole("button", { name: "Save email settings" }).click();
  await expect(page.getByText("Enter an address that starts with https://.")).toBeVisible();
  await page.getByLabel("Privacy policy (optional)").fill("https://heron.test/privacy");
  await page.getByRole("button", { name: "Save email settings" }).click();
  await expect(page.getByText("Email is ready.")).toBeVisible();
  await capture(page, "settings-email");

  await page.goto(`/app/${slug}/products`);
  await page.getByRole("button", { name: "New product" }).first().click();
  await page.getByRole("dialog").getByLabel("Name").fill("Mobile");
  await page.getByRole("dialog").getByRole("button", { name: "Create product" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("a reader subscribes, and is on the list only after confirming", async () => {
  await visitor.goto(`${site}/subscribe`);
  await capture(visitor, "site-subscribe");
  await visitor.getByLabel("Email address").fill(reader("ann"));
  await expect(visitor.getByLabel("Web app")).toBeHidden();
  await visitor.getByLabel("Only these").check();
  await visitor.getByLabel("Web app").check();
  await visitor.getByRole("button", { name: "Subscribe" }).click();
  await expect(visitor.getByText("Check your inbox.")).toBeVisible();

  const link = await emailLink(reader("ann"), /(http\S+\/subscribe\/confirm\?token=\S+)/);
  const [mail] = await mailTo(reader("ann"));
  expect(mail).toMatchObject({ subject: "Confirm your subscription to Heron", from: expect.stringContaining('"Heron" <') });
  await visitor.goto("about:blank");
  await visitor.setContent(mail.html);
  await expectAccessible(visitor);
  await visitor.screenshot({ path: `${outDir}/email-confirm.png`, fullPage: true });

  // A mail scanner opening the link must not confirm it.
  expect((await page.request.get(link)).status()).toBe(200);
  await page.goto(`/app/${slug}/subscribers`);
  await expect(page.getByRole("row", { name: new RegExp(reader("ann")) })).toContainText("Not confirmed");

  await visitor.goto(link);
  expect(await visitor.locator('meta[name="robots"]').getAttribute("content")).toContain("noindex");
  await expect(visitor.getByText("about Web app")).toBeVisible();
  await capture(visitor, "site-confirm");
  await visitor.getByRole("button", { name: "Confirm subscription" }).click();
  await expect(visitor.getByRole("heading", { name: "You’re subscribed" })).toBeVisible();
  await capture(visitor, "site-confirmed");
  await page.reload();
  await expect(page.getByRole("row", { name: new RegExp(reader("ann")) })).toContainText("Active");
});

test("the form works without JavaScript", async ({ browser }) => {
  const plain = await browser.newContext({ javaScriptEnabled: false, extraHTTPHeaders: from() });
  const tab = await plain.newPage();
  await tab.goto(`${site}/subscribe`);
  await tab.getByLabel("Email address").fill(reader("bob"));
  await tab.getByLabel("Only these").check();
  await tab.getByLabel("Web app").check();
  await tab.getByRole("button", { name: "Subscribe" }).click();
  await expect(tab).toHaveURL(`${site}/subscribe?state=sent`);
  await expect(tab.getByText("Check your inbox.")).toBeVisible();
  await tab.goto(await emailLink(reader("bob"), /(http\S+\/subscribe\/confirm\?token=\S+)/));
  await expect(tab.getByText("about Web app")).toBeVisible();
  await tab.getByRole("button", { name: "Confirm subscription" }).click();
  await expect(tab.getByRole("heading", { name: "You’re subscribed" })).toBeVisible();
  await plain.close();
  for (const name of ["cat", "dan"]) await join(reader(name));
});

test("publishing emails the subscribers, once each", async () => {
  await writeUpdate("Saved views", "Keep a filtered list and come back to it with one click.");
  await expect(page.getByText("Goes to 4 subscribers when this is published.")).toBeVisible();
  await page.getByRole("button", { name: "Send test email to me" }).click();
  await expect(page.getByText(`Test sent to owner5-${run}@example.test`)).toBeVisible();
  expect((await mailTo(`owner5-${run}@example.test`)).at(-1)?.subject).toBe("[Test] Saved views");
  await page.reload();
  await expect(page.getByRole("switch", { name: "Email subscribers" })).toBeChecked();
  await capture(page, "editor-email");

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("dialog").or(page.getByRole("alertdialog"))).toContainText("Publish and email 4 subscribers?");
  await settle(page);
  await expectAccessible(page);
  await page.screenshot({ path: `${outDir}/publish-confirm.png` });
  await page.getByRole("button", { name: "Publish and email" }).click();
  await expect(page.getByText("Update published")).toBeVisible();
  await runJob("continue-email-sends");
  await runJob("continue-email-sends");

  for (const name of ["ann", "bob", "cat", "dan"]) {
    const mails = (await mailTo(reader(name))).filter((mail) => mail.subject === "Saved views");
    expect(mails).toHaveLength(1);
    expect(mails[0].headers).toMatchObject({ "List-Unsubscribe": expect.stringContaining(`<${site}/unsubscribe?token=`), "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
    expect(mails[0].text).toContain("12 Harbour Lane");
    expect(mails[0].text).toContain("Keep a filtered list");
  }
  const [, update] = await mailTo(reader("ann"));
  await visitor.goto("about:blank");
  for (const width of [640, 390]) {
    await visitor.setViewportSize({ width, height: 900 });
    await visitor.setContent(update.html);
    await expectAccessible(visitor);
    await visitor.screenshot({ path: `${outDir}/email-update-${width}.png`, fullPage: true });
  }
  await visitor.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await expect(page.getByText("Emailed to 4 subscribers.")).toBeVisible();
});

test("one click unsubscribes, and opening the link alone does not", async () => {
  const [, mail] = await mailTo(reader("ann"));
  const link = /<(.+)>/.exec(mail.headers["List-Unsubscribe"])![1];
  await visitor.goto(link);
  await expect(visitor.getByRole("heading", { name: "Unsubscribe from Heron?" })).toBeVisible();
  await capture(visitor, "site-unsubscribe");
  // What a mail app sends (RFC 8058).
  const response = await page.request.post(link, { form: { "List-Unsubscribe": "One-Click" }, maxRedirects: 0, headers: from() });
  expect(response.status()).toBe(200);
  await visitor.reload();
  await expect(visitor.getByRole("heading", { name: "You’re not subscribed" })).toBeVisible();
});

test("the preference page changes products and unsubscribes", async () => {
  const link = await emailLink(reader("bob"), /(http\S+\/subscribe\/preferences\?token=\S+)/);
  await visitor.goto(link);
  await capture(visitor, "site-preferences");
  await expect(visitor.getByLabel("Web app")).toBeChecked();
  await visitor.getByLabel("Web app").uncheck();
  await visitor.getByRole("button", { name: "Save" }).click();
  await expect(visitor.getByText("Choose at least one product, or unsubscribe.")).toBeVisible();
  await visitor.getByLabel("Mobile").check();
  await visitor.getByRole("button", { name: "Save" }).click();
  await expect(visitor.getByRole("status")).toHaveText("Saved.");
  await expect(visitor.getByLabel("Mobile")).toBeChecked();
  await visitor.getByRole("button", { name: "Unsubscribe from everything" }).click();
  await expect(visitor.getByRole("heading", { name: "You’re not subscribed" })).toBeVisible();
});

test("the form gives nothing away and stops abuse", async () => {
  const known = await submit({ email: reader("cat") });
  const unknown = await submit({ email: reader("new") });
  expect([known.status(), await known.text()]).toEqual([unknown.status(), await unknown.text()]);
  const trapped = await submit({ email: reader("bot"), website: "https://spam.test" });
  expect([trapped.status(), await trapped.text()]).toEqual([unknown.status(), await unknown.text()]);
  await emailLink(reader("new"), /(http\S+\/subscribe\/confirm\?token=\S+)/);
  expect(await mailTo(reader("bot"))).toEqual([]);
  expect((await submit({ email: "not an address" })).status()).toBe(422);

  // Per address on the network, and per mailbox from anywhere.
  const one = from();
  const statuses: number[] = [];
  for (let i = 0; i < 12; i++) statuses.push((await submit({ email: reader(`flood-${i}`) }, one)).status());
  expect(statuses.slice(0, 10).every((status) => status === 202)).toBe(true);
  expect(statuses.at(-1)).toBe(429);
  const mailbox: number[] = [];
  for (let i = 0; i < 4; i++) mailbox.push((await submit({ email: reader("victim") })).status());
  expect(mailbox).toEqual([202, 202, 202, 429]);

  const link = await emailLink(reader("new"), /(http\S+\/subscribe\/confirm\?token=\S+)/);
  await visitor.goto(`${link.slice(0, -1)}${link.endsWith("0") ? "1" : "0"}`);
  await expect(visitor.getByRole("heading", { name: "This link doesn’t work" })).toBeVisible();
  await expectAccessible(visitor);
});

test("a bounce stops later email, and the dashboard shows it", async () => {
  const mail = (await mailTo(reader("cat"))).find((entry) => entry.subject === "Saved views")!;
  const body = JSON.stringify({ type: "email.bounced", created_at: new Date().toISOString(), data: { tags: mail.tags, bounce: { type: "Permanent", message: "No such user" } } });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", RESEND_SECRET).update(`msg_${run}.${timestamp}.${body}`).digest("base64");
  const send = (value: string) => page.request.post("/api/webhooks/resend", { data: body, headers: { "content-type": "application/json", "svix-id": `msg_${run}`, "svix-timestamp": timestamp, "svix-signature": value } });
  expect((await send("v1,bm90IGl0")).status()).toBe(401);
  expect((await send(`v1,${signature}`)).status()).toBe(200);

  await writeUpdate("Keyboard shortcuts", "Press the question mark key to see them all.");
  await expect(page.getByText("Goes to 1 subscriber when this is published.")).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Publish and email" }).click();
  await expect(page.getByText("Update published")).toBeVisible();
  await runJob("continue-email-sends");
  const got = async (name: string) => (await mailTo(reader(name))).some((entry) => entry.subject === "Keyboard shortcuts");
  expect([await got("ann"), await got("bob"), await got("cat"), await got("dan")]).toEqual([false, false, false, true]);

  await page.goto(`/app/${slug}/subscribers`);
  await capture(page, "subscribers");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth), "the page must not scroll sideways").toBe(390);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: /Bounced/ }).click();
  await expect(page.getByRole("row")).toHaveCount(2);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByRole("row", { name: new RegExp(reader("ann")) })).toBeVisible();
  await page.getByRole("searchbox").fill("dan-");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/q=dan-/);
  await expect(page.getByRole("row")).toHaveCount(2);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export CSV" }).click()]);
  const csv = await readFile(await download.path(), "utf8");
  expect(csv).toMatch(new RegExp(`^email,status.*\r\n${reader("dan")},active,All,`));
  expect(csv.trim().split("\r\n")).toHaveLength(2);

  await page.getByRole("button", { name: `Remove ${reader("dan")}` }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByText("Subscriber removed")).toBeVisible();
  await expect(page.getByText("Nobody matches these filters.")).toBeVisible();
  await page.getByRole("link", { name: "Sent emails" }).click();
  await expect(page.getByRole("row", { name: /Saved views/ })).toContainText("1 (25%)");
  await capture(page, "sent-emails");
});

test("the widget works on another site, by keyboard, without styles leaking", async () => {
  await visitor.goto(hostUrl);
  const launcher = visitor.getByRole("button", { name: /What’s new/ });
  await expect(launcher).toHaveAccessibleName(/^What’s new ?, 2 new$/);
  // Neither side's styles reach the other.
  expect(await launcher.evaluate((el) => [getComputedStyle(el).fontFamily, getComputedStyle(el).fontSize])).toEqual([expect.stringContaining("system-ui"), "14px"]);
  expect(await visitor.locator("#theirs").evaluate((el) => getComputedStyle(el).textTransform)).toBe("uppercase");
  expect(await visitor.locator("#mine").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(255, 0, 0)");

  await launcher.focus();
  await visitor.keyboard.press("Enter");
  const dialog = visitor.getByRole("dialog", { name: "What’s new" });
  await expect(dialog).toBeFocused();
  await expect(dialog.getByRole("link", { name: /Keyboard shortcuts/ })).toHaveAttribute("href", `${site}/keyboard-shortcuts`);
  await expectAccessible(visitor);
  for (const [name, width, height] of [["1440", 1440, 900], ["390", 390, 844]] as const) {
    await visitor.setViewportSize({ width, height });
    await visitor.screenshot({ path: `${outDir}/widget-${name}.png` });
  }
  await visitor.setViewportSize({ width: 1440, height: 900 });
  await visitor.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await visitor.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(launcher).toBeFocused();
  await expect(launcher).toHaveAccessibleName("What’s new");
  await visitor.reload();
  await expect(launcher).toHaveAccessibleName("What’s new");

  await launcher.click();
  await dialog.getByLabel("Email address").fill(reader("widget"));
  await dialog.getByRole("button", { name: "Subscribe" }).click();
  await expect(dialog.getByRole("status")).toContainText("Check your inbox.");
  await emailLink(reader("widget"), /(http\S+\/subscribe\/confirm\?token=\S+)/);
  await visitor.locator("#theirs").click();
  await expect(dialog).toBeHidden();

  await visitor.goto(`${hostUrl}?attributes=${encodeURIComponent('data-trigger="#mine" data-product="mobile" data-theme="dark"')}`);
  const own = visitor.getByRole("button", { name: "Host button" });
  await expect(own).toHaveAttribute("aria-expanded", "false");
  await expect(launcher).toHaveCount(0);
  await own.click();
  await expect(dialog.getByText("Nothing published yet.")).toBeVisible();
  await expectAccessible(visitor);
  await visitor.evaluate(() => (window as unknown as { MoultWidget: { destroy(): void } }).MoultWidget.destroy());
  await expect(visitor.locator("moult-widget")).toHaveCount(0);
});

test("the public site shows the form, and the docs explain the widget", async () => {
  await visitor.goto(site);
  await capture(visitor, "site-feed");
  await visitor.goto(`${site}/saved-views`);
  await expect(visitor.getByRole("heading", { name: "Get the next one by email" })).toBeVisible();
  await capture(visitor, "site-update");
  await visitor.goto(`http://localhost:${PORT}/docs/widget`);
  await capture(visitor, "docs-widget");
});
