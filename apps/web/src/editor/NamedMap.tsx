import { isObject, type Json } from "@ccedit/core";
import { CheckedInput, nameCheck } from "./CheckedInput.tsx";
import { TextInput } from "./fields.tsx";
import { freshKey, objectOf, pairsOf, renamed, shown } from "./pairs.ts";
import type { Writer } from "./writer.ts";

const OTHER = "\u0000other";
const expressionCase = (t: string) => (t === t.toLowerCase() ? undefined : "Expression names are lowercase (V4 §5.6).");

/** Name → text rows over the object `writer` writes (an expression map): rename (checked), edit, remove, add a
 * suggested name or another. Rows are found by position in the fresh card. A value that is not text shows as JSON;
 * typing replaces it. */
export function NamedMap({ noun, label, writer, value, suggestions = [], readOnly }: {
  noun: string; label: string; writer: Writer; value: Json | undefined; suggestions?: readonly string[]; readOnly: boolean;
}) {
  const pairs = pairsOf(value);
  const names = pairs.map(([n]) => n);
  const rename = (i: number) => (to: string) => writer.edit((fresh) => {
    const p = pairsOf(fresh);
    if (i >= p.length || p.some(([n], j) => n === to && j !== i)) return fresh;
    return objectOf(renamed(p, i, to));
  }, `Rename ${noun}`);
  const setText = (i: number) => (v: string) => writer.edit((fresh) => {
    const p = pairsOf(fresh);
    return i >= p.length ? fresh : objectOf(p.map(([n, x], j) => [n, j === i ? v : x]));
  }, `Edit ${noun}`);
  const remove = (i: number) => writer.act((fresh) => objectOf(pairsOf(fresh).filter((_, j) => j !== i)), `Remove ${noun}`);
  const add = (name: string) => writer.act((fresh) => {
    const p = pairsOf(fresh);
    const n = name === OTHER ? freshKey(noun, p.map(([k]) => k)) : name;
    return p.some(([k]) => k === n) ? fresh : objectOf([...p, [n, ""]]);
  }, `Add ${noun}`);
  const unused = suggestions.filter((s) => !names.includes(s));
  return (
    <fieldset data-path={writer.path} aria-label={label}>
      <legend>{label}</legend>
      {value !== undefined && !isObject(value) && <p className="hint">Not a map: {JSON.stringify(value)}. Adding one replaces it.</p>}
      {pairs.length === 0 ? <p className="empty">None.</p> : (
        <ul>
          {pairs.map(([name, v], i) => (
            <li key={i} className="field-row" data-path={writer.at(name).path}>
              <CheckedInput label="Name" ariaLabel={`${label}: name ${i + 1}`} value={name} trim readOnly={readOnly}
                check={nameCheck(noun, names.filter((_, j) => j !== i), expressionCase)} onCommit={rename(i)} />
              <TextInput label={`${label}: ${name}`} path={writer.at(name).path} value={shown(v)} readOnly={readOnly} onCommit={async (v) => { await setText(i)(v); }} />
              <button type="button" disabled={readOnly} onClick={() => void remove(i)}>Remove {label}: {name}</button>
            </li>
          ))}
        </ul>
      )}
      <select aria-label={`Add to ${label}`} value="" disabled={readOnly} onChange={(e) => { if (e.target.value) void add(e.target.value); }}>
        <option value="">Add {noun}…</option>
        {unused.map((s) => <option key={s} value={s}>{s}</option>)}
        <option value={OTHER}>Another name…</option>
      </select>
    </fieldset>
  );
}
