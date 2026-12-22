import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { capture as captureAt, emailLink, signUp, siteOriginFor, upgrade } from "./helpers";

/*
 * Phase 6 billing, end to end: meet a Free limit, buy Pro through checkout, use it, then lose it
 * again. Dodo is played by e2e/dodo-stand-in.mjs, which sends the same signed webhooks.
 */

const outDir = "moult-docs/screenshots/phase-6";
const run = Date.now().toString(36);
const slug = `osprey-${run}`;
const base = `/app/${slug}`;

test.describe.configure({ mode: "serial", timeout: 120_000 });

let context: BrowserContext;
let page: Page;
const capture = (name: string, target = page) => captureAt(target, outDir, name);

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  page = await context.newPage();
});
test.afterAll(() => context.close());

/** Does something in the customer portal, the way it is reached from the billing page. */
async function inPortal(action: "fail" | "cancel" | "renew" | "expire") {
  await page.goto(`${base}/settings/billing`);
  await page.getByRole("button", { name: "Manage billing" }).click();
  await page.getByRole("button", { name: action }).click();
  await expect(page.getByRole("heading", { name: "Done" })).toBeVisible();
  await page.goto(`${base}/settings/billing`);
}

async function addProduct(name: string) {
  await page.goto(`${base}/products`);
  await page.getByRole("button", { name: "New product" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("button", { name: "Create product" }).click();
}

test("the pricing page says what each plan includes", async () => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tell people what your product ships");
  await capture("home");
  await page.getByRole("main").getByRole("link", { name: "See pricing" }).click();
  await expect(page.getByRole("heading", { name: "Pro", exact: true })).toBeVisible();
  await expect(page.getByText("250 email subscribers")).toBeVisible();
  await expect(page.getByText("5,000 email subscribers")).toBeVisible();
  await capture("pricing");
});

test("a new workspace is on Free, and its limits hold", async () => {
  await signUp(page, "Mara Lind", `owner6-${run}@example.test`, `e2e-password-${run}`);
  await page.getByLabel("Company or team name").fill(`Osprey ${run}`);
  await page.getByLabel("Product name").fill("Web app");
  await expect(page.getByText("Available.")).toBeVisible();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(new RegExp(`${base}/updates$`));

  await addProduct("Mobile app");
  await expect(page.getByRole("dialog").getByText("The Free plan includes 1 active product.")).toBeVisible();
  await page.goto(`${base}/domains`);
  await expect(page.getByText("Custom domains are part of the Pro plan.")).toBeVisible();
  await capture("domains-free");
  await page.goto(`${base}/developers/keys`);
  await expect(page.getByText("The API is part of the Pro plan.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create key" })).toHaveCount(0);

  await page.getByRole("link", { name: "See plans" }).click();
  await expect(page.getByRole("meter", { name: "Products used" })).toHaveAttribute("aria-valuenow", "1");
  await expect(page.getByText("0 of 250")).toBeVisible();
  await capture("billing-free");
});

test("coming back from checkout without paying changes nothing", async () => {
  await page.goto(`${base}/settings/billing`);
  await page.getByRole("button", { name: "Upgrade to Pro" }).click();
  await page.getByRole("link", { name: "Leave without paying" }).click();
  await expect(page.getByText("Waiting for the payment to be confirmed.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Free", exact: true })).toBeVisible();
  // Claiming success in the address does not help.
  await page.goto(`${base}/settings/billing?checkout=done&subscription_id=sub_made_up&status=active`);
  await expect(page.getByRole("button", { name: "Upgrade to Pro" })).toBeVisible();
});

test("paying turns Pro on once the signed webhook arrives", async () => {
  await upgrade(page, slug);
  await expect(page.getByText(/^Renews on /)).toBeVisible();
  await expect(page.getByRole("button", { name: "Upgrade to Pro" })).toHaveCount(0);
  await capture("billing-pro");
  await addProduct("Mobile app");
  await expect(page.getByText("Product created")).toBeVisible();

  await page.goto(`${base}/appearance`);
  await page.getByRole("switch", { name: "Published with Moult" }).click();
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("Appearance saved.")).toBeVisible();
  const visitor = await context.newPage();
  await visitor.goto(siteOriginFor(slug));
  await expect(visitor.getByRole("contentinfo")).toBeVisible();
  await expect(visitor.getByText("Published with")).toHaveCount(0);
  await visitor.close();
});

test("a failed payment starts the grace period and emails the owner", async () => {
  await inPortal("fail");
  await expect(page.getByText(/The last payment failed\. Pro stays on until/)).toBeVisible();
  await capture("billing-payment-failed");
  await emailLink(`owner6-${run}@example.test`, /We couldn’t collect the payment[\s\S]*?(http\S+\/settings\/billing)/);
  await inPortal("renew");
  await expect(page.getByText(/^Renews on /)).toBeVisible();
  await inPortal("cancel");
  await expect(page.getByText(/^Cancelled\. Pro stays on until/)).toBeVisible();
});

test("after Pro ends everything is still there, and the extras are read-only", async () => {
  await inPortal("expire");
  await expect(page.getByText("Your Pro plan has ended. Nothing was deleted.")).toBeVisible();
  await expect(page.getByText("Over the limit of your plan.")).toBeVisible();
  await capture("billing-over-limit");
  await page.goto(`${base}/products`);
  await expect(page.getByRole("listitem").filter({ hasText: "Mobile app" }).getByText("Read-only")).toBeVisible();
  await capture("products-over-limit");
  const visitor = await context.newPage();
  await visitor.goto(siteOriginFor(slug));
  await expect(visitor.getByText("Published with")).toBeVisible();
  await visitor.close();
  await upgrade(page, slug);
  await page.goto(`${base}/products`);
  await expect(page.getByText("Read-only")).toHaveCount(0);
});
