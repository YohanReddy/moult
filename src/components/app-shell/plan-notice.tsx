"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import type { ReactNode } from "react";

/** Says what the plan does not cover, where people meet the limit. */
export function PlanNotice({ children }: { children: ReactNode }) {
  const { workspace } = useParams<{ workspace: string }>();
  return (
    <p className="rounded-lg border bg-warning-subtle px-4 py-3 text-sm text-warning-subtle-fg">
      {children}{" "}
      <Link href={`/app/${workspace}/settings/billing`} className="font-medium whitespace-nowrap underline underline-offset-2">
        See plans
      </Link>
    </p>
  );
}
