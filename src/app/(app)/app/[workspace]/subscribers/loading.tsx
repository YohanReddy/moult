import { Skeleton } from "@/components/ui/feedback";

export default function Loading() {
  return (
    <div className="flex flex-col gap-5" role="status">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-9 w-72" />
      <Skeleton className="h-64" />
    </div>
  );
}
