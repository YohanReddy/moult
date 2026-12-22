import { AppShell } from "@/components/app-shell/app-shell";
import { can } from "@/lib/permissions";
import { requireWorkspace } from "@/server/auth/session";
import { getTenant } from "@/server/services/site";
import { absoluteUrl, siteUrl } from "@/server/site-url";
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
  // The link to the live site follows its canonical address: custom domain or subdirectory when set.
  const tenant = await getTenant(access.slug);
  const live = tenant ? absoluteUrl(tenant.location, "/") : siteUrl(access.slug);
  const site = { label: live.replace(/^https?:\/\//, ""), href: live };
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
        { key: "analytics", label: "Analytics", href: `${base}/analytics` },
        ...(can(access.role, "subscribers.manage", review) ? [{ key: "subscribers" as const, label: "Subscribers", href: `${base}/subscribers` }] : []),
        ...(can(access.role, "audit.read", review) ? [{ key: "audit" as const, label: "Audit log", href: `${base}/audit` }] : []),
        ...(can(access.role, "settings.manage", review)
          ? [
              { key: "appearance" as const, label: "Appearance", href: `${base}/appearance` },
              { key: "domains" as const, label: "Domains", href: `${base}/domains` },
              { key: "developers" as const, label: "Developers", href: `${base}/developers` },
            ]
          : []),
        { key: "settings", label: "Settings", href: `${base}/settings` },
      ]}
      site={site}
      newUpdate={
        can(access.role, "update.create", review)
          ? newUpdateAction.bind(null, access.slug)
          : undefined
      }
      signOut={signOutAction}
    >
      {access.overLimit ? (
        <p role="status" className="border-b bg-warning-subtle px-4 py-2.5 text-sm text-warning-subtle-fg sm:px-6">
          This workspace has more members than its plan covers, so you can look around but not change anything. Its owner can upgrade or make room.
        </p>
      ) : null}
      {children}
    </AppShell>
  );
}
