import "server-only";
import { z } from "zod";
import { scopeLabels, type Scope } from "@/lib/scopes";
import { env } from "@/lib/env";
import { errorSchema } from "./contracts";
import { examples } from "./examples";
import { operations, type Operation } from "./operations";

/**
 * The OpenAPI 3.1 document, built from the operations and their Zod schemas. OpenAPI 3.1 uses plain
 * JSON Schema, which Zod produces itself, so no generator library is needed (D41).
 */

export type JsonSchema = {
  $ref?: string;
  type?: string | string[];
  format?: string;
  description?: string;
  enum?: unknown[];
  const?: unknown;
  anyOf?: JsonSchema[];
  items?: JsonSchema;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  default?: unknown;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
};

type Parameter = { name: string; in: "path" | "query" | "header"; required: boolean; description?: string; schema: JsonSchema; example?: unknown };
type Content = { "application/json": { schema: JsonSchema; example?: unknown } };
type Reply = { description: string; content?: Content };
export type OpenApiOperation = {
  operationId: string;
  tags: string[];
  summary: string;
  description?: string;
  "x-required-scope": Scope;
  parameters: Parameter[];
  requestBody?: { required: true; content: Content };
  responses: Record<string, Reply>;
};
export type OpenApiDocument = {
  openapi: "3.1.0";
  info: { title: string; version: string; description: string };
  servers: { url: string }[];
  security: Record<string, string[]>[];
  tags: { name: string }[];
  paths: Record<string, Record<string, OpenApiOperation>>;
  components: { schemas: Record<string, JsonSchema>; securitySchemes: Record<string, unknown> };
};

function converter() {
  const components: Record<string, JsonSchema> = {};
  const rewrite = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(rewrite);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== "$schema" && key !== "$defs" && key !== "id")
        .map(([key, entry]) => [key, key === "$ref" && typeof entry === "string" ? entry.replace("#/$defs/", "#/components/schemas/") : key === "properties" ? properties(entry) : rewrite(entry)]),
    );
  };
  // Property names are data, not keywords: a field called "id" must survive the filter above.
  const properties = (entry: unknown) => Object.fromEntries(Object.entries(entry as object).map(([name, schema]) => [name, rewrite(schema)]));
  const convert = (schema: z.ZodType): JsonSchema => {
    const json = z.toJSONSchema(schema, { io: "input" }) as { $defs?: Record<string, unknown> };
    for (const [name, definition] of Object.entries(json.$defs ?? {})) components[name] ??= rewrite(definition) as JsonSchema;
    const name = z.globalRegistry.get(schema)?.id;
    if (!name) return rewrite(json) as JsonSchema;
    components[name] ??= rewrite(json) as JsonSchema;
    return { $ref: `#/components/schemas/${name}` };
  };
  return { components, convert };
}

function describe(operation: Operation, convert: (schema: z.ZodType) => JsonSchema): OpenApiOperation {
  const example = examples[operation.id];
  const parameters: Parameter[] = [...operation.path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: "path", required: true, schema: { type: "string", format: "uuid" } }));
  if (operation.query) {
    const query = convert(operation.query);
    for (const [name, schema] of Object.entries(query.properties ?? {})) {
      const { description, ...rest } = schema;
      parameters.push({ name, in: "query", required: query.required?.includes(name) ?? false, description, schema: rest, example: example?.query?.[name] });
    }
  }
  if (operation.idempotent) {
    parameters.push({
      name: "Idempotency-Key",
      in: "header",
      required: false,
      description: "Any unique string. Repeating a request with the same key within 24 hours returns the first response instead of acting twice.",
      schema: { type: "string", maxLength: 255 },
    });
  }
  const status = String(operation.status ?? 200);
  const error = (description: string): Reply => ({ description, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } });
  const writes = operation.method !== "GET";
  return {
    operationId: operation.id,
    tags: [operation.group],
    summary: operation.summary,
    description: operation.description,
    "x-required-scope": operation.scope,
    parameters,
    ...(operation.body ? { requestBody: { required: true, content: { "application/json": { schema: convert(operation.body), example: example?.body } } } } : {}),
    responses: {
      [status]: operation.response ? { description: "Success.", content: { "application/json": { schema: convert(operation.response) } } } : { description: "Done. No content." },
      "401": error("The API key is missing, wrong, expired or revoked."),
      "403": error(`The key lacks the ${operation.scope} scope, or a scope this particular change needs.`),
      ...(operation.path.includes("{") ? { "404": error("Not found in this workspace.") } : {}),
      ...(writes ? { "409": error("The change conflicts with the current state, for example a slug that is taken.") } : {}),
      ...(operation.query || operation.body ? { "422": error("The request is not valid.") } : {}),
      "429": error("Too many requests. Wait for the seconds in Retry-After."),
    },
  };
}

export function buildOpenApi(): OpenApiDocument {
  const { components, convert } = converter();
  convert(errorSchema);
  const paths: OpenApiDocument["paths"] = {};
  for (const operation of operations) (paths[operation.path] ??= {})[operation.method.toLowerCase()] = describe(operation, convert);
  return {
    openapi: "3.1.0",
    info: { title: "Moult API", version: "1", description: "Create, edit and publish product updates." },
    servers: [{ url: `${env.APP_URL}/api/v1` }],
    security: [{ apiKey: [] }],
    tags: [...new Set(operations.map((operation) => operation.group))].map((name) => ({ name })),
    paths,
    components: {
      schemas: Object.fromEntries(Object.entries(components).sort(([a], [b]) => a.localeCompare(b))),
      securitySchemes: { apiKey: { type: "http", scheme: "bearer", description: `An API key from the dashboard. Scopes: ${(Object.keys(scopeLabels) as Scope[]).join(", ")}.` } },
    },
  };
}
