"use client";

import { Toaster as Sonner } from "sonner";

/** Sonner, restyled to tokens. Call `toast()` from "sonner" anywhere in client code. */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      gap={8}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "flex w-full items-start gap-2.5 rounded-lg border bg-surface p-3 text-sm text-fg shadow-popover sm:w-80",
          title: "font-medium",
          description: "text-fg-muted",
          icon: "mt-0.5 [&_svg]:size-4",
          success: "[&_[data-icon]]:text-success",
          error: "[&_[data-icon]]:text-danger",
          actionButton:
            "ml-auto h-7 shrink-0 rounded-md bg-accent px-2.5 text-xs font-medium text-accent-fg hover:bg-accent-hover",
          cancelButton: "ml-auto h-7 shrink-0 rounded-md px-2.5 text-xs font-medium text-fg-muted hover:bg-subtle",
        },
      }}
    />
  );
}
