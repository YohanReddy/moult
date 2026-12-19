/*
 * Public site search helpers, shared by the server (query building, snippets) and the browser
 * (highlighting). Pure: no database or DOM access.
 */

const WORD = /[\p{L}\p{N}]+/gu;
export const SEARCH_MAX_LENGTH = 100;

/** The words of a query, lowercased, at most eight. */
export function searchTerms(input: string): string[] {
  return (input.slice(0, SEARCH_MAX_LENGTH).toLowerCase().match(WORD) ?? []).slice(0, 8);
}

/**
 * A Postgres to_tsquery string that matches every word, the last one as a prefix so results
 * appear while the reader is still typing. Only letters and digits survive, so the string cannot
 * carry tsquery operators.
 */
export function prefixTsQuery(input: string): string | null {
  const terms = searchTerms(input);
  if (!terms.length) return null;
  return terms.map((term, index) => (index === terms.length - 1 ? `${term}:*` : term)).join(" & ");
}

export type Segment = { text: string; match: boolean };

/** Splits text into plain and matching segments, matching any word that starts with a term. */
export function highlight(text: string, terms: string[]): Segment[] {
  if (!terms.length) return [{ text, match: false }];
  const segments: Segment[] = [];
  let last = 0;
  for (const found of text.matchAll(WORD)) {
    const word = found[0].toLowerCase();
    if (!terms.some((term) => word.startsWith(term))) continue;
    const start = found.index;
    if (start > last) segments.push({ text: text.slice(last, start), match: false });
    segments.push({ text: found[0], match: true });
    last = start + found[0].length;
  }
  if (last < text.length) segments.push({ text: text.slice(last), match: false });
  return segments;
}

/** About `length` characters of `text` around the first matching word, cut at word boundaries. */
export function snippet(text: string, terms: string[], length = 160): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= length) return clean;
  let at = 0;
  for (const found of clean.matchAll(WORD)) {
    if (terms.some((term) => found[0].toLowerCase().startsWith(term))) {
      at = found.index;
      break;
    }
  }
  let start = Math.max(0, at - Math.floor(length / 3));
  let end = Math.min(clean.length, start + length);
  start = Math.max(0, end - length);
  if (start > 0) start = clean.indexOf(" ", start) + 1 || start;
  if (end < clean.length) end = clean.lastIndexOf(" ", end) > start ? clean.lastIndexOf(" ", end) : end;
  return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
}
