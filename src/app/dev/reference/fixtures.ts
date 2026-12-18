/**
 * Design-reference content for the Phase 0 screens under /dev/reference.
 * Development only. Phase 1 replaces this with the dev seed in the database.
 * "Halyard" is a fictional deployment platform.
 */

export type UpdateStatus = "draft" | "in_review" | "scheduled" | "published" | "archived";

export type Block =
  | { type: "p"; text: string }
  | { type: "h2"; id: string; text: string }
  | { type: "ul"; items: string[] }
  | { type: "callout"; tone: "info" | "warning"; text: string }
  | { type: "code"; language: string; code: string };

export type ReferenceUpdate = {
  slug: string;
  title: string;
  summary: string;
  product: "Platform" | "CLI" | "API";
  category: "New" | "Improved" | "Fixed";
  version?: string;
  status: UpdateStatus;
  date: string;
  author: string;
  body: Block[];
};

export const workspace = { name: "Halyard", slug: "halyard", site: "halyard.moult.site" };

export const updates: ReferenceUpdate[] = [
  {
    slug: "deploy-approvals",
    title: "Deploy approvals for production",
    summary: "Require a second person to approve deploys to protected environments.",
    product: "Platform",
    category: "New",
    version: "3.9.0",
    status: "scheduled",
    date: "2026-12-22",
    author: "Mara Okafor",
    body: [],
  },
  {
    slug: "usage-alerts",
    title: "Usage alerts by email",
    summary: "Get an email when a project crosses a build-minute or bandwidth threshold you set.",
    product: "Platform",
    category: "New",
    status: "in_review",
    date: "2026-12-17",
    author: "Priya Natarajan",
    body: [],
  },
  {
    slug: "audit-log-export",
    title: "Audit log export",
    summary: "Download the audit log as CSV or stream it to your SIEM.",
    product: "API",
    category: "New",
    status: "draft",
    date: "2026-12-17",
    author: "Jonah Weiss",
    body: [],
  },
  {
    slug: "scheduled-deploy-windows",
    title: "Scheduled deploy windows",
    summary:
      "Define when production deploys are allowed. Anything outside the window queues and ships when it opens.",
    product: "Platform",
    category: "New",
    version: "3.8.0",
    status: "published",
    date: "2026-12-16",
    author: "Mara Okafor",
    body: [
      {
        type: "p",
        text: "Teams with change freezes or on-call rotations told us they were guarding production with Slack reminders and good intentions. Deploy windows make the rule part of the platform: set the hours when production can change, and Halyard holds everything else until the window opens.",
      },
      { type: "h2", id: "how-it-works", text: "How it works" },
      {
        type: "ul",
        items: [
          "Windows are set per environment, in the environment's own time zone.",
          "Deploys outside a window are queued, not rejected. The queue ships in order when the window opens.",
          "Owners can override a window for a single deploy. Every override is written to the audit log.",
        ],
      },
      {
        type: "callout",
        tone: "info",
        text: "Preview environments are never restricted. Windows apply only to environments marked as protected.",
      },
      { type: "h2", id: "configure", text: "Configure a window" },
      { type: "p", text: "Open Environment settings and add a window, or declare it in halyard.toml:" },
      {
        type: "code",
        language: "toml",
        code: '[environments.production.deploy_window]\ndays = ["mon", "tue", "wed", "thu"]\nstart = "09:00"\nend = "16:00"\ntimezone = "Europe/Berlin"',
      },
      {
        type: "p",
        text: "Deploy windows are available on Team and Enterprise plans. Existing projects have no window until you add one, so nothing changes for you today.",
      },
    ],
  },
  {
    slug: "realtime-log-streaming",
    title: "halyard logs now streams in real time",
    summary: "Logs arrive as they are written, with filters by level, region and request ID.",
    product: "CLI",
    category: "Improved",
    version: "1.22.0",
    status: "published",
    date: "2026-12-09",
    author: "Tomás Reyes",
    body: [
      {
        type: "p",
        text: "halyard logs used to poll every two seconds. It now holds a single streaming connection, so lines show up as soon as your function writes them, and a busy service no longer drops lines between polls.",
      },
      {
        type: "code",
        language: "bash",
        code: "halyard logs --env production --level error --region fra1",
      },
      {
        type: "ul",
        items: [
          "New --level, --region and --request flags filter on the server, not in your terminal.",
          "Press Ctrl+C once to pause the stream and scroll back, twice to exit.",
        ],
      },
    ],
  },
  {
    slug: "preview-cleanup-fix",
    title: "Preview environments clean up when a pull request closes",
    summary: "Closed pull requests left preview environments running in some monorepo setups. They are now removed within a minute.",
    product: "Platform",
    category: "Fixed",
    status: "published",
    date: "2026-12-03",
    author: "Priya Natarajan",
    body: [
      {
        type: "p",
        text: "When a pull request touched more than one app in a monorepo, closing it removed only the first preview. The others kept running until the nightly sweep. We now track every preview created for a pull request and tear all of them down when it closes or merges.",
      },
      {
        type: "callout",
        tone: "warning",
        text: "If you were billed for preview minutes caused by this bug, the credit is applied automatically to your December invoice.",
      },
    ],
  },
  {
    slug: "per-environment-secrets-api",
    title: "Per-environment secrets in the API",
    summary: "Read, write and rotate secrets for a single environment without touching the others.",
    product: "API",
    category: "New",
    version: "2.4.0",
    status: "published",
    date: "2026-11-25",
    author: "Jonah Weiss",
    body: [
      { type: "p", text: "The secrets endpoints now accept an environment parameter. Rotation is atomic: the new value is live on the next request, and the old value stays readable for five minutes so long-running jobs finish cleanly." },
    ],
  },
  {
    slug: "faster-node-cold-starts",
    title: "Faster cold starts for Node 24 functions",
    summary: "Median cold start dropped from 310ms to 140ms after moving bundle loading off the request path.",
    product: "Platform",
    category: "Improved",
    status: "published",
    date: "2026-11-18",
    author: "Tomás Reyes",
    body: [
      { type: "p", text: "Functions on the Node 24 runtime now load their bundle while the instance boots, before the first request is routed to it. No configuration change is needed." },
    ],
  },
  {
    slug: "region-failover-beta",
    title: "Region failover (beta)",
    summary: "Automatic failover to a secondary region when health checks fail.",
    product: "Platform",
    category: "New",
    status: "archived",
    date: "2026-10-02",
    author: "Mara Okafor",
    body: [],
  },
];

export const statusMeta: Record<UpdateStatus, { label: string; tone: "neutral" | "warning" | "accent" | "success" | "outline" }> = {
  draft: { label: "Draft", tone: "neutral" },
  in_review: { label: "In review", tone: "warning" },
  scheduled: { label: "Scheduled", tone: "accent" },
  published: { label: "Published", tone: "success" },
  archived: { label: "Archived", tone: "outline" },
};

export function formatDate(iso: string, style: "short" | "long" = "short") {
  return new Intl.DateTimeFormat("en-US", {
    month: style === "short" ? "short" : "long",
    day: "numeric",
    year: style === "long" ? "numeric" : undefined,
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}

export const publishedUpdates = updates.filter((update) => update.status === "published");
