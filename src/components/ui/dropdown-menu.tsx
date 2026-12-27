"use client";

import { Check } from "lucide-react";
import { DropdownMenu as MenuPrimitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Kbd } from "./kbd";

export const DropdownMenu = MenuPrimitive.Root;
export const DropdownMenuTrigger = MenuPrimitive.Trigger;

export function DropdownMenuContent({
  className,
  sideOffset = 4,
  align = "start",
  ...props
}: ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content
        sideOffset={sideOffset}
        align={align}
        className={cn(
          "z-50 min-w-48 overflow-hidden rounded-lg border bg-surface p-1 shadow-popover animate-pop-in",
          className,
        )}
        {...props}
      />
    </MenuPrimitive.Portal>
  );
}

export function DropdownMenuItem({
  className,
  icon,
  shortcut,
  tone = "default",
  children,
  ...props
}: ComponentProps<typeof MenuPrimitive.Item> & {
  icon?: ReactNode;
  shortcut?: string;
  tone?: "default" | "danger";
}) {
  return (
    <MenuPrimitive.Item
      className={cn(
        "flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-sm outline-none",
        "[&_svg]:size-4 [&_svg]:shrink-0",
        tone === "danger"
          ? "text-danger-text data-[highlighted]:bg-danger-subtle"
          : "text-fg data-[highlighted]:bg-subtle [&_svg]:text-fg-subtle",
        "data-[disabled]:pointer-events-none data-[disabled]:text-fg-faint",
        className,
      )}
      {...props}
    >
      {icon}
      <span className="flex-1 truncate">{children}</span>
      {shortcut ? <Kbd>{shortcut}</Kbd> : null}
    </MenuPrimitive.Item>
  );
}

export const DropdownMenuRadioGroup = MenuPrimitive.RadioGroup;

/** One choice out of a group, with a check on the current one. */
export function DropdownMenuRadioItem({ className, children, ...props }: ComponentProps<typeof MenuPrimitive.RadioItem>) {
  return (
    <MenuPrimitive.RadioItem
      className={cn("flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-sm text-fg outline-none data-[highlighted]:bg-subtle", className)}
      {...props}
    >
      <span className="flex-1 truncate">{children}</span>
      <MenuPrimitive.ItemIndicator>
        <Check className="size-4 text-accent-text" aria-hidden />
      </MenuPrimitive.ItemIndicator>
    </MenuPrimitive.RadioItem>
  );
}

export function DropdownMenuLabel({ className, ...props }: ComponentProps<typeof MenuPrimitive.Label>) {
  return <MenuPrimitive.Label className={cn("px-2 pt-1.5 pb-1 text-xs font-medium text-fg-subtle", className)} {...props} />;
}

export function DropdownMenuSeparator({ className, ...props }: ComponentProps<typeof MenuPrimitive.Separator>) {
  return <MenuPrimitive.Separator className={cn("-mx-1 my-1 h-px bg-border", className)} {...props} />;
}
