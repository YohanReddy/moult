import type { ReactNode } from "react";

/** One titled group of settings. */
export function Section({ id, title, description, children }: { id?: string; title: string; description: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${title}-title`} className="flex scroll-mt-16 flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 id={`${title}-title`} className="text-base font-semibold">
          {title}
        </h2>
        <p className="text-sm text-fg-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}
