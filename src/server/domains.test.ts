import { readdir, readFile } from "node:fs/promises";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createWorkspaceFor, resetDatabase } from "@/test/db";
import { db } from "./db/client";
import { selectTenant } from "./db/queries/site";
import { auditLogs, domains, workspaceMembers } from "./db/schema";
import { withWorkspace } from "./db/tenant";
import { setDomainAdaptersForTests, type DnsResolver, type DomainHost, type HostedDomain } from "./domains/adapters";
import { OUTBOX_DIR } from "./email";
import { AppError } from "./errors";
import { addDomain, checkDomain, checkDomainNow, listDomains, removeDomain } from "./services/domains";
import { routeSiteRequest } from "./services/site-routing";

type User = Awaited<ReturnType<typeof createUser>>;
type Workspace = Awaited<ReturnType<typeof createWorkspaceFor>>;

/* A fake world: TXT records we control and a hosting provider that records its calls. */
const txt = new Map<string, string[]>();
const hosting = new Map<string, HostedDomain>();
const calls: string[] = [];
const dns: DnsResolver = {
  async verifyTxt(name, expected) {
    const values = txt.get(name) ?? [];
    return values.includes(expected) ? "match" : values.length ? "mismatch" : "missing";
  },
};
const RECORDS = [{ type: "CNAME" as const, name: "updates", value: "cname.vercel-dns.com" }];
const host: DomainHost = {
  async add(hostname) {
    calls.push(`add ${hostname}`);
    if (!hosting.has(hostname)) hosting.set(hostname, { verified: true, configured: false, records: RECORDS });
    return hosting.get(hostname)!;
  },
  async check(hostname) {
    calls.push(`check ${hostname}`);
    return hosting.get(hostname) ?? { verified: false, configured: false, records: RECORDS };
  },
  async remove(hostname) {
    calls.push(`remove ${hostname}`);
    hosting.delete(hostname);
  },
};

let owner: User;
let editor: User;
let other: User;
let ws: Workspace;
let otherWs: Workspace;

async function expectCode(promise: Promise<unknown>, code: AppError["code"]) {
  await expect(promise).rejects.toSatisfy((error: unknown) => error instanceof AppError && error.code === code);
}

const day = 24 * 60 * 60 * 1000;
const proveOwnership = (hostname: string, token: string) => txt.set(`_moult-verify.${hostname}`, ["unrelated", token]);

beforeAll(async () => {
  await resetDatabase();
  setDomainAdaptersForTests({ dns, host });
  owner = await createUser("Dana Owner");
  editor = await createUser("Eli Editor");
  other = await createUser("Olga Other");
  ws = await createWorkspaceFor(owner.id, "Acme");
  otherWs = await createWorkspaceFor(other.id, "Rival");
  await db.insert(workspaceMembers).values({ workspaceId: ws.id, userId: editor.id, role: "editor" });
});

afterAll(() => setDomainAdaptersForTests(null));

beforeEach(async () => {
  txt.clear();
  hosting.clear();
  calls.length = 0;
  await db.delete(domains);
});

describe("adding a domain", () => {
  it("normalizes the hostname and starts at ownership proof without touching hosting", async () => {
    const domain = await addDomain(owner.id, ws.id, "https://Updates.Acme.com/");
    expect(domain.hostname).toBe("updates.acme.com");
    expect(domain.status).toBe("pending_ownership");
    expect(domain.ownershipRecord).toMatchObject({ type: "TXT", name: "_moult-verify.updates.acme.com" });
    expect(domain.ownershipRecord.value).toMatch(/^moult-verify=[0-9a-f]{32}$/);
    expect(calls).toEqual([]);
  });

  it("refuses editors, invalid names, a second domain, and another workspace's live claim", async () => {
    await expectCode(addDomain(editor.id, ws.id, "updates.acme.com"), "forbidden");
    await expectCode(addDomain(owner.id, ws.id, "10.0.0.1"), "invalid");
    await expectCode(addDomain(owner.id, ws.id, "acme.moult.site"), "invalid");
    await addDomain(owner.id, ws.id, "updates.acme.com");
    await expectCode(addDomain(owner.id, ws.id, "news.acme.com"), "conflict");
    await expectCode(addDomain(other.id, otherWs.id, "updates.acme.com"), "conflict");
  });

  it("lets a stale, unproven claim give way to someone else", async () => {
    const squat = await addDomain(other.id, otherWs.id, "updates.acme.com");
    await db.update(domains).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(domains.id, squat.id));
    const mine = await addDomain(owner.id, ws.id, "updates.acme.com");
    expect(mine.status).toBe("pending_ownership");
    expect(await listDomains(other.id, otherWs.id)).toEqual([]);
  });
});

describe("the setup flow", () => {
  it("goes from ownership to verifying to active, then becomes the canonical address", async () => {
    const domain = await addDomain(owner.id, ws.id, "updates.acme.com");

    let outcome = await checkDomain(domain.id);
    expect(outcome?.status).toBe("pending_ownership");
    expect(calls).toEqual([]);

    proveOwnership(domain.hostname, domain.ownershipRecord.value);
    outcome = await checkDomain(domain.id);
    expect(outcome).toMatchObject({ status: "verifying", siteChanged: false });
    expect(calls).toEqual(["add updates.acme.com"]);
    const [verifying] = await listDomains(owner.id, ws.id);
    expect(verifying.dnsRecords).toEqual(RECORDS);

    hosting.set(domain.hostname, { verified: true, configured: true, records: RECORDS });
    outcome = await checkDomainNow(owner.id, ws.id, domain.id);
    expect(outcome).toMatchObject({ status: "active", siteChanged: true });

    const tenant = await selectTenant(domain.hostname);
    expect(tenant?.id).toBe(ws.id);
    const bySlug = await selectTenant(ws.slug);
    expect(bySlug?.customDomain).toBe("updates.acme.com");

    const actions = await withWorkspace({ workspaceId: ws.id }, (tx) =>
      tx.select({ action: auditLogs.action }).from(auditLogs).where(and(eq(auditLogs.workspaceId, ws.id), eq(auditLogs.targetId, domain.id))),
    );
    expect(actions.map((row) => row.action).sort()).toEqual(["domain.activated", "domain.added"]);
  });

  it("does not serve a domain until it is active", async () => {
    const domain = await addDomain(owner.id, ws.id, "updates.acme.com");
    expect(await selectTenant(domain.hostname)).toBeNull();
    proveOwnership(domain.hostname, domain.ownershipRecord.value);
    await checkDomain(domain.id);
    expect(await selectTenant(domain.hostname)).toBeNull();
  });

  it("fails an unproven claim after seven days, and a stuck setup too, removing it from hosting", async () => {
    const domain = await addDomain(owner.id, ws.id, "updates.acme.com");
    const later = new Date(Date.now() + 8 * day);
    expect((await checkDomain(domain.id, { now: later }))?.status).toBe("failed");
    expect(calls).toEqual([]);

    await db.delete(domains);
    const second = await addDomain(owner.id, ws.id, "updates.acme.com");
    proveOwnership(second.hostname, second.ownershipRecord.value);
    await checkDomain(second.id);
    expect((await checkDomain(second.id, { now: new Date(Date.now() + 8 * day) }))?.status).toBe("failed");
    expect(calls).toContain("remove updates.acme.com");
  });

  it("marks an active domain misconfigured, emails owners and admins once, and recovers", async () => {
    const domain = await addDomain(owner.id, ws.id, "updates.acme.com");
    proveOwnership(domain.hostname, domain.ownershipRecord.value);
    hosting.set(domain.hostname, { verified: true, configured: true, records: RECORDS });
    await checkDomain(domain.id);

    const before = new Set(await readdir(OUTBOX_DIR).catch(() => []));
    hosting.set(domain.hostname, { verified: true, configured: false, records: RECORDS });
    expect(await checkDomain(domain.id)).toMatchObject({ status: "misconfigured", siteChanged: true });
    expect(await checkDomain(domain.id)).toMatchObject({ status: "misconfigured", siteChanged: false });
    const sent = (await readdir(OUTBOX_DIR)).filter((file) => !before.has(file));
    const recipients = await Promise.all(sent.map(async (file) => (JSON.parse(await readFile(`${OUTBOX_DIR}/${file}`, "utf8")) as { to: string }).to));
    expect(recipients).toEqual([owner.email]);

    // The subdomain serves again while the domain is broken.
    expect(await selectTenant(domain.hostname)).toBeNull();
    expect((await selectTenant(ws.slug))?.customDomain).toBeNull();

    hosting.set(domain.hostname, { verified: true, configured: true, records: RECORDS });
    expect(await checkDomain(domain.id)).toMatchObject({ status: "active", siteChanged: true });
  });
});

describe("removing a domain", () => {
  it("removes it from hosting only if it was ever added there", async () => {
    const pending = await addDomain(owner.id, ws.id, "updates.acme.com");
    await removeDomain(owner.id, ws.id, pending.id);
    expect(calls).toEqual([]);

    const domain = await addDomain(owner.id, ws.id, "updates.acme.com");
    proveOwnership(domain.hostname, domain.ownershipRecord.value);
    await checkDomain(domain.id);
    expect(await removeDomain(owner.id, ws.id, domain.id)).toEqual({ hostname: "updates.acme.com", wasActive: false });
    expect(calls).toContain("remove updates.acme.com");
    expect(await listDomains(owner.id, ws.id)).toEqual([]);
  });

  it("cannot touch another workspace's domain", async () => {
    const domain = await addDomain(owner.id, ws.id, "updates.acme.com");
    await expectCode(removeDomain(other.id, otherWs.id, domain.id), "not_found");
    await expectCode(checkDomainNow(other.id, otherWs.id, domain.id), "not_found");
  });
});

describe("routing with a custom domain", () => {
  it("redirects the subdomain to the active domain and serves the domain itself", async () => {
    const domain = await addDomain(owner.id, ws.id, "updates.acme.com");
    proveOwnership(domain.hostname, domain.ownershipRecord.value);
    hosting.set(domain.hostname, { verified: true, configured: true, records: RECORDS });
    await checkDomain(domain.id);

    const fromSubdomain = await routeSiteRequest({ tenantKey: ws.slug, host: `${ws.slug}.localhost:3000`, pathname: "/", search: "" });
    expect(fromSubdomain).toMatchObject({ kind: "redirect" });
    if (fromSubdomain.kind === "redirect") expect(new URL(fromSubdomain.location).hostname).toBe("updates.acme.com");

    const onDomain = await routeSiteRequest({ tenantKey: domain.hostname, host: domain.hostname, pathname: "/", search: "" });
    expect(onDomain).toMatchObject({ kind: "rewrite", path: `/sites/${domain.hostname}` });

    // Installed widgets and links in old emails still point at the subdomain, and cannot follow redirects.
    const old = (pathname: string) => routeSiteRequest({ tenantKey: ws.slug, host: `${ws.slug}.localhost:3000`, pathname, search: "" });
    expect(await old("/widget.js")).toMatchObject({ kind: "rewrite", path: "/widget.js" });
    for (const path of ["/widget.json", "/subscribe/submit", "/unsubscribe"]) expect(await old(path)).toMatchObject({ kind: "rewrite", path: `/sites/${ws.slug}${path}` });
    expect(await old("/subscribe/preferences")).toMatchObject({ kind: "redirect" });
  });
});
