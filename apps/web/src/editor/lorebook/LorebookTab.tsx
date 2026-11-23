import { useEffect, useState } from "react";
import { clone, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { useCard, useEdit, useFlushRegistry, useLock, useSelection, useWorkspace } from "../../state/WorkspaceContext.tsx";
import { entryIndexFromPath } from "../../state/selection.ts";
import { NumberInput, TextInput } from "../fields.tsx";
import { EntryList } from "./EntryList.tsx";
import { EntryPane } from "./EntryPane.tsx";
import { ExtractLorebook } from "./ExtractLorebook.tsx";
import { bookOf, bookPointer, entriesOf, entryPointer, freshId, newEntry } from "./book.ts";

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const num = (v: Json | undefined): number | undefined => (typeof v === "number" ? v : undefined);

/** §5.2 Lorebook: book settings, the entry list and the entry pane. Entries live at /data/character_book/entries
 * for a card and /data/entries for a standalone lorebook. */
export function LorebookTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const workspace = useWorkspace();
  const edit = useEdit(id);
  const { readOnly } = useLock();
  const { flush } = useFlushRegistry();
  const selection = useSelection();
  const kind = record?.kind ?? "card";
  const [current, setCurrent] = useState<number | undefined>(() => entryIndexFromPath(kind, selection.path) ?? 0);

  // Opening a field inside an entry (Review, Problems) selects that entry.
  useEffect(() => {
    const i = entryIndexFromPath(kind, selection.path);
    if (i !== undefined) setCurrent(i);
  }, [selection.nonce, selection.path, kind]);

  if (!record) return <p role="status">Loading…</p>;
  const book = bookOf(record.card, kind);
  if (!book) {
    return (
      <div className="lorebook-empty" data-path={bookPointer(kind)}>
        <p className="empty">This card has no lorebook.</p>
        <button type="button" disabled={readOnly}
          onClick={() => void edit([{ op: "add", path: bookPointer(kind), value: { extensions: {}, entries: [] } }], "Add lorebook")}>
          Add a lorebook
        </button>
        {kind === "card" && <ExtractLorebook id={id} card={record.card} />}
      </div>
    );
  }
  const entries = entriesOf(book);
  const selected = current !== undefined && current < entries.length ? current : entries.length ? 0 : undefined;
  const hasEntries = Array.isArray(book.entries);

  // Structural edits first commit any text still being typed, then build their ops from the card as it is
  // after that commit (never from render-time values): one edit each.
  const structural = async (build: (fresh: JsonObject[], hasEntries: boolean) => { ops: PatchOp[]; select?: number }, label: string) => {
    await flush();
    const latest = await workspace.card(id);
    if (!latest) return;
    const freshBook = bookOf(latest.card, kind);
    if (!freshBook) return;
    const { ops, select } = build(entriesOf(freshBook), Array.isArray(freshBook.entries));
    if (ops.length === 0) return;
    await edit(ops, label);
    if (select !== undefined) setCurrent(select);
  };
  const add = () => void structural((fresh, exists) => {
    const entry = newEntry(fresh);
    return {
      ops: [exists
        ? { op: "add", path: entryPointer(kind, fresh.length), value: entry }
        : { op: "add", path: bookPointer(kind, "entries"), value: [entry] }],
      select: fresh.length,
    };
  }, "Add entry");
  const duplicate = (i: number) => void structural((fresh) => {
    const source = fresh[i];
    if (!source) return { ops: [] };
    const copy: JsonObject = { ...clone(source), id: freshId(source, i + 2, fresh) };
    return { ops: [{ op: "add", path: entryPointer(kind, i + 1), value: copy }], select: i + 1 };
  }, "Duplicate entry");
  const remove = (i: number) => void structural((fresh) => fresh[i]
    ? { ops: [{ op: "remove", path: entryPointer(kind, i) }], select: Math.max(0, Math.min(i, fresh.length - 2)) }
    : { ops: [] }, "Delete entry");
  const move = (from: number, by: -1 | 1) => void structural((fresh) => {
    const to = from + by;
    if (!fresh[from] || to < 0 || to >= fresh.length) return { ops: [] };
    return {
      ops: [
        { op: "remove", path: entryPointer(kind, from) },
        { op: "add", path: entryPointer(kind, to), value: fresh[from]! },
      ],
      select: to,
    };
  }, "Move entry");
  const setBook = (key: string, value: Json | undefined, label: string) =>
    edit([value === undefined ? { op: "remove", path: bookPointer(kind, key) } : { op: "add", path: bookPointer(kind, key), value }], label);
  const recursive = book.recursive_scanning === true ? "yes" : book.recursive_scanning === false ? "no" : "";

  return (
    <div className="lorebook-tab">
      {kind === "card" && <ExtractLorebook id={id} card={record.card} />}
      {record.extractedFrom && <p className="hint">Extracted from {record.extractedFrom.name || "(no name)"}.</p>}
      <fieldset className="book-settings" data-path={bookPointer(kind)}>
        <legend>Book</legend>
        <TextInput label="Book name" path={bookPointer(kind, "name")} value={text(book.name)} readOnly={readOnly}
          onCommit={(v) => setBook("name", v === "" ? undefined : v, "Edit book name")} />
        <TextInput label="Book description" path={bookPointer(kind, "description")} value={text(book.description)} readOnly={readOnly}
          onCommit={(v) => setBook("description", v === "" ? undefined : v, "Edit book description")} />
        <div className="field-row">
          <NumberInput label="Scan depth" value={num(book.scan_depth)} optional min={0} readOnly={readOnly}
            onCommit={(n) => setBook("scan_depth", n, "Set scan depth")} />
          <NumberInput label="Token budget" value={num(book.token_budget)} optional min={0} readOnly={readOnly}
            onCommit={(n) => setBook("token_budget", n, "Set token budget")} />
          <label>
            Recursive scanning{" "}
            <select value={recursive} disabled={readOnly}
              onChange={(e) => void setBook("recursive_scanning", e.target.value === "" ? undefined : e.target.value === "yes", "Set recursive scanning")}>
              <option value="">The application decides</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </label>
        </div>
      </fieldset>
      <div className="lorebook">
        <EntryList entries={entries} current={selected} readOnly={readOnly} onSelect={(i) => { void flush(); setCurrent(i); }}
          onAdd={add} onDuplicate={duplicate} onDelete={remove} onMove={move} />
        {selected !== undefined
          ? <EntryPane key={`${selected}:${String(entries[selected]!.id)}`} id={id} kind={kind} index={selected} entry={entries[selected]!} readOnly={readOnly} />
          : <p className="empty">No entries yet.</p>}
      </div>
    </div>
  );
}
