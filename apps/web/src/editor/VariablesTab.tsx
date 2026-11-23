import { useCallback, useEffect, useRef, useState } from "react";
import { dictOf, getAt, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { useRun } from "../panels/useRun.ts";
import { useCard, useFlushRegistry, useLock } from "../state/WorkspaceContext.tsx";
import { TextInput } from "./fields.tsx";
import { useFreshEdit } from "./useFreshEdit.ts";

const VARIABLES = pointer("data", "variables");
const shown = (v: Json | undefined): string => (typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(v));

/** The card's variables as [name, value] pairs, in order. */
export const variablesOf = (card: JsonObject): [string, Json][] => Object.entries(dictOf(getAt(card, VARIABLES)));

/** The op that makes data.variables `pairs` (removing it when empty), as one undoable op that keeps the order. */
export function variablesOp(pairs: readonly [string, Json][]): PatchOp[] {
  return pairs.length === 0 ? [{ op: "remove", path: VARIABLES }] : [{ op: "add", path: VARIABLES, value: Object.fromEntries(pairs) }];
}

/** A free name `variable`, `variable_2`, … */
export function freshName(taken: readonly string[]): string {
  if (!taken.includes("variable")) return "variable";
  for (let n = 2; ; n++) if (!taken.includes(`variable_${n}`)) return `variable_${n}`;
}

/** A variable's name: committed on blur, Enter or flush; an empty or taken name is an inline error and is not
 * committed. Registers flush and discard like every buffered field. */
function NameInput({ index, name, others, onRename, readOnly }: {
  index: number; name: string; others: readonly string[]; onRename: (v: string) => Promise<void>; readOnly: boolean;
}) {
  const [text, setText] = useState(name);
  const [problem, setProblem] = useState<string | undefined>();
  const textRef = useRef(name);
  const nameRef = useRef(name);
  nameRef.current = name;
  const othersRef = useRef(others);
  othersRef.current = others;
  const renameRef = useRef(onRename);
  renameRef.current = onRename;
  const change = (v: string) => { textRef.current = v; setText(v); };
  useEffect(() => { change(name); setProblem(undefined); }, [name]);
  const commit = useCallback(async () => {
    const t = textRef.current.trim();
    if (t === nameRef.current) { setProblem(undefined); return; }
    if (t === "") { setProblem("A variable needs a name."); return; }
    if (othersRef.current.includes(t)) { setProblem(`Another variable is already named ${t}.`); return; }
    setProblem(undefined);
    nameRef.current = t; // a second flush before the new name arrives must not rename again
    await renameRef.current(t);
  }, []);
  const discard = useCallback(() => { change(nameRef.current); setProblem(undefined); }, []);
  const pending = useCallback(() => textRef.current.trim() !== nameRef.current, []);
  const { register, report } = useFlushRegistry();
  useEffect(() => register(commit, discard, pending), [register, commit, discard, pending]);
  useEffect(() => () => { commit().catch(report); }, [commit, report]);
  return (
    <label>
      Name
      <input type="text" aria-label={`Name of variable ${index + 1}`} value={text} readOnly={readOnly} aria-invalid={problem ? true : undefined}
        onChange={(e) => change(e.target.value)} onBlur={() => void commit()} onKeyDown={(e) => { if (e.key === "Enter") void commit(); }} />
      {problem && <span className="inline-error" role="alert">{problem}</span>}
    </label>
  );
}

/** Spec §5.1 Variables (V4 §12): the starting values of a chat's variables as a name/value table. */
export function VariablesTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const commit = useFreshEdit(id);
  if (!record) return <p role="status">Loading…</p>;
  const pairs = variablesOf(record.card);
  const names = pairs.map(([n]) => n);

  // Rows are addressed by index in the fresh card: a rename and a value typed in one burst both land.
  const rename = (index: number) => (to: string) => commit((card) => {
    const fresh = variablesOf(card);
    if (index >= fresh.length || fresh.some(([n], i) => n === to && i !== index)) return [];
    return variablesOp(fresh.map(([n, v], i) => (i === index ? [to, v] : [n, v])));
  }, "Rename variable");
  const setValue = (index: number) => (value: string) => commit((card) => {
    const key = variablesOf(card)[index]?.[0];
    return key === undefined ? [] : [{ op: "add", path: pointer("data", "variables", key), value }];
  }, "Edit variable");
  const add = () => run(() => commit((card) => {
    const fresh = variablesOf(card);
    return variablesOp([...fresh, [freshName(fresh.map(([n]) => n)), ""]]);
  }, "Add variable"));
  const remove = (index: number) => run(() => commit((card) => {
    const fresh = variablesOf(card);
    return index < fresh.length ? variablesOp(fresh.filter((_, i) => i !== index)) : [];
  }, "Delete variable"));

  return (
    <section className="variables-tab" aria-label="Variables" data-path={VARIABLES}>
      <p className="hint">Each chat starts with these values; <code>{"{{getvar::name}}"}</code> reads one and <code>{"{{setvar::name::value}}"}</code> sets one.</p>
      {error && <p role="alert">{error}</p>}
      {pairs.length === 0 ? <p className="empty">No variables.</p> : (
        <ul className="variable-rows">
          {pairs.map(([name, value], i) => (
            <li key={i} className="field-row" data-path={pointer("data", "variables", name)}>
              <NameInput index={i} name={name} others={names.filter((_, j) => j !== i)} onRename={rename(i)} readOnly={readOnly} />
              <TextInput label={`Value of ${name}`} path={pointer("data", "variables", name)} value={shown(value)} onCommit={setValue(i)}
                readOnly={readOnly || typeof value !== "string"} />
              {typeof value !== "string" && <span className="hint">Not text — change it in Raw JSON.</span>}
              {(name.includes("::") || (typeof value === "string" && value.includes("::"))) &&
                <span className="inline-warning">:: in a name or value can break {"{{setvar::…}}"} (V4 §12.1).</span>}
              <button type="button" disabled={readOnly} onClick={() => void remove(i)}>Delete {name}</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" disabled={readOnly} onClick={() => void add()}>Add variable</button>
    </section>
  );
}
