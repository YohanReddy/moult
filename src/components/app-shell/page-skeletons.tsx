import { Skeleton } from "@/components/ui/feedback";

/** Fallback for list and settings screens while their data streams in. */
export function ListPageSkeleton() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8" role="status">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-7 w-40" />
      <Skeleton className="h-9 w-72" />
      <Skeleton className="h-64" />
    </div>
  );
}

/** Fallback for the update editor: header bar, title, body and details panel. */
export function EditorPageSkeleton() {
  return (
    <div className="flex flex-col" role="status">
      <span className="sr-only">Loading</span>
      <div className="flex h-14 items-center justify-between border-b border-border px-4 sm:px-6">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-8 w-40" />
      </div>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:items-start lg:py-8">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-96" />
        </div>
        <Skeleton className="h-96 lg:w-80 lg:shrink-0" />
      </div>
    </div>
  );
}
