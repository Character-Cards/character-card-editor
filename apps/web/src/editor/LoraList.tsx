import { isObject, type Json } from "@ccedit/core";
import { JsonRow } from "./JsonRow.tsx";
import { NumberInput } from "./fields.tsx";
import { ModelFileFields } from "./ModelFileFields.tsx";
import { atItem, type Writer } from "./writer.ts";

/** An engine's LoRAs (V4 §5.6): each a model file and a weight; add, move, remove. The list left empty is removed. */
export function LoraList({ name, writer, value, readOnly }: { name: string; writer: Writer; value: Json | undefined; readOnly: boolean }) {
  const items = Array.isArray(value) ? value : [];
  const change = (f: (list: Json[]) => Json[], what: string) =>
    writer.act((fresh) => { const l = f(Array.isArray(fresh) ? fresh : []); return l.length ? l : undefined; }, what);
  const move = (i: number, d: -1 | 1) => change((l) => {
    const j = i + d;
    if (j < 0 || j >= l.length) return l;
    const c = [...l];
    [c[i], c[j]] = [c[j]!, c[i]!];
    return c;
  }, "Move LoRA");
  return (
    <fieldset data-path={writer.path} aria-label={`${name} LoRAs`}>
      <legend>{name} LoRAs</legend>
      {value !== undefined && !Array.isArray(value) && <p className="hint">Not a list: {JSON.stringify(value)}. Adding a LoRA replaces it.</p>}
      {items.length === 0 ? <p className="empty">No LoRAs.</p> : (
        <ol>
          {items.map((item, i) => {
            const w = atItem(writer, i);
            const label = `${name} LoRA ${i + 1}`;
            return (
              <li key={i} className="field-row" data-path={w.path}>
                {isObject(item) ? (
                  <>
                    <ModelFileFields prefix={label} writer={w} value={item} readOnly={readOnly} />
                    <div className="field" data-path={w.at("weight").path}>
                      <NumberInput label={`${label} weight`} value={typeof item.weight === "number" ? item.weight : undefined} optional integer={false}
                        readOnly={readOnly} onCommit={async (n) => { await w.at("weight").edit(() => n, "Set LoRA weight"); }} />
                      {item.weight !== undefined && typeof item.weight !== "number" && <span className="hint">Not a number: {JSON.stringify(item.weight)}</span>}
                    </div>
                  </>
                ) : <JsonRow label="Value (not an object)" ariaLabel={`${label} (JSON)`} value={item} writer={w} editLabel="Edit LoRA" readOnly={readOnly} />}
                <button type="button" disabled={readOnly || i === 0} aria-label={`Move ${label} up`} onClick={() => void move(i, -1)}>↑</button>
                <button type="button" disabled={readOnly || i === items.length - 1} aria-label={`Move ${label} down`} onClick={() => void move(i, 1)}>↓</button>
                <button type="button" disabled={readOnly} onClick={() => void change((l) => l.filter((_, j) => j !== i), "Remove LoRA")}>Remove {label}</button>
              </li>
            );
          })}
        </ol>
      )}
      <button type="button" disabled={readOnly} onClick={() => void change((l) => [...l, {}], "Add LoRA")}>Add LoRA to {name}</button>
    </fieldset>
  );
}
