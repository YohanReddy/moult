import { Badge, type BadgeTone } from "@/components/ui/badge";
import { statusLabels, type UpdateStatus } from "@/lib/workflow";

const tones: Record<UpdateStatus, BadgeTone> = {
  draft: "neutral",
  in_review: "accent",
  scheduled: "warning",
  published: "success",
  archived: "outline",
};

export function StatusBadge({
  status,
  hasUnpublishedChanges = false,
  trashed = false,
}: {
  status: UpdateStatus;
  hasUnpublishedChanges?: boolean;
  trashed?: boolean;
}) {
  if (trashed) return <Badge tone="danger">In trash</Badge>;
  if (status === "published" && hasUnpublishedChanges) {
    return (
      <Badge tone="warning" dot>
        Unpublished changes
      </Badge>
    );
  }
  return (
    <Badge tone={tones[status]} dot={status !== "draft" && status !== "archived"}>
      {statusLabels[status]}
    </Badge>
  );
}
