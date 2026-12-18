"use client";

import { Check } from "lucide-react";
import { useRef } from "react";
import { cn } from "@/lib/cn";
import { PALETTE, paletteDot, paletteLabels, type PaletteColor } from "@/lib/palette";

/** Palette swatches as a radio group: arrow keys move, the color name is announced. */
export function ColorPicker({
  value,
  onChange,
  label,
  allowNone = false,
  disabled = false,
}: {
  value: PaletteColor | null;
  onChange: (color: PaletteColor | null) => void;
  label: string;
  allowNone?: boolean;
  disabled?: boolean;
}) {
  const options: (PaletteColor | null)[] = allowNone ? [null, ...PALETTE] : [...PALETTE];
  const index = Math.max(0, options.indexOf(value));
  const group = useRef<HTMLDivElement>(null);
  const move = (step: number) => {
    onChange(options[(index + step + options.length) % options.length]);
    // Focus follows the selection, as in a native radio group.
    requestAnimationFrame(() => group.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
  };
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={label}
      className="flex flex-wrap gap-1.5"
      onKeyDown={(event) => {
        if (disabled) return;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
          event.preventDefault();
          move(1);
        } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
          event.preventDefault();
          move(-1);
        }
      }}
    >
      {options.map((color, i) => {
        const checked = i === index;
        const name = color ? paletteLabels[color] : "Workspace accent";
        return (
          <button
            key={color ?? "none"}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={name}
            title={name}
            disabled={disabled}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(color)}
            className={cn(
              "grid size-7 place-items-center rounded-full border-2 border-transparent transition-colors outline-none",
              "focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
              checked && "border-fg",
            )}
          >
            <span className={cn("grid size-5 place-items-center rounded-full", color ? paletteDot[color] : "border border-dashed border-border-strong")}>
              {checked && color ? <Check className="size-3 text-canvas" strokeWidth={3} aria-hidden /> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
