import type { Metadata } from "next";
import Link from "next/link";
import { Code, DocsHeader, DocsTable, Mono, Section } from "@/components/docs/parts";
import { siteUrl } from "@/server/site-url";

export const metadata: Metadata = {
  title: "In-app widget",
  description: "Show your latest updates inside your product with one script tag.",
};

const SCRIPT = siteUrl("your-workspace", "/widget.js");

const REACT = `import { useEffect } from "react";

export function WhatsNew() {
  useEffect(() => {
    const script = document.createElement("script");
    script.src = "${SCRIPT}";
    script.async = true;
    script.dataset.trigger = "#whats-new";
    document.body.append(script);
    return () => {
      script.remove();
      window.MoultWidget?.destroy();
    };
  }, []);

  return <button id="whats-new">What’s new</button>;
}`;

const UNREAD = `window.addEventListener("moult:unread", (event) => {
  document.querySelector("#whats-new-badge").textContent = event.detail.count || "";
});`;

export default function WidgetDocs() {
  return (
    <>
      <DocsHeader title="In-app widget">A “What’s new” button inside your product, with your latest published updates and a subscribe form. One script tag, no build step.</DocsHeader>

      <Section id="install" title="Install">
        <p>Paste this before the closing body tag of your page, with your workspace’s own address:</p>
        <Code label="Script tag">{`<script src="${SCRIPT}" async></script>`}</Code>
        <p className="text-fg-muted">
          The address is your changelog’s, followed by <Mono>/widget.js</Mono>. It keeps working if you connect a custom domain later. The widget takes its colors from your changelog’s theme.
        </p>
      </Section>

      <Section id="options" title="Options">
        <p>Add these attributes to the script tag.</p>
        <DocsTable
          caption="Widget options"
          head={["Attribute", "What it does"]}
          rows={[
            [<Mono key="o">data-product</Mono>, "Shows one product’s updates only. Use the product’s slug."],
            [<Mono key="o">data-label</Mono>, "The text on the button and at the top of the list. “What’s new” if you leave it out."],
            [<Mono key="o">data-position</Mono>, <span key="v"><Mono>bottom-right</Mono> (the default) or <Mono>bottom-left</Mono>.</span>],
            [<Mono key="o">data-theme</Mono>, <span key="v"><Mono>light</Mono>, <Mono>dark</Mono>, or <Mono>auto</Mono> to follow the reader’s device. Your changelog’s own setting if you leave it out.</span>],
            [<Mono key="o">data-trigger</Mono>, "A CSS selector. Elements that match open the widget, and the round button is not shown."],
          ]}
        />
      </Section>

      <Section id="react" title="Use it in React">
        <Code label="React component">{REACT}</Code>
      </Section>

      <Section id="control" title="Control it from your code">
        <DocsTable
          caption="Widget functions"
          head={["Name", "What it does"]}
          rows={[
            [<Mono key="f">MoultWidget.open()</Mono>, "Opens the list."],
            [<Mono key="f">MoultWidget.close()</Mono>, "Closes it."],
            [<Mono key="f">MoultWidget.unread</Mono>, "How many of the listed updates are new to this reader."],
            [<Mono key="f">MoultWidget.destroy()</Mono>, "Removes the widget from the page."],
          ]}
        />
        <p>
          With your own button, listen for <Mono>moult:unread</Mono> to show the number yourself. It fires when the widget has loaded and again when the reader opens it.
        </p>
        <Code label="Unread count">{UNREAD}</Code>
      </Section>

      <Section id="privacy" title="Privacy and security">
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          <li>No cookies. The widget keeps one thing in the reader’s browser: the date of the newest update they have seen.</li>
          <li>
            Opens and clicks are counted without identifying anyone, and not at all for readers who send Do Not Track or Global Privacy Control. See{" "}
            <Link href="/docs/privacy" className="text-accent-text underline underline-offset-2">
              analytics and privacy
            </Link>
            .
          </li>
          <li>It draws inside a shadow root. Your styles do not reach it, and its styles do not reach your page.</li>
          <li>
            With a content security policy, allow your changelog’s address in <Mono>script-src</Mono> and <Mono>connect-src</Mono>. Inline styles are not needed.
          </li>
        </ul>
      </Section>

      <Section id="data" title="Build your own">
        <p>
          The same data is public at <Mono>/widget.json</Mono> on your changelog’s address: the ten latest updates with title, summary, date and link. Any page may read it. Add{" "}
          <Mono>?product=your-product</Mono> for one product. Answers are cached for a minute.
        </p>
      </Section>
    </>
  );
}
