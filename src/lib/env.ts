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
    GITHUB_CLIENT_ID: optional,
    GITHUB_CLIENT_SECRET: optional,
    GOOGLE_CLIENT_ID: optional,
    GOOGLE_CLIENT_SECRET: optional,
  })
  .superRefine((env, ctx) => {
    if (env.EMAIL_TRANSPORT === "resend" && !env.RESEND_API_KEY) {
      ctx.addIssue({ code: "custom", path: ["RESEND_API_KEY"], message: "Required when EMAIL_TRANSPORT=resend" });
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
