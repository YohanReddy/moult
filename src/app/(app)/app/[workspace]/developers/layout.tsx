import { SectionTabs } from "@/components/app-shell/section-tabs";

export default async function DevelopersLayout({ children, params }: LayoutProps<"/app/[workspace]/developers">) {
  const base = `/app/${(await params).workspace}/developers`;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <SectionTabs
        label="Developers"
        tabs={[
          { href: `${base}/keys`, label: "API keys" },
          { href: `${base}/webhooks`, label: "Webhooks" },
          { href: `${base}/github`, label: "GitHub" },
          { href: `${base}/transfer`, label: "Import and export" },
        ]}
      />
      {children}
    </div>
  );
}
