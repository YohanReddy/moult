import { describe, expect, it } from "vitest";
import { highlight, prefixTsQuery, searchTerms, snippet } from "./site-search";

describe("site search helpers", () => {
  it("builds a prefix tsquery from words only", () => {
    expect(prefixTsQuery("Dark mo")).toBe("dark & mo:*");
    expect(prefixTsQuery("  ")).toBeNull();
    expect(prefixTsQuery("a' | b:* & !c <-> (d)")).toBe("a & b & c & d:*");
    expect(prefixTsQuery("Ünïcode 2fa")).toBe("ünïcode & 2fa:*");
  });

  it("caps the number and length of terms", () => {
    expect(searchTerms("a b c d e f g h i j")).toHaveLength(8);
    expect(searchTerms("x".repeat(500))[0]).toHaveLength(100);
  });

  it("highlights words that start with a term, keeping all text", () => {
    const segments = highlight("Dark mode for the dashboard", ["dar", "mode"]);
    expect(segments.filter((s) => s.match).map((s) => s.text)).toEqual(["Dark", "mode"]);
    expect(segments.map((s) => s.text).join("")).toBe("Dark mode for the dashboard");
    expect(highlight("Nothing here", [])).toEqual([{ text: "Nothing here", match: false }]);
  });

  it("cuts a snippet around the first match", () => {
    const text = `${"Earlier release notes text. ".repeat(20)}Webhooks now retry failed deliveries. ${"More words follow here. ".repeat(20)}`;
    const cut = snippet(text, ["webhooks"], 100);
    expect(cut).toContain("Webhooks now retry");
    expect(cut.startsWith("…")).toBe(true);
    expect(cut.endsWith("…")).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(102);
    expect(snippet("Short text", ["x"])).toBe("Short text");
  });
});
