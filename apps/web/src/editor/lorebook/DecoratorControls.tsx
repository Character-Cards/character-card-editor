import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  bodyText, EXCLUSIVE_PAIRS, getAt, isObject, type Json, joinList, knownDecorator, parseRun, serializeRun, splitList, withBodyText,
  type DecoratorRun, type KnownDecoratorName,
} from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../../code/BufferedCodeField.tsx";
import { useEdit, useFlushRegistry, useWorkspace } from "../../state/WorkspaceContext.tsx";
import { NumberInput } from "../fields.tsx";
import {
  argOf, conditions, forcingSetAside, formLine, formLines, hasFlag, hasRawLine, lineText, placementSetAside, replaceRaw,
  setCondition, setDecorator, setFlag, setOneOf,
} from "./decorators.ts";

/** A text input committed on blur or Enter (lists, raw lines): one edit per change. Registers with the flush
 * registry like the other buffered fields: a flush commits the typed text, a discard (lock lost) drops it. */
function CommitText({ label, value, onCommit, readOnly, multiline = false, clearOnCommit = false, placeholder, onError }: {
  label: string; value: string; onCommit: (v: string) => void | boolean | Promise<void | boolean>; readOnly: boolean;
  multiline?: boolean; clearOnCommit?: boolean; placeholder?: string; onError?: (message: string) => void;
}) {
  const [text, setText] = useState(value);
  const textRef = useRef(value);
  const base = useRef(value);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const change = (v: string) => { textRef.current = v; setText(v); };
  useEffect(() => { base.current = value; textRef.current = value; setText(value); }, [value]);
  const flush = useCallback(async () => {
    const v = textRef.current;
    if (v === base.current) return;
    const before = base.current;
    base.current = v;
    let ok = true;
    try {
      ok = (await commitRef.current(v)) !== false;
    } catch (e) {
      ok = false;
      onErrorRef.current?.(`The edit failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!ok) { base.current = before; return; } // refused or failed: what was typed stays
    // Cleared only after the commit succeeded, and only if nothing new was typed meanwhile.
    if (clearOnCommit && textRef.current === v) { base.current = ""; textRef.current = ""; setText(""); }
  }, [clearOnCommit]);
  const discard = useCallback(() => { textRef.current = base.current; setText(base.current); }, []);
  const pending = useCallback(() => textRef.current !== base.current, []);
  const { register } = useFlushRegistry();
  useEffect(() => register(flush, discard, pending), [register, flush, discard, pending]);
  useEffect(() => () => void flush(), [flush]);
  const common = { "aria-label": label, value: text, readOnly, placeholder, onBlur: () => void flush() };
  return multiline
    ? <textarea {...common} rows={Math.max(1, text.split("\n").length)} onChange={(e) => change(e.target.value)} />
    : <input type="text" {...common} onChange={(e) => change(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void flush(); }} />;
}

/** A list the user typed: its items as §9.1 reads them (core splitList), without the empty ones a stray comma or a
 * trailing one gives, so typing "a, b," sets two keys (core keeps empty items when reading a card, CHOICES "Lists"). */
const typedList = (v: string): string[] => splitList(v).filter((k) => k !== "");

/** The EXCLUSIVE_PAIRS pair holding `name` (word matching, recursion). */
const pair = (name: KnownDecoratorName): readonly KnownDecoratorName[] => EXCLUSIVE_PAIRS.find((p) => p.includes(name)) ?? [name];

const intArg = (run: DecoratorRun, name: string): number | undefined => {
  const v = argOf(run, name);
  return v === undefined ? undefined : Number(v);
};

export interface DecoratorControlsProps {
  id: CardId;
  /** Pointer of the entry's `content`. */
  path: string;
  /** The entry's id when the form rendered; writes only go to the entry that still has it. */
  entryId: Json | undefined;
  content: string;
  useRegex: boolean;
  readOnly: boolean;
}

/** The decorator form of main §6.1 over the entry's content, and the raw CodeMirror view one toggle away.
 * Both edit the same DecoratorRun: lines the form doesn't touch keep their raw text byte for byte. */
export function DecoratorControls({ id, path, entryId, content, useRegex, readOnly }: DecoratorControlsProps) {
  const workspace = useWorkspace();
  const edit = useEdit(id);
  const { flush } = useFlushRegistry();
  const [view, setView] = useState<"form" | "raw">("form");
  const [rawError, setRawError] = useState<string | undefined>();
  const [editError, setEditError] = useState<string | undefined>();
  const run = useMemo(() => parseRun(content), [content]);
  const shown = formLines(run);

  /** Apply `change` to the latest content (after committing any text still being typed), as one edit. The
   * entry is looked up again by its id: when it has moved or was removed meanwhile, nothing is written. A failure is shown. */
  const update = async (change: (r: DecoratorRun) => DecoratorRun, label: string): Promise<boolean> => {
    try {
      await flush();
      const record = await workspace.card(id);
      if (!record) return false;
      if (JSON.stringify(getAt(record.card, path.replace(/\/content$/, "/id")) ?? null) !== JSON.stringify(entryId ?? null)) {
        setEditError("This entry moved or was removed; nothing was written.");
        return false;
      }
      const latest = getAt(record.card, path);
      if (!isObject(getAt(record.card, path.replace(/\/content$/, "")))) {
        setEditError("This entry is gone; nothing was written.");
        return false;
      }
      const before = typeof latest === "string" ? latest : "";
      const next = serializeRun(change(parseRun(before)));
      setEditError(undefined);
      if (next !== before) await edit([{ op: "add", path, value: next }], label);
      return true;
    } catch (e) {
      setEditError(`The edit failed: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  };
  /** A raw decorator line typed by the user: text that isn't decorator lines is refused with a message and kept in the field. */
  const commitRaw = async (index: number | undefined, text: string, label: string): Promise<boolean> => {
    try {
      replaceRaw(run, index, text);
    } catch (e) {
      setRawError(e instanceof Error ? e.message : String(e));
      return false;
    }
    setRawError(undefined);
    return update((r) => replaceRaw(r, index, text), label);
  };
  const set = async (name: KnownDecoratorName, args: string[] | undefined): Promise<void> => { await update((r) => setDecorator(r, name, args), `Set @@${name}`); };
  const flag = (name: KnownDecoratorName, on: boolean) => update((r) => setFlag(r, name, on), `${on ? "Add" : "Remove"} @@${name}`);

  const placementAside = placementSetAside(run);
  const forcingAside = forcingSetAside(run);
  const aside = (name: string, why: Set<string>) => why.has(name) ? <span className="set-aside"> (set aside, V4 §9.3)</span> : null;
  const blockedByRaw = (name: string) => hasRawLine(run, name) && !hasFlag(run, name);
  const rawHint = (name: string) => blockedByRaw(name) ? <span className="hint"> (edit it below, as a raw line)</span> : null;

  const intControl = (name: KnownDecoratorName, label: string, why: Set<string>, min?: number, max?: number) => (
    <span>
      <NumberInput label={label} value={intArg(run, name)} optional readOnly={readOnly || blockedByRaw(name)}
        {...(min !== undefined ? { min } : {})} {...(max !== undefined ? { max } : {})}
        onCommit={(n) => set(name, n === undefined ? undefined : [String(n)])} />
      {aside(name, why)}{rawHint(name)}
    </span>
  );
  const enumControl = (name: KnownDecoratorName, label: string) => (
    <label>
      {label}
      <select value={argOf(run, name) ?? ""} disabled={readOnly || blockedByRaw(name)}
        onChange={(e) => void set(name, e.target.value === "" ? undefined : [e.target.value])}>
        <option value="">(none)</option>
        {[...new Set([...(knownDecorator(name)?.values ?? []), ...(argOf(run, name) !== undefined ? [argOf(run, name)!] : [])])]
          .map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
      {aside(name, placementAside)}{rawHint(name)}
    </label>
  );
  const checkControl = (name: KnownDecoratorName, label: string) => (
    <label>
      <input type="checkbox" checked={hasFlag(run, name)} disabled={readOnly || blockedByRaw(name)}
        onChange={(e) => void flag(name, e.target.checked)} /> {label}{aside(name, forcingAside)}
    </label>
  );
  const listControl = (name: KnownDecoratorName, label: string) => (
    <label>
      {label}
      <CommitText onError={setEditError} label={label} value={joinList(formLine(run, name)?.args ?? [])}
        readOnly={readOnly || blockedByRaw(name)} placeholder="key, other key"
        onCommit={(v) => { const keys = typedList(v); return set(name, keys.length ? keys : undefined); }} />
      {useRegex && <span className="set-aside"> (set aside: use_regex is on)</span>}{rawHint(name)}
    </label>
  );
  const oneOf = (names: readonly KnownDecoratorName[], labels: readonly string[], label: string) => {
    const current = names.find((n) => hasFlag(run, n)) ?? "";
    return (
      <label>
        {label}
        <select value={current} disabled={readOnly || names.some(blockedByRaw)}
          onChange={(e) => void update((r) => setOneOf(r, names, (e.target.value || undefined) as KnownDecoratorName | undefined), `Set ${label.toLowerCase()}`)}>
          <option value="">The application decides</option>
          {names.map((n, i) => <option key={n} value={n}>{labels[i]}</option>)}
        </select>
      </label>
    );
  };

  const toggle = (
    <div className="view-toggle" role="group" aria-label="Content view">
      <button type="button" aria-pressed={view === "form"} onClick={() => setView("form")}>Form</button>
      <button type="button" aria-pressed={view === "raw"} onClick={() => setView("raw")}>Raw</button>
    </div>
  );

  if (view === "raw") {
    return (
      <div className="decorators">
        {toggle}
        <BufferedCodeField label="Content (raw)" value={content} readOnly={readOnly}
          onCommit={async (v) => { await update(() => parseRun(v), "Edit content"); }} />
        {editError && <p role="alert" className="inline-error">{editError}</p>}
      </div>
    );
  }

  const conds = conditions(run);
  return (
    <div className="decorators">
      {toggle}
      <fieldset>
        <legend>Where the text goes</legend>
        <div className="field-row">
          {enumControl("position", "Position")}
          {enumControl("role", "Role")}
        </div>
        <div className="field-row">
          {intControl("depth", "Depth", placementAside)}
          {intControl("reverse_depth", "Reverse depth", placementAside)}
          {intControl("instruct_depth", "Instruct depth", placementAside)}
          {intControl("reverse_instruct_depth", "Reverse instruct depth", placementAside)}
        </div>
        <p className="hint">Order (V4 §9.3): @@position, then @@depth (chat) or @@instruct_depth (text), then the reverse forms.</p>
      </fieldset>

      <fieldset>
        <legend>Secondary-key conditions (@@additional_keys)</legend>
        <p className="hint">Each line is a condition of its own: one of its keys must also be found.</p>
        {conds.map((c, n) => (
          <div className="field-row" key={c.index}>
            <CommitText onError={setEditError} label={`Condition ${n + 1}`} value={joinList(c.keys)} readOnly={readOnly}
              onCommit={(v) => update((r) => setCondition(r, c.index, typedList(v)), "Edit condition")} />
            <button type="button" disabled={readOnly} aria-label={`Remove condition ${n + 1}`}
              onClick={() => void update((r) => setCondition(r, c.index, []), "Remove condition")}>Remove</button>
          </div>
        ))}
        <CommitText onError={setEditError} label="Add condition" value="" clearOnCommit readOnly={readOnly} placeholder="key, other key"
          onCommit={(v) => update((r) => setCondition(r, undefined, typedList(v)), "Add condition")} />
      </fieldset>

      <fieldset>
        <legend>Matching</legend>
        <div className="field-row">
          {listControl("exclude_keys", "Exclude keys (any)")}
          {listControl("exclude_keys_all", "Exclude keys (all)")}
        </div>
        <div className="field-row">
          {intControl("probability", "Probability (%)", new Set(), 0, 100)}
          {oneOf(pair("match_full_word"), ["Whole words only", "Inside words too"], "Word matching")}
          {useRegex && <span className="set-aside">Word matching is set aside: use_regex is on.</span>}
        </div>
        <div className="field-row">
          {oneOf(pair("recursive"), ["Searched for other entries' keys", "Not searched"], "Recursion")}
          {checkControl("no_recursive_search", "Match on chat text only (@@no_recursive_search)")}
        </div>
      </fieldset>

      <fieldset>
        <legend>Forcing (in the order that decides)</legend>
        <div className="field-row">
          {checkControl("activate", "@@activate")}
          {checkControl("dont_activate", "@@dont_activate")}
          {checkControl("dont_activate_after_match", "@@dont_activate_after_match")}
          {checkControl("keep_activate_after_match", "@@keep_activate_after_match")}
        </div>
      </fieldset>

      <fieldset className="raw-lines">
        <legend>Other decorators</legend>
        {run.lines.map((line, i) => shown[i] ? null : (
          <div key={`${i}:${line.raw}`} className="field-row">
            <CommitText onError={setEditError} multiline label={`Decorator line ${i + 1}`} value={lineText(line)} readOnly={readOnly}
              onCommit={(v) => commitRaw(i, v, "Edit decorator line")} />
          </div>
        ))}
        <CommitText onError={setEditError} label="Add decorator line" value="" clearOnCommit readOnly={readOnly} placeholder="@@name value"
          onCommit={(v) => commitRaw(undefined, v, "Add decorator line")} />
        {rawError && <p role="alert" className="inline-error">{rawError}</p>}
      </fieldset>
      {editError && <p role="alert" className="inline-error">{editError}</p>}

      <div className="field" data-path={path}>
        <span className="field-label">Text</span>
        <BufferedCodeField label="Content text" value={bodyText(run)} readOnly={readOnly}
          onCommit={async (text) => { await update((r) => withBodyText(r, text), "Edit content"); }} />
      </div>
    </div>
  );
}
