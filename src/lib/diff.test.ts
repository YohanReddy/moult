import { describe, expect, it } from "vitest";
import { diffLines } from "./diff";

const compact = (before: string, after: string) =>
  diffLines(before, after).map((line) => `${{ equal: " ", add: "+", remove: "-" }[line.type]}${line.text}`);

describe("diffLines", () => {
  it("reports no changes for equal texts", () => {
    expect(compact("a\nb", "a\nb")).toEqual([" a", " b"]);
  });

  it("finds added, removed and changed lines", () => {
    expect(compact("intro\nold line\nend", "intro\nnew line\nend\nextra")).toEqual([" intro", "-old line", "+new line", " end", "+extra"]);
  });

  it("numbers lines on both sides", () => {
    const lines = diffLines("a\nb", "b\nc");
    expect(lines).toEqual([
      { type: "remove", text: "a", oldLine: 1 },
      { type: "equal", text: "b", oldLine: 2, newLine: 1 },
      { type: "add", text: "c", newLine: 2 },
    ]);
  });

  it("handles empty sides", () => {
    expect(compact("", "a")).toEqual(["-", "+a"]);
  });
});

describe("diffLines trailing newlines", () => {
  it("does not report a trailing newline as an added line", () => {
    expect(compact("One.\nTwo.", "One.\nTwo.\n")).toEqual([" One.", " Two."]);
  });
});
