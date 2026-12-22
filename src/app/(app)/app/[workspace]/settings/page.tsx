import type { Metadata } from "next";
import { atLeast } from "@/lib/roles";
import { env } from "@/lib/env";
import { requireWorkspace } from "@/server/auth/session";
import { getEmailSettings, trackingAvailable } from "@/server/services/email-settings";
import { getMembers } from "@/server/services/workspaces";
import { EmailSettingsForm } from "./email-settings-form";
import { GeneralSettings, MembersSettings } from "./settings-forms";

export const metadata: Metadata = { title: "Settings" };

/** Every IANA zone the runtime knows, with UTC first. Always includes the current setting. */
function timezones(current: string) {
  const zones = new Set(["UTC", ...Intl.supportedValuesOf("timeZone"), current]);
  return [...zones];
}

export default async function SettingsPage({ params }: PageProps<"/app/[workspace]/settings">) {
  const { workspace: slug } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/settings`);
  const { members, invitations } = await getMembers(user.id, access.id);
  const isAdmin = atLeast(access.role, "admin");
  const email = isAdmin ? await getEmailSettings(user.id, access.id) : null;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-col gap-0.5">
        <h1 className="text-lg font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-fg-muted">Workspace details and the people who work in it.</p>
      </div>
      <GeneralSettings
        workspace={{ name: access.name, slug: access.slug, timezone: access.timezone, requireReview: access.requireReview }}
        sitesDomain={env.SITES_DOMAIN}
        canEdit={isAdmin}
        timezones={timezones(access.timezone)}
      />
      {isAdmin ? (
        <EmailSettingsForm
          workspaceSlug={access.slug}
          workspaceName={access.name}
          trackingAvailable={trackingAvailable}
          settings={
            email && {
              senderName: email.senderName,
              replyTo: email.replyTo,
              postalAddress: email.postalAddress,
              emailOnPublish: email.emailOnPublish,
              tracking: email.tracking,
              privacyPolicyUrl: email.privacyPolicyUrl ?? "",
            }
          }
        />
      ) : null}
      <MembersSettings
        workspaceSlug={access.slug}
        currentUserId={user.id}
        currentRole={access.role}
        members={members.map((member) => ({ ...member, joinedAt: member.joinedAt.toISOString() }))}
        invitations={invitations.map((invitation) => ({ ...invitation, expiresAt: invitation.expiresAt.toISOString() }))}
      />
    </div>
  );
}
