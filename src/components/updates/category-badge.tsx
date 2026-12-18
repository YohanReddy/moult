import { cn } from "@/lib/cn";
import { asPaletteColor, paletteDot } from "@/lib/palette";

/** A category as a colored dot and its name. The dot is decorative; the name carries the meaning. */
export function CategoryLabel({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)}>
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", paletteDot[asPaletteColor(color)])} />
      {name}
    </span>
  );
}
