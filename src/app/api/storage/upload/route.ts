import { objectExists, verifyUploadGrant, writeObject } from "@/server/storage";

/**
 * Receives one direct upload for a signed grant (the local driver's stand-in for a presigned S3
 * PUT). Writes only to the staging key in the grant; the upload service verifies the bytes
 * before anything is published.
 */
export async function PUT(request: Request) {
  const grant = verifyUploadGrant(new URL(request.url).searchParams.get("grant"));
  if (!grant) return new Response("Upload link expired or invalid.", { status: 403 });
  if (await objectExists(grant.key)) return new Response("This upload link was already used.", { status: 409 });

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > grant.maxBytes) return new Response("File too large.", { status: 413 });
  if (!request.body) return new Response("Empty upload.", { status: 400 });

  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > grant.maxBytes) {
      await reader.cancel();
      return new Response("File too large.", { status: 413 });
    }
    chunks.push(value);
  }
  if (!size) return new Response("Empty upload.", { status: 400 });
  await writeObject(grant.key, Buffer.concat(chunks));
  return new Response(null, { status: 204 });
}
