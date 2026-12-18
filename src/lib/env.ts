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
    GITHUB_CLIENT_ID: optional,
    GITHUB_CLIENT_SECRET: optional,
    GOOGLE_CLIENT_ID: optional,
    GOOGLE_CLIENT_SECRET: optional,
  })
  .superRefine((env, ctx) => {
    if (env.EMAIL_TRANSPORT === "resend" && !env.RESEND_API_KEY) {
      ctx.addIssue({ code: "custom", path: ["RESEND_API_KEY"], message: "Required when EMAIL_TRANSPORT=resend" });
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
