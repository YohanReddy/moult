"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { z } from "zod";

const answerSchema = z.object({ similar: z.array(z.object({ id: z.string(), title: z.string(), status: z.string() })) });
type Similar = z.output<typeof answerSchema>["similar"];

/** Links to updates that seem to cover the same thing. Asks a moment after each save, and says nothing when it finds nothing. */
export function SimilarUpdates({ workspaceSlug, updateId, savedAt }: { workspaceSlug: string; updateId: string; savedAt: string }) {
  const [similar, setSimilar] = useState<Similar>([]);

  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/ai/${workspaceSlug}/similar/${updateId}`, { method: "POST", signal: stop.signal });
        const answer = response.ok ? answerSchema.safeParse(await response.json()) : null;
        if (answer?.success && !stop.signal.aborted) setSimilar(answer.data.similar);
      } catch {
        // A hint only: the next save asks again.
      }
    }, 2_000);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [workspaceSlug, updateId, savedAt]);

  return (
    <div role="status" className="empty:absolute">
      {similar.length ? (
        <p className="rounded-lg border bg-subtle px-4 py-2.5 text-sm text-fg-muted">
          Similar to{" "}
          {similar.map(({ id, title, status }, index) => (
            <span key={id}>
              {index ? ", " : null}
              <Link href={`/app/${workspaceSlug}/updates/${id}`} className="font-medium text-accent-text underline underline-offset-2">
                {title}
              </Link>
              {status === "published" ? " (published)" : null}
            </span>
          ))}
          . Check that you are not announcing the same thing twice.
        </p>
      ) : null}
    </div>
  );
}
