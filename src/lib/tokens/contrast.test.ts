import { describe, expect, it } from "vitest";
import { THEME_SURFACES, TEXT_CONTRAST, UI_CONTRAST, accentPalette, adjustForContrast, contrastRatio, foregroundOn, parseHex, toHex } from "./contrast";

describe("contrast math", () => {
  it("parses and prints hex colors", () => {
    expect(parseHex("#3A4FC4")).toEqual([58, 79, 196]);
    expect(parseHex("#fff")).toBeNull();
    expect(parseHex("red")).toBeNull();
    expect(toHex([58, 79, 196])).toBe("#3a4fc4");
  });

  it("matches the WCAG reference ratios", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    // #777777 on white is the classic just-below-AA gray.
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
    expect(contrastRatio("#ffffff", "#777777")).toBe(contrastRatio("#777777", "#ffffff"));
  });

  it("picks the more readable text color for a fill", () => {
    expect(foregroundOn("#3a4fc4")).toBe("#ffffff");
    expect(foregroundOn("#ffd60a")).toBe("#1c1a18");
    expect(foregroundOn("#000000")).toBe("#ffffff");
  });

  it("leaves an accent that already meets AA alone", () => {
    expect(adjustForContrast("#3A4FC4", THEME_SURFACES.light)).toBe("#3a4fc4");
  });

  it("darkens a light accent on light surfaces and lightens a dark one on dark surfaces, just enough", () => {
    for (const accent of ["#ffd60a", "#7dd3fc", "#a3e635", "#ff8fab", "#ffffff"]) {
      const text = adjustForContrast(accent, THEME_SURFACES.light);
      const ratio = contrastRatio(text, THEME_SURFACES.light);
      expect(ratio).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      expect(ratio).toBeLessThan(TEXT_CONTRAST + 0.2);
    }
    for (const accent of ["#1e3a8a", "#000000", "#4c1d95"]) {
      const text = adjustForContrast(accent, THEME_SURFACES.dark);
      expect(contrastRatio(text, THEME_SURFACES.dark)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    }
  });

  it("flags accents too faint to work as a fill or border", () => {
    expect(accentPalette("#ffd60a", "light").lowContrast).toBe(true);
    expect(accentPalette("#3a4fc4", "light").lowContrast).toBe(false);
    expect(accentPalette("#1e1b4b", "dark").lowContrast).toBe(true);
    const palette = accentPalette("#FFD60A", "light");
    expect(palette.accent).toBe("#ffd60a");
    expect(contrastRatio(palette.accentFg, palette.accent)).toBeGreaterThanOrEqual(UI_CONTRAST);
  });

  it("every palette's text color meets AA on its surface", () => {
    const samples = ["#ff0000", "#00ff00", "#0000ff", "#808080", "#f59e0b", "#14b8a6", "#ec4899", "#111111", "#eeeeee"];
    for (const accent of samples) {
      for (const mode of ["light", "dark"] as const) {
        const { accentText } = accentPalette(accent, mode);
        expect(contrastRatio(accentText, THEME_SURFACES[mode])).toBeGreaterThanOrEqual(TEXT_CONTRAST);
      }
    }
  });
});
