import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/*
 * Phase 1 vertical slice, end to end against the dev server and its database:
 * sign up, confirm email (read from the dev outbox), create a workspace, write an update,
 * publish it and read it on the public site. Screenshots and axe run on every screen on the way.
 */

const outDir = "moult-docs/screenshots/phase-1";
const outbox = path.join(process.cwd(), ".data/outbox");
const run = Date.now().toString(36);
const email = `e2e-${run}@example.test`;
const password = `e2e-password-${run}`;
const workspaceName = `Ferry ${run}`;
const slug = `ferry-${run}`;
const siteOrigin = `http://${slug}.localhost:3000`;

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let page: Page;

async function settle(target: Page) {
  await target.waitForLoadState("networkidle");
  await target.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await target.evaluate(() => document.fonts.ready);
}

async function expectAccessible(target: Page) {
  const results = await new AxeBuilder({ page: target }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

/** Axe plus a full-page screenshot at desktop and phone widths. */
async function capture(target: Page, name: string) {
  for (const width of [1440, 390]) {
    await target.setViewportSize({ width, height: width > 600 ? 900 : 844 });
    await settle(target);
    await expectAccessible(target);
    await target.screenshot({ path: `${outDir}/${name}-${width}.png`, fullPage: true });
  }
  await target.setViewportSize({ width: 1440, height: 900 });
}

async function verificationLink(to: string) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const files = (await readdir(outbox).catch(() => [])).filter((file) => file.endsWith(".json")).sort().reverse();
    for (const file of files.slice(0, 20)) {
      const message = JSON.parse(await readFile(path.join(outbox, file), "utf8")) as { to: string; text: string };
      const link = message.to === to ? /(http:\/\/\S+verify-email\S+)/.exec(message.text)?.[1] : undefined;
      if (link) return link;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No verification email for ${to}`);
}

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  page = await context.newPage();
});

test.afterAll(async () => {
  await context.close();
});

test("sign up and confirm the email address", async () => {
  await page.goto("/sign-up");
  await capture(page, "sign-up");
  await page.getByLabel("Name").fill("Tomás Ferreira");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();

  await page.goto(await verificationLink(email));
  await expect(page).toHaveURL(/\/app\/new$/);
});

test("create a workspace", async () => {
  await expect(page.getByRole("heading", { name: "Set up your changelog" })).toBeVisible();
  await page.getByLabel("Company or team name").fill(workspaceName);
  await page.getByLabel("Product name").fill("Ferry Cloud");
  await expect(page.getByLabel("Changelog address")).toHaveValue(slug);
  await expect(page.getByText("Available.")).toBeVisible();
  await capture(page, "onboarding");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/${slug}/updates$`));
  await expect(page.getByText("No updates yet")).toBeVisible();
  await capture(page, "updates-empty");
});

test("write and publish the first update", async () => {
  await page.getByRole("button", { name: "Write the first update" }).click();
  await expect(page).toHaveURL(/\/updates\/[0-9a-f-]{36}$/);

  await page.getByLabel("Title").fill("Scheduled exports");
  const body = page.getByRole("textbox", { name: "Update content" });
  await body.click();
  // Typed key by key, so the editor's Markdown shortcuts run as they would for a person.
  await page.keyboard.type("Export any report on a schedule and get it by email. ");
  await page.keyboard.press("Enter");
  await page.keyboard.type("## How it works");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- Pick a report");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Choose a time");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Exports arrive as CSV.");

  await expect(body.getByRole("heading", { name: "How it works" })).toBeVisible();
  await expect(body.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible({ timeout: 10_000 });
  await capture(page, "editor-visual");

  await page.getByRole("button", { name: "MDX" }).click();
  await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".monaco-editor")).toContainText("## How it works");
  await page.screenshot({ path: `${outDir}/editor-source-1440.png` });
  await page.getByRole("button", { name: "Visual" }).click();

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Update published")).toBeVisible();
  await expect(page.getByRole("button", { name: "Published" })).toBeDisabled();
});

test("read it on the public site", async () => {
  const site = await context.newPage();
  await site.goto(`${siteOrigin}/`);
  await expect(site.getByRole("heading", { name: `What’s new in ${workspaceName}` })).toBeVisible();
  await expect(site.getByRole("link", { name: "Scheduled exports", exact: true })).toBeVisible();
  await expect(site).toHaveTitle(`${workspaceName} Changelog`);
  await capture(site, "site-feed");

  await site.getByRole("link", { name: "Scheduled exports", exact: true }).click();
  await expect(site).toHaveURL(`${siteOrigin}/scheduled-exports`);
  await expect(site.getByRole("heading", { level: 2, name: "How it works" })).toBeVisible();
  await expect(site).toHaveTitle(`Scheduled exports · ${workspaceName} Changelog`);
  await capture(site, "site-update");

  const rss = await site.request.get(`${siteOrigin}/rss.xml`);
  expect(rss.status()).toBe(200);
  expect(await rss.text()).toContain("<title>Scheduled exports</title>");
  await site.close();
});

test("drafts and unknown addresses stay private", async () => {
  await page.goto(`/app/${slug}/updates`);
  await settle(page);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("option", { name: "New update" }).click();
  await expect(page).toHaveURL(/\/updates\/[0-9a-f-]{36}$/);
  await page.getByLabel("Title").fill("Secret roadmap item");
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible({ timeout: 10_000 });

  const draftSlug = await page.getByLabel("Address").inputValue();
  expect((await page.request.get(`${siteOrigin}/${draftSlug}`)).status()).toBe(404);
  expect(await (await page.request.get(`${siteOrigin}/rss.xml`)).text()).not.toContain("Secret roadmap item");
  expect(await (await page.request.get(`${siteOrigin}/sitemap.xml`)).text()).not.toContain(draftSlug);
  expect((await page.request.get(`http://nobody-${run}.localhost:3000/`)).status()).toBe(404);
  expect((await page.request.get(`/sites/${slug}`)).status()).toBe(404);
});

test("settings and members", async () => {
  await page.goto(`/app/${slug}/settings`);
  await expect(page.getByRole("heading", { name: "Members" })).toBeVisible();
  await page.getByLabel("Email address").fill(`teammate-${run}@example.test`);
  await page.getByRole("button", { name: "Invite" }).click();
  await expect(page.getByText(`Invitation sent to teammate-${run}@example.test`)).toBeVisible();
  await expect(page.getByText("Pending invitations")).toBeVisible();
  await capture(page, "settings");
});
