import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { capture as captureAt, signUp, siteOriginFor } from "./helpers";

/*
 * Phase 6 analytics, end to end: people read a public changelog, search it and use the widget, and
 * the dashboard shows exactly those counts. A bot and a reader with Do Not Track are not in them.
 */

const outDir = "moult-docs/screenshots/phase-6";
const run = Date.now().toString(36);
const slug = `kestrel-${run}`;
const base = `/app/${slug}`;
const site = siteOriginFor(slug);

const DESKTOP = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";

test.describe.configure({ mode: "serial", timeout: 120_000 });

let context: BrowserContext;
let page: Page;
let host: Server;

test.beforeAll(async ({ browser }) => {
  host = createServer((_, response) => {
    response.writeHead(200, { "content-type": "text/html" });
    response.end(`<!doctype html><html lang="en"><title>Host app</title><body><h1>Host app</h1><script src="${site}/widget.js" async></script></body></html>`);
  });
  await new Promise<void>((done) => host.listen(0, "127.0.0.1", done));
  context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  page = await context.newPage();
});
test.afterAll(async () => {
  host?.close();
  await context.close();
});

async function publish(title: string, body: string) {
  await page.goto(`${base}/updates`);
  await page.getByRole("button", { name: /^(New update|Write the first update)$/ }).first().click();
  await expect(page).toHaveURL(/\/updates\/[0-9a-f-]{36}$/);
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  await page.getByRole("textbox", { name: "Update content" }).click();
  await page.keyboard.type(body);
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Update published")).toBeVisible();
}

/** Does something and waits until the server has answered the report it causes. */
async function counted(target: Page, act: () => Promise<unknown>) {
  const answered = target.waitForResponse((response) => response.url().endsWith("/api/collect"));
  await act();
  expect((await answered).status()).toBe(204);
}

/** A visitor of their own, whose requests to the collect endpoint are listed. */
async function reader(browser: Browser, userAgent?: string) {
  const own = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent });
  const reports: string[] = [];
  own.on("request", (request) => request.url().endsWith("/api/collect") && reports.push(request.postData() ?? ""));
  return { own, target: await own.newPage(), reports };
}

const bars = (title: string) => page.getByRole("heading", { name: title, exact: true }).locator("../..").getByRole("listitem");
const tile = (label: string) => page.getByRole("term").filter({ hasText: new RegExp(`^${label}$`) }).locator("..").getByRole("definition").first();

test("before anyone visits, the page says so and shows no numbers", async () => {
  await signUp(page, "Ines Falk", `owner7-${run}@example.test`, `e2e-password-${run}`);
  await page.getByLabel("Company or team name").fill(`Kestrel ${run}`);
  await page.getByLabel("Product name").fill("Web app");
  await expect(page.getByText("Available.")).toBeVisible();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`${base}/updates$`));
  await publish("Offline mode", "Projects open without a connection.");
  await expect(page.getByText("No views yet.")).toBeVisible();
  await publish("Dark theme", "Easy on the eyes at night.");
  await page.getByRole("link", { name: "Analytics" }).click();
  await expect(page.getByText("No data yet")).toBeVisible();
  await expect(page.getByRole("figure")).toHaveCount(0);
  await captureAt(page, outDir, "analytics-empty");
});

test("people read, search and use the widget, and others are left out", async ({ browser }) => {
  const desk = await reader(browser, DESKTOP);
  await counted(desk.target, () => desk.target.goto(site, { referer: "https://news.example/story?id=7" }));
  await counted(desk.target, () => desk.target.getByRole("link", { name: "Offline mode" }).first().click());
  await expect(desk.target).toHaveURL(`${site}/offline-mode`);
  await desk.target.getByRole("button", { name: "Search" }).click();
  await desk.target.getByRole("combobox", { name: "Search updates" }).fill("kubernetes");
  await expect(desk.target.getByText("No updates match “kubernetes”.")).toBeVisible();
  await counted(desk.target, () => desk.target.keyboard.press("Escape"));
  await desk.target.getByRole("combobox", { name: "Search updates" }).fill("night");
  await expect(desk.target.getByRole("option", { name: /Dark theme/ })).toBeVisible();
  await counted(desk.target, () => desk.target.keyboard.press("Enter"));
  await expect(desk.target).toHaveURL(`${site}/dark-theme`);

  await desk.target.goto(`http://127.0.0.1:${(host.address() as AddressInfo).port}/`);
  await counted(desk.target, () => desk.target.getByRole("button", { name: /What’s new/ }).click());
  const opened = desk.own.waitForEvent("page");
  await counted(desk.target, () => desk.target.getByRole("dialog").getByRole("link", { name: /Dark theme/ }).click());
  await expect.poll(() => desk.reports.length).toBe(8);
  await (await opened).waitForLoadState("networkidle");
  expect(desk.reports.map((body) => (JSON.parse(body) as { type: string }).type).sort()).toEqual(["page_view", "page_view", "page_view", "page_view", "search", "search", "widget_click", "widget_open"]);
  expect(await desk.own.cookies(site)).toEqual([]);

  const phone = await reader(browser, PHONE);
  await counted(phone.target, () => phone.target.goto(`${site}/dark-theme`));

  const quiet = await reader(browser, DESKTOP);
  await quiet.own.addInitScript(() => Object.defineProperty(navigator, "doNotTrack", { value: "1" }));
  await quiet.target.goto(site);
  await quiet.target.waitForLoadState("networkidle");
  expect(quiet.reports).toEqual([]);

  // Headless Chrome says so in its name, and is not a reader.
  const bot = await reader(browser);
  await counted(bot.target, () => bot.target.goto(site));
  for (const { own } of [desk, phone, quiet, bot]) await own.close();
});

test("the dashboard shows exactly those counts", async () => {
  await page.goto(`${base}/analytics`);
  await expect(tile("Views")).toContainText("5");
  await expect(tile("Visitors")).toContainText("2");
  await expect(tile("Widget opens")).toContainText("1");
  await expect(tile("Updates clicked")).toContainText("1");
  await expect(bars("Updates")).toHaveText(["Dark theme3", "Offline mode1"]);
  await expect(bars("Where readers came from")).toHaveText(["127.0.0.11", "news.example1"]);
  await expect(bars("Devices")).toHaveText(["Desktop4", "Phone1"]);
  await expect(bars("What readers searched for")).toHaveText(["kubernetes1", "night1"]);
  await expect(bars("Searches that found nothing")).toHaveText(["kubernetes1"]);
  await expect(page.getByText("Nobody clicked an update")).toHaveCount(0);

  const chart = page.getByRole("slider", { name: "Views and visitors, by day" });
  await chart.focus();
  await expect(chart).toHaveAttribute("aria-valuetext", /: 5 views, 2 visitors$/);
  await page.keyboard.press("ArrowLeft");
  await expect(chart).toHaveAttribute("aria-valuetext", /: 0 views, 0 visitors$/);
  await chart.blur();
  await captureAt(page, outDir, "analytics");

  await page.getByRole("link", { name: "7 days" }).click();
  await expect(page.getByRole("link", { name: "7 days" })).toHaveAttribute("aria-current", "true");
  await expect(tile("Views")).toContainText("5");
  await page.getByLabel("From").fill("2026-01-01");
  await page.getByLabel("To", { exact: true }).fill("2026-01-31");
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page).toHaveURL(/from=2026-01-01&to=2026-01-31$/);
  await expect(tile("Views")).toContainText("0");

  await page.goto(`${base}/analytics`);
  await bars("Updates").first().getByRole("link").click();
  const results = page.getByRole("region", { name: "Results" });
  await expect(results.getByRole("definition")).toHaveText(["3", "2", "1"]);
  await captureAt(page, outDir, "update-results");
});

test("the docs say what is counted", async () => {
  await page.goto("/docs/privacy");
  await expect(page.getByRole("heading", { name: "Analytics and privacy" })).toBeVisible();
  await captureAt(page, outDir, "docs-privacy");
});
