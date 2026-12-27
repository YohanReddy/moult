import { Skeleton } from "@/components/ui/feedback";

/** Fallback for list and settings screens while their data streams in. */
export function ListPageSkeleton() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8" role="status">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-7 w-40" />
      <Skeleton className="h-8" />
      <Skeleton className="h-64" />
    </div>
  );
}

/** Fallback for the update editor: header bar, title, body and details panel. */
export function EditorPageSkeleton() {
  return (
    <div className="flex flex-col lg:min-h-dvh" role="status">
      <span className="sr-only">Loading</span>
      <div className="flex h-12 items-center justify-between border-b border-border px-4 sm:px-6">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-8 w-40" />
      </div>
      <div className="flex flex-1 flex-col lg:flex-row">
        <div className="min-w-0 flex-1 bg-surface">
          <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-10 sm:px-8">
            <Skeleton className="h-9 w-2/3" />
            <Skeleton className="h-5" />
            <Skeleton className="h-5" />
            <Skeleton className="h-5 w-1/2" />
          </div>
        </div>
        <div className="flex flex-col gap-3 border-t p-4 lg:w-80 lg:shrink-0 lg:border-t-0 lg:border-l">
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-6" />
          <Skeleton className="h-6" />
          <Skeleton className="h-6" />
        </div>
      </div>
    </div>
  );
}
