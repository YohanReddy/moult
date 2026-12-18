/**
 * Identifies an image by its magic bytes and reads its dimensions from the header, without
 * decoding it. Only the raster formats Moult accepts are recognized; anything else (SVG, HTML,
 * a renamed executable) returns null, whatever the uploader claimed.
 */
export type ImageInfo = { mime: "image/png" | "image/jpeg" | "image/gif" | "image/webp"; ext: "png" | "jpg" | "gif" | "webp"; width: number; height: number };

const ascii = (buf: Uint8Array, start: number, length: number) => String.fromCharCode(...buf.subarray(start, start + length));
const u16be = (buf: Uint8Array, i: number) => (buf[i] << 8) | buf[i + 1];
const u16le = (buf: Uint8Array, i: number) => buf[i] | (buf[i + 1] << 8);
const u24le = (buf: Uint8Array, i: number) => buf[i] | (buf[i + 1] << 8) | (buf[i + 2] << 16);
const u32be = (buf: Uint8Array, i: number) => ((buf[i] << 24) | (buf[i + 1] << 16) | (buf[i + 2] << 8) | buf[i + 3]) >>> 0;

function png(buf: Uint8Array): ImageInfo | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 24 || !signature.every((byte, i) => buf[i] === byte) || ascii(buf, 12, 4) !== "IHDR") return null;
  return { mime: "image/png", ext: "png", width: u32be(buf, 16), height: u32be(buf, 20) };
}

function gif(buf: Uint8Array): ImageInfo | null {
  if (buf.length < 10 || !["GIF87a", "GIF89a"].includes(ascii(buf, 0, 6))) return null;
  return { mime: "image/gif", ext: "gif", width: u16le(buf, 6), height: u16le(buf, 8) };
}

function jpeg(buf: Uint8Array): ImageInfo | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    // Start-of-frame markers carry the dimensions. C4 (DHT), C8 (JPG) and CC (DAC) are not frames.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { mime: "image/jpeg", ext: "jpg", height: u16be(buf, i + 5), width: u16be(buf, i + 7) };
    }
    if (marker === 0xd9 || marker === 0xda) return null; // end of image or start of scan before a frame
    i += 2 + u16be(buf, i + 2);
  }
  return null;
}

function webp(buf: Uint8Array): ImageInfo | null {
  if (buf.length < 30 || ascii(buf, 0, 4) !== "RIFF" || ascii(buf, 8, 4) !== "WEBP") return null;
  const chunk = ascii(buf, 12, 4);
  if (chunk === "VP8 ") {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    return { mime: "image/webp", ext: "webp", width: u16le(buf, 26) & 0x3fff, height: u16le(buf, 28) & 0x3fff };
  }
  if (chunk === "VP8L") {
    if (buf[20] !== 0x2f) return null;
    const [b1, b2, b3, b4] = [buf[21], buf[22], buf[23], buf[24]];
    return { mime: "image/webp", ext: "webp", width: 1 + (((b2 & 0x3f) << 8) | b1), height: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6)) };
  }
  if (chunk === "VP8X") {
    return { mime: "image/webp", ext: "webp", width: 1 + u24le(buf, 24), height: 1 + u24le(buf, 27) };
  }
  return null;
}

export function sniffImage(buf: Uint8Array): ImageInfo | null {
  const info = png(buf) ?? jpeg(buf) ?? gif(buf) ?? webp(buf);
  return info && info.width > 0 && info.height > 0 ? info : null;
}
