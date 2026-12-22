import { DocsNav } from "@/components/docs/docs-nav";

export default function DocsLayout({ children }: LayoutProps<"/docs">) {
  return (
    <>
      <DocsNav />
      <main className="mx-auto flex max-w-3xl flex-col gap-10 px-4 py-10 text-sm leading-6 sm:px-6 lg:py-16">{children}</main>
    </>
  );
}
