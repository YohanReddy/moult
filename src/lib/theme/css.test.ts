import { describe, expect, it } from "vitest";
import { CUSTOM_CSS_MAX_BYTES, THEME_ROOT, sanitizeCustomCss } from "./css";

const ok = (input: string) => {
  const result = sanitizeCustomCss(input);
  if (!result.ok) throw new Error(`Expected CSS to pass: ${result.error}`);
  return result.css;
};
const rejected = (input: string) => expect(sanitizeCustomCss(input).ok, input).toBe(false);

describe("custom CSS scoping", () => {
  it("scopes every selector under the theme root", () => {
    expect(ok("h1 { color: rebeccapurple; }")).toBe(`${THEME_ROOT} h1 { color: rebeccapurple; }`);
    expect(ok("h1, .post > p { margin: 0 }")).toBe(`${THEME_ROOT} h1, ${THEME_ROOT} .post > p { margin: 0 }`);
  });

  it("maps :root, html and body to the theme root", () => {
    expect(ok(":root { --x: 1px }")).toBe(`${THEME_ROOT} { --x: 1px }`);
    expect(ok("body a { color: red }")).toBe(`${THEME_ROOT} a { color: red }`);
    expect(ok("html.dark p { color: red }")).toBe(`${THEME_ROOT}.dark p { color: red }`);
  });

  it("scopes inside @media and @supports, and leaves keyframe steps alone", () => {
    expect(ok("@media (min-width: 40rem) { h2 { font-size: 2rem } }")).toBe(`@media (min-width: 40rem) { ${THEME_ROOT} h2 { font-size: 2rem } }`);
    expect(ok("@supports (display: grid) { main { display: grid } }")).toContain(`${THEME_ROOT} main`);
    expect(ok("@keyframes fade { from { opacity: 0 } to { opacity: 1 } }")).toBe("@keyframes fade { from { opacity: 0 } to { opacity: 1 } }");
  });

  it("accepts an empty stylesheet", () => {
    expect(ok("")).toBe("");
    expect(ok("  \n ")).toBe("");
  });
});

describe("custom CSS rejects injection (XSS and exfiltration)", () => {
  it.each([
    ["@import", "@import url(https://evil.test/x.css);"],
    ["@import without url", "@import 'https://evil.test/x.css';"],
    ["@font-face", "@font-face { font-family: x; src: local(Arial) }"],
    ["@charset", '@charset "utf-8";'],
    ["@namespace", "@namespace svg url(http://www.w3.org/2000/svg);"],
    ["external url", "body { background: url(https://evil.test/track.gif) }"],
    ["url with quotes", 'a { background-image: url("//evil.test/x") }'],
    ["url with spaces", "a { background: url (x) }"],
    ["data url", "a { background: url(data:image/svg+xml;base64,PHN2Zz4=) }"],
    ["image-set", "a { background: image-set('x.png' 1x) }"],
    ["expression", "a { width: expression(alert(1)) }"],
    ["javascript url", "a { cursor: javascript:alert(1) }"],
    ["behavior", "a { behavior: url(x.htc) }"],
    ["-moz-binding", "a { -moz-binding: x }"],
    ["escaped url", "a { background: \\75 rl(https://evil.test) }"],
    ["escaped selector", ".a\\:b { color: red }"],
    ["closing style tag in a string", 'a::after { content: "</style><script>alert(1)</script>" }'],
    ["closing style tag in a comment", "/* </style><script>alert(1)</script> */ a { color: red }"],
    ["bare tag", "</style><img src=x onerror=alert(1)>"],
    ["declaration outside a rule", "color: red;"],
    ["url inside @media params", "@media url(x) { a { color: red } }"],
    ["unparseable", "a { color: red"],
    ["@import in uppercase", "@IMPORT 'x.css';"],
    ["URL in uppercase", "a { background: URL(https://evil.test) }"],
  ])("%s", (_name, input) => rejected(input));

  it("rejects CSS over the size limit", () => {
    rejected(`a { color: red }\n${"/* padding */\n".repeat(Math.ceil(CUSTOM_CSS_MAX_BYTES / 14) + 1)}`);
  });

  it("reports the line of the problem", () => {
    const result = sanitizeCustomCss("a { color: red }\nb { background: url(x) }");
    expect(result).toMatchObject({ ok: false, line: 2 });
  });
});
