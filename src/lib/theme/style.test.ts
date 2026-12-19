import { describe, expect, it } from "vitest";
import { DEFAULT_THEME } from "./schema";
import { accentWarnings, themeStylesheet } from "./style";

describe("theme stylesheet", () => {
  it("only sets fonts for the default accent", () => {
    const css = themeStylesheet(DEFAULT_THEME);
    expect(css).toContain("--site-display: var(--font-newsreader)");
    expect(css).not.toContain("--accent");
  });

  it("derives light and dark accent tokens", () => {
    const css = themeStylesheet({ ...DEFAULT_THEME, accentColor: "#ffd60a" });
    expect(css).toContain("--accent: #ffd60a");
    // Yellow on white is unreadable as text, so the text shade is darkened.
    expect(css).toMatch(/--accent-text: #(?!ffd60a)/);
    expect(css).toContain("--accent-fg: #1c1a18");
    expect(css).toContain(".dark [data-moult-theme]");
    expect(css).toContain("@media (prefers-color-scheme: dark)");
  });

  it("appends scoped custom CSS and drops CSS that fails sanitizing", () => {
    expect(themeStylesheet({ ...DEFAULT_THEME, customCss: "h1 { letter-spacing: -0.02em }" })).toContain("[data-moult-theme] h1 { letter-spacing: -0.02em }");
    const unsafe = themeStylesheet({ ...DEFAULT_THEME, customCss: "h1 { background: url(https://evil.test/x) }" });
    expect(unsafe).not.toContain("evil.test");
  });

  it("warns about low-contrast accents for each mode the site shows", () => {
    expect(accentWarnings(null, "light")).toEqual([]);
    expect(accentWarnings("#3a4fc4", "light")).toEqual([]);
    expect(accentWarnings("#ffd60a", "light")).toHaveLength(1);
    expect(accentWarnings("#ffd60a", "dark")).toEqual([]);
    expect(accentWarnings("#ffd60a", "system")).toHaveLength(1);
  });
});
