import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { env } from "@/lib/env";

/** Request limits in one place. Each policy counts per identifier (a key id, an address). */
const policies = {
  /** Requests per API key. */
  api: { limit: 120, windowMs: 60_000 },
  /** Requests with a missing or wrong key, per address: slows down guessing. */
  api_auth_failure: { limit: 30, windowMs: 60_000 },
  /** Calls to the GitHub webhook receiver that fail verification, per address. */
  github_webhook_failure: { limit: 30, windowMs: 60_000 },
  /** Test events and redeliveries, per workspace: each makes an outgoing request. */
  webhook_send: { limit: 30, windowMs: 60_000 },
  /** Subscribe requests, per address. */
  subscribe: { limit: 10, windowMs: 10 * 60_000 },
  /** Subscribe requests for one email address on one site, so nobody can fill a stranger's inbox. */
  subscribe_email: { limit: 3, windowMs: 60 * 60_000 },
  /** Subscription links that fail verification, per address. */
  email_link_failure: { limit: 30, windowMs: 60_000 },
  /** Calls to the Resend webhook receiver that fail verification, per address. */
  resend_webhook_failure: { limit: 30, windowMs: 60_000 },
  /** Calls to the Dodo webhook receiver that fail verification, per address. */
  dodo_webhook_failure: { limit: 30, windowMs: 60_000 },
  /** Visits reported by public sites and the widget, per address. Many people can share one. */
  collect: { limit: 300, windowMs: 60_000 },
  /** AI suggestions, per workspace. Each one costs money. */
  ai: { limit: 60, windowMs: 60 * 60_000 },
  /** Checks for similar updates that need the provider, per workspace. Autosave starts them, so more than suggestions. */
  ai_similar: { limit: 300, windowMs: 60 * 60_000 },
  /** Test emails from the editor, per person. */
  test_email: { limit: 10, windowMs: 10 * 60_000 },
} as const satisfies Record<string, { limit: number; windowMs: number }>;

export type Policy = keyof typeof policies;
export type LimitResult = { ok: boolean; limit: number; remaining: number; resetAt: number };

type Limiter = (policy: Policy, id: string, cost: number) => Promise<LimitResult>;

const windows = new Map<string, { count: number; resetAt: number }>();

/** Fixed windows in this process. Development and tests only (D9): instances do not share counts. */
const memoryLimiter: Limiter = async (policy, id, cost) => {
  const { limit, windowMs } = policies[policy];
  const now = Date.now();
  const key = `${policy}:${id}`;
  let window = windows.get(key);
  if (!window || window.resetAt <= now) {
    if (windows.size > 10_000) for (const [name, entry] of windows) if (entry.resetAt <= now) windows.delete(name);
    window = { count: 0, resetAt: now + windowMs };
    windows.set(key, window);
  }
  const ok = window.count + Math.max(cost, 1) <= limit;
  if (ok) window.count += cost;
  return { ok, limit, remaining: Math.max(0, limit - window.count), resetAt: window.resetAt };
};

function upstashLimiter(): Limiter {
  const redis = new Redis({ url: env.UPSTASH_REDIS_REST_URL, token: env.UPSTASH_REDIS_REST_TOKEN });
  const limiters = new Map(
    (Object.keys(policies) as Policy[]).map((name) => {
      const { limit, windowMs } = policies[name];
      return [name, new Ratelimit({ redis, prefix: `moult:${name}`, limiter: Ratelimit.slidingWindow(limit, `${windowMs} ms`) })];
    }),
  );
  return async (policy, id, cost) => {
    const { limit, windowMs } = policies[policy];
    const limiter = limiters.get(policy)!;
    try {
      if (!cost) {
        const left = await limiter.getRemaining(id);
        return { ok: left.remaining > 0, limit, remaining: Math.max(0, left.remaining), resetAt: left.reset };
      }
      const result = await limiter.limit(id);
      return { ok: result.success, limit, remaining: Math.max(0, result.remaining), resetAt: result.reset };
    } catch (error) {
      // An outage of the counter must not take the API down with it.
      console.error("[ratelimit] could not reach Upstash; allowing the request", error);
      return { ok: true, limit, remaining: limit, resetAt: Date.now() + windowMs };
    }
  };
}

const limiter: Limiter = env.RATELIMIT_DRIVER === "upstash" ? upstashLimiter() : memoryLimiter;

/** Counts one request and says whether it may proceed. */
export const rateLimit = (policy: Policy, id: string) => limiter(policy, id, 1);

/** Whether a request may proceed, without counting it. For limits on failures only. */
export const peekRateLimit = (policy: Policy, id: string) => limiter(policy, id, 0);

/** The caller's address as reported by the platform's proxy. Used for limits only, never stored. */
export function clientAddress(headers: Headers) {
  return headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
}
