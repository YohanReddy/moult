import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { Server } from "node:http";
import { capture as captureAt, expectAccessible, PORT, settle, signUp, siteOriginFor, upgrade } from "./helpers";
import { startCustomerSite } from "./subdirectory-proxy";

/*
 * Phase 3 public infrastructure, end to end: an owner publishes two updates, restyles the site in
 * Appearance (checking the live preview before anything is public), renames an update and follows
 * the old link, searches the site, connects a custom domain (local driver, *.localhost), and serves
 * the site under /changelog on their "own" site through a local reverse proxy.
 *
 * Host routing in Proxy caches each host for up to 30 seconds (D34), so steps that change where the
 * site lives wait for the change with expect.poll.
 */

const outDir = "moult-docs/screenshots/phase-3";
const run = Date.now().toString(36);
const email = `owner3-${run}@example.test`;
const workspaceName = `Lumen ${run}`;
const slug = `lumen-${run}`;
const siteOrigin = siteOriginFor(slug);
const customDomain = `updates.${slug}.localhost`;
const customOrigin = `http://${customDomain}:${PORT}`;
const customerPort = PORT + 101;
const customerOrigin = `http://localhost:${customerPort}`;
const HOST_CACHE = { timeout: 45_000, intervals: [1_000, 2_000, 5_000] };

// Waiting out the host cache makes some steps slower than the default 30 seconds.
test.describe.configure({ mode: "serial", timeout: 120_000 });

let context: BrowserContext;
let page: Page;
let customerSite: Server | undefined;

const capture = (target: Page, name: string) => captureAt(target, outDir, name);

async function status(url: string) {
  return (await page.request.get(url, { maxRedirects: 0 })).status();
}

async function publish(title: string, lines: string[]) {
  await page.goto(`/app/${slug}/updates`);
  await settle(page);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("option", { name: "New update" }).click();
  await expect(page).toHaveURL(/\/updates\/[0-9a-f-]{36}$/);
  await page.getByLabel("Title").fill(title);
  await page.getByRole("textbox", { name: "Update content" }).click();
  for (const [index, line] of lines.entries()) {
    if (index) await page.keyboard.press("Enter");
    await page.keyboard.type(line);
  }
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Update published")).toBeVisible();
  return page.getByLabel("Address").inputValue();
}

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  page = await context.newPage();
});

test.afterAll(async () => {
  customerSite?.close();
  await context.close();
});

test("an owner publishes two updates", async () => {
  await signUp(page, "Rafa Ortiz", email, `e2e-password-${run}`);
  await page.getByLabel("Company or team name").fill(workspaceName);
  await page.getByLabel("Product name").fill("Lumen Studio");
  await expect(page.getByText("Available.")).toBeVisible();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/${slug}/updates$`));
  // What this phase built is part of Pro.
  await upgrade(page, slug);

  await publish("Offline mode", ["Projects open without a connection and sync when you are back.", "## How sync works", "Changes merge by field, newest first."]);
  await publish("Faster exports", ["Exports of large projects finish in half the time."]);
});

test("appearance changes show in the preview first and go live on save", async () => {
  await page.goto(`/app/${slug}/appearance`);
  const preview = page.frameLocator('iframe[title="Site preview"]');
  await expect(preview.getByRole("heading", { level: 1, name: `What’s new in ${workspaceName}` })).toBeVisible();

  await page.getByLabel("Accent color", { exact: true }).fill("#c2410c");
  await page.getByRole("radio", { name: /^Modern/ }).check();
  await page.getByLabel("Headline").fill("Lumen ship notes");
  await page.getByLabel("Tagline").fill("Everything new in Lumen Studio, every week.");
  await page.getByRole("button", { name: "Add link" }).first().click();
  await page.getByLabel("Header links 1 label").fill("Docs");
  await page.getByLabel("Header links 1 address").fill("https://example.com/docs");
  await page.getByRole("textbox", { name: "Custom CSS" }).fill("h1 { letter-spacing: -0.02em; }");

  // The preview renders unsaved values; the public site does not have them yet.
  await expect(preview.getByRole("heading", { level: 1, name: "Lumen ship notes" })).toBeVisible();
  await expect(preview.getByRole("link", { name: "Docs" })).toBeVisible();
  await expect(page.getByText("Unsaved changes. Only you can see them in the preview.")).toBeVisible();
  expect(await (await page.request.get(`${siteOrigin}/`)).text()).not.toContain("Lumen ship notes");

  // Unsafe CSS is reported and blocks saving.
  await page.getByRole("textbox", { name: "Custom CSS" }).fill("body { background: url(https://example.com/x.png) }");
  await expect(page.getByText(/background: external resources, url\(\) and scripts are not allowed/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
  await page.getByRole("textbox", { name: "Custom CSS" }).fill("h1 { letter-spacing: -0.02em; }");
  await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();

  await settle(page);
  await expectAccessible(page);
  await page.screenshot({ path: `${outDir}/appearance-1440.png` });

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Appearance saved. Your site is updated.")).toBeVisible();
  await expect(page.getByText("Everything is saved.")).toBeVisible();

  const site = await context.newPage();
  await site.goto(`${siteOrigin}/`);
  await expect(site.getByRole("heading", { level: 1, name: "Lumen ship notes" })).toBeVisible();
  await expect(site.getByRole("link", { name: "Docs" }).first()).toHaveAttribute("href", "https://example.com/docs");
  const css = await site.locator("[data-moult-theme] style").first().textContent();
  expect(css).toContain("letter-spacing");
  await capture(site, "site-feed-custom");
  await site.close();
});

test("readers search the site and land on the update", async () => {
  const site = await context.newPage();
  const violations: string[] = [];
  site.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) violations.push(message.text());
  });
  const home = await site.goto(`${siteOrigin}/`);
  // Public pages carry a per-request nonce policy that the theme stylesheet and Next.js scripts run under.
  expect(home?.headers()["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
  await settle(site);
  await site.keyboard.press("/");
  const search = site.getByRole("combobox", { name: /Search/ });
  await expect(search).toBeFocused();
  await site.keyboard.type("sync");
  await expect(site.getByRole("option", { name: /Offline mode/ })).toBeVisible();
  await expectAccessible(site);
  await site.screenshot({ path: `${outDir}/site-search-1440.png` });
  await site.keyboard.press("Enter");
  await expect(site).toHaveURL(`${siteOrigin}/offline-mode`);
  await expect(site.getByRole("heading", { level: 1, name: "Offline mode" })).toBeVisible();
  // After a client-side navigation the title streams in just after the content.
  await expect(site).toHaveTitle(/^Offline mode/);
  await capture(site, "site-update-custom");
  // The dev overlay's own inline styles are the only thing the policy may refuse.
  expect(violations.filter((text) => !text.includes("inline style"))).toEqual([]);

  // A themed 404 for an address that never existed.
  const missing = await site.goto(`${siteOrigin}/never-published-${run}`);
  expect(missing?.status()).toBe(404);
  await expect(site.getByRole("heading", { name: "This page isn’t here" })).toBeVisible();
  await site.close();
});

test("renaming a published update keeps the old link working", async () => {
  await page.goto(`/app/${slug}/updates`);
  await page.getByRole("link", { name: "Faster exports" }).click();
  await settle(page);
  await page.getByLabel("Address").fill("export-speed");
  // Autosave runs after a pause in typing; the old address redirects once it has.
  await expect.poll(() => status(`${siteOrigin}/faster-exports`), { timeout: 15_000 }).toBe(308);

  const response = await page.request.get(`${siteOrigin}/faster-exports?from=email`, { maxRedirects: 0 });
  expect(response.status()).toBe(308);
  expect(response.headers().location).toBe(`${siteOrigin}/export-speed?from=email`);
  expect(await status(`${siteOrigin}/export-speed`)).toBe(200);
});

test("a custom domain becomes the site's address", async () => {
  await page.goto(`/app/${slug}/domains`);
  await page.getByLabel("Domain").fill(customDomain.toUpperCase());
  await page.getByRole("button", { name: "Add domain" }).click();
  await expect(page.getByText("Confirm ownership")).toBeVisible();
  await expect(page.getByText(`_moult-verify.${customDomain}`)).toBeVisible();
  await capture(page, "domains-pending");

  await page.getByRole("button", { name: "Check now" }).click();
  await expect(page.getByText(`${customDomain} is connected.`)).toBeVisible();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();
  await capture(page, "domains-active");

  await expect.poll(() => status(`${siteOrigin}/offline-mode`), HOST_CACHE).toBe(308);
  const moved = await page.request.get(`${siteOrigin}/offline-mode`, { maxRedirects: 0 });
  expect(moved.headers().location).toBe(`${customOrigin}/offline-mode`);
  const html = await (await page.request.get(`${customOrigin}/offline-mode`)).text();
  expect(html).toContain(`<link rel="canonical" href="${customOrigin}/offline-mode"/>`);

  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove domain" }).click();
  await expect(page.getByText(`${customDomain} removed`)).toBeVisible();
  await expect.poll(() => status(`${siteOrigin}/offline-mode`), HOST_CACHE).toBe(200);
});

test("the site serves under a path on the customer's own site", async () => {
  customerSite = await startCustomerSite({ port: customerPort, basePath: "/changelog", upstreamHost: `${slug}.localhost:${PORT}`, upstreamPort: PORT });

  await page.goto(`/app/${slug}/domains`);
  await page.getByLabel("Your site").fill(customerOrigin);
  await page.getByLabel("Path").fill("/changelog");
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Subdirectory hosting is on.")).toBeVisible();
  await capture(page, "domains-subdirectory");

  await expect.poll(() => status(`${customerOrigin}/changelog`), HOST_CACHE).toBe(200);
  const site = await context.newPage();
  await site.goto(`${customerOrigin}/changelog`);
  await expect(site.getByRole("heading", { level: 1, name: "Lumen ship notes" })).toBeVisible();
  // Styles and scripts come through the customer's /_moult path.
  const assets = await site.evaluate(() => [...document.querySelectorAll("script[src], link[rel=stylesheet]")].map((node) => node.getAttribute("src") ?? node.getAttribute("href")));
  expect(assets.length).toBeGreaterThan(0);
  for (const asset of assets) expect(asset).toMatch(/^\/_moult\//);

  await site.getByRole("link", { name: "Offline mode", exact: true }).click();
  await expect(site).toHaveURL(`${customerOrigin}/changelog/offline-mode`);
  await expect(site.getByRole("heading", { level: 2, name: "How sync works" })).toBeVisible();
  expect(await site.locator('link[rel="canonical"]').getAttribute("href")).toBe(`${customerOrigin}/changelog/offline-mode`);
  const feed = await (await site.request.get(`${customerOrigin}/changelog/rss.xml`)).text();
  expect(feed).toContain(`${customerOrigin}/changelog/offline-mode`);
  await capture(site, "site-subdirectory");
  await site.close();

  // The Moult address now sends readers to the customer's path.
  const moved = await page.request.get(`${siteOrigin}/export-speed`, { maxRedirects: 0 });
  expect(moved.status()).toBe(308);
  expect(moved.headers().location).toBe(`${customerOrigin}/changelog/export-speed`);

  await page.getByRole("button", { name: "Turn off" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByText("Subdirectory hosting is off.")).toBeVisible();
  await expect.poll(() => status(`${siteOrigin}/`), HOST_CACHE).toBe(200);
});
