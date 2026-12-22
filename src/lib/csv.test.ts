import { expect, it } from "vitest";
import { toCsv } from "./csv";

it("quotes what needs quoting and defuses formulas", () => {
  expect(toCsv([["email", "products"], ["a@example.com", 'Web, "Beta"'], ["=1+1@example.com", "-x"]])).toBe('email,products\r\na@example.com,"Web, ""Beta"""\r\n\'=1+1@example.com,\'-x\r\n');
});
