"use client";

import MonacoEditor, { loader, type Monaco } from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import { useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/feedback";
import type { MdxIssue } from "@moult/mdx";

let monacoReady: Promise<void> | null = null;

/**
 * Loads Monaco from our own bundle instead of a CDN, with only the Markdown language registered.
 * The editor worker is bundled too, so the dashboard never fetches code from third parties.
 */
function loadMonaco() {
  monacoReady ??= (async () => {
    (self as unknown as { MonacoEnvironment: object }).MonacoEnvironment = {
      getWorker: () => new Worker(new URL("monaco-editor/editor/editor.worker.start", import.meta.url), { type: "module" }),
    };
    const monaco = await import("monaco-editor/editor/editor.api");
    await import("monaco-editor/languages/definitions/markdown/register");
    loader.config({ monaco });
  })();
  return monacoReady;
}

/** Reads a color token as #rrggbb. Monaco rejects shorthand like #fff, which CSS minifiers produce. */
function cssVar(name: string) {
  const context = document.createElement("canvas").getContext("2d");
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!context) return value;
  context.fillStyle = value;
  return context.fillStyle;
}

/** Monaco needs literal colors; read them from the design tokens so both modes match the app. */
function defineTheme(monaco: Monaco) {
  const dark = document.documentElement.classList.contains("dark");
  monaco.editor.defineTheme("moult", {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": cssVar("--surface"),
      "editor.foreground": cssVar("--fg"),
      "editorLineNumber.foreground": cssVar("--fg-faint"),
      "editorLineNumber.activeForeground": cssVar("--fg-subtle"),
      "editor.lineHighlightBackground": cssVar("--subtle"),
      "editorCursor.foreground": cssVar("--accent"),
    },
  });
}

export function SourceEditor({
  value,
  onChange,
  issues,
  readOnly = false,
}: {
  value: string;
  readOnly?: boolean;
  onChange: (value: string) => void;
  issues: MdxIssue[];
}) {
  const [ready, setReady] = useState(false);
  const monacoRef = useRef<Monaco | null>(null);
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadMonaco().then(() => !cancelled && setReady(true));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const monaco = monacoRef.current;
    const model = editorRef.current?.getModel();
    if (!monaco || !model) return;
    monaco.editor.setModelMarkers(
      model,
      "mdx",
      issues.map((issue) => ({
        severity: monaco.MarkerSeverity.Error,
        message: issue.message,
        startLineNumber: issue.line ?? 1,
        endLineNumber: issue.line ?? 1,
        startColumn: 1,
        endColumn: model.getLineMaxColumn(Math.min(issue.line ?? 1, model.getLineCount())),
      })),
    );
  }, [issues, ready]);

  if (!ready) {
    return (
      <div className="flex flex-col gap-3 px-4 py-6 sm:px-8" role="status">
        <span className="sr-only">Loading source editor</span>
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-4 w-3/5" />
      </div>
    );
  }

  return (
    <MonacoEditor
      height="70vh"
      language="markdown"
      theme="moult"
      value={value}
      beforeMount={defineTheme}
      onMount={(instance, monaco) => {
        editorRef.current = instance;
        monacoRef.current = monaco;
        instance.focus();
      }}
      onChange={(next) => onChange(next ?? "")}
      options={{
        ariaLabel: "Update content, MDX source",
        readOnly,
        fontFamily: "var(--font-geist-mono)",
        fontSize: 13,
        lineHeight: 22,
        minimap: { enabled: false },
        wordWrap: "on",
        scrollBeyondLastLine: false,
        renderLineHighlight: "line",
        padding: { top: 16, bottom: 16 },
        tabSize: 2,
        overviewRulerBorder: false,
        stickyScroll: { enabled: false },
      }}
    />
  );
}
