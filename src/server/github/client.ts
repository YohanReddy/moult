import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { env } from "@/lib/env";
import { AppError } from "@/server/errors";

/** The few GitHub endpoints we call, all on behalf of the person connecting the app. */

export type GithubApp = { slug: string; clientId: string; clientSecret: string; webhookSecret: string };

/** Null when this installation of Moult has no GitHub App. */
export function githubApp(): GithubApp | null {
  const { GITHUB_APP_SLUG: slug, GITHUB_APP_CLIENT_ID: clientId, GITHUB_APP_CLIENT_SECRET: clientSecret, GITHUB_APP_WEBHOOK_SECRET: webhookSecret } = env;
  return slug && clientId && clientSecret && webhookSecret ? { slug, clientId, clientSecret, webhookSecret } : null;
}

export const callbackUrl = () => `${env.APP_URL}/api/github/callback`;

export function installUrl(app: GithubApp, state: string) {
  return `https://github.com/apps/${encodeURIComponent(app.slug)}/installations/new?${new URLSearchParams({ state })}`;
}

export function authorizeUrl(app: GithubApp, state: string, verifier: string) {
  return `https://github.com/login/oauth/authorize?${new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: callbackUrl(),
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  })}`;
}

const PAGE = 100;
/** Enough for any account a person would pick from; stops a runaway loop. */
const MAX_PAGES = 30;

const tokenSchema = z.object({ access_token: z.string().min(1) });
const installationSchema = z.object({ id: z.number().int(), app_slug: z.string(), account: z.object({ login: z.string().optional(), slug: z.string().optional() }) });
const repositorySchema = z.object({ id: z.number().int(), full_name: z.string() });

const unavailable = () => new AppError("invalid", "GitHub did not answer as expected. Try again in a minute.");

/** `fetcher` is replaced in tests. */
export async function exchangeCode(app: GithubApp, code: string, verifier: string, fetcher: typeof fetch = fetch) {
  const response = await fetcher("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: app.clientId, client_secret: app.clientSecret, code, redirect_uri: callbackUrl(), code_verifier: verifier }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const parsed = tokenSchema.safeParse(await response?.json().catch(() => null));
  if (!parsed.success) throw new AppError("invalid", "GitHub did not confirm the sign-in. Try connecting again.");
  return parsed.data.access_token;
}

async function listAll<T extends z.ZodType>(path: string, field: string, item: T, token: string, fetcher: typeof fetch): Promise<z.output<T>[]> {
  const rows: z.output<T>[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const response = await fetcher(`https://api.github.com${path}?per_page=${PAGE}&page=${page}`, {
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "x-github-api-version": "2022-11-28", "user-agent": "changelog-app" },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (!response?.ok) throw unavailable();
    const parsed = z.object({ [field]: z.array(item) }).safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw unavailable();
    const batch = parsed.data[field] as z.output<T>[];
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }
  return rows;
}

/** Installations of our app the person can access. */
export async function listUserInstallations(app: GithubApp, token: string, fetcher: typeof fetch = fetch) {
  const rows = await listAll("/user/installations", "installations", installationSchema, token, fetcher);
  return rows.filter((row) => row.app_slug === app.slug).map((row) => ({ installationId: row.id, accountLogin: row.account.login ?? row.account.slug ?? "GitHub" }));
}

/** Repositories both the app and the person can access. */
export async function listUserRepositories(installationId: number, token: string, fetcher: typeof fetch = fetch) {
  const rows = await listAll(`/user/installations/${installationId}/repositories`, "repositories", repositorySchema, token, fetcher);
  return rows.map((row) => ({ id: row.id, fullName: row.full_name }));
}
