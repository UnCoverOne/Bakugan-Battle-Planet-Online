"use client";

import { useRef } from "react";
import { Extension, Node } from "@tiptap/core";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Plugin } from "@tiptap/pm/state";
import { fingerprintedAsset } from "../../lib/assets";
import { symbolFor } from "../../lib/card-creator/assets";
import { EFFECT_TEXT_LIMIT, effectDocumentFromRuns, effectRunsFromDocument, effectTextLength, type EffectRun } from "../../lib/card-creator/effect-text";
import { LucideIcon } from "../design-system/LucideIcon";
import { CardSymbolPicker } from "./CardSymbolPicker";
import styles from "./CardCreator.module.css";

// Only known game symbols may become inline images; pasted arbitrary images are not supported.
const CardSymbol = Node.create({
  name: "cardSymbol",
  inline: true,
  group: "inline",
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() { return { token: { default: "", rendered: false } }; },
  parseHTML() {
    return [{ tag: "img[data-card-symbol]", getAttrs: node => {
      if (typeof node === "string") return false;
      const token = node.getAttribute("data-card-symbol") ?? "";
      return symbolFor(token) ? { token } : false;
    } }];
  },
  renderHTML({ node }) {
    const token = String(node.attrs.token);
    const symbol = symbolFor(token);
    return symbol
      ? ["img", { "data-card-symbol": token, src: fingerprintedAsset(symbol.asset), alt: symbol.name, title: symbol.name, draggable: "false" }]
      : ["span", {}, token];
  },
  renderText({ node }) { return String(node.attrs.token); },
});

const EffectLengthLimit = Extension.create({
  name: "cardEffectLengthLimit",
  addProseMirrorPlugins() {
    return [new Plugin({
      filterTransaction: transaction => !transaction.docChanged ||
        effectTextLength(effectRunsFromDocument(transaction.doc.toJSON())) <= EFFECT_TEXT_LIMIT,
    })];
  },
});

// This editor lives in the lazy Card Creator chunk, not the document-editor configuration.
const extensions = [
  StarterKit.configure({
    blockquote: false, bulletList: false, code: false, codeBlock: false, heading: false,
    horizontalRule: false, link: false, listItem: false, listKeymap: false,
    orderedList: false, strike: false, underline: false, trailingNode: false,
  }),
  CardSymbol,
  EffectLengthLimit,
];

type Props = {
  value: EffectRun[];
  align: "left" | "center";
  mobile: boolean;
  onChange: (value: EffectRun[]) => void;
  onAlign: (align: "left" | "center") => void;
};

export default function CardEffectEditor({ value, align, mobile, onChange, onAlign }: Props) {
  const change = useRef(onChange);
  change.current = onChange;
  const symbolSelection = useRef<{ from: number; to: number } | null>(null);
  const editor = useEditor({
    extensions,
    content: effectDocumentFromRuns(value),
    immediatelyRender: false,
    enableInputRules: false,
    enablePasteRules: false,
    editorProps: { attributes: {
      class: "bb-field " + styles.effectInput,
      role: "textbox",
      "aria-label": "Effect text",
      "aria-multiline": "true",
      "aria-placeholder": "Effect text",
    } },
    // The parent owns the current runs; the editor owns selection and local undo history.
    // The parent remounts this component on a confirmed card reset.
    onUpdate: ({ editor }) => change.current(effectRunsFromDocument(editor.getJSON())),
  });
  const state = useEditorState({ editor, selector: ({ editor: current }) => current ? {
    bold: current.isActive("bold"),
    italic: current.isActive("italic"),
    undo: current.can().undo(),
    redo: current.can().redo(),
  } : null });
  if (!editor || !state) return <div className={styles.effectLoading} role="status">Loading text editor…</div>;

  const count = effectTextLength(value);
  return <div className={styles.effectEditor}>
    <div className={styles.toolbar} role="group" aria-label="Effect text formatting">
      <button type="button" className="bb-button" aria-label="Bold" title="Bold (Ctrl/⌘+B)" aria-pressed={state.bold}
        onMouseDown={event => event.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()}><strong>B</strong></button>
      <button type="button" className="bb-button" aria-label="Italic" title="Italic (Ctrl/⌘+I)" aria-pressed={state.italic}
        onMouseDown={event => event.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()}><em>I</em></button>
      <button type="button" className="bb-button" aria-label="Undo" title="Undo" disabled={!state.undo}
        onMouseDown={event => event.preventDefault()} onClick={() => editor.chain().focus().undo().run()}><span aria-hidden="true">↶</span></button>
      <button type="button" className="bb-button" aria-label="Redo" title="Redo" disabled={!state.redo}
        onMouseDown={event => event.preventDefault()} onClick={() => editor.chain().focus().redo().run()}><span aria-hidden="true">↷</span></button>
      <button type="button" className="bb-button" aria-label="Align left" title="Align left" aria-pressed={align === "left"}
        onMouseDown={event => event.preventDefault()} onClick={() => onAlign("left")}><LucideIcon name="align-left" size={18}/></button>
      <button type="button" className="bb-button" aria-label="Align center" title="Align center" aria-pressed={align === "center"}
        onMouseDown={event => event.preventDefault()} onClick={() => onAlign("center")}><LucideIcon name="align-center" size={18}/></button>
      <CardSymbolPicker mobile={mobile} onOpen={() => {
        const { from, to } = editor.state.selection;
        symbolSelection.current = { from, to };
      }} onInsert={token => {
        const range = symbolSelection.current ?? { from: editor.state.selection.from, to: editor.state.selection.to };
        symbolSelection.current = null;
        if (!symbolFor(token)) return;
        // Wait for the mobile native dialog to close before restoring editor focus.
        requestAnimationFrame(() => {
          if (editor.isDestroyed) return;
          editor.chain().focus().insertContentAt(range, { type: "cardSymbol", attrs: { token } }).run();
        });
      }}/>
    </div>
    <div className={styles.effectSurface} data-empty={count === 0} style={{ textAlign: align }}>
      <EditorContent editor={editor}/>
    </div>
    <small className={styles.effectCount} aria-live={count === EFFECT_TEXT_LIMIT ? "polite" : "off"}>{count} / {EFFECT_TEXT_LIMIT}</small>
  </div>;
}
