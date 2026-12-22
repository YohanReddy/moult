/**
 * The update status workflow. Every status change in the app goes through nextStatus(), so this
 * table is the single definition of what may happen. Who may do it is in permissions.ts.
 */
export const UPDATE_STATUSES = ["draft", "in_review", "scheduled", "published", "archived"] as const;
export type UpdateStatus = (typeof UPDATE_STATUSES)[number];

export const TRANSITIONS = {
  submit: { from: ["draft"], to: "in_review" },
  withdraw: { from: ["in_review"], to: "draft" },
  request_changes: { from: ["in_review"], to: "draft" },
  publish: { from: ["draft", "in_review", "scheduled"], to: "published" },
  publish_changes: { from: ["published"], to: "published" },
  schedule: { from: ["draft", "in_review", "scheduled"], to: "scheduled" },
  unschedule: { from: ["scheduled"], to: "draft" },
  unpublish: { from: ["published"], to: "draft" },
  archive: { from: ["draft", "published"], to: "archived" },
  restore: { from: ["archived"], to: "draft" },
} as const satisfies Record<string, { from: readonly UpdateStatus[]; to: UpdateStatus }>;

export type Transition = keyof typeof TRANSITIONS;

/** The status after `transition`, or null when it is not allowed from `from`. */
export function nextStatus(from: UpdateStatus, transition: Transition): UpdateStatus | null {
  const rule = TRANSITIONS[transition];
  return (rule.from as readonly UpdateStatus[]).includes(from) ? rule.to : null;
}

export function availableTransitions(from: UpdateStatus): Transition[] {
  return (Object.keys(TRANSITIONS) as Transition[]).filter((t) => nextStatus(from, t) !== null);
}

/** Statuses whose content is (or is about to be) public. Changing them needs publish rights. */
export function isLive(status: UpdateStatus) {
  return status === "published" || status === "scheduled";
}

export const statusLabels: Record<UpdateStatus, string> = {
  draft: "Draft",
  in_review: "In review",
  scheduled: "Scheduled",
  published: "Published",
  archived: "Archived",
};

/** Allowed in a product that is read-only: these only take things back. */
export const TAKES_DOWN: readonly Transition[] = ["unpublish", "unschedule", "withdraw", "archive"];
