import type { Metadata } from "next";
import { Code, DocsHeader, DocsTable, Mono, Section } from "@/components/docs/parts";

export const metadata: Metadata = {
  title: "Files, import and export",
  description: "The file format for updates, what an export contains, and how imports treat conflicts, images and errors.",
};

const FILE = `---
title: Dark mode
slug: dark-mode
summary: Easier on the eyes at night.
product: web-app
category: features
tags: [design, settings]
version: 2.4.0
releaseDate: 2026-03-01
status: published
publishedAt: 2026-03-01T09:00:00Z
author: sam@example.com
---

Turn it on in **Settings**.

![The settings page](/assets/settings.png)

<Callout type="info">
It follows your system by default.
</Callout>`;

const TREE = `moult.json                       products, categories and collections
updates/dark-mode.mdx            what readers see, or the draft
unpublished-changes/api-v2.mdx   edits of a live update that are not published
assets/settings.png              images used by the files`;

export default function FilesDocs() {
  return (
    <>
      <DocsHeader title="Files, import and export">Your content is yours. Export it as plain files at any time, bring files in from elsewhere, or keep them in your repository and publish them with the CLI.</DocsHeader>

      <Section id="format" title="File format">
        <p>One .mdx file per update: details between --- lines, then the text.</p>
        <Code label="updates/dark-mode.mdx">{FILE}</Code>
        <DocsTable
          caption="Frontmatter fields"
          head={["Field", "Notes"]}
          rows={[
            [<Mono key="f">title</Mono>, "The only required field."],
            [<Mono key="f">slug</Mono>, "The last part of the address. The file name when left out."],
            [<Mono key="f">summary</Mono>, "Up to 400 characters."],
            [<Mono key="f">product, category</Mono>, "Slugs. Without a product, the default one is used."],
            [<Mono key="f">tags</Mono>, "A list of names. Missing tags are created."],
            [<Mono key="f">version, releaseDate</Mono>, "Shown to readers. The date looks like 2026-03-01."],
            [<Mono key="f">status</Mono>, "draft, in_review, scheduled, published or archived."],
            [<Mono key="f">publishedAt, scheduledFor</Mono>, "Date and time with a zone, like 2026-03-01T09:00:00Z."],
            [<Mono key="f">author</Mono>, "A member’s email address."],
          ]}
        />
        <p className="text-fg-muted">
          The text is Markdown plus <Mono>Callout</Mono>, with a type of info, success, warning or danger. Expressions, imports and HTML are rejected. Nothing in a file is ever executed.
        </p>
      </Section>

      <Section id="export" title="Export">
        <p>
          In the dashboard, open <span className="font-medium">Developers</span>, then <span className="font-medium">Import and export</span>. Choose the whole workspace or one product. The zip holds:
        </p>
        <Code label="Contents of an export">{TREE}</Code>
        <p className="text-fg-muted">
          Drafts are included; updates in the trash are not. Links between old and current slugs, history, members, themes and settings stay in Moult. An export holds unpublished work and member email
          addresses, so treat it accordingly.
        </p>
      </Section>

      <Section id="import" title="Import">
        <p>Upload a zip of .mdx files: an export from Moult, or files you made yourself. moult.json is optional. You see a report for every file before anything changes.</p>
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          <li>Slugs, statuses and dates are kept. A file without a status becomes a draft.</li>
          <li>When a slug exists already, you choose: skip the file, or replace the update with it. A replaced version stays in the update’s history.</li>
          <li>Files with problems are left out and listed with the reason. The rest are imported.</li>
          <li>Products and categories that do not exist are created. Collections come from moult.json.</li>
          <li>
            Images in <Mono>assets/</Mono>, linked as <Mono>/assets/name.png</Mono>, are uploaded. PNG, JPEG, GIF and WebP work.
          </li>
          <li>A scheduled update whose time has passed is imported as a draft, so nothing goes live by surprise.</li>
          <li>An import does not send webhooks.</li>
          <li>Limits: 50 MB for the zip, 200 MB unpacked, 5,000 files.</li>
        </ul>
      </Section>
    </>
  );
}
