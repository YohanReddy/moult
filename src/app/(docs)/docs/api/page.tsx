import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Code, DocsHeader, DocsTable, Mono, Section } from "@/components/docs/parts";
import { env } from "@/lib/env";
import { SCOPES, scopeLabels } from "@/lib/scopes";
import { errorCodes } from "@/server/api/contracts";
import { buildOpenApi, type JsonSchema, type OpenApiOperation } from "@/server/api/openapi";

export const metadata: Metadata = {
  title: "REST API",
  description: "Create, edit and publish product updates over HTTP: endpoints, scopes, errors, limits and examples.",
};

const BASE = `${env.APP_URL}/api/v1`;

const refName = (schema: JsonSchema) => schema.$ref?.split("/").at(-1);

function typeName(schema: JsonSchema): string {
  const ref = refName(schema);
  if (ref) return ref;
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.anyOf) return schema.anyOf.map(typeName).join(" or ");
  if (schema.enum) return schema.enum.map(String).join(" | ");
  if (schema.type === "array") return `list of ${typeName(schema.items ?? {})}`;
  if (schema.format === "date-time") return "date and time";
  if (schema.format) return schema.format === "uri" ? "URL" : schema.format;
  if (schema.type === "object" && schema.properties) return `{ ${Object.keys(schema.properties).join(", ")} }`;
  return Array.isArray(schema.type) ? schema.type.join(" or ") : (schema.type ?? "any");
}

function limits(schema: JsonSchema) {
  const inner = schema.anyOf?.find((option) => option.type !== "null") ?? schema;
  const parts: string[] = [];
  // Unbounded integers carry the safe-integer range, which tells readers nothing.
  if (inner.maximum !== undefined && inner.maximum < Number.MAX_SAFE_INTEGER) parts.push(`${inner.minimum ?? 0} to ${inner.maximum}`);
  if (inner.maxLength !== undefined) parts.push(`up to ${inner.maxLength.toLocaleString("en-US")} characters`);
  if (inner.maxItems !== undefined) parts.push(`up to ${inner.maxItems} items`);
  if (schema.default !== undefined) parts.push(`default ${JSON.stringify(schema.default)}`);
  return parts.join(", ");
}

function Fields({ caption, schema }: { caption: string; schema: JsonSchema }) {
  return (
    <DocsTable
      caption={caption}
      head={["Field", "Type", "Notes"]}
      rows={Object.entries(schema.properties ?? {}).map(([name, field]) => [
        <span key="name" className="font-mono text-xs">
          {name}
          {schema.required?.includes(name) ? <span className="font-sans text-fg-muted"> (required)</span> : null}
        </span>,
        <span key="type" className="font-mono text-xs break-words">
          {typeName(field)}
        </span>,
        [field.description, limits(field)].filter(Boolean).join(" "),
      ])}
    />
  );
}

function curl(method: string, path: string, operation: OpenApiOperation) {
  const query = operation.parameters.filter((parameter) => parameter.in === "query" && parameter.example !== undefined);
  const search = query.length ? `?${new URLSearchParams(query.map((parameter) => [parameter.name, String(parameter.example)]))}` : "";
  const target = path.replace(/\{(\w+)\}/g, (_, name: string) => (name === "id" ? "ID" : "UPDATE_ID"));
  const body = operation.requestBody?.content["application/json"].example;
  const lines = [`curl ${method === "GET" ? "" : `-X ${method} `}"${BASE}${target}${search}"`, `  -H "Authorization: Bearer $MOULT_API_KEY"`];
  // Single quotes in JSON would end the shell string, so they are written as a JSON escape.
  if (body) lines.push(`  -H "Content-Type: application/json"`, `  -d '${JSON.stringify(body, null, 2).replaceAll("'", "\\u0027")}'`);
  return lines.join(" \\\n");
}

function Endpoint({ method, path, operation, schemas }: { method: string; path: string; operation: OpenApiOperation; schemas: Record<string, JsonSchema> }) {
  const parameters = operation.parameters.filter((parameter) => parameter.in !== "path");
  const bodyName = operation.requestBody ? refName(operation.requestBody.content["application/json"].schema) : undefined;
  const [status, success] = Object.entries(operation.responses).find(([code]) => code.startsWith("2"))!;
  const returned = success.content?.["application/json"].schema;
  const listed = returned?.properties?.data?.items;
  return (
    <section aria-labelledby={operation.operationId} className="flex min-w-0 flex-col gap-3 border-t pt-6">
      <h3 id={operation.operationId} className="scroll-mt-20 text-base font-semibold">
        {operation.summary}
      </h3>
      <p className="flex flex-wrap items-center gap-2">
        <Badge tone={method === "GET" ? "neutral" : method === "DELETE" ? "danger" : "accent"}>{method}</Badge>
        <code className="font-mono text-xs break-all">/api/v1{path}</code>
        <span className="text-xs text-fg-muted">
          Scope <Mono>{operation["x-required-scope"]}</Mono>
        </span>
      </p>
      {operation.description ? <p className="text-fg-muted">{operation.description}</p> : null}
      {parameters.length ? (
        <Fields
          caption={`${operation.summary}: parameters`}
          schema={{
            properties: Object.fromEntries(parameters.map((parameter) => [parameter.name, { ...parameter.schema, description: `${parameter.in === "header" ? "Header. " : ""}${parameter.description ?? ""}` }])),
            required: parameters.filter((parameter) => parameter.required).map((parameter) => parameter.name),
          }}
        />
      ) : null}
      {bodyName ? <Fields caption={`${operation.summary}: request body`} schema={schemas[bodyName]} /> : null}
      <p className="text-fg-muted">
        Returns {status}
        {listed ? (
          <>
            {" "}
            with a page of <Mono>{typeName(listed)}</Mono> objects.
          </>
        ) : returned ? (
          <>
            {" "}
            with <Mono>{typeName(returned)}</Mono>.
          </>
        ) : (
          " with no content."
        )}
      </p>
      <Code label={`${operation.summary}: curl`}>{curl(method, path, operation)}</Code>
    </section>
  );
}

const ERROR_NOTES: Record<(typeof errorCodes)[number], string> = {
  bad_request: "400. The body is not JSON, or a header is malformed.",
  unauthenticated: "401. The key is missing, wrong, expired or revoked.",
  forbidden: "403. The key lacks a scope.",
  not_found: "404. No such thing in this workspace.",
  method_not_allowed: "405. The Allow header lists what works.",
  conflict: "409. A slug is taken, or the object changed meanwhile.",
  invalid: "422. A field is not valid; field says which.",
  too_large: "413. The body is over 1 MB.",
  rate_limited: "429. Wait for Retry-After seconds.",
  internal: "500. Our fault. Safe to retry with the same Idempotency-Key.",
};

export default function ApiDocs() {
  const document = buildOpenApi();
  const schemas = document.components.schemas;
  const endpoints = Object.entries(document.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => ({ path, method: method.toUpperCase(), operation })));
  const objects = Object.keys(schemas).filter((name) => !/(Create|Patch|Input|Schedule)$/.test(name));
  return (
    <>
      <DocsHeader title="REST API">Create, edit and publish updates from your own tools. Everything goes through the same checks as the dashboard: the same content rules, the same publishing steps.</DocsHeader>

      <Section id="start" title="Getting started">
        <p>
          Create a key in the dashboard under <span className="font-medium">Developers</span>. It belongs to one workspace, starts with <Mono>moult_live_</Mono> and is shown once. Send it with every request:
        </p>
        <Code label="List your updates">{`curl "${BASE}/updates" \\\n  -H "Authorization: Bearer $MOULT_API_KEY"`}</Code>
        <p className="text-fg-muted">
          Requests and responses are JSON. Times are ISO 8601 in UTC. The machine-readable description is at{" "}
          <a className="text-accent-text underline underline-offset-2" href="/api/v1/openapi.json">
            /api/v1/openapi.json
          </a>{" "}
          (OpenAPI 3.1).
        </p>
      </Section>

      <Section id="scopes" title="Scopes">
        <p>Give a key only what it needs. A key without a scope gets a 403 that names the missing one.</p>
        <DocsTable caption="Scopes" head={["Scope", "Allows"]} rows={SCOPES.map((scope) => [<Mono key="scope">{scope}</Mono>, scopeLabels[scope]])} />
      </Section>

      <Section id="paging" title="Paging">
        <p>
          Lists return <Mono>data</Mono> and <Mono>nextCursor</Mono>. Pass <Mono>nextCursor</Mono> back as <Mono>cursor</Mono> until it is null. <Mono>limit</Mono> goes up to 100.
        </p>
      </Section>

      <Section id="idempotency" title="Safe retries">
        <p>
          Endpoints that create or publish accept an <Mono>Idempotency-Key</Mono> header with any unique string. If a request with the same key succeeded in the last 24 hours, you get that response again, with{" "}
          <Mono>Idempotency-Replayed: true</Mono>, and nothing happens twice. A failed request can be sent again with the same key.
        </p>
      </Section>

      <Section id="limits" title="Rate limits">
        <p>
          Each key can make 120 requests a minute. Every response carries <Mono>RateLimit-Limit</Mono>, <Mono>RateLimit-Remaining</Mono> and <Mono>RateLimit-Reset</Mono> (seconds). Over the limit you get a 429 with{" "}
          <Mono>Retry-After</Mono>.
        </p>
      </Section>

      <Section id="errors" title="Errors">
        <Code label="Error response">{JSON.stringify({ error: { code: "invalid", message: "Expressions in curly braces are not allowed.", field: "content", issues: [{ message: "Expressions in curly braces are not allowed.", line: 5 }], requestId: "7f9c…" } }, null, 2)}</Code>
        <DocsTable caption="Error codes" head={["Code", "Meaning"]} rows={errorCodes.map((code) => [<Mono key="code">{code}</Mono>, ERROR_NOTES[code]])} />
      </Section>

      {document.tags.map(({ name }) => (
        <Section key={name} id={`group-${name.toLowerCase()}`} title={name}>
          {endpoints
            .filter(({ operation }) => operation.tags.includes(name))
            .map((endpoint) => (
              <Endpoint key={endpoint.operation.operationId} {...endpoint} schemas={schemas} />
            ))}
        </Section>
      ))}

      <Section id="objects" title="Objects">
        {objects.map((name) => (
          <section key={name} aria-labelledby={`object-${name}`} className="flex min-w-0 flex-col gap-2 border-t pt-6">
            <h3 id={`object-${name}`} className="scroll-mt-20 font-mono text-sm font-semibold">
              {name}
            </h3>
            <Fields caption={`${name} fields`} schema={schemas[name]} />
          </section>
        ))}
      </Section>
    </>
  );
}
