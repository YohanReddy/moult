/** What AI offers and how it answers. Shared by the browser and the server. */

export const LANGUAGES = [
  "Arabic", "Chinese (Simplified)", "Chinese (Traditional)", "Czech", "Danish", "Dutch", "English", "Finnish", "French", "German", "Hebrew", "Hindi",
  "Indonesian", "Italian", "Japanese", "Korean", "Norwegian", "Polish", "Portuguese (Brazil)", "Portuguese (Portugal)", "Spanish", "Swedish", "Turkish", "Ukrainian", "Vietnamese",
] as const;
export type Language = (typeof LANGUAGES)[number];

export const SELECTION_EDITS = { improve: "Improve the writing", shorten: "Make it shorter", simplify: "Use plainer words", fix: "Fix spelling and grammar" } as const;
export type SelectionEdit = keyof typeof SELECTION_EDITS;

/** The longest text someone can paste to draft from. */
export const MAX_NOTES = 20_000;
export const MAX_DIGEST = 30;

export type AiRequest =
  | { feature: "draft"; updateId: string; notes: string }
  /** Turns an update drafted from GitHub into something for customers. */
  | { feature: "rewrite_source"; updateId: string }
  | { feature: "rewrite"; updateId: string }
  | { feature: "title_summary"; updateId: string }
  | { feature: "classify"; updateId: string }
  | { feature: "selection"; updateId: string; edit: SelectionEdit; text: string }
  | { feature: "translate"; updateId: string; language: Language }
  | { feature: "digest"; updateIds: string[] };

/** Every field a suggestion may carry. Which ones are set depends on the feature. */
export type Suggestion = {
  title?: string;
  summary?: string;
  content?: string;
  category?: { id: string; name: string } | null;
  tags?: string[];
};

/** One line of the answer, sent as newline-delimited JSON. */
export type AiEvent =
  /** The text so far, unchecked. Shown as plain text only. */
  | { type: "partial"; text: string }
  | { type: "done"; generationId: string; suggestion: Suggestion }
  | { type: "error"; message: string };
