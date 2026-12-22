import type { Metadata } from "next";
import { DocsHeader, DocsTable, Section } from "@/components/docs/parts";

export const metadata: Metadata = {
  title: "Analytics and privacy",
  description: "What Moult counts on changelogs and in the widget, and what it never stores.",
};

export default function PrivacyDocs() {
  return (
    <>
      <DocsHeader title="Analytics and privacy">Moult counts visits without cookies and without knowing who anyone is. This page says exactly what is stored.</DocsHeader>

      <Section id="counted" title="What is counted">
        <DocsTable
          caption="Events Moult counts"
          head={["Event", "What is stored with it"]}
          rows={[
            ["A page of the changelog is viewed", "The page, the site the reader came from (its name only, not the page), the country, and whether it was a phone, a tablet or a computer."],
            ["Someone searches", "The words searched for and how many updates matched. A search with an @ in it is not stored."],
            ["The widget is opened, or an update in it is clicked", "Which update was clicked. Not the page the widget was on."],
            ["Someone confirms or ends an email subscription", "Whether they used the page or the widget. Not who it was."],
            ["An email is sent, delivered, bounced, opened or clicked", "Which update it was about. Opens and clicks only for readers who agreed to that when they subscribed."],
          ]}
        />
      </Section>

      <Section id="visitors" title="How visitors are told apart">
        <p>
          To count people and not only pages, Moult combines the reader’s IP address and browser name with a random value into a one-way code. The random value changes every day and the old one is deleted, so a code cannot be turned back into an address, and the same person has a different code tomorrow and on every other changelog.
        </p>
        <p>The IP address itself is never stored. Because codes last a day, a reader who comes back on another day is counted as a visitor again.</p>
      </Section>

      <Section id="not-counted" title="Who is not counted">
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          <li>Readers whose browser sends Do Not Track or Global Privacy Control.</li>
          <li>Search engines and other known bots.</li>
          <li>Visits to anything that is not published.</li>
        </ul>
      </Section>

      <Section id="kept" title="How long it is kept">
        <p>Single events are deleted after 13 months. Totals per day are kept for as long as the workspace exists.</p>
      </Section>

      <Section id="cookies" title="Cookies">
        <p>
          The public changelog and the widget set no cookies. The widget keeps one value in the reader’s browser: the date of the newest update they have seen.
        </p>
      </Section>
    </>
  );
}
