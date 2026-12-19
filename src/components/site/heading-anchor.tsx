"use client";

import { Check, Link2 } from "lucide-react";
import { useState } from "react";

/** A section link that also copies the section's full address. Works as a plain anchor without JS. */
export function HeadingAnchor({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <a
      href={`#${id}`}
      onClick={async (event) => {
        if (!navigator.clipboard) return;
        event.preventDefault();
        const url = new URL(window.location.href);
        url.hash = id;
        history.replaceState(null, "", url);
        document.getElementById(id)?.scrollIntoView({ block: "start" });
        try {
          await navigator.clipboard.writeText(url.toString());
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        } catch {
          // Copy can be refused (permissions, insecure context); the address bar still has the link.
        }
      }}
      className="inline-flex items-center gap-1 rounded-sm text-fg-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-fg-subtle focus-visible:opacity-100 data-[copied=true]:opacity-100"
      data-copied={copied}
      aria-label="Copy link to this section"
    >
      {copied ? <Check className="size-4" aria-hidden /> : <Link2 className="size-4" aria-hidden />}
      <span role="status" className="text-xs font-normal">
        {copied ? "Link copied" : ""}
      </span>
    </a>
  );
}
