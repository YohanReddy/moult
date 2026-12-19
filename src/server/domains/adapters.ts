import "server-only";
import { resolveTxt } from "node:dns/promises";
import { env } from "@/lib/env";

/**
 * The two outside systems a custom domain depends on, behind small interfaces so the domain
 * flow can be tested without DNS or Vercel (tests install stubs with setDomainAdaptersForTests).
 */

export type DnsRecord = { type: "A" | "CNAME" | "TXT"; name: string; value: string };

export type TxtLookup = "match" | "mismatch" | "missing";

export interface DnsResolver {
  /** Whether a TXT record at `name` holds `expected`, holds something else, or is absent. */
  verifyTxt(name: string, expected: string): Promise<TxtLookup>;
}

export type HostedDomain = {
  /** The hosting provider accepts the domain for this project. */
  verified: boolean;
  /** DNS points at the provider and a certificate can be issued. */
  configured: boolean;
  /** Records the customer must have in place, provider verification included. */
  records: DnsRecord[];
};

export interface DomainHost {
  add(hostname: string): Promise<HostedDomain>;
  check(hostname: string): Promise<HostedDomain>;
  remove(hostname: string): Promise<void>;
}

/** An answer from the provider that the customer can act on, shown on the Domains page. */
export class DomainHostError extends Error {}

const systemDns: DnsResolver = {
  async verifyTxt(name, expected) {
    let values: string[];
    try {
      values = (await resolveTxt(name)).map((chunks) => chunks.join(""));
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "ENOTFOUND" || code === "ENODATA" || code === "ESERVFAIL" || code === "ETIMEOUT") return "missing";
      throw error;
    }
    if (values.includes(expected)) return "match";
    return values.length ? "mismatch" : "missing";
  },
};

/** Development: *.localhost names belong to this machine, so their ownership needs no record. */
const localDns: DnsResolver = {
  async verifyTxt(name, expected) {
    return name.endsWith(".localhost") ? "match" : systemDns.verifyTxt(name, expected);
  },
};

const localHost: DomainHost = {
  async add(hostname) {
    return this.check(hostname);
  },
  async check(hostname) {
    const local = hostname.endsWith(".localhost");
    if (!local) throw new DomainHostError("Local development can only serve *.localhost domains.");
    return { verified: true, configured: true, records: [] };
  },
  async remove() {},
};

/* ----------------------------------------------------------------- Vercel */

type VercelProjectDomain = {
  name: string;
  apexName: string;
  verified: boolean;
  verification?: { type: string; domain: string; value: string; reason: string }[];
};
type VercelDomainConfig = {
  misconfigured: boolean;
  recommendedIPv4?: { rank: number; value: string[] }[];
  recommendedCNAME?: { rank: number; value: string }[];
};

async function vercel<T>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const url = new URL(`https://api.vercel.com${path}`);
  if (env.VERCEL_TEAM_ID) url.searchParams.set("teamId", env.VERCEL_TEAM_ID);
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${env.VERCEL_API_TOKEN}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  const data = (text ? JSON.parse(text) : {}) as T;
  return { status: response.status, data };
}

const errorMessage = (data: unknown) => (data as { error?: { message?: string } })?.error?.message ?? "The hosting provider refused the request.";

function bestRecord(config: VercelDomainConfig, domain: VercelProjectDomain): DnsRecord {
  const apex = domain.name === domain.apexName;
  if (apex) {
    const ipv4 = [...(config.recommendedIPv4 ?? [])].sort((a, b) => a.rank - b.rank)[0]?.value[0];
    return { type: "A", name: "@", value: ipv4 ?? "76.76.21.21" };
  }
  const cname = [...(config.recommendedCNAME ?? [])].sort((a, b) => a.rank - b.rank)[0]?.value;
  return { type: "CNAME", name: domain.name.slice(0, -domain.apexName.length - 1), value: (cname ?? "cname.vercel-dns.com.").replace(/\.$/, "") };
}

async function describe(domain: VercelProjectDomain): Promise<HostedDomain> {
  const project = encodeURIComponent(env.VERCEL_PROJECT_ID ?? "");
  let current = domain;
  if (!current.verified) {
    // Ask Vercel to re-check its own challenge. A 400 means the record is not in place yet.
    const verified = await vercel<VercelProjectDomain>("POST", `/v9/projects/${project}/domains/${encodeURIComponent(domain.name)}/verify`);
    if (verified.status === 200) current = verified.data;
  }
  const config = await vercel<VercelDomainConfig>("GET", `/v6/domains/${encodeURIComponent(domain.name)}/config?projectIdOrName=${project}`);
  if (config.status !== 200) throw new DomainHostError(errorMessage(config.data));
  const records: DnsRecord[] = [bestRecord(config.data, current)];
  for (const challenge of current.verified ? [] : (current.verification ?? [])) {
    if (challenge.type === "TXT") records.push({ type: "TXT", name: challenge.domain, value: challenge.value });
  }
  return { verified: current.verified, configured: !config.data.misconfigured, records };
}

const vercelHost: DomainHost = {
  async add(hostname) {
    const project = encodeURIComponent(env.VERCEL_PROJECT_ID ?? "");
    const added = await vercel<VercelProjectDomain>("POST", `/v10/projects/${project}/domains`, { name: hostname });
    if (added.status === 200) return describe(added.data);
    // Already on this project (a retry after a partial failure): read it instead.
    if (added.status === 409) {
      const existing = await vercel<VercelProjectDomain>("GET", `/v9/projects/${project}/domains/${encodeURIComponent(hostname)}`);
      if (existing.status === 200) return describe(existing.data);
    }
    throw new DomainHostError(errorMessage(added.data));
  },
  async check(hostname) {
    const project = encodeURIComponent(env.VERCEL_PROJECT_ID ?? "");
    const existing = await vercel<VercelProjectDomain>("GET", `/v9/projects/${project}/domains/${encodeURIComponent(hostname)}`);
    if (existing.status === 404) return this.add(hostname);
    if (existing.status !== 200) throw new DomainHostError(errorMessage(existing.data));
    return describe(existing.data);
  },
  async remove(hostname) {
    const project = encodeURIComponent(env.VERCEL_PROJECT_ID ?? "");
    const removed = await vercel("DELETE", `/v9/projects/${project}/domains/${encodeURIComponent(hostname)}`);
    if (removed.status !== 200 && removed.status !== 404) throw new DomainHostError(errorMessage(removed.data));
  },
};

let overrides: { dns: DnsResolver; host: DomainHost } | null = null;

export function domainAdapters(): { dns: DnsResolver; host: DomainHost } {
  if (overrides) return overrides;
  return env.DOMAINS_DRIVER === "vercel" ? { dns: systemDns, host: vercelHost } : { dns: localDns, host: localHost };
}

/** Tests only: replace DNS and the hosting provider with stubs. Pass null to restore. */
export function setDomainAdaptersForTests(adapters: { dns: DnsResolver; host: DomainHost } | null) {
  if (env.NODE_ENV !== "test") throw new Error("Domain adapters can only be replaced in tests.");
  overrides = adapters;
}
