import { atLeast, type Role } from "./roles";
import type { Transition } from "./workflow";

/**
 * Who may do what. Services call can() before every write; the UI calls it only to hide controls
 * the server would refuse anyway. With `requireReview` on, editors submit work and only admins
 * and owners approve, publish, schedule, or change anything that is live.
 */
export type Action =
  | "update.read"
  | "update.create"
  | "update.edit"
  | "update.duplicate"
  | "update.trash"
  | "update.untrash"
  | `update.${Transition}`
  | "products.read"
  | "categories.read"
  | "tags.read"
  | "collections.read"
  | "analytics.read"
  | "subscribers.read"
  | "subscribers.manage"
  | "tags.manage"
  | "collections.manage"
  | "products.manage"
  | "categories.manage"
  | "settings.manage"
  | "ai.use"
  | "members.manage"
  | "audit.read"
  | "api_keys.manage"
  | "webhooks.manage"
  | "github.manage"
  | "content.transfer";

export type PermissionContext = {
  requireReview: boolean;
  /** True when the update is published or scheduled. Trashing or archiving it changes the site. */
  live?: boolean;
};

const READS: readonly Action[] = ["update.read", "products.read", "categories.read", "tags.read", "collections.read", "analytics.read"];

const PUBLISHING: readonly Action[] = [
  "update.publish",
  "update.publish_changes",
  "update.schedule",
  "update.unschedule",
  "update.unpublish",
];

const ADMIN_ONLY: readonly Action[] = [
  "update.request_changes",
  "products.manage",
  "categories.manage",
  "settings.manage",
  "members.manage",
  "audit.read",
  "subscribers.read",
  "subscribers.manage",
  "api_keys.manage",
  "webhooks.manage",
  "github.manage",
  "content.transfer",
];

export function can(role: Role, action: Action, ctx: PermissionContext): boolean {
  if (READS.includes(action)) return true;
  if (!atLeast(role, "editor")) return false;
  if (atLeast(role, "admin")) return true;

  // Editors from here on.
  if (ADMIN_ONLY.includes(action)) return false;
  if (!ctx.requireReview) return true;
  if (PUBLISHING.includes(action)) return false;
  if ((action === "update.archive" || action === "update.trash") && ctx.live) return false;
  return true;
}
