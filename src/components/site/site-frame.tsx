import Link from "next/link";
import type { ReactNode } from "react";
import type { Theme } from "@/lib/theme/schema";
import { SOCIAL_PLATFORMS, SOCIAL_PLATFORM_IDS } from "@/lib/theme/schema";
import { siteFontVariables } from "./fonts";

export type FrameImages = {
  logoLight: { url: string; width: number; height: number } | null;
  logoDark: { url: string; width: number; height: number } | null;
};

const schemeClass = { light: "", dark: "dark", system: "scheme-system" } as const;

function Logo({ name, images }: { name: string; images: FrameImages }) {
  const light = images.logoLight ?? images.logoDark;
  if (!light) {
    return (
      <>
        <span aria-hidden className="grid size-7 place-items-center rounded-md bg-fg text-sm font-semibold text-surface">
          {name.slice(0, 1)}
        </span>
        <span className="text-base font-semibold">{name}</span>
      </>
    );
  }
  const dark = images.logoLight && images.logoDark ? images.logoDark : null;
  // Logos are the workspace's own verified uploads with known sizes. Height is fixed by the header.
  /* eslint-disable @next/next/no-img-element */
  return (
    <>
      <img src={light.url} alt={name} width={light.width} height={light.height} className={`h-7 w-auto max-w-48 object-contain ${dark ? "logo-on-light" : ""}`} />
      {dark ? <img src={dark.url} alt={name} width={dark.width} height={dark.height} className="logo-on-dark h-7 w-auto max-w-48 object-contain" /> : null}
    </>
  );
  /* eslint-enable @next/next/no-img-element */
}

/**
 * The public theme frame, shared by the live site and the appearance preview: theme root, header
 * with logo, links and search, the page, and a footer with the Moult badge.
 */
export function SiteFrame({
  name,
  homeHref,
  theme,
  images,
  stylesheet,
  search,
  badgeHref,
  nonce,
  children,
}: {
  name: string;
  homeHref: string;
  theme: Pick<Theme, "colorMode" | "navLinks" | "footerText" | "footerLinks" | "socialLinks">;
  images: FrameImages;
  stylesheet: string;
  search?: ReactNode;
  /** Where the Moult badge links: the Moult home page. Null hides the badge. */
  badgeHref: string | null;
  /** The request's CSP nonce, so the theme stylesheet may run under the site's policy. */
  nonce?: string;
  children: ReactNode;
}) {
  const socials = SOCIAL_PLATFORM_IDS.filter((id) => theme.socialLinks[id]);
  return (
    <div className={schemeClass[theme.colorMode]}>
      <div data-moult-theme="" className={`${siteFontVariables} flex min-h-dvh flex-col bg-surface font-site-body text-fg`}>
        {stylesheet ? <style nonce={nonce}>{stylesheet}</style> : null}
        <header className="sticky top-0 z-20 border-b bg-surface">
          <div className="mx-auto flex h-14 max-w-site items-center gap-3 px-5 sm:px-8">
            <Link href={homeHref} className="flex min-w-0 shrink-0 items-center gap-2.5 rounded-sm">
              <Logo name={name} images={images} />
              <span className="hidden text-base text-fg-subtle sm:inline">Changelog</span>
            </Link>
            {theme.navLinks.length ? (
              <nav aria-label="Site" className="ml-4 hidden items-center gap-1 md:flex">
                {theme.navLinks.map((link) => (
                  <a key={`${link.label}-${link.url}`} href={link.url} className="rounded-md px-2 py-1 text-sm text-fg-muted hover:bg-subtle hover:text-fg">
                    {link.label}
                  </a>
                ))}
              </nav>
            ) : null}
            <div className="ml-auto flex items-center gap-1">{search}</div>
          </div>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t">
          <div className="mx-auto flex max-w-site flex-col gap-4 px-5 py-8 text-sm text-fg-subtle sm:px-8">
            {theme.navLinks.length ? (
              <nav aria-label="Site links" className="flex flex-wrap gap-x-4 gap-y-2 md:hidden">
                {theme.navLinks.map((link) => (
                  <a key={`${link.label}-${link.url}`} href={link.url} className="text-fg-muted hover:text-fg">
                    {link.label}
                  </a>
                ))}
              </nav>
            ) : null}
            {theme.footerLinks.length || socials.length ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                {theme.footerLinks.length ? (
                  <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-2">
                    {theme.footerLinks.map((link) => (
                      <a key={`${link.label}-${link.url}`} href={link.url} className="text-fg-muted hover:text-fg">
                        {link.label}
                      </a>
                    ))}
                  </nav>
                ) : (
                  <span />
                )}
                {socials.length ? (
                  <ul aria-label="Social" className="flex flex-wrap gap-x-4 gap-y-2">
                    {socials.map((id) => (
                      <li key={id}>
                        <a href={theme.socialLinks[id]} rel="me noopener" className="text-fg-muted hover:text-fg">
                          {SOCIAL_PLATFORMS[id].label}
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span>{theme.footerText ?? `© ${name}`}</span>
              {badgeHref ? (
                <a href={badgeHref} className="inline-flex items-center gap-1.5 hover:text-fg-muted">
                  Published with <span className="font-medium text-fg-muted">Moult</span>
                </a>
              ) : null}
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
