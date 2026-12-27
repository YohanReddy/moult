"use client";

import { Popover as PopoverPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;

/** A small floating form. It is announced as a dialog, so give it an `aria-label`. */
export function PopoverContent({ className, sideOffset = 4, align = "end", ...props }: ComponentProps<typeof PopoverPrimitive.Content> & { "aria-label": string }) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        sideOffset={sideOffset}
        align={align}
        collisionPadding={16}
        className={cn("z-40 w-80 max-w-full rounded-lg border bg-surface p-4 shadow-popover animate-pop-in focus:outline-none", className)}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
