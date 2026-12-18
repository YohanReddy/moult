import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const outbox = path.join(process.cwd(), ".data/outbox");

/** Waits for the page to be quiet, hides the dev overlay and waits for fonts, so screenshots are stable. */
export async function settle(target: Page) {
  await target.waitForLoadState("networkidle");
  await target.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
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
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await page.goto(await emailLink(email, /(http:\/\/\S+verify-email\S+)/));
  await expect(page).toHaveURL(/\/app\/new$/);
}
