"use client";

import type { Editor, JSONContent } from "@tiptap/core";
import { ArrowLeft, Check, CircleAlert, Eye, History, LoaderCircle, MessageSquareWarning } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { VisualEditor } from "@/components/editor/visual-editor";
import { CategoryLabel } from "@/components/updates/category-badge";
import { StatusBadge } from "@/components/updates/status-badge";
import { TagInput } from "@/components/updates/tag-input";
import { uploadImage } from "@/components/uploads/upload-image";
import { Button, buttonClasses } from "@/components/ui/button";
import { Field, FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDate } from "@/lib/format";
import { parseMdx, stringifyMdx, type MdxIssue } from "@moult/mdx";
import { mdastToTiptap, tiptapToMdast } from "@moult/mdx/tiptap";
import { slugify } from "@/lib/slug";
import { formatInZone } from "@/lib/timezone";
import type { Transition, UpdateStatus } from "@/lib/workflow";
import { saveDraftAction } from "../../../update-actions";
import { EmailPanel, willEmail, type EmailState } from "./email-panel";
import { HistoryDialog, type Revision } from "./history-dialog";
import { WorkflowActions } from "./workflow-actions";

const SourceEditor = dynamic(() => import("@/components/editor/source-editor").then((mod) => mod.SourceEditor), {
  ssr: false,
});

type UpdateProps = {
  id: string;
  title: string;
  slug: string;
  summary: string;
  contentMdx: string;
  status: UpdateStatus;
  trashed: boolean;
  productId: string;
  categoryId: string | null;
  authorId: string | null;
  version: string | null;
  releaseDate: string | null;
  tags: string[];
  reviewNote: string | null;
  publishedAt: string | null;
  scheduledFor: string | null;
  updatedAt: string;
  source: { kind: "github_release" | "github_pull_request"; repository: string; reference: string; url: string; commitSha: string | null } | null;
};

type Option = { id: string; name: string };

type Details = {
  productId: string;
  categoryId: string | null;
  authorId: string | null;
  version: string;
  releaseDate: string;
  tags: string[];
};

const NONE = "none";

type Snapshot = { title: string; summary: string; contentMdx: string };

type SaveState =
  | { kind: "saved"; at: string }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "invalid"; issues: MdxIssue[] }
  | { kind: "error"; message: string; field?: string };

const AUTOSAVE_DELAY_MS = 800;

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
  siteUrl,
  timezone,
  requireReview,
  permissions,
  update,
  email,
  canManageSettings,
  published,
  revisions,
  products,
  categories,
  tagSuggestions,
  authors,
}: {
  workspaceSlug: string;
  siteUrl: string;
  timezone: string;
  requireReview: boolean;
  permissions: { edit: boolean; trash: boolean; untrash: boolean; duplicate: boolean; transitions: Transition[] };
  update: UpdateProps;
  email: EmailState;
  canManageSettings: boolean;
  published: Snapshot | null;
  revisions: Revision[];
  products: Option[];
  categories: (Option & { color: string })[];
  tagSuggestions: string[];
  authors: Option[];
}) {
  const router = useRouter();
  const canEdit = permissions.edit;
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
  const [details, setDetails] = useState<Details>({
    productId: update.productId,
    categoryId: update.categoryId,
    authorId: update.authorId,
    version: update.version ?? "",
    releaseDate: update.releaseDate ?? "",
    tags: update.tags,
  });
  const selectedCategory = categories.find((category) => category.id === details.categoryId);

  const editorRef = useRef<Editor | null>(null);
  const mdxRef = useRef(update.contentMdx);
  // Autosave reads the latest field values from here, so a save never sends a stale closure.
  const fieldsRef = useRef({ title, slug, summary, details });
  // What the email panel's numbers were worked out from. They come from the server.
  const audienceRef = useRef(`${update.productId}:${update.releaseDate ?? ""}`);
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
      productId: fields.details.productId,
      categoryId: fields.details.categoryId,
      authorId: fields.details.authorId,
      version: fields.details.version.trim() || null,
      releaseDate: fields.details.releaseDate || null,
      tags: fields.details.tags,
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
        const audience = `${input.productId}:${input.releaseDate ?? ""}`;
        if (audience !== audienceRef.current) {
          audienceRef.current = audience;
          router.refresh();
        }
      } catch {
        setSaveState({ kind: "error", message: "Could not reach the server. Your changes are kept here; we will retry." });
      }
    })();
    inFlightRef.current = run;
    await run;
    inFlightRef.current = null;
  }, [router, update.id, workspaceSlug]);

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

  const uploadContentImage = useCallback((file: File) => uploadImage(workspaceSlug, "content", file), [workspaceSlug]);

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

  const setDetail = <K extends keyof Details>(key: K, value: Details[K]) => {
    setDetails((current) => {
      const next = { ...current, [key]: value };
      fieldsRef.current.details = next;
      return next;
    });
    markDirty();
  };

  const isPublished = update.status === "published";
  const hasUnpublishedChanges =
    isPublished &&
    published !== null &&
    (lastSaved.title !== published.title ||
      lastSaved.summary !== published.summary ||
      lastSaved.contentMdx !== published.contentMdx ||
      saveState.kind !== "saved");

  const liveUrl = `${siteUrl}/${update.slug}`;
  const slugError = saveState.kind === "error" && saveState.field === "slug" ? saveState.message : null;

  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-12 z-20 flex h-12 items-center gap-2 border-b bg-canvas px-3 sm:px-4 lg:top-0">
        <Link href={`/app/${workspaceSlug}/updates`} className={buttonClasses({ variant: "ghost", size: "sm" })}>
          <ArrowLeft aria-hidden /> <span className="hidden sm:inline">Updates</span>
          <span className="sr-only sm:hidden">Back to updates</span>
        </Link>
        <StatusBadge status={update.status} hasUnpublishedChanges={hasUnpublishedChanges} trashed={update.trashed} />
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
          <WorkflowActions
            workspaceSlug={workspaceSlug}
            updateId={update.id}
            status={update.status}
            trashed={update.trashed}
            transitions={permissions.transitions}
            canTrash={permissions.trash}
            canUntrash={permissions.untrash}
            canDuplicate={permissions.duplicate}
            hasUnpublishedChanges={hasUnpublishedChanges}
            blocked={saveState.kind === "invalid" || issues.length > 0}
            scheduledFor={update.scheduledFor}
            timezone={timezone}
            liveUrl={liveUrl}
            emailAudience={willEmail(email) ? email.audience : 0}
            beforeAction={canEdit ? flush : async () => {}}
          />
        </div>
      </div>

      {saveState.kind === "error" && !saveState.field ? (
        <div role="alert" className="border-b bg-danger-subtle px-4 py-2 text-sm text-danger-subtle-fg">
          {saveState.message}
        </div>
      ) : null}
      {update.trashed ? (
        <p className="border-b bg-danger-subtle px-4 py-2 text-sm text-danger-subtle-fg">
          This update is in the trash. Restore it to edit it again; otherwise it is deleted 30 days after it was trashed.
        </p>
      ) : update.status === "archived" ? (
        <p className="border-b bg-subtle px-4 py-2 text-sm text-fg-muted">This update is archived. Restore it to a draft to edit it.</p>
      ) : update.status === "scheduled" && update.scheduledFor ? (
        <p className="border-b bg-warning-subtle px-4 py-2 text-sm text-warning-subtle-fg">
          Goes live {formatInZone(update.scheduledFor, timezone)}. Edits until then are included.
        </p>
      ) : update.status === "in_review" ? (
        <p className="border-b bg-accent-subtle px-4 py-2 text-sm text-accent-subtle-fg">
          {permissions.transitions.includes("publish") ? "Waiting for your review." : "Submitted for review. An admin will publish or send it back."}
        </p>
      ) : null}
      {update.reviewNote && update.status === "draft" ? (
        <div role="note" className="flex gap-2 border-b bg-warning-subtle px-4 py-2.5 text-sm text-warning-subtle-fg">
          <MessageSquareWarning className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="flex flex-col gap-0.5">
            <p className="font-medium">Changes requested</p>
            <p className="whitespace-pre-wrap">{update.reviewNote}</p>
          </div>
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
                uploadImage={uploadContentImage}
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

        <aside className="flex flex-col gap-5 rounded-lg border bg-surface p-4 lg:sticky lg:top-16 lg:w-80 lg:shrink-0">
          <h2 className="text-sm font-semibold">Details</h2>
          <Field>
            <Label htmlFor="update-product">Product</Label>
            <Select value={details.productId} onValueChange={(value) => setDetail("productId", value)} disabled={!canEdit}>
              <SelectTrigger id="update-product">
                <SelectValue>{products.find((product) => product.id === details.productId)?.name}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {products.map((product) => (
                  <SelectItem key={product.id} value={product.id}>
                    {product.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <Label htmlFor="update-category">Category</Label>
            <Select value={details.categoryId ?? NONE} onValueChange={(value) => setDetail("categoryId", value === NONE ? null : value)} disabled={!canEdit}>
              <SelectTrigger id="update-category">
                <SelectValue>{selectedCategory ? <CategoryLabel name={selectedCategory.name} color={selectedCategory.color} /> : "No category"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No category</SelectItem>
                {categories.map((category) => (
                  <SelectItem key={category.id} value={category.id}>
                    <CategoryLabel name={category.name} color={category.color} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <Label htmlFor="update-tags">Tags</Label>
            <TagInput
              id="update-tags"
              value={details.tags}
              onChange={(tags) => setDetail("tags", tags)}
              suggestions={tagSuggestions}
              disabled={!canEdit}
              describedBy="update-tags-hint"
            />
            <FieldHint id="update-tags-hint">Press Enter or comma to add. Up to 20.</FieldHint>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field>
              <Label htmlFor="update-version">Version</Label>
              <Input
                id="update-version"
                value={details.version}
                maxLength={40}
                readOnly={!canEdit}
                placeholder="2.4.0"
                className="font-mono text-sm"
                onChange={(event) => setDetail("version", event.target.value)}
              />
            </Field>
            <Field>
              <Label htmlFor="update-release-date">Release date</Label>
              <Input
                id="update-release-date"
                type="date"
                value={details.releaseDate}
                readOnly={!canEdit}
                onChange={(event) => setDetail("releaseDate", event.target.value)}
              />
            </Field>
          </div>
          <Field>
            <Label htmlFor="update-author">Author</Label>
            <Select value={details.authorId ?? NONE} onValueChange={(value) => setDetail("authorId", value === NONE ? null : value)} disabled={!canEdit}>
              <SelectTrigger id="update-author">
                <SelectValue>{authors.find((author) => author.id === details.authorId)?.name ?? "No author"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No author</SelectItem>
                {authors.map((author) => (
                  <SelectItem key={author.id} value={author.id}>
                    {author.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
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
          <EmailPanel workspaceSlug={workspaceSlug} updateId={update.id} email={email} live={isPublished} canEdit={canEdit} canManageSettings={canManageSettings} beforeTest={canEdit ? flush : async () => {}} />
          <dl className="flex flex-col gap-3 border-t pt-4 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-fg-muted">First published</dt>
              <dd className="tabular-nums">{update.publishedAt ? formatDate(update.publishedAt) : "Not yet"}</dd>
            </div>
            {update.source ? (
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-fg-muted">Drafted from</dt>
                <dd className="flex min-w-0 flex-col items-end text-right">
                  <a href={update.source.url} target="_blank" rel="noreferrer" className="break-words text-accent-text hover:underline">
                    {update.source.kind === "github_release" ? "Release" : "Pull request"} {update.source.reference}
                  </a>
                  <span className="text-xs break-all text-fg-subtle">{update.source.repository}</span>
                  {update.source.commitSha ? <span className="font-mono text-xs text-fg-subtle">{update.source.commitSha.slice(0, 7)}</span> : null}
                </dd>
              </div>
            ) : null}
            {requireReview ? (
              <div className="flex justify-between gap-3">
                <dt className="text-fg-muted">Review</dt>
                <dd>Required before publishing</dd>
              </div>
            ) : null}
          </dl>
        </aside>
      </div>

      <HistoryDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        revisions={revisions}
        workspaceSlug={workspaceSlug}
        updateId={update.id}
        canRestore={canEdit}
        beforeRestore={flush}
        onRestored={(snapshot) => {
          applySnapshot(snapshot);
          setSaveState({ kind: "saved", at: new Date().toISOString() });
        }}
      />
    </div>
  );
}
