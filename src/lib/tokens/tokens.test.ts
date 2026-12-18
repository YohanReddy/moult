import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const css = readFileSync(path.join(__dirname, "tokens.css"), "utf8");

function declarations(block: string) {
  return block
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(";")
    .map((line) => line.trim())
    .filter(Boolean)
    .sort();
}

it("keeps the system color scheme identical to dark mode", () => {
  const dark = /\n\.dark \{([^}]*)\}/.exec(css)?.[1];
  const system = /\.scheme-system \{([^}]*)\}/.exec(css)?.[1];
  expect(dark).toBeTruthy();
  expect(declarations(system ?? "")).toEqual(declarations(dark ?? ""));
});
