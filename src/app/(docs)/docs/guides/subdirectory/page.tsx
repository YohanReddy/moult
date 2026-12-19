import type { Metadata } from "next";
import type { ReactNode } from "react";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: "Host your changelog in a subdirectory",
  description: "Serve your Moult changelog under a path on your own site, like example.com/changelog, with Next.js, Vercel, Cloudflare Workers or nginx.",
};

const SUBDOMAIN = `acme.${env.SITES_DOMAIN.split(":")[0]}`;

function Code({ children, label }: { children: string; label: string }) {
  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="text-xs font-medium text-fg-muted">{label}</figcaption>
      <pre className="overflow-x-auto rounded-md border bg-subtle p-3 font-mono text-xs leading-5" tabIndex={0}>
        <code>{children}</code>
      </pre>
    </figure>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      {children}
    </section>
  );
}

export default function SubdirectoryGuide() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-10 px-4 py-10 text-sm leading-6 sm:px-6 lg:py-16">
      <header className="flex flex-col gap-2">
        <p className="text-xs font-medium text-fg-muted">Moult guides</p>
        <h1 className="text-2xl font-semibold tracking-tight text-balance">Host your changelog in a subdirectory</h1>
        <p className="text-base text-fg-muted text-pretty">
          Serve the changelog at a path on your own site, like <span className="font-mono">example.com/changelog</span>, so it shares your domain’s search ranking and looks like part of
          your site. Your server forwards requests for that path to Moult.
        </p>
      </header>

      <Section id="how" title="How it works">
        <ol className="flex list-decimal flex-col gap-2 pl-5">
          <li>
            Your server forwards two paths to your Moult address (in these examples <span className="font-mono">https://{SUBDOMAIN}</span>): the changelog path, for example{" "}
            <span className="font-mono">/changelog</span> and everything under it, and <span className="font-mono">/_moult/</span>, which holds the changelog’s scripts, styles and
            fonts.
          </li>
          <li>The path is kept as it is, and the Host header is your Moult address. Most proxies do this when you point them at a full URL.</li>
          <li>
            In Moult, open <span className="font-medium">Domains</span>, enter your site’s address and the path under <span className="font-medium">Subdirectory</span>, and turn it on.
            Do this after forwarding works: from then on every link, feed, sitemap entry and social card points at your site, and your Moult address redirects there.
          </li>
        </ol>
        <p className="text-fg-muted">
          Only those two paths are needed. Moult sets its own cache headers, so no caching rules are required on your side, and redirects from Moult (for example after a slug changes) point
          at your site and pass through unchanged.
        </p>
      </Section>

      <Section id="nextjs" title="Next.js">
        <p>Add rewrites to the site that serves your domain. Rewrites to another host are proxied with that host’s Host header.</p>
        <Code label="next.config.ts">{`import type { NextConfig } from "next";

const changelog = "https://${SUBDOMAIN}";

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      { source: "/changelog", destination: \`\${changelog}/changelog\` },
      { source: "/changelog/:path*", destination: \`\${changelog}/changelog/:path*\` },
      { source: "/_moult/:path*", destination: \`\${changelog}/_moult/:path*\` },
    ];
  },
};

export default nextConfig;`}</Code>
      </Section>

      <Section id="vercel" title="Vercel (any framework)">
        <p>Rewrites in your project configuration work the same way for sites on Vercel that don’t use Next.js.</p>
        <Code label="vercel.json">{`{
  "rewrites": [
    { "source": "/changelog", "destination": "https://${SUBDOMAIN}/changelog" },
    { "source": "/changelog/:path*", "destination": "https://${SUBDOMAIN}/changelog/:path*" },
    { "source": "/_moult/:path*", "destination": "https://${SUBDOMAIN}/_moult/:path*" }
  ]
}`}</Code>
      </Section>

      <Section id="cloudflare" title="Cloudflare Worker">
        <p>Add a route for your domain to this Worker. Everything else goes to your site unchanged.</p>
        <Code label="worker.js">{`const CHANGELOG = "https://${SUBDOMAIN}";
const BASE_PATH = "/changelog";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const isChangelog =
      url.pathname === BASE_PATH ||
      url.pathname.startsWith(BASE_PATH + "/") ||
      url.pathname.startsWith("/_moult/");
    if (!isChangelog) return fetch(request);

    // Same path and query, sent to Moult. Redirects go back to the browser.
    const upstream = new URL(url.pathname + url.search, CHANGELOG);
    return fetch(new Request(upstream, request), { redirect: "manual" });
  },
};`}</Code>
      </Section>

      <Section id="nginx" title="nginx">
        <p>
          <span className="font-mono">proxy_pass</span> without a path keeps the original path. <span className="font-mono">proxy_ssl_server_name</span> is required for Moult’s
          certificate.
        </p>
        <Code label="nginx.conf (inside your server block)">{`location = /changelog { proxy_pass https://${SUBDOMAIN}; include moult_proxy.conf; }
location /changelog/  { proxy_pass https://${SUBDOMAIN}; include moult_proxy.conf; }
location /_moult/     { proxy_pass https://${SUBDOMAIN}; include moult_proxy.conf; }`}</Code>
        <Code label="moult_proxy.conf">{`proxy_set_header Host ${SUBDOMAIN};
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_ssl_server_name on;
proxy_redirect off;`}</Code>
      </Section>

      <Section id="check" title="Check it works">
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          <li>
            <span className="font-mono">/changelog</span> on your site shows the changelog with its styles and fonts. If it looks unstyled, <span className="font-mono">/_moult/</span> isn’t
            forwarded.
          </li>
          <li>Opening an update and searching both work. View the page source: the canonical link points at your site.</li>
          <li>
            Your Moult address redirects to <span className="font-mono">your-site/changelog</span>.
          </li>
        </ul>
        <p className="text-fg-muted">To stop, turn subdirectory hosting off in Moult first, then remove the forwarding rules.</p>
      </Section>
    </main>
  );
}
