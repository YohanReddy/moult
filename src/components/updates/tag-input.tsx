"use client";

import { X } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";

export const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 40;

/**
 * Tags as removable chips with a text field. Enter or a comma adds the typed tag; Backspace in an
 * empty field removes the last one. Existing workspace tags are offered as suggestions.
 */
export function TagInput({
  id,
  value,
  onChange,
  suggestions,
  disabled = false,
  describedBy,
  className,
}: {
  id: string;
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions: string[];
  disabled?: boolean;
  describedBy?: string;
  className?: string;
}) {
  const [text, setText] = useState("");
  const listId = useId();
  const lower = new Set(value.map((tag) => tag.toLowerCase()));

  const add = (raw: string) => {
    const name = raw.trim().replace(/\s+/g, " ").slice(0, MAX_TAG_LENGTH);
    setText("");
    if (!name || lower.has(name.toLowerCase()) || value.length >= MAX_TAGS) return;
    // Reuse the existing spelling when the tag already exists in the workspace.
    const existing = suggestions.find((tag) => tag.toLowerCase() === name.toLowerCase());
    onChange([...value, existing ?? name]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      add(text);
    } else if (event.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div
      className={cn(
        "flex min-h-8 flex-wrap items-center gap-1 rounded-md border border-border-strong bg-surface px-1.5 py-1 transition-colors",
        "focus-within:border-accent focus-within:ring-2 focus-within:ring-ring",
        disabled && "opacity-60",
        className,
      )}
    >
      {value.map((tag) => (
        <span key={tag} className="inline-flex h-6 items-center gap-0.5 rounded-sm bg-muted pr-0.5 pl-1.5 text-xs">
          {tag}
          {disabled ? null : (
            <button
              type="button"
              aria-label={`Remove tag ${tag}`}
              onClick={() => onChange(value.filter((item) => item !== tag))}
              className="grid size-5 place-items-center rounded-xs text-fg-subtle hover:bg-subtle hover:text-fg"
            >
              <X className="size-3" aria-hidden />
            </button>
          )}
        </span>
      ))}
      {disabled ? null : (
        <input
          id={id}
          list={listId}
          value={text}
          maxLength={MAX_TAG_LENGTH}
          disabled={value.length >= MAX_TAGS}
          aria-describedby={describedBy}
          placeholder={value.length ? "Add another" : "Add a tag"}
          onChange={(event) => {
            // A suggestion picked from the list arrives as one change; add it at once.
            const next = event.target.value;
            if (suggestions.includes(next) && !lower.has(next.toLowerCase())) add(next);
            else setText(next);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => text && add(text)}
          className="h-6 min-w-24 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-fg-subtle"
        />
      )}
      <datalist id={listId}>
        {suggestions
          .filter((tag) => !lower.has(tag.toLowerCase()))
          .map((tag) => (
            <option key={tag} value={tag} />
          ))}
      </datalist>
    </div>
  );
}
