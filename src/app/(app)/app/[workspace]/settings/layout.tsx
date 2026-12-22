import { SectionTabs } from "@/components/app-shell/section-tabs";
import { requireWorkspace } from "@/server/auth/session";

export default async function SettingsLayout({ children, params }: LayoutProps<"/app/[workspace]/settings">) {
  const { workspace: slug } = await params;
  const { access } = await requireWorkspace(slug, `/app/${slug}/settings`);
  const base = `/app/${access.slug}/settings`;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <SectionTabs label="Settings" tabs={[{ href: base, label: "General", exact: true }, { href: `${base}/billing`, label: "Billing" }]} />
      {children}
    </div>
  );
}
