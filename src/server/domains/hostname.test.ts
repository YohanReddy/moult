import { describe, expect, it } from "vitest";
import { normalizeHostname } from "./hostname";

const prod = { sitesDomain: "moult.site", appHost: "app.moult.com", production: true };
const dev = { sitesDomain: "localhost:3001", appHost: "localhost:3001", production: false };
const ok = (input: string, rules = prod) => {
  const result = normalizeHostname(input, rules);
  return result.ok ? result.hostname : null;
};

describe("normalizeHostname", () => {
  it("normalizes what people paste", () => {
    expect(ok("Updates.Example.com")).toBe("updates.example.com");
    expect(ok("https://updates.example.com/changelog?x=1")).toBe("updates.example.com");
    expect(ok("updates.example.com.")).toBe("updates.example.com");
    expect(ok("updates.example.com:8080")).toBe("updates.example.com");
    expect(ok("  example.co.uk ")).toBe("example.co.uk");
  });

  it("converts internationalized names to punycode", () => {
    expect(ok("bücher.example")).toBe("xn--bcher-kva.example");
  });

  it("rejects IP addresses, bare names and wildcards", () => {
    for (const input of ["192.168.0.1", "http://10.0.0.1/", "[::1]", "localhost", "example", "*.example.com", ""]) {
      expect(ok(input), input).toBeNull();
    }
  });

  it("rejects malformed labels and top-level domains", () => {
    for (const input of ["-bad.example.com", "bad-.example.com", "a..example.com", "example.c", "example.123", "me@example.com", "a_b.example.com"]) {
      expect(ok(input), input).toBeNull();
    }
    expect(ok(`${"a".repeat(64)}.example.com`)).toBeNull();
  });

  it("rejects Moult's own and the hosting provider's domains", () => {
    for (const input of ["moult.site", "acme.moult.site", "app.moult.com", "acme.vercel.app"]) {
      expect(ok(input), input).toBeNull();
    }
  });

  it("allows *.localhost custom domains only in development", () => {
    expect(ok("updates.acme.localhost", dev)).toBe("updates.acme.localhost");
    expect(ok("acme.localhost", dev)).toBeNull();
    expect(ok("updates.acme.localhost", prod)).toBeNull();
  });
});
