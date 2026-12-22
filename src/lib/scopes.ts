import type { Action } from "./permissions";

/** What an API key may do. A key has exactly the scopes it was created with. */
export const scopeLabels = {
  "updates:read": "Read updates, including drafts",
  "updates:write": "Create and edit updates, and move them to trash",
  "updates:publish": "Publish, schedule and unpublish updates",
  "products:read": "Read products",
  "products:write": "Create, edit and delete products",
  "categories:read": "Read categories",
  "categories:write": "Create, edit and delete categories",
  "tags:read": "Read tags",
  "tags:write": "Create, rename and delete tags",
  "collections:read": "Read collections",
  "collections:write": "Create, edit and delete collections",
  "subscribers:read": "Read subscribers and their email addresses",
  "webhooks:manage": "Read, create, edit and delete webhook endpoints",
} as const;

export type Scope = keyof typeof scopeLabels;
export const SCOPES = Object.keys(scopeLabels) as [Scope, ...Scope[]];

/** The scopes the CLI needs to publish from CI. */
export const PUBLISHING_SCOPES: Scope[] = ["updates:read", "updates:write", "updates:publish"];

const byAction: Partial<Record<Action, Scope>> = {
  "update.read": "updates:read",
  "update.create": "updates:write",
  "update.edit": "updates:write",
  "update.duplicate": "updates:write",
  "update.trash": "updates:write",
  "update.untrash": "updates:write",
  "update.submit": "updates:write",
  "update.withdraw": "updates:write",
  "update.request_changes": "updates:write",
  "update.archive": "updates:write",
  "update.restore": "updates:write",
  "update.publish": "updates:publish",
  "update.publish_changes": "updates:publish",
  "update.schedule": "updates:publish",
  "update.unschedule": "updates:publish",
  "update.unpublish": "updates:publish",
  "products.read": "products:read",
  "products.manage": "products:write",
  "categories.read": "categories:read",
  "categories.manage": "categories:write",
  "tags.read": "tags:read",
  "tags.manage": "tags:write",
  "collections.read": "collections:read",
  "collections.manage": "collections:write",
  "subscribers.read": "subscribers:read",
  "webhooks.manage": "webhooks:manage",
};

/**
 * The scope an action needs, or null when no API key may do it (members, settings, keys).
 * Taking something off the live site needs the publish scope, whatever the action is called.
 */
export function scopeFor(action: Action, live: boolean): Scope | null {
  if (live && (action === "update.archive" || action === "update.trash")) return "updates:publish";
  return byAction[action] ?? null;
}
