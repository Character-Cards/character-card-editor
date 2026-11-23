import { RangeSetBuilder } from "@codemirror/state";
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from "@codemirror/view";

/** The macros of V4 §10.3 (names compare without regard to case; `//` is the note `{{// A}}`). */
export const KNOWN_MACROS: ReadonlySet<string> = new Set([
  "char", "user", "original", "random", "pick", "roll", "reverse", "//", "hidden_key", "comment", "lang", "asset", "getvar", "setvar",
]);

export interface MacroSpan { from: number; to: number; name: string; known: boolean }

function classify(inner: string): { name: string; known: boolean } {
  if (inner === "//" || inner.startsWith("// ")) return { name: "//", known: true };
  const m = /^([A-Za-z_][A-Za-z0-9_]*)(?::|$)/.exec(inner);
  if (!m) return { name: inner, known: false };
  const name = m[1]!.toLowerCase();
  return { name, known: KNOWN_MACROS.has(name) };
}

/** Every `{{…}}` in `text`, nested ones included (V4 §10.1), in document order. */
export function findMacros(text: string): MacroSpan[] {
  const out: MacroSpan[] = [];
  const open: number[] = [];
  for (let i = 0; i < text.length - 1; i++) {
    if (text[i] === "{" && text[i + 1] === "{") {
      open.push(i);
      i++;
    } else if (text[i] === "}" && text[i + 1] === "}" && open.length > 0) {
      const from = open.pop()!;
      out.push({ from, to: i + 2, ...classify(text.slice(from + 2, i)) });
      i++;
    }
  }
  return out.sort((a, b) => a.from - b.from || b.to - a.to);
}

const knownMark = Decoration.mark({ class: "cm-macro" });
const unknownMark = Decoration.mark({ class: "cm-macro-unknown", attributes: { title: "Not a V4 macro" } });

function build(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  for (const m of findMacros(view.state.doc.toString())) b.add(m.from, m.to, m.known ? knownMark : unknownMark);
  return b.finish();
}

/** Highlights V4 macros; an unknown `{{…}}` gets a soft underline. */
export const macroHighlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged) this.decorations = build(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

/** §5.2 token estimate: characters ÷ 4, rounded up. */
export const estimateTokens = (text: string): number => Math.ceil(text.length / 4);
