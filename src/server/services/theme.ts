import "server-only";
import { env } from "@/lib/env";
import { sanitizeCustomCss } from "@/lib/theme/css";
import { DEFAULT_THEME, themeSchema, type Theme, type ThemeInput } from "@/lib/theme/schema";
import { themeStylesheet } from "@/lib/theme/style";
import { selectAssetsByIds, selectThemeRow, upsertThemeRow, type ThemeRow } from "@/server/db/queries/theme";
import { assertWithinPlan, getEntitlements } from "@/server/billing/entitlements";
import { AppError } from "@/server/errors";
import { publicUrl } from "@/server/storage";
import { authorizeAction } from "./workspaces";

export type ThemeImage = { id: string; key: string; url: string; width: number; height: number; mimeType: string };
export type ThemeImages = { logoLight: ThemeImage | null; logoDark: ThemeImage | null; favicon: ThemeImage | null; ogImage: ThemeImage | null };

const IMAGE_FIELDS = {
  logoLight: "logoLightAssetId",
  logoDark: "logoDarkAssetId",
  favicon: "faviconAssetId",
  ogImage: "ogImageAssetId",
} as const satisfies Record<keyof ThemeImages, keyof Theme>;

/**
 * A stored row, validated again before rendering. A row that no longer passes (for example after
 * a rule was tightened) falls back field by field to the default, so a site never fails to render.
 */
export function themeFromRow(row: ThemeRow | null): Theme {
  if (!row) return DEFAULT_THEME;
  const candidate = Object.fromEntries((Object.keys(DEFAULT_THEME) as (keyof Theme)[]).map((key) => [key, row[key] ?? DEFAULT_THEME[key]]));
  const parsed = themeSchema.safeParse(candidate);
  if (parsed.success) return parsed.data;
  const bad = new Set(parsed.error.issues.map((issue) => issue.path[0]));
  return themeSchema.parse(Object.fromEntries(Object.entries(candidate).map(([key, value]) => [key, bad.has(key) ? DEFAULT_THEME[key as keyof Theme] : value])));
}

export async function resolveThemeImages(workspaceId: string, theme: Theme): Promise<ThemeImages> {
  const ids = Object.values(IMAGE_FIELDS)
    .map((field) => theme[field])
    .filter((id): id is string => Boolean(id));
  const rows = await selectAssetsByIds(workspaceId, [...new Set(ids)]);
  const byId = new Map(rows.map((row) => [row.id, { id: row.id, key: row.storageKey, url: publicUrl(row.storageKey), width: row.width, height: row.height, mimeType: row.mimeType }]));
  const image = (field: keyof ThemeImages) => {
    const id = theme[IMAGE_FIELDS[field]];
    return id ? (byId.get(id) ?? null) : null;
  };
  return { logoLight: image("logoLight"), logoDark: image("logoDark"), favicon: image("favicon"), ogImage: image("ogImage") };
}

/** Where the Moult badge links, or null when it is hidden, which only some plans can do. */
export const badgeHref = (theme: Pick<Theme, "showBadge">, mayHide: boolean) => (theme.showBadge || !mayHide ? env.APP_URL : null);

/** For the appearance page. Owners and admins only. */
export async function getThemeSettings(userId: string, workspaceId: string) {
  await authorizeAction(userId, workspaceId, "settings.manage");
  const theme = themeFromRow(await selectThemeRow(workspaceId));
  const { features } = await getEntitlements(workspaceId);
  return { theme, mayHideBadge: features.hideBadge, images: await resolveThemeImages(workspaceId, theme) };
}

/** Parses and checks a theme without saving it: the save path and the live preview share this. */
export async function validateTheme(workspaceId: string, input: ThemeInput): Promise<Theme> {
  const parsed = themeSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError("invalid", issue.message, issue.path.map(String).join("."));
  }
  const css = sanitizeCustomCss(parsed.data.customCss);
  if (!css.ok) throw new AppError("invalid", css.line ? `Custom CSS, line ${css.line}: ${css.error}` : `Custom CSS: ${css.error}`, "customCss");

  // Images must be this workspace's own uploads.
  const ids = Object.values(IMAGE_FIELDS)
    .map((field) => parsed.data[field])
    .filter((id): id is string => Boolean(id));
  const found = await selectAssetsByIds(workspaceId, [...new Set(ids)]);
  if (found.length !== new Set(ids).size) throw new AppError("invalid", "One of the images is no longer available. Upload it again.");
  return parsed.data;
}

export async function saveTheme(userId: string, workspaceId: string, input: ThemeInput) {
  await authorizeAction(userId, workspaceId, "settings.manage");
  const theme = await validateTheme(workspaceId, input);
  // A choice made on Pro is kept for its return; it only cannot be made on Free.
  if (!theme.showBadge && themeFromRow(await selectThemeRow(workspaceId)).showBadge) await assertWithinPlan("hideBadge", workspaceId);
  await upsertThemeRow(workspaceId, userId, theme);
  return theme;
}

export type ThemeIssue = { field: string; message: string };

/**
 * For the live preview: never throws on bad input. Invalid fields fall back to their saved or
 * default value so the preview keeps rendering, and every problem is reported for the form.
 * Rendering goes through the same stylesheet and sanitizer as the public site.
 */
export async function previewTheme(userId: string, workspaceId: string, input: ThemeInput) {
  await authorizeAction(userId, workspaceId, "settings.manage");
  const issues: ThemeIssue[] = [];
  const parsed = themeSchema.safeParse(input);
  let theme: Theme;
  if (parsed.success) {
    theme = parsed.data;
  } else {
    for (const issue of parsed.error.issues) issues.push({ field: issue.path.map(String).join("."), message: issue.message });
    const bad = new Set(parsed.error.issues.map((issue) => String(issue.path[0])));
    const merged = Object.fromEntries(
      (Object.keys(DEFAULT_THEME) as (keyof Theme)[]).map((key) => [key, bad.has(key) ? DEFAULT_THEME[key] : (input as Record<string, unknown>)[key]]),
    );
    theme = themeSchema.parse(merged);
  }
  const css = sanitizeCustomCss(theme.customCss);
  if (!css.ok) issues.push({ field: "customCss", message: css.line ? `Line ${css.line}: ${css.error}` : css.error });
  return { theme, stylesheet: themeStylesheet(theme), issues };
}

/** The parts of a theme an email can carry. Logos without a light version fall back to the name. */
export async function getThemeForEmail(workspaceId: string) {
  const { accentColor, logoLightAssetId } = themeFromRow(await selectThemeRow(workspaceId));
  const [asset] = logoLightAssetId ? await selectAssetsByIds(workspaceId, [logoLightAssetId]) : [];
  return { accentColor, logo: asset ? { url: publicUrl(asset.storageKey), width: asset.width, height: asset.height } : null };
}
