"use client";

import { LoaderCircle, Sparkles, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { DiffView } from "@/components/updates/diff-view";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Field, FieldError, FieldHint, Label, Textarea } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LANGUAGES, MAX_NOTES, type AiEvent, type AiRequest, type Language, type Suggestion } from "@/lib/ai";
import { diffLines } from "@/lib/diff";

/** What to ask for, what it is compared with, and what a person can do with the answer. */
export type SuggestionTask = {
  title: string;
  before: Suggestion;
  actions: { label: string; /** Resolves to a message when it did not work. */ run: (generationId: string, accepted: Suggestion) => Promise<string | null> }[];
} & (
  | { needs?: undefined; request: AiRequest }
  | { needs: "notes"; request: (notes: string) => AiRequest }
  | { needs: "language"; request: (language: Language) => AiRequest }
);

type Phase =
  | { kind: "form" }
  | { kind: "running"; text: string }
  | { kind: "review"; generationId: string; suggestion: Suggestion }
  | { kind: "error"; message: string };

type Open = { id: number; task: SuggestionTask; phase: Phase; request: AiRequest | null };

/** Runs one suggestion at a time and holds what the dialog shows. */
export function useSuggestion(workspaceSlug: string) {
  const [current, setCurrent] = useState<Open | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const idRef = useRef(0);

  useEffect(() => () => abortRef.current?.abort(), []);

  const start = useCallback(
    async (request: AiRequest) => {
      abortRef.current?.abort();
      const abort = new AbortController();
      abortRef.current = abort;
      const show = (phase: Phase) => {
        if (!abort.signal.aborted) setCurrent((open) => open && { ...open, phase, request });
      };
      show({ kind: "running", text: "" });
      try {
        const response = await fetch(`/api/ai/${workspaceSlug}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request), signal: abort.signal });
        if (!response.ok || !response.body) {
          const { error } = (await response.json().catch(() => ({}))) as { error?: string };
          show({ kind: "error", message: error ?? "Something went wrong. Try again." });
          return;
        }
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        let ended = false;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += value;
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            const event = JSON.parse(line) as AiEvent;
            if (event.type === "partial") show({ kind: "running", text: event.text });
            else {
              ended = true;
              show(event.type === "done" ? { kind: "review", generationId: event.generationId, suggestion: event.suggestion } : { kind: "error", message: event.message });
            }
          }
        }
        if (!ended) show({ kind: "error", message: "The answer stopped early. Try again." });
      } catch {
        show({ kind: "error", message: "Could not reach the server. Try again." });
      }
    },
    [workspaceSlug],
  );

  const open = useCallback(
    (task: SuggestionTask) => {
      idRef.current += 1;
      setCurrent({ id: idRef.current, task, phase: { kind: "form" }, request: null });
      if (!task.needs) void start(task.request);
    },
    [start],
  );

  const close = useCallback(() => {
    abortRef.current?.abort();
    setCurrent(null);
  }, []);

  return { current, open, close, start };
}

export function SuggestionDialog({ ai }: { ai: ReturnType<typeof useSuggestion> }) {
  const { current, close, start } = ai;
  if (!current) return null;
  const { task, phase, request } = current;
  return (
    <Dialog open onOpenChange={(value) => (value ? undefined : close())}>
      <DialogContent className="max-w-3xl">
        <DialogHeader title={task.title} description="AI can be wrong. Check it before you use it. Nothing changes until you do, and nothing is published." />
        {phase.kind === "form" ? <InputForm task={task} onStart={start} onCancel={close} /> : null}
        {phase.kind === "running" ? (
          <>
            <div role="region" aria-label="Text so far" tabIndex={0} className="h-80 overflow-y-auto rounded-md border bg-subtle px-3 py-2 text-sm break-words whitespace-pre-wrap">
              {phase.text}
            </div>
            <DialogFooter className="sm:items-center">
              <span role="status" className="flex items-center gap-2 text-sm text-fg-muted sm:mr-auto">
                <LoaderCircle aria-hidden className="size-4 animate-spin" /> Writing
              </span>
              <Button onClick={close}>
                <Square aria-hidden /> Stop
              </Button>
            </DialogFooter>
          </>
        ) : null}
        {phase.kind === "error" ? (
          <>
            <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-subtle-fg">
              {phase.message}
            </p>
            <DialogFooter>
              <Button onClick={close}>Close</Button>
              {request ? (
                <Button variant="primary" onClick={() => void start(request)}>
                  Try again
                </Button>
              ) : null}
            </DialogFooter>
          </>
        ) : null}
        {phase.kind === "review" ? <Review key={phase.generationId} task={task} generationId={phase.generationId} suggestion={phase.suggestion} onClose={close} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function InputForm({ task, onStart, onCancel }: { task: SuggestionTask; onStart: (request: AiRequest) => void; onCancel: () => void }) {
  const [language, setLanguage] = useState<Language>("Spanish");
  if (!task.needs) return null;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (task.needs === "language") onStart(task.request(language));
    else onStart(task.request(String(new FormData(event.currentTarget).get("notes"))));
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {task.needs === "notes" ? (
        <Field>
          <Label htmlFor="ai-notes">Notes to work from</Label>
          <Textarea id="ai-notes" name="notes" rows={10} required minLength={20} maxLength={MAX_NOTES} autoFocus aria-describedby="ai-notes-hint" />
          <FieldHint id="ai-notes-hint">Commit messages, a ticket, a spec: anything that says what changed.</FieldHint>
        </Field>
      ) : (
        <Field>
          <Label htmlFor="ai-language">Language</Label>
          <Select value={language} onValueChange={(value) => setLanguage(value as Language)}>
            <SelectTrigger id="ai-language">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LANGUAGES.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
      <DialogFooter>
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="primary">
          <Sparkles aria-hidden /> {task.needs === "notes" ? "Write a draft" : "Translate"}
        </Button>
      </DialogFooter>
    </form>
  );
}

const Change = ({ from, to }: { from?: string; to: string }) => (
  <p className="text-sm break-words">
    {from ? (
      <>
        <del className="text-danger-text">{from}</del> <span aria-hidden>→</span>{" "}
      </>
    ) : null}
    <ins className="text-success-subtle-fg no-underline">{to}</ins>
  </p>
);

type FieldName = keyof Suggestion;

function changesIn(before: Suggestion, after: Suggestion) {
  const out: { name: FieldName; label: string; view: ReactNode }[] = [];
  if (after.title && after.title !== before.title) out.push({ name: "title", label: "Title", view: <Change from={before.title} to={after.title} /> });
  if (after.summary && after.summary !== before.summary) out.push({ name: "summary", label: "Summary", view: <Change from={before.summary} to={after.summary} /> });
  if (after.content && after.content.trim() !== before.content?.trim()) {
    const lines = diffLines(before.content ?? "", after.content);
    out.push({
      name: "content",
      label: "Content",
      view: (
        <div role="region" aria-label="Changes to the content" tabIndex={0} className="max-h-80 overflow-auto rounded-md border">
          <DiffView lines={before.content?.trim() ? lines : lines.filter((line) => line.type === "add")} />
        </div>
      ),
    });
  }
  if (after.category && after.category.id !== before.category?.id) out.push({ name: "category", label: "Category", view: <Change from={before.category?.name} to={after.category.name} /> });
  const added = after.tags?.filter((tag) => !before.tags?.includes(tag)) ?? [];
  if (added.length) out.push({ name: "tags", label: "Tags to add", view: <Change to={added.join(", ")} /> });
  return out;
}

/** The suggestion beside what is there now. Each part can be left out. */
function Review({ task, generationId, suggestion, onClose }: { task: SuggestionTask; generationId: string; suggestion: Suggestion; onClose: () => void }) {
  const changes = changesIn(task.before, suggestion);
  const [left, setLeft] = useState<ReadonlySet<FieldName>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!changes.length) {
    return (
      <>
        <p className="text-sm text-fg-muted">The suggestion is the same as what you have.</p>
        <DialogFooter>
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </>
    );
  }
  const accepted: Suggestion = Object.fromEntries(changes.filter(({ name }) => !left.has(name)).map(({ name }) => [name, suggestion[name]]));
  const nothing = !Object.keys(accepted).length;
  return (
    <>
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
        {changes.map(({ name, label, view }) => (
          <section key={name} aria-label={label} className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              {changes.length > 1 ? (
                <Checkbox
                  id={`ai-use-${name}`}
                  checked={!left.has(name)}
                  onCheckedChange={(value) =>
                    setLeft((current) => {
                      const next = new Set(current);
                      if (value === true) next.delete(name);
                      else next.add(name);
                      return next;
                    })
                  }
                />
              ) : null}
              <Label htmlFor={changes.length > 1 ? `ai-use-${name}` : undefined}>{label}</Label>
            </div>
            {view}
          </section>
        ))}
      </div>
      {error ? <FieldError role="alert">{error}</FieldError> : null}
      <DialogFooter>
        <Button disabled={Boolean(busy)} onClick={onClose}>
          Discard
        </Button>
        {[...task.actions].reverse().map(({ label, run }) => (
          <Button
            key={label}
            variant={label === task.actions[0].label ? "primary" : "secondary"}
            loading={busy === label}
            disabled={nothing || Boolean(busy)}
            onClick={async () => {
              setBusy(label);
              setError(null);
              const problem = await run(generationId, accepted).catch(() => "Could not reach the server. Try again.");
              setBusy(null);
              if (problem) setError(problem);
              else onClose();
            }}
          >
            {label}
          </Button>
        ))}
      </DialogFooter>
    </>
  );
}
