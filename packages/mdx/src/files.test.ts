import { describe, expect, it } from "vitest";
import { parseUpdateFile, serializeUpdateFile, type UpdateFile } from "./files";
import { canonicalizeMdx, mapImageUrls } from "./index";
import { cleanTitle, markdownToMdx } from "./markdown";

const full: UpdateFile = {
  title: 'Quotes: "yes", and #hash',
  slug: "quotes",
  summary: "One: two",
  product: "cli",
  category: "fixes",
  tags: ["api", "123", "null"],
  version: "1.10",
  releaseDate: "2026-03-01",
  status: "published",
  author: "a@example.test",
  publishedAt: "2026-03-01T09:00:00.000Z",
  scheduledFor: null,
  content: "Hello **there**.\n\n---\n\nAfter a rule.\n",
};

describe("update files", () => {
  it("round-trips every field", () => {
    expect(parseUpdateFile(serializeUpdateFile(full), "x.mdx")).toEqual({ ok: true, file: full });
  });

  it("keeps unquoted versions as written and takes the slug from the file name", () => {
    const result = parseUpdateFile("---\ntitle: Hi\nversion: 1.10\nsummary:\n---\nBody", "notes/2026-01 Big News.mdx");
    expect(result.ok && [result.file.version, result.file.slug, result.file.summary]).toEqual(["1.10", "2026-01-big-news", ""]);
  });

  it("handles Windows line endings and a byte order mark", () => {
    expect(parseUpdateFile("\uFEFF---\r\ntitle: Hi\r\n---\r\nBody\r\n", "hi.mdx").ok).toBe(true);
  });

  it.each([
    ["no frontmatter", "Just text", /frontmatter/],
    ["missing title", "---\nsummary: x\n---\n", /title/],
    ["unknown field", "---\ntitle: x\nlayout: post\n---\n", /layout/],
    ["bad yaml", "---\ntitle: [x\n---\n", /Frontmatter/],
    ["reserved slug", "---\ntitle: x\nslug: rss\n---\n", /reserved/],
    ["bad status", "---\ntitle: x\nstatus: live\n---\n", /Status/],
    ["bad date", "---\ntitle: x\nreleaseDate: tomorrow\n---\n", /releaseDate/],
    ["script", "---\ntitle: x\n---\n<script>alert(1)</script>", /not an allowed component/],
    ["expression", "---\ntitle: x\n---\n{process.env.SECRET}", /curly braces/],
    ["esm", "---\ntitle: x\n---\nimport fs from 'fs'", /import and export/],
    ["javascript link", "---\ntitle: x\n---\n[x](javascript:alert(1))", /Links must use/],
  ])("rejects %s", (_name, source, message) => {
    const result = parseUpdateFile(source, "x.mdx");
    expect(result.ok ? "" : result.issues.map((issue) => issue.message).join()).toMatch(message);
  });

  it("reports content problems at their line in the file", () => {
    const result = parseUpdateFile("---\ntitle: x\n---\n\nfine\n\n<Nope />\n", "x.mdx");
    expect(!result.ok && result.issues[0].line).toBe(7);
  });

  it("rewrites image URLs only", () => {
    const mdx = mapImageUrls("[a](https://a.test/x.png)\n\n![b](https://a.test/x.png)\n", () => "/assets/x.png");
    expect(mdx).toBe("[a](https://a.test/x.png)\n\n![b](/assets/x.png)\n");
  });
});

describe("markdown from other tools", () => {
  it("simplifies what MDX does not allow and stays valid", () => {
    const mdx = markdownToMdx(
      "<!-- template\nfill me -->\n# What's new\n\nText with <b>html</b>, a {brace} and ![i](https://x.test/i.png) inline.\n\n- [x] Done\n- [ ] Not\n\n<details>\n\nInside\n\n</details>\n\n[ref][1] and [bad](javascript:alert(1))\n\n[1]: https://x.test\n\n<script>alert(1)</script>",
    );
    expect(canonicalizeMdx(mdx).ok).toBe(true);
    expect(mdx).toContain("## What's new");
    expect(mdx).toContain("- Done");
    expect(mdx).toContain("\\{brace}");
    expect(mdx).toContain("[ref](https://x.test)");
    expect(mdx).not.toMatch(/template|<|javascript|script/);
  });

  it("cleans conventional commit titles", () => {
    expect(cleanTitle("feat(api)!: add cursors (#214)")).toBe("Add cursors");
    expect(cleanTitle("[WEB-12] fix: flicker")).toBe("Flicker");
    expect(cleanTitle("Release 2.0")).toBe("Release 2.0");
    expect(cleanTitle("fix:")).toBe("Fix:");
  });
});
