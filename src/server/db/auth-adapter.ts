import "server-only";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "./client";
import { accounts, sessions, users, verifications } from "./schema";

/** Better Auth's storage, mapped onto our plural table names. */
export const authDatabase = drizzleAdapter(db, {
  provider: "pg",
  schema: { user: users, session: sessions, account: accounts, verification: verifications },
});
