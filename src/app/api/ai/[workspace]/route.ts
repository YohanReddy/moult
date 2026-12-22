import { after } from "next/server";
import { env } from "@/lib/env";
import { actionContext } from "@/server/auth/session";
import { AppError, type ErrorCode } from "@/server/errors";
import { readBody } from "@/server/read-body";
import { suggest } from "@/server/services/ai";

const STATUS: Record<ErrorCode, number> = { unauthenticated: 401, forbidden: 403, not_found: 404, conflict: 409, invalid: 422, rate_limited: 429 };
const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

/** Streams one AI suggestion as newline-delimited JSON (AiEvent). Closing the connection stops the model. */
export async function POST(request: Request, { params }: RouteContext<"/api/ai/[workspace]">) {
  // Signed in by cookie, so only our own pages may call it.
  if (request.headers.get("origin") !== new URL(env.APP_URL).origin) return refuse(403, "Not allowed.");
  const body = await readBody(request, 200_000);
  if (!body) return refuse(413, "This is too long.");

  const stop = new AbortController();
  request.signal.addEventListener("abort", () => stop.abort());
  try {
    const { user, access } = await actionContext((await params).workspace);
    const events = await suggest(user.id, access.id, JSON.parse(new TextDecoder().decode(body)), stop.signal);
    const encoder = new TextEncoder();
    let finished = () => {};
    // Keeps the function alive until the generation is logged, also when the reader left.
    after(new Promise<void>((resolve) => (finished = resolve)));
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const event of events) if (!stop.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
          if (!stop.signal.aborted) controller.close();
        } catch (error) {
          if (!stop.signal.aborted) controller.error(error);
        } finally {
          finished();
        }
      },
      cancel: () => stop.abort(),
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
  } catch (error) {
    if (error instanceof AppError) return refuse(STATUS[error.code], error.message);
    if (error instanceof SyntaxError) return refuse(400, "Send JSON.");
    throw error;
  }
}
