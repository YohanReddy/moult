"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { FileQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";

/** Shown for a page or record that does not exist in this workspace, or that the member's role cannot open. */
export default function WorkspaceNotFound() {
  const { workspace } = useParams<{ workspace: string }>();
  return (
    <div className="mx-auto flex max-w-3xl flex-col px-4 py-6 sm:px-6 lg:py-8">
      <h1 className="sr-only">Page not found</h1>
      <div className="rounded-lg border bg-surface">
        <EmptyState
          icon={<FileQuestion aria-hidden />}
          title="This page does not exist"
          description="It may have been deleted, or your role in this workspace does not include it."
          action={
            <Button asChild>
              <Link href={`/app/${workspace}/updates`}>Back to updates</Link>
            </Button>
          }
        />
      </div>
    </div>
  );
}
