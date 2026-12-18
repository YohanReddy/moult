import { AppShell } from "@/components/app-shell/app-shell";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";
import { siteHost, siteUrl } from "@/server/site-url";
import { listWorkspaces } from "@/server/services/workspaces";
import { signOutAction } from "../actions";
import { newUpdateAction } from "../update-actions";

export default async function WorkspaceLayout({
  children,
  params,
}: LayoutProps<"/app/[workspace]">) {
  const { workspace: slug } = await params;
  const { user, access } = await requireWorkspace(slug, `/app/${slug}/updates`);
  const workspaces = await listWorkspaces(user.id);
  const base = `/app/${access.slug}`;
  const review = { requireReview: access.requireReview };
  return (
    <AppShell
      workspace={access}
      workspaces={workspaces}
      user={user}
      nav={[
        { key: "updates", label: "Updates", href: `${base}/updates` },
        { key: "products", label: "Products", href: `${base}/products` },
        { key: "categories", label: "Categories", href: `${base}/categories` },
        { key: "tags", label: "Tags", href: `${base}/tags` },
        { key: "collections", label: "Collections", href: `${base}/collections` },
        ...(can(access.role, "audit.read", review) ? [{ key: "audit" as const, label: "Audit log", href: `${base}/audit` }] : []),
        { key: "settings", label: "Settings", href: `${base}/settings` },
      ]}
      site={{ label: siteHost(access.slug), href: siteUrl(access.slug) }}
      newUpdate={
        can(access.role, "update.create", review)
          ? newUpdateAction.bind(null, access.slug)
          : undefined
      }
      signOut={signOutAction}
    >
      {children}
    </AppShell>
  );
}
