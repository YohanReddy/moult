"use client";

import type { Editor, JSONContent } from "@tiptap/core";
import {
  ArrowLeft,
  Check,
  CircleAlert,
  ExternalLink,
  Eye,
  History,
  LoaderCircle,
  MoreHorizontal,
  Trash2,
  Undo2,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { VisualEditor } from "@/components/editor/visual-editor";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent, DialogHeader } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/field";
import { formatDate, formatRelative } from "@/lib/format";
import { parseMdx, stringifyMdx, type MdxIssue } from "@/lib/mdx";
import { mdastToTiptap, tiptapToMdast } from "@/lib/mdx/tiptap";
import { slugify } from "@/lib/slug";
import { deleteUpdateAction, publishAction, restoreRevisionAction, saveDraftAction, unpublishAction } from "../../../actions";

const SourceEditor = dynamic(() => import("@/components/editor/source-editor").then((mod) => mod.SourceEditor), {
  ssr: false,
});

type UpdateProps = {
  id: string;
  title: string;
  slug: string;
  summary: string;
  contentMdx: string;
  status: "draft" | "in_review" | "scheduled" | "published" | "archived";
  productName: string;
  publishedAt: string | null;
  updatedAt: string;
};

type Snapshot = { title: string; summary: string; contentMdx: string };

type Revision = { id: string; reason: string; title: string; authorName: string | null; createdAt: string };

type SaveState =
  | { kind: "saved"; at: string }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "invalid"; issues: MdxIssue[] }
  | { kind: "error"; message: string; field?: string };

const AUTOSAVE_DELAY_MS = 800;

const reasonLabels: Record<string, string> = { autosave: "Autosaved", publish: "Published", restore: "Restored" };

function SaveIndicator({ state }: { state: SaveState }) {
  const content = (() => {
    switch (state.kind) {
      case "saved":
        return (
          <>
            <Check aria-hidden className="size-3.5" /> Saved
          </>
        );
      case "pending":
        return "Unsaved changes";
      case "saving":
        return (
          <>
            <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> Saving
          </>
        );
      case "invalid":
        return (
          <span className="flex items-center gap-1 text-danger-text">
            <CircleAlert aria-hidden className="size-3.5" /> Not saved: fix {state.issues.length === 1 ? "1 problem" : `${state.issues.length} problems`}
          </span>
        );
      case "error":
        return (
          <span className="flex items-center gap-1 text-danger-text">
            <CircleAlert aria-hidden className="size-3.5" /> Not saved
          </span>
        );
    }
  })();
  return (
    <span role="status" className="hidden items-center gap-1 text-xs text-fg-subtle sm:flex">
      {content}
    </span>
  );
}

export function UpdateEditor({
  workspaceSlug,
  canEdit,
  siteUrl,
  update,
  published,
  revisions,
}: {
  workspaceSlug: string;
  canEdit: boolean;
  siteUrl: string;
  update: UpdateProps;
  published: Snapshot | null;
  revisions: Revision[];
}) {
  const router = useRouter();
  const initialTree = useMemo(() => {
    const parsed = parseMdx(update.contentMdx);
    return parsed.ok ? parsed.tree : null;
  }, [update.contentMdx]);

  const [title, setTitle] = useState(update.title === "Untitled update" ? "" : update.title);
  const [slug, setSlug] = useState(update.slug);
  // New drafts get a throwaway address; it follows the title until someone edits it or it goes live.
  const [slugFollowsTitle, setSlugFollowsTitle] = useState(update.publishedAt === null && update.slug.startsWith("untitled-update-"));
  const [summary, setSummary] = useState(update.summary);
  const [mode, setMode] = useState<"visual" | "source">(initialTree ? "visual" : "source");
  const [source, setSource] = useState(update.contentMdx);
  const [issues, setIssues] = useState<MdxIssue[]>([]);
  const [saveState, setSaveState] = useState<SaveState>({ kind: "saved", at: update.updatedAt });
  const [lastSaved, setLastSaved] = useState<Snapshot>({ title: update.title, summary: update.summary, contentMdx: update.contentMdx });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirm, setConfirm] = useState<"delete" | "unpublish" | null>(null);
  const [publishing, setPublishing] = useState(false);

  const editorRef = useRef<Editor | null>(null);
  const mdxRef = useRef(update.contentMdx);
  // Autosave reads the latest field values from here, so a save never sends a stale closure.
  const fieldsRef = useRef({ title, slug, summary });
  const versionRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);

  const initialDoc = useMemo<JSONContent>(
    () => (initialTree ? mdastToTiptap(initialTree) : { type: "doc", content: [{ type: "paragraph" }] }),
    [initialTree],
  );

  const save = useCallback(async (): Promise<void> => {
    // One save at a time; a later call waits, then sends whatever is current by then.
    while (inFlightRef.current) await inFlightRef.current;
    const version = versionRef.current;
    const fields = fieldsRef.current;
    const input = {
      title: fields.title.trim() || "Untitled update",
      slug: fields.slug,
      summary: fields.summary,
      contentMdx: mdxRef.current,
    };
    setSaveState({ kind: "saving" });
    const run = (async () => {
      try {
        const result = await saveDraftAction(workspaceSlug, update.id, input);
        const stale = version !== versionRef.current;
        if (!result.ok) {
          setSaveState({ kind: "error", message: result.error, field: result.field });
          return;
        }
        if ("issues" in result.data) {
          setIssues(result.data.issues);
          setSaveState({ kind: "invalid", issues: result.data.issues });
          return;
        }
        setLastSaved({ title: input.title, summary: input.summary, contentMdx: result.data.mdx });
        setSaveState(stale ? { kind: "pending" } : { kind: "saved", at: result.data.savedAt });
      } catch {
        setSaveState({ kind: "error", message: "Could not reach the server. Your changes are kept here; we will retry." });
      }
    })();
    inFlightRef.current = run;
    await run;
    inFlightRef.current = null;
  }, [update.id, workspaceSlug]);

  const flush = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    await save();
  }, [save]);

  const markDirty = useCallback(() => {
    if (!canEdit) return;
    versionRef.current += 1;
    // Same object when already pending, so typing does not re-render the page on every keystroke.
    setSaveState((current) => (current.kind === "pending" ? current : { kind: "pending" }));
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void save();
    }, AUTOSAVE_DELAY_MS);
  }, [canEdit, save]);

  // Retry failed saves after a pause, so a flaky connection does not lose work.
  useEffect(() => {
    if (saveState.kind !== "error" || saveState.field) return;
    const timer = setTimeout(() => void save(), 5000);
    return () => clearTimeout(timer);
  }, [saveState, save]);

  useEffect(() => {
    const unsaved = saveState.kind !== "saved";
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (unsaved) event.preventDefault();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "s" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        void flush();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("keydown", onKey);
    };
  }, [saveState.kind, flush]);

  const onVisualChange = useCallback(
    (doc: JSONContent) => {
      mdxRef.current = stringifyMdx(tiptapToMdast(doc));
      setIssues([]);
      markDirty();
    },
    [markDirty],
  );

  const onEditorReady = useCallback((instance: Editor) => {
    editorRef.current = instance;
  }, []);

  const onSourceChange = (value: string) => {
    setSource(value);
    mdxRef.current = value;
    const parsed = parseMdx(value);
    setIssues(parsed.ok ? [] : parsed.issues);
    markDirty();
  };

  const switchMode = (next: "visual" | "source") => {
    if (next === mode) return;
    if (next === "source") {
      setSource(mdxRef.current);
      setMode("source");
      return;
    }
    const parsed = parseMdx(source);
    if (!parsed.ok) {
      toast.error(`Fix ${parsed.issues.length === 1 ? "the problem" : "the problems"} in the source before switching to visual mode.`);
      return;
    }
    editorRef.current?.commands.setContent(mdastToTiptap(parsed.tree), { emitUpdate: false });
    setMode("visual");
  };

  const applySnapshot = (snapshot: Snapshot) => {
    setTitle(snapshot.title);
    setSummary(snapshot.summary);
    fieldsRef.current = { ...fieldsRef.current, title: snapshot.title, summary: snapshot.summary };
    setSource(snapshot.contentMdx);
    mdxRef.current = snapshot.contentMdx;
    const parsed = parseMdx(snapshot.contentMdx);
    if (parsed.ok) editorRef.current?.commands.setContent(mdastToTiptap(parsed.tree), { emitUpdate: false });
    setIssues([]);
    setLastSaved(snapshot);
  };

  const isPublished = update.status === "published";
  const hasUnpublishedChanges =
    isPublished &&
    published !== null &&
    (lastSaved.title !== published.title ||
      lastSaved.summary !== published.summary ||
      lastSaved.contentMdx !== published.contentMdx ||
      saveState.kind !== "saved");

  const publish = async () => {
    setPublishing(true);
    try {
      await flush();
      const result = await publishAction(workspaceSlug, update.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const url = `${siteUrl}/${result.data.slug}`;
      toast.success(isPublished ? "Changes published" : "Update published", {
        action: { label: "View", onClick: () => window.open(url, "_blank", "noreferrer") },
      });
    } finally {
      setPublishing(false);
    }
  };

  const liveUrl = `${siteUrl}/${update.slug}`;
  const slugError = saveState.kind === "error" && saveState.field === "slug" ? saveState.message : null;

  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-12 z-20 flex h-12 items-center gap-2 border-b bg-canvas px-3 sm:px-4 lg:top-0">
        <Link href={`/app/${workspaceSlug}/updates`} className={buttonClasses({ variant: "ghost", size: "sm" })}>
          <ArrowLeft aria-hidden /> <span className="hidden sm:inline">Updates</span>
          <span className="sr-only sm:hidden">Back to updates</span>
        </Link>
        {isPublished ? (
          hasUnpublishedChanges ? (
            <Badge tone="warning" dot>
              Unpublished changes
            </Badge>
          ) : (
            <Badge tone="success" dot>
              Published
            </Badge>
          )
        ) : (
          <Badge tone="neutral">Draft</Badge>
        )}
        {canEdit ? <SaveIndicator state={saveState} /> : null}
        <div className="ml-auto flex items-center gap-1">
          <a
            href={`/app/${workspaceSlug}/updates/${update.id}/preview`}
            target="_blank"
            rel="noreferrer"
            onClick={() => void flush()}
            className={buttonClasses({ variant: "ghost", size: "sm" })}
          >
            <Eye aria-hidden /> <span className="hidden sm:inline">Preview</span>
            <span className="sr-only sm:hidden">Preview</span>
          </a>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              router.refresh();
              setHistoryOpen(true);
            }}
          >
            <History aria-hidden /> <span className="hidden sm:inline">History</span>
            <span className="sr-only sm:hidden">History</span>
          </Button>
          {canEdit ? (
            <>
              <Button
                variant="primary"
                size="sm"
                loading={publishing}
                disabled={(isPublished && !hasUnpublishedChanges) || saveState.kind === "invalid"}
                onClick={publish}
              >
                {isPublished ? (hasUnpublishedChanges ? "Publish changes" : "Published") : "Publish"}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="More actions">
                    <MoreHorizontal aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {isPublished ? (
                    <>
                      <DropdownMenuItem icon={<ExternalLink aria-hidden />} onSelect={() => window.open(liveUrl, "_blank", "noreferrer")}>
                        View live
                      </DropdownMenuItem>
                      <DropdownMenuItem icon={<Undo2 aria-hidden />} onSelect={() => setConfirm("unpublish")}>
                        Unpublish
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                    </>
                  ) : null}
                  <DropdownMenuItem tone="danger" icon={<Trash2 aria-hidden />} onSelect={() => setConfirm("delete")}>
                    Delete update
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : null}
        </div>
      </div>

      {saveState.kind === "error" && !saveState.field ? (
        <div role="alert" className="border-b bg-danger-subtle px-4 py-2 text-sm text-danger-subtle-fg">
          {saveState.message}
        </div>
      ) : null}

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:items-start lg:py-8">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <label htmlFor="update-title" className="sr-only">
            Title
          </label>
          <textarea
            id="update-title"
            rows={1}
            value={title}
            readOnly={!canEdit}
            maxLength={160}
            onChange={(event) => {
              const value = event.target.value.replace(/\n/g, " ");
              setTitle(value);
              fieldsRef.current.title = value;
              if (slugFollowsTitle && slugify(value)) {
                setSlug(slugify(value));
                fieldsRef.current.slug = slugify(value);
              }
              markDirty();
            }}
            placeholder="Untitled update"
            className="field-sizing-content resize-none bg-transparent text-2xl font-semibold tracking-tight text-fg outline-none placeholder:text-fg-faint"
          />

          <div className="overflow-hidden rounded-lg border bg-surface">
            <div className="flex items-center justify-between gap-2 border-b px-3 py-1.5">
              <div role="group" aria-label="Editor mode" className="inline-flex gap-0.5 rounded-md bg-muted p-0.5">
                {(["visual", "source"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={mode === value}
                    onClick={() => switchMode(value)}
                    className="h-7 rounded-sm px-2.5 text-sm font-medium text-fg-muted transition-colors hover:text-fg aria-pressed:bg-surface aria-pressed:text-fg aria-pressed:ring-1 aria-pressed:ring-border"
                  >
                    {value === "visual" ? "Visual" : "MDX"}
                  </button>
                ))}
              </div>
              <span className="text-xs text-fg-subtle">{mode === "visual" ? "Markdown shortcuts work as you type" : "Changes validate as you type"}</span>
            </div>
            <div hidden={mode !== "visual"}>
              <VisualEditor
                initialContent={initialDoc}
                editable={canEdit}
                onChange={onVisualChange}
                onReady={onEditorReady}
              />
            </div>
            {mode === "source" ? <SourceEditor value={source} onChange={onSourceChange} issues={issues} readOnly={!canEdit} /> : null}
            {issues.length > 0 ? (
              <div role="alert" className="flex flex-col gap-1 border-t bg-danger-subtle px-4 py-3 text-sm text-danger-subtle-fg">
                <p className="font-medium">Not saved until fixed:</p>
                <ul className="flex list-disc flex-col gap-0.5 pl-5">
                  {issues.map((issue, index) => (
                    <li key={index}>
                      {issue.line ? `Line ${issue.line}: ` : null}
                      {issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>

        <aside className="flex flex-col gap-5 rounded-lg border bg-surface p-4 lg:sticky lg:top-16 lg:w-72 lg:shrink-0">
          <h2 className="text-sm font-semibold">Details</h2>
          <Field>
            <Label htmlFor="update-slug">Address</Label>
            <Input
              id="update-slug"
              value={slug}
              readOnly={!canEdit}
              spellCheck={false}
              autoCapitalize="off"
              aria-invalid={slugError ? true : undefined}
              aria-describedby="update-slug-hint"
              onChange={(event) => {
                const value = event.target.value.toLowerCase();
                setSlugFollowsTitle(false);
                setSlug(value);
                fieldsRef.current.slug = value;
                markDirty();
              }}
              className="font-mono text-sm"
            />
            {slugError ? (
              <FieldError id="update-slug-hint">{slugError}</FieldError>
            ) : (
              <FieldHint id="update-slug-hint">
                <span className="break-all">
                  {siteUrl.replace(/^https?:\/\//, "")}/{slug}
                </span>
                {isPublished ? ". Changing it breaks links people already shared." : null}
              </FieldHint>
            )}
          </Field>
          <Field>
            <Label htmlFor="update-summary">Summary</Label>
            <Textarea
              id="update-summary"
              rows={3}
              maxLength={400}
              value={summary}
              readOnly={!canEdit}
              aria-describedby="update-summary-hint"
              onChange={(event) => {
                setSummary(event.target.value);
                fieldsRef.current.summary = event.target.value;
                markDirty();
              }}
            />
            <FieldHint id="update-summary-hint">Shown in search results and link previews.</FieldHint>
          </Field>
          <dl className="flex flex-col gap-3 border-t pt-4 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-fg-muted">Product</dt>
              <dd className="truncate">{update.productName}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-fg-muted">Published</dt>
              <dd className="tabular-nums">{update.publishedAt ? formatDate(update.publishedAt) : "Not yet"}</dd>
            </div>
          </dl>
        </aside>
      </div>

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader
            title="History"
            description="A snapshot is kept every ten minutes while you edit, and on every publish. Restoring replaces the current draft."
          />
          {revisions.length === 0 ? (
            <p className="text-sm text-fg-muted">No snapshots yet. The first one appears after your first edit.</p>
          ) : (
            <ol className="-mx-2 flex max-h-96 flex-col overflow-y-auto">
              {revisions.map((revision) => (
                <li key={revision.id} className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-subtle">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">{revision.title}</span>
                    <span className="text-xs text-fg-subtle">
                      {reasonLabels[revision.reason] ?? revision.reason} · {formatRelative(revision.createdAt)}
                      {revision.authorName ? ` · ${revision.authorName}` : null}
                    </span>
                  </div>
                  {canEdit ? (
                    <ConfirmDialog
                      trigger={
                        <Button size="sm" variant="secondary">
                          Restore
                        </Button>
                      }
                      title="Restore this version?"
                      description="The draft is replaced with this snapshot. The current draft stays in history, so you can come back to it."
                      confirmLabel="Restore version"
                      confirmVariant="primary"
                      onConfirm={async () => {
                        await flush();
                        const result = await restoreRevisionAction(workspaceSlug, update.id, revision.id);
                        if (!result.ok) {
                          toast.error(result.error);
                          return;
                        }
                        applySnapshot(result.data);
                        setSaveState({ kind: "saved", at: new Date().toISOString() });
                        setHistoryOpen(false);
                        toast.success("Version restored");
                      }}
                    />
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirm === "unpublish"}
        onOpenChange={(open) => setConfirm(open ? "unpublish" : null)}
        title="Unpublish this update?"
        description="It leaves the public changelog and returns to drafts. You can publish it again later."
        confirmLabel="Unpublish"
        onConfirm={async () => {
          const result = await unpublishAction(workspaceSlug, update.id);
          if (result.ok) toast.success("Update unpublished");
          else toast.error(result.error);
        }}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(open) => setConfirm(open ? "delete" : null)}
        title="Delete this update?"
        description={
          isPublished
            ? "It leaves the public changelog immediately. The update and its history are deleted and cannot be restored."
            : "The draft and its history are deleted and cannot be restored."
        }
        confirmLabel="Delete update"
        onConfirm={async () => {
          if (timerRef.current) clearTimeout(timerRef.current);
          const result = await deleteUpdateAction(workspaceSlug, update.id);
          if (!result.ok) {
            toast.error(result.error);
            return;
          }
          setSaveState({ kind: "saved", at: new Date().toISOString() });
          toast.success("Update deleted");
          router.push(`/app/${workspaceSlug}/updates`);
        }}
      />
    </div>
  );
}
