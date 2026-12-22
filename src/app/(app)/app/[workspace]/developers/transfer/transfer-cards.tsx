"use client";

import { Download, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { applyImportAction, previewImportAction, requestImportUploadAction } from "@/app/(app)/app/developer-actions";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/feedback";
import { Field, FieldError, Label } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const ALL = "all";

export function ExportCard({ workspaceSlug, products }: { workspaceSlug: string; products: { name: string; slug: string }[] }) {
  const [product, setProduct] = useState(ALL);
  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-sm font-semibold">Export</h2>
        <p className="text-sm text-fg-muted">A zip with every update as an .mdx file, drafts included, and the images they use.</p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field className="sm:w-64">
          <Label htmlFor="export-product">What to export</Label>
          <Select value={product} onValueChange={setProduct}>
            <SelectTrigger id="export-product">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>The whole workspace</SelectItem>
              {products.map((item) => (
                <SelectItem key={item.slug} value={item.slug}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <a download href={`/app/${workspaceSlug}/developers/export${product === ALL ? "" : `?product=${encodeURIComponent(product)}`}`} className={buttonClasses({ variant: "secondary", className: "w-fit" })}>
          <Download aria-hidden /> Download zip
        </a>
      </div>
    </Card>
  );
}

type Conflict = "skip" | "update";
type Report = Extract<Awaited<ReturnType<typeof previewImportAction>>, { ok: true }>["data"];
type Action = Report["files"][number]["action"];
type Phase = { kind: "choose" } | { kind: "review"; name: string; stagingKey: string; report: Report } | { kind: "done"; report: Report };

const BEFORE: { [K in Action]: { label: string; tone: BadgeTone } } = {
  create: { label: "New", tone: "success" },
  update: { label: "Replace", tone: "accent" },
  skip: { label: "Skip", tone: "neutral" },
  error: { label: "Problem", tone: "danger" },
};
const AFTER: { [K in Action]: string } = { create: "Imported", update: "Replaced", skip: "Skipped", error: "Not imported" };

const count = (report: Report, action: Action) => report.files.filter((file) => file.action === action).length;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function ReportList({ report, done }: { report: Report; done: boolean }) {
  return (
    <ul className="flex max-h-96 flex-col divide-y overflow-y-auto rounded-md border" tabIndex={0} aria-label="Files">
      {report.files.map((file) => (
        <li key={file.file} className="flex flex-col gap-1 px-3 py-2.5 text-sm">
          <div className="flex items-start justify-between gap-3">
            <span className="flex min-w-0 flex-col">
              <span className="font-mono text-xs break-all">{file.file}</span>
              {file.title ? <span className="break-words text-fg-muted">{file.title}</span> : null}
            </span>
            <Badge tone={BEFORE[file.action].tone}>{done ? AFTER[file.action] : BEFORE[file.action].label}</Badge>
          </div>
          {file.issues.map((issue, index) => (
            <p key={index} className="text-xs break-words text-danger-text">
              {issue.line ? `Line ${issue.line}: ` : ""}
              {issue.message}
            </p>
          ))}
          {file.notes.map((note) => (
            <p key={note} className="text-xs text-fg-muted">
              {note}
            </p>
          ))}
        </li>
      ))}
    </ul>
  );
}

export function ImportCard({ workspaceSlug }: { workspaceSlug: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "choose" });
  const [conflict, setConflict] = useState<Conflict>("skip");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function check(stagingKey: string, name: string, choice: Conflict) {
    setBusy("Checking files");
    const result = await previewImportAction(workspaceSlug, stagingKey, choice);
    setBusy(null);
    if (!result.ok) return setError(result.error);
    setPhase({ kind: "review", name, stagingKey, report: result.data });
  }

  async function choose(file: File) {
    setError(null);
    setBusy("Uploading");
    const grant = await requestImportUploadAction(workspaceSlug, file.size);
    if (!grant.ok) {
      setBusy(null);
      return setError(grant.error);
    }
    const sent = await fetch(grant.data.uploadUrl, { method: "PUT", body: file, headers: { "content-type": "application/zip" } }).catch(() => null);
    if (!sent?.ok) {
      setBusy(null);
      return setError("The upload failed. Try again.");
    }
    await check(grant.data.stagingKey, file.name, conflict);
  }

  async function apply() {
    if (phase.kind !== "review") return;
    setError(null);
    setBusy("Importing");
    const result = await applyImportAction(workspaceSlug, phase.stagingKey, conflict);
    setBusy(null);
    if (!result.ok) return setError(result.error);
    setPhase({ kind: "done", report: result.data });
  }

  const reset = () => {
    setError(null);
    setPhase({ kind: "choose" });
  };
  const report = phase.kind === "choose" ? null : phase.report;
  const writes = report ? count(report, "create") + count(report, "update") : 0;
  const added = report ? [["products", report.newProducts], ["categories", report.newCategories], ["collections", report.newCollections]].filter(([, names]) => names.length) : [];

  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-sm font-semibold">Import</h2>
        <p className="text-sm text-fg-muted">A zip of .mdx files, from Moult or your own. You see what will happen to each file before anything changes. Published files go live right away.</p>
      </div>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        aria-label="Zip file"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void choose(file);
        }}
      />
      {phase.kind === "choose" ? (
        <Button variant="secondary" className="w-fit" loading={busy !== null} onClick={() => input.current?.click()}>
          <Upload aria-hidden /> {busy ?? "Choose zip"}
        </Button>
      ) : null}
      {report ? (
        <div className="flex flex-col gap-4">
          <p role="status" className="text-sm font-medium">
            {phase.kind === "done"
              ? `Done. ${plural(count(report, "create"), "update")} imported, ${count(report, "update")} replaced, ${count(report, "skip")} skipped, ${count(report, "error")} not imported.`
              : `${phase.kind === "review" ? `${phase.name}: ` : ""}${count(report, "create")} new, ${count(report, "update")} to replace, ${count(report, "skip")} to skip, ${plural(count(report, "error"), "problem")}.`}
          </p>
          {phase.kind === "review" ? (
            <Field className="sm:w-80">
              <Label htmlFor="import-conflict">When an update with the same address exists</Label>
              <Select
                value={conflict}
                disabled={busy !== null}
                onValueChange={(value) => {
                  setConflict(value as Conflict);
                  void check(phase.stagingKey, phase.name, value as Conflict);
                }}
              >
                <SelectTrigger id="import-conflict">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="skip">Keep it and skip the file</SelectItem>
                  <SelectItem value="update">Replace it with the file</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          ) : null}
          <ReportList report={report} done={phase.kind === "done"} />
          {added.map(([label, names]) => (
            <p key={String(label)} className="text-sm text-fg-muted">
              {phase.kind === "done" ? "Created" : "Creates"} {label}: {(names as string[]).join(", ")}
            </p>
          ))}
          <div className="flex gap-2">
            {phase.kind === "review" ? (
              <Button variant="primary" loading={busy !== null} disabled={!writes} onClick={apply}>
                {busy ?? (writes ? `Import ${plural(writes, "file")}` : "Nothing to import")}
              </Button>
            ) : null}
            <Button variant="ghost" disabled={busy !== null} onClick={reset}>
              {phase.kind === "done" ? "Import another" : "Cancel"}
            </Button>
          </div>
        </div>
      ) : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </Card>
  );
}
