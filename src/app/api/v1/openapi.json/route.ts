import { buildOpenApi } from "@/server/api/openapi";

/** The API description for code generators and API clients. Public, like the docs. */
export function GET() {
  return Response.json(buildOpenApi(), { headers: { "access-control-allow-origin": "*" } });
}
