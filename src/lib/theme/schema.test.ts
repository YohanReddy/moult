import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, applyTitleTemplate, themeSchema } from "./schema";

const parse = (patch: Record<string, unknown>) => themeSchema.safeParse({ ...DEFAULT_THEME, ...patch });

describe("theme schema", () => {
  it("accepts the default theme", () => {
    expect(themeSchema.parse(DEFAULT_THEME)).toEqual(DEFAULT_THEME);
  });

  it("normalizes the accent and refuses anything but six-digit hex", () => {
    expect(parse({ accentColor: "#3A4FC4" }).data?.accentColor).toBe("#3a4fc4");
    for (const bad of ["#fff", "red", "#12345g", "url(x)", "#3a4fc4; }"]) expect(parse({ accentColor: bad }).success).toBe(false);
  });

  it("refuses unknown fonts", () => {
    expect(parse({ font: "comic-sans" }).success).toBe(false);
  });

  it("only allows http(s) links in navigation and footer", () => {
    expect(parse({ navLinks: [{ label: "Docs", url: "https://docs.example.com" }] }).success).toBe(true);
    for (const url of ["javascript:alert(1)", "data:text/html,x", "/relative", "example.com", " JAVASCRIPT:alert(1)"]) {
      expect(parse({ navLinks: [{ label: "x", url }] }).success, url).toBe(false);
      expect(parse({ footerLinks: [{ label: "x", url }] }).success, url).toBe(false);
    }
    expect(parse({ navLinks: Array.from({ length: 6 }, () => ({ label: "x", url: "https://a.test" })) }).success).toBe(false);
    expect(parse({ navLinks: [{ label: "", url: "https://a.test" }] }).success).toBe(false);
  });

  it("checks each social link against its platform", () => {
    const ok = parse({ socialLinks: { github: "https://github.com/acme", x: "https://twitter.com/acme", mastodon: "https://hachyderm.io/@acme", linkedin: "https://www.linkedin.com/company/acme" } });
    expect(ok.success).toBe(true);
    expect(parse({ socialLinks: { github: "https://evil.test/acme" } }).success).toBe(false);
    expect(parse({ socialLinks: { github: "https://github.com.evil.test/acme" } }).success).toBe(false);
    expect(parse({ socialLinks: { x: "http://x.com/acme" } }).success).toBe(false);
    expect(parse({ socialLinks: { mastodon: "javascript:alert(1)" } }).success).toBe(false);
  });

  it("drops empty social links and turns blank text into null", () => {
    const result = parse({ socialLinks: { github: "", x: "https://x.com/acme" }, headline: "  ", tagline: "Ships weekly" });
    expect(result.data?.socialLinks).toEqual({ x: "https://x.com/acme" });
    expect(result.data?.headline).toBeNull();
    expect(result.data?.tagline).toBe("Ships weekly");
  });

  it("requires %s in a title template", () => {
    expect(parse({ seoTitleTemplate: "Acme updates" }).success).toBe(false);
    expect(parse({ seoTitleTemplate: "%s | Acme" }).data?.seoTitleTemplate).toBe("%s | Acme");
    expect(applyTitleTemplate("%s | Acme", "Dark mode", "Acme Changelog")).toBe("Dark mode | Acme");
    expect(applyTitleTemplate(null, "Dark mode", "Acme Changelog")).toBe("Dark mode · Acme Changelog");
  });
});
