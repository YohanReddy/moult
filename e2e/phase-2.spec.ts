import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { capture as captureAt, emailLink, expectAccessible, settle, signUp, siteOriginFor } from "./helpers";

/*
 * Phase 2 review workflow, end to end with two people: an owner turns on review and invites an
 * editor. The editor submits, the owner sends it back with a note, the editor revises and
 * resubmits, the owner schedules it, and the scheduler (driven through the dev endpoint with a
 * clock in the future) publishes it to the public site. The other Phase 2 screens are checked,
 * captured and run through axe on the way.
 */

const outDir = "moult-docs/screenshots/phase-2";
const run = Date.now().toString(36);
const ownerEmail = `owner-${run}@example.test`;
const editorEmail = `editor-${run}@example.test`;
const workspaceName = `Pier ${run}`;
const slug = `pier-${run}`;
const siteOrigin = siteOriginFor(slug);
const title = "Usage-based billing";
const note = "Say which plans get usage pricing first.";

// Two days ahead at 09:00 in the workspace time zone (UTC by default).
const day = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const scheduledAt = `${day}T09:00:00Z`;

test.describe.configure({ mode: "serial" });

let ownerContext: BrowserContext;
let editorContext: BrowserContext;
let owner: Page;
let editor: Page;
let updateUrl: string;
let updateSlug: string;

const capture = (target: Page, name: string) => captureAt(target, outDir, name);

async function saved(target: Page) {
  await expect(target.getByRole("status").filter({ hasText: "Saved" })).toBeVisible({ timeout: 10_000 });
}

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  ownerContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  editorContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  owner = await ownerContext.newPage();
  editor = await editorContext.newPage();
});

test.afterAll(async () => {
  await ownerContext.close();
  await editorContext.close();
});

test("owner turns on review and invites an editor", async () => {
  await signUp(owner, "Ines Duarte", ownerEmail, `e2e-password-${run}`);
  await owner.getByLabel("Company or team name").fill(workspaceName);
  await owner.getByLabel("Product name").fill("Pier Cloud");
  await expect(owner.getByText("Available.")).toBeVisible();
  await owner.getByRole("button", { name: "Create workspace" }).click();
  await expect(owner).toHaveURL(new RegExp(`/app/${slug}/updates$`));

  await owner.goto(`/app/${slug}/settings`);
  await owner.getByLabel("Require review before publishing").click();
  await owner.getByRole("button", { name: "Save changes" }).click();
  await expect(owner.getByText("Settings saved")).toBeVisible();

  await owner.getByLabel("Email address").fill(editorEmail);
  await owner.getByRole("button", { name: "Invite" }).click();
  await expect(owner.getByText(`Invitation sent to ${editorEmail}`)).toBeVisible();
  await capture(owner, "settings");
});

test("the editor joins and submits an update for review", async () => {
  await signUp(editor, "Kofi Mensah", editorEmail, `e2e-password-editor-${run}`);
  await editor.goto(await emailLink(editorEmail, /(http:\/\/\S+\/invite\/\S+)/));
  await editor.getByRole("button", { name: "Accept invitation" }).click();
  await expect(editor).toHaveURL(new RegExp(`/app/${slug}`));

  await editor.goto(`/app/${slug}/updates`);
  await editor.getByRole("button", { name: "Write the first update" }).click();
  await expect(editor).toHaveURL(/\/updates\/[0-9a-f-]{36}$/);
  updateUrl = new URL(editor.url()).pathname;
  await editor.getByLabel("Title").fill(title);
  await editor.getByRole("textbox", { name: "Update content" }).click();
  await editor.keyboard.type("Pay for what your builds use, metered by the minute.");
  await saved(editor);
  updateSlug = await editor.getByLabel("Address").inputValue();

  // With review on, an editor has no way to publish.
  await expect(editor.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
  await editor.getByRole("button", { name: "Submit for review" }).click();
  await expect(editor.getByText("Submitted for review. An admin will publish or send it back.")).toBeVisible();
});

test("the owner sends it back with a note", async () => {
  await owner.goto(`/app/${slug}/updates?status=in_review`);
  await expect(owner.getByRole("link", { name: title })).toBeVisible();
  await capture(owner, "updates-in-review");

  await owner.goto(updateUrl);
  await expect(owner.getByText("Waiting for your review.")).toBeVisible();
  await capture(owner, "editor-review");
  await owner.getByRole("button", { name: "Request changes" }).click();
  await owner.getByRole("button", { name: "Send back" }).click();
  await expect(owner.getByText("Say what needs to change.")).toBeVisible();
  await owner.getByLabel("What needs to change").fill(note);
  await owner.getByRole("button", { name: "Send back" }).click();
  await expect(owner.getByText("Sent back with your note")).toBeVisible();
});

test("the editor revises and resubmits", async () => {
  await editor.goto(updateUrl);
  await expect(editor.getByText(note)).toBeVisible();
  await capture(editor, "editor-changes-requested");
  const body = editor.getByRole("textbox", { name: "Update content" });
  await body.click();
  await editor.keyboard.press("ControlOrMeta+End");
  await editor.keyboard.press("Enter");
  await editor.keyboard.type("Team and Enterprise plans switch first.");
  await saved(editor);
  await editor.getByRole("button", { name: "Submit for review" }).click();
  await expect(editor.getByText("Submitted for review. An admin will publish or send it back.")).toBeVisible();
});

test("the owner compares revisions in history", async () => {
  await owner.goto(updateUrl);
  await owner.getByRole("button", { name: "History" }).click();
  const dialog = owner.getByRole("dialog", { name: "History" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /Submitted|Autosaved/ }).last().click();
  await expect(dialog.getByText("Team and Enterprise plans switch first.")).toBeVisible();
  await settle(owner);
  await expectAccessible(owner);
  await owner.screenshot({ path: `${outDir}/history-1440.png` });
  await owner.keyboard.press("Escape");
});

test("the owner schedules it and the scheduler publishes it on time", async () => {
  await owner.goto(updateUrl);
  await owner.getByRole("button", { name: "More actions" }).click();
  await owner.getByRole("menuitem", { name: "Schedule" }).click();
  const dialog = owner.getByRole("dialog", { name: "Schedule" });
  await dialog.getByLabel("Date").fill(day);
  await dialog.getByLabel("Time").fill("09:00");
  await settle(owner);
  await expectAccessible(owner);
  await owner.screenshot({ path: `${outDir}/schedule-1440.png` });
  await dialog.getByRole("button", { name: "Schedule" }).click();
  await expect(owner.getByText(/^Scheduled for/)).toBeVisible();
  await expect(owner.getByText("Scheduled", { exact: true })).toBeVisible();

  expect((await owner.request.get(`${siteOrigin}/${updateSlug}`)).status()).toBe(404);

  // A minute before the time, nothing happens. A minute after, it is live.
  const early = await owner.request.post("/api/dev/scheduler", { data: { now: new Date(Date.parse(scheduledAt) - 60_000).toISOString() } });
  expect(early.status()).toBe(200);
  expect((await owner.request.get(`${siteOrigin}/${updateSlug}`)).status()).toBe(404);
  const due = await owner.request.post("/api/dev/scheduler", { data: { now: new Date(Date.parse(scheduledAt) + 60_000).toISOString() } });
  expect(due.status()).toBe(200);

  const site = await ownerContext.newPage();
  await site.goto(`${siteOrigin}/${updateSlug}`);
  await expect(site.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(site.getByText("Team and Enterprise plans switch first.")).toBeVisible();
  await site.close();

  await owner.reload();
  await expect(owner.getByText("Published", { exact: true })).toBeVisible();
});

test("the updates list works from the keyboard", async () => {
  await owner.goto(`/app/${slug}/updates`);
  await settle(owner);
  await owner.keyboard.press("j");
  await owner.keyboard.press("x");
  await expect(owner.getByText("1 selected")).toBeVisible();
  await owner.keyboard.press("Escape");
  await expect(owner.getByText("1 selected")).toHaveCount(0);
  await owner.keyboard.press("/");
  await expect(owner.getByLabel("Search title, summary and content")).toBeFocused();
  await owner.keyboard.type("metered");
  await expect(owner).toHaveURL(/q=metered/);
  await expect(owner.getByRole("link", { name: title })).toBeVisible();
  await capture(owner, "updates-search");
});

test("the updates list filters and sorts from one row", async () => {
  await owner.goto(`/app/${slug}/updates`);
  await settle(owner);
  await owner.getByRole("button", { name: "Filter", exact: true }).click();
  const popover = owner.getByRole("dialog", { name: "Filter updates" });
  await popover.getByRole("combobox", { name: "Product" }).click();
  await owner.getByRole("option", { name: "Pier Cloud" }).click();
  await expect(owner).toHaveURL(/product=/);
  await expect(popover).toBeVisible();
  await settle(owner);
  await expectAccessible(owner);
  await owner.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);
  await expect(owner.getByRole("button", { name: "Filter, 1 active" })).toBeVisible();
  await expect(owner.getByRole("link", { name: title })).toBeVisible();
  await owner.getByRole("button", { name: "Remove filter Product: Pier Cloud" }).click();
  await expect(owner).not.toHaveURL(/product=/);

  await owner.getByRole("button", { name: "Sort: Last edited, Newest first" }).click();
  await owner.getByRole("menuitemradio", { name: "Title" }).click();
  await expect(owner).toHaveURL(/sort=title/);
  await owner.getByRole("button", { name: "Sort: Title, Z to A" }).click();
  await owner.getByRole("menuitemradio", { name: "A to Z" }).click();
  await expect(owner).toHaveURL(/dir=asc/);
});

test("categories reorder from the keyboard", async () => {
  await owner.goto(`/app/${slug}/categories`);
  await settle(owner);
  await owner.getByRole("button", { name: "Reorder Fixes, position 3 of 5" }).focus();
  // The move shows at once; the server action saving it finishes after.
  const saving = owner.waitForResponse((response) => response.request().method() === "POST" && response.url().includes("/categories"));
  await owner.keyboard.press("ArrowUp");
  await expect(owner.getByRole("button", { name: "Reorder Fixes, position 2 of 5" })).toBeFocused();
  await expect(owner.getByText("Fixes moved to position 2 of 5.")).toBeAttached();
  await saving;
  await owner.reload();
  await expect(owner.getByRole("button", { name: "Reorder Fixes, position 2 of 5" })).toBeVisible();
  await capture(owner, "categories");
});

test("collections group updates in a chosen order", async () => {
  await owner.goto(`/app/${slug}/collections`);
  await capture(owner, "collections-empty");
  await owner.getByRole("button", { name: "Create a collection" }).click();
  await owner.getByLabel("Name").fill("Billing launch");
  await owner.getByRole("button", { name: "Create collection" }).click();
  await expect(owner).toHaveURL(/\/collections\/[0-9a-f-]{36}$/);
  await owner.getByRole("button", { name: "Add updates" }).first().click();
  const dialog = owner.getByRole("dialog", { name: "Add updates" });
  await dialog.getByRole("checkbox", { name: new RegExp(title) }).check();
  await dialog.getByRole("button", { name: /^Add/ }).click();
  await expect(owner.getByRole("link", { name: title })).toBeVisible();
  await capture(owner, "collection");
});

test("products, tags and the audit log", async () => {
  await owner.goto(`/app/${slug}/products`);
  await expect(owner.getByText("Pier Cloud")).toBeVisible();
  await capture(owner, "products");

  await owner.goto(`/app/${slug}/tags`);
  await capture(owner, "tags");

  await owner.goto(`/app/${slug}/audit`);
  await expect(owner.getByText(/requested changes/i).first()).toBeVisible();
  await capture(owner, "audit");

  // Editors cannot open the audit log, and the navigation does not offer it.
  await editor.goto(`/app/${slug}/audit`);
  await expect(editor.getByText("This page does not exist")).toBeVisible();
  await expect(editor.getByText(/requested changes/i)).toHaveCount(0);
  await expect(editor.getByRole("link", { name: "Audit log" })).toHaveCount(0);
  await capture(editor, "not-found");
});
