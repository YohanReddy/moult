"use client";

import type { Editor, JSONContent } from "@tiptap/core";
import { ArrowLeft, Check, CircleAlert, Eye, History, LoaderCircle, MessageSquareWarning, Sparkles } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { SimilarUpdates } from "@/components/ai/similar-updates";
import { SuggestionDialog, useSuggestion, type SuggestionTask } from "@/components/ai/suggestion";
import { usePageCommands } from "@/components/app-shell/page-commands";
import { VisualEditor } from "@/components/editor/visual-editor";
import { CategoryLabel } from "@/components/updates/category-badge";
import { StatusBadge } from "@/components/updates/status-badge";
import { TagInput } from "@/components/updates/tag-input";
import { uploadImage } from "@/components/uploads/upload-image";
import { Button, buttonClasses } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SELECTION_EDITS, type SelectionEdit, type Suggestion } from "@/lib/ai";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { parseMdx, stringifyMdx, type MdxIssue } from "@moult/mdx";
import { mdastToTiptap, tiptapToMdast } from "@moult/mdx/tiptap";
import { slugify } from "@/lib/slug";
import { formatInZone } from "@/lib/timezone";
import type { Transition, UpdateStatus } from "@/lib/workflow";
import { applySuggestionAction, draftFromSuggestionAction } from "../../../ai-actions";
import { saveDraftAction } from "../../../update-actions";
import { StatsPanel, type UpdateStats } from "./stats-panel";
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

/** Detail controls read as plain values until they are hovered or focused. */
const quiet = "border-transparent bg-transparent px-2 hover:border-transparent hover:bg-subtle disabled:bg-transparent disabled:text-fg-muted";

function Property({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <Label htmlFor={id} className="flex min-h-8 w-24 shrink-0 items-center font-normal text-fg-muted">
        {label}
      </Label>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

type Snapshot = { title: string; summary: string; contentMdx: string };

type SaveState =
  | { kind: "saved"; at: string }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "invalid"; issues: MdxIssue[] }
  | { kind: "error"; message: string; field?: string };

const AUTOSAVE_DELAY_MS = 800;

const AI_TASKS = {
  draft: "Draft from notes",
  rewrite: "Rewrite in our voice",
  title_summary: "Suggest a title and summary",
  classify: "Suggest a category and tags",
  translate: "Translate",
} as const;
type AiTask = keyof typeof AI_TASKS;
const aiTasks = Object.keys(AI_TASKS) as AiTask[];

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
  stats,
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
  permissions: { edit: boolean; /** AI is on and this person may use it. */ ai: boolean; trash: boolean; untrash: boolean; duplicate: boolean; transitions: Transition[] };
  update: UpdateProps;
  email: EmailState;
  stats: UpdateStats;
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
  // Next.js keeps the page you came from in the document, hidden. Ids must differ between two editors.
  const fieldId = (name: string) => `update-${name}-${update.id}`;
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
  // Changes only with a save, unlike the save state.
  const [savedAt, setSavedAt] = useState(update.updatedAt);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [toolbarSlot, setToolbarSlot] = useState<HTMLDivElement | null>(null);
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
  // The version the server has. AI works from what is saved.
  const savedVersionRef = useRef(0);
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
        savedVersionRef.current = version;
        setLastSaved({ title: input.title, summary: input.summary, contentMdx: result.data.mdx });
        setSavedAt(result.data.savedAt);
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

  /* ---------------------------------------------------------------- AI */

  const ai = useSuggestion(workspaceSlug);
  const { open: openSuggestion } = ai;

  /** Puts accepted text into the update on the server, then shows it here. */
  const applyText = async (generationId: string, accepted: Suggestion) => {
    const { title: newTitle, summary: newSummary, content } = accepted;
    const result = await applySuggestionAction(workspaceSlug, update.id, { generationId, title: newTitle, summary: newSummary, contentMdx: content });
    if (!result.ok) return result.error;
    applySnapshot({ ...result.data, title: result.data.title === "Untitled update" ? "" : result.data.title });
    setSaveState({ kind: "saved", at: result.data.savedAt });
    setSavedAt(result.data.savedAt);
    if (newTitle && slugFollowsTitle && slugify(newTitle)) {
      setSlug(slugify(newTitle));
      fieldsRef.current.slug = slugify(newTitle);
      markDirty();
    }
    // History, and the offer to rewrite, come from the server.
    router.refresh();
    toast.success("Suggestion applied. The text it replaced is in History.");
    return null;
  };

  const suggestFor = async (build: () => SuggestionTask | null) => {
    if (issues.length) {
      toast.error("Fix the problems in the content first.");
      return;
    }
    await flush();
    if (savedVersionRef.current !== versionRef.current) {
      toast.error("Your changes could not be saved, so AI cannot see them yet.");
      return;
    }
    const task = build();
    if (task) openSuggestion(task);
  };

  const whole = () => ({ title: fieldsRef.current.title, summary: fieldsRef.current.summary, content: mdxRef.current });

  const buildTask = (kind: AiTask): SuggestionTask => {
    const title = AI_TASKS[kind];
    const updateId = update.id;
    const before = whole();
    const actions = [{ label: "Use this", run: applyText }];
    switch (kind) {
      case "draft":
        return { title, needs: "notes", request: (notes) => ({ feature: "draft", updateId, notes }), before, actions };
      case "rewrite":
      case "title_summary":
        return { title, request: { feature: kind, updateId }, before, actions };
      case "classify":
        return {
          title,
          request: { feature: "classify", updateId },
          before: { category: selectedCategory ? { id: selectedCategory.id, name: selectedCategory.name } : null, tags: details.tags },
          actions: [
            {
              label: "Use this",
              run: async (_, { category, tags }) => {
                if (category) setDetail("categoryId", category.id);
                if (tags) setDetail("tags", [...new Set([...details.tags, ...tags])].slice(0, 20));
                return null;
              },
            },
          ],
        };
      case "translate":
        return {
          title,
          needs: "language",
          request: (language) => ({ feature: "translate", updateId, language }),
          before,
          actions: [
            {
              label: "Save as a new draft",
              run: async (generationId, accepted) => {
                const result = await draftFromSuggestionAction(
                  workspaceSlug,
                  { generationId, title: accepted.title ?? (before.title || "Untitled update"), summary: accepted.summary, contentMdx: accepted.content ?? before.content },
                  updateId,
                );
                if (!result.ok) return result.error;
                router.push(result.data);
                return null;
              },
            },
            { label: "Replace this text", run: applyText },
          ],
        };
    }
  };
  const startTask = (kind: AiTask) => suggestFor(() => buildTask(kind));

  const rewriteSource = () =>
    suggestFor(() => ({ title: "Rewrite for customers", request: { feature: "rewrite_source", updateId: update.id }, before: whole(), actions: [{ label: "Use this", run: applyText }] }));

  /** Works on whole paragraphs, so lists, quotes and callouts keep their shape. */
  const editSelection = (edit: SelectionEdit) =>
    suggestFor(() => {
      const editor = editorRef.current;
      if (!editor) return null;
      const { from, to } = editor.state.selection;
      const blocks = (editor.getJSON().content ?? []) as JSONContent[];
      const picked: number[] = [];
      editor.state.doc.forEach((node, offset, index) => {
        if (offset < to && offset + node.nodeSize > from) picked.push(index);
      });
      if (!picked.length) return null;
      const [first, last] = [picked[0], picked[picked.length - 1]];
      const toMdx = (content: JSONContent[]) => stringifyMdx(tiptapToMdast({ type: "doc", content }));
      const passage = toMdx(blocks.slice(first, last + 1));
      return {
        title: SELECTION_EDITS[edit],
        request: { feature: "selection", updateId: update.id, edit, text: passage },
        before: { content: passage },
        actions: [
          {
            label: "Use this",
            run: async (generationId, { content = "" }) => {
              const parsed = parseMdx(content);
              if (!parsed.ok) return "This suggestion cannot be used. Try again.";
              const next = toMdx([...blocks.slice(0, first), ...(mdastToTiptap(parsed.tree).content ?? []), ...blocks.slice(last + 1)]);
              return applyText(generationId, { content: next });
            },
          },
        ],
      };
    });

  // The command menu and the editor keep one function each; it always runs the latest version.
  const latestRef = useRef({ startTask, editSelection });
  useEffect(() => {
    latestRef.current = { startTask, editSelection };
  });
  const onEditSelection = useCallback((edit: SelectionEdit) => void latestRef.current.editSelection(edit), []);
  usePageCommands(
    useMemo(
      () => (permissions.ai ? { heading: "Write with AI", commands: aiTasks.map((kind) => ({ label: AI_TASKS[kind], run: () => void latestRef.current.startTask(kind) })) } : null),
      [permissions.ai],
    ),
  );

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
    <div className="flex flex-col lg:min-h-dvh">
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

      {permissions.ai && update.source && update.status === "draft" && !revisions.some((revision) => revision.source === "ai") ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-accent-subtle px-4 py-2 text-sm text-accent-subtle-fg">
          <p>Drafted from {update.source.kind === "github_release" ? "release" : "pull request"} {update.source.reference}, in its own words.</p>
          <Button size="sm" onClick={() => void rewriteSource()}>
            <Sparkles aria-hidden /> Rewrite with AI
          </Button>
        </div>
      ) : null}

      <div className="flex flex-1 flex-col lg:flex-row">
        <div className="flex min-w-0 flex-1 flex-col bg-surface">
          <div className="z-10 flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-surface px-3 py-1.5 sm:px-4 lg:sticky lg:top-12">
            <div ref={setToolbarSlot} hidden={mode !== "visual"} className="min-w-0" />
            {mode === "source" ? <span className="text-xs text-fg-subtle">Changes validate as you type</span> : null}
            <div className="ml-auto flex items-center gap-2">
              {permissions.ai ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm">
                      <Sparkles aria-hidden /> Write with AI
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-60">
                    {aiTasks.map((kind) => (
                      <DropdownMenuItem key={kind} onSelect={() => void startTask(kind)}>
                        {AI_TASKS[kind]}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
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
            </div>
          </div>
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 pt-8 sm:px-8 lg:pt-10">
            <label htmlFor={fieldId("title")} className="sr-only">
              Title
            </label>
            <textarea
              id={fieldId("title")}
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

            {permissions.ai && (update.status === "draft" || update.status === "in_review") ? <SimilarUpdates workspaceSlug={workspaceSlug} updateId={update.id} savedAt={savedAt} /> : null}
          </div>

          <div hidden={mode !== "visual"}>
            <VisualEditor
              initialContent={initialDoc}
              editable={canEdit}
              toolbarSlot={toolbarSlot}
              className="mx-auto max-w-3xl"
              onChange={onVisualChange}
              onReady={onEditorReady}
              uploadImage={uploadContentImage}
              onEditSelection={permissions.ai ? onEditSelection : undefined}
            />
          </div>
          {mode === "source" ? (
            <div className="mt-6 border-t">
              <SourceEditor value={source} onChange={onSourceChange} issues={issues} readOnly={!canEdit} />
            </div>
          ) : null}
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

        <aside className="border-t lg:w-80 lg:shrink-0 lg:border-t-0 lg:border-l">
          <div className="flex flex-col gap-5 p-4 lg:sticky lg:top-12">
            <h2 className="text-sm font-semibold">Details</h2>
            <div className="flex flex-col gap-1">
              <Property id={fieldId("product")} label="Product">
                <Select value={details.productId} onValueChange={(value) => setDetail("productId", value)} disabled={!canEdit}>
                  <SelectTrigger id={fieldId("product")} className={quiet}>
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
              </Property>
              <Property id={fieldId("category")} label="Category">
                <Select value={details.categoryId ?? NONE} onValueChange={(value) => setDetail("categoryId", value === NONE ? null : value)} disabled={!canEdit}>
                  <SelectTrigger id={fieldId("category")} className={quiet}>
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
              </Property>
              <Property id={fieldId("tags")} label="Tags">
                <TagInput
                  id={fieldId("tags")}
                  value={details.tags}
                  onChange={(tags) => setDetail("tags", tags)}
                  suggestions={tagSuggestions}
                  disabled={!canEdit}
                  className={quiet}
                  describedBy={fieldId("tags-hint")}
                />
                <FieldHint id={fieldId("tags-hint")} className="sr-only">Press Enter or comma to add. Up to 20.</FieldHint>
              </Property>
              <Property id={fieldId("version")} label="Version">
                <Input
                  id={fieldId("version")}
                  value={details.version}
                  maxLength={40}
                  readOnly={!canEdit}
                  placeholder="Add a version"
                  className={cn(quiet, "font-mono")}
                  onChange={(event) => setDetail("version", event.target.value)}
                />
              </Property>
              <Property id={fieldId("release-date")} label="Release date">
                <Input
                  id={fieldId("release-date")}
                  type="date"
                  className={quiet}
                  value={details.releaseDate}
                  readOnly={!canEdit}
                  onChange={(event) => setDetail("releaseDate", event.target.value)}
                />
              </Property>
              <Property id={fieldId("author")} label="Author">
                <Select value={details.authorId ?? NONE} onValueChange={(value) => setDetail("authorId", value === NONE ? null : value)} disabled={!canEdit}>
                  <SelectTrigger id={fieldId("author")} className={quiet}>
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
              </Property>
            </div>
            <Field>
              <Label htmlFor={fieldId("slug")}>Address</Label>
              <Input
                id={fieldId("slug")}
                value={slug}
                readOnly={!canEdit}
                spellCheck={false}
                autoCapitalize="off"
                aria-invalid={slugError ? true : undefined}
                aria-describedby={fieldId("slug-hint")}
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
                <FieldError id={fieldId("slug-hint")}>{slugError}</FieldError>
              ) : (
                <FieldHint id={fieldId("slug-hint")}>
                  <span className="break-all">
                    {siteUrl.replace(/^https?:\/\//, "")}/{slug}
                  </span>
                  {isPublished ? ". Changing it breaks links people already shared." : null}
                </FieldHint>
              )}
            </Field>
            <Field>
              <Label htmlFor={fieldId("summary")}>Summary</Label>
              <Textarea
                id={fieldId("summary")}
                rows={3}
                maxLength={400}
                value={summary}
                readOnly={!canEdit}
                aria-describedby={fieldId("summary-hint")}
                onChange={(event) => {
                  setSummary(event.target.value);
                  fieldsRef.current.summary = event.target.value;
                  markDirty();
                }}
              />
              <FieldHint id={fieldId("summary-hint")}>Shown in search results and link previews.</FieldHint>
            </Field>
            <EmailPanel workspaceSlug={workspaceSlug} updateId={update.id} email={email} live={isPublished} canEdit={canEdit} canManageSettings={canManageSettings} beforeTest={canEdit ? flush : async () => {}} />
            <StatsPanel stats={stats} live={isPublished} />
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
          </div>
        </aside>
      </div>

      <SuggestionDialog ai={ai} />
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
