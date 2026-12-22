import "server-only";
import { randomBytes } from "node:crypto";
import { env } from "@/lib/env";
import {
  deleteDomainRow,
  insertDomain,
  selectDomain,
  selectDomainById,
  selectDomainContacts,
  selectSubdirectory,
  selectWorkspaceDomains,
  updateDomainRow,
  updateSubdirectory,
  type DomainPatch,
  type DomainRow,
} from "@/server/db/queries/domains";
import { isUniqueViolation } from "@/server/db/queries/workspaces";
import { domainAdapters, DomainHostError, type DnsRecord } from "@/server/domains/adapters";
import { normalizeHostname, ownershipRecordName } from "@/server/domains/hostname";
import { sendEmail } from "@/server/email";
import { assertWithinPlan } from "@/server/billing/entitlements";
import { AppError } from "@/server/errors";
import { authorizeAction } from "./workspaces";

/*
 * Custom domains (Phase 3, D36). A domain moves through:
 *
 *   pending_ownership  TXT record at _moult-verify.<host> not seen yet. Nothing touches the host.
 *   verifying          Ownership proven, domain added to hosting, waiting for DNS and TLS.
 *   active             Serving, and canonical for the site.
 *   misconfigured      Was active, DNS no longer points at us. The subdomain serves again.
 *   failed             Setup not finished within seven days. Remove it and start again.
 *
 * checkDomain is the single state transition, used by "Check now", the polling job and the daily
 * recheck. It returns whether the public site changed so callers can invalidate caches.
 */

export const DOMAIN_SETUP_DAYS = 7;
const SETUP_MS = DOMAIN_SETUP_DAYS * 24 * 60 * 60 * 1000;

/** One custom domain per workspace: the site has one canonical address. */
const MAX_DOMAINS = 1;

export type DomainView = {
  id: string;
  hostname: string;
  status: DomainRow["status"];
  ownershipRecord: DnsRecord;
  dnsRecords: DnsRecord[];
  lastError: string | null;
  lastCheckedAt: Date | null;
  expiresAt: Date | null;
  activatedAt: Date | null;
};

function toView(row: DomainRow): DomainView {
  return {
    id: row.id,
    hostname: row.hostname,
    status: row.status,
    ownershipRecord: { type: "TXT", name: ownershipRecordName(row.hostname), value: row.verificationToken },
    dnsRecords: row.dnsRecords as DnsRecord[],
    lastError: row.lastError,
    lastCheckedAt: row.lastCheckedAt,
    expiresAt: row.expiresAt,
    activatedAt: row.activatedAt,
  };
}

export async function listDomains(userId: string, workspaceId: string) {
  await authorizeAction(userId, workspaceId, "settings.manage");
  return (await selectWorkspaceDomains(workspaceId)).map(toView);
}

export async function addDomain(userId: string, workspaceId: string, input: string) {
  await authorizeAction(userId, workspaceId, "settings.manage");
  const result = normalizeHostname(input, { sitesDomain: env.SITES_DOMAIN, appHost: new URL(env.APP_URL).host, production: env.NODE_ENV === "production" });
  if (!result.ok) throw new AppError("invalid", result.error, "hostname");

  const existing = await selectWorkspaceDomains(workspaceId);
  if (existing.some((row) => row.hostname === result.hostname)) throw new AppError("conflict", "This domain is already added.", "hostname");
  if (!existing.length) await assertWithinPlan("add_domain", workspaceId);
  if (existing.length >= MAX_DOMAINS) {
    throw new AppError("conflict", `Remove ${existing[0].hostname} before adding another domain. A site has one custom domain.`, "hostname");
  }

  try {
    const row = await insertDomain({
      workspaceId,
      actorId: userId,
      hostname: result.hostname,
      verificationToken: `moult-verify=${randomBytes(16).toString("hex")}`,
      expiresAt: new Date(Date.now() + SETUP_MS),
    });
    return toView(row);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError("conflict", "Another Moult workspace is using this domain. If it’s yours, contact support.", "hostname");
    }
    throw error;
  }
}

export type CheckOutcome = { status: DomainRow["status"]; siteChanged: boolean; workspaceId: string; hostname: string };

async function save(row: DomainRow, patch: DomainPatch, audit?: { action: string; actorId: string | null }) {
  return (await updateDomainRow(row, { lastCheckedAt: new Date(), checkAttempts: row.checkAttempts + 1, ...patch }, audit)) ?? row;
}

async function notifyMisconfigured(row: DomainRow) {
  const contacts = await selectDomainContacts(row.workspaceId);
  const page = `${env.APP_URL}/app/${contacts[0]?.workspaceSlug ?? ""}/domains`;
  await Promise.all(
    contacts.map((contact) =>
      sendEmail({
        to: contact.email,
        subject: `${row.hostname} is not reaching your changelog`,
        text: [
          `Hi ${contact.name},`,
          "",
          `${row.hostname} no longer points at Moult, so visitors to it won’t see the ${contact.workspaceName} changelog. Your Moult address keeps working in the meantime.`,
          "",
          `Check the DNS records for ${row.hostname} and compare them with the Domains page: ${page}`,
          "",
          "We check again every day and will connect the domain again as soon as the records are right.",
        ].join("\n"),
      }),
    ),
  );
}

/** Runs one check and moves the domain to its next state. Safe to call at any time, any number of times. */
export async function checkDomain(domainId: string, opts: { actorId?: string | null; now?: Date } = {}): Promise<CheckOutcome | null> {
  let row = await selectDomainById(domainId);
  if (!row) return null;
  const now = opts.now ?? new Date();
  const actorId = opts.actorId ?? null;
  const { dns, host } = domainAdapters();
  const outcome = (next: DomainRow, siteChanged: boolean): CheckOutcome => ({ status: next.status, siteChanged, workspaceId: next.workspaceId, hostname: next.hostname });
  const expired = row.expiresAt !== null && row.expiresAt.getTime() <= now.getTime();

  try {
    if (row.status === "failed") return outcome(row, false);

    if (row.status === "pending_ownership") {
      const lookup = await dns.verifyTxt(ownershipRecordName(row.hostname), row.verificationToken);
      if (lookup !== "match") {
        if (expired) {
          return outcome(await save(row, { status: "failed", lastError: "The ownership record was not found within seven days." }, { action: "domain.failed", actorId }), false);
        }
        return outcome(await save(row, { lastError: lookup === "mismatch" ? "A TXT record exists, but its value doesn’t match." : "The ownership record isn’t visible yet." }), false);
      }
      // Ownership proven: only now is the domain added to hosting.
      const hosted = await host.add(row.hostname);
      row = await save(row, { status: "verifying", ownershipVerifiedAt: now, dnsRecords: hosted.records, expiresAt: new Date(now.getTime() + SETUP_MS), checkAttempts: 0, lastError: null });
      if (hosted.verified && hosted.configured) {
        return outcome(await save(row, { status: "active", activatedAt: now, expiresAt: null, lastError: null }, { action: "domain.activated", actorId }), true);
      }
      return outcome(await save(row, { lastError: "Ownership confirmed. Waiting for the DNS records below." }), false);
    }

    const hosted = await host.check(row.hostname);
    const healthy = hosted.verified && hosted.configured;

    if (row.status === "verifying") {
      if (healthy) {
        return outcome(await save(row, { status: "active", activatedAt: now, expiresAt: null, dnsRecords: hosted.records, lastError: null }, { action: "domain.activated", actorId }), true);
      }
      if (expired) {
        await host.remove(row.hostname);
        return outcome(await save(row, { status: "failed", dnsRecords: hosted.records, lastError: "The DNS records were not in place within seven days." }, { action: "domain.failed", actorId }), false);
      }
      return outcome(await save(row, { dnsRecords: hosted.records, lastError: hosted.verified ? "Waiting for DNS to point at Moult." : "Waiting for the verification record." }), false);
    }

    if (row.status === "active") {
      if (healthy) return outcome(await save(row, { dnsRecords: hosted.records, lastError: null, checkAttempts: 0 }), false);
      const next = await save(row, { status: "misconfigured", dnsRecords: hosted.records, lastError: "DNS no longer points at Moult." }, { action: "domain.misconfigured", actorId });
      if (!row.misconfiguredNotifiedAt) {
        await notifyMisconfigured(row);
        await updateDomainRow(next, { misconfiguredNotifiedAt: now });
      }
      return outcome(next, true);
    }

    // misconfigured
    if (healthy) {
      return outcome(await save(row, { status: "active", dnsRecords: hosted.records, lastError: null, misconfiguredNotifiedAt: null, checkAttempts: 0 }, { action: "domain.activated", actorId }), true);
    }
    return outcome(await save(row, { dnsRecords: hosted.records, lastError: "DNS no longer points at Moult." }), false);
  } catch (error) {
    if (error instanceof DomainHostError) return outcome(await save(row, { lastError: error.message }), false);
    throw error;
  }
}

/** "Check now" on the Domains page. */
export async function checkDomainNow(userId: string, workspaceId: string, domainId: string) {
  await authorizeAction(userId, workspaceId, "settings.manage");
  const row = await selectDomain(workspaceId, domainId);
  if (!row) throw new AppError("not_found", "Domain not found.");
  return checkDomain(row.id, { actorId: userId });
}

export async function removeDomain(userId: string, workspaceId: string, domainId: string) {
  await authorizeAction(userId, workspaceId, "settings.manage");
  const row = await selectDomain(workspaceId, domainId);
  if (!row) throw new AppError("not_found", "Domain not found.");
  // Only domains that proved ownership were ever added to hosting.
  if (row.ownershipVerifiedAt) {
    try {
      await domainAdapters().host.remove(row.hostname);
    } catch (error) {
      if (error instanceof DomainHostError) throw new AppError("conflict", `Couldn’t remove the domain from hosting: ${error.message}`);
      throw error;
    }
  }
  await deleteDomainRow(row, userId);
  return { hostname: row.hostname, wasActive: row.status === "active" };
}

/** Delay before the polling job's next check: quick at first, then hourly. */
export function pollDelay(attempt: number) {
  const steps = ["1m", "2m", "5m", "10m", "30m"] as const;
  return steps[attempt] ?? "1h";
}

/* ------------------------------------------------------- Subdirectory hosting */

const BASE_PATH = /^(\/[a-z0-9][a-z0-9-]*){1,3}$/;

export type Subdirectory = { basePath: string; canonicalOrigin: string };

export async function getSubdirectory(userId: string, workspaceId: string): Promise<Subdirectory | null> {
  await authorizeAction(userId, workspaceId, "settings.manage");
  const row = await selectSubdirectory(workspaceId);
  return row?.basePath && row.canonicalOrigin ? { basePath: row.basePath, canonicalOrigin: row.canonicalOrigin } : null;
}

/**
 * Serves the site under a path on the customer's own site, for example https://acme.com/changelog
 * (D35). The customer's server proxies that path and /_moult to the Moult subdomain. Pass null to
 * turn it off.
 */
export async function setSubdirectory(userId: string, workspaceId: string, input: { origin: string; basePath: string } | null) {
  await authorizeAction(userId, workspaceId, "settings.manage");
  const value = input ? parseSubdirectory(input) : null;
  await updateSubdirectory(workspaceId, userId, value);
  // Every host the site answers on now routes differently.
  const tenantKeys = [(await selectSubdirectory(workspaceId))?.slug ?? "", ...(await selectWorkspaceDomains(workspaceId)).map((row) => row.hostname)].filter(Boolean);
  return { value, tenantKeys };
}

function parseSubdirectory(input: { origin: string; basePath: string }): Subdirectory {
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(input.origin.trim()) ? input.origin.trim() : `https://${input.origin.trim()}`);
  } catch {
    throw new AppError("invalid", "Enter your site’s address, for example https://example.com.", "origin");
  }
  const production = env.NODE_ENV === "production";
  if (url.protocol !== "https:" && (production || url.protocol !== "http:")) {
    throw new AppError("invalid", "Your site must use https.", "origin");
  }
  const host = normalizeHostname(url.hostname, { sitesDomain: env.SITES_DOMAIN, appHost: new URL(env.APP_URL).host, production });
  // localhost itself is fine in development: that's where a local reverse proxy runs.
  const localDev = !production && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (!host.ok && !localDev) throw new AppError("invalid", host.error, "origin");
  if (url.username || url.password || (url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) {
    throw new AppError("invalid", "Enter only the site’s address. Put the path in the field below.", "origin");
  }

  const basePath = `/${input.basePath.trim().toLowerCase().replace(/^\/+|\/+$/g, "")}`;
  if (!BASE_PATH.test(basePath)) {
    throw new AppError("invalid", "Use a path like /changelog: lowercase letters, numbers and hyphens, up to three levels.", "basePath");
  }
  if (basePath === "/_moult" || basePath.startsWith("/_moult/") || basePath.startsWith("/_next")) {
    throw new AppError("invalid", "This path is used for Moult’s own files. Choose another.", "basePath");
  }

  return { canonicalOrigin: url.origin, basePath };
}
