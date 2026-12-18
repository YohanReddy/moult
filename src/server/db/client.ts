import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/lib/env";
import * as schema from "./schema";

// One pool per server process. In development, hot reloads would otherwise open a new pool on
// every edit, so the instance is kept on globalThis.
const globalForDb = globalThis as unknown as { moultSql?: ReturnType<typeof postgres> };

const client =
  globalForDb.moultSql ??
  postgres(env.DATABASE_URL, {
    max: env.NODE_ENV === "production" ? 10 : 5,
    // Postgres notices (for example "relation already exists, skipping") are not errors.
    onnotice: () => {},
  });

if (env.NODE_ENV !== "production") globalForDb.moultSql = client;

export const db = drizzle(client, { schema, casing: "snake_case" });

export type Database = typeof db;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
