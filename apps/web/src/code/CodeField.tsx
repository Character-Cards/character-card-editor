import { useEffect, useRef } from "react";
import { Annotation, Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap, placeholder as placeholderExt } from "@codemirror/view";
import { defaultKeymap } from "@codemirror/commands";
import { estimateTokens, macroHighlighter } from "./macros.ts";

const External = Annotation.define<boolean>();

export interface CodeFieldProps {
  value: string;
  /** Called on every change of the text. Callers that edit the card buffer it (BufferedCodeField, useBuffered). */
  onChange: (text: string) => void;
  readOnly?: boolean | undefined;
  /** "text" (default) highlights V4 macros and shows the token estimate; "json" does neither. */
  language?: "text" | "json" | undefined;
  /** The accessible name of the text area. */
  label?: string | undefined;
  onBlur?: (() => void) | undefined;
  /** Override the language's defaults. */
  macros?: boolean | undefined;
  tokens?: boolean | undefined;
  placeholder?: string | undefined;
}

const editable = (readOnly: boolean) => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];

/** A CodeMirror 6 text field over a string. A new `value` replaces the text. No CodeMirror history: undo is
 * the workspace's, per card. */
export function CodeField({ value, onChange, readOnly = false, language = "text", label, onBlur, macros, tokens, placeholder }: CodeFieldProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | undefined>(undefined);
  const editableSlot = useRef(new Compartment());
  const callbacks = useRef({ onChange, onBlur });
  callbacks.current = { onChange, onBlur };
  const highlight = macros ?? language === "text";
  const showTokens = tokens ?? language === "text";

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          EditorView.lineWrapping,
          keymap.of(defaultKeymap),
          editableSlot.current.of(editable(readOnly)),
          label ? EditorView.contentAttributes.of({ "aria-label": label }) : [],
          highlight ? macroHighlighter : [],
          placeholder ? placeholderExt(placeholder) : [],
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((t) => t.annotation(External))) callbacks.current.onChange(u.state.doc.toString());
          }),
          EditorView.domEventHandlers({ blur: () => { callbacks.current.onBlur?.(); } }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = undefined;
    };
    // The view is made once; value and readOnly changes are applied by the effects below.
  }, []);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const doc = v.state.doc.toString();
    if (doc !== value) v.dispatch({ changes: { from: 0, to: doc.length, insert: value }, annotations: External.of(true) });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: editableSlot.current.reconfigure(editable(readOnly)) });
  }, [readOnly]);

  return (
    <div className="code-field-wrap">
      <div ref={host} className="code-field" />
      {showTokens && <span className="tokens">≈ {estimateTokens(value)} tokens (estimate)</span>}
    </div>
  );
}
