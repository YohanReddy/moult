/**
 * Custom domain hostname rules. Pure, so the proxy, the service and tests share them.
 * Input is what a person types: a scheme, path, port, trailing dot or capitals are tolerated
 * and stripped. Internationalized names become their punycode form.
 */

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const TLD = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** Hosts Moult owns or that belong to the hosting provider. Neither they nor their subdomains can be claimed. */
const BLOCKED_SUFFIXES = ["moult.site", "moult.app", "moult.com", "vercel.app", "vercel.com", "now.sh"];

export type HostnameRules = { sitesDomain: string; appHost: string; production: boolean };
export type HostnameResult = { ok: true; hostname: string } | { ok: false; error: string };

const within = (hostname: string, suffix: string) => hostname === suffix || hostname.endsWith(`.${suffix}`);

export function normalizeHostname(input: string, rules: HostnameRules): HostnameResult {
  const raw = input.trim().toLowerCase();
  if (!raw) return { ok: false, error: "Enter a domain, for example updates.example.com." };
  if (raw.includes("@")) return { ok: false, error: "Enter a domain, not an email address." };

  let hostname: string;
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//.test(raw) ? raw : `http://${raw}`;
    hostname = new URL(withScheme).hostname;
  } catch {
    return { ok: false, error: "That doesn’t look like a domain." };
  }
  hostname = hostname.replace(/\.$/, "");

  if (hostname.startsWith("[") || IPV4.test(hostname)) return { ok: false, error: "Use a domain name, not an IP address." };
  if (hostname.length > 253) return { ok: false, error: "That domain is too long." };

  const labels = hostname.split(".");
  if (labels.length < 2) return { ok: false, error: "Use a full domain, for example updates.example.com." };
  if (labels[0] === "*") return { ok: false, error: "Wildcard domains are not supported. Enter one domain." };
  if (!labels.every((label) => LABEL.test(label))) return { ok: false, error: "That doesn’t look like a domain." };

  const tld = labels[labels.length - 1];
  const sitesHost = rules.sitesDomain.split(":")[0].toLowerCase();
  const appHost = rules.appHost.split(":")[0].toLowerCase();

  // Development: custom domains are *.localhost names served by the local driver. One label
  // under localhost is a workspace subdomain, so a custom domain needs at least two.
  if (tld === "localhost") {
    if (rules.production) return { ok: false, error: "That domain can’t be used." };
    if (labels.length < 3) return { ok: false, error: "In development, use a name like updates.acme.localhost." };
    return { ok: true, hostname };
  }

  if (!TLD.test(tld)) return { ok: false, error: "That domain doesn’t end in a valid top-level domain." };
  if (within(hostname, sitesHost) || within(hostname, appHost) || BLOCKED_SUFFIXES.some((suffix) => within(hostname, suffix))) {
    return { ok: false, error: "That domain belongs to Moult or its hosting. Use a domain you own." };
  }
  return { ok: true, hostname };
}

/** Where the ownership TXT record goes. */
export const ownershipRecordName = (hostname: string) => `_moult-verify.${hostname}`;
