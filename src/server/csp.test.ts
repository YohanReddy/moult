import { describe, expect, it } from "vitest";
import { newNonce, siteCsp } from "./csp";

describe("site content security policy", () => {
  it("allows scripts and styles only from the site or with the request's nonce", () => {
    const nonce = newNonce();
    const policy = siteCsp(nonce);
    expect(policy).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(policy).toContain(`style-src 'self' 'nonce-${nonce}'`);
    expect(policy).not.toContain("unsafe-inline");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("base-uri 'self'");
  });

  it("is never framed, except the appearance preview inside the app", () => {
    expect(siteCsp(newNonce())).toContain("frame-ancestors 'none'");
    expect(siteCsp(newNonce(), { framedByApp: true })).toContain("frame-ancestors 'self'");
  });

  it("makes a fresh, unguessable nonce each time", () => {
    const nonces = new Set(Array.from({ length: 50 }, newNonce));
    expect(nonces.size).toBe(50);
    for (const nonce of nonces) expect(Buffer.from(nonce, "base64")).toHaveLength(16);
  });
});
