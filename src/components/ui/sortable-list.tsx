"use client";

import { GripVertical } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A reorderable list. Drag the handle with a mouse, pen or finger, or focus it and press the up
 * and down arrows (Home and End jump to the ends). Every move is announced to screen readers.
 * `onReorder` receives the new order of ids; the parent decides whether to save it.
 */
export function SortableList<T extends { id: string }>({
  items,
  label,
  itemLabel,
  onReorder,
  renderItem,
  disabled = false,
  className,
}: {
  items: T[];
  label: string;
  itemLabel: (item: T) => string;
  onReorder: (ids: string[]) => void;
  renderItem: (item: T) => ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  const [announcement, setAnnouncement] = useState("");
  const [drag, setDrag] = useState<{ id: string; from: number; to: number } | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    const ids = items.map((item) => item.id);
    const [id] = ids.splice(from, 1);
    ids.splice(to, 0, id);
    onReorder(ids);
    setAnnouncement(`${itemLabel(items[from])} moved to position ${to + 1} of ${items.length}.`);
    // Keep focus on the handle of the item that moved.
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-handle="${id}"]`)?.focus());
  };

  const indexAt = (clientY: number) => {
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-sortable-row]") ?? [])];
    const index = rows.findIndex((row) => {
      const box = row.getBoundingClientRect();
      return clientY < box.top + box.height / 2;
    });
    return index === -1 ? rows.length - 1 : index;
  };

  // Rows stay in place while dragging (moving the captured element would drop the pointer);
  // a line marks where the item will land.
  const dropAbove = (index: number) => drag !== null && drag.to !== drag.from && index === drag.to && drag.to < drag.from;
  const dropBelow = (index: number) => drag !== null && drag.to !== drag.from && index === drag.to && drag.to > drag.from;

  return (
    <>
      <ul ref={listRef} aria-label={label} className={cn("flex flex-col", className)}>
        {items.map((item, index) => {
          return (
            <li
              key={item.id}
              data-sortable-row
              className={cn(
                "flex items-center gap-2 border-y-2 border-transparent",
                drag?.id === item.id && "bg-subtle",
                dropAbove(index) && "border-t-accent",
                dropBelow(index) && "border-b-accent",
              )}
            >
              {disabled ? null : (
                <button
                  type="button"
                  data-handle={item.id}
                  aria-label={`Reorder ${itemLabel(item)}, position ${index + 1} of ${items.length}`}
                  aria-describedby="sortable-instructions"
                  className="grid size-7 shrink-0 cursor-grab touch-none place-items-center rounded-sm text-fg-subtle hover:bg-subtle hover:text-fg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
                  onKeyDown={(event) => {
                    const target =
                      event.key === "ArrowUp" ? index - 1 : event.key === "ArrowDown" ? index + 1 : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : null;
                    if (target === null) return;
                    event.preventDefault();
                    move(index, target);
                  }}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    setDrag({ id: item.id, from: index, to: index });
                  }}
                  onPointerMove={(event) => {
                    if (!drag || drag.id !== item.id) return;
                    const to = indexAt(event.clientY);
                    if (to !== drag.to) setDrag({ ...drag, to });
                  }}
                  onPointerUp={() => {
                    if (!drag) return;
                    const { from, to } = drag;
                    setDrag(null);
                    move(from, to);
                  }}
                  onPointerCancel={() => setDrag(null)}
                >
                  <GripVertical className="size-4" aria-hidden />
                </button>
              )}
              <div className="min-w-0 flex-1">{renderItem(item)}</div>
            </li>
          );
        })}
      </ul>
      <p id="sortable-instructions" className="sr-only">
        Press the up or down arrow to move. Home and End move to the start or end.
      </p>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </>
  );
}
