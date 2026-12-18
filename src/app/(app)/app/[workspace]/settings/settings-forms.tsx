"use client";

import { LogOut, MailPlus, MoreHorizontal, UserMinus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/checkbox";
import { Card } from "@/components/ui/feedback";
import { Field, FieldError, FieldHint, Input, Label } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDate } from "@/lib/format";
import { assignableRoles, roleDescriptions, roleLabels, type Role } from "@/lib/roles";
import {
  changeRoleAction,
  inviteMemberAction,
  removeMemberAction,
  revokeInvitationAction,
  updateSettingsAction,
} from "../../actions";

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`${title}-title`} className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 id={`${title}-title`} className="text-base font-semibold">
          {title}
        </h2>
        <p className="text-sm text-fg-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}

export function GeneralSettings({
  workspace,
  sitesDomain,
  canEdit,
  timezones,
}: {
  workspace: { name: string; slug: string; timezone: string; requireReview: boolean };
  sitesDomain: string;
  canEdit: boolean;
  timezones: string[];
}) {
  const router = useRouter();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [slug, setSlug] = useState(workspace.slug);
  const [timezone, setTimezone] = useState(workspace.timezone);
  const [requireReview, setRequireReview] = useState(workspace.requireReview);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const result = await updateSettingsAction(workspace.slug, {
      name: String(form.get("name")),
      slug: String(form.get("slug")),
      timezone,
      requireReview,
    });
    setPending(false);
    if (!result.ok) {
      setError({ message: result.error, field: result.field });
      return;
    }
    toast.success("Settings saved");
    if (result.data.slug !== workspace.slug) router.replace(`/app/${result.data.slug}/settings`);
    else router.refresh();
  }

  return (
    <Section title="General" description="Your workspace name appears on the public changelog.">
      <Card className="p-5">
        <form onSubmit={onSubmit} className="flex flex-col gap-5">
          <Field>
            <Label htmlFor="workspace-name">Name</Label>
            <Input id="workspace-name" name="name" defaultValue={workspace.name} required maxLength={60} readOnly={!canEdit} />
            {error?.field === "name" ? <FieldError>{error.message}</FieldError> : null}
          </Field>
          <Field>
            <Label htmlFor="workspace-slug">Changelog address</Label>
            <div className="flex items-stretch overflow-hidden rounded-md border bg-surface focus-within:ring-2 focus-within:ring-ring">
              <input
                id="workspace-slug"
                name="slug"
                value={slug}
                onChange={(event) => setSlug(event.target.value.toLowerCase())}
                required
                maxLength={40}
                readOnly={!canEdit}
                spellCheck={false}
                autoCapitalize="off"
                aria-invalid={error?.field === "slug" ? true : undefined}
                aria-describedby="workspace-slug-hint"
                className="h-9 min-w-0 flex-1 bg-transparent px-3 text-sm outline-none"
              />
              <span className="flex items-center border-l bg-subtle px-3 text-sm text-fg-muted">.{sitesDomain}</span>
            </div>
            {error?.field === "slug" ? (
              <FieldError id="workspace-slug-hint">{error.message}</FieldError>
            ) : (
              <FieldHint id="workspace-slug-hint">
                {slug !== workspace.slug ? "The old address stops working as soon as you save." : "Lowercase letters, numbers and hyphens."}
              </FieldHint>
            )}
          </Field>
          <Field>
            <Label htmlFor="workspace-timezone">Time zone</Label>
            <Select value={timezone} onValueChange={setTimezone} disabled={!canEdit}>
              <SelectTrigger id="workspace-timezone" aria-describedby="workspace-timezone-hint">
                <SelectValue>{timezone.replaceAll("_", " ")}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {timezones.map((zone) => (
                  <SelectItem key={zone} value={zone}>
                    {zone.replaceAll("_", " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {error?.field === "timezone" ? (
              <FieldError id="workspace-timezone-hint">{error.message}</FieldError>
            ) : (
              <FieldHint id="workspace-timezone-hint">Scheduled updates use this time zone.</FieldHint>
            )}
          </Field>
          <div className="flex items-start justify-between gap-4 border-t pt-5">
            <div className="flex flex-col gap-0.5">
              <Label htmlFor="workspace-review">Require review before publishing</Label>
              <p id="workspace-review-hint" className="text-sm text-fg-muted">
                Editors submit updates for review. Only admins and the owner publish, schedule, or change what is live.
              </p>
            </div>
            <Switch
              id="workspace-review"
              checked={requireReview}
              onCheckedChange={setRequireReview}
              disabled={!canEdit}
              aria-describedby="workspace-review-hint"
            />
          </div>
          {error && !error.field ? <FieldError role="alert">{error.message}</FieldError> : null}
          {canEdit ? (
            <div className="flex justify-end">
              <Button type="submit" variant="primary" loading={pending}>
                Save changes
              </Button>
            </div>
          ) : (
            <p className="text-sm text-fg-muted">Only admins and the owner can change these settings.</p>
          )}
        </form>
      </Card>
    </Section>
  );
}

type Member = { userId: string; name: string; email: string; role: Role; joinedAt: string };
type Invitation = { id: string; email: string; role: Role; expiresAt: string };

async function report(promise: Promise<{ ok: true } | { ok: false; error: string }>, success: string) {
  const result = await promise;
  if (result.ok) toast.success(success);
  else toast.error(result.error);
  return result.ok;
}

function InviteForm({ workspaceSlug, roles }: { workspaceSlug: string; roles: Role[] }) {
  const [role, setRole] = useState<Role>("editor");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const email = String(new FormData(formElement).get("email")).trim();
    setPending(true);
    setError(null);
    const result = await inviteMemberAction(workspaceSlug, { email, role: role as "admin" | "editor" | "viewer" });
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    formElement.reset();
    toast.success(`Invitation sent to ${email}`);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2 border-b p-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="invite-email" className="sr-only">
          Email address
        </label>
        <Input id="invite-email" name="email" type="email" required placeholder="name@company.com" className="sm:flex-1" aria-invalid={error ? true : undefined} />
        <Select value={role} onValueChange={(value) => setRole(value as Role)}>
          <SelectTrigger className="sm:w-32" aria-label="Role">
            <SelectValue>{roleLabels[role]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {roles.map((value) => (
              <SelectItem key={value} value={value}>
                {roleLabels[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="submit" variant="primary" loading={pending}>
          <MailPlus aria-hidden /> Invite
        </Button>
      </div>
      {error ? <FieldError role="alert">{error}</FieldError> : <FieldHint>{roleDescriptions[role]}</FieldHint>}
    </form>
  );
}

function MemberRow({
  member,
  workspaceSlug,
  currentUserId,
  currentRole,
}: {
  member: Member;
  workspaceSlug: string;
  currentUserId: string;
  currentRole: Role;
}) {
  const [confirm, setConfirm] = useState<"remove" | "leave" | "transfer" | null>(null);
  const isSelf = member.userId === currentUserId;
  const roles = assignableRoles(currentRole);
  const canChangeRole = !isSelf && member.role !== "owner" && roles.length > 0 && (member.role !== "admin" || currentRole === "owner");
  const canRemove = !isSelf && member.role !== "owner" && roles.length > 0 && (member.role !== "admin" || currentRole === "owner");
  const canTransfer = currentRole === "owner" && !isSelf;
  const canLeave = isSelf && member.role !== "owner";

  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-subtle text-xs font-medium text-accent-subtle-fg">
          {member.name.slice(0, 1).toUpperCase()}
        </span>
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">
            {member.name} {isSelf ? <span className="font-normal text-fg-subtle">(you)</span> : null}
          </span>
          <span className="truncate text-xs text-fg-subtle">{member.email}</span>
        </div>
      </div>
      <div className="flex items-center gap-2 pl-11 sm:pl-0">
        {canChangeRole ? (
          <Select
            value={member.role}
            onValueChange={(value) => void report(changeRoleAction(workspaceSlug, member.userId, value as Role), "Role updated")}
          >
            <SelectTrigger className="w-28" aria-label={`Role for ${member.name}`}>
              <SelectValue>{roleLabels[member.role]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {roles.map((value) => (
                <SelectItem key={value} value={value}>
                  {roleLabels[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Badge tone={member.role === "owner" ? "accent" : "neutral"}>{roleLabels[member.role]}</Badge>
        )}
        {canRemove || canTransfer || canLeave ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${member.name}`}>
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {canTransfer ? <DropdownMenuItem onSelect={() => setConfirm("transfer")}>Make owner</DropdownMenuItem> : null}
              {canTransfer && (canRemove || canLeave) ? <DropdownMenuSeparator /> : null}
              {canRemove ? (
                <DropdownMenuItem tone="danger" icon={<UserMinus aria-hidden />} onSelect={() => setConfirm("remove")}>
                  Remove from workspace
                </DropdownMenuItem>
              ) : null}
              {canLeave ? (
                <DropdownMenuItem tone="danger" icon={<LogOut aria-hidden />} onSelect={() => setConfirm("leave")}>
                  Leave workspace
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirm === "remove"}
        onOpenChange={(open) => setConfirm(open ? "remove" : null)}
        title={`Remove ${member.name}?`}
        description="They lose access to this workspace immediately. Updates they wrote stay."
        confirmLabel="Remove member"
        onConfirm={async () => {
          await report(removeMemberAction(workspaceSlug, member.userId), `${member.name} removed`);
        }}
      />
      <ConfirmDialog
        open={confirm === "leave"}
        onOpenChange={(open) => setConfirm(open ? "leave" : null)}
        title="Leave this workspace?"
        description="You lose access immediately. An admin can invite you again."
        confirmLabel="Leave workspace"
        onConfirm={async () => {
          await report(removeMemberAction(workspaceSlug, member.userId), "You left the workspace");
        }}
      />
      <ConfirmDialog
        open={confirm === "transfer"}
        onOpenChange={(open) => setConfirm(open ? "transfer" : null)}
        title={`Make ${member.name} the owner?`}
        description="There is one owner per workspace. You become an admin and cannot undo this yourself."
        confirmLabel="Transfer ownership"
        onConfirm={async () => {
          await report(changeRoleAction(workspaceSlug, member.userId, "owner"), `${member.name} is now the owner`);
        }}
      />
    </li>
  );
}

export function MembersSettings({
  workspaceSlug,
  currentUserId,
  currentRole,
  members,
  invitations,
}: {
  workspaceSlug: string;
  currentUserId: string;
  currentRole: Role;
  members: Member[];
  invitations: Invitation[];
}) {
  const roles = assignableRoles(currentRole);
  return (
    <Section title="Members" description="Owners and admins manage members. Editors write and publish. Viewers read.">
      <Card>
        {roles.length > 0 ? <InviteForm workspaceSlug={workspaceSlug} roles={roles} /> : null}
        <ul className="flex flex-col divide-y">
          {members.map((member) => (
            <MemberRow key={member.userId} member={member} workspaceSlug={workspaceSlug} currentUserId={currentUserId} currentRole={currentRole} />
          ))}
        </ul>
      </Card>
      {invitations.length > 0 ? (
        <Card>
          <h3 className="border-b px-4 py-2.5 text-sm font-medium">Pending invitations</h3>
          <ul className="flex flex-col divide-y">
            {invitations.map((invitation) => (
              <li key={invitation.id} className="flex items-center gap-3 px-4 py-3">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm">{invitation.email}</span>
                  <span className="text-xs text-fg-subtle">
                    {roleLabels[invitation.role]} · expires {formatDate(invitation.expiresAt)}
                  </span>
                </div>
                {roles.length > 0 ? (
                  <ConfirmDialog
                    trigger={
                      <Button variant="ghost" size="icon-sm" aria-label={`Revoke invitation for ${invitation.email}`}>
                        <X aria-hidden />
                      </Button>
                    }
                    title="Revoke this invitation?"
                    description={`The link sent to ${invitation.email} stops working.`}
                    confirmLabel="Revoke invitation"
                    onConfirm={async () => {
                      await report(revokeInvitationAction(workspaceSlug, invitation.id), "Invitation revoked");
                    }}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </Section>
  );
}
