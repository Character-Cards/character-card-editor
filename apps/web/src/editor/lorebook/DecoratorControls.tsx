import { useEffect, useMemo, useState } from "react";
import {
  bodyText, EXCLUSIVE_PAIRS, getAt, joinList, knownDecorator, parseRun, serializeRun, splitList, withBodyText,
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

/** A text input committed on blur or Enter (lists, raw lines): one edit per change. */
function CommitText({ label, value, onCommit, readOnly, multiline = false, clearOnCommit = false, placeholder }: {
  label: string; value: string; onCommit: (v: string) => void | Promise<void>; readOnly: boolean;
  multiline?: boolean; clearOnCommit?: boolean; placeholder?: string;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    if (text === value) return;
    void onCommit(text);
    if (clearOnCommit) setText("");
  };
  const common = { "aria-label": label, value: text, readOnly, placeholder, onBlur: commit };
  return multiline
    ? <textarea {...common} rows={Math.max(1, text.split("\n").length)} onChange={(e) => setText(e.target.value)} />
    : <input type="text" {...common} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />;
}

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
  content: string;
  useRegex: boolean;
  readOnly: boolean;
}

/** The decorator form of main §6.1 over the entry's content, and the raw CodeMirror view one toggle away.
 * Both edit the same DecoratorRun: lines the form doesn't touch keep their raw text byte for byte. */
export function DecoratorControls({ id, path, content, useRegex, readOnly }: DecoratorControlsProps) {
  const workspace = useWorkspace();
  const edit = useEdit(id);
  const { flush } = useFlushRegistry();
  const [view, setView] = useState<"form" | "raw">("form");
  const [rawError, setRawError] = useState<string | undefined>();
  const run = useMemo(() => parseRun(content), [content]);
  const shown = formLines(run);

  /** Apply `change` to the latest content (after committing any text still being typed), as one edit. */
  const update = async (change: (r: DecoratorRun) => DecoratorRun, label: string) => {
    await flush();
    const record = await workspace.card(id);
    const latest = record ? getAt(record.card, path) : undefined;
    const before = typeof latest === "string" ? latest : "";
    const next = serializeRun(change(parseRun(before)));
    if (next !== before) await edit([{ op: "add", path, value: next }], label);
  };
  const set = (name: KnownDecoratorName, args: string[] | undefined) => update((r) => setDecorator(r, name, args), `Set @@${name}`);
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
      <CommitText label={label} value={joinList(formLine(run, name)?.args ?? [])}
        readOnly={readOnly || blockedByRaw(name)} placeholder="key, other key"
        onCommit={(v) => { const keys = splitList(v); return set(name, keys.length ? keys : undefined); }} />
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
          onCommit={(v) => edit([{ op: "add", path, value: v }], "Edit content")} />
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
            <CommitText label={`Condition ${n + 1}`} value={joinList(c.keys)} readOnly={readOnly}
              onCommit={(v) => update((r) => setCondition(r, c.index, splitList(v)), "Edit condition")} />
            <button type="button" disabled={readOnly} aria-label={`Remove condition ${n + 1}`}
              onClick={() => void update((r) => setCondition(r, c.index, []), "Remove condition")}>Remove</button>
          </div>
        ))}
        <CommitText label="Add condition" value="" clearOnCommit readOnly={readOnly} placeholder="key, other key"
          onCommit={(v) => update((r) => setCondition(r, undefined, splitList(v)), "Add condition")} />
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
            <CommitText multiline label={`Decorator line ${i + 1}`} value={lineText(line)} readOnly={readOnly}
              onCommit={async (v) => {
                try {
                  replaceRaw(run, i, v);
                  setRawError(undefined);
                  await update((r) => replaceRaw(r, i, v), "Edit decorator line");
                } catch (e) {
                  setRawError(e instanceof Error ? e.message : String(e));
                }
              }} />
          </div>
        ))}
        <CommitText label="Add decorator line" value="" clearOnCommit readOnly={readOnly} placeholder="@@name value"
          onCommit={async (v) => {
            try {
              replaceRaw(run, undefined, v);
              setRawError(undefined);
              await update((r) => replaceRaw(r, undefined, v), "Add decorator line");
            } catch (e) {
              setRawError(e instanceof Error ? e.message : String(e));
            }
          }} />
        {rawError && <p role="alert" className="inline-error">{rawError}</p>}
      </fieldset>

      <div className="field" data-path={path}>
        <span className="field-label">Text</span>
        <BufferedCodeField label="Content text" value={bodyText(run)} readOnly={readOnly}
          onCommit={(text) => update((r) => withBodyText(r, text), "Edit content")} />
      </div>
    </div>
  );
}
