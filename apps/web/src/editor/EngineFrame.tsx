import { isObject, type Json, type JsonObject } from "@ccedit/core";
import type { ReactNode } from "react";
import { CheckedInput, nameCheck } from "./CheckedInput.tsx";
import { objectOf, pairsOf, renamed } from "./pairs.ts";
import { atIndex, type Writer } from "./writer.ts";

/** One entry of an `engines` map (picture or voice): its key (renamed by position, checked), its fields
 * (`children`, given the entry and its writer), or a JSON row when the entry is not an object, and Remove. */
export function EngineFrame({ engines, index, name, others, value, readOnly, keyCheck, children }: {
  engines: Writer; index: number; name: string; others: readonly string[]; value: Json; readOnly: boolean;
  keyCheck?: (t: string) => string | undefined; children: (entry: JsonObject, writer: Writer) => ReactNode;
}) {
  const writer = atIndex(engines, index, name);
  const rename = (to: string) => engines.edit((fresh) => {
    const p = pairsOf(fresh);
    if (index >= p.length || p.some(([n], j) => n === to && j !== index)) return fresh;
    return objectOf(renamed(p, index, to));
  }, "Rename engine");
  const remove = () => engines.act((fresh) => objectOf(pairsOf(fresh).filter((_, j) => j !== index)), `Remove engine ${name}`);
  return (
    <details open className="engine" data-path={writer.path}>
      <summary>{name}</summary>
      <CheckedInput label="Key" ariaLabel={`Key of engine ${name}`} value={name} trim readOnly={readOnly}
        check={nameCheck("engine", others, keyCheck)} onCommit={rename} />
      {isObject(value) ? children(value, writer) : (
        <CheckedInput label="Value (not an object)" ariaLabel={`Value of engine ${name} (JSON)`} value={JSON.stringify(value)} readOnly={readOnly}
          check={(t) => { try { JSON.parse(t); return undefined; } catch { return "Not valid JSON."; } }}
          onCommit={(t) => writer.edit(() => JSON.parse(t) as Json, "Edit engine")} />
      )}
      <button type="button" disabled={readOnly} onClick={() => void remove()}>Remove engine {name}</button>
    </details>
  );
}
