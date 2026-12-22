"use client";

import { ImagePlus, Monitor, Plus, Smartphone, TriangleAlert, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { previewThemeAction, saveThemeAction } from "@/app/(app)/app/site-actions";
import { siteFontVariables } from "@/components/site/fonts";
import { uploadImage, type UploadPurpose } from "@/components/uploads/upload-image";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { Card } from "@/components/ui/feedback";
import { Field, FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { CUSTOM_CSS_MAX_BYTES } from "@/lib/theme/css";
import { THEME_FONTS, THEME_FONT_IDS, fontStacks, type ThemeFont } from "@/lib/theme/fonts";
import { SOCIAL_PLATFORMS, SOCIAL_PLATFORM_IDS, type SocialPlatform, type Theme, type ThemeInput } from "@/lib/theme/schema";
import { accentWarnings } from "@/lib/theme/style";
import { DEFAULT_ACCENT } from "@/lib/tokens/contrast";
import type { PreviewMessage, PreviewState } from "./preview-host";

type Image = { id: string; url: string; width: number; height: number } | null;
type Images = { logoLight: Image; logoDark: Image; favicon: Image; ogImage: Image };
type Issue = { field: string; message: string };


/** Form state keeps raw strings so half-typed values stay editable; the server validates. */
type FormState = Omit<Theme, "socialLinks" | "accentColor" | "headline" | "tagline" | "footerText" | "seoTitleTemplate" | "seoDescription"> & {
  accentColor: string | null;
  headline: string;
  tagline: string;
  footerText: string;
  seoTitleTemplate: string;
  seoDescription: string;
  socialLinks: Record<SocialPlatform, string>;
};

function toForm(theme: Theme): FormState {
  return {
    ...theme,
    headline: theme.headline ?? "",
    tagline: theme.tagline ?? "",
    footerText: theme.footerText ?? "",
    seoTitleTemplate: theme.seoTitleTemplate ?? "",
    seoDescription: theme.seoDescription ?? "",
    socialLinks: Object.fromEntries(SOCIAL_PLATFORM_IDS.map((id) => [id, theme.socialLinks[id] ?? ""])) as Record<SocialPlatform, string>,
  };
}

function toInput(form: FormState, images: Images): ThemeInput {
  return {
    ...form,
    logoLightAssetId: images.logoLight?.id ?? null,
    logoDarkAssetId: images.logoDark?.id ?? null,
    faviconAssetId: images.favicon?.id ?? null,
    ogImageAssetId: images.ogImage?.id ?? null,
  };
}

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const id = useId();
  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5" role="group" aria-labelledby={id}>
      <div className="flex flex-col gap-0.5">
        <h2 id={id} className="text-base font-semibold">
          {title}
        </h2>
        <p className="text-sm text-fg-muted">{description}</p>
      </div>
      {children}
    </Card>
  );
}

function ImageField({
  label,
  hint,
  image,
  purpose,
  workspaceSlug,
  onChange,
  wide = false,
}: {
  label: string;
  hint: string;
  image: Image;
  purpose: UploadPurpose;
  workspaceSlug: string;
  onChange: (image: Image) => void;
  wide?: boolean;
}) {
  const id = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Field>
      <Label htmlFor={id}>{label}</Label>
      <div className="flex flex-wrap items-center gap-3">
        <div className={cn("grid shrink-0 place-items-center overflow-hidden rounded-md border bg-subtle", wide ? "h-12 w-24" : "size-12")}>
          {image ? (
            // Uploaded images are the workspace's own, verified on upload.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image.url} alt="" className="max-h-full max-w-full object-contain" />
          ) : (
            <ImagePlus className="size-4 text-fg-faint" aria-hidden />
          )}
        </div>
        <label
          className={cn(
            "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border bg-surface px-2.5 text-sm font-medium hover:bg-subtle",
            "focus-within:ring-2 focus-within:ring-ring",
            uploading && "pointer-events-none opacity-60",
          )}
        >
          {uploading ? "Uploading…" : image ? "Replace" : "Upload"}
          <input
            id={id}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            className="sr-only"
            aria-describedby={`${id}-hint`}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              setUploading(true);
              const result = await uploadImage(workspaceSlug, purpose, file);
              setUploading(false);
              if ("error" in result) setError(result.error);
              else {
                setError(null);
                onChange(result);
              }
            }}
          />
        </label>
        {image ? (
          <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
            <X aria-hidden /> Remove
          </Button>
        ) : null}
      </div>
      {error ? <FieldError>{error}</FieldError> : <FieldHint id={`${id}-hint`}>{hint}</FieldHint>}
    </Field>
  );
}

function LinkRows({
  label,
  links,
  max,
  issues,
  field,
  onChange,
}: {
  label: string;
  links: { label: string; url: string }[];
  max: number;
  issues: Issue[];
  field: "navLinks" | "footerLinks";
  onChange: (links: { label: string; url: string }[]) => void;
}) {
  const update = (index: number, patch: Partial<{ label: string; url: string }>) => onChange(links.map((link, i) => (i === index ? { ...link, ...patch } : link)));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-1.5 text-sm font-medium">{label}</legend>
      {links.map((link, index) => {
        const issue = issues.find((item) => item.field.startsWith(`${field}.${index}`));
        return (
          <div key={index} className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Input aria-label={`${label} ${index + 1} label`} placeholder="Label" value={link.label} maxLength={30} className="w-32 shrink-0" onChange={(event) => update(index, { label: event.target.value })} />
              <Input
                aria-label={`${label} ${index + 1} address`}
                placeholder="https://"
                value={link.url}
                inputMode="url"
                aria-invalid={Boolean(issue)}
                onChange={(event) => update(index, { url: event.target.value })}
              />
              <Button variant="ghost" size="icon-sm" aria-label={`Remove ${label.toLowerCase()} ${index + 1}`} onClick={() => onChange(links.filter((_, i) => i !== index))}>
                <X aria-hidden />
              </Button>
            </div>
            {issue ? <FieldError>{issue.message}</FieldError> : null}
          </div>
        );
      })}
      {links.length < max ? (
        <Button variant="secondary" size="sm" className="w-fit" onClick={() => onChange([...links, { label: "", url: "" }])}>
          <Plus aria-hidden /> Add link
        </Button>
      ) : (
        <FieldHint>Up to {max} links.</FieldHint>
      )}
    </fieldset>
  );
}

/**
 * The appearance form. Every change is rendered server-side (validated and sanitized exactly as
 * the public site would) and posted to the preview iframe. Nothing is public until Save.
 */
export function AppearanceEditor({
  workspaceSlug,
  siteName,
  siteUrl,
  initialTheme,
  mayHideBadge,
  initialImages,
}: {
  workspaceSlug: string;
  siteName: string;
  siteUrl: string;
  initialTheme: Theme;
  /** Whether the plan lets the Moult badge be turned off. */
  mayHideBadge: boolean;
  initialImages: Images;
}) {
  const router = useRouter();
  const [form, setForm] = useState(() => toForm(initialTheme));
  const [images, setImages] = useState<Images>(initialImages);
  const [savedState, setSavedState] = useState(() => ({ form: toForm(initialTheme), images: initialImages }));
  const saved = JSON.stringify(toInput(savedState.form, savedState.images));
  const [issues, setIssues] = useState<Issue[]>([]);
  const [saving, setSaving] = useState(false);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [frameReady, setFrameReady] = useState(false);

  const input = toInput(form, images);
  const serialized = JSON.stringify(input);
  const dirty = serialized !== saved;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((current) => ({ ...current, [key]: value }));
  const issueFor = (field: string) => issues.find((issue) => issue.field === field || issue.field.startsWith(`${field}.`))?.message;
  const warnings = form.accentColor && /^#[0-9a-f]{6}$/i.test(form.accentColor) ? accentWarnings(form.accentColor.toLowerCase(), form.colorMode) : [];

  useEffect(() => {
    const onMessage = (event: MessageEvent<{ type?: string }>) => {
      if (event.origin === window.location.origin && event.source === frameRef.current?.contentWindow && event.data?.type === "moult:preview-ready") setFrameReady(true);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Render unsaved values on the server and send them to the preview.
  useEffect(() => {
    if (!frameReady) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const value = JSON.parse(serialized) as ThemeInput;
      const result = await previewThemeAction(workspaceSlug, value);
      if (cancelled || !result.ok) return;
      setIssues(result.data.issues);
      const state: PreviewState = { theme: result.data.theme, stylesheet: result.data.stylesheet, images: { logoLight: images.logoLight, logoDark: images.logoDark } };
      frameRef.current?.contentWindow?.postMessage({ type: "moult:theme-preview", state } satisfies PreviewMessage, window.location.origin);
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [serialized, frameReady, workspaceSlug, images.logoLight, images.logoDark]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save() {
    setSaving(true);
    const result = await saveThemeAction(workspaceSlug, input);
    setSaving(false);
    if (!result.ok) {
      toast.error(result.error);
      if (result.field) setIssues([{ field: result.field, message: result.error }]);
      return;
    }
    setSavedState({ form, images });
    toast.success("Appearance saved. Your site is updated.");
    router.refresh();
  }

  const cssBytes = new TextEncoder().encode(form.customCss).length;

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <form
        className="flex min-w-0 flex-col gap-4 lg:w-md lg:shrink-0"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Section title="Brand" description="Shown in the site header, browser tabs and link previews.">
          <ImageField label="Logo" hint="PNG, JPEG, GIF or WebP, up to 1 MB. Shown 28 pixels tall." image={images.logoLight} purpose="brand" workspaceSlug={workspaceSlug} wide onChange={(image) => setImages((current) => ({ ...current, logoLight: image }))} />
          <ImageField label="Logo for dark mode" hint="Optional. Used wherever the site is dark." image={images.logoDark} purpose="brand" workspaceSlug={workspaceSlug} wide onChange={(image) => setImages((current) => ({ ...current, logoDark: image }))} />
          <ImageField label="Favicon" hint="A square PNG, at least 64 pixels, up to 256 KB. Without one, the site uses its initial." image={images.favicon} purpose="favicon" workspaceSlug={workspaceSlug} onChange={(image) => setImages((current) => ({ ...current, favicon: image }))} />
        </Section>

        <Section title="Color" description="One accent color for links, highlights and buttons.">
          <Field>
            <Label htmlFor="accent-hex">Accent color</Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Pick accent color"
                value={form.accentColor && /^#[0-9a-f]{6}$/i.test(form.accentColor) ? form.accentColor.toLowerCase() : DEFAULT_ACCENT}
                onChange={(event) => set("accentColor", event.target.value)}
                className="h-8 w-10 shrink-0 cursor-pointer rounded-md border border-border-strong bg-surface p-0.5"
              />
              <Input
                id="accent-hex"
                className="w-28 font-mono"
                placeholder="Default"
                value={form.accentColor ?? ""}
                maxLength={7}
                aria-invalid={Boolean(issueFor("accentColor"))}
                aria-describedby="accent-hint"
                onChange={(event) => set("accentColor", event.target.value.trim() ? event.target.value.trim() : null)}
              />
              {form.accentColor ? (
                <Button variant="ghost" size="sm" onClick={() => set("accentColor", null)}>
                  Use default
                </Button>
              ) : null}
            </div>
            {issueFor("accentColor") ? (
              <FieldError>{issueFor("accentColor")}</FieldError>
            ) : (
              <FieldHint id="accent-hint">Text and links always get a shade that is readable on the page, so any color works.</FieldHint>
            )}
            {warnings.map((warning) => (
              <p key={warning} role="status" className="flex items-start gap-1.5 rounded-md bg-warning-subtle px-2.5 py-2 text-xs text-warning-subtle-fg">
                <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
                {warning}
              </p>
            ))}
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="pb-1.5 text-sm font-medium">Color mode</legend>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ["light", "Light"],
                  ["dark", "Dark"],
                  ["system", "Match visitor"],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-sm has-checked:border-accent has-checked:bg-accent-subtle">
                  <input type="radio" name="colorMode" value={value} checked={form.colorMode === value} onChange={() => set("colorMode", value)} className="accent-accent" />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        </Section>

        <Section title="Typography" description="Fonts are served from your site, nothing loads from third parties.">
          <fieldset className={cn("grid gap-2 sm:grid-cols-2", siteFontVariables)}>
            <legend className="sr-only">Font</legend>
            {THEME_FONT_IDS.map((id: ThemeFont) => (
              <label key={id} className="flex cursor-pointer flex-col gap-0.5 rounded-md border px-3 py-2 has-checked:border-accent has-checked:bg-accent-subtle">
                <span className="flex items-center gap-2">
                  <input type="radio" name="font" value={id} checked={form.font === id} onChange={() => set("font", id)} className="accent-accent" />
                  <span className="text-base font-medium" style={{ fontFamily: fontStacks(id).display }}>
                    {THEME_FONTS[id].label}
                  </span>
                </span>
                <span className="pl-5 text-xs text-fg-muted" style={{ fontFamily: fontStacks(id).body }}>
                  {THEME_FONTS[id].description}
                </span>
              </label>
            ))}
          </fieldset>
        </Section>

        <Section title="Home page and header" description="The feed's heading, and links in the header.">
          <Field>
            <Label htmlFor="headline">Headline</Label>
            <Input id="headline" maxLength={80} placeholder={`What’s new in ${siteName}`} value={form.headline} onChange={(event) => set("headline", event.target.value)} />
            {issueFor("headline") ? <FieldError>{issueFor("headline")}</FieldError> : null}
          </Field>
          <Field>
            <Label htmlFor="tagline">Tagline</Label>
            <Textarea id="tagline" rows={2} maxLength={200} placeholder="New features, improvements and fixes, as they ship." value={form.tagline} onChange={(event) => set("tagline", event.target.value)} />
          </Field>
          <LinkRows label="Header links" field="navLinks" max={5} links={form.navLinks} issues={issues} onChange={(links) => set("navLinks", links)} />
        </Section>

        <Section title="Footer" description="Text, links and social profiles at the bottom of every page.">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              <Label htmlFor="show-badge">Published with Moult</Label>
              <FieldHint id="show-badge-hint">{mayHideBadge ? "A small link at the bottom of your site and widget." : "Always shown on the Free plan. On Pro you can turn it off."}</FieldHint>
            </div>
            <Switch id="show-badge" aria-describedby="show-badge-hint" checked={form.showBadge || !mayHideBadge} disabled={!mayHideBadge} onCheckedChange={(value) => set("showBadge", value)} />
          </div>
          <Field>
            <Label htmlFor="footer-text">Footer text</Label>
            <Input id="footer-text" maxLength={200} placeholder={`© ${siteName}`} value={form.footerText} onChange={(event) => set("footerText", event.target.value)} />
          </Field>
          <LinkRows label="Footer links" field="footerLinks" max={8} links={form.footerLinks} issues={issues} onChange={(links) => set("footerLinks", links)} />
          <fieldset className="flex flex-col gap-2">
            <legend className="pb-1.5 text-sm font-medium">Social profiles</legend>
            {SOCIAL_PLATFORM_IDS.map((id) => {
              const issue = issueFor(`socialLinks.${id}`);
              return (
                <div key={id} className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Label htmlFor={`social-${id}`} className="w-24 shrink-0 font-normal text-fg-muted">
                      {SOCIAL_PLATFORMS[id].label}
                    </Label>
                    <Input
                      id={`social-${id}`}
                      inputMode="url"
                      placeholder={SOCIAL_PLATFORMS[id].hosts ? `https://${SOCIAL_PLATFORMS[id].hosts[0]}/…` : "https://"}
                      value={form.socialLinks[id]}
                      aria-invalid={Boolean(issue)}
                      onChange={(event) => set("socialLinks", { ...form.socialLinks, [id]: event.target.value })}
                    />
                  </div>
                  {issue ? <FieldError className="pl-26">{issue}</FieldError> : null}
                </div>
              );
            })}
          </fieldset>
        </Section>

        <Section title="Search engines and sharing" description="Defaults for page titles, descriptions and link previews.">
          <Field>
            <Label htmlFor="seo-title">Title template</Label>
            <Input id="seo-title" maxLength={70} placeholder={`%s · ${siteName} Changelog`} value={form.seoTitleTemplate} aria-invalid={Boolean(issueFor("seoTitleTemplate"))} onChange={(event) => set("seoTitleTemplate", event.target.value)} />
            {issueFor("seoTitleTemplate") ? <FieldError>{issueFor("seoTitleTemplate")}</FieldError> : <FieldHint>%s is replaced with each update’s title.</FieldHint>}
          </Field>
          <Field>
            <Label htmlFor="seo-description">Description</Label>
            <Textarea id="seo-description" rows={2} maxLength={160} placeholder={`New features, improvements and fixes from ${siteName}.`} value={form.seoDescription} onChange={(event) => set("seoDescription", event.target.value)} />
            <FieldHint>{form.seoDescription.length}/160</FieldHint>
          </Field>
          <ImageField
            label="Social image"
            hint="1200 × 630 pixels works best, up to 5 MB. Without one, a card is generated from your theme. Updates always get their own card."
            image={images.ogImage}
            purpose="social"
            workspaceSlug={workspaceSlug}
            wide
            onChange={(image) => setImages((current) => ({ ...current, ogImage: image }))}
          />
        </Section>

        <Section title="Custom CSS" description="Applied after the theme, inside your site only. @import, url() and scripts are not allowed.">
          <Field>
            <Label htmlFor="custom-css" className="sr-only">
              Custom CSS
            </Label>
            <Textarea
              id="custom-css"
              rows={8}
              spellCheck={false}
              className="font-mono text-xs"
              placeholder={"h1 {\n  letter-spacing: -0.02em;\n}"}
              value={form.customCss}
              aria-invalid={Boolean(issueFor("customCss"))}
              aria-describedby="custom-css-hint"
              onChange={(event) => set("customCss", event.target.value)}
            />
            {issueFor("customCss") ? (
              <FieldError>{issueFor("customCss")}</FieldError>
            ) : (
              <FieldHint id="custom-css-hint">
                {(cssBytes / 1000).toFixed(1)} of {CUSTOM_CSS_MAX_BYTES / 1000} KB. Selectors apply under your site’s root; :root and body target it directly.
              </FieldHint>
            )}
          </Field>
        </Section>

        <div className="sticky bottom-0 z-10 -mx-1 flex items-center justify-between gap-3 border-t bg-canvas px-1 py-3">
          <p className="text-sm text-fg-muted" role="status">
            {dirty ? "Unsaved changes. Only you can see them in the preview." : "Everything is saved."}
          </p>
          <div className="flex gap-2">
            {dirty ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setForm(savedState.form);
                  setImages(savedState.images);
                }}
              >
                Discard
              </Button>
            ) : null}
            <Button type="submit" variant="primary" loading={saving} disabled={!dirty || issues.length > 0}>
              Save
            </Button>
          </div>
        </div>
      </form>

      <div className="flex min-w-0 flex-1 flex-col gap-2 lg:sticky lg:top-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">Preview</p>
          <div className="flex items-center gap-1" role="group" aria-label="Preview size">
            <Button variant="ghost" size="icon-sm" aria-label="Desktop preview" aria-pressed={device === "desktop"} className={cn(device === "desktop" && "bg-subtle text-fg")} onClick={() => setDevice("desktop")}>
              <Monitor aria-hidden />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Mobile preview" aria-pressed={device === "mobile"} className={cn(device === "mobile" && "bg-subtle text-fg")} onClick={() => setDevice("mobile")}>
              <Smartphone aria-hidden />
            </Button>
            <a href={siteUrl} target="_blank" rel="noreferrer" className="ml-2 text-sm text-accent-text hover:underline">
              Open live site
            </a>
          </div>
        </div>
        <div className="overflow-hidden rounded-lg border bg-subtle">
          <iframe
            ref={frameRef}
            title="Site preview"
            src={`/preview/${workspaceSlug}/appearance`}
            className={cn("mx-auto block h-160 w-full bg-surface lg:h-screen", device === "mobile" && "max-w-sm border-x")}
          />
        </div>
      </div>
    </div>
  );
}
