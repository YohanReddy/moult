import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { env } from "@/lib/env";
import { can, type Action } from "@/lib/permissions";
import { scopeFor, type Scope } from "@/lib/scopes";
import { assignableRoles, atLeast, ROLES, type Role } from "@/lib/roles";
import { slugify, workspaceSlugProblem } from "@/lib/slug";
import { assertWithinPlan } from "@/server/billing/entitlements";
import type { PlanId } from "@/server/billing/plans";
import type { Actor } from "@/server/actor";
import { AppError } from "@/server/errors";
import { sendEmail } from "@/server/email";
import {
  acceptInvitationRow,
  findWorkspacePolicy,
  deleteMember,
  findAccessContext,
  findInvitationByTokenHash,
  findMemberRole,
  findMembership,
  findWorkspacesForUser,
  insertInvitation,
  insertWorkspace,
  isUniqueViolation,
  listMembers,
  listOpenInvitations,
  revokeInvitationRow,
  setMemberRole,
  transferOwnership,
  updateWorkspaceRow,
  workspaceSlugTaken,
} from "@/server/db/queries/workspaces";

export type WorkspaceAccess = { id: string; name: string; slug: string; role: Role; requireReview: boolean; timezone: string; plan: PlanId; /** Past the plan's member limit, so a viewer for now. */ overLimit: boolean };

/** Membership check used by every workspace-scoped service. Never trusts a role passed by the caller. */
export async function authorize(userId: string, workspaceId: string, minimum: Role): Promise<Role> {
  const role = (await findAccessContext(workspaceId, userId))?.role;
  if (!role) throw new AppError("not_found", "Workspace not found.");
  if (!atLeast(role, minimum)) throw new AppError("forbidden", "Your role does not allow this.");
  return role;
}

/** `scopes` is set for API keys: they act with an admin's rights, cut down to their scopes. */
export type AccessContext = { role: Role; requireReview: boolean; timezone: string; scopes?: readonly Scope[] };

/** Loads the caller's role and the workspace's review setting. Not a member: not found. */
export async function loadAccess(actor: Actor, workspaceId: string): Promise<AccessContext> {
  if (typeof actor !== "string") {
    const policy = actor.workspaceId === workspaceId ? await findWorkspacePolicy(workspaceId) : null;
    if (!policy) throw new AppError("not_found", "Workspace not found.");
    return { role: "admin", ...policy, scopes: actor.scopes };
  }
  const access = await findAccessContext(workspaceId, actor);
  if (!access) throw new AppError("not_found", "Workspace not found.");
  return access;
}

/** Permission check for one action (src/lib/permissions.ts). Throws a message the user can act on. */
export async function authorizeAction(actor: Actor, workspaceId: string, action: Action, opts: { live?: boolean } = {}) {
  const access = await loadAccess(actor, workspaceId);
  assertCan(access, action, opts);
  return access;
}

export function assertCan(access: AccessContext, action: Action, opts: { live?: boolean } = {}) {
  if (access.scopes) {
    const scope = scopeFor(action, Boolean(opts.live));
    if (!scope) throw new AppError("forbidden", "API keys cannot do this.");
    if (!access.scopes.includes(scope)) throw new AppError("forbidden", `This API key needs the ${scope} scope.`);
  }
  if (can(access.role, action, { requireReview: access.requireReview, live: opts.live })) return;
  const blockedByReview = access.requireReview && can(access.role, action, { requireReview: false, live: opts.live });
  throw new AppError(
    "forbidden",
    blockedByReview ? "This workspace requires review. Submit the update, and an admin will publish it." : "Your role does not allow this.",
  );
}

export async function getWorkspaceAccess(userId: string, slug: string): Promise<WorkspaceAccess | null> {
  return findMembership(userId, { slug });
}

export function listWorkspaces(userId: string) {
  return findWorkspacesForUser(userId);
}

const slugField = z
  .string()
  .trim()
  .toLowerCase()
  .superRefine((value, ctx) => {
    const problem = workspaceSlugProblem(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

const createSchema = z.object({
  name: z.string().trim().min(1, "Name your workspace.").max(60),
  productName: z.string().trim().min(1, "Name your product.").max(60),
  slug: slugField,
  colorMode: z.enum(["light", "dark", "system"]),
});

function firstIssue(error: z.ZodError) {
  const issue = error.issues[0];
  return new AppError("invalid", issue.message, issue.path.join("."));
}

export async function createWorkspace(userId: string, input: z.input<typeof createSchema>) {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) throw firstIssue(parsed.error);
  const { name, productName, slug, colorMode } = parsed.data;
  try {
    return await insertWorkspace({
      name,
      slug,
      productName,
      productSlug: slugify(productName) || "product",
      colorMode,
      ownerId: userId,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("conflict", "That address is taken. Try another.", "slug");
    throw error;
  }
}

export async function checkWorkspaceSlug(slug: string): Promise<string | null> {
  const problem = workspaceSlugProblem(slug);
  if (problem) return problem;
  return (await workspaceSlugTaken(slug)) ? "That address is taken." : null;
}

const timezoneField = z.string().refine((zone) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}, "Pick a time zone from the list.");

const settingsSchema = z.object({
  name: z.string().trim().min(1, "Add a name.").max(60),
  slug: slugField,
  timezone: timezoneField,
  requireReview: z.boolean(),
});

export async function updateWorkspaceSettings(userId: string, workspaceId: string, input: z.input<typeof settingsSchema>) {
  await authorizeAction(userId, workspaceId, "settings.manage");
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) throw firstIssue(parsed.error);
  try {
    return await updateWorkspaceRow(workspaceId, userId, parsed.data);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("conflict", "That address is taken. Try another.", "slug");
    throw error;
  }
}

/* ------------------------------------------------------------------ Members */

export async function getMembers(userId: string, workspaceId: string) {
  await authorize(userId, workspaceId, "viewer");
  const [members, invitations] = await Promise.all([listMembers(workspaceId), listOpenInvitations(workspaceId)]);
  return { members, invitations };
}

export async function changeMemberRole(userId: string, workspaceId: string, targetUserId: string, role: Role) {
  const actorRole = await authorize(userId, workspaceId, "admin");
  if (!ROLES.includes(role)) throw new AppError("invalid", "Unknown role.");
  if (targetUserId === userId) throw new AppError("forbidden", "You cannot change your own role.");
  const current = await findMemberRole(workspaceId, targetUserId);
  if (!current) throw new AppError("not_found", "Member not found.");
  if (role === "owner") {
    if (actorRole !== "owner") throw new AppError("forbidden", "Only the owner can transfer ownership.");
    await transferOwnership(workspaceId, userId, targetUserId);
    return;
  }
  if (current === "owner") throw new AppError("forbidden", "The owner's role changes only through an ownership transfer.");
  if (!assignableRoles(actorRole).includes(role)) throw new AppError("forbidden", "Your role does not allow this.");
  await setMemberRole(workspaceId, userId, targetUserId, role, current);
}

export async function removeMember(userId: string, workspaceId: string, targetUserId: string) {
  const actorRole = await authorize(userId, workspaceId, targetUserId === userId ? "viewer" : "admin");
  const current = await findMemberRole(workspaceId, targetUserId);
  if (!current) throw new AppError("not_found", "Member not found.");
  if (current === "owner") throw new AppError("forbidden", "Transfer ownership before the owner leaves.");
  if (current === "admin" && actorRole !== "owner" && targetUserId !== userId) {
    throw new AppError("forbidden", "Only the owner can remove an admin.");
  }
  await deleteMember(workspaceId, userId, targetUserId);
}

const inviteSchema = z.object({
  email: z.email("Enter a valid email address.").trim().toLowerCase(),
  role: z.enum(["admin", "editor", "viewer"]),
});

export const INVITATION_TTL_DAYS = 7;

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function inviteMember(userId: string, workspaceId: string, input: z.input<typeof inviteSchema>) {
  const actorRole = await authorize(userId, workspaceId, "admin");
  const parsed = inviteSchema.safeParse(input);
  if (!parsed.success) throw firstIssue(parsed.error);
  const { email, role } = parsed.data;
  if (!assignableRoles(actorRole).includes(role)) throw new AppError("forbidden", "Your role does not allow this.");
  const members = await listMembers(workspaceId);
  if (members.some((member) => member.email.toLowerCase() === email)) {
    throw new AppError("conflict", "That person is already a member.", "email");
  }
  await assertWithinPlan("invite_member", workspaceId);
  const workspace = await findMembership(userId, { id: workspaceId });
  const token = randomBytes(32).toString("base64url");
  try {
    await insertInvitation({
      workspaceId,
      email,
      role,
      tokenHash: hashToken(token),
      invitedById: userId,
      expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000),
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("conflict", "That email already has an open invitation.", "email");
    throw error;
  }
  const url = `${env.APP_URL}/invite/${token}`;
  await sendEmail({
    to: email,
    subject: `Join ${workspace?.name ?? "a workspace"} on Moult`,
    text: `You have been invited to ${workspace?.name} on Moult as ${role}.\n\nAccept the invitation: ${url}\n\nThe link expires in ${INVITATION_TTL_DAYS} days.`,
  });
}

export async function revokeInvitation(userId: string, workspaceId: string, invitationId: string) {
  await authorize(userId, workspaceId, "admin");
  if (!(await revokeInvitationRow(workspaceId, userId, invitationId))) throw new AppError("not_found", "Invitation not found.");
}

export async function inspectInvitation(token: string) {
  const invitation = await findInvitationByTokenHash(hashToken(token));
  if (!invitation) return { state: "invalid" as const };
  if (invitation.revokedAt) return { state: "revoked" as const, invitation };
  if (invitation.acceptedAt) return { state: "accepted" as const, invitation };
  if (invitation.expiresAt < new Date()) return { state: "expired" as const, invitation };
  return { state: "open" as const, invitation };
}

export async function acceptInvitation(user: { id: string; email: string; emailVerified: boolean }, token: string) {
  const result = await inspectInvitation(token);
  if (result.state !== "open") throw new AppError("invalid", "This invitation is no longer valid.");
  const { invitation } = result;
  if (!user.emailVerified) throw new AppError("forbidden", "Confirm your email address first.");
  if (user.email.toLowerCase() !== invitation.email.toLowerCase()) {
    throw new AppError("forbidden", `This invitation was sent to ${invitation.email}. Sign in with that address to accept it.`);
  }
  if (!(await findMemberRole(invitation.workspaceId, user.id))) await assertWithinPlan("join_workspace", invitation.workspaceId);
  await acceptInvitationRow(invitation.id, invitation.workspaceId, user.id, invitation.role);
  return invitation.workspaceSlug;
}
