import { z } from "zod";
import { THEME_FONT_IDS } from "./fonts";

/*
 * The public theme, validated at every trust boundary: when the appearance form is saved, when the
 * preview route receives unsaved values, and when a stored row is read for rendering.
 */

export const SOCIAL_PLATFORMS = {
  x: { label: "X", hosts: ["x.com", "twitter.com"] },
  github: { label: "GitHub", hosts: ["github.com"] },
  linkedin: { label: "LinkedIn", hosts: ["linkedin.com"] },
  youtube: { label: "YouTube", hosts: ["youtube.com"] },
  discord: { label: "Discord", hosts: ["discord.gg", "discord.com"] },
  bluesky: { label: "Bluesky", hosts: ["bsky.app"] },
  // Mastodon has no single host: any https address is accepted.
  mastodon: { label: "Mastodon", hosts: null },
} as const;

export type SocialPlatform = keyof typeof SOCIAL_PLATFORMS;
export const SOCIAL_PLATFORM_IDS = Object.keys(SOCIAL_PLATFORMS) as [SocialPlatform, ...SocialPlatform[]];

const hostMatches = (host: string, allowed: readonly string[]) => allowed.some((domain) => host === domain || host.endsWith(`.${domain}`));

function parseWebUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/** An absolute http(s) address. Anything else (javascript:, data:, relative paths) is refused. */
export const webUrl = z
  .string()
  .trim()
  .max(500, "Keep links under 500 characters.")
  .refine((value) => parseWebUrl(value) !== null, "Use a full address starting with https://");

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} can be at most ${max} characters.`)
    .transform((value) => value || null)
    .nullable();

export const themeLinkSchema = z.object({
  label: z.string().trim().min(1, "Give every link a label.").max(30, "Link labels can be at most 30 characters."),
  url: webUrl,
});

const socialSchema = z
  .object(Object.fromEntries(SOCIAL_PLATFORM_IDS.map((id) => [id, z.string().trim().optional()])) as Record<SocialPlatform, z.ZodOptional<z.ZodString>>)
  .superRefine((links, ctx) => {
    for (const id of SOCIAL_PLATFORM_IDS) {
      const value = links[id];
      if (!value) continue;
      const url = parseWebUrl(value);
      const hosts = SOCIAL_PLATFORMS[id].hosts;
      if (!url || url.protocol !== "https:" || (hosts && !hostMatches(url.hostname.replace(/^www\./, ""), hosts))) {
        const where = hosts ? ` on ${hosts[0]}` : "";
        ctx.addIssue({ code: "custom", path: [id], message: `Use your ${SOCIAL_PLATFORMS[id].label} address${where}, starting with https://` });
      }
    }
  })
  .transform((links) => Object.fromEntries(Object.entries(links).filter(([, value]) => Boolean(value))) as Partial<Record<SocialPlatform, string>>);

export const themeSchema = z.object({
  colorMode: z.enum(["light", "dark", "system"]),
  accentColor: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^#[0-9a-f]{6}$/, "Use a six-digit hex color: # followed by six digits or letters a to f.")
    .nullable(),
  font: z.enum(THEME_FONT_IDS),
  logoLightAssetId: z.uuid().nullable(),
  logoDarkAssetId: z.uuid().nullable(),
  faviconAssetId: z.uuid().nullable(),
  ogImageAssetId: z.uuid().nullable(),
  headline: optionalText(80, "The headline"),
  tagline: optionalText(200, "The tagline"),
  navLinks: z.array(themeLinkSchema).max(5, "Use at most 5 header links."),
  footerText: optionalText(200, "Footer text"),
  footerLinks: z.array(themeLinkSchema).max(8, "Use at most 8 footer links."),
  socialLinks: socialSchema,
  seoTitleTemplate: z
    .string()
    .trim()
    .max(70, "Keep the title template under 70 characters.")
    .refine((value) => !value || value.includes("%s"), "Include %s where the page title goes.")
    .transform((value) => value || null)
    .nullable(),
  seoDescription: optionalText(160, "The description"),
  customCss: z.string(),
  showBadge: z.boolean(),
});

export type ThemeInput = z.input<typeof themeSchema>;
export type Theme = z.output<typeof themeSchema>;

export const DEFAULT_THEME: Theme = {
  colorMode: "light",
  accentColor: null,
  font: "editorial",
  logoLightAssetId: null,
  logoDarkAssetId: null,
  faviconAssetId: null,
  ogImageAssetId: null,
  headline: null,
  tagline: null,
  navLinks: [],
  footerText: null,
  footerLinks: [],
  socialLinks: {},
  seoTitleTemplate: null,
  seoDescription: null,
  customCss: "",
  showBadge: true,
};

/** The page title for the site, following the template when there is one. */
export function applyTitleTemplate(template: string | null, title: string, fallback: string) {
  return template ? template.replace("%s", title) : `${title} · ${fallback}`;
}
