import "server-only";
import { z } from "zod";

const optional = z
  .string()
  .optional()
  .transform((value) => (value ? value : undefined));

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
    BETTER_AUTH_URL: z.url(),
    APP_URL: z.url(),
    SITES_DOMAIN: z
      .string()
      .min(1)
      .regex(/^[a-z0-9.-]+(:\d+)?$/, "SITES_DOMAIN is a host, for example moult.site or localhost:3000"),
    EMAIL_TRANSPORT: z.enum(["resend", "outbox"]),
    EMAIL_FROM: z.string().min(3),
    RESEND_API_KEY: optional,
    // Signing secret of the Resend webhook that reports deliveries, bounces and complaints.
    RESEND_WEBHOOK_SECRET: optional,
    // Sender on a domain with open and click tracking on. Resend sets tracking per domain, so mail
    // to people who agreed to it goes from here. Leave empty to leave tracking out.
    EMAIL_FROM_TRACKED: optional,
    // Inngest runs scheduled publishing and trash purges. In development, `pnpm jobs:dev` starts its
    // dev server and the SDK finds it without keys. Production needs both keys.
    INNGEST_EVENT_KEY: optional,
    INNGEST_SIGNING_KEY: optional,
    // Uploads. "local" writes under .data/storage for development and tests.
    STORAGE_DRIVER: z.enum(["local"]).default("local"),
    // Signs upload and download URLs for the local driver.
    STORAGE_SIGNING_SECRET: z.string().min(32, "STORAGE_SIGNING_SECRET must be at least 32 characters"),
    // Custom domains. "vercel" adds domains to the Vercel project that serves the sites through the
    // Vercel REST API. "local" serves *.localhost domains only, for development and tests.
    DOMAINS_DRIVER: z.enum(["vercel", "local"]).default("local"),
    VERCEL_API_TOKEN: optional,
    VERCEL_PROJECT_ID: optional,
    VERCEL_TEAM_ID: optional,
    // Encrypts secrets stored in the database (src/server/secrets.ts).
    ENCRYPTION_KEY: z.string().min(32, "ENCRYPTION_KEY must be at least 32 characters"),
    // Request limits. "upstash" shares counts across instances; "memory" is per process.
    RATELIMIT_DRIVER: z.enum(["upstash", "memory"]).default("memory"),
    UPSTASH_REDIS_REST_URL: optional,
    UPSTASH_REDIS_REST_TOKEN: optional,
    // Lets webhooks reach http and private addresses, to try them against a local receiver.
    WEBHOOKS_ALLOW_PRIVATE: z.stringbool().default(false),
    // The GitHub App that drafts updates. All four, or none to leave the integration off.
    GITHUB_APP_SLUG: optional,
    GITHUB_APP_WEBHOOK_SECRET: optional,
    GITHUB_APP_CLIENT_ID: optional,
    GITHUB_APP_CLIENT_SECRET: optional,
    GITHUB_CLIENT_ID: optional,
    GITHUB_CLIENT_SECRET: optional,
    GOOGLE_CLIENT_ID: optional,
    GOOGLE_CLIENT_SECRET: optional,
  })
  .superRefine((env, ctx) => {
    if (env.EMAIL_TRANSPORT === "resend" && !env.RESEND_API_KEY) {
      ctx.addIssue({ code: "custom", path: ["RESEND_API_KEY"], message: "Required when EMAIL_TRANSPORT=resend" });
    }
    if (env.EMAIL_TRANSPORT === "resend" && !env.RESEND_WEBHOOK_SECRET) {
      ctx.addIssue({ code: "custom", path: ["RESEND_WEBHOOK_SECRET"], message: "Required when EMAIL_TRANSPORT=resend: without it, bounces and complaints would not stop further email" });
    }
    if (env.NODE_ENV === "production" && (!env.INNGEST_EVENT_KEY || !env.INNGEST_SIGNING_KEY)) {
      ctx.addIssue({ code: "custom", path: ["INNGEST_SIGNING_KEY"], message: "INNGEST_EVENT_KEY and INNGEST_SIGNING_KEY are required in production" });
    }
    if (env.DOMAINS_DRIVER === "vercel" && (!env.VERCEL_API_TOKEN || !env.VERCEL_PROJECT_ID)) {
      ctx.addIssue({ code: "custom", path: ["VERCEL_API_TOKEN"], message: "VERCEL_API_TOKEN and VERCEL_PROJECT_ID are required when DOMAINS_DRIVER=vercel" });
    }
    if (env.DOMAINS_DRIVER === "local" && env.NODE_ENV === "production") {
      ctx.addIssue({ code: "custom", path: ["DOMAINS_DRIVER"], message: "The local domains driver is for development and tests only" });
    }
    if (env.RATELIMIT_DRIVER === "upstash" && (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN)) {
      ctx.addIssue({ code: "custom", path: ["UPSTASH_REDIS_REST_URL"], message: "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required when RATELIMIT_DRIVER=upstash" });
    }
    if (env.RATELIMIT_DRIVER === "memory" && env.NODE_ENV === "production") {
      ctx.addIssue({ code: "custom", path: ["RATELIMIT_DRIVER"], message: "The memory rate limiter is for development and tests only" });
    }
    if (env.WEBHOOKS_ALLOW_PRIVATE && env.NODE_ENV === "production") {
      ctx.addIssue({ code: "custom", path: ["WEBHOOKS_ALLOW_PRIVATE"], message: "Webhooks may not reach private addresses in production" });
    }
    const githubApp = [env.GITHUB_APP_SLUG, env.GITHUB_APP_WEBHOOK_SECRET, env.GITHUB_APP_CLIENT_ID, env.GITHUB_APP_CLIENT_SECRET];
    if (githubApp.some(Boolean) && !githubApp.every(Boolean)) {
      ctx.addIssue({ code: "custom", path: ["GITHUB_APP_SLUG"], message: "Set every GITHUB_APP_* variable, or none" });
    }
    if (env.EMAIL_TRANSPORT === "outbox" && env.NODE_ENV === "production") {
      ctx.addIssue({ code: "custom", path: ["EMAIL_TRANSPORT"], message: "The outbox transport is for development and tests only" });
    }
  });

function load() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid environment. Fix these variables (see .env.example):\n${lines.join("\n")}`);
  }
  return parsed.data;
}

export const env = load();
