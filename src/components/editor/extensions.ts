import { mergeAttributes, Node } from "@tiptap/core";
import Code from "@tiptap/extension-code";
import Image from "@tiptap/extension-image";
import StarterKit from "@tiptap/starter-kit";
import { CALLOUT_TYPES, type CalloutType } from "@moult/mdx";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: {
      /** Wraps the selection in a callout, or changes the type of the callout around it. */
      setCallout: (type: CalloutType) => ReturnType;
      unsetCallout: () => ReturnType;
    };
  }
}

const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      type: {
        default: "info",
        parseHTML: (element) => {
          const value = element.getAttribute("data-callout");
          return (CALLOUT_TYPES as readonly string[]).includes(value ?? "") ? value : "info";
        },
        renderHTML: (attributes) => ({ "data-callout": attributes.type }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "aside[data-callout]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["aside", mergeAttributes(HTMLAttributes, { class: "editor-callout" }), 0];
  },

  addCommands() {
    return {
      setCallout:
        (type) =>
        ({ editor, commands }) =>
          editor.isActive(this.name) ? commands.updateAttributes(this.name, { type }) : commands.wrapIn(this.name, { type }),
      unsetCallout:
        () =>
        ({ commands }) =>
          commands.lift(this.name),
    };
  },
});

/**
 * The editor schema matches the MDX allowlist exactly, so whatever the visual editor can produce
 * serializes to valid MDX and back without loss (D2). Strike and underline have no MDX form here.
 */
export const editorExtensions = [
  StarterKit.configure({
    heading: { levels: [2, 3, 4] },
    strike: false,
    underline: false,
    code: false,
    link: {
      openOnClick: false,
      autolink: true,
      defaultProtocol: "https",
      protocols: ["http", "https", "mailto"],
      isAllowedUri: (url) => /^(https?:|mailto:|\/(?!\/)|#)/i.test(url),
      HTMLAttributes: { rel: "noopener noreferrer nofollow", target: null },
    },
  }),
  // Inline code may sit inside a link, as in MDX, but not inside bold or italic.
  Code.extend({ excludes: "bold italic" }),
  Image.configure({ inline: false, allowBase64: false }),
  Callout,
];
