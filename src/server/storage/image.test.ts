import { describe, expect, it } from "vitest";
import { sniffImage } from "./image";

const bytes = (...parts: (number[] | string)[]) =>
  Uint8Array.from(parts.flatMap((part) => (typeof part === "string" ? [...part].map((c) => c.charCodeAt(0)) : part)));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, (n >> 8) & 255];
const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];

const pngHeader = (w: number, h: number) => bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], be32(13), "IHDR", be32(w), be32(h), [8, 6, 0, 0, 0]);

describe("sniffImage", () => {
  it("reads PNG dimensions", () => {
    expect(sniffImage(pngHeader(640, 480))).toEqual({ mime: "image/png", ext: "png", width: 640, height: 480 });
  });

  it("reads GIF dimensions", () => {
    expect(sniffImage(bytes("GIF89a", le16(32), le16(16), [0, 0, 0]))).toMatchObject({ mime: "image/gif", width: 32, height: 16 });
  });

  it("finds the JPEG frame after other segments", () => {
    const app0 = [0xff, 0xe0, 0, 16, ...Array(14).fill(0)];
    const sof0 = [0xff, 0xc0, 0, 17, 8, 0x01, 0x2c, 0x01, 0x90, 3, ...Array(9).fill(0)];
    expect(sniffImage(bytes([0xff, 0xd8], app0, sof0))).toMatchObject({ mime: "image/jpeg", ext: "jpg", width: 400, height: 300 });
  });

  it("reads lossy, lossless and extended WebP", () => {
    const riff = (chunk: string, body: number[]) => bytes("RIFF", [0, 0, 0, 0], "WEBP", chunk, [0, 0, 0, 0], body);
    expect(sniffImage(riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(800), ...le16(600)]))).toMatchObject({ width: 800, height: 600 });
    // 100 x 50 lossless: width-1 = 99, height-1 = 49 packed into 14-bit fields.
    const w = 99;
    const h = 49;
    const packed = [0x2f, w & 0xff, ((w >> 8) & 0x3f) | ((h & 0x3) << 6), (h >> 2) & 0xff, (h >> 10) & 0x0f, 0, 0, 0, 0, 0];
    expect(sniffImage(riff("VP8L", packed))).toMatchObject({ width: 100, height: 50 });
    expect(sniffImage(riff("VP8X", [0, 0, 0, 0, ...le24(1919), ...le24(1079), 0, 0]))).toMatchObject({ width: 1920, height: 1080 });
  });

  it("rejects SVG, HTML and truncated files", () => {
    expect(sniffImage(bytes('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffImage(bytes("<!doctype html><script>alert(1)</script>"))).toBeNull();
    expect(sniffImage(pngHeader(640, 480).subarray(0, 20))).toBeNull();
    expect(sniffImage(pngHeader(0, 480))).toBeNull();
  });
});
