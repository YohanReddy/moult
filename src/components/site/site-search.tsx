"use client";

import { Loader2, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { sendVisit } from "@/lib/beacon";
import { highlight, searchTerms, SEARCH_MAX_LENGTH } from "@/lib/site-search";

type Result = { slug: string; title: string; snippet: string; productName: string; publishedAt: string };
type State =
  | { status: "idle" }
  | { status: "loading"; results: Result[] }
  | { status: "done"; query: string; results: Result[] }
  | { status: "error" };

function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  return (
    <>
      {highlight(text, terms).map((segment, index) =>
        segment.match ? (
          <mark key={index} className="rounded-xs bg-accent-subtle text-accent-subtle-fg">
            {segment.text}
          </mark>
        ) : (
          segment.text
        ),
      )}
    </>
  );
}

/**
 * As-you-type search over published updates, in a native modal dialog. The input is an ARIA
 * combobox: arrow keys move through results, Enter opens one, Escape closes. "/" opens it.
 */
export function SiteSearch({ basePath, collect }: { basePath: string; collect: string }) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const [active, setActive] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const listId = useId();
  const optionId = (index: number) => `${listId}-option-${index}`;
  const href = (slug: string) => `${basePath}/${slug}`;

  const open = () => {
    dialogRef.current?.showModal();
    inputRef.current?.select();
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "");
      if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const trimmed = query.trim();
  const reported = useRef("");
  /** Counts a search once the reader is done typing it: after a pause, on a choice, or on closing. */
  const report = useCallback(
    (text: string) => {
      if (!searchTerms(text).length || text === reported.current) return;
      reported.current = text;
      sendVisit(collect, { type: "search", query: text });
    },
    [collect],
  );
  useEffect(() => {
    const timer = window.setTimeout(() => report(trimmed), 2000);
    return () => window.clearTimeout(timer);
  }, [trimmed, report]);
  useEffect(() => {
    if (!searchTerms(trimmed).length) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setState((previous) => ({ status: "loading", results: previous.status === "done" ? previous.results : [] }));
      try {
        const response = await fetch(`${basePath}/search.json?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal });
        if (!response.ok) throw new Error(String(response.status));
        const data = (await response.json()) as { results: Result[] };
        setState({ status: "done", query: trimmed, results: data.results });
        setActive(0);
      } catch (error) {
        if (!controller.signal.aborted) setState({ status: "error" });
        void error;
      }
    }, 150);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [trimmed, basePath, attempt]);

  const hasTerms = searchTerms(trimmed).length > 0;
  const results = !hasTerms ? [] : state.status === "done" || state.status === "loading" ? state.results : [];
  const terms = searchTerms(trimmed);

  const go = (result: Result) => {
    report(trimmed);
    dialogRef.current?.close();
    router.push(href(result.slug));
  };

  return (
    <>
      <button
        type="button"
        onClick={open}
        className="inline-flex h-8 items-center gap-2 rounded-md border px-2.5 text-sm text-fg-muted hover:border-border-strong hover:text-fg"
      >
        <Search className="size-4" aria-hidden />
        <span>Search</span>
        <kbd aria-hidden className="hidden rounded-xs border px-1 font-mono text-xs text-fg-subtle sm:inline">
          /
        </kbd>
      </button>
      <dialog
        ref={dialogRef}
        aria-label="Search updates"
        onClose={() => report(trimmed)}
        className="mx-auto mt-24 w-full max-w-xl rounded-lg border bg-surface p-0 text-fg shadow-lg backdrop:bg-fg/20"
        onClick={(event) => {
          // A click on the backdrop lands on the dialog element itself.
          if (event.target === dialogRef.current) dialogRef.current.close();
        }}
      >
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="size-4 shrink-0 text-fg-subtle" aria-hidden />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-label="Search updates"
            aria-expanded={results.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={results.length ? optionId(active) : undefined}
            maxLength={SEARCH_MAX_LENGTH}
            placeholder="Search updates"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              // Browsers clear a search field on Escape, before the dialog closes.
              if (event.key === "Escape") report(trimmed);
              if (event.key === "ArrowDown" && results.length) {
                event.preventDefault();
                setActive((index) => (index + 1) % results.length);
              } else if (event.key === "ArrowUp" && results.length) {
                event.preventDefault();
                setActive((index) => (index - 1 + results.length) % results.length);
              } else if (event.key === "Enter" && results[active]) {
                event.preventDefault();
                go(results[active]);
              }
            }}
            className="h-12 min-w-0 flex-1 bg-transparent text-md outline-none placeholder:text-fg-subtle [&::-webkit-search-cancel-button]:hidden"
          />
          {state.status === "loading" ? <Loader2 className="size-4 animate-spin text-fg-subtle" aria-hidden /> : null}
          <button type="button" onClick={() => dialogRef.current?.close()} className="rounded-sm p-1 text-fg-subtle hover:text-fg" aria-label="Close search">
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <ul id={listId} role="listbox" aria-label="Results" className="max-h-96 overflow-y-auto empty:hidden">
          {results.map((result, index) => (
            <li
              key={result.slug}
              id={optionId(index)}
              role="option"
              aria-selected={index === active}
              onMouseMove={() => setActive(index)}
              onClick={() => go(result)}
              className="flex cursor-pointer flex-col gap-1 border-b px-4 py-3 last:border-b-0 aria-selected:bg-subtle"
            >
              <span className="text-xs text-fg-subtle">{result.productName}</span>
              <span className="font-medium">
                <Highlighted text={result.title} terms={terms} />
              </span>
              {result.snippet ? (
                <span className="line-clamp-2 text-sm text-fg-muted">
                  <Highlighted text={result.snippet} terms={terms} />
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        <div role="status" className="px-4 text-sm text-fg-muted empty:hidden">
          {!hasTerms ? (
            <p className="py-6 text-center">Type to search every published update.</p>
          ) : state.status === "error" ? (
            <p className="flex items-center justify-center gap-2 py-6">
              Search is not available right now.
              <button type="button" className="font-medium text-accent-text underline" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </button>
            </p>
          ) : state.status === "done" && !results.length ? (
            <p className="py-6 text-center">No updates match “{state.query}”.</p>
          ) : state.status === "done" ? (
            <p className="sr-only">
              {results.length} {results.length === 1 ? "result" : "results"}
            </p>
          ) : null}
        </div>
      </dialog>
    </>
  );
}
