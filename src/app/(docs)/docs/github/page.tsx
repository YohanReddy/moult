import type { Metadata } from "next";
import { DocsHeader, DocsTable, Mono, Section } from "@/components/docs/parts";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: "GitHub",
  description: "Turn GitHub releases and merged pull requests into draft updates, ready to edit and publish.",
};

export default function GithubDocs() {
  return (
    <>
      <DocsHeader title="GitHub">Connect a repository, and each release or merged pull request becomes a draft in Moult. You edit it and decide when it goes out. Nothing is ever published for you.</DocsHeader>

      <Section id="connect" title="Connect a repository">
        <ol className="flex list-decimal flex-col gap-2 pl-5">
          <li>
            In the dashboard, open <span className="font-medium">Developers</span>, then <span className="font-medium">GitHub</span>, and choose Connect GitHub.
          </li>
          <li>Install the app on your account or organization. Give it all repositories, or only the ones you want.</li>
          <li>GitHub asks you to sign in. That tells Moult which repositories you can see; you can only follow those.</li>
          <li>Add a repository, choose the product its drafts belong to, and pick releases, merged pull requests or both.</li>
        </ol>
        <p className="text-fg-muted">After giving the app access to more repositories on GitHub, press Refresh list. A GitHub account can be connected to one Moult workspace at a time.</p>
      </Section>

      <Section id="drafts" title="What becomes a draft">
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          <li>A published release. Pre-releases and draft releases are left out. The tag becomes the version, and the release notes become the text.</li>
          <li>A pull request merged into the default branch. Prefixes like “feat(api):” and the trailing number are removed from the title.</li>
          <li>Each release or pull request makes one draft, even if it is edited later or you delete the draft.</li>
          <li>Text is converted to what Moult supports. HTML and template comments are removed.</li>
          <li>The editor shows where a draft came from, with a link to GitHub.</li>
        </ul>
      </Section>

      <Section id="app" title="Running your own Moult">
        <p>The integration needs a GitHub App. Create one with these settings:</p>
        <DocsTable
          caption="GitHub App settings"
          head={["Setting", "Value"]}
          rows={[
            ["Callback URL", <Mono key="v">{`${env.APP_URL}/api/github/callback`}</Mono>],
            ["Setup URL", <Mono key="v">{`${env.APP_URL}/api/github/setup`}</Mono>],
            ["Request user authorization during installation", "Off"],
            ["Webhook URL", <Mono key="v">{`${env.APP_URL}/api/github/webhook`}</Mono>],
            ["Webhook secret", "A long random string"],
            ["Repository permissions", "Contents: read, Pull requests: read, Metadata: read"],
            ["Events", "Release, Pull request"],
          ]}
        />
        <p className="text-fg-muted">
          Then set <Mono>GITHUB_APP_SLUG</Mono>, <Mono>GITHUB_APP_CLIENT_ID</Mono>, <Mono>GITHUB_APP_CLIENT_SECRET</Mono> and <Mono>GITHUB_APP_WEBHOOK_SECRET</Mono>. Moult does not need the app’s private
          key.
        </p>
      </Section>
    </>
  );
}
