import "server-only";
import { Inngest } from "inngest";
import { env } from "@/lib/env";

/**
 * In production, keys come from INNGEST_EVENT_KEY and INNGEST_SIGNING_KEY and every call is verified.
 * Anywhere else the SDK must be told to use the local dev server (`pnpm jobs:dev`): its own default
 * is production mode, which refuses to run a function without a signing key.
 */
export const inngest = new Inngest({ id: "moult", isDev: env.NODE_ENV !== "production" });
