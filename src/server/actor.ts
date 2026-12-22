import type { Scope } from "@/lib/scopes";

/** An authenticated API key. It belongs to one workspace and never acts outside it. */
export type ApiKeyActor = { apiKeyId: string; workspaceId: string; scopes: readonly Scope[] };

/** Who is making a change: a signed-in user, by id, or an API key. */
export type Actor = string | ApiKeyActor;

/** The user to record as author or uploader. Null for API keys and for the system. */
export const actorUserId = (actor: Actor | null) => (typeof actor === "string" ? actor : null);
