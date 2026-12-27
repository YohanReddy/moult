"use client";

import type { Editor, JSONContent } from "@tiptap/core";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import {
  Bold,
  Code,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Megaphone,
  Minus,
  Quote,
  Sparkles,
  SquareCode,
  type LucideIcon,
} from "lucide-react";
import { memo, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldHint, Input, Label } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipProvider } from "@/components/ui/tooltip";
import { SELECTION_EDITS, type SelectionEdit } from "@/lib/ai";
import { cn } from "@/lib/cn";
import { CALLOUT_TYPES, type CalloutType } from "@moult/mdx";
import { editorExtensions } from "./extensions";

const LINK_PATTERN = /^(https?:\/\/|mailto:|\/(?!\/)|#)/i;
const IMAGE_PATTERN = /^https?:\/\//i;

const calloutLabels: Record<CalloutType, string> = { info: "Info", success: "Success", warning: "Warning", danger: "Danger" };

function ToolbarButton({
  icon: Icon,
  label,
  shortcut,
  active = false,
  disabled = false,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip content={shortcut ? `${label} (${shortcut})` : label}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
        className="aria-pressed:bg-muted aria-pressed:text-fg"
      >
        <Icon aria-hidden />
      </Button>
    </Tooltip>
  );
}

function UrlDialog({
  open,
  onOpenChange,
  kind,
  initial,
  onSubmit,
  onRemove,
  uploadImage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: "link" | "image";
  initial: { url: string; alt?: string };
  onSubmit: (value: { url: string; alt: string }) => void;
  onRemove?: () => void;
  uploadImage?: ImageUploader;
}) {
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState(initial.url);
  const [uploading, setUploading] = useState(false);
  const handle = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const url = String(form.get("url")).trim();
    const pattern = kind === "link" ? LINK_PATTERN : IMAGE_PATTERN;
    if (!pattern.test(url)) {
      setError(
        kind === "link"
          ? "Use an http, https or mailto address, or a path starting with /."
          : "Use an http or https image address.",
      );
      return;
    }
    onSubmit({ url, alt: String(form.get("alt") ?? "").trim() });
    onOpenChange(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setError(null);
        onOpenChange(value);
      }}
    >
      <DialogContent>
        <DialogHeader
          title={kind === "link" ? "Link" : "Insert image"}
          description={kind === "image" && uploadImage ? "Upload a PNG, JPEG, GIF or WebP image, or link one hosted elsewhere." : undefined}
        />
        <form className="flex flex-col gap-4" onSubmit={handle}>
          {kind === "image" && uploadImage ? (
            <Field>
              <Label htmlFor="editor-upload">Upload</Label>
              <Input
                id="editor-upload"
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                disabled={uploading}
                aria-describedby="editor-upload-hint"
                className="h-auto py-1.5 file:mr-3 file:rounded-sm file:border-0 file:bg-muted file:px-2 file:py-1 file:text-sm file:font-medium"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  setUploading(true);
                  setError(null);
                  const result = await uploadImage(file);
                  setUploading(false);
                  if ("error" in result) setError(result.error);
                  else setUrl(result.url);
                }}
              />
              <FieldHint id="editor-upload-hint">{uploading ? "Uploading and checking the image…" : "Up to 5 MB and 6000 pixels on each side."}</FieldHint>
            </Field>
          ) : null}
          <Field>
            <Label htmlFor="editor-url">{kind === "link" ? "Address" : "Image address"}</Label>
            <Input
              id="editor-url"
              name="url"
              type="text"
              inputMode="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              autoFocus
              aria-invalid={error ? true : undefined}
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </Field>
          {kind === "image" ? (
            <Field>
              <Label htmlFor="editor-alt">Alt text</Label>
              <Input id="editor-alt" name="alt" defaultValue={initial.alt} aria-describedby="editor-alt-hint" />
              <FieldHint id="editor-alt-hint">Describe the image for people using screen readers.</FieldHint>
            </Field>
          ) : null}
          <DialogFooter>
            {onRemove ? (
              <Button
                variant="ghost"
                className="sm:mr-auto"
                onClick={() => {
                  onRemove();
                  onOpenChange(false);
                }}
              >
                Remove link
              </Button>
            ) : null}
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={uploading}>
              {kind === "link" ? "Apply" : "Insert"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type ImageUploader = (file: File) => Promise<{ url: string } | { error: string }>;

function Toolbar({ editor, uploadImage, onEditSelection }: { editor: Editor; uploadImage?: ImageUploader; onEditSelection?: (edit: SelectionEdit) => void }) {
  const [dialog, setDialog] = useState<"link" | "image" | null>(null);
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      code: e.isActive("code"),
      link: e.isActive("link"),
      linkHref: (e.getAttributes("link").href as string | undefined) ?? "",
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bulletList: e.isActive("bulletList"),
      orderedList: e.isActive("orderedList"),
      blockquote: e.isActive("blockquote"),
      codeBlock: e.isActive("codeBlock"),
      hasSelection: !e.state.selection.empty,
      callout: e.isActive("callout"),
      calloutType: (e.getAttributes("callout").type as CalloutType | undefined) ?? "info",
    }),
  });
  const chain = () => editor.chain().focus();

  return (
    <TooltipProvider delayDuration={400}>
      <div
        role="toolbar"
        aria-label="Formatting"
        className="flex flex-wrap items-center gap-0.5"
      >
        <ToolbarButton
          icon={Bold}
          label="Bold"
          shortcut="⌘B"
          active={state.bold}
          disabled={state.code}
          onClick={() => chain().toggleBold().run()}
        />
        <ToolbarButton
          icon={Italic}
          label="Italic"
          shortcut="⌘I"
          active={state.italic}
          disabled={state.code}
          onClick={() => chain().toggleItalic().run()}
        />
        <ToolbarButton
          icon={Code}
          label="Inline code"
          shortcut="⌘E"
          active={state.code}
          onClick={() => chain().toggleCode().run()}
        />
        <ToolbarButton icon={Link2} label="Link" shortcut="⌘K" active={state.link} onClick={() => setDialog("link")} />
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        <ToolbarButton
          icon={Heading2}
          label="Heading"
          active={state.h2}
          onClick={() => chain().toggleHeading({ level: 2 }).run()}
        />
        <ToolbarButton
          icon={Heading3}
          label="Subheading"
          active={state.h3}
          onClick={() => chain().toggleHeading({ level: 3 }).run()}
        />
        <ToolbarButton
          icon={List}
          label="Bulleted list"
          active={state.bulletList}
          onClick={() => chain().toggleBulletList().run()}
        />
        <ToolbarButton
          icon={ListOrdered}
          label="Numbered list"
          active={state.orderedList}
          onClick={() => chain().toggleOrderedList().run()}
        />
        <ToolbarButton icon={Quote} label="Quote" active={state.blockquote} onClick={() => chain().toggleBlockquote().run()} />
        <ToolbarButton
          icon={SquareCode}
          label="Code block"
          active={state.codeBlock}
          onClick={() => chain().toggleCodeBlock().run()}
        />
        <ToolbarButton icon={Minus} label="Divider" onClick={() => chain().setHorizontalRule().run()} />
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        <ToolbarButton
          icon={Megaphone}
          label={state.callout ? "Remove callout" : "Callout"}
          active={state.callout}
          onClick={() => (state.callout ? chain().unsetCallout().run() : chain().setCallout("info").run())}
        />
        {state.callout ? (
          <Select
            value={state.calloutType}
            onValueChange={(value) =>
              chain()
                .setCallout(value as CalloutType)
                .run()
            }
          >
            <SelectTrigger className="w-28" aria-label="Callout type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CALLOUT_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {calloutLabels[type]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <ToolbarButton icon={ImagePlus} label="Image" onClick={() => setDialog("image")} />
        {onEditSelection ? (
          <>
            <span aria-hidden className="mx-1 h-5 w-px bg-border" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" disabled={!state.hasSelection} title={state.hasSelection ? undefined : "Select some text first"}>
                  <Sparkles aria-hidden /> Edit selection
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {(Object.keys(SELECTION_EDITS) as SelectionEdit[]).map((edit) => (
                  <DropdownMenuItem key={edit} onSelect={() => onEditSelection(edit)}>
                    {SELECTION_EDITS[edit]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : null}

        <UrlDialog
          key={`link-${dialog === "link"}`}
          open={dialog === "link"}
          onOpenChange={(open) => setDialog(open ? "link" : null)}
          kind="link"
          initial={{ url: state.linkHref }}
          onRemove={state.link ? () => chain().extendMarkRange("link").unsetLink().run() : undefined}
          onSubmit={({ url }) => {
            if (editor.state.selection.empty && !state.link) {
              chain()
                .insertContent({ type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] })
                .run();
            } else {
              chain().extendMarkRange("link").setLink({ href: url }).run();
            }
          }}
        />
        <UrlDialog
          key={`image-${dialog === "image"}`}
          open={dialog === "image"}
          onOpenChange={(open) => setDialog(open ? "image" : null)}
          kind="image"
          initial={{ url: "", alt: "" }}
          uploadImage={uploadImage}
          onSubmit={({ url, alt }) => chain().setImage({ src: url, alt }).run()}
        />
      </div>
    </TooltipProvider>
  );
}

/** Memoized: the page around it re-renders on save status changes, the editor should not. */
export const VisualEditor = memo(function VisualEditor({
  initialContent,
  editable = true,
  onChange,
  onReady,
  uploadImage,
  onEditSelection,
  toolbarSlot,
  className,
}: {
  initialContent: JSONContent;
  editable?: boolean;
  onChange: (doc: JSONContent) => void;
  onReady?: (editor: Editor) => void;
  uploadImage?: ImageUploader;
  /** Offers AI edits of the selected paragraphs. */
  onEditSelection?: (edit: SelectionEdit) => void;
  /** Where the page wants the formatting buttons. */
  toolbarSlot: HTMLElement | null;
  className?: string;
}) {
  const editor = useEditor({
    extensions: editorExtensions,
    content: initialContent,
    editable,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: "editor-content min-h-96 px-4 py-6 sm:px-8 focus:outline-none",
        "aria-label": "Update content",
        role: "textbox",
        "aria-multiline": "true",
      },
      handleKeyDown: (_view, event) => {
        // ⌘K is the command menu everywhere else, but inside the editor it adds a link.
        if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
          event.stopPropagation();
        }
        return false;
      },
    },
    onUpdate: ({ editor: e }) => onChange(e.getJSON()),
  });

  useEffect(() => {
    if (editor && onReady) onReady(editor);
  }, [editor, onReady]);

  if (!editor) {
    return <div className={cn("min-h-96", className)} aria-busy="true" />;
  }

  return (
    <div className={className}>
      {editable && toolbarSlot ? createPortal(<Toolbar editor={editor} uploadImage={uploadImage} onEditSelection={onEditSelection} />, toolbarSlot) : null}
      <EditorContent editor={editor} />
    </div>
  );
});
