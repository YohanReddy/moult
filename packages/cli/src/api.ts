import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { CliError } from "./files";

/** The parts of the API's Update object the CLI uses. */
export type RemoteUpdate = {
  id: string;
  title: string;
  slug: string;
  summary: string;
  content: string;
  status: "draft" | "in_review" | "scheduled" | "published" | "archived";
  hasUnpublishedChanges: boolean;
  product: { slug: string };
  category: { slug: string } | null;
  tags: string[];
  version: string | null;
  releaseDate: string | null;
  url: string | null;
  scheduledFor: string | null;
};

const ATTEMPTS = 5;
const TIMEOUT_MS = 30_000;
const MAX_WAIT_MS = 60_000;

export class Api {
  private readonly base: string;

  constructor(
    origin: string,
    private readonly key: string,
  ) {
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      throw new CliError(`${origin} is not a URL.`);
    }
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new CliError("The API URL must use https, so your key is not sent in the clear.");
    this.base = `${url.origin}/api/v1`;
  }

  /** Retries lost connections, rate limits and server errors. The idempotency key makes that safe. */
  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { authorization: `Bearer ${this.key}`, accept: "application/json", "user-agent": `moult-cli/${__VERSION__}` };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (method === "POST") headers["idempotency-key"] = randomUUID();
    for (let attempt = 1; ; attempt++) {
      const last = attempt === ATTEMPTS;
      let response: Response;
      try {
        // A redirect would resend the key to an address nobody chose.
        response = await fetch(`${this.base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch (error) {
        const cause = (error as { cause?: { message?: string } }).cause?.message ?? (error as Error).message;
        if (last) throw new CliError(`Could not reach ${this.base}: ${cause}`);
        await sleep(2 ** attempt * 250);
        continue;
      }
      if (response.ok) return (response.status === 204 ? undefined : await response.json()) as T;
      if ((response.status === 429 || response.status >= 500) && !last) {
        const wait = Number(response.headers.get("retry-after")) * 1000 || 2 ** attempt * 250;
        await sleep(Math.min(wait, MAX_WAIT_MS));
        continue;
      }
      const reply = (await response.json().catch(() => null)) as { error?: { message: string; issues?: { message: string; line?: number }[]; requestId?: string } } | null;
      if (!reply?.error) throw new CliError(`${this.base} answered ${response.status}. Is the API URL right?`);
      const details = reply.error.issues?.map((issue) => `\n    ${issue.message}`).join("") ?? "";
      throw new CliError(`${reply.error.message}${details}${response.status >= 500 ? ` (request ${reply.error.requestId})` : ""}`);
    }
  }

  async findBySlug(slug: string) {
    const { data } = await this.request<{ data: RemoteUpdate[] }>("GET", `/updates?${new URLSearchParams({ slug })}`);
    return data[0] ?? null;
  }

  async *list(status?: string) {
    let cursor: string | null = null;
    do {
      const query = new URLSearchParams({ limit: "100", ...(status ? { status } : {}), ...(cursor ? { cursor } : {}) });
      const page: { data: RemoteUpdate[]; nextCursor: string | null } = await this.request("GET", `/updates?${query}`);
      yield* page.data;
      cursor = page.nextCursor;
    } while (cursor);
  }

  create = (body: object) => this.request<RemoteUpdate>("POST", "/updates", body);
  edit = (id: string, body: object) => this.request<RemoteUpdate>("PATCH", `/updates/${id}`, body);
  publish = (id: string) => this.request<RemoteUpdate>("POST", `/updates/${id}/publish`);
  unpublish = (id: string) => this.request<RemoteUpdate>("POST", `/updates/${id}/unpublish`);
  schedule = (id: string, scheduledFor: string) => this.request<RemoteUpdate>("POST", `/updates/${id}/schedule`, { scheduledFor });
}
