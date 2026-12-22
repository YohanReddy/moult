import { readBody } from "@/server/read-body";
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

  const body = await readBody(request, grant.maxBytes);
  if (!body) return new Response("File too large.", { status: 413 });
  if (!body.byteLength) return new Response("Empty upload.", { status: 400 });
  await writeObject(grant.key, body);
  return new Response(null, { status: 204 });
}
