import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/** Checks X-Hub-Signature-256 over the raw body. */
export function verifyGithubSignature(secret: string, body: Buffer, header: string | null) {
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(body).digest();
  const given = Buffer.from(header.slice("sha256=".length), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
