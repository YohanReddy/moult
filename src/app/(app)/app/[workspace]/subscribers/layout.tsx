import { SectionTabs } from "@/components/app-shell/section-tabs";

export default async function SubscribersLayout({ children, params }: LayoutProps<"/app/[workspace]/subscribers">) {
  const base = `/app/${(await params).workspace}/subscribers`;
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <SectionTabs
        label="Subscribers"
        tabs={[
          { href: base, label: "People", exact: true },
          { href: `${base}/emails`, label: "Sent emails" },
        ]}
      />
      {children}
    </div>
  );
}
