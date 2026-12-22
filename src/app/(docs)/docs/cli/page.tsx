import type { Metadata } from "next";
import Link from "next/link";
import { Code, DocsHeader, DocsTable, Mono, Section } from "@/components/docs/parts";

export const metadata: Metadata = {
  title: "CLI and CI",
  description: "Keep updates as files in your repository: check them in pull requests, preview them locally and publish them from CI.",
};

const ACTIONS = `name: Changelog
on:
  pull_request:
    paths: ["changelog/**"]
  push:
    branches: [main]
    paths: ["changelog/**"]

permissions:
  contents: read

# Two releases in a row publish one after the other.
concurrency:
  group: changelog-\${{ github.ref }}

jobs:
  changelog:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npx --yes @moult/cli validate changelog
      - if: github.event_name == 'push'
        run: npx --yes @moult/cli publish changelog
        env:
          MOULT_API_KEY: \${{ secrets.MOULT_API_KEY }}`;

const GENERIC = `# In every build
npx --yes @moult/cli validate changelog

# Only on your release branch, with MOULT_API_KEY set as a secret
npx --yes @moult/cli publish changelog`;

const link = "text-accent-text underline underline-offset-2";

export default function CliDocs() {
  return (
    <>
      <DocsHeader title="CLI and CI">Keep updates as files next to your code. Check them in pull requests, preview them on your machine, and publish them when a release goes out.</DocsHeader>

      <Section id="start" title="Getting started">
        <p>The CLI needs Node.js 22 or later. Write an update as an .mdx file:</p>
        <Code label="changelog/dark-mode.mdx">{`---\ntitle: Dark mode\nsummary: Easier on the eyes at night.\ncategory: features\ntags: [design]\nversion: 2.4.0\n---\n\nTurn it on in **Settings**.`}</Code>
        <p>Then check it, look at it, and publish it. Only the last step needs an API key.</p>
        <Code label="Validate">npx @moult/cli validate changelog</Code>
        <Code label="Preview">npx @moult/cli preview changelog</Code>
        <Code label="Publish">npx @moult/cli publish changelog</Code>
        <p className="text-fg-muted">
          Create the key in the dashboard under Developers, with the scopes <Mono>updates:read</Mono>, <Mono>updates:write</Mono> and <Mono>updates:publish</Mono>, and set it as{" "}
          <Mono>MOULT_API_KEY</Mono>. The file format is described in{" "}
          <Link className={link} href="/docs/files">
            Files, import and export
          </Link>
          .
        </p>
      </Section>

      <Section id="commands" title="Commands">
        <DocsTable
          caption="Commands"
          head={["Command", "What it does"]}
          rows={[
            [<Mono key="c">validate &lt;path&gt;</Mono>, "Checks every file with the rules Moult uses and lists each problem with its line. Exits with 1 if there are any."],
            [<Mono key="c">preview &lt;path&gt;</Mono>, "Shows the files on localhost with the default theme. Your workspace’s colors, logo and web fonts are not applied. --port picks the port."],
            [<Mono key="c">publish &lt;path&gt;</Mono>, "Creates, edits and publishes updates to match the files. --dry-run says what would happen; --draft saves without publishing."],
            [<Mono key="c">updates list</Mono>, "Lists updates. --status filters, --json prints the API objects."],
            [<Mono key="c">updates publish &lt;slug&gt;</Mono>, "Publishes one update."],
            [<Mono key="c">updates unpublish &lt;slug&gt;</Mono>, "Takes one update off the site and makes it a draft."],
          ]}
        />
        <p className="text-fg-muted">Exit codes: 0 when all went well, 1 when something failed, 2 when the command was not understood.</p>
      </Section>

      <Section id="publishing" title="How publishing works">
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          <li>Files are matched to updates by slug: the slug in the file, or else the file name. A new slug makes a new update.</li>
          <li>All files are checked first. If one has a problem, nothing is sent.</li>
          <li>Only differences are sent, so running it again changes nothing. That makes it safe to run on every push.</li>
          <li>
            A file without a status, or with <Mono>published</Mono>, is published. <Mono>scheduled</Mono> is scheduled for its <Mono>scheduledFor</Mono> time. Any other status is only saved.
          </li>
          <li>It never takes anything down. Deleting a file, or changing its status to draft, leaves the live update as it is. Updates archived in Moult are left alone.</li>
          <li>The file wins: edits made in the dashboard to an update that also lives in a file are replaced the next time you publish. Leaving out summary, category, tags, version or release date clears it.</li>
          <li>
            <Mono>product</Mono> and <Mono>category</Mono> must exist. The author is set when the update is created. The publishing date is the moment it is published; to bring in old updates with their dates, use import.
          </li>
          <li>Images need full https addresses. To upload images with updates, import a zip in the dashboard.</li>
        </ul>
      </Section>

      <Section id="github-actions" title="GitHub Actions">
        <p>
          Checks files in pull requests, and publishes when they reach main. Add your key as a repository secret named <Mono>MOULT_API_KEY</Mono>.
        </p>
        <Code label=".github/workflows/changelog.yml">{ACTIONS}</Code>
      </Section>

      <Section id="other-ci" title="Any other CI">
        <p>The CLI reads only its arguments and environment, prints plain text and reports through its exit code, so it runs anywhere Node.js does.</p>
        <Code label="CI steps">{GENERIC}</Code>
      </Section>
    </>
  );
}
