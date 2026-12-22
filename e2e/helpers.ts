import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

const outbox = path.join(process.cwd(), ".data/outbox");

/** The dev server's port (playwright.config.ts starts it there). Sites are <slug>.localhost:<port>. */
export const PORT = Number(process.env.PORT ?? 3000);
export const siteOriginFor = (slug: string) => `http://${slug}.localhost:${PORT}`;

/** Waits for the page to be quiet, hides the dev overlay and waits for fonts, so screenshots are stable. */
export async function settle(target: Page) {
  await target.waitForLoadState("networkidle");
  // Set through the DOM, not a style tag: public pages run under a nonce CSP that refuses injected styles.
  await target.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => (el as HTMLElement).style.setProperty("display", "none", "important")));
  await target.evaluate(() => document.fonts.ready);
}

export async function expectAccessible(target: Page) {
  const results = await new AxeBuilder({ page: target }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

/** Axe plus a full-page screenshot at desktop and phone widths. */
export async function capture(target: Page, outDir: string, name: string) {
  for (const width of [1440, 390]) {
    await target.setViewportSize({ width, height: width > 600 ? 900 : 844 });
    await settle(target);
    await expectAccessible(target);
    await target.screenshot({ path: `${outDir}/${name}-${width}.png`, fullPage: true });
  }
  await target.setViewportSize({ width: 1440, height: 900 });
}

/** The first link matching `pattern` in the newest email sent to `to` from the dev outbox. */
export async function emailLink(to: string, pattern: RegExp) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const files = (await readdir(outbox).catch(() => [])).filter((file) => file.endsWith(".json")).sort().reverse();
    for (const file of files.slice(0, 20)) {
      const message = JSON.parse(await readFile(path.join(outbox, file), "utf8")) as { to: string; text: string };
      const link = message.to === to ? pattern.exec(message.text)?.[1] : undefined;
      if (link) return link;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No matching email for ${to}`);
}

/** Signs up a new account and confirms its email through the dev outbox. Lands on /app/new. */
export async function signUp(page: Page, name: string, email: string, password: string) {
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password").fill(password);
  const inbox = page.getByRole("heading", { name: "Check your inbox" });
  const limited = page.getByText("Too many requests");
  // Parallel workers all sign up from one address, and Better Auth limits sign-ups per address
  // over a short window. Wait it out and try again, as a person would.
  for (let attempt = 0; ; attempt++) {
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(inbox.or(limited)).toBeVisible();
    if (await inbox.isVisible()) break;
    expect(attempt, "sign-up stayed rate limited").toBeLessThan(3);
    await page.waitForTimeout(11_000);
  }
  await page.goto(await emailLink(email, /(http:\/\/\S+verify-email\S+)/));
  await expect(page).toHaveURL(/\/app\/new$/);
}

/** Buys Pro the way an owner does: billing page, checkout at the stand-in for Dodo, and back. */
export async function upgrade(page: Page, slug: string) {
  await page.goto(`/app/${slug}/settings/billing`);
  await page.getByRole("button", { name: "Upgrade to Pro" }).click();
  await page.getByRole("button", { name: "Pay now" }).click();
  await expect(page.getByText("You’re on Pro.")).toBeVisible({ timeout: 30_000 });
}

/** Runs a scheduled job now, the way Inngest would. */
export async function runJob(page: Page, id: string) {
  const event = { name: "inngest/scheduled.timer", data: {} };
  const response = await page.request.post(`/api/inngest?fnId=moult-${id}&stepId=step`, {
    data: { version: 1, event, events: [event], steps: {}, ctx: { run_id: randomUUID(), attempt: 0, disable_immediate_execution: false, use_api: false, stack: { stack: [], current: 0 } } },
  });
  expect(response.ok(), await response.text()).toBe(true);
}
