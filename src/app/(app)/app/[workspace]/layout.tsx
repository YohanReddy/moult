import { AppShell } from "@/components/app-shell/app-shell";
import { atLeast } from "@/lib/roles";
import { requireWorkspace } from "@/server/auth/session";
import { siteHost, siteUrl } from "@/server/site-url";
import { listWorkspaces } from "@/server/services/workspaces";
import { newUpdateAction, signOutAction } from "../actions";

export default async function WorkspaceLayout({
  children,
  params,
}: LayoutProps<"/app/[workspace]">) {
  const { workspace: slug } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/updates`);
  const workspaces = await listWorkspaces(user.id);
  const base = `/app/${access.slug}`;
  return (
    <AppShell
      workspace={access}
      workspaces={workspaces}
      user={user}
      nav={[
        { key: "updates", label: "Updates", href: `${base}/updates` },
        { key: "settings", label: "Settings", href: `${base}/settings` },
      ]}
      site={{ label: siteHost(access.slug), href: siteUrl(access.slug) }}
      newUpdate={
        atLeast(access.role, "editor")
          ? newUpdateAction.bind(null, access.slug)
          : undefined
      }
      signOut={signOutAction}
    >
      {children}
    </AppShell>
  );
}
