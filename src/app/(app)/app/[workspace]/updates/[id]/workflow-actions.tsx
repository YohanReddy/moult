"use client";

import {
  Archive,
  CalendarClock,
  CalendarX,
  Copy,
  ExternalLink,
  MessageSquareWarning,
  MoreHorizontal,
  Send,
  Trash2,
  Undo2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/field";
import { formatInZone, utcToZonedParts, zonedTimeToUtc } from "@/lib/timezone";
import type { Transition, UpdateStatus } from "@/lib/workflow";
import { duplicateAction, transitionAction, trashAction, untrashAction } from "../../../update-actions";

type Confirmable = "publish" | "unpublish" | "archive" | "trash" | "unschedule";

const confirmations: Record<Exclude<Confirmable, "publish">, { title: string; description: string; label: string }> = {
  unpublish: {
    title: "Unpublish this update?",
    description: "It leaves the public changelog and returns to drafts. You can publish it again later.",
    label: "Unpublish",
  },
  archive: {
    title: "Archive this update?",
    description: "Archived updates are hidden from the changelog and from the default list. You can restore it to a draft at any time.",
    label: "Archive",
  },
  trash: {
    title: "Move this update to trash?",
    description: "It leaves the changelog right away if it is live. You can restore it from the trash for 30 days, then it is deleted for good.",
    label: "Move to trash",
  },
  unschedule: {
    title: "Cancel the schedule?",
    description: "The update goes back to drafts and will not be published.",
    label: "Cancel schedule",
  },
};

function ScheduleDialog({
  open,
  onOpenChange,
  timezone,
  scheduledFor,
  onSchedule,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  timezone: string;
  scheduledFor: string | null;
  onSchedule: (iso: string) => Promise<string | null>;
}) {
  const initial = () => {
    if (scheduledFor) return utcToZonedParts(new Date(scheduledFor), timezone);
    // Tomorrow at 09:00 in the workspace's time zone.
    const tomorrow = utcToZonedParts(new Date(Date.now() + 86_400_000), timezone);
    return { date: tomorrow.date, time: "09:00" };
  };
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [today] = useState(() => utcToZonedParts(new Date(), timezone).date);
  const instant = value.date && value.time ? zonedTimeToUtc(value.date, value.time, timezone) : null;

  const submit = async () => {
    // The server checks the time is far enough ahead; its message shows here.
    if (!instant) return setError("Pick a date and time.");
    setPending(true);
    const problem = await onSchedule(instant.toISOString());
    setPending(false);
    if (problem) setError(problem);
    else onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setValue(initial());
          setError(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader title={scheduledFor ? "Reschedule" : "Schedule"} description="The update goes live on its own at this time." />
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field>
              <Label htmlFor="schedule-date">Date</Label>
              <Input
                id="schedule-date"
                type="date"
                min={today}
                required
                value={value.date}
                aria-invalid={error ? true : undefined}
                onChange={(event) => setValue((current) => ({ ...current, date: event.target.value }))}
              />
            </Field>
            <Field>
              <Label htmlFor="schedule-time">Time</Label>
              <Input
                id="schedule-time"
                type="time"
                required
                value={value.time}
                aria-invalid={error ? true : undefined}
                onChange={(event) => setValue((current) => ({ ...current, time: event.target.value }))}
              />
            </Field>
          </div>
          {error ? <FieldError role="alert">{error}</FieldError> : null}
          <FieldHint>
            In {timezone.replaceAll("_", " ")}, the workspace time zone.
            {instant ? ` That is ${formatInZone(instant, Intl.DateTimeFormat().resolvedOptions().timeZone)} for you.` : null}
          </FieldHint>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={pending}>
              {scheduledFor ? "Reschedule" : "Schedule"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RequestChangesDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (note: string) => Promise<string | null>;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader title="Request changes" description="The update returns to its author as a draft, with your note at the top." />
        <form
          className="flex flex-col gap-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!note.trim()) return setError("Say what needs to change.");
            setPending(true);
            const problem = await onSubmit(note.trim());
            setPending(false);
            if (problem) setError(problem);
            else {
              setNote("");
              onOpenChange(false);
            }
          }}
        >
          <Field>
            <Label htmlFor="review-note">What needs to change</Label>
            <Textarea
              id="review-note"
              rows={4}
              maxLength={1000}
              value={note}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "review-note-error" : undefined}
              onChange={(event) => {
                setNote(event.target.value);
                setError(null);
              }}
            />
            {error ? <FieldError id="review-note-error">{error}</FieldError> : null}
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={pending}>
              Send back
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The status controls for one update. Shows only what the server allows this person to do now;
 * the most likely next step is the primary button, the rest live in the menu.
 */
export function WorkflowActions({
  workspaceSlug,
  updateId,
  status,
  trashed,
  transitions,
  canTrash,
  canUntrash,
  canDuplicate,
  hasUnpublishedChanges,
  blocked,
  scheduledFor,
  timezone,
  liveUrl,
  emailAudience,
  beforeAction,
}: {
  workspaceSlug: string;
  updateId: string;
  status: UpdateStatus;
  trashed: boolean;
  transitions: Transition[];
  canTrash: boolean;
  canUntrash: boolean;
  canDuplicate: boolean;
  hasUnpublishedChanges: boolean;
  /** Content that cannot be saved cannot be published or submitted. */
  blocked: boolean;
  scheduledFor: string | null;
  timezone: string;
  liveUrl: string;
  /** How many people publishing would email. An email cannot be taken back, so publishing asks first. */
  emailAudience: number;
  beforeAction: () => Promise<void>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<Transition | null>(null);
  const [confirm, setConfirm] = useState<Confirmable | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const allowed = new Set(transitions);

  const run = async (transition: Transition, extra: { note?: string; scheduledFor?: string } = {}, success?: string) => {
    setBusy(transition);
    try {
      await beforeAction();
      const result = await transitionAction(workspaceSlug, updateId, { transition, ...extra });
      if (!result.ok) {
        toast.error(result.error);
        return result.error;
      }
      const goesLive = result.data.status === "published";
      toast.success(success ?? "Updated", goesLive ? { action: { label: "View", onClick: () => window.open(liveUrl, "_blank", "noreferrer") } } : undefined);
      return null;
    } finally {
      setBusy(null);
    }
  };

  if (trashed) {
    return canUntrash ? (
      <Button
        size="sm"
        variant="primary"
        onClick={async () => {
          const result = await untrashAction(workspaceSlug, updateId);
          if (result.ok) toast.success("Restored from trash");
          else toast.error(result.error);
        }}
      >
        <Undo2 aria-hidden /> Restore from trash
      </Button>
    ) : null;
  }

  // The primary action, in order of what usually comes next.
  const primary: { transition: Transition; label: string; success: string } | null =
    status === "published"
      ? allowed.has("publish_changes") && hasUnpublishedChanges
        ? { transition: "publish_changes", label: "Publish changes", success: "Changes published" }
        : null
      : status === "archived"
        ? allowed.has("restore")
          ? { transition: "restore", label: "Restore to draft", success: "Restored to draft" }
          : null
        : status === "scheduled"
          ? allowed.has("publish")
            ? { transition: "publish", label: "Publish now", success: "Update published" }
            : null
          : allowed.has("publish")
            ? { transition: "publish", label: "Publish", success: "Update published" }
            : allowed.has("submit")
              ? { transition: "submit", label: "Submit for review", success: "Submitted for review" }
              : allowed.has("withdraw")
                ? { transition: "withdraw", label: "Withdraw", success: "Back to draft" }
                : null;

  const needsContent = primary && ["publish", "publish_changes", "submit"].includes(primary.transition);
  const menu: { key: string; label: string; icon: ReactNode; onSelect: () => void; danger?: boolean }[] = [];
  if (status === "published") menu.push({ key: "live", label: "View live", icon: <ExternalLink aria-hidden />, onSelect: () => window.open(liveUrl, "_blank", "noreferrer") });
  if (allowed.has("submit") && primary?.transition !== "submit") {
    menu.push({ key: "submit", label: "Submit for review", icon: <Send aria-hidden />, onSelect: () => void run("submit", {}, "Submitted for review") });
  }
  if (allowed.has("withdraw") && primary?.transition !== "withdraw") {
    menu.push({ key: "withdraw", label: "Withdraw from review", icon: <Undo2 aria-hidden />, onSelect: () => void run("withdraw", {}, "Back to draft") });
  }
  if (allowed.has("schedule")) {
    menu.push({ key: "schedule", label: status === "scheduled" ? "Reschedule" : "Schedule", icon: <CalendarClock aria-hidden />, onSelect: () => setScheduling(true) });
  }
  if (allowed.has("unschedule")) menu.push({ key: "unschedule", label: "Cancel schedule", icon: <CalendarX aria-hidden />, onSelect: () => setConfirm("unschedule") });
  if (allowed.has("unpublish")) menu.push({ key: "unpublish", label: "Unpublish", icon: <Undo2 aria-hidden />, onSelect: () => setConfirm("unpublish") });
  if (allowed.has("archive")) menu.push({ key: "archive", label: "Archive", icon: <Archive aria-hidden />, onSelect: () => setConfirm("archive") });
  if (canDuplicate) {
    menu.push({
      key: "duplicate",
      label: "Duplicate",
      icon: <Copy aria-hidden />,
      onSelect: async () => {
        await beforeAction();
        const result = await duplicateAction(workspaceSlug, updateId);
        if (result && !result.ok) toast.error(result.error);
      },
    });
  }
  if (canTrash) menu.push({ key: "trash", label: "Move to trash", icon: <Trash2 aria-hidden />, onSelect: () => setConfirm("trash"), danger: true });

  const people = `${emailAudience.toLocaleString("en")} ${emailAudience === 1 ? "subscriber" : "subscribers"}`;
  const confirmation = confirm === "publish" ? { title: `Publish and email ${people}?`, description: "The update goes live, and the email goes out right away. An email can’t be taken back.", label: "Publish and email" } : confirm ? confirmations[confirm] : null;

  return (
    <>
      {allowed.has("request_changes") ? (
        <Button size="sm" variant="secondary" onClick={() => setRequesting(true)}>
          <MessageSquareWarning aria-hidden /> <span className="hidden sm:inline">Request changes</span>
          <span className="sr-only sm:hidden">Request changes</span>
        </Button>
      ) : null}
      {primary ? (
        <Button
          size="sm"
          variant="primary"
          loading={busy === primary.transition}
          disabled={Boolean(needsContent && blocked) || busy !== null}
          onClick={() => (primary.transition === "publish" && emailAudience ? setConfirm("publish") : void run(primary.transition, {}, primary.success))}
        >
          {primary.label}
        </Button>
      ) : null}
      {menu.length ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="More actions">
              <MoreHorizontal aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {menu.map((item, index) => (
              <div key={item.key}>
                {item.danger && index > 0 ? <DropdownMenuSeparator /> : null}
                <DropdownMenuItem icon={item.icon} tone={item.danger ? "danger" : undefined} onSelect={item.onSelect}>
                  {item.label}
                </DropdownMenuItem>
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      <ScheduleDialog
        open={scheduling}
        onOpenChange={setScheduling}
        timezone={timezone}
        scheduledFor={scheduledFor}
        onSchedule={(iso) => run("schedule", { scheduledFor: iso }, `Scheduled for ${formatInZone(iso, timezone)}`)}
      />
      <RequestChangesDialog open={requesting} onOpenChange={setRequesting} onSubmit={(note) => run("request_changes", { note }, "Sent back with your note")} />
      {confirm && confirmation ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setConfirm(null)}
          title={confirmation.title}
          description={confirmation.description}
          confirmLabel={confirmation.label}
          confirmVariant={confirm === "trash" || confirm === "unpublish" ? "danger" : "primary"}
          onConfirm={async () => {
            if (confirm === "trash") {
              await beforeAction();
              const result = await trashAction(workspaceSlug, updateId);
              if (!result.ok) return void toast.error(result.error);
              toast.success("Moved to trash");
              router.push(`/app/${workspaceSlug}/updates`);
              return;
            }
            const labels = { publish: "Update published", unpublish: "Update unpublished", archive: "Update archived", unschedule: "Schedule cancelled" } as const;
            await run(confirm, {}, labels[confirm]);
          }}
        />
      ) : null}
    </>
  );
}
