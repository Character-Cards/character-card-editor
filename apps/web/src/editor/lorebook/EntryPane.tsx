import { listed, type Json, type JsonObject } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { useEdit } from "../../state/WorkspaceContext.tsx";
import { ChipInput, NumberInput, TextInput } from "../fields.tsx";
import { DecoratorControls } from "./DecoratorControls.tsx";
import { EntryTranslations } from "./EntryTranslations.tsx";
import { entryPointer } from "./book.ts";

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const num = (v: Json | undefined): number | undefined => (typeof v === "number" ? v : undefined);

/** §5.2 entry pane: keys, enabled, insertion order, priority, regex and case flags, the decorator controls and content,
 * and the entry's translations (phase 3 §5.1). */
export function EntryPane({ id, kind, index, entry, readOnly }: { id: CardId; kind: "card" | "lorebook"; index: number; entry: JsonObject; readOnly: boolean }) {
  const edit = useEdit(id);
  const p = (...rest: (string | number)[]) => entryPointer(kind, index, ...rest);
  const set = (key: string, value: Json | undefined, label: string) =>
    edit([value === undefined ? { op: "remove", path: p(key) } : { op: "add", path: p(key), value }], label);
  const keys = listed(entry.keys).filter((k): k is string => typeof k === "string");
  const caseValue = entry.case_sensitive === true ? "yes" : entry.case_sensitive === false ? "no" : "";

  return (
    <div className="entry-pane" data-path={entryPointer(kind, index)} aria-label={`Entry ${String(entry.id)}`} role="group">
      <p className="hint">Entry id {JSON.stringify(entry.id ?? null)}</p>
      <TextInput label="Name" path={p("name")} value={text(entry.name)} readOnly={readOnly}
        onCommit={(v) => set("name", v === "" ? undefined : v, "Edit entry name")} />
      <TextInput label="Comment" path={p("comment")} value={text(entry.comment)} readOnly={readOnly}
        onCommit={(v) => set("comment", v === "" ? undefined : v, "Edit entry comment")} />
      <ChipInput label="Keys" path={p("keys")} values={keys} readOnly={readOnly}
        onAdd={(k) => edit(Array.isArray(entry.keys)
          ? [{ op: "add", path: p("keys", entry.keys.length), value: k }]
          : [{ op: "add", path: p("keys"), value: [k] }], "Add key")}
        onRemove={(i) => edit([{ op: "remove", path: p("keys", i) }], "Remove key")} />
      <div className="field-row" data-path={p("enabled")}>
        <label><input type="checkbox" checked={entry.enabled !== false} disabled={readOnly}
          onChange={(e) => void set("enabled", e.target.checked, "Toggle enabled")} /> Enabled</label>
        <label><input type="checkbox" checked={entry.constant === true} disabled={readOnly}
          onChange={(e) => void set("constant", e.target.checked ? true : undefined, "Toggle constant")} /> Constant</label>
        <label><input type="checkbox" checked={entry.use_regex === true} disabled={readOnly}
          onChange={(e) => void set("use_regex", e.target.checked, "Toggle regex keys")} /> Keys are regular expressions</label>
        <label>
          Case-sensitive{" "}
          <select value={caseValue} disabled={readOnly}
            onChange={(e) => void set("case_sensitive", e.target.value === "" ? undefined : e.target.value === "yes", "Set case sensitivity")}>
            <option value="">The application decides</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </select>
        </label>
      </div>
      <div className="field-row">
        <span data-path={p("insertion_order")}>
          <NumberInput label="Insertion order" value={num(entry.insertion_order) ?? 0} integer={false} readOnly={readOnly}
            onCommit={(n) => set("insertion_order", n ?? 0, "Set insertion order")} />
        </span>
        <span data-path={p("priority")}>
          <NumberInput label="Priority" value={num(entry.priority)} optional integer={false} readOnly={readOnly}
            onCommit={(n) => set("priority", n, "Set priority")} />
        </span>
      </div>
      <DecoratorControls id={id} path={p("content")} entryId={entry.id} content={text(entry.content)} useRegex={entry.use_regex === true} readOnly={readOnly} />
      <EntryTranslations id={id} kind={kind} index={index} entry={entry} readOnly={readOnly} />
    </div>
  );
}
