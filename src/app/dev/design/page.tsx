import type { Metadata } from "next";
import Link from "next/link";
import { siteFontVariables } from "@/components/site/fonts";
import { ThemeToggle } from "@/components/theme-toggle";
import { colorTokens, radiusScale, spacingScale, typeScale } from "@/lib/tokens";
import { Section } from "../section";
import { Showcase } from "./showcase";

export const metadata: Metadata = { title: "Design system" };

export default function DesignPage() {
  return (
    <div className={`${siteFontVariables} mx-auto max-w-5xl px-4 pb-24 sm:px-6`}>
      <header className="flex items-center justify-between gap-4 py-6">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-lg font-semibold tracking-tight">Moult design system</h1>
          <p className="text-sm text-fg-muted">Every primitive in every state. Development only.</p>
        </div>
        <div className="flex items-center gap-1">
          <Link className="px-2 text-sm text-accent-text hover:underline" href="/dev/reference/updates">
            Dashboard reference
          </Link>
          <Link className="px-2 text-sm text-accent-text hover:underline" href="/dev/reference/site">
            Public site reference
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <Section id="color" title="Color">
        <div className="grid gap-6 sm:grid-cols-2">
          {Object.entries(colorTokens).map(([group, tokens]) => (
            <div key={group} className="flex flex-col gap-2">
              <h3 className="text-xs font-medium text-fg-subtle">{group}</h3>
              <ul className="flex flex-col gap-1.5">
                {tokens.map((token) => (
                  <li key={token} className="flex items-center gap-3">
                    <span
                      className="size-8 shrink-0 rounded-md border"
                      style={{ background: `var(--${token})` }}
                      aria-hidden
                    />
                    <code className="font-mono text-xs text-fg-muted">{token}</code>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      <Section id="type" title="Typography">
        <ul className="flex flex-col divide-y rounded-lg border bg-surface">
          {typeScale.map(({ token, size, use }) => (
            <li key={token} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-6">
              <span className="w-40 shrink-0 font-mono text-xs text-fg-subtle">
                {token} · {size}
              </span>
              <span className={`${token} truncate font-medium tracking-tight`}>{use}</span>
            </li>
          ))}
        </ul>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border bg-surface p-4">
            <p className="text-xs text-fg-subtle">App · Geist Sans / Geist Mono</p>
            <p className="mt-2 text-lg font-semibold tracking-tight">Ship notes people read</p>
            <p className="mt-1 font-mono text-sm text-fg-muted">v2.14.0 · 2026-12-18</p>
          </div>
          <div className="rounded-lg border bg-surface p-4 font-site-body">
            <p className="text-xs text-fg-subtle">Public theme · Newsreader / Inter</p>
            <p className="mt-2 font-site-display text-2xl tracking-tight">Ship notes people read</p>
            <p className="mt-1 text-md text-fg-muted">Body copy sits at 16px on a 26px line.</p>
          </div>
        </div>
      </Section>

      <Section id="space" title="Spacing, radius, elevation">
        <div className="flex flex-wrap items-end gap-4">
          {spacingScale.map((step) => (
            <div key={step} className="flex flex-col items-center gap-1.5">
              <span className="block h-8 bg-accent-subtle" style={{ width: `calc(var(--spacing) * ${step})` }} />
              <span className="font-mono text-xs text-fg-subtle">{step * 4}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-4">
          {radiusScale.map(({ token, value }) => (
            <div key={token} className="flex flex-col items-center gap-1.5">
              <span className={`${token} block size-14 border border-border-strong bg-surface`} />
              <span className="font-mono text-xs text-fg-subtle">{value}</span>
            </div>
          ))}
          <div className="flex flex-col items-center gap-1.5">
            <span className="block size-14 rounded-lg border bg-surface shadow-popover" />
            <span className="font-mono text-xs text-fg-subtle">shadow-popover</span>
          </div>
        </div>
      </Section>

      <Showcase />
    </div>
  );
}
