import { Skeleton } from "@/components/ui/feedback";

export function AppSkeleton() {
  return (
    <div className="flex min-h-dvh" role="status">
      <span className="sr-only">Loading</span>
      <div className="hidden w-60 shrink-0 flex-col gap-4 border-r p-3 lg:flex">
        <Skeleton className="h-9" />
        <Skeleton className="h-8" />
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-6 w-28" />
      </div>
      <div className="flex flex-1 flex-col gap-4 p-6 lg:p-10">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-10" />
        <Skeleton className="h-64" />
      </div>
    </div>
  );
}
