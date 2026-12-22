import type { MdxIssue } from "@moult/mdx";

export type ErrorCode = "unauthenticated" | "forbidden" | "not_found" | "conflict" | "invalid" | "rate_limited";

/** An error whose message is safe to show to the user. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

/** Content that failed MDX validation, with every problem and its line. */
export class ContentError extends AppError {
  constructor(readonly issues: MdxIssue[]) {
    super("invalid", issues[0]?.message ?? "The content is not valid.", "content");
  }
}

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string; field?: string };

/** Runs a server action body and turns AppErrors into a result the client can render. */
export async function toResult<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message, field: error.field };
    throw error;
  }
}
