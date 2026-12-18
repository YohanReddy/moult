import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const pages = [
  { name: "design-system", path: "/dev/design" },
  { name: "dashboard-updates", path: "/dev/reference/updates" },
  { name: "site-feed", path: "/dev/reference/site" },
  { name: "site-update", path: "/dev/reference/site/scheduled-deploy-windows" },
];

const widths = [1440, 390];
const outDir = "moult-docs/screenshots/phase-0";

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  // Hide the Next.js dev overlay badge so it does not cover the design in screenshots.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.evaluate(() => document.fonts.ready);
}

async function expectNoSeriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

for (const { name, path } of pages) {
  for (const width of widths) {
    for (const mode of ["light", "dark"] as const) {
      test(`${name} @${width} ${mode}`, async ({ page }) => {
        await page.setViewportSize({ width, height: width > 600 ? 900 : 844 });
        await page.goto(path);
        if (mode === "dark") await page.evaluate(() => document.documentElement.classList.add("dark"));
        await settle(page);
        await expectNoSeriousViolations(page);
        await page.screenshot({ path: `${outDir}/${name}-${width}-${mode}.png`, fullPage: true });
      });
    }
  }
}

test("dashboard interactions", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dev/reference/updates");
  await settle(page);

  await page.getByRole("checkbox", { name: "Select Scheduled deploy windows" }).click();
  await page.getByRole("checkbox", { name: "Select Usage alerts by email" }).click();
  await expect(page.getByRole("region", { name: "Bulk actions" })).toContainText("2 selected");
  await page.screenshot({ path: `${outDir}/dashboard-bulk-1440-light.png` });

  await page.getByRole("tab", { name: /Published/ }).click();
  await page.getByRole("searchbox", { name: "Search updates" }).fill("zzz");
  await expect(page.getByText("No updates match")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByText("Deploy approvals for production").first()).toBeVisible();

  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.screenshot({ path: `${outDir}/dashboard-command-1440-light.png` });
  await expectNoSeriousViolations(page);
});

test("dashboard mobile navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dev/reference/updates");
  await settle(page);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await page.screenshot({ path: `${outDir}/dashboard-nav-390-light.png` });
});

test("site product filter", async ({ page }) => {
  await page.goto("/dev/reference/site?product=CLI");
  await expect(page.getByRole("link", { name: "CLI", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(1);
});
