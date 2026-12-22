import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { env } from "@/lib/env";

/**
 * Outgoing requests to addresses customers choose. The address is checked when the connection is
 * made, on the exact IP it connects to, so a name that resolves differently a moment later (DNS
 * rebinding) cannot slip through. Redirects are never followed.
 */

const blocked = new BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(address, bits, "ipv4");
}

// Only global unicast IPv6 (2000::/3) is reachable, minus ranges that embed or tunnel IPv4.
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const blockedV6 = new BlockList();
for (const [address, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const) {
  blockedV6.addSubnet(address, bits, "ipv6");
}

export function isPublicAddress(address: string) {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) return globalV6.check(address, "ipv6") && !blockedV6.check(address, "ipv6");
  return false;
}

class BlockedAddressError extends Error {
  constructor() {
    super("The address is private or reserved, so Moult will not connect to it.");
  }
}

/** What is wrong with a webhook URL on its face, or null. Names are checked again when connecting. */
export function webhookUrlProblem(value: string, allowPrivate = env.WEBHOOKS_ALLOW_PRIVATE): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "Enter a full URL, like https://example.com/webhooks.";
  }
  if (url.protocol !== "https:" && !(allowPrivate && url.protocol === "http:")) return "Use an https URL.";
  if (url.username || url.password) return "Leave the user name and password out of the URL.";
  if (allowPrivate) return null;
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isIP(host) ? !isPublicAddress(host) : !host.includes(".") || /\.(localhost|local|internal|test|invalid|example|onion)$/.test(host)) {
    return "Use an address that is reachable from the internet.";
  }
  return null;
}

type Resolver = (hostname: string, callback: (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => void;
const systemResolver: Resolver = (hostname, callback) => dnsLookup(hostname, { all: true, verbatim: true }, callback);

function guardedLookup(resolve: Resolver): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname, (error, addresses) => {
      if (error) return callback(error, "", 0);
      // One private answer is enough to refuse: which one gets used is not ours to guess.
      if (!addresses.length || !addresses.every((entry) => isPublicAddress(entry.address))) return callback(new BlockedAddressError(), "", 0);
      if (options.all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    });
  };
}

export type SafeResponse = { status: number; body: string };

type RequestOptions = {
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  maxResponseBytes: number;
  allowPrivate?: boolean;
  resolve?: Resolver;
};

/** Sends one POST. The timeout covers everything from DNS to the last byte read. */
export function safePost(target: string, options: RequestOptions): Promise<SafeResponse> {
  const { allowPrivate = env.WEBHOOKS_ALLOW_PRIVATE, resolve = systemResolver } = options;
  return new Promise((fulfil, reject) => {
    const problem = webhookUrlProblem(target, allowPrivate);
    if (problem) return reject(new Error(problem));
    const url = new URL(target);
    const request = (url.protocol === "http:" ? http : https).request(url, {
      method: "POST",
      headers: { ...options.headers, "content-length": Buffer.byteLength(options.body) },
      // A fresh connection each time, so an earlier check is never reused for another address.
      agent: false,
      ...(allowPrivate ? {} : { lookup: guardedLookup(resolve) }),
    });
    const timer = setTimeout(() => request.destroy(new Error(`No answer within ${options.timeoutMs / 1000} seconds.`)), options.timeoutMs);
    const fail = (error: Error) => {
      clearTimeout(timer);
      reject(error);
    };
    request.on("error", fail);
    request.on("response", (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const done = () => {
        clearTimeout(timer);
        fulfil({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).subarray(0, options.maxResponseBytes).toString("utf8") });
      };
      response.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
        size += chunk.byteLength;
        if (size >= options.maxResponseBytes) {
          done();
          request.destroy();
        }
      });
      response.on("end", done);
      response.on("error", fail);
    });
    request.end(options.body);
  });
}
