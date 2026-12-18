"use client";

import { Tabs as TabsPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export const Tabs = TabsPrimitive.Root;
export const TabsContent = TabsPrimitive.Content;

type Variant = "underline" | "segmented";

export function TabsList({
  className,
  variant = "underline",
  ...props
}: ComponentProps<typeof TabsPrimitive.List> & { variant?: Variant }) {
  return (
    <TabsPrimitive.List
      data-variant={variant}
      className={cn(
        "group/tabs flex items-center",
        variant === "underline" ? "gap-4 border-b" : "inline-flex gap-0.5 rounded-md bg-muted p-0.5",
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap text-fg-muted transition-colors hover:text-fg",
        "disabled:pointer-events-none disabled:text-fg-faint",
        // underline
        "group-data-[variant=underline]/tabs:-mb-px group-data-[variant=underline]/tabs:h-9 group-data-[variant=underline]/tabs:border-b-2",
        "group-data-[variant=underline]/tabs:border-transparent group-data-[variant=underline]/tabs:data-[state=active]:border-fg",
        // segmented
        "group-data-[variant=segmented]/tabs:h-7 group-data-[variant=segmented]/tabs:rounded-sm group-data-[variant=segmented]/tabs:px-2.5",
        "group-data-[variant=segmented]/tabs:data-[state=active]:bg-surface group-data-[variant=segmented]/tabs:data-[state=active]:ring-1",
        "group-data-[variant=segmented]/tabs:data-[state=active]:ring-border",
        "data-[state=active]:text-fg",
        className,
      )}
      {...props}
    />
  );
}
