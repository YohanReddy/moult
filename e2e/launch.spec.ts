import { expect, test } from "@playwright/test";
import { capture, emailLink, runJob, signUp, siteOriginFor, upgrade } from "./helpers";

/*
 * The whole product in one sitting, as a customer meets it: sign up, pay, publish, reach a
 * subscriber by email, and see them read it. The parts have their own tests; this one is about the
 * joins between them. Dodo is the stand-in and email lands in the dev outbox.
 */

const run = Date.now().toString(36);
const slug = `osprey-${run}`;
const site = siteOriginFor(slug);
const base = `/app/${slug}`;
const READER = `reader-${run}@example.test`;

test("sign up, upgrade, publish, email a subscriber, and see the visit", async ({ browser }) => {
  test.setTimeout(150_000);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  // Not headless Chrome's own name, which analytics rightly leaves out.
  const address = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 256)).join(".")}`;
  const visitorContext = await browser.newContext({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36" });
  await visitorContext.route("**/subscribe/submit", (route) => route.continue({ headers: { ...route.request().headers(), "x-forwarded-for": address, "x-real-ip": address } }));
  const visitor = await visitorContext.newPage();

  await test.step("sign up and create a workspace", async () => {
    await signUp(page, "Ola Prey", `owner-${run}@example.test`, `e2e-password-${run}`);
    await page.getByLabel("Company or team name").fill(`Osprey ${run}`);
    await page.getByLabel("Product name").fill("Web app");
    await expect(page.getByText("Available.")).toBeVisible();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await expect(page).toHaveURL(new RegExp(`${base}/updates$`));
  });

  await test.step("pay for Pro", () => upgrade(page, slug));

  await test.step("open the changelog to subscribers", async () => {
    await page.goto(`${base}/settings`);
    await page.getByLabel("Sender name").fill("Osprey");
    await page.getByLabel("Reply-to address").fill("hello@osprey.test");
    await page.getByLabel("Postal address").fill("1 Quay Street, Bristol BS1 4QA, UK");
    await page.getByRole("button", { name: "Save email settings" }).click();
    await expect(page.getByText("Email is ready.")).toBeVisible();
  });

  await test.step("a reader subscribes and confirms", async () => {
    await visitor.goto(`${site}/subscribe`);
    await visitor.getByLabel("Email address").fill(READER);
    await visitor.getByRole("button", { name: "Subscribe" }).click();
    await expect(visitor.getByText("Check your inbox.")).toBeVisible();
    await visitor.goto(await emailLink(READER, /(http\S+\/subscribe\/confirm\?token=\S+)/));
    await visitor.getByRole("button", { name: "Confirm subscription" }).click();
    await expect(visitor.getByRole("heading", { name: "You’re subscribed" })).toBeVisible();
  });

  await test.step("write and publish", async () => {
    await page.goto(`${base}/updates`);
    await page.getByRole("button", { name: /^(New update|Write the first update)$/ }).first().click();
    await expect(page).toHaveURL(/\/updates\/[0-9a-f-]{36}$/);
    await page.getByRole("textbox", { name: "Title", exact: true }).fill("Faster search");
    await page.getByRole("textbox", { name: "Update content" }).click();
    await page.keyboard.type("Results now appear as you type.");
    await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByRole("dialog").or(page.getByRole("alertdialog"))).toContainText("Publish and email 1 subscriber?");
    await page.getByRole("button", { name: "Publish and email" }).click();
    await expect(page.getByText("Update published")).toBeVisible();
    await runJob(page, "continue-email-sends");
  });

  await test.step("the reader follows the email to the update", async () => {
    const link = await emailLink(READER, new RegExp(`(${site.replaceAll(".", "\\.")}/faster-search\\S*)`));
    const counted = visitor.waitForResponse((response) => response.url().endsWith("/api/collect"));
    await visitor.goto(link);
    await expect(visitor.getByRole("heading", { name: "Faster search" })).toBeVisible();
    expect((await counted).status()).toBe(204);
  });

  await test.step("the owner sees the subscriber and the visit", async () => {
    await page.goto(`${base}/subscribers`);
    await expect(page.getByRole("row", { name: new RegExp(READER) })).toContainText("Active");
    await page.goto(`${base}/analytics`);
    const updates = page.getByRole("heading", { name: "Updates", exact: true }).locator("../..").getByRole("listitem");
    await expect(updates).toHaveText(["Faster search1"]);
    await capture(page, "moult-docs/screenshots/phase-6", "launch-analytics");
  });

  await context.close();
  await visitorContext.close();
});
