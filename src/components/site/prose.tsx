import { CircleCheck, Info, Link2, OctagonAlert, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { CalloutType } from "@/lib/mdx";
import { cn } from "@/lib/cn";

/*
 * Default theme renderings for the allowlisted MDX elements (D1).
 * The MDX renderer maps validated AST nodes onto these components and nothing else.
 */

export function Prose({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-5 text-md text-fg", className)}>{children}</div>;
}

export function Paragraph({ children }: { children: ReactNode }) {
  return <p className="text-pretty">{children}</p>;
}

const headingStyles = {
  2: "mt-4 text-xl font-medium",
  3: "mt-2 text-lg font-medium",
  4: "text-md font-semibold",
} as const;

export function Heading({ id, level = 2, children }: { id: string; level?: 2 | 3 | 4; children: ReactNode }) {
  const Tag = `h${level}` as const;
  return (
    <Tag id={id} className={cn("group flex scroll-mt-20 items-center gap-2 font-site-display tracking-tight", headingStyles[level])}>
      {children}
      <a
        href={`#${id}`}
        className="rounded-sm text-fg-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-fg-subtle focus-visible:opacity-100"
        aria-label="Link to this section"
      >
        <Link2 className="size-4" aria-hidden />
      </a>
    </Tag>
  );
}

export function List({ ordered = false, start, children }: { ordered?: boolean; start?: number; children: ReactNode }) {
  const className = cn("flex flex-col gap-2 pl-5 marker:text-fg-subtle", ordered ? "list-decimal" : "list-disc");
  return ordered ? (
    <ol className={className} start={start && start !== 1 ? start : undefined}>
      {children}
    </ol>
  ) : (
    <ul className={className}>{children}</ul>
  );
}

export function ListItem({ children }: { children: ReactNode }) {
  return <li className="pl-1 [&>div]:gap-2">{children}</li>;
}

export function Blockquote({ children }: { children: ReactNode }) {
  return <blockquote className="flex flex-col gap-3 border-l-2 border-border-strong pl-4 text-fg-muted">{children}</blockquote>;
}

const calloutStyles: Record<CalloutType, { icon: typeof Info; className: string; label: string }> = {
  info: { icon: Info, className: "bg-accent-subtle text-accent-subtle-fg", label: "Note" },
  success: { icon: CircleCheck, className: "bg-success-subtle text-success-subtle-fg", label: "Success" },
  warning: { icon: TriangleAlert, className: "bg-warning-subtle text-warning-subtle-fg", label: "Warning" },
  danger: { icon: OctagonAlert, className: "bg-danger-subtle text-danger-subtle-fg", label: "Important" },
};

export function Callout({ tone, children }: { tone: CalloutType; children: ReactNode }) {
  const { icon: Icon, className, label } = calloutStyles[tone];
  return (
    <aside aria-label={label} className={cn("flex gap-3 rounded-lg px-4 py-3 text-base", className)}>
      <Icon className="mt-1 size-4 shrink-0" aria-hidden />
      <div className="flex min-w-0 flex-col gap-3">{children}</div>
    </aside>
  );
}

export function CodeBlock({ language, code }: { language?: string | null; code: string }) {
  return (
    <figure className="overflow-hidden rounded-lg border bg-subtle">
      {language ? <figcaption className="border-b px-4 py-1.5 font-mono text-xs text-fg-subtle">{language}</figcaption> : null}
      <pre tabIndex={0} className="overflow-x-auto px-4 py-3 font-mono text-sm text-fg focus-visible:outline-offset-0">
        <code>{code}</code>
      </pre>
    </figure>
  );
}

export function Figure({ src, alt, title }: { src: string; alt: string; title?: string | null }) {
  return (
    <figure className="flex flex-col gap-2">
      {/* Authors link images by URL; their size is unknown, so next/image cannot reserve space for them. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} title={title ?? undefined} loading="lazy" decoding="async" className="w-full rounded-lg border" />
      {title ? <figcaption className="text-sm text-fg-subtle">{title}</figcaption> : null}
    </figure>
  );
}

export function InlineCode({ children }: { children: ReactNode }) {
  return <code className="rounded-xs bg-muted px-1 py-0.5 font-mono text-sm">{children}</code>;
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  const external = /^https?:/i.test(href);
  return (
    <a
      href={href}
      className="text-accent-text underline decoration-accent-text/40 underline-offset-2 hover:decoration-accent-text"
      rel={external ? "noopener noreferrer nofollow ugc" : undefined}
    >
      {children}
    </a>
  );
}
