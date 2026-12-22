import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalizeMdx, parseMdx, plainText, stringifyMdx } from "./index";
import { mdastToTiptap, tiptapToMdast } from "./tiptap";

const fixturesDir = path.join(__dirname, "fixtures");
const fixtures = readdirSync(fixturesDir).filter((file) => file.endsWith(".mdx"));

function canonical(source: string) {
  const result = canonicalizeMdx(source);
  if (!result.ok) throw new Error(result.issues.map((issue) => issue.message).join("; "));
  return result.mdx;
}

describe("fixture corpus: lossless round trip (hard gate, D2)", () => {
  it("has fixtures", () => expect(fixtures.length).toBeGreaterThanOrEqual(10));

  for (const file of fixtures) {
    const source = readFileSync(path.join(fixturesDir, file), "utf8");

    it(`${file}: canonical form is stable`, () => {
      const once = canonical(source);
      expect(canonical(once)).toBe(once);
    });

    it(`${file}: source -> visual -> source is lossless`, () => {
      const mdx = canonical(source);
      const parsed = parseMdx(mdx);
      if (!parsed.ok) throw new Error("canonical MDX failed to parse");
      const doc = mdastToTiptap(parsed.tree);
      // JSON round trip, as the editor state crosses the network and storage as JSON.
      const back = stringifyMdx(tiptapToMdast(JSON.parse(JSON.stringify(doc))));
      expect(back).toBe(mdx);
    });

    it(`${file}: visual -> source -> visual is lossless`, () => {
      const parsed = parseMdx(canonical(source));
      if (!parsed.ok) throw new Error("canonical MDX failed to parse");
      const doc = mdastToTiptap(parsed.tree);
      const reparsed = parseMdx(stringifyMdx(tiptapToMdast(doc)));
      if (!reparsed.ok) throw new Error("re-serialized MDX failed to parse");
      expect(mdastToTiptap(reparsed.tree)).toEqual(doc);
    });
  }
});

describe("canonical form", () => {
  it("uses one style for marks, lists and rules", () => {
    expect(canonical("*a* __b__\n\n* x\n* y\n\n***")).toBe("_a_ **b**\n\n- x\n- y\n\n---\n");
  });

  it("orders nested marks the same way however they were written", () => {
    expect(canonical("_**both**_")).toBe(canonical("**_both_**"));
  });

  it("drops link titles and code meta, which the editor cannot represent", () => {
    expect(canonical('[a](https://x.dev "t")')).toBe("[a](https://x.dev)\n");
    expect(canonical('```js title="x"\n1\n```')).toBe("```js\n1\n```\n");
  });

  it("turns a one-line Callout into the block form", () => {
    expect(canonical('<Callout type="success">Shipped</Callout>')).toBe('<Callout type="success">\n  Shipped\n</Callout>\n');
  });

  it("writes Callout with a normalized type attribute", () => {
    expect(canonical("<Callout type='warning'>\nCareful\n</Callout>")).toBe('<Callout type="warning">\n  Careful\n</Callout>\n');
  });
});

describe("paragraphs that start like code", () => {
  it.each(["export your data as CSV", "import contacts from a file", "exports are faster"])("keeps them as text: %s", (text) => {
    const mdx = stringifyMdx({ type: "root", children: [{ type: "paragraph", children: [{ type: "text", value: text }] }] });
    const parsed = parseMdx(mdx);
    expect(parsed.ok && plainText(parsed.tree).trim()).toBe(text);
    expect(canonical(mdx)).toBe(mdx);
  });
});

describe("validation rejects unsafe or unsupported MDX", () => {
  const rejects: [string, string, RegExp][] = [
    ["ESM import", 'import X from "x"\n\nHi', /import and export/],
    ["ESM export", "export const a = 1", /import and export/],
    ["flow expression", "{1 + 1}", /Expressions/],
    ["text expression", "Total: {price}", /Expressions/],
    ["unknown component", "<Banner>hi</Banner>", /not an allowed component/],
    ["component in text", "Hello <Callout type=\"info\">x</Callout> there", /inside a line of text/],
    ["expression attribute", "<Callout type={kind}>x</Callout>", /plain string/],
    ["event handler attribute", '<Callout type="info" onClick="alert(1)">x</Callout>', /only a type attribute/],
    ["spread attribute", "<Callout {...props}>x</Callout>", /only a type attribute/],
    ["bad callout type", '<Callout type="neon">x</Callout>', /must be one of/],
    ["javascript link", "[x](javascript:alert(1))", /http, https or mailto/],
    ["data image", "![x](data:image/png;base64,AAAA)", /http or https/],
    ["protocol-relative link", "[x](//evil.example)", /http, https or mailto/],
    ["h1", "# Title", /## for section headings/],
    ["reference link", "[a][b]\n\n[b]: https://x.dev", /Reference-style/],
    ["inline image with text", "See ![a](https://x.dev/a.png) here", /own line/],
    ["fragment", "<>x</>", /not an allowed component/],
  ];

  for (const [name, source, message] of rejects) {
    it(name, () => {
      const result = parseMdx(source);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.issues.map((issue) => issue.message).join("\n")).toMatch(message);
    });
  }

  it("reports syntax errors with a line number", () => {
    const result = parseMdx("Fine\n\n<Callout type=\"info\">\nnever closed");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0].line).toBeGreaterThan(0);
  });

  it("rejects oversized content", () => {
    expect(parseMdx("a".repeat(200_001)).ok).toBe(false);
  });
});

describe("plainText", () => {
  it("keeps blocks and list items apart", () => {
    const parsed = parseMdx("Intro **bold**.\n\n- One\n- Two\n\n<Callout type=\"info\">\n  Note\n</Callout>");
    if (!parsed.ok) throw new Error("fixture failed to parse");
    expect(plainText(parsed.tree)).toBe("Intro bold.\n\nOne\nTwo\n\nNote");
  });
});
