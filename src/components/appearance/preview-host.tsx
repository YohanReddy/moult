"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SiteFrame, type FrameImages } from "@/components/site/site-frame";
import type { Theme } from "@/lib/theme/schema";

export type PreviewState = { theme: Theme; stylesheet: string; images: FrameImages };
export type PreviewMessage = { type: "moult:theme-preview"; state: PreviewState };

/**
 * The appearance preview, rendered inside an iframe on the app host. It shows the real site
 * frame and feed, and swaps in unsaved theme values posted by the appearance form (same origin
 * only). Links do nothing here: the preview is for looking, not browsing.
 */
export function PreviewHost({ name, badgeHref, mayHideBadge, nonce, initial, children }: { name: string; badgeHref: string; mayHideBadge: boolean; nonce?: string; initial: PreviewState; children: ReactNode }) {
  const [state, setState] = useState(initial);

  useEffect(() => {
    const onMessage = (event: MessageEvent<PreviewMessage>) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      if (event.data?.type === "moult:theme-preview") setState(event.data.state);
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: "moult:preview-ready" }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <div
      onClickCapture={(event) => {
        if ((event.target as HTMLElement).closest("a")) event.preventDefault();
      }}
    >
      <SiteFrame name={name} homeHref="#" theme={state.theme} images={state.images} stylesheet={state.stylesheet} badgeHref={state.theme.showBadge || !mayHideBadge ? badgeHref : null} nonce={nonce}>
        <div className="mx-auto max-w-site px-5 pt-14 pb-20 sm:px-8 sm:pt-20">
          <div className="flex max-w-2xl flex-col gap-3 pb-10">
            <h1 className="font-site-display text-3xl font-medium tracking-tight text-balance">{state.theme.headline ?? `What’s new in ${name}`}</h1>
            <p className="text-lg text-fg-muted text-pretty">{state.theme.tagline ?? "New features, improvements and fixes, as they ship."}</p>
          </div>
          {children}
        </div>
      </SiteFrame>
    </div>
  );
}
