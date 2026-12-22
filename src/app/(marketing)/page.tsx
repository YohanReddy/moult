import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";

export const metadata: Metadata = {
  title: { absolute: "Moult: everything your product ships" },
  description: "Write product updates once and publish them to your own changelog, email, RSS and an in-app widget.",
  alternates: { canonical: "/" },
};

const areas: { title: string; items: { name: string; text: string }[] }[] = [
  {
    title: "Write",
    items: [
      { name: "One text, two editors", text: "Write visually or in MDX and switch at any time. Callouts, code, images and video keep their form in both." },
      { name: "Review before it goes out", text: "Drafts, review requests, scheduled publishing and a full history of every version." },
      { name: "Products and collections", text: "Keep several products in one changelog, and group updates into a launch." },
    ],
  },
  {
    title: "Publish",
    items: [
      { name: "A site of your own", text: "Your logo, colors, type and domain, or a folder on your existing site. Search, RSS and link previews are included." },
      { name: "Email people who asked", text: "Readers confirm their address, choose their products, and leave with one click." },
      { name: "Inside your app", text: "One script shows what’s new where people already work." },
    ],
  },
  {
    title: "Automate",
    items: [
      { name: "Start from GitHub", text: "Releases and merged pull requests become drafts. Nothing goes live until a person publishes it." },
      { name: "REST API and CLI", text: "Keep updates next to your code and publish them from CI." },
      { name: "Signed webhooks", text: "Tell your own systems when something ships, with retries and a delivery log." },
    ],
  },
];

export default function Home() {
  return (
    <div className="mx-auto flex max-w-site flex-col gap-16 px-4 py-16 sm:px-8 sm:py-24">
      <div className="flex max-w-prose flex-col items-start gap-5">
        <h1 className="text-3xl font-semibold tracking-tight text-balance">Tell people what your product ships</h1>
        <p className="text-lg text-fg-muted text-pretty">Write an update once. Moult publishes it to your changelog, to subscribers by email, to RSS, and inside your app.</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/sign-up" className={buttonClasses({ variant: "primary", size: "lg" })}>
            Start free
          </Link>
          <Link href="/pricing" className={buttonClasses({ size: "lg" })}>
            See pricing
          </Link>
        </div>
      </div>
      {areas.map((area) => (
        <section key={area.title} aria-labelledby={area.title} className="grid gap-6 border-t pt-8 lg:grid-cols-4">
          <h2 id={area.title} className="text-xl font-semibold tracking-tight">
            {area.title}
          </h2>
          <dl className="grid gap-8 sm:grid-cols-3 lg:col-span-3">
            {area.items.map((item) => (
              <div key={item.name} className="flex flex-col gap-1.5">
                <dt className="text-md font-medium">{item.name}</dt>
                <dd className="text-base text-fg-muted text-pretty">{item.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
